import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveAccount } from '../src/accounts.mjs';
import { canRenew, defaultSettings, nextCycle, renewalAt, subscription } from '../src/watchdog/model.mjs';
import { dueAlerts, runWatchdog } from '../src/watchdog/sentinel.mjs';
import { watchdogApi } from '../web/praxis/watchdog-api.mjs';
import { d1, migrations } from './sqlite-d1.mjs';

const owner = {account:'acct_owner',role:'owner'};
const member = {account:'acct_member',role:'member'};
const origin = 'https://praxis.example.test';
const now = new Date('2028-02-26T18:00:00Z');
const id = 'synthetic_subscription';
const caseId = 'synthetic_refund_case';
const schema = [...migrations,'0010_webmail.sql','0011_watchdog.sql','0012_watchdog_mail.sql','0013_watchdog_notifications.sql'];
const initial = {name:'Example Notes',status:'active',autoRenew:true,nextRenewalOn:'2028-02-29',anchorDay:31,
  intervalUnit:'months',intervalCount:1,amount:{minor:4900,currency:'BRL'},email:'test@example.test'};
const env = db => ({PRAXIS_DB:db,PRAXIS_WATCHDOG_ENABLED:'true'});
const setup = async db => {
  await resolveAccount(db,'owner@example.test','owner@example.test');
  db.sql.prepare(`INSERT INTO praxis_accounts(id,email,role,status,created_at,updated_at)
    VALUES(?,'member@example.test','member','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run(member.account);
};
async function api(db,path,method = 'GET',body,identity = owner,site = origin,at = now) {
  const request = new Request(origin+'/api/praxis-watchdog/v1/'+path,{method,
    ...(body == null ? {} : {body:JSON.stringify(body),headers:{'Content-Type':'application/json',Origin:site}}),
  });
  const response = await watchdogApi(request,env(db),identity,path.split('?')[0],at);
  return {status:response.status,body:await response.json(),headers:response.headers};
}

test('renewals keep the calendar anchor, respect leap years and skip unsupported guesses', () => {
  const monthly = subscription(initial);
  assert.equal(renewalAt(monthly,1),'2028-03-31');
  assert.equal(renewalAt(monthly,2),'2028-04-30');
  assert.equal(renewalAt(monthly,3),'2028-05-31');
  const annual = subscription({...initial,anchorDay:29,intervalCount:12});
  assert.equal(renewalAt(annual,1),'2029-02-28');
  assert.equal(renewalAt(annual,4),'2032-02-29');
  assert.equal(nextCycle(monthly,'2028-12-31'),10);
  assert.equal(nextCycle({...monthly,autoRenew:null},'2028-03-01'),null);
  assert.equal(nextCycle(subscription({...initial,intervalUnit:'days',intervalCount:7}),'2028-03-15'),3);
  assert.equal(canRenew(subscription({...initial,autoRenew:false,status:'renewal_disabled'})),false);
  assert.throws(() => subscription({...initial,nextRenewalOn:'2027-02-29'}));
});

test('registry, price history and cases are durable on an independent database connection', async () => {
  const directory = mkdtempSync(join(tmpdir(),'praxis-watchdog-'));
  try {
    const path = join(directory,'private.sqlite');
    let db = d1({path,schema});
    await setup(db);
    const created = await api(db,'subscriptions','POST',{id,data:initial});
    assert.equal(created.status,201);
    assert.match(created.headers.get('Cache-Control'),/no-store/);
    assert.equal((await api(db,'subscriptions','POST',{id,data:initial})).status,200);
    assert.equal((await api(db,'subscriptions','POST',{id,data:{...initial,name:'Different'}})).status,409);
    const edit = await api(db,'subscriptions/'+id,'PUT',{revision:1,data:{...initial,amount:{minor:5100,currency:'BRL'}}});
    assert.equal(edit.status,200);
    assert.equal((await api(db,'subscriptions/'+id,'PUT',{revision:1,data:initial})).status,409);
    const ledger = {kind:'charge',amount:{minor:4900,currency:'BRL'},occurredAt:'2028-02-25'};
    assert.equal((await api(db,'ledger','POST',{id:'synthetic_ledger',subscriptionId:id,data:ledger})).status,201);
    const details = {kind:'refund',status:'awaiting_response',amount:ledger.amount,
      chargedAt:'2028-02-25T15:58-04:00',notifiedOn:'2028-02-18'};
    assert.equal((await api(db,'cases','POST',{id:caseId,subscriptionId:id,data:details})).status,201);
    assert.equal((await api(db,'cases/'+caseId,'PUT',{revision:1,data:{...details,status:'approved',receivedAmount:ledger.amount}})).status,400);
    assert.equal((await api(db,'cases/'+caseId,'PUT',{revision:1,data:{...details,status:'received',
      receivedAt:'2028-02-26T13:00-04:00',receivedAmount:{minor:3900,currency:'BRL'}}})).status,200);
    db.sql.close();
    db = d1({path,initialize:false});
    assert.equal((await api(db,'subscriptions/'+id)).body.amount.minor,5100);
    assert.equal((await api(db,'cases/'+caseId)).body.chargedAt,'2028-02-25T19:58:00.000Z');
    assert.equal((await api(db,'cases/'+caseId)).body.receivedAmount.minor,3900);
    assert.equal((await api(db,'cases/'+caseId,'PUT',{revision:2,data:details})).status,409);
    const snapshot = (await api(db,'data')).body;
    assert.deepEqual(snapshot.ledger.map(entry => entry.kind).sort(),['charge','price_change']);
    assert.equal(snapshot.ledger.find(entry => entry.kind === 'price_change').previousAmount.minor,4900);
    assert.equal(snapshot.ledger.find(entry => entry.kind === 'charge').amount.minor,4900);
    assert.ok(snapshot.audit.length >= 6);
    assert.deepEqual(db.sql.prepare('PRAGMA foreign_key_check').all(),[]);
    db.sql.close();
  } finally { rmSync(directory,{recursive:true,force:true}); }
});

test('late discovery delivers the closest valid alert at once, cron deduplicates and a dismissal keeps intent', async () => {
  const db = d1({schema});
  await setup(db);
  assert.deepEqual(dueAlerts(subscription(initial),defaultSettings,now).map(item => item.offsetDays),[3]);
  await api(db,'subscriptions','POST',{id,data:initial});
  let alerts = (await api(db,'alerts')).body.items;
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].offset_days,3);
  assert.equal((await api(db,'alerts','PATCH',{subscriptionId:id,kind:'renewal',dueOn:alerts[0].due_on,
    offsetDays:3,action:'dismissed'})).status,200);
  assert.equal((await api(db,'subscriptions/'+id)).body.intent,'undecided');
  const tomorrow = new Date('2028-02-29T03:15:00Z');
  await runWatchdog(env(db),tomorrow,tomorrow);
  await runWatchdog(env(db),tomorrow,tomorrow);
  alerts = (await api(db,'alerts','GET',null,owner,origin,tomorrow)).body.items;
  assert.equal(alerts[0].offset_days,1);
  assert.equal(alerts[0].severity,'critical');
  const today = new Date('2028-02-29T04:15:00Z');
  await runWatchdog(env(db),today,today);
  assert.equal((await api(db,'alerts','GET',null,owner,origin,today)).body.items[0].offset_days,0);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_watchdog_alerts').get().n,3);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_watchdog_runs').get().n,2);
  await api(db,'subscriptions/'+id,'PUT',{revision:1,data:{...initial,autoRenew:false,status:'renewal_disabled'}});
  assert.equal((await api(db,'alerts','GET',null,owner,origin,today)).body.items.length,0);
});

test('a transient scheduler error recovers without duplicating persisted alerts', async () => {
  const db = d1({schema});
  await setup(db);
  await api(db,'subscriptions','POST',{id,data:{...initial,nextRenewalOn:'2028-03-05'}});
  const batch = db.batch;
  let faults = 0;
  db.batch = async queries => { if (faults++ === 0) throw new Error('synthetic D1 error'); return batch(queries); };
  await runWatchdog(env(db),now,now);
  assert.deepEqual({...db.sql.prepare('SELECT status,attempts FROM praxis_watchdog_runs').get()},{status:'completed',attempts:2});
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_watchdog_alerts').get().n,1);
});

test('account isolation, same-origin writes, masked payments, and explicit erasure', async () => {
  const db = d1({schema});
  await setup(db);
  assert.equal((await api(db,'subscriptions','POST',{id,data:initial},owner,'https://attacker.example.test')).status,403);
  assert.equal((await api(db,'subscriptions','POST',{id,data:{...initial,paymentLast4:'1234567890123456'}})).status,400);
  assert.equal((await api(db,'subscriptions','POST',{id,data:{...initial,cancellationUrl:'javascript:alert(1)'}})).status,400);
  await api(db,'subscriptions','POST',{id,data:initial});
  assert.equal((await api(db,'subscriptions/'+id,'GET',null,member)).status,404);
  assert.equal((await api(db,'subscriptions/'+id,'PUT',{revision:1,data:initial},member)).status,404);
  assert.equal((await api(db,'cases','POST',{id:caseId,subscriptionId:id,data:{kind:'refund'}},member)).status,404);
  assert.equal((await api(db,'subscriptions','POST',{id,data:{...initial,name:'Independent'}},member)).status,201);
  assert.equal((await api(db,'data','DELETE',{confirm:true})).status,400);
  assert.equal((await api(db,'data','DELETE',{confirm:'erase_watchdog_data'})).status,200);
  assert.ok(Object.values((await api(db,'data')).body).every(items => items.length === 0));
  assert.equal((await api(db,'subscriptions/'+id,'GET',null,member)).body.name,'Independent');
});

async function registry(t) {
  const db = d1({schema});
  t.after(() => db.sql.close());
  await setup(db);
  assert.equal((await api(db,'subscriptions','POST',{id,data:initial})).status,201);
  return db;
}

test('Watchdog calendar accepts the 366-day boundary and excludes other accounts', async t => {
  const db = await registry(t);
  const range = 'calendar?from=2028-01-01&to=2029-01-01';
  const calendar = await api(db,range);
  assert.equal(calendar.status,200);
  assert.ok(calendar.body.items.some(item=>item.subscriptionId===id && item.service===initial.name));
  assert.deepEqual((await api(db,range,'GET',null,member)).body.items,[]);
  for (const dates of ['from=2028-01-01&to=2029-01-02','from=2028-02-29&to=2028-02-28','from=2028-02-30&to=2028-03-01']) {
    assert.equal((await api(db,'calendar?'+dates)).status,400);
  }
});

test('ledger date and instant limits follow the account day and the exact current instant', async t => {
  const db = await registry(t);
  const at = new Date('2028-02-27T02:00:00Z');
  const post = (key,occurredAt) => api(db,'ledger','POST',{id:key,subscriptionId:id,
    data:{kind:'charge',amount:initial.amount,occurredAt}},owner,origin,at);
  assert.equal((await post('fixture_day_01','2028-02-27')).status,400);
  assert.equal((await post('fixture_time_01','2028-02-27T02:00:00.001Z')).status,400);
  assert.equal((await post('fixture_day_01','2028-02-26')).status,201);
  assert.equal((await post('fixture_time_01',at.toISOString())).status,201);
  assert.equal((await api(db,'ledger?subscriptionId='+id)).body.items.length,2);
  assert.deepEqual((await api(db,'ledger?subscriptionId='+id,'GET',null,member)).body.items,[]);
});

test('confirmed refund amounts and timestamps cannot be rewritten', async t => {
  const db = await registry(t);
  const data = {kind:'refund',status:'received',amount:initial.amount,
    receivedAmount:{minor:3900,currency:'BRL'},receivedAt:now.toISOString()};
  const create = value => api(db,'cases','POST',{id:caseId,subscriptionId:id,data:value});
  assert.equal((await create({...data,receivedAt:new Date(+now+1).toISOString()})).status,400);
  assert.equal((await create(data)).status,201);
  for (const change of [{receivedAmount:initial.amount},{receivedAt:new Date(+now-1).toISOString()},
    {amount:{minor:5100,currency:'BRL'}}]) {
    const result = await api(db,'cases/'+caseId,'PUT',{revision:1,data:{...data,...change}});
    assert.equal(result.status,409);
    assert.equal(result.body.error,'receipt_already_confirmed');
  }
  const saved = (await api(db,'cases/'+caseId)).body;
  assert.equal(saved.revision,1);
  assert.equal(saved.receivedAmount.minor,3900);
  assert.equal((await api(db,'summary')).body.refunded.brl.minor,3900);
});

test('snoozing enforces both time boundaries and cannot reopen a resolved alert', async t => {
  const db = await registry(t);
  const [row] = (await api(db,'alerts')).body.items;
  const key = {subscriptionId:id,kind:row.kind,dueOn:row.due_on,offsetDays:row.offset_days};
  const snooze = ms => api(db,'alerts','PATCH',{...key,action:'snoozed',until:new Date(+now+ms).toISOString()});
  const limit = 30*86400000;
  assert.equal((await snooze(0)).status,400);
  assert.equal((await snooze(limit+1)).status,400);
  assert.equal((await snooze(limit)).status,200);
  assert.deepEqual((await api(db,'alerts')).body.items,[]);
  const resolve = () => api(db,'alerts','PATCH',{...key,action:'resolved'});
  assert.equal((await resolve()).status,200);
  assert.equal((await resolve()).status,200);
  assert.equal((await snooze(1000)).status,409);
});

test('a stale delete cannot remove a revision or its linked case', async t => {
  const db = await registry(t);
  await api(db,'cases','POST',{id:caseId,subscriptionId:id,data:{kind:'refund'}});
  const path = 'subscriptions/'+id;
  assert.equal((await api(db,path,'PUT',{revision:1,data:{...initial,name:'Updated'}})).status,200);
  assert.equal((await api(db,path,'DELETE',{revision:1})).status,409);
  assert.equal((await api(db,path,'DELETE',{revision:2},member)).status,404);
  assert.equal((await api(db,'cases/'+caseId)).status,200);
  assert.equal((await api(db,path)).body.revision,2);
});

test('evidence review is account scoped and only an identical decision replays', async t => {
  const db = await registry(t);
  const ref = 'a'.repeat(64);
  const insert = db.sql.prepare(`INSERT INTO praxis_watchdog_evidence
    (account_id,id,content_key,data,created_at,updated_at) VALUES(?,?,?,'{}',?,?)`);
  for (const actor of [owner,member]) insert.run(actor.account,ref,ref,now.toISOString(),now.toISOString());
  const decide = (actor,state) => api(db,'evidence/'+ref,'PATCH',{state},actor);
  assert.equal((await decide(owner,'pending')).status,400);
  assert.equal((await decide(owner,'reviewed')).status,200);
  assert.equal((await decide(owner,'reviewed')).status,200);
  assert.equal((await decide(owner,'dismissed')).status,404);
  assert.equal((await decide(member,'dismissed')).status,200);
  const state = db.sql.prepare('SELECT state FROM praxis_watchdog_evidence WHERE account_id=? AND id=?');
  assert.equal(state.get(owner.account,ref).state,'reviewed');
  assert.equal(state.get(member.account,ref).state,'dismissed');
});

test('disabled mail and push integrations refuse writes without reaching a provider', async t => {
  const provider = t.mock.method(globalThis,'fetch',async () => { throw new Error('unexpected provider call'); });
  const db = await registry(t);
  assert.deepEqual((await api(db,'mail-sources')).body,{enabled:false,items:[]});
  for (const [path,error] of [['mail-sources','mail_unavailable'],['push','push_unavailable']]) {
    const result = await api(db,path,'PUT',{});
    assert.equal(result.status,503);
    assert.equal(result.body.error,error);
  }
  assert.equal(provider.mock.callCount(),0);
});
