import assert from 'node:assert/strict';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import { d1, migrations } from './sqlite-d1.mjs';
import { addMailbox, findMailbox, mailKey, openMailbox } from '../web/praxis/mail-accounts.mjs';
import { workspaceMailApi } from '../web/praxis/mail-workspace-api.mjs';
import { mailboxInput } from '../src/webmail-contract.mjs';

const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const origin = 'https://praxis.example.test';
const owner = {account:'acct_owner',role:'owner'};
const secret = 'synthetic-credential';
const draft = () => ({
  to:'recipient@example.test',subject:'Fixture',text:'Synthetic message',confirmed:true,requestId:crypto.randomUUID(),
});

async function setup(t, deliver, urlFetcher) {
  const db = d1({schema:[...migrations,'0010_webmail.sql']});
  t.after(() => db.sql.close());
  db.sql.exec("UPDATE praxis_accounts SET status='active',email='owner@example.test' WHERE id='acct_owner'");
  const calls = [];
  const env = {
    PRAXIS_DB:db, PRAXIS_WEBMAIL_KEY:'12345678'.repeat(8), PRAXIS_WEBMAIL_ENABLED:'true',
    PRAXIS_MAIL_GATEWAY_TOKEN:'fixture-token-'.repeat(3),
    PRAXIS_MAIL_GATEWAY:{async fetch(request) {
      calls.push(await request.json());
      return deliver(request);
    }},
  };
  let fetcher = () => assert.fail('unexpected external request');
  if (urlFetcher) {
    const service = env.PRAXIS_MAIL_GATEWAY;
    delete env.PRAXIS_MAIL_GATEWAY;
    env.PRAXIS_MAIL_GATEWAY_URL = 'https://gateway.example.test/v1/mail';
    fetcher = (url,options) => urlFetcher(url,options,service);
  }
  const key = await mailKey(env.PRAXIS_WEBMAIL_KEY);
  const box = mailboxInput({provider:'gmail',email:'sender@example.test',label:'Test',password:secret});
  const {id} = await addMailbox(db,key,owner.account,box);
  const path = 'accounts/' + id + '/send';
  const send = (data,identity = owner,site = origin) => workspaceMailApi(
    new Request(origin + '/api/praxis-mail/v2/' + path,{
      method:'POST',headers:{'Content-Type':'application/json',Origin:site},body:JSON.stringify(data),
    }),env,identity,path,fetcher);
  const receipts = () => db.sql.prepare('SELECT * FROM praxis_webmail_sends').all();
  const read = path => workspaceMailApi(new Request(origin + '/api/praxis-mail/v2/' + path),env,owner,path,fetcher);
  return {db,key,id,send,read,calls,receipts};
}

test('credential decryption is bound to both the account and mailbox', async t => {
  const {db,key,id} = await setup(t);
  const row = await findMailbox(db,owner.account,id);
  assert.ok(!row.credentials.includes(secret));
  assert.equal((await openMailbox(key,owner.account,row)).settings.password,secret);
  await assert.rejects(openMailbox(key,'acct_other',row),{name:'OperationError'});
  await assert.rejects(openMailbox(key,owner.account,{...row,id:crypto.randomUUID()}),{name:'OperationError'});
});

test('access and confirmation failures never reserve or forward a send', async t => {
  const {send,calls,receipts} = await setup(t);
  const data = draft();
  assert.equal((await send(data,{...owner,role:'reader'})).status,403);
  assert.equal((await send(data,{...owner,account:'acct_other'})).status,404);
  assert.equal((await send(data,owner,'https://other.example.test')).status,405);
  assert.equal((await send({...data,confirmed:false})).status,400);
  assert.equal(calls.length,0);
  assert.deepEqual(receipts(),[]);
});

test('a pending delivery and an uncertain outcome both prevent replay', async t => {
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const {send,calls,receipts} = await setup(t,async () => {
    started.resolve();
    await release.promise;
    throw new Error('synthetic disconnect');
  });
  const data = draft();
  const first = send(data);
  try {
    await Promise.race([started.promise,first.then(() => assert.fail('gateway was not called'))]);
    assert.deepEqual(receipts().map(row => row.state),['pending']);
    assert.equal((await send(data)).status,409);
  } finally {
    release.resolve();
  }
  assert.deepEqual(await (await first).json(),{error:'mail_send_uncertain'});
  assert.equal((await send({...data,to:'another@example.test'})).status,409);
  assert.equal(calls.length,1);
  assert.equal(calls[0].query.requestId,data.requestId);
  assert.equal(calls[0].query.confirmed,true);
  assert.deepEqual(receipts().map(row => row.state),['uncertain']);
  for (const value of [secret,data.to,data.subject,data.text]) assert.ok(!JSON.stringify(receipts()).includes(value));
});

test('a rich send rejected by an older gateway never falls back to plain text', async t => {
  const {send,calls,receipts} = await setup(t,() => Response.json({error:'invalid_input'},{status:400}));
  const data = {...draft(),html:'<p>Example</p>'};
  const response = await send(data);
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:'mail_rich_unavailable'});
  assert.equal((await send(data)).status,409);
  assert.deepEqual(calls.map(call => call.action),['send-rich']);
  assert.deepEqual(receipts().map(row => row.state),['rejected']);
});

for (const transport of ['binding','URL']) {
  for (const stage of ['headers','body']) {
    test(transport + ' delivery deadline covers stalled ' + stage + ' and ignores late success', async t => {
      const clock = new AbortController();
      const timeout = t.mock.method(AbortSignal,'timeout',() => clock.signal);
      const started = Promise.withResolvers(), late = Promise.withResolvers();
      const {send,calls,receipts} = await setup(t,request => {
        if (stage === 'headers') {
          started.resolve(request);
          return late.promise;
        }
        return new Response(new ReadableStream({
          pull(controller) {
            started.resolve(request);
            return late.promise.then(() => {
              controller.enqueue(new TextEncoder().encode('{"sentCopy":true}'));
              controller.close();
            });
          },
        }),{headers:{'Content-Type':'application/json'}});
      },transport === 'URL' ? (url,options,service) => service.fetch(new Request(url,options)) : undefined);
      const data = stage === 'body' ? {...draft(),html:'<p>Example</p>'} : draft();
      const first = send(data);
      const request = await Promise.race([started.promise,first.then(() => assert.fail('gateway was not called'))]);
      assert.deepEqual(timeout.mock.calls.map(call => call.arguments),[[35000]]);
      assert.deepEqual(receipts().map(row => row.state),['pending']);
      clock.abort();
      try {
        assert.equal(request.signal.aborted,true);
        const result = await Promise.race([first,nextTurn()]);
        assert.ok(result,'delivery must settle without waiting for the gateway');
        assert.equal(result.status,502);
        assert.deepEqual(await result.json(),{error:'mail_send_uncertain'});
      } finally {
        late.resolve(Response.json({sentCopy:true}));
        await first;
        await nextTurn();
      }
      assert.equal((await send(data)).status,409);
      assert.deepEqual(calls.map(call => call.query.requestId),[data.requestId]);
      assert.deepEqual(receipts().map(row => row.state),['uncertain']);
    });
  }
}

const outcomes = [
  ['sent with copy',() => Response.json({sentCopy:true}),201,{sentCopy:true},'sent'],
  ['sent without copy',() => Response.json({sentCopy:false}),201,{sentCopy:false},'sent'],
  ['rejected',() => Response.json({error:'mail_send_rejected'},{status:400}),502,{error:'mail_send_rejected'},'rejected'],
  ['rate limited',() => Response.json({error:'rate_limited'},{status:429}),429,{error:'rate_limited'},'rejected'],
  ['invalid JSON',() => new Response('bad'),502,{error:'mail_send_uncertain'},'uncertain'],
  ['invalid shape',() => Response.json({sentCopy:'yes'}),502,{error:'mail_send_uncertain'},'uncertain'],
  ['server failure',() => new Response('error',{status:500}),502,{error:'mail_send_uncertain'},'uncertain'],
];

for (const [name,deliver,status,body,state] of outcomes) {
  test('delivery result and replay protection when ' + name, async t => {
    const logs = [];
    for (const method of ['log','info','warn','error','debug']) {
      t.mock.method(console,method,(...args) => logs.push(args));
    }
    const {send,calls,receipts} = await setup(t,deliver);
    const data = draft();
    const response = await send(data);
    assert.equal(response.status,status);
    assert.deepEqual(await response.json(),body);
    assert.equal((await send(data)).status,409);
    assert.deepEqual(calls.map(call => call.query.requestId),[data.requestId]);
    assert.deepEqual(receipts().map(row => row.state),[state]);
    for (const value of [secret,data.to,data.subject,data.text]) {
      assert.ok(!JSON.stringify([logs,receipts()]).includes(value));
    }
  });
}

test('one delivery deadline covers the headers and the body', async t => {
  const clock = new AbortController();
  const timeout = t.mock.method(AbortSignal,'timeout',() => clock.signal);
  const reading = Promise.withResolvers();
  const {send,receipts} = await setup(t,() => new Response(new ReadableStream({
    pull(controller) { reading.resolve(controller); },
  },{highWaterMark:0}),{headers:{'Content-Type':'application/json'}}));
  const result = send(draft());
  const stream = await Promise.race([reading.promise,result.then(() => assert.fail('body was not read'))]);
  try {
    clock.abort();
    const settled = await Promise.race([result,nextTurn()]);
    assert.equal(settled?.status,502);
    assert.deepEqual(await settled.json(),{error:'mail_send_uncertain'});
    assert.deepEqual(timeout.mock.calls.map(call => call.arguments),[[35000]]);
    assert.deepEqual(receipts().map(row => row.state),['uncertain']);
  } finally {
    stream.close();
    await result;
  }
});

test('the deadline helper removes its abort listeners after success', async t => {
  const clock = new AbortController();
  t.mock.method(AbortSignal,'timeout',() => clock.signal);
  // Observe the original signal without a Request constructor adding its own listener.
  const listeners = () => getEventListeners(clock.signal,'abort');
  const {send} = await setup(t,undefined,async (_url,{signal}) => {
    assert.equal(signal,clock.signal);
    await Promise.resolve();
    assert.ok(listeners().length > 0);
    return Response.json({sentCopy:true});
  });
  assert.equal((await send(draft())).status,201);
  assert.deepEqual(listeners(),[]);
});

test('reads keep their own 15.5 s deadline when the gateway ignores cancellation', async t => {
  const clock = new AbortController();
  const timeout = t.mock.method(AbortSignal,'timeout',() => clock.signal);
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  const {id,read,calls,receipts} = await setup(t,() => {
    started.resolve();
    return late.promise;
  });
  const result = read('accounts/' + id + '/folders');
  await Promise.race([started.promise,result.then(() => assert.fail('gateway was not called'))]);
  try {
    clock.abort();
    const settled = await Promise.race([result,nextTurn()]);
    assert.equal(settled?.status,503);
    assert.deepEqual(await settled.json(),{error:'mail_unavailable'});
    assert.deepEqual(timeout.mock.calls.map(call => call.arguments),[[15500]]);
    assert.deepEqual(calls.map(call => call.action),['list-folders']);
    assert.deepEqual(receipts(),[]);
  } finally {
    late.resolve(Response.json({folders:[]}));
    await result;
  }
});

test('an already expired deadline cannot leave a delivery pending', async t => {
  t.mock.method(AbortSignal,'timeout',() => AbortSignal.abort());
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  const {send,receipts} = await setup(t,() => {
    started.resolve();
    return late.promise;
  });
  const data = draft();
  const result = send(data);
  try {
    const response = await Promise.race([result,started.promise.then(nextTurn)]);
    assert.equal(response?.status,502);
    assert.deepEqual(await response.json(),{error:'mail_send_uncertain'});
  } finally {
    late.resolve(Response.json({sentCopy:true}));
    await result;
  }
  assert.deepEqual(receipts().map(row => row.state),['uncertain']);
  assert.equal((await send(data)).status,409);
});
