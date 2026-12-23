import assert from 'node:assert/strict';
import test from 'node:test';
import { collectDailyFeed, portalPosting, searchTerms } from '../src/daily-feed.mjs';
import { d1 } from './sqlite-d1.mjs';
import { resolveAccount } from '../src/accounts.mjs';
import { saveResume } from '../src/resume.mjs';
import { listOpportunities, getFeedStatus } from '../src/opportunities.mjs';
import { dailyFeedDue, runDailyFeed } from '../mcp/remote/daily-feed.mjs';

const at = '2026-12-23T11:00:00.000Z';
const row = { id: 7, name: 'Redator Técnico', careerPageName: 'Empresa Sintética', workplaceType: 'remote', type: 'vacancy_type_effective',
  jobUrl: 'https://sintetica.gupy.io/job/abc?jobBoardSource=gupy_portal', publishedDate: '2026-12-20T00:00:00Z', description: '<p>Documentação</p>' };

test('a portal row becomes the canonical posting of the employer', () => {
  const item = portalPosting(row, at);
  assert.equal(item.job_url, 'https://sintetica.gupy.io/jobs/7');
  assert.equal(item.summary, 'Documentação');
  assert.equal(item.work_mode, 'remote');
  assert.equal(item.employment_type, 'Efetivo');
  assert.equal(portalPosting({ ...row, type: 'unknown' }, at).employment_type, null);
});

test('rows from other hosts, incomplete rows and old rows are left out', () => {
  assert.equal(portalPosting({ ...row, jobUrl: 'https://example.test/job/7' }, at), null);
  assert.equal(portalPosting({ ...row, careerPageName: '' }, at), null);
  assert.equal(portalPosting({ ...row, id: -1 }, at), null);
  assert.equal(portalPosting({ ...row, id: 0 }, at), null);
  assert.equal(portalPosting({ ...row, jobUrl: 'https://sintetica.gupy.io:8443/job/7' }, at), null);
  assert.equal(portalPosting({ ...row, jobUrl: 'https://person:password@sintetica.gupy.io/job/7' }, at), null);
  assert.equal(portalPosting({ ...row, publishedDate: '2026-10-01T00:00:00Z' }, at), null);
});

test('search terms come from the résumé, without repeats', () => {
  assert.deepEqual(searchTerms({ target_roles: ['Redator'], experiences: [{ title: 'redator' }] }, 'Editor'), ['redator', 'Editor']);
});

test('a day already recorded is not collected again', async () => {
  const db = { prepare: () => ({ bind: () => ({ first: async () => ({ ok: 1 }) }) }) };
  assert.deepEqual(await collectDailyFeed(db, 'acct_owner', { now: new Date(at), fetcher: () => assert.fail('no request') }), { state: 'already_collected' });
});

test('the schedule is closed by default and limited to the morning', async () => {
  assert.equal(dailyFeedDue(Date.parse(at)), true);
  assert.equal(dailyFeedDue(Date.parse('2026-12-23T12:00:00Z')), false);
  assert.equal(dailyFeedDue(Date.parse('2026-12-23T11:10:00Z')), false);
  await runDailyFeed({}, Date.parse(at), () => assert.fail('disabled'));
});

async function ownerWithResume() {
  const db = d1();
  await resolveAccount(db, 'owner@example.test', 'owner@example.test');
  await saveResume(db, 'acct_owner', { revision: 0, resume: {
    target_roles: ['Redator Técnico', 'Editor'], preferences: { work_modes: ['remote'] },
  } });
  return db;
}

const open = async urls => new Map(urls.map(url => [url, 'open']));
const unavailable = async urls => new Map(urls.map(url => [url, 'unverified_posting']));
const later = new Date('2026-12-23T13:00:00Z');
const completePortal = async url => {
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://portal.gupy.io/api/job-search/jobs');
  return Response.json({ data: [row] });
};

test('partial portal results are saved, remain partial, and retry without duplicating jobs', async () => {
  const db = await ownerWithResume();
  const fetcher = async url => new URL(url).searchParams.get('jobName') === 'Editor'
    ? new Response(null, { status: 503 }) : completePortal(url);
  const first = await collectDailyFeed(db, 'acct_owner', { now: new Date(at), fetcher, verify: open });
  assert.deepEqual(first, { state: 'partial', searched: 2, answered: 1, found: 1, created: 1, updated: 0, rejected: 0 });
  const [run] = await getFeedStatus(db, 'acct_owner');
  assert.equal(run.status, 'partial');
  assert.equal(run.errors, 1);
  assert.equal((await listOpportunities(db, 'acct_owner')).items.length, 1);
  assert.deepEqual(await collectDailyFeed(db, 'acct_owner', { now: new Date(at), fetcher: () => assert.fail('same attempt') }), { state: 'already_attempted' });
  const second = await collectDailyFeed(db, 'acct_owner', { now: later, fetcher: completePortal, verify: open });
  assert.deepEqual(second, { state: 'collected', searched: 2, answered: 2, found: 1, created: 0, updated: 1, rejected: 0 });
  assert.equal((await listOpportunities(db, 'acct_owner')).items.length, 1);
  assert.deepEqual(await collectDailyFeed(db, 'acct_owner', {
    now: new Date('2026-12-23T15:00:00Z'), fetcher: () => assert.fail('successful day'),
  }), { state: 'already_collected' });
});

test('unverified posting does not become a job or prevent a later attempt', async () => {
  const db = await ownerWithResume();
  const first = await collectDailyFeed(db, 'acct_owner', { now: new Date(at), fetcher: completePortal, verify: unavailable });
  assert.equal(first.state, 'partial');
  assert.equal(first.rejected, 1);
  assert.equal((await listOpportunities(db, 'acct_owner')).items.length, 0);
  assert.equal((await collectDailyFeed(db, 'acct_owner', { now: later, fetcher: completePortal, verify: open })).created, 1);
});

test('oversized, non-JSON and malformed portal responses never count as a successful search', async () => {
  const db = await ownerWithResume();
  for (const fetcher of [
    async () => new Response('x', { headers: { 'Content-Type': 'application/json', 'Content-Length': '9999999' } }),
    async () => new Response('x'.repeat(2 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'application/json' } }),
    async () => new Response(JSON.stringify({ data: [row] }), { headers: { 'Content-Type': 'text/html' } }),
    async () => Response.json({ error: 'unavailable' }),
  ]) {
    assert.deepEqual(await collectDailyFeed(db, 'acct_owner', { now: new Date(at), fetcher, verify: () => assert.fail('no verified input') }), { state: 'source_unavailable' });
  }
  assert.deepEqual(await getFeedStatus(db, 'acct_owner'), []);
});
