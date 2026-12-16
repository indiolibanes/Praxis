import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from './sqlite-d1.mjs';
import { resolveAccount, inviteAccount, setAccountStatus } from '../src/accounts.mjs';
import { createApplication, getApplication, updateApplication } from '../src/applications.mjs';
import { createQuestion, saveAnswer, confirmSubmittedAnswer, createKnowledge, linkKnowledgeAnswer,
  listKnowledgeReferences, reviseKnowledge, knowledgeHistory } from '../src/knowledge-service.mjs';
import { getPersonalProfile, savePersonalProfile } from '../src/personal-profile.mjs';
import { applicationMarkdown } from '../src/markdown-export.mjs';

async function fixture(t) {
  const db = d1();
  t.after(() => db.sql.close());
  const owner = 'owner@example.test', member = 'member@example.test';
  const a = (await resolveAccount(db, owner, owner)).id;
  await inviteAccount(db, a, {email:member});
  const b = (await resolveAccount(db, member, owner)).id;
  assert.notEqual(a, b);
  return {db, a, b};
}

test('distinct principals can replay the same key without sharing applications or answer history', async t => {
  const {db, a, b} = await fixture(t);
  const create = account => createApplication(db, account, 'principal-' + account, 'same-synthetic-key',
    {company:'Example',role:'Editor',job_url:'https://example.test/job'});
  const left = await create(a), right = await create(b);
  assert.notEqual(left.id, right.id);
  assert.deepEqual(await create(a), left);
  assert.deepEqual(await create(b), right);
  assert.equal(await getApplication(db,b,left.id), null);
  assert.deepEqual(await updateApplication(db,b,left.id,{revision:1,role:'Other'}), {error:'not_found'});
  const q = await createQuestion(db,a,{application_id:left.id,question_text:'Describe your work'});
  const draft = await saveAnswer(db,a,q.answer_id,{content:'Private draft'});
  const confirm = {expected_version_id:draft.id,exact:true,confirmed:true};
  assert.deepEqual(await confirmSubmittedAnswer(db,b,q.answer_id,confirm), {error:'conflict_or_not_found'});
  const version = await confirmSubmittedAnswer(db,a,q.answer_id,confirm);
  const snapshot = await getApplication(db,a,left.id);
  assert.equal(snapshot.questions[0].submitted_version_id, version.id);
  assert.equal(snapshot.questions[0].versions.length, 2);
  assert.match(applicationMarkdown(snapshot), /Private draft/);
  assert.doesNotMatch(applicationMarkdown(await getApplication(db,b,right.id)), /Private draft/);
});

test('knowledge revisions and references remain scoped to both sides of a link', async t => {
  const {db, a, b} = await fixture(t);
  const entry = await createKnowledge(db,a,{title:'Notes',content:'First'});
  const app = await createApplication(db,b,'principal-b','synthetic-key-002',{company:'Other',role:'Editor'});
  const q = await createQuestion(db,b,{application_id:app.id,question_text:'Example?'});
  for (const account of [a,b]) {
    assert.deepEqual(await linkKnowledgeAnswer(db,account,entry.id,q.answer_id), {error:'not_found'});
    assert.deepEqual((await listKnowledgeReferences(db,account,entry.id)).answers, []);
  }
  const edit = {content:'Second',expected_revision:1};
  assert.deepEqual(await reviseKnowledge(db,b,entry.id,edit), {error:'conflict_or_not_found'});
  assert.equal((await reviseKnowledge(db,a,entry.id,edit)).revision, 2);
  assert.deepEqual(await reviseKnowledge(db,a,entry.id,edit), {error:'conflict_or_not_found'});
  assert.deepEqual((await knowledgeHistory(db,a,entry.id)).map(v => v.content), ['First','Second']);
  assert.deepEqual(await knowledgeHistory(db,b,entry.id), []);
});

test('encrypted profile data is bound to its account and disabled accounts cannot update it', async t => {
  const {db, a, b} = await fixture(t);
  const key = 'ab'.repeat(32);
  const save = account => savePersonalProfile(db,account,{revision:0,details:{},private_details:{street:'Synthetic street'}},key);
  await save(a);
  await save(b);
  const stored = db.sql.prepare('SELECT private_details FROM praxis_personal_profiles WHERE account_id=?').get(a);
  assert.doesNotMatch(stored.private_details, /Synthetic street/);
  assert.equal((await getPersonalProfile(db,b,key)).private_details.street, 'Synthetic street');
  db.sql.prepare('UPDATE praxis_personal_profiles SET private_details=? WHERE account_id=?').run(stored.private_details,b);
  await assert.rejects(getPersonalProfile(db,b,key), {name:'OperationError'});
  await setAccountStatus(db,b,{status:'disabled'});
  assert.equal((await getPersonalProfile(db,b,key)).revision, 0);
  assert.deepEqual(await savePersonalProfile(db,b,{revision:1,details:{}},key), {error:'profile_conflict'});
});
