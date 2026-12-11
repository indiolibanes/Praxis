import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createMailServer } from '../web/mail/server.mjs';
import { readMailConfig } from '../web/mail/config.mjs';
import { readImap, readJmap } from '../web/mail/adapters.mjs';
import { mailApi } from '../web/praxis/mail-api.mjs';

const token = 'synthetic-gateway-token-'.repeat(2);
const bindings = {PRAXIS_MAIL_GATEWAY_TOKEN:token, BOX_SECRET:'test-only-provider-secret'};
const box = (id = 'work') => ({id,address:id + '@example.test',protocol:'imap',host:'imap.example.test',secretBinding:'BOX_SECRET'});

test('the private gateway binding takes precedence over HTTPS egress', async () => {
  const env = {
    ...bindings, PRAXIS_MAIL_ENABLED:'true',
    PRAXIS_MAIL_GATEWAY_URL:'https://unused.example.test/v1/mail',
    PRAXIS_MAIL_GATEWAY:{
      async fetch(request) {
        assert.equal(request.url,'https://praxis-mail.internal/v1/mail');
        assert.equal(request.headers.get('Authorization'),'Bearer ' + token);
        assert.deepEqual(await request.json(),{account:'acct_owner',action:'accounts'});
        return Response.json({items:[],limit:5});
      },
    },
  };
  const response = await mailApi(new Request('https://praxis.example.test/'),env,
    {account:'acct_owner',role:'owner'},'accounts',() => assert.fail('Unexpected HTTPS request'));
  assert.deepEqual(await response.json(),{items:[],limit:5});
});

function config(accounts) {
  return readMailConfig({...bindings,PRAXIS_MAIL_ACCOUNTS:JSON.stringify(accounts)});
}

test('at most five approved mailbox addresses can belong to a Praxis account', () => {
  assert.equal(config({acct_owner:Array.from({length:5},(_, i) => box('mail' + i))}).accounts.get('acct_owner').length,5);
  assert.throws(() => config({acct_owner:Array.from({length:6},(_, i) => box('mail' + i))}),/limit/);
  assert.throws(() => config({acct_owner:[box(),box()]}),/configuration/);
  assert.throws(() => config({acct_owner:[{...box(),host:'127.0.0.1'}]}),/provider/);
});

test('the Pages boundary and gateway expose only the authenticated account’s approved boxes', async () => {
  const server = createMailServer(config({acct_owner:[box()],acct_member:[box('personal')]}),{
    imap:async approved => ({items:[{ id:'INBOX', name:approved.address, role:'inbox' }]}),
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const local = 'http://127.0.0.1:' + server.address().port + '/v1/mail';
  const env = {...bindings, PRAXIS_MAIL_ENABLED:'true', PRAXIS_MAIL_GATEWAY_URL:'https://mail.example.test/v1/mail'};
  const identity = {account:'acct_member',role:'member'};
  const fetcher = (url, options) => {
    assert.equal(url,env.PRAXIS_MAIL_GATEWAY_URL);
    assert.equal(options.redirect,'error');
    assert.equal(JSON.parse(options.body).account,identity.account);
    return fetch(local,options);
  };
  try {
    const unknown = await fetch(local,{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}});
    assert.equal(unknown.status,401);
    const list = await mailApi(new Request('https://praxis.example.test/?account=acct_owner'),env,identity,'accounts',fetcher);
    assert.match(list.headers.get('Cache-Control'),/no-store/);
    assert.deepEqual(await list.json(),{items:[{id:'personal',address:'personal@example.test',protocol:'imap'}],limit:5});
    assert.equal((await mailApi(new Request('https://praxis.example.test/?connection=work'),env,identity,'folders',fetcher)).status,404);
    const folders = await mailApi(new Request('https://praxis.example.test/?connection=personal'),env,identity,'folders',fetcher);
    assert.equal((await folders.json()).items[0].name,'personal@example.test');
    assert.equal((await mailApi(new Request('https://praxis.example.test/'),env,null,'accounts',fetcher)).status,403);
    assert.equal((await mailApi(new Request('https://praxis.example.test/',{method:'POST'}),env,identity,'accounts',fetcher)).status,405);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('JMAP reads folder pages in query order and returns plain text without fetching images', async () => {
  const capabilities = 'urn:ietf:params:jmap:mail';
  const session = {apiUrl:'https://mail.example.test/api',primaryAccounts:{[capabilities]:'fixture'},
    accounts:{fixture:{accountCapabilities:{[capabilities]:{}}}}};
  const connection = {sessionUrl:'https://mail.example.test/session',secret:'test-only'};
  const scenario = { action:'messages', folder:'folder-A', offset:25 };
  let read = false;
  const fetcher = async (url, init) => {
    if (url.endsWith('/session')) return Response.json(session);
    const {methodCalls} = JSON.parse(init.body);
    if (methodCalls[0][0] === 'Email/query') {
      assert.equal(methodCalls[0][1].filter.inMailbox,'folder-A');
      assert.equal(methodCalls[0][1].limit,25);
      return Response.json({methodResponses:[
        ['Email/query',{accountId:'fixture',position:25,total:40,ids:['first','second']},'q'],
        ['Email/get',{accountId:'fixture',list:[{id:'second'},{id:'first'}]},'m'],
      ]});
    }
    read = true;
    return Response.json({methodResponses:[['Email/get',{accountId:'fixture',list:[{
      id:'first',subject:'Example',mailboxIds:{'folder-A':true},htmlBody:[{partId:'part',type:'text/html'}],
      bodyValues:{part:{value:'<p>Mensagem de teste</p><img src="https://images.example.test/pixel"><a href="https://images.example.test/">Visitar</a>'}},
    }]},'m']]});
  };
  assert.deepEqual((await readJmap(connection,scenario,fetcher)).items.map(item => item.id),['first','second']);
  const {item} = await readJmap(connection,{action:'message',folder:'folder-A',id:'first'},fetcher);
  assert.match(item.text,/Mensagem de teste/);
  assert.doesNotMatch(item.text,/https:|<img/);
  assert.ok(read);
  assert.deepEqual(await readJmap(connection,{action:'message',folder:'other',id:'first'},fetcher),{item:null});
  await assert.rejects(readJmap(connection,scenario,async () => Response.json({...session,apiUrl:'https://other.example.test/'})),/session/);
});

test('IMAP uses TLS, a read-only folder and UID validity before loading a body', async () => {
  const client = new EventEmitter();
  client.connect = async () => {};
  client.mailboxOpen = async (folder, options) => {
    assert.equal(folder,'INBOX');
    assert.deepEqual(options,{readOnly:true});
    return {uidValidity:42n,exists:28};
  };
  let calls = 0;
  client.fetchOne = async (uid, query, options) => {
    calls++;
    assert.equal(uid,17);
    assert.equal(options.uid,true);
    return {uid,flags:new Set(),bodyStructure:{type:'text/plain',part:'1'}};
  };
  client.download = async (uid, part, options) => {
    assert.equal(options.uid,true);
    return {meta:{contentType:'text/plain'},content:Readable.from([Buffer.from('Mensagem de teste')])};
  };
  client.close = () => {};
  const create = options => {
    assert.equal(options.secure,true);
    assert.equal(options.tls.rejectUnauthorized,true);
    assert.equal(options.port,993);
    return client;
  };
  const connection = config({acct_owner:[box()]}).accounts.get('acct_owner')[0];
  const stale = await readImap(connection,{action:'message',folder:'INBOX',id:'41.17'},create);
  assert.equal(stale.item,null);
  assert.equal(calls,0);
  const verified = await readImap(connection,{action:'message',folder:'INBOX',id:'42.17'},create);
  assert.equal(verified.item.text,'Mensagem de teste');
  assert.equal(verified.item.unread,true);
});
