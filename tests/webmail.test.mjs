import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { simpleParser } from 'mailparser';
import { maxMailFileBytes } from '../src/mail-attachments.mjs';
import { contrast, mailSurface, themeColors, mailNodes, serializeMail } from '../src/mail-html.mjs';
import { mailboxInput } from '../src/webmail-contract.mjs';
import { createMailServer } from '../web/mail/server.mjs';
import { approvedPairs, createWorkspaceMail, publicAddress } from '../web/mail/workspace.mjs';
import { mailKey, openMailbox } from '../web/praxis/mail-accounts.mjs';
import { workspaceMailApi } from '../web/praxis/mail-workspace-api.mjs';
import { createApplication } from '../src/applications.mjs';
import { d1 } from './sqlite-d1.mjs';

const token = 'test-only-synthetic-private-mail-token';
const site = 'https://praxis.example.test';
const identity = { account:'acct_owner',role:'owner' };
const fixture = {
  provider:'custom',label:'Studio',email:'mailbox@example.test',password:'synthetic-app-password',
  imap:{host:'imap.purelymail.com',port:993},smtp:{host:'smtp.purelymail.com',port:465},
};
const draft = {to:'recipient@example.test',subject:'Fixture',text:'Test reply',inReplyTo:'<fixture@example.test>'};
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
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
  db.sql.exec(readFileSync(new URL('../migrations/0011_watchdog.sql',import.meta.url),'utf8'));
  for (const id of ['acct_owner','acct_other']) {
    await createApplication(db,id,'preview','mail-isolation-'+id,{ company:'Synthetic',role:'Tester',status:'submitted',job_url:'https://example.test/'+id });
    db.sql.prepare("INSERT INTO praxis_personal_profiles(account_id,details,revision) VALUES (?, '{}', 1)").run(id);
    db.sql.prepare("INSERT INTO praxis_resumes VALUES (?, '{}', 1, 'test')").run(id);
    db.sql.prepare("INSERT INTO praxis_radar_profiles(account_id,settings,updated_at) VALUES (?, '{}', 'test')").run(id);
    db.sql.prepare("INSERT INTO praxis_watchdog_subscriptions VALUES (?, 'one',1,'{}','test','test','test')").run(id);
  }
  const tables = db.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'praxis_webmail_%' ORDER BY name").all();
  const snapshot = () => JSON.stringify(tables.map(({name}) => [name, db.sql.prepare('SELECT * FROM '+name).all()]));
  const before = snapshot();
  const env = {
    PRAXIS_DB:db,PRAXIS_WEBMAIL_ENABLED:'true',PRAXIS_WEBMAIL_KEY:'81234567'.repeat(8),
    PRAXIS_MAIL_GATEWAY_TOKEN:token,PRAXIS_MAIL_GATEWAY_URL:'https://mail.example.test/v1/mail',
  };
  const calls = [];
  const fixtureMessage = Buffer.from([
    'From: Sender <sender@example.test>','To: mailbox@example.test','Subject: Readable fixture',
    'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary=fixture','',
    '--fixture','Content-Type: text/html; charset=utf-8','',
    '<p><strong>Safe text.</strong> <a href="https://mail.example.test/">Details</a></p><img src="https://tracker.example.test/fixture">',
    '<img src="cid:preview@praxis.invalid"><script>discarded fixture</script>',
    '--fixture','Content-Type: text/plain','Content-Disposition: attachment; filename="test.txt"','',
    'attachment bytes',
    '--fixture','Content-Type: image/png','Content-Transfer-Encoding: base64','Content-ID: <preview@praxis.invalid>',
    'Content-Disposition: inline; filename="preview.png"','',png,
    '--fixture','Content-Type: image/png','Content-ID: <not-image@praxis.invalid>','',
    'not a raster image','--fixture--','',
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
    async search(query, options) { calls.push(['search',query,options]); return [7,9]; },
    async fetchAll(range, _fields, options) {
      if (options?.uid) return range.split(',').map(Number).map(uid => ({uid,envelope:{subject:'Fixture'},flags:new Set()}));
      const [first,last] = range.split(':').map(Number);
      return Array.from({length:last-first+1},(_,index) => ({uid:first+index,envelope:{subject:'Fixture'},flags:new Set()}));
    },
    async fetchOne(uid, fields) {
      if (fields.source) return {source:fixtureMessage};
      return {uid,seq:uid,size:fixtureMessage.length,flags:new Set(),
        envelope:{subject:'Readable fixture',messageId:'<fixture@example.test>'}};
    },
    async messageFlagsAdd(uid, flags) { calls.push(['flags',uid,flags]); return true; },
    async messageMove(range, destination, options) { calls.push(['move',range,destination,options]); return true; },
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
    assert.equal(snapshot(),before,'non-mail data after connection');
    assert.deepEqual(Object.keys(box).sort(),['email','id','label','provider']);
    const stored = db.sql.prepare('SELECT credentials FROM praxis_webmail_mailboxes').get().credentials;
    assert.doesNotMatch(stored,/synthetic|purelymail/);
    const key = await mailKey(env.PRAXIS_WEBMAIL_KEY);
    await assert.rejects(openMailbox(key,'acct_other',{...box,credentials:stored}));
    await assert.rejects(openMailbox(key,'acct_owner',{...box,id:crypto.randomUUID(),credentials:stored}));
    assert.equal((await api('accounts','POST',fixture)).status,409);
    const path = 'accounts/' + box.id;
    const other = {account:'acct_other',role:'member'};
    assert.deepEqual(await (await api('accounts','GET',undefined,other)).json(),{items:[],limit:10});
    assert.equal((await api(path + '/folders','GET',undefined,other)).status,404);
    assert.equal((await api(path + '/folders')).status,200);
    const messages = await (await api(path + '/messages?folder=INBOX')).json();
    assert.equal(messages.uidValidity,'42');
    assert.equal(messages.items.length,25);
    assert.equal(messages.next,2);
    const older = await (await api(path + '/messages?folder=INBOX&validity=42&before=2')).json();
    assert.equal(older.items[0].uid,1);
    // Exercise both validators: the Pages URL parameter must survive the gateway's wire contract.
    const search = await api(path + '/messages?folder=INBOX&q=synthetic%20invoice');
    assert.equal(search.status,200);
    const found = await search.json();
    assert.equal(found.total,2);
    assert.deepEqual(found.items.map(item => item.uid),[9,7]);
    assert.ok(calls.some(call => call[0] === 'search' && call[1].text === 'synthetic invoice' && call[2].uid));
    const searchCount = calls.filter(call => call[0] === 'search').length;
    assert.equal((await api(path + '/messages?folder=INBOX&q=%20')).status,400);
    assert.equal((await api(path + '/messages?folder=INBOX&q=synthetic','GET',undefined,other)).status,404);
    assert.equal(calls.filter(call => call[0] === 'search').length,searchCount);
    const query = '?folder=INBOX&validity=42';
    const actionPath = path + '/messages' + query;
    const star = {operation:'star',uids:[7,7,9]};
    assert.deepEqual(await (await api(actionPath,'PUT',star)).json(),{done:true});
    assert.ok(calls.some(call => call[0] === 'flags' && call[1] === '7,9' && call[2][0] === '\\Flagged'));
    const move = {operation:'move',uids:[7,9],destination:'Sent'};
    assert.equal((await api(actionPath,'PUT',move,other)).status,404);
    assert.equal((await api(path + '/messages?folder=INBOX&validity=41','PUT',move)).status,409);
    assert.equal(calls.filter(call => call[0] === 'move').length,0);
    assert.deepEqual(await (await api(actionPath,'PUT',move)).json(),{done:true,destination:'Sent'});
    assert.deepEqual(calls.filter(call => call[0] === 'move'),[['move','7,9','Sent',{uid:true}]]);
    const selected = path + '/messages/9';
    const message = await (await api(selected + query)).json();
    assert.match(message.text,/Safe text/);
    assert.doesNotMatch(message.text,/tracker/);
    assert.match(message.html,/<strong>Safe text\.<\/strong>/);
    assert.match(message.html,/href="https:\/\/mail\.example\.test\/"/);
    assert.doesNotMatch(message.html,/script|discarded fixture/);
    assert.equal(message.attachments[1].cid,'preview@praxis.invalid');
    assert.equal(message.attachments[2].imageType,undefined);
    const image = await api(selected + '/images/1' + query);
    assert.equal(image.status,200);
    assert.equal(image.headers.get('Content-Type'),'image/png');
    assert.equal(image.headers.get('Content-Disposition'),'inline');
    assert.equal(image.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
    assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'),png);
    assert.equal((await api(selected + '/images/2' + query)).status,404);
    assert.equal((await api(selected + '/images/1' + query,'GET',undefined,other)).status,404);
    assert.equal((await api(selected + '/images/1?folder=INBOX&validity=41')).status,409);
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
    const rich = { ...draft, requestId:crypto.randomUUID(), confirmed:true,
      html:'<p><strong>Hello</strong></p><img src="cid:preview@praxis.invalid"><img src="https://tracker.example.test/spacer">',
      attachments:[
        {name:'preview.png',data:png,cid:'preview@praxis.invalid'},
        {name:'note.txt',data:Buffer.alloc(180 * 1024,97).toString('base64')},
      ] };
    assert.equal((await api(path + '/send','POST',{...rich,requestId:crypto.randomUUID(),confirmed:false})).status,400);
    const wrongMime = {...rich,requestId:crypto.randomUUID(),attachments:[{name:'fake.png',data:'YQ==',cid:'preview@praxis.invalid'}]};
    assert.equal((await api(path + '/send','POST',wrongMime)).status,400);
    const oversized = {...rich,requestId:crypto.randomUUID(),attachments:[{name:'big',data:Buffer.alloc(maxMailFileBytes + 1).toString('base64')}]};
    assert.equal((await api(path + '/send','POST',oversized)).status,400);
    assert.equal(calls.filter(call => call[0] === 'send').length,1);
    const richOutcomes = await Promise.all([api(path + '/send','POST',rich),api(path + '/send','POST',rich)]);
    assert.deepEqual(richOutcomes.map(result => result.status).sort(),[201,409]);
    const delivered = calls.filter(call => call[0] === 'send');
    assert.equal(delivered.length,2);
    const mime = await simpleParser(delivered[1][1].raw,{skipImageLinks:true});
    assert.match(mime.html,/<strong>Hello<\/strong>/);
    assert.match(mime.html,/cid:preview@praxis.invalid/);
    assert.doesNotMatch(mime.html,/tracker/);
    assert.match(mime.text,/Hello/);
    assert.equal(mime.attachments.find(file => file.filename === 'note.txt').size,180 * 1024);
    assert.equal(mime.attachments.find(file => file.filename === 'preview.png').contentDisposition,'inline');
    assert.ok(calls.some(call => call[0] === 'append' && call[2].equals(delivered[1][1].raw)));
    // The nickname changes for its owner only, and a blank one falls back to the address.
    assert.equal((await api(path,'PUT',{label:'Stolen'},other)).status,404);
    assert.equal((await (await api(path,'PUT',{label:'  Work  '})).json()).label,'Work');
    const reset = await (await api(path,'PUT',{label:''})).json();
    assert.equal(reset.label,reset.email);
    assert.equal((await api(path,'PUT',{label:'x'.repeat(41)})).status,400);
    assert.equal((await api(path,'DELETE',undefined,other)).status,404);
    assert.equal(snapshot(),before,'non-mail data after sending');
    assert.equal((await api(path,'DELETE')).status,200);
    assert.equal(snapshot(),before,'non-mail data after removal');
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

test('message markup preserves formatting and drops active content and unapproved image sources', () => {
  const html = '<div style="color:#123;position:fixed;background-image:url(https://test.invalid/p)">' +
    '<a href="https://public.example.com/">Page</a><a href="javascript:void(0)">Blocked</a>' +
    '<form><button>Fake action</button></form><svg><text>Not a raster image</text></svg>' +
    '<img src="cid:good@praxis.invalid" onload="void(0)"><img src="data:image/svg+xml,not-an-image">' +
    '<img src="https://remote.example.com/cover.png"></div>';
  const renderable = serializeMail(mailNodes(html));
  assert.match(renderable, /style="color:#123"/);
  assert.match(renderable, /href="https:\/\/public.example.com\//);
  assert.match(renderable, /https:\/\/remote.example.com\/cover.png/);
  assert.doesNotMatch(renderable, /position|background-image|form|svg|onload|javascript/);
  const outgoing = serializeMail(mailNodes(html,{outgoingCids:new Set(['good@praxis.invalid'])}));
  assert.match(outgoing, /cid:good@praxis.invalid/);
  assert.doesNotMatch(outgoing, /remote.example.com/);
  assert.equal(serializeMail(mailNodes(outgoing,{outgoingCids:new Set(['good@praxis.invalid'])})),outgoing);
});

test('received mail keeps cell colors and image widths that readability depends on', () => {
  const out = serializeMail(mailNodes('<table><tr><td bgcolor="#0B57D0" style="color:rgb(255, 255, 255)">Go</td>' +
    '<td bgcolor="url(x)" style="color:rgb(1,2)">No</td></tr></table>' +
    '<img src="https://remote.example.com/a.png" width="24"><img src="https://remote.example.com/b.png" width="100%">'));
  assert.match(out, /color:rgb\(255, 255, 255\);background-color:#0b57d0/);
  assert.doesNotMatch(out, /url\(|rgb\(1,2\)|100%/);
  assert.match(out, /a\.png" alt="" width="24"/);
});

test('sender colors are refitted to the dark theme and stay readable', () => {
  const page = themeColors('div', { color: '#222222', 'background-color': '#ffffff' }, null);
  assert.deepEqual(page, { styling: {}, ground: null });
  const button = themeColors('td', { 'background-color': '#0b57d0', color: '#111111' }, null);
  assert.equal(button.styling.color, '#ffffff');
  assert.equal(themeColors('a', {}, button.ground).styling.color, '#ffffff');
  assert.equal(themeColors('td', { 'background-color': '#ffd54f' }, null).styling.color, '#111111');
  assert.deepEqual(themeColors('span', { color: '#000080' }, null).styling, {});
  const accent = themeColors('span', { color: 'orange', 'font-weight': 'bold' }, null).styling;
  assert.deepEqual(accent, { 'font-weight': 'bold', color: 'orange' });
  assert.ok(contrast(accent.color, mailSurface) >= 4.5);
});

test('iCloud preset verifies and persists safely in the existing mailbox schema', async () => {
  const db = d1();
  db.sql.exec(readFileSync(new URL('../migrations/0010_webmail.sql',import.meta.url),'utf8'));
  db.sql.exec("UPDATE praxis_accounts SET status='active',email='owner@example.test' WHERE id='acct_owner'");
  const env = {
    PRAXIS_DB:db,PRAXIS_WEBMAIL_ENABLED:'true',PRAXIS_WEBMAIL_KEY:'81234567'.repeat(8),
    PRAXIS_MAIL_GATEWAY_TOKEN:token,PRAXIS_MAIL_GATEWAY_URL:'https://mail.example.test/v1/mail',
  };
  const input = {provider:'icloud',label:'iCloud',email:'fixture@icloud.com',password:'synthetic-app-password'};
  const box = mailboxInput(input);
  assert.equal(box.provider,'custom');
  assert.equal(box.settings.imapUser,'fixture');
  assert.equal(box.settings.smtpUser,input.email);
  assert.equal(mailboxInput({...input,imapUser:input.email}).settings.imapUser,input.email);
  assert.equal(mailboxInput({...input,email:'fixture@example.test'}).settings.imapUser,'fixture@example.test');
  assert.deepEqual(box.settings.imap,{host:'imap.mail.me.com',port:993,secure:true});
  assert.deepEqual(box.settings.smtp,{host:'smtp.mail.me.com',port:587,secure:false});
  assert.deepEqual(mailboxInput({...box.settings,provider:box.provider,email:box.email,label:box.label}),box);
  const verified = [];
  const workspace = createWorkspaceMail({
    requireImplicitTls:true, resolve:async () => '203.0.113.55',
    imap: options => Object.assign(new EventEmitter(),{
      async connect() {
        assert.equal(options.servername,'imap.mail.me.com');
        assert.equal(options.port,993);
        assert.equal(options.secure,true);
        assert.deepEqual(options.auth,{user:'fixture',pass:input.password});
        verified.push('imap');
      },
      async list() { return folders; }, close() {},
    }),
    smtp: options => ({
      async verify() {
        assert.equal(options.servername,'smtp.mail.me.com');
        assert.equal(options.port,587);
        assert.equal(options.secure,false);
        assert.equal(options.requireTLS,true);
        assert.deepEqual(options.auth,{user:input.email,pass:input.password});
        verified.push('smtp');
      },
    }),
  });
  const server = createMailServer({token,accounts:new Map()},undefined,workspace);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const fetcher = (_url, options) => fetch(`http://127.0.0.1:${server.address().port}/v1/mail`,options);
    const api = (path, method, body) => workspaceMailApi(request(path,method,body),env,identity,path,fetcher);
    const connected = await api('accounts','POST',input);
    assert.equal(connected.status,201);
    const saved = await connected.json();
    assert.equal(saved.provider,'custom');
    assert.deepEqual(verified.sort(),['imap','smtp']);
    const persisted = db.sql.prepare('SELECT credentials FROM praxis_webmail_mailboxes WHERE id=?').get(saved.id);
    assert.doesNotMatch(persisted.credentials,/synthetic|icloud/);
    assert.deepEqual(await openMailbox(await mailKey(env.PRAXIS_WEBMAIL_KEY),identity.account,{...saved,...persisted}),
      {email:box.email,provider:box.provider,settings:box.settings});
    const accounts = await (await api('accounts','GET')).json();
    assert.equal(accounts.limit,10);
    assert.deepEqual(accounts.items,[saved]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('a heavy received message keeps its link and button', () => {
  const href = 'https://example.com/match?token=' + 'a'.repeat(900);
  const filler = '<!-- ' + 'x'.repeat(200 * 1024) + ' -->';
  const open = '<table><tbody><tr><td>'.repeat(10), close = '</td></tr></tbody></table>'.repeat(10);
  const html = filler + open + `<a href="${href}" style="background:#428ceb;color:#000000"><button>View score</button></a>` + close;
  assert.deepEqual(mailNodes(html), [], 'composed mail keeps the narrow limit');
  const out = serializeMail(mailNodes(html, { received: true }));
  assert.ok(out.includes(`href="${href}"`));
  assert.ok(out.includes('background-color:#428ceb'));
  assert.ok(out.includes('View score</a>'));
});

test('text the sender hid stays hidden in a received message', () => {
  const html = '<div style="display: none !important">Preview line</div>' +
    '<span style="max-height:0;overflow:hidden">Another</span><p style="display:block">Body</p>';
  assert.equal(serializeMail(mailNodes(html, { received: true })), '<p>Body</p>');
});
