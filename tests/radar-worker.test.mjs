import assert from 'node:assert/strict';
import test from 'node:test';
import { inviteAccount, OWNER_ACCOUNT, resolveAccount } from '../src/accounts.mjs';
import { pilotProfile, saveRadarProfile } from '../src/radar-profile.mjs';
import worker, { runPersonalRadar } from '../web/radar/worker.mjs';
import { d1, migrations } from './sqlite-d1.mjs';

const at = new Date('2028-02-29T12:15:00Z');
const scheduledTime = +at;
const enabled = {PRAXIS_PERSONAL_RADAR:'true'};
const mail = {PRAXIS_RADAR_RESEND_KEY:'fixture',PRAXIS_RADAR_FROM:'Radar <radar@example.test>'};
const schema = [...migrations,'0010_webmail.sql','0011_watchdog.sql','0012_watchdog_mail.sql','0013_watchdog_notifications.sql'];

function fixture(t) {
  const db = d1({schema});
  t.after(()=>db.sql.close());
  return {db,env:{...enabled,PRAXIS_DB:db}};
}

function schedule(env) {
  const tasks = [];
  worker.scheduled({scheduledTime},env,{waitUntil(task){tasks.push(task);}});
  assert.equal(tasks.length,3);
  return Promise.allSettled(tasks);
}

function sources(count) {
  const feeds = Array.from({length:count},(_,i)=>({
    id:'feed-'+i, label:'Partner '+i, kind:'partner', endpoint:'https://feeds.example.com/'+i,
    tokenBinding:'FIXTURE_TOKEN', hosts:['jobs.example.com'],
  }));
  return {PRAXIS_RADAR_SOURCES:JSON.stringify(feeds),FIXTURE_TOKEN:'synthetic'};
}

async function enableDigest(db) {
  const email='member@example.test';
  await inviteAccount(db,OWNER_ACCOUNT,{email});
  const account=await resolveAccount(db,email,'owner@example.test');
  await saveRadarProfile(db,account.id,{...pilotProfile,revision:0,email:true},at);
  return account.id;
}

test('disabled or unbound scheduled jobs perform no I/O', async t => {
  const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('unexpected call');});
  let reads=0;
  const db={prepare(){reads++;throw new Error('unexpected query');}};
  for (const env of [{PRAXIS_DB:db,PRAXIS_PERSONAL_RADAR:'false'},
    {...enabled,PRAXIS_WATCHDOG_ENABLED:'true',PRAXIS_WATCHDOG_MAIL:'true'}]) {
    const results=await schedule(env);
    assert.ok(results.every(task=>task.status==='fulfilled'));
  }
  assert.equal(network.mock.callCount(),0);
  assert.equal(reads,0);
});

test('scheduled Radar uses event time for expiry and the 09:00 UTC collection boundary', async t => {
  const {db,env}=fixture(t);
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(new URL(url).searchParams.get('uf'));
    return new Response(null,{status:204});
  });
  db.sql.exec(`INSERT INTO praxis_radar_sources VALUES('old','Old','partner',NULL,'complete','2028-02-28','2028-02-28T09:00:00.000Z');
    INSERT INTO praxis_radar_postings(source_id,external_id,identity,url,title,company,uf,ends_at,verified_at,checked_at,scan_day)
    VALUES('old','a','a','https://example.test/a','Role','Office','MS','2028-02-29T08:59:59.999Z','x','x','2028-02-28')`);
  for (const stamp of ['2028-02-29T08:59:59.999Z','2028-02-29T09:00:00.000Z']) {
    const tasks=[];
    worker.scheduled({scheduledTime:Date.parse(stamp)},env,{waitUntil(p){tasks.push(p);}});
    await Promise.all(tasks);
    assert.equal(db.sql.prepare('SELECT count(*) n FROM praxis_radar_postings').get().n,0);
    if (!calls.length) assert.equal(db.sql.prepare('SELECT id FROM praxis_radar_sources').get().id,'old');
    assert.equal(calls.length,stamp.includes('08:59')?0:2);
  }
  assert.deepEqual(calls.sort(),['MS','SP']);
  assert.deepEqual(db.sql.prepare('SELECT id FROM praxis_radar_sources ORDER BY id').all().map(r=>r.id),['pncp-ms','pncp-sp']);
});

test('collection starts at most four sources together and waits for the slowest in each batch', async t => {
  const {env,db}=fixture(t);
  const started=[],release=[];
  // This SQLite stand-in has one connection. Queue only transactions, leaving all fetches concurrent.
  const batch=db.batch.bind(db);
  let pending=Promise.resolve();
  db.batch=queries=>{
    const result=pending.then(()=>batch(queries));
    pending=result.catch(()=>{});
    return result;
  };
  const run=runPersonalRadar({...env,...sources(4)},at,async (address,options)=>{
    const url=new URL(address);
    started.push(url.hostname);
    await new Promise(resolve=>release.push(resolve));
    if (url.hostname==='pncp.gov.br') return new Response(null,{status:204});
    assert.equal(options.headers.Authorization,'Bearer synthetic');
    return Response.json({version:1,observed_at:at.toISOString(),complete:true,items:[]});
  });
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  await tick();
  assert.equal(started.length,4);
  release.slice(0,3).forEach(done=>done());
  await tick();
  assert.equal(started.length,4);
  release[3]();
  await tick();
  assert.equal(started.length,6);
  release.slice(4).forEach(done=>done());
  await run;
  assert.equal(db.sql.prepare("SELECT count(*) n FROM praxis_radar_sources WHERE state='complete'").get().n,6);
});

test('same-day rerun retries only the failed source', async t => {
  const {env,db}=fixture(t);
  const calls=[];
  const fetcher=async url=>{
    const uf=new URL(url).searchParams.get('uf');
    calls.push(uf);
    return new Response(null,{status:uf==='MS' && calls.filter(x=>x==='MS').length===1 ? 503 : 204});
  };
  await runPersonalRadar(env,at,fetcher);
  assert.equal(db.sql.prepare("SELECT state FROM praxis_radar_sources WHERE id='pncp-ms'").get().state,'failed');
  await runPersonalRadar(env,new Date(+at+3600000),fetcher);
  assert.deepEqual(calls.sort(),['MS','MS','SP']);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM praxis_radar_sources WHERE state='complete'").get().n,2);
});

test('incomplete sender settings never queue a digest and a completed day is not sent twice', async t => {
  const {db,env}=fixture(t);
  const id=await enableDigest(db);
  const deliveries=[];
  const fetcher=async (url,options)=>{
    if (new URL(url).hostname==='api.resend.com') deliveries.push(options);
    return new Response(null,{status:204});
  };
  for (const partial of [{PRAXIS_RADAR_FROM:mail.PRAXIS_RADAR_FROM},{PRAXIS_RADAR_RESEND_KEY:mail.PRAXIS_RADAR_RESEND_KEY}])
    await runPersonalRadar({...env,...partial},at,fetcher);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM praxis_radar_deliveries').get().n,0);
  assert.equal(deliveries.length,0);
  for (const time of [at,new Date(+at+3600000)]) await runPersonalRadar({...env,...mail},time,fetcher);
  assert.equal(deliveries.length,1);
  assert.equal(deliveries[0].headers['Idempotency-Key'],'praxis-radar/'+id+'/2028-02-29');
  assert.deepEqual(JSON.parse(deliveries[0].body).to,['member@example.test']);
  assert.equal(db.sql.prepare('SELECT payload FROM praxis_radar_deliveries').get().payload,null);
});

test('invalid Radar bindings leave both Watchdog tasks independent and the scheduled run deduplicated', async t => {
  const {db,env}=fixture(t);
  t.mock.timers.enable({apis:['Date'],now:scheduledTime});
  const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('unexpected call');});
  const config={...env,...sources(1),FIXTURE_TOKEN:db,PRAXIS_WATCHDOG_ENABLED:'true',PRAXIS_WATCHDOG_MAIL:'true'};
  for (let i=0;i<2;i++) {
    const tasks=await schedule(config);
    assert.deepEqual(tasks.map(task=>task.status),['rejected','fulfilled','fulfilled']);
    assert.match(tasks[0].reason.message,/unconfigured radar source/);
  }
  const runs=db.sql.prepare('SELECT * FROM praxis_watchdog_runs').all();
  assert.equal(runs.length,1);
  assert.equal(runs[0].scheduled_at,at.toISOString());
  assert.equal(runs[0].status,'completed');
  assert.equal(runs[0].attempts,1);
  assert.equal(network.mock.callCount(),0);
});

test('Watchdog runs before notifications and mail scanning remains separately gated', async t => {
  const {db}=fixture(t);
  t.mock.timers.enable({apis:['Date'],now:scheduledTime});
  const events=[];
  const prepare=db.prepare.bind(db);
  t.mock.method(db,'prepare',sql=>{
    if (sql.includes('FROM praxis_watchdog_mail_sources')) events.push('mail');
    if (sql.includes('FROM praxis_watchdog_settings p')) {
      events.push(db.sql.prepare('SELECT status FROM praxis_watchdog_runs').get()?.status);
    }
    return prepare(sql);
  });
  const config={PRAXIS_DB:db,PRAXIS_WATCHDOG_ENABLED:'true'};
  for (const flag of ['false','true']) {
    const results=await schedule({...config,PRAXIS_WATCHDOG_MAIL:flag});
    assert.deepEqual(results.map(task=>task.status),['fulfilled','fulfilled','fulfilled']);
    assert.deepEqual(events,flag==='false'?['completed']:['completed','mail','completed']);
  }
});

test('the hourly run clears stale queued content exactly at twelve hours even with mail disabled', async t => {
  const {db,env}=fixture(t);
  const id=await enableDigest(db);
  const created=new Date('2028-02-28T18:15:00Z');
  db.sql.prepare(`INSERT INTO praxis_radar_deliveries(account_id,day,revision,state,payload,created_at)
    VALUES(?,?,1,'queued','{}',?)`).run(id,'2028-02-28',created.toISOString());
  const read=()=>db.sql.prepare('SELECT state,payload FROM praxis_radar_deliveries').get();
  const deadline=+created+12*3600000;
  const network=t.mock.fn(async()=>{throw new Error('unexpected request');});
  await runPersonalRadar(env,new Date(deadline-1),network);
  assert.equal(read().state,'queued');
  assert.equal(read().payload,'{}');
  await runPersonalRadar(env,new Date(deadline),network);
  assert.equal(read().state,'abandoned');
  assert.equal(read().payload,null);
  assert.equal(network.mock.callCount(),0);
});
