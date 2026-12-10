import assert from 'node:assert/strict';
import { test } from 'node:test';
import { d1 } from './sqlite-d1.mjs';
import { inviteAccount, listAccounts, resolveAccount, setAccountStatus } from '../src/accounts.mjs';
import { createApplication, getApplication, listApplications, updateApplication } from '../src/applications.mjs';
import { findDuplicates, mergeApplications, writeApplication, decideOpportunity } from '../src/application-lifecycle.mjs';
import { confirmOpportunityApplication, getFeedStatus, getOpportunity, ingestOpportunities, listOpportunities, updateOpportunity } from '../src/opportunities.mjs';
import { answerHistory, createKnowledge, createQuestion, knowledgeHistory, linkKnowledgeAnswer, linkKnowledgeTag, listKnowledgeReferences,
  listQuestions, reviseKnowledge, saveAnswer, searchKnowledge } from '../src/knowledge-service.mjs';
import { runApplicationTool } from '../mcp/application-tools.mjs';

const OWNER = 'acct_owner';

async function twoAccounts() {
  const db = d1();
  assert.ok(await resolveAccount(db, 'owner@example.test', 'owner@example.test'));
  const { account } = await inviteAccount(db, OWNER, { email: 'friend@example.test' });
  assert.ok(await resolveAccount(db, 'friend@example.test', 'owner@example.test'));
  return { db, friend: account.id };
}

const job = { company: 'Example Co', role: 'Designer', job_url: 'https://jobs.example.test/42', status: 'evaluating' };
const batch = run => ({ schema_version: 1, run_id: run, items: [{
  company: 'Example Co', role: 'Designer', platform: 'Example board', job_url: 'https://jobs.example.test/42',
  discovered_at: '2026-12-01T00:00:00Z', availability: 'open', relevance: 80,
}] });

test('each account numbers its own applications and may track the same job', async () => {
  const { db, friend } = await twoAccounts();
  const mine = await createApplication(db, OWNER, 'owner-sub', 'owner-key-0000000001', job);
  const theirs = await createApplication(db, friend, 'friend-sub', 'friend-key-000000001', job);
  assert.ok(mine.id && theirs.id && mine.id !== theirs.id);
  assert.equal((await getApplication(db, OWNER, mine.id)).item.reference_number, 1);
  assert.equal((await getApplication(db, friend, theirs.id)).item.reference_number, 1);
  assert.deepEqual((await listApplications(db, OWNER)).items.map(row => row.id), [mine.id]);
  assert.deepEqual((await listApplications(db, friend)).items.map(row => row.id), [theirs.id]);
});

test('an ID from another account is not found, read or changed through any route', async () => {
  const { db, friend } = await twoAccounts();
  const mine = await writeApplication(db, OWNER, 'owner-sub', 'upsert', { key: 'owner-upsert-000000001', ...job, notes: 'private note' });
  assert.equal(await getApplication(db, friend, mine.id), null);
  assert.deepEqual(await updateApplication(db, friend, mine.id, { revision: 1, status: 'archived' }), { error: 'not_found' });
  assert.deepEqual(await writeApplication(db, friend, 'friend-sub', 'status', { key: 'friend-status-0000001', id: mine.id, revision: 1, status: 'preparing' }), { error: 'not_found' });
  assert.equal((await findDuplicates(db, friend, { id: mine.id })).error, 'not_found');
  for (const [name, args] of [
    ['praxis_get_application', { id: mine.id }],
    ['praxis_get_application', { reference_number: 1 }],
  ]) assert.deepEqual(await runApplicationTool(db, friend, 'friend-sub', name, args), { error: 'not_found' });
  assert.deepEqual((await runApplicationTool(db, friend, 'friend-sub', 'praxis_get_application_history', { id: mine.id })).items, []);
  assert.deepEqual((await runApplicationTool(db, friend, 'friend-sub', 'praxis_list_applications', { query: 'Example' })).items, []);
  assert.equal((await getApplication(db, OWNER, mine.id)).item.notes, 'private note');
});

test('merging across accounts is impossible, even with matching identities', async () => {
  const { db, friend } = await twoAccounts();
  const mine = await createApplication(db, OWNER, 'owner-sub', 'owner-key-0000000002', job);
  const theirs = await createApplication(db, friend, 'friend-sub', 'friend-key-000000002', job);
  const attempt = await mergeApplications(db, OWNER, 'owner-sub', { source_id: theirs.id, target_id: mine.id, source_revision: 1, target_revision: 1, dry_run: true });
  assert.deepEqual(attempt, { error: 'not_found' });
  assert.throws(() => db.sql.prepare(`INSERT INTO praxis_application_merges(id,source_id,target_id,source_revision,target_revision,created_at)
    VALUES('m',?,?,1,1,'x')`).run(theirs.id, mine.id), /merge_account_mismatch/);
});

test('questions, answers and knowledge stay inside their account', async () => {
  const { db, friend } = await twoAccounts();
  const app = await createApplication(db, OWNER, 'owner-sub', 'owner-key-0000000003', job);
  assert.deepEqual(await createQuestion(db, friend, { application_id: app.id, question_text: 'Injected?' }), { error: 'not_found' });
  const question = await createQuestion(db, OWNER, { application_id: app.id, question_text: 'Why us?' });
  const version = await saveAnswer(db, OWNER, question.answer_id, { content: 'Private answer' });
  assert.ok(version.id);
  assert.deepEqual(await listQuestions(db, friend, app.id), []);
  assert.deepEqual(await answerHistory(db, friend, question.answer_id), []);
  assert.deepEqual(await saveAnswer(db, friend, question.answer_id, { content: 'Overwrite', expected_version_id: version.id }), { error: 'conflict_or_not_found' });
  const entry = await createKnowledge(db, OWNER, { title: 'Bio', content: 'Owner biography' });
  const other = await createKnowledge(db, friend, { title: 'Bio', content: 'Friend biography' });
  assert.deepEqual((await searchKnowledge(db, friend, 'biography')).map(row => row.id), [other.id]);
  assert.deepEqual(await knowledgeHistory(db, friend, entry.id), []);
  assert.deepEqual(await reviseKnowledge(db, friend, entry.id, { content: 'Changed', expected_revision: 1 }), { error: 'conflict_or_not_found' });
  assert.deepEqual(await linkKnowledgeAnswer(db, friend, other.id, question.answer_id), { error: 'not_found' });
  assert.deepEqual(await linkKnowledgeTag(db, friend, entry.id, 'stolen'), { error: 'not_found' });
  assert.deepEqual(await listKnowledgeReferences(db, friend, entry.id), { tags: [], categories: [], answers: [] });
});

test('opportunities, decisions and sync history are per account', async () => {
  const { db, friend } = await twoAccounts();
  await ingestOpportunities(db, OWNER, batch('run-owner-000000000001'));
  await ingestOpportunities(db, friend, batch('run-friend-00000000001'));
  const [mine] = (await listOpportunities(db, OWNER)).items;
  const [theirs] = (await listOpportunities(db, friend)).items;
  assert.ok(mine && theirs && mine.id !== theirs.id);
  assert.equal(await getOpportunity(db, friend, mine.id), null);
  assert.deepEqual(await updateOpportunity(db, friend, mine.id, { revision: 1, state: 'favorite' }), { error: 'not_found' });
  assert.deepEqual(await decideOpportunity(db, friend, 'friend-sub', { key: 'friend-decide-00000001', id: mine.id, revision: 1, decision: 'select', confirmed: true }), { error: 'not_found' });
  assert.deepEqual(await confirmOpportunityApplication(db, friend, mine.id, { revision: 1, confirmed: true }), { error: 'not_found' });
  assert.equal((await getFeedStatus(db, friend)).length, 1);
  await assert.rejects(ingestOpportunities(db, friend, batch('run-owner-000000000001')), /Run ID/);
  // The database refuses to link an opportunity to another account's application.
  const app = await createApplication(db, OWNER, 'owner-sub', 'owner-key-0000000004', { ...job, job_url: 'https://jobs.example.test/77' });
  assert.throws(() => db.sql.prepare('UPDATE praxis_opportunities SET application_id=? WHERE id=?').run(app.id, theirs.id), /opportunity_account_mismatch/);
});

test('account management: invitations, duplicates, pausing and fail-closed resolution', async () => {
  const db = d1();
  assert.equal(await resolveAccount(db, 'owner@example.test', ''), null);
  assert.equal(await resolveAccount(db, 'not-an-email', 'owner@example.test'), null);
  assert.ok(await resolveAccount(db, 'OWNER@example.test ', 'owner@example.test'));
  await assert.rejects(inviteAccount(db, OWNER, { email: 'nope' }), /Invalid email/);
  await assert.rejects(inviteAccount(db, OWNER, { email: 'a@example.test', role: 'owner' }), /Invalid invitation/);
  const { account } = await inviteAccount(db, OWNER, { email: 'a@example.test' });
  assert.equal((await inviteAccount(db, OWNER, { email: 'A@example.test' })).error, 'already_invited');
  assert.equal((await setAccountStatus(db, account.id, { status: 'disabled' })).account.status, 'disabled');
  assert.equal(await resolveAccount(db, 'a@example.test', 'owner@example.test'), null);
  // Restoring someone who never signed in puts them back to "invited".
  assert.equal((await setAccountStatus(db, account.id, { status: 'active' })).account.status, 'invited');
  assert.equal((await resolveAccount(db, 'a@example.test', 'owner@example.test')).role, 'member');
  assert.deepEqual((await listAccounts(db)).map(row => row.role), ['owner', 'member']);
  assert.throws(() => db.sql.prepare(`INSERT INTO praxis_accounts(id,email,role,status,created_at,updated_at)
    VALUES('acct_second','b@example.test','owner','active','x','x')`).run(), /UNIQUE/);
});
