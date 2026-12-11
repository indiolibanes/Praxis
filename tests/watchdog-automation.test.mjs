import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runWatchdogTool } from '../mcp/watchdog-tools.mjs';
import { resolveAccount } from '../src/accounts.mjs';
import { registerPush, revokePush, runNotificationHub } from '../src/watchdog/notifications.mjs';
import { watchdogApi } from '../web/praxis/watchdog-api.mjs';
import { d1, migrations } from './sqlite-d1.mjs';

const schema = [...migrations,'0010_webmail.sql','0011_watchdog.sql','0012_watchdog_mail.sql','0013_watchdog_notifications.sql'];
const account = 'acct_owner';
const member = 'acct_member';
const identity = {account,role:'owner'};
const now = new Date('2028-05-01T14:15:00Z');
const ownerMail = 'owner@example.test';
const subscriptionId = 'sample_subscription';
const renewal = {name:'Example Studio',autoRenew:true,status:'active',nextRenewalOn:'2028-05-02',
  intervalUnit:'months',intervalCount:1,amount:{minor:4900,currency:'BRL'}};

async function setup() {
  const db = d1({schema});
  await resolveAccount(db,ownerMail,ownerMail);
  db.sql.prepare(`INSERT INTO praxis_accounts(id,email,role,status,created_at,updated_at)
    VALUES (?,'member@example.test','member','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run(member);
  return db;
}
async function call(db,path,method = 'GET',payload,at = now,env = {}) {
  const origin = 'https://praxis.example.test';
  const req = new Request(origin+'/api/praxis-watchdog/v1/'+path,{method,...(payload ? {
    body:JSON.stringify(payload),headers:{Origin:origin,'Content-Type':'application/json'},
  } : {})});
  const response = await watchdogApi(req,{PRAXIS_DB:db,PRAXIS_WATCHDOG_ENABLED:'true',...env},identity,path,at);
  return {status:response.status,body:await response.json()};
}

test('MCP writes are explicitly confirmed, idempotent, revision fenced, and account scoped', async () => {
  const db = await setup();
  const env = {PRAXIS_APPLICATIONS_DB:db,PRAXIS_MCP_WATCHDOG:'true'};
  const tool = (name,values = {},actor = identity) => runWatchdogTool(env,actor,'praxis_'+name,values,now);
  const input = {id:subscriptionId,confirmed:true,data:renewal};
  await assert.rejects(tool('create_subscription',{...input,confirmed:false}),/confirmation/);
  await assert.rejects(tool('create_subscription',{...input,account:member}),/unknown/);
  assert.equal((await tool('create_subscription',input)).revision,1);
  assert.equal((await tool('create_subscription',input)).revision,1);
  assert.equal((await tool('get_subscription',{id:subscriptionId},{account:member,role:'member'})).error,'not_found');
  await tool('update_subscription',{id:subscriptionId,revision:1,confirmed:true,data:{name:'Example Studio 2'}});
  assert.equal((await tool('update_subscription',{id:subscriptionId,revision:1,confirmed:true,data:{name:'Stale'}})).error,'revision_conflict');
  assert.equal((await call(db,'subscriptions/'+subscriptionId)).body.name,'Example Studio 2');
  assert.deepEqual((await tool('list_upcoming_renewals',{days:7})).items.map(row => row.on),['2028-05-02']);
  await tool('register_unexpected_charge',{id:'sample_charge_id',subscriptionId,confirmed:true,amount:renewal.amount,chargedAt:'2028-05-01T08:00-04:00'});
  assert.equal((await tool('get_recurring_expenses_summary')).grossSpent.brl.minor,4900);
  const history = await tool('get_subscription_history',{id:subscriptionId});
  assert.equal(history.items[0].kind,'unexpected_charge');
  assert.equal(Object.hasOwn(history.items[0],'documents'),false);
  assert.equal((await call(db,'ledger','POST',{id:'future_charge_id',subscriptionId,data:{
    kind:'charge',amount:renewal.amount,occurredAt:'2028-05-03',
  }})).status,400);
});

test('Web Push uses encrypted subscriptions, deduplicates delivery and revokes an expired device', async () => {
  const db = await setup();
  const vapid = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const subscriber = await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const base64 = input => Buffer.from(input).toString('base64url');
  const data = {endpoint:'https://fcm.googleapis.com/fcm/send/synthetic-device-key',expirationTime:null,keys:{
    p256dh:base64(await crypto.subtle.exportKey('raw',subscriber.publicKey)),auth:base64(new Uint8Array(16).fill(2)),
  }};
  const env = {
    PRAXIS_DB:db,PRAXIS_WATCHDOG_ENABLED:'true',PRAXIS_WATCHDOG_PUSH:'true',PRAXIS_WATCHDOG_PUSH_KEY:'1'.repeat(64),
    PRAXIS_WATCHDOG_VAPID_PUBLIC:base64(await crypto.subtle.exportKey('raw',vapid.publicKey)),
    PRAXIS_WATCHDOG_VAPID_PRIVATE:(await crypto.subtle.exportKey('jwk',vapid.privateKey)).d,
    PRAXIS_WATCHDOG_VAPID_SUBJECT:'mailto:push@example.test',
  };
  for (const invalid of ['https://127.0.0.1/fcm/send/private','https://fcm.googleapis.com.evil.test/fcm/send/fake']) {
    await assert.rejects(registerPush(env,account,{...data,endpoint:invalid},now),/invalid_push_endpoint/);
  }
  await registerPush(env,account,data,new Date(+now-1000));
  const stored = db.sql.prepare('SELECT encrypted FROM praxis_watchdog_push_devices').get().encrypted;
  assert.doesNotMatch(stored,/google|synthetic|example/);
  assert.doesNotMatch(JSON.stringify((await call(db,'data')).body),/encrypted|synthetic-device-key/);
  await call(db,'subscriptions','POST',{id:subscriptionId,data:renewal});
  const sent = [];
  const send = async (url,options) => {
    sent.push({url,options});
    return new Response(null,{status:201});
  };
  await runNotificationHub(env,now,send);
  await runNotificationHub(env,now,send);
  assert.equal(sent.length,1);
  assert.equal(sent[0].url,data.endpoint);
  assert.match(sent[0].options.headers.authorization,/^vapid /);
  assert.equal(sent[0].options.headers['content-encoding'],'aes128gcm');
  assert.doesNotMatch(Buffer.from(sent[0].options.body).toString(),/Example Studio|BRL|4900/);
  const later = new Date(+now+3600_000);
  await call(db,'subscriptions','POST',{id:'another_subscription',data:renewal},later);
  await runNotificationHub(env,later,async () => new Response(null,{status:410}));
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_watchdog_push_devices').get().n,0);
  await revokePush(db,account,{endpoint:data.endpoint});
});

test('digest delivery requires a verified target and preserves retry identity', async () => {
  const db = await setup();
  const prefs = {timeZone:'America/Campo_Grande',offsets:[1,0],retentionDays:90,digest:'daily',priorityEmail:'other@example.test'};
  const env = {PRAXIS_DB:db,PRAXIS_WATCHDOG_ENABLED:'true',PRAXIS_WATCHDOG_EMAIL:'true',
    PRAXIS_WATCHDOG_DIGEST_KEY:'test-key',PRAXIS_WATCHDOG_DIGEST_FROM:'sender@example.test'};
  assert.equal((await call(db,'settings','PUT',{revision:0,data:prefs})).status,200);
  await call(db,'subscriptions','POST',{id:subscriptionId,data:renewal});
  const requests = [];
  await runNotificationHub(env,now,async () => { throw new Error('unapproved target'); });
  const digest = (await call(db,'digest')).body.latest;
  assert.equal(digest.email_state,'disabled');
  assert.equal(digest.upcoming,1);
  await call(db,'settings','PUT',{revision:1,data:{...prefs,priorityEmail:ownerMail}});
  const tomorrow = new Date(+now+86_400_000);
  const fetcher = async (url,options) => {
    requests.push({url,options});
    return new Response(null,{status:requests.length === 1 ? 429 : 201});
  };
  await runNotificationHub(env,tomorrow,fetcher);
  await runNotificationHub(env,new Date(+tomorrow+3600_000),fetcher);
  await runNotificationHub(env,new Date(+tomorrow+7200_000),fetcher);
  assert.equal(requests.length,2);
  assert.equal(requests[0].options.headers['Idempotency-Key'],requests[1].options.headers['Idempotency-Key']);
  assert.equal(requests[0].options.body,requests[1].options.body);
  assert.doesNotMatch(requests[0].options.body,/Example Studio|4900/);
  assert.equal((await call(db,'digest')).body.latest.email_state,'sent');
});
