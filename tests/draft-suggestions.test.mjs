import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inviteAccount } from '../src/accounts.mjs';
import { writeApplication } from '../src/application-lifecycle.mjs';
import { suggestDraft } from '../src/draft-suggestions.mjs';
import { d1 } from './sqlite-d1.mjs';

const account = 'acct_owner';
const input = { role:'Responsável técnica' };
const introduction = 'Sou farmacêutico clínico, com oito anos de gestão e 15 anos de experiência.';
const skills = ['Farmácia clínica', 'Gestão'];

async function save(db, owner, key, text, selected_skills = []) {
  const { id } = await writeApplication(db, owner, owner, 'upsert', {
    key:'synthetic-draft-key-' + key, company:'Empresa de exemplo', role:'Cargo anterior',
    professional_intro:text, selected_skills, notes:'private notes', cover_letter:'private letter',
  });
  assert.ok(id);
  return id;
}

test('AI can select saved career text, using only bounded excerpts from the requesting account', async () => {
  const db = d1();
  const other = (await inviteAccount(db, account, { email:'other@example.test' })).account.id;
  const id = await save(db, account, 1, introduction, skills);
  await save(db, account, 2, 'Contato pessoal: example@example.test');
  await save(db, other, 3, 'Another account’s clinical pharmacist');
  const ai = { run:async (_model, { messages }) => {
    assert.deepEqual(JSON.parse(messages[1].content), {
      role:input.role, candidates:[{ introduction, skills }],
    });
    return { response:'0' };
  } };
  assert.deepEqual(await suggestDraft(db, account, input, ai), {
    method:'ai', suggestion:{ source:{ id, reference:1 }, introduction, skills },
  });
  assert.equal(db.sql.prepare('SELECT count(*) AS total FROM applications').get().total, 3);
  assert.equal(db.sql.prepare("SELECT count(*) AS total FROM applications WHERE submitted_at IS NOT NULL").get().total, 0);
  await assert.rejects(suggestDraft(db, account, { ...input, account:other }, ai), TypeError);
});

test('empty, unavailable and untrusted model responses leave only saved text eligible', async () => {
  const db = d1();
  const fail = { run:async () => { assert.fail('Unexpected inference'); } };
  assert.deepEqual(await suggestDraft(db, account, input, fail), { suggestion:null, method:'saved' });
  await save(db, account, 1, introduction, skills);
  const suggest = response => suggestDraft(db, account, input, { run:async () => ({ response }) });
  assert.deepEqual(await suggest('-1'), { suggestion:null, method:'ai' });
  for (const response of ['8', 'I have a PhD.', '{"index":0}']) {
    const result = await suggest(response);
    assert.equal(result.method, 'saved');
    assert.equal(result.suggestion.introduction, introduction);
  }
  assert.equal((await suggestDraft(db, account, input)).suggestion.introduction, introduction);
});
