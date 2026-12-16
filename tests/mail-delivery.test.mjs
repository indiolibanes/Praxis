import assert from 'node:assert/strict';
import test from 'node:test';
import { d1, migrations } from './sqlite-d1.mjs';
import { addMailbox, findMailbox, mailKey, openMailbox } from '../web/praxis/mail-accounts.mjs';
import { workspaceMailApi } from '../web/praxis/mail-workspace-api.mjs';
import { mailboxInput } from '../src/webmail-contract.mjs';

const origin = 'https://praxis.example.test';
const owner = {account:'acct_owner',role:'owner'};
const secret = 'synthetic-credential';
const draft = () => ({
  to:'recipient@example.test',subject:'Fixture',text:'Synthetic message',confirmed:true,requestId:crypto.randomUUID(),
});

async function setup(t, deliver) {
  const db = d1({schema:[...migrations,'0010_webmail.sql']});
  t.after(() => db.sql.close());
  db.sql.exec("UPDATE praxis_accounts SET status='active',email='owner@example.test' WHERE id='acct_owner'");
  const calls = [];
  const env = {
    PRAXIS_DB:db, PRAXIS_WEBMAIL_KEY:'12345678'.repeat(8), PRAXIS_WEBMAIL_ENABLED:'true',
    PRAXIS_MAIL_GATEWAY_TOKEN:'fixture-token-'.repeat(3),
    PRAXIS_MAIL_GATEWAY:{async fetch(request) {
      calls.push(await request.json());
      return deliver();
    }},
  };
  const key = await mailKey(env.PRAXIS_WEBMAIL_KEY);
  const box = mailboxInput({provider:'gmail',email:'sender@example.test',label:'Test',password:secret});
  const {id} = await addMailbox(db,key,owner.account,box);
  const path = 'accounts/' + id + '/send';
  const send = (data,identity = owner,site = origin) => workspaceMailApi(
    new Request(origin + '/api/praxis-mail/v2/' + path,{
      method:'POST',headers:{'Content-Type':'application/json',Origin:site},body:JSON.stringify(data),
    }),env,identity,path,() => assert.fail('unexpected external request'));
  const receipts = () => db.sql.prepare('SELECT * FROM praxis_webmail_sends').all();
  return {db,key,id,send,calls,receipts};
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
