import assert from 'node:assert/strict';
import { test } from 'node:test';
import { financialCalendar, financialSummary, projectedRenewals } from '../src/watchdog/finance.mjs';
import { defaultSettings, subscription } from '../src/watchdog/model.mjs';

const b = (minor,currency = 'BRL',fx = null) => ({minor,currency,fx});
const today = '2028-02-28';
const amount = b(12000,'USD',{brlMinor:60000,date:'2028-02-01',source:'Synthetic reference'});
const first = {...subscription({name:'Example Studio',category:'Design',nextRenewalOn:'2028-02-29',
  intervalUnit:'months',intervalCount:12,amount,autoRenew:true}),id:'studio'};
const second = {...subscription({name:'Example Library',category:'Reading',nextRenewalOn:'2028-02-28',
  intervalUnit:'months',intervalCount:1,amount:b(1200),autoRenew:true}),id:'library'};
const third = {...subscription({name:'Example Archive',nextRenewalOn:'2028-03-10',
  intervalUnit:'months',intervalCount:1,amount:b(2500,'EUR'),autoRenew:null}),id:'archive'};
const state = { subscriptions:[first,second,third], settings:defaultSettings,
  ledger:[
    {kind:'charge',amount:b(2000),occurredAt:'2028-02-15T02:00:00Z',subscription_id:'library'},
    {kind:'charge',amount:b(1800),occurredAt:'2028-01-21',subscription_id:'library'},
    {kind:'charge',amount:b(7000),occurredAt:'2028-03-01',subscription_id:'library'},
    {kind:'price_change',amount:b(2200),occurredAt:'2028-02-15',subscription_id:'library'},
    {kind:'avoided_charge',amount:b(900),occurredAt:'2028-02-15',subscription_id:'library'},
  ],
  cases:[
    {kind:'refund',status:'approved',amount:b(3000),subscription_id:'library'},
    {kind:'refund',status:'received',receivedAmount:b(1500),receivedAt:'2028-02-17T02:00:00Z',subscription_id:'library'},
    {kind:'refund',status:'refused',amount:b(8000),subscription_id:'library'},
  ],
};

test('monthly equivalent, projected windows and confirmed outcomes are computed independently', () => {
  const report = financialSummary(state,today);
  assert.deepEqual(report.monthlyEquivalent.amounts,[b(1200),b(1000,'USD')].map(({fx,...rest}) => rest));
  assert.equal(report.monthlyEquivalent.brl.minor,6200);
  assert.deepEqual(report.windows[7].amounts.map(item => item.currency),['BRL','USD']);
  assert.equal(report.windows[30].unconverted,1);
  assert.equal(report.windows.year.count,14);
  assert.equal(report.unconfirmedRecurrence,1);
  assert.equal(report.grossSpent.brl.minor,3800);
  assert.equal(report.spentThisMonth.brl.minor,2000);
  assert.equal(report.pending.brl.minor,3000);
  assert.equal(report.refunded.brl.minor,1500);
  assert.equal(report.avoided.brl.minor,900);
  assert.equal(report.priceHistory.length,1);
  assert.equal(report.history[0].name,'2028-02');
});

test('calendar distinguishes past charges, refunds and future unverified projections', () => {
  const report = financialCalendar(state,'2028-02-01','2028-03-31',today);
  assert.equal(report.find(item => item.kind === 'charge').on,'2028-02-14');
  assert.equal(report.find(item => item.kind === 'received').on,'2028-02-16');
  assert.equal(report.find(item => item.on === '2028-03-28').projection,true);
  assert.equal(projectedRenewals([third],'2028-04-01','2028-04-30',today).length,0);
  assert.equal(projectedRenewals([{...second,accessEndsOn:'2028-03-15'}],today,'2028-04-30').length,1);
  const duplicates = financialSummary({...state,subscriptions:[...state.subscriptions,{...first,id:'studio-other',email:'other@example.test'}]},today);
  assert.equal(duplicates.redundant[0].length,2);
});
