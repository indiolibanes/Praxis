import assert from 'node:assert/strict';
import test from 'node:test';
import { createMailGateway } from '../web/mail/gateway.mjs';
import worker from '../web/mail/worker.mjs';

const token = 'gateway-fixture-'.repeat(3);
const account = 'acct_fixture';
const box = {email:'sender@example.test',provider:'gmail',settings:{password:'fixture-only'}};
const folders = {mode:'workspace',account,box,action:'list-folders',query:{}};
const rich = {...folders,action:'send-rich',query:{
  requestId:'00000000-0000-4000-8000-000000000001',confirmed:true,
  to:'recipient@example.test',subject:'Fixture',text:'Test',
}};

function request(data,{key = token,mode = false} = {}) {
  const headers = {'Content-Type':'application/json',Authorization:'Bearer ' + key};
  if (mode) headers['X-Praxis-Mail-Mode'] = 'rich';
  return new Request('https://gateway.example.test/v1/mail',{method:'POST',headers,body:JSON.stringify(data)});
}

test('the mail Worker fails closed on missing configuration and can initialize on a later request', async () => {
  const data = {account,action:'accounts'};
  const unavailable = await worker.fetch(request(data),{});
  assert.equal(unavailable.status,503);
  assert.equal(unavailable.headers.get('cache-control'),'private, no-store');
  const env = {PRAXIS_MAIL_GATEWAY_TOKEN:token};
  assert.equal((await worker.fetch(request(data,{key:'x'.repeat(token.length)}),env)).status,401);
  const result = await worker.fetch(request(data),env);
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{items:[],limit:5});
});

test('gateway authentication, rich mode and explicit confirmation precede dispatch', async () => {
  let calls = 0;
  const route = createMailGateway({token,accounts:new Map()},undefined,async () => {
    calls++;
    return {sentCopy:true};
  });
  for (const key of ['', 'x'.repeat(token.length)]) {
    assert.equal((await route(request(folders,{key}))).status,401);
  }
  assert.equal((await route(request(rich))).status,400);
  assert.equal((await route(request(folders,{mode:true}))).status,400);
  const unconfirmed = {...rich,query:{...rich.query,confirmed:false}};
  assert.equal((await route(request(unconfirmed,{mode:true}))).status,400);
  assert.equal(calls,0);
  assert.equal((await route(request(rich,{mode:true}))).status,200);
  assert.equal(calls,1);
});

for (const [scope,limit] of [['rich',2],['account',3],['global',24]]) {
  test('gateway enforces the ' + scope + ' limit and releases slots after errors', async () => {
    const release = Promise.withResolvers();
    let calls = 0;
    const route = createMailGateway({token,accounts:new Map()},undefined,async () => {
      calls++;
      if (calls <= limit) {
        await release.promise;
        throw new Error('synthetic provider failure');
      }
      return {items:[]};
    });
    const issue = i => {
      const data = scope === 'rich' ? {...rich,query:{...rich.query,requestId:crypto.randomUUID()}} : folders;
      return route(request({...data,account:scope === 'account' ? account : 'acct_' + i},{mode:scope === 'rich'}));
    };
    const pending = [];
    let responses;
    try {
      for (let i = 0; i < limit; i++) {
        pending.push(issue(i));
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(calls,i + 1);
      }
      const excess = await issue(limit);
      assert.equal(excess.status,429);
      assert.deepEqual(await excess.json(),{error:'rate_limited'});
      assert.equal(calls,limit);
      if (scope === 'account') assert.equal((await route(request({...folders,account:'acct_other'}))).status,200);
    } finally {
      release.resolve();
      responses = await Promise.all(pending);
    }
    for (const response of responses) {
      assert.equal(response.status,502);
      assert.deepEqual(await response.json(),{error:'mail_provider_unavailable'});
    }
    assert.equal((await issue(0)).status,200);
  });
}

test('gateway preserves streaming attachment headers and enforces private responses', async () => {
  const route = createMailGateway({token,accounts:new Map()},undefined,async action => {
    assert.equal(action,'attachment');
    return new Response('synthetic',{headers:{
      'Cache-Control':'public','Content-Type':'application/octet-stream','Content-Disposition':'attachment',
    }});
  });
  const query = {folder:'INBOX',validity:'1',uid:'2',index:'0'};
  const result = await route(request({...folders,action:'attachment',query}));
  assert.equal(result.status,200);
  assert.equal(result.headers.get('content-disposition'),'attachment');
  assert.equal(result.headers.get('content-type'),'application/octet-stream');
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.equal(result.headers.get('x-content-type-options'),'nosniff');
  assert.equal(await result.text(),'synthetic');
});
