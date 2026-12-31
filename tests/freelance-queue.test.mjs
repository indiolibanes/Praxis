import assert from 'node:assert/strict';
import test from 'node:test';
import { d1 } from './sqlite-d1.mjs';
import { upworkPosting, importFreelance, prepareFreelanceDay, listFreelance, changeFreelance } from '../web/praxis/freelance-queue.mjs';
const schema = ['0016_freelance_queue.sql'];
const owner = 'acct_synthetic_owner', other = 'acct_synthetic_other';
const today = new Date('2026-12-31T12:00:00Z'), tomorrow = new Date('2027-01-01T12:00:00Z');
const input = (n, extra = {}) => ({
  platform: 'upwork', title: 'UX writing and visual design',
  brief: 'Prepare clear copy for a synthetic interface.', budget: '$50',
  url: 'https://www.upwork.com/jobs/Test_~1234567890' + n + '/?source=alert',
  source: 'manual', connects: 4, ...extra
});

test('only direct HTTPS Upwork postings accepted; tracking stripped', () => {
  const link = upworkPosting(input(1).url);
  assert.equal(link.externalId, '~12345678901');
  assert.equal(link.url, 'https://www.upwork.com/jobs/Test_~12345678901/');
  for (const url of [
    'https://upwork.com.attacker.invalid/jobs/~12345678901',
    'https://www.upwork.com@attacker.invalid/jobs/~12345678901',
    'http://www.upwork.com/jobs/~12345678901',
    'https://www.upwork.com/nx/search/jobs/',
    'https://www.upwork.com/ab/proposals/job/~12345678901/apply'
  ]) assert.throws(() => upworkPosting(url), TypeError);
});

test('daily cap, deduplication, rollover, and account isolation', async () => {
  const db = d1({schema});
  for (let i = 0; i < 7; i++) assert.equal((await importFreelance(db, owner, input(i), today)).created, true);
  assert.equal((await importFreelance(db, owner, input(0), today)).created, false);
  await assert.rejects(() => importFreelance(db, owner, input(8, {platform:'fiverr'}), today), TypeError);
  await assert.rejects(() => importFreelance(db, owner, input(8, {connects:-1}), today), TypeError);
  await prepareFreelanceDay(db, owner, today);
  await prepareFreelanceDay(db, owner, today);
  let list = await listFreelance(db, owner, today);
  assert.equal(list.items.length, 5);
  assert.equal(list.queued, 2);
  const first = list.items[0];
  assert.equal(await changeFreelance(db, other, {id:first.id, revision:first.revision, action:'discard'}, null, today), false);
  assert.equal(await changeFreelance(db, owner, {id:first.id, revision:first.revision, action:'discard'}, null, today), true);
  await prepareFreelanceDay(db, owner, today);
  assert.equal((await listFreelance(db, owner, today)).items.length, 5);
  await prepareFreelanceDay(db, owner, tomorrow);
  list = await listFreelance(db, owner, tomorrow);
  assert.equal(list.items.length, 5);
  assert.equal(list.queued, 1);
  assert.equal(list.history[0].state, 'discarded');
  assert.equal((await listFreelance(db, other, tomorrow)).items.length, 0);
  db.sql.close();
});

test('approval is revision-bound and distinct from manually reported submission', async () => {
  const db = d1({schema});
  await importFreelance(db, owner, input(1), today);
  await prepareFreelanceDay(db, owner, today);
  const first = (await listFreelance(db, owner, today)).items[0];
  const decision = (action, revision, extra = {}) => changeFreelance(db, owner, {id:first.id, action, revision, ...extra}, null, today);
  assert.equal(await decision('approve', 1, {confirm:true}), false);
  assert.equal(await decision('record-submission', 1, {confirm:true}), false);
  await assert.rejects(() => decision('prepare', 1, {proposal:'Synthetic proposal text for review.'}), TypeError);
  assert.equal(await changeFreelance(db, owner, {id:first.id, action:'prepare', revision:1, proposal:'Synthetic proposal text for review.'}, {id:'drive-synthetic', name:'Synthetic résumé.pdf'}, today), true);
  await assert.rejects(() => decision('approve', 2, {confirm:false}), TypeError);
  assert.equal(await decision('approve', 1, {confirm:true}), false);
  assert.equal(await decision('approve', 2, {confirm:true}), true);
  assert.equal((await listFreelance(db, owner, today)).items[0].state, 'approved');
  assert.equal(await decision('record-submission', 2, {confirm:true}), false);
  await assert.rejects(() => decision('record-submission', 3, {confirm:false}), TypeError);
  assert.equal(await decision('record-submission', 3, {confirm:true}), true);
  assert.equal((await listFreelance(db, owner, today)).items[0].state, 'submitted');
  db.sql.close();
});
