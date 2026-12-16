import assert from 'node:assert/strict';
import test from 'node:test';
import { d1 } from './sqlite-d1.mjs';
import { inviteAccount, resolveAccount } from '../src/accounts.mjs';
import { decideOpportunity, writeApplication } from '../src/application-lifecycle.mjs';
import { getApplication } from '../src/applications.mjs';
import { getOpportunity, ingestOpportunities, listOpportunities } from '../src/opportunities.mjs';
import { verifyJobPostings } from '../src/posting-availability.mjs';

const account = 'acct_owner';
const vacancy = {
  company:'Example', role:'Editor', platform:'Example board',
  job_url:'https://example.test/jobs/9', discovered_at:'2026-06-15T12:00:00Z',
};
const batch = (run_id, items) => ({schema_version:1, run_id, items});

async function setup(t) {
  const db = d1();
  t.after(() => db.sql.close());
  await resolveAccount(db,'owner@example.test','owner@example.test');
  await ingestOpportunities(db,account,batch('synthetic-first-run',[vacancy]));
  const {items:[job]} = await listOpportunities(db,account);
  return {db,job};
}

test('an alternate source keeps the existing job identity and the manual decision', async t => {
  const {db,job} = await setup(t);
  const decision = {key:'synthetic-discard',id:job.id,revision:job.revision,confirmed:true,decision:'discard',reason:'Schedule'};
  const first = await decideOpportunity(db,account,'principal',decision);
  assert.equal(first.state,'discarded');
  const alternate = {...vacancy,platform:'Second board',canonical_url:vacancy.job_url,job_url:'https://other.test/9'};
  const result = await ingestOpportunities(db,account,batch('synthetic-second-run',[alternate]));
  assert.equal(result.updated,1);
  // A later sync only knows the alternate URL. Recover the original canonical identity.
  const refresh = {...vacancy,platform:alternate.platform,job_url:alternate.job_url,role:'Senior editor'};
  const synced = await ingestOpportunities(db,account,batch('synthetic-third-run',[refresh]));
  assert.equal(synced.updated,1);
  assert.deepEqual(synced.errors,[]);
  const saved = await getOpportunity(db,account,job.id);
  assert.equal(saved.role,refresh.role);
  assert.equal(saved.manual_state,'discarded');
  assert.equal(saved.canonical_url,vacancy.job_url);
  assert.deepEqual(await decideOpportunity(db,account,'principal',decision),first);
  assert.equal((await listOpportunities(db,account)).items.length,0);
  const {items} = await listOpportunities(db,account,0,true);
  assert.equal(items.length,1);
  assert.deepEqual(items[0].platforms.sort(),['Example board','Second board']);
});

test('opportunity confirmation is account scoped and stale writes cannot consume a receipt', async t => {
  const {db,job} = await setup(t);
  const {account:other} = await inviteAccount(db,account,{email:'member@example.test'});
  await resolveAccount(db,other.email,'owner@example.test');
  const input = {key:'synthetic-confirm-1',opportunity_id:job.id,opportunity_revision:job.revision,confirmed:true};
  const confirm = change => writeApplication(db,account,'principal','confirm',{...input,...change});
  await assert.rejects(confirm({confirmed:false}), /Explicit submission confirmation/);
  assert.deepEqual(await writeApplication(db,other.id,'member','confirm',input),{error:'not_found'});
  assert.deepEqual(await confirm({opportunity_revision:job.revision+1}),{error:'revision_conflict'});
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM applications').get().n,0);
  const first = await confirm({});
  assert.equal(first.status,'submitted');
  assert.deepEqual(await confirm({}),first);
  assert.deepEqual(await confirm({submitted_at:'2026-06-15'}),{error:'idempotency_conflict'});
  assert.equal((await getApplication(db,account,first.id)).item.submitted_at,null);
  assert.equal(await getApplication(db,other.id,first.id),null);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM application_events').get().n,1);
});

test('repeated posting URLs share one synthetic check and incomplete responses stay unverified', async () => {
  const url = 'https://jobs.lever.co/example/00000000-0000-4000-8000-000000000001';
  let calls = 0;
  const result = await verifyJobPostings([url,url],{fetcher:async () => {
    calls++;
    return Response.json({id:url.split('/').at(-1),hostedUrl:url});
  }});
  assert.equal(calls,1);
  assert.equal(result.get(url),'unverified_posting');
  const controller = new AbortController();
  controller.abort();
  const cancelled = await verifyJobPostings([url],{signal:controller.signal,fetcher:async () => {
    calls++;
    return Response.json({});
  }});
  assert.equal(calls,1);
  assert.equal(cancelled.get(url),'unverified_posting');
});
