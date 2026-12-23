import assert from 'node:assert/strict';
import test from 'node:test';
import { collectDailyFeed, portalPosting, searchTerms } from '../src/daily-feed.mjs';
import { dailyFeedDue, runDailyFeed } from '../mcp/remote/daily-feed.mjs';

const at = '2026-12-23T11:00:00.000Z';
const row = { id: 7, name: 'Redator Técnico', careerPageName: 'Empresa Sintética', workplaceType: 'remote',
  jobUrl: 'https://sintetica.gupy.io/job/abc?jobBoardSource=gupy_portal', publishedDate: '2026-12-20T00:00:00Z', description: '<p>Documentação</p>' };

test('a portal row becomes the canonical posting of the employer', () => {
  const item = portalPosting(row, at);
  assert.equal(item.job_url, 'https://sintetica.gupy.io/jobs/7');
  assert.equal(item.summary, 'Documentação');
  assert.equal(item.work_mode, 'remote');
});

test('rows from other hosts, incomplete rows and old rows are left out', () => {
  assert.equal(portalPosting({ ...row, jobUrl: 'https://example.test/job/7' }, at), null);
  assert.equal(portalPosting({ ...row, careerPageName: '' }, at), null);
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
