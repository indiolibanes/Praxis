import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ingestOpportunities, listOpportunities, updateOpportunity, confirmOpportunityApplication } from '../src/opportunities.mjs';
import { guardCurator } from '../src/feed-gate.mjs';
import { syncOpportunityFeed, syncRecentBatches } from '../web/praxis/sync.mjs';
import { onRequest as feedRequest } from '../web/share/functions/api/praxis-feed/v1/[[path]].js';

const ACCOUNT = 'acct_owner';

function database() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  for (const name of ['0001_initial.sql','0002_rate_limits.sql','0003_opportunities.sql','0004_application_lifecycle.sql','0005_accounts.sql']) sql.exec(readFileSync(new URL('../migrations/' + name, import.meta.url),'utf8'));
  let tail = Promise.resolve();
  return {
    sql,
    prepare(text) {
      return { bind(...values) {
        return { all:async()=>({results:sql.prepare(text).all(...values)}),
          first:async()=>sql.prepare(text).get(...values),
          run:async()=>text.includes("RETURNING created,updated") ? {results:sql.prepare(text).all(...values)} : {meta:sql.prepare(text).run(...values)} };
      }, all:async()=>({results:sql.prepare(text).all()}) };
    },
    // D1 runs one batch at a time; concurrent requests queue behind the open transaction.
    async batch(queries) {
      const previous = tail;
      let release;
      tail = new Promise(resolve => { release = resolve; });
      await previous;
      sql.exec('BEGIN');
      try { const results=[]; for (const query of queries) results.push(await query.run()); sql.exec('COMMIT'); return results; }
      catch (error) { sql.exec('ROLLBACK'); throw error; }
      finally { release(); }
    },
  };
}
const fixture = {company:'Example Co',role:'Example role',platform:'Example board',job_url:'https://example.test/jobs/1?utm_source=synthetic',discovered_at:'2026-01-01T00:00:00Z',availability:'open',relevance:90};
const batch = (run_id,items) => ({schema_version:1,run_id,items});

test('manual radar sync persists confirmed jobs from mixed batches and reports rejections', async t => {
  const db = database();
  const active = {...fixture,job_url:'https://job-boards.greenhouse.io/example/jobs/123'};
  const closed = {...fixture,job_url:'https://job-boards.greenhouse.io/example/jobs/456'};
  t.mock.method(globalThis,'fetch',async url => url.endsWith('/123')
    ? Response.json({id:123,title:'Example role'})
    : new Response(null,{status:410}));
  const day = 'praxis-radar-2026-12-09';
  const priorDay = 'praxis-radar-2026-12-08';
  const entries = new Map([
    ['batch:' + day, JSON.stringify(batch(day, [active,closed]))],
    ['batch:' + priorDay, JSON.stringify(batch(priorDay, [{ ...fixture, discovered_at: '2026-12-08' }]))],
  ]);
  const inbox = { get: async (key, mode) => mode === 'json' ? JSON.parse(entries.get(key) ?? 'null') : entries.get(key) };
  const now = Date.parse('2026-12-10T02:00:00Z');
  assert.deepEqual(await syncRecentBatches(db, inbox, now), { created: 1, updated: 0, applied: 1, pending: 0, rejected: 2 });
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length, 1);
  assert.deepEqual(await syncRecentBatches(db, inbox, now), { created: 0, updated: 0, applied: 0, pending: 0, rejected: 2 });
});

test('the MCP feed route checks again at commit and ignores caller-provided availability', async t => {
  const db = database();
  let preview = true;
  t.mock.method(globalThis,'fetch',async url => {
    const id = Number(new URL(url).pathname.split('/').at(-1));
    return id === 123 || (id === 456 && preview) ? Response.json({id,title:'Example role'})
      : new Response('This job listing does not exist anymore, sorry!',{status:410});
  });
  const payload = batch('synthetic-active-check-01',[
    {...fixture,job_url:'https://job-boards.greenhouse.io/example/jobs/123',availability:'unknown',verified_at:'2026-01-01T00:00:00Z'},
    {...fixture,job_url:'https://job-boards.greenhouse.io/example/jobs/456'},
    fixture,
  ]);
  const run = dryRun => feedRequest({env:{PRAXIS_DB:db},params:{path:['ingest']},request:new Request(
    'https://share.horologiarius.com/api/praxis-feed/v1/ingest?dry_run=' + dryRun,
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)},
  )}).then(response => response.json());
  assert.equal((await run(true)).created,2);
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,0);
  preview = false;
  const result = await run(false);
  assert.equal(result.created,1);
  assert.deepEqual(result.errors,[{index:1,code:'inactive_posting'},{index:2,code:'unverified_posting'}]);
  const [saved] = (await listOpportunities(db,ACCOUNT)).items;
  assert.equal(saved.availability,'open');
  assert.notEqual(saved.verified_at,payload.items[0].verified_at);
  assert.equal(saved.job_url,payload.items[0].job_url);
  assert.equal((await run(false)).replayed,true);
});

test('dry run, idempotency, preservation, and failure recovery', async () => {
  const db=database();
  const payload=batch('synthetic-run-0001',[fixture,{...fixture}, {company:'invalid'}]);
  const preview=await ingestOpportunities(db,ACCOUNT,payload,true);
  assert.deepEqual([preview.created,preview.duplicates,preview.rejected],[1,1,1]);
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,0);
  const committed=await ingestOpportunities(db,ACCOUNT,payload);
  assert.deepEqual([committed.created,committed.duplicates,committed.rejected],[1,1,1]);
  assert.equal((await ingestOpportunities(db,ACCOUNT,payload)).replayed,true);
  await assert.rejects(ingestOpportunities(db,ACCOUNT,batch('synthetic-run-0001',[])), /conflict/);
  let [item]=(await listOpportunities(db,ACCOUNT)).items;
  await updateOpportunity(db,ACCOUNT,item.id,{revision:item.revision,state:'favorite',personal_notes:'private'});
  await ingestOpportunities(db,ACCOUNT,batch('synthetic-run-0002',[{...fixture,summary:'Updated'}]));
  [item]=(await listOpportunities(db,ACCOUNT)).items;
  assert.equal(item.manual_state,'favorite');
  assert.equal(item.personal_notes,'private');
  assert.equal(item.summary,'Updated');
  assert.equal((await updateOpportunity(db,ACCOUNT,item.id,{revision:1,state:'archived'})).error,'revision_conflict');
  await assert.rejects(updateOpportunity(db,ACCOUNT,item.id,{revision:item.revision,state:'submitted'}), /confirmation/i);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,0);
});
test('machine gate requires dedicated audience and exact service identity', async () => {
  const db=database(), now=Math.floor(Date.now()/1000), aud='a'.repeat(64), issuer='https://example.cloudflareaccess.com', token='a'.repeat(32)+'.access';
  const context={request:new Request('https://share.horologiarius.com/api/praxis-feed/v1/status',{headers:{'Cf-Access-Jwt-Assertion':'synthetic'}}),
    env:{SHARE_RUNTIME:'production',CF_PAGES_BRANCH:'share-vault',PRAXIS_FEED_ENABLED:'true',PRAXIS_DB:db,ACCESS_TEAM_DOMAIN:issuer,PRAXIS_FEED_ACCESS_AUD:aud,PRAXIS_FEED_SERVICE_TOKEN_ID:token},
    data:{cloudflareAccess:{JWT:{payload:{iss:issuer,aud:[aud],type:'app',sub:'',common_name:token,iat:now,exp:now+60}}}},
    next:()=>new Response('ok')};
  const verified=()=>ctx=>ctx.next();
  assert.equal((await guardCurator(context,verified)).status,200);
  context.data.cloudflareAccess.JWT.payload.sub='human';
  assert.equal((await guardCurator(context,verified)).status,403);
  context.data.cloudflareAccess.JWT.payload.sub='';
  context.data.cloudflareAccess.JWT.payload.common_name='other';
  assert.equal((await guardCurator(context,verified)).status,403);
  context.data.cloudflareAccess.JWT.payload.common_name=token;
  context.data.cloudflareAccess.JWT.payload.aud=['b'.repeat(64)];
  assert.equal((await guardCurator(context,verified)).status,403);
  context.request=new Request('https://untrusted.test/api/praxis-feed/v1/status',{headers:{'Cf-Access-Jwt-Assertion':'synthetic'}});
  assert.equal((await guardCurator(context,verified)).status,403);
});

test('interrupted batch keeps feed records unchanged and records failure', async () => {
  const db=database();
  const originalBatch=db.batch;
  db.batch=async()=>{throw new Error('synthetic failure');};
  await assert.rejects(ingestOpportunities(db,ACCOUNT,batch('synthetic-failure-1',[fixture])));
  assert.equal(db.sql.prepare('SELECT status FROM praxis_feed_sync_runs').get().status,'failed');
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,0);
  await assert.rejects(ingestOpportunities(db,ACCOUNT,batch('synthetic-failure-1',[fixture])), /incomplete/);
  db.batch=originalBatch;
  const result=await ingestOpportunities(db,ACCOUNT,batch('synthetic-retry-001',[fixture]));
  assert.equal(result.created,1);
});
test('machine gate rejects expired tokens, browser origins and cookie-only authentication', async () => {
  const db=database(), now=Math.floor(Date.now()/1000), aud='a'.repeat(64), issuer='https://example.cloudflareaccess.com', token='a'.repeat(32)+'.access';
  const ctx={request:new Request('https://share.horologiarius.com/api/praxis-feed/v1/status',{headers:{'Cf-Access-Jwt-Assertion':'synthetic'}}),
    env:{SHARE_RUNTIME:'production',CF_PAGES_BRANCH:'share-vault',PRAXIS_FEED_ENABLED:'true',PRAXIS_DB:db,ACCESS_TEAM_DOMAIN:issuer,PRAXIS_FEED_ACCESS_AUD:aud,PRAXIS_FEED_SERVICE_TOKEN_ID:token},
    data:{cloudflareAccess:{JWT:{payload:{iss:issuer,aud:[aud],type:'app',sub:'',common_name:token,iat:now-100,exp:now-1}}}},next:()=>new Response('ok')};
  const verified=()=>context=>context.next();
  assert.equal((await guardCurator(ctx,verified)).status,403);
  ctx.request=new Request(ctx.request.url,{headers:{'Cf-Access-Jwt-Assertion':'synthetic','Origin':'https://share.horologiarius.com'}});
  assert.equal((await guardCurator(ctx,verified)).status,403);
  ctx.request=new Request(ctx.request.url,{headers:{Cookie:'session=x'}});
  assert.equal((await guardCurator(ctx,verified)).status,401);
});
test('a second platform can identify the same job with the same verified canonical URL', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('first-source-00001',[fixture]));
  const other={...fixture,platform:'Other board',job_url:'https://other.example.test/vacancy/42',canonical_url:'https://example.test/jobs/1',external_id:'42'};
  const result=await ingestOpportunities(db,ACCOUNT,batch('second-source-0001',[other]));
  assert.equal(result.updated,1);
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,1);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_opportunity_sources').get().n,2);
  assert.deepEqual(new Set((await listOpportunities(db,ACCOUNT)).items[0].platforms),new Set(['Example board','Other board']));
});
test('linking a submitted application requires confirmation and preserves the application', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('link-fixture-00001',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  db.sql.exec("INSERT INTO companies(id,account_id,name,created_at,updated_at) VALUES('company','acct_owner','Example','2026-01-01','2026-01-01')");
  db.sql.exec("INSERT INTO applications(id,account_id,reference_number,company_id,role,status,submitted_at,created_at,updated_at) VALUES('app','acct_owner',1,'company','Role','submitted','2026-01-01','2026-01-01','2026-01-01')");
  await assert.rejects(updateOpportunity(db,ACCOUNT,item.id,{revision:1,state:'submitted',application_id:'app'}),/confirmation/i);
  await updateOpportunity(db,ACCOUNT,item.id,{revision:1,state:'submitted',application_id:'app',confirmed:true});
  assert.equal(db.sql.prepare('SELECT application_id FROM praxis_opportunities').get().application_id,'app');
  assert.equal(db.sql.prepare('SELECT status FROM applications').get().status,'submitted');
});

test('explicit application confirmation is atomic and idempotent without inventing a date', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('confirm-fixture-001',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  await assert.rejects(confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:item.revision}),/confirmation/i);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,0);
  const result=await confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:item.revision,confirmed:true});
  const app=db.sql.prepare('SELECT * FROM applications WHERE id=?').get(result.application_id);
  assert.equal(app.status,'submitted');
  assert.equal(app.submitted_at,null);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM application_events').get().n,1);
  const repeat=await confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:item.revision,confirmed:true});
  assert.equal(repeat.application_id,result.application_id);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,1);
  await updateOpportunity(db,ACCOUNT,item.id,{revision:2,state:'discarded'});
  const restored=await confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:3,confirmed:true});
  assert.equal(restored.application_id,result.application_id);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,1);
});
test('a prior application in another state is never silently overwritten', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('conflict-fixture-01',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  db.sql.exec("INSERT INTO companies(id,account_id,name,created_at,updated_at) VALUES('co','acct_owner','Synthetic','2026','2026')");
  db.sql.prepare("INSERT INTO applications(id,account_id,reference_number,company_id,role,status,canonical_url,created_at,updated_at) VALUES('app','acct_owner',1,'co','Role','preparing',?,'2026','2026')").run(item.canonical_url);
  assert.equal((await confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:1,confirmed:true})).error,'application_requires_review');
  assert.equal(db.sql.prepare("SELECT status FROM applications WHERE id='app'").get().status,'preparing');
});
test('confirmation links an existing submitted application without changing its data', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('link-existing-00001',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  db.sql.exec("INSERT INTO companies(id,account_id,name,created_at,updated_at) VALUES('co','acct_owner','Synthetic','2026','2026')");
  db.sql.prepare("INSERT INTO applications(id,account_id,reference_number,company_id,role,status,canonical_url,created_at,updated_at) VALUES('app','acct_owner',1,'co','Original role','submitted',?,'2026','2026')").run(item.canonical_url);
  const result=await confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:1,confirmed:true});
  assert.equal(result.application_id,'app');
  assert.equal(db.sql.prepare("SELECT role FROM applications WHERE id='app'").get().role,'Original role');
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,1);
});

test('concurrent plans count one persisted creation and one update', async () => {
  const db=database();
  const persist=db.batch.bind(db);
  let arrived=0, release;
  const barrier=new Promise(resolve=>{release=resolve;});
  let queue=Promise.resolve();
  db.batch=async statements=>{
    if (++arrived===2) release();
    await barrier;
    const pending=queue.then(()=>persist(statements));
    queue=pending.catch(()=>{});
    return pending;
  };
  const results=await Promise.all(['concurrent-plan-001','concurrent-plan-002']
    .map(id=>ingestOpportunities(db,ACCOUNT,batch(id,[fixture]))));
  assert.deepEqual(results.map(r=>[r.created,r.updated]).sort(),[[0,1],[1,0]]);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_opportunities').get().n,1);
});

test('one batch preserves two sources for a single canonical job', async () => {
  const db=database();
  const alternate={...fixture,platform:'Other board',job_url:'https://other.test/123',canonical_url:fixture.job_url};
  const result=await ingestOpportunities(db,ACCOUNT,batch('same-batch-000001',[fixture,alternate]));
  assert.deepEqual([result.created,result.duplicates],[1,1]);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_opportunity_sources').get().n,2);
});

test('a source claimed after planning rolls back the competing opportunity', async () => {
  const db=database();
  const persist=db.batch.bind(db);
  db.batch=async statements=>{
    db.batch=persist;
    await ingestOpportunities(db,ACCOUNT,batch('winning-source-001',[fixture]));
    return persist(statements);
  };
  const competing={...fixture,canonical_url:'https://example.test/jobs/2'};
  await assert.rejects(ingestOpportunities(db,ACCOUNT,batch('competing-source-1',[competing])), /NOT NULL/);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_opportunities').get().n,1);
});

test('active opportunity feed hides treated records while history can restore them', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('history-fixture-0001',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  await updateOpportunity(db,ACCOUNT,item.id,{revision:item.revision,state:'discarded'});
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,0);
  const history=await listOpportunities(db,ACCOUNT,0,true);
  assert.equal(history.items.length,1);
  assert.equal(history.items[0].manual_state,'discarded');
  await updateOpportunity(db,ACCOUNT,item.id,{revision:2,state:'new'});
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,1);
});

test('a confirmed application can preserve a known user-provided submission date', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('date-fixture-000001',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  const result=await confirmOpportunityApplication(db,ACCOUNT,item.id,{revision:item.revision,confirmed:true,submitted_at:'2026-12-03'});
  const app=db.sql.prepare('SELECT submitted_at FROM applications WHERE id=?').get(result.application_id);
  assert.equal(app.submitted_at,'2026-12-03');
  assert.equal(db.sql.prepare('SELECT manual_state FROM praxis_opportunities WHERE id=?').get(item.id).manual_state,'submitted');
  await assert.rejects(confirmOpportunityApplication(db,ACCOUNT,'unknown',{revision:1,confirmed:true,submitted_at:'2026-02-30'}),/submission date/i);
});

test('discard justification is recorded in history, preserves notes and never creates or rejects an application', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('discard-reason-fixture-001',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  await updateOpportunity(db,ACCOUNT,item.id,{revision:item.revision,personal_notes:'existing note'});
  await assert.rejects(updateOpportunity(db,ACCOUNT,item.id,{revision:2,state:'discarded',discard_reason:'  '}),/Invalid update/);
  await assert.rejects(updateOpportunity(db,ACCOUNT,item.id,{revision:2,state:'new',discard_reason:'wrong state'}),/Invalid update/);
  await assert.rejects(updateOpportunity(db,ACCOUNT,item.id,{revision:2,state:'discarded',discard_reason:'x'.repeat(1001)}),/Invalid update/);
  await updateOpportunity(db,ACCOUNT,item.id,{revision:2,state:'discarded',discard_reason:'  Vaga encerrou candidaturas.  '});
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,0);
  const [discarded]=(await listOpportunities(db,ACCOUNT,0,true)).items;
  assert.equal(discarded.personal_notes,'existing note');
  assert.equal(discarded.manual_state,'discarded');
  const event=db.sql.prepare("SELECT details FROM praxis_opportunity_events WHERE opportunity_id=? AND event_type='manual_update' ORDER BY rowid DESC LIMIT 1").get(item.id);
  assert.equal(JSON.parse(event.details).discard_reason,'Vaga encerrou candidaturas.');
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,0);
  await updateOpportunity(db,ACCOUNT,item.id,{revision:3,state:'new'});
  assert.equal((await listOpportunities(db,ACCOUNT)).items.length,1);
  assert.equal(db.sql.prepare("SELECT count(*) AS n FROM praxis_opportunity_events WHERE json_extract(details,'$.discard_reason') IS NOT NULL").get().n,1);
});

test('the active feed never shows a job that already has a submitted application, even if the records were never linked', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('unlinked-fixture-0001',[fixture,{...fixture,role:'Other role',job_url:'https://example.test/jobs/2'}]));
  const { createApplication } = await import('../src/applications.mjs');
  await createApplication(db,ACCOUNT,'owner','legacy-submitted-0001',{company:'Example Co',role:'Example role',status:'submitted',job_url:'https://example.test/jobs/1'});
  await createApplication(db,ACCOUNT,'owner','legacy-discovered-001',{company:'Example Co',role:'Other role',status:'discovered',job_url:'https://example.test/jobs/2'});
  const active=await listOpportunities(db,ACCOUNT);
  assert.deepEqual(active.items.map(item=>item.role),['Other role']);
  const history=await listOpportunities(db,ACCOUNT,0,true);
  const applied=history.items.find(item=>item.role==='Example role');
  assert.equal(applied.manual_state,'new');
  assert.equal(applied.matched_application.reference_number,1);
  assert.equal(history.items.find(item=>item.role==='Other role').matched_application,undefined);
});

test('a confirmation that loses a double-click race reports the saved application instead of a conflict', async () => {
  const db=database();
  await ingestOpportunities(db,ACCOUNT,batch('double-click-fixture1',[fixture]));
  const [item]=(await listOpportunities(db,ACCOUNT)).items;
  const input={revision:item.revision,confirmed:true,submitted_at:'2026-12-01'};
  const results=await Promise.all([confirmOpportunityApplication(db,ACCOUNT,item.id,input),confirmOpportunityApplication(db,ACCOUNT,item.id,input)]);
  assert.deepEqual(results.map(result=>result.error),[undefined,undefined]);
  assert.equal(results[0].application_id,results[1].application_id);
  assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM applications').get().n,1);
});

test('reload consults official boards only when no curator batch is waiting', async t => {
  const db = database(t);
  const id = '01234567-89ab-cdef-0123-456789abcdef';
  const posting = { id, text: 'Brazilian Portuguese Linguist', workplaceType: 'remote', categories: { location: 'Brazil' },
    hostedUrl: 'https://jobs.lever.co/weloglobal/' + id,
    applyUrl: 'https://jobs.lever.co/weloglobal/' + id + '/apply' };
  const fetcher = async url => String(url).endsWith(id + '?mode=json') ? Response.json(posting)
    : String(url).includes('weloglobal') ? Response.json([posting]) : new Response('', { status: 503 });
  const inbox = { async get() { return null; } };
  const now = new Date('2026-12-23T12:00:00Z');
  const first = await syncOpportunityFeed(db, inbox, now, fetcher);
  assert.deepEqual([first.created, first.applied, first.checkedSources, first.failedSources], [1, 1, 1, 2]);
  const second = await syncOpportunityFeed(db, inbox, now, fetcher);
  assert.deepEqual([second.created, second.applied], [0, 0]);
});
