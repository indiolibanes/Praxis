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
