import assert from 'node:assert/strict';
import test from 'node:test';
import { financialCalendar, financialSummary } from '../src/watchdog/finance.mjs';
import { defaultSettings, subscription, transaction } from '../src/watchdog/model.mjs';
import { recognizeMail } from '../src/watchdog/recognition.mjs';
import { dueAlerts, insertAlerts } from '../src/watchdog/sentinel.mjs';
import { d1, migrations } from './sqlite-d1.mjs';

const today = '2028-02-29';
const now = new Date(today + 'T15:00:00Z');
const recurring = { name:'Example', status:'active', autoRenew:true, nextRenewalOn:today,
  intervalUnit:'months', intervalCount:1, anchorDay:31 };

test('monthly totals distinguish free, unpriced and missing FX amounts', () => {
  const subscriptions = [null, {minor:0,currency:'BRL'}, {minor:500,currency:'EUR'},
    {minor:100,currency:'USD',fx:{brlMinor:520,source:'fixture',date:today}}]
    .map((amount,index) => ({...subscription({...recurring,amount}),id:String(index)}));
  const state = {subscriptions, settings:defaultSettings, ledger:[], cases:[]};
  assert.deepEqual(financialSummary(state,today).monthlyEquivalent,{
    amounts:[{currency:'BRL',minor:0},{currency:'EUR',minor:500},{currency:'USD',minor:100}],
    brl:{currency:'BRL',minor:520}, count:4, unpriced:1, unconverted:1,
  });
});

test('local midnight and the access cutoff bound both calendar and alerts', () => {
  const item = {...subscription({...recurring,accessEndsOn:today}),id:'example'};
  const ledger = ['2028-03-01T03:59:59Z','2028-03-01T04:00:00Z'].map(occurredAt => ({
    ...transaction({kind:'charge',amount:{minor:100,currency:'BRL'},occurredAt}),subscription_id:item.id,
  }));
  const state = {subscriptions:[item],settings:defaultSettings,ledger,cases:[]};
  assert.deepEqual(financialCalendar(state,today,today,today).map(e => [e.kind,e.days]),[['accessEnd',0],['charge',0]]);
  assert.equal(financialSummary(state,today).grossSpent.count,1);
  assert.deepEqual(dueAlerts(item,defaultSettings,now),[]);
  assert.deepEqual(dueAlerts({...item,accessEndsOn:null},defaultSettings,now),
    [{kind:'renewal',on:today,offsetDays:0,severity:'critical'}]);
});

test('recognition preserves ambiguity without guessing a numeric date or exposing a sender address', () => {
  const result = recognizeMail({subject:'Refund approved',from:[{address:'person@EXAMPLE.test'}],
    text:'03/04/2028, February 29, 2028. USD 10.00 and EUR 12.00.'});
  assert.equal(result.senderDomain,'example.test');
  assert.equal(result.kind,'refund');
  assert.deepEqual(result.dates,[today]);
  assert.deepEqual(result.amounts,[{currency:'USD',minor:1000},{currency:'EUR',minor:1200}]);
  assert.equal(result.ambiguity,true);
  assert.ok(!JSON.stringify(result).includes('person@'));
});

test('alert writes recheck revision and account status and deduplicate a repeat', async t => {
  const db = d1({schema:[...migrations,'0010_webmail.sql','0011_watchdog.sql']});
  t.after(() => db.sql.close());
  const record = {id:'example',data:JSON.stringify(subscription(recurring)),revision:1};
  db.sql.exec(`INSERT INTO praxis_accounts(id,email,role,status,created_at,updated_at)
    VALUES('example','test@example.test','member','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
  db.sql.prepare(`INSERT INTO praxis_watchdog_subscriptions VALUES('example','example',2,?,'hash',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`).run(record.data);
  const write = revision => insertAlerts(db,'example',{...record,revision},defaultSettings,now)[0].run();
  assert.equal((await write(1)).meta.changes,0);
  db.sql.exec("UPDATE praxis_accounts SET status='disabled' WHERE id='example'");
  assert.equal((await write(2)).meta.changes,0);
  db.sql.exec("UPDATE praxis_accounts SET status='active' WHERE id='example'");
  assert.equal((await write(2)).meta.changes,1);
  assert.equal((await write(2)).meta.changes,0);
});
