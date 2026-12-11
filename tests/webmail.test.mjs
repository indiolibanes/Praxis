import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { simpleParser } from 'mailparser';
import { mailboxInput } from '../src/webmail-contract.mjs';
import { createMailServer } from '../web/mail/server.mjs';
import { approvedPairs, createWorkspaceMail, publicAddress } from '../web/mail/workspace.mjs';
import { workspaceMailApi } from '../web/praxis/mail-workspace-api.mjs';
import { d1 } from './sqlite-d1.mjs';

const token = 'test-only-synthetic-private-mail-token';
const site = 'https://praxis.example.test';
const identity = { account:'acct_owner',role:'owner' };
const fixture = {
  provider:'custom',label:'Studio',email:'mailbox@example.test',password:'synthetic-app-password',
  imap:{host:'imap.purelymail.com',port:993},smtp:{host:'smtp.purelymail.com',port:465},
};
const draft = {to:'recipient@example.test',subject:'Fixture',text:'Test reply',inReplyTo:'<fixture@example.test>'};
const folders = [{path:'INBOX',name:'Inbox',flags:new Set()},{path:'Sent',name:'Sent',flags:new Set(),specialUse:'\\Sent'}];

test('the Webmail migration preserves independently managed legacy mailboxes', () => {
  const db = d1();
  db.sql.exec(`CREATE TABLE praxis_mailboxes (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES praxis_accounts(id), secret TEXT NOT NULL
    );
    INSERT INTO praxis_mailboxes VALUES ('legacy-fixture','acct_owner','synthetic-secret');`);
  db.sql.exec(readFileSync(new URL('../migrations/0010_webmail.sql',import.meta.url),'utf8'));
  assert.equal(db.sql.prepare('SELECT secret FROM praxis_mailboxes WHERE id=?').get('legacy-fixture').secret,'synthetic-secret');
  assert.equal(db.sql.prepare('SELECT count(*) AS count FROM praxis_webmail_mailboxes').get().count,0);
  assert.equal(db.sql.prepare('SELECT count(*) AS count FROM praxis_webmail_sends').get().count,0);
});

function request(path, method = 'GET', body, origin = site) {
  return new Request(site + '/api/praxis-mail/v2/' + path,{
    method, headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body),
  });
}

test('webmail connects, lists, reads, writes flags, downloads, sends once and disconnects through Pages and the gateway', async () => {
  const db = d1();
  db.sql.exec(readFileSync(new URL('../migrations/0010_webmail.sql',import.meta.url),'utf8'));
  db.sql.exec(`UPDATE praxis_accounts SET status='active',email='owner@example.test' WHERE id='acct_owner';
    INSERT INTO praxis_accounts(id,email,status,role,created_at,updated_at)
    VALUES('acct_other','other@example.test','active','member','test','test');`);
  const env = {
    PRAXIS_DB:db,PRAXIS_WEBMAIL_ENABLED:'true',PRAXIS_WEBMAIL_KEY:'81234567'.repeat(8),
    PRAXIS_MAIL_GATEWAY_TOKEN:token,PRAXIS_MAIL_GATEWAY_URL:'https://mail.example.test/v1/mail',
  };
  const calls = [];
  const fixtureMessage = Buffer.from([
    'From: Sender <sender@example.test>','To: mailbox@example.test','Subject: Readable fixture',
    'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary=fixture','',
    '--fixture','Content-Type: text/html; charset=utf-8','',
    '<p>Safe text.</p><img src="https://tracker.example.test/fixture">',
    '--fixture','Content-Type: text/plain','Content-Disposition: attachment; filename="test.txt"','',
    'attachment bytes','--fixture--','',
  ].join('\r\n'));
  const imap = options => Object.assign(new EventEmitter(),{
    mailbox:{uidValidity:42n,exists:26},
    async connect() {
      assert.equal(options.servername,fixture.imap.host);
      assert.equal(options.secure,true);
      assert.equal(options.tls.rejectUnauthorized,true);
    },
    async list() { return folders; },
    async getMailboxLock(path, options) { calls.push(['lock',path,options.readOnly]); return {release() {}}; },
    async fetchAll(range) {
      const [first,last] = range.split(':').map(Number);
      return Array.from({length:last-first+1},(_,index) => ({uid:first+index,envelope:{subject:'Fixture'},flags:new Set()}));
    },
    async fetchOne(uid, fields) {
      if (fields.source) return {source:fixtureMessage};
      return {uid,seq:uid,size:fixtureMessage.length,flags:new Set(),
        envelope:{subject:'Readable fixture',messageId:'<fixture@example.test>'}};
    },
    async messageFlagsAdd(uid, flags) { calls.push(['flags',uid,flags]); return true; },
    async append(path, buffer) { calls.push(['append',path,buffer]); return true; },
    close() {},
  });
  const smtp = options => ({
    async verify() { assert.equal(options.servername,fixture.smtp.host); },
    async sendMail(message) {
      calls.push(['send',message]);
      return {accepted:[draft.to],rejected:[]};
    },
  });
  const workspace = createWorkspaceMail({imap,smtp,resolve:async () => '203.0.113.55'});
  const server = createMailServer({ token,accounts:new Map() },undefined,workspace);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const fetcher = (_url, options) => fetch(`http://127.0.0.1:${server.address().port}/v1/mail`,options);
  const api = (path, method, body, actor = identity, origin) =>
    workspaceMailApi(request(path,method,body,origin),env,actor,path.split('?')[0],fetcher);
  try {
    assert.equal((await api('accounts','POST',fixture,identity,'https://other.example.test')).status,405);
    const connected = await api('accounts','POST',fixture);
    assert.equal(connected.status,201);
    const box = await connected.json();
    assert.deepEqual(Object.keys(box).sort(),['email','id','label','provider']);
    const stored = db.sql.prepare('SELECT credentials FROM praxis_webmail_mailboxes').get().credentials;
    assert.doesNotMatch(stored,/synthetic|purelymail/);
    assert.equal((await api('accounts','POST',fixture)).status,409);
    const path = 'accounts/' + box.id;
    const other = {account:'acct_other',role:'member'};
    assert.deepEqual(await (await api('accounts','GET',undefined,other)).json(),{items:[],limit:5});
    assert.equal((await api(path + '/folders','GET',undefined,other)).status,404);
    assert.equal((await api(path + '/folders')).status,200);
    const messages = await (await api(path + '/messages?folder=INBOX')).json();
    assert.equal(messages.uidValidity,'42');
    assert.equal(messages.items.length,25);
    assert.equal(messages.next,2);
    const older = await (await api(path + '/messages?folder=INBOX&validity=42&before=2')).json();
    assert.equal(older.items[0].uid,1);
    const query = '?folder=INBOX&validity=42';
    const selected = path + '/messages/9';
    const message = await (await api(selected + query)).json();
    assert.match(message.text,/Safe text/);
    assert.doesNotMatch(message.text,/tracker/);
    assert.equal(message.attachments[0].name,'test.txt');
    const attachment = await api(selected + '/attachments/0' + query);
    assert.equal(attachment.headers.get('Content-Type'),'application/octet-stream');
    assert.match(await attachment.text(),/attachment bytes/);
    assert.equal((await api(selected + '?folder=INBOX&validity=41')).status,409);
    assert.deepEqual(await (await api(selected + query,'PUT',{read:true})).json(),{unread:false});
    assert.ok(calls.some(call => call[0] === 'flags' && call[1] === 9));
    assert.equal((await api(path + '/send','POST',{...draft,requestId:crypto.randomUUID()})).status,400);
    const send = {...draft,requestId:crypto.randomUUID(),confirmed:true};
    const outcomes = await Promise.all([api(path + '/send','POST',send),api(path + '/send','POST',send)]);
    assert.deepEqual(outcomes.map(result => result.status).sort(),[201,409]);
    const sent = calls.filter(call => call[0] === 'send');
    assert.equal(sent.length,1);
    assert.deepEqual(sent[0][1].envelope,{from:fixture.email,to:[draft.to]});
    assert.equal((await simpleParser(sent[0][1].raw)).inReplyTo,draft.inReplyTo);
    assert.ok(calls.some(call => call[0] === 'append' && call[2].equals(sent[0][1].raw)));
    assert.equal(db.sql.prepare('SELECT state FROM praxis_webmail_sends').get().state,'sent');
    assert.equal((await api(path,'DELETE',undefined,other)).status,404);
    assert.equal((await api(path,'DELETE')).status,200);
    assert.equal(db.sql.prepare('SELECT count(*) AS count FROM praxis_webmail_mailboxes').get().count,0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('the mail gateway enforces provider pairs and rejects non-public DNS answers before connecting', async () => {
  assert.ok(approvedPairs().has('imap.purelymail.com:smtp.purelymail.com'));
  const workspace = createWorkspaceMail({resolve() { assert.fail('unapproved host was resolved'); }});
  const box = mailboxInput({...fixture,imap:{host:'imap.other-provider.com',port:993}});
  await assert.rejects(workspace('verify',box,{}),{message:'mail_server_invalid'});
  await assert.rejects(publicAddress('imap.example.test',async () => [{address:'192.168.1.2',family:4}]),{
    message:'mail_server_invalid',
  });
  await assert.rejects(publicAddress('imap.example.test',async () => [
    {address:'8.8.8.8',family:4},{address:'::1',family:6},
  ]),{message:'mail_server_invalid'});
});
