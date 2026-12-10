import assert from 'node:assert/strict';
import { test } from 'node:test';
import { d1 } from './sqlite-d1.mjs';
import { applicationDefinitions, runApplicationTool } from '../mcp/application-tools.mjs';
import { inviteAccount, resolveAccount } from '../src/accounts.mjs';

const OWNER = 'acct_owner';
const run = (db, account, name, args) => runApplicationTool(db, account, 'synthetic-sub', 'praxis_' + name, args);

test('the answer bank is searchable, versioned and private to each account', async () => {
  const db = d1();
  await resolveAccount(db, 'owner@example.test', 'owner@example.test');
  const { account: friend } = await inviteAccount(db, OWNER, { email: 'friend@example.test' });
  await resolveAccount(db, 'friend@example.test', 'owner@example.test');
  const created = await run(db, OWNER, 'save_knowledge', { title: 'Short bio', content: 'Writer and QA analyst.' });
  assert.equal(created.revision, 1);
  const revised = await run(db, OWNER, 'save_knowledge', { id: created.id, expected_revision: 1, content: 'Writer, QA analyst and animator.', verification_status: 'reviewed' });
  assert.equal(revised.revision, 2);
  assert.deepEqual(await run(db, OWNER, 'save_knowledge', { id: created.id, expected_revision: 1, content: 'Stale' }), { error: 'conflict_or_not_found' });
  await assert.rejects(run(db, OWNER, 'save_knowledge', { id: created.id, expected_revision: 2, title: 'Renamed', content: 'x' }), /Revise by ID/);
  assert.equal((await run(db, OWNER, 'search_knowledge', { query: 'animator' })).items[0].id, created.id);
  assert.equal((await run(db, OWNER, 'get_knowledge_history', { id: created.id })).items.length, 2);
  assert.deepEqual((await run(db, friend.id, 'search_knowledge', { query: 'animator' })).items, []);
  assert.deepEqual(await run(db, friend.id, 'get_knowledge_history', { id: created.id }), { error: 'not_found' });
});

test('an application exports to Markdown only for its own account', async () => {
  const db = d1();
  const saved = await run(db, OWNER, 'upsert_application', { key: 'synthetic-export-0001', company: 'Example Co', role: 'Animator', job_url: 'https://jobs.example.test/9' });
  const exported = await run(db, OWNER, 'export_application_markdown', { id: saved.id });
  assert.equal(exported.filename, 'praxis-001.md');
  assert.match(exported.markdown, /Example Co/);
  assert.deepEqual(await run(db, 'acct_someone_else', 'export_application_markdown', { id: saved.id }), { error: 'not_found' });
});

test('the hand-off package refuses credential files, redacts secrets and points to the chosen assistant', async () => {
  const db = d1();
  const result = await run(db, OWNER, 'build_handoff_package', {
    template: 'review', destination: 'claude', request: 'Check this. token=abcdefghijklmnop',
    files: [{ name: 'src/app.mjs', text: 'const key = "sk-ant-' + 'a'.repeat(30) + '";\n' }, { name: 'config/.env', text: 'SECRET=1' }],
  });
  assert.equal(result.destination, 'Claude');
  assert.equal(result.open, 'https://claude.ai/new');
  assert.deepEqual(result.skipped, ['config/.env']);
  assert.ok(result.redactions >= 2);
  assert.doesNotMatch(result.markdown, /abcdefghijklmnop|sk-ant-a|SECRET=1/);
  assert.match(result.markdown, /## src\/app\.mjs/);
  assert.ok(result.tokens > 0);
});

test('every tool is described, and none of the new ones accepts an account argument', () => {
  for (const tool of applicationDefinitions) {
    assert.ok(tool.description.length > 20, tool.name);
    assert.equal(Object.hasOwn(tool.inputSchema.properties, 'account'), false, tool.name);
    assert.equal(Object.hasOwn(tool.inputSchema.properties, 'account_id'), false, tool.name);
  }
});

test('the search profile is per account and carries no personal identifiers', async () => {
  const { savePersonalProfile } = await import('../src/personal-profile.mjs');
  const { saveResume } = await import('../src/resume.mjs');
  const db = d1();
  await resolveAccount(db, 'owner@example.test', 'owner@example.test');
  const { account: friend } = await inviteAccount(db, OWNER, { email: 'friend@example.test' });
  await resolveAccount(db, 'friend@example.test', 'owner@example.test');
  assert.equal((await run(db, OWNER, 'get_search_profile', {})).empty, true);
  await savePersonalProfile(db, OWNER, { revision: 0, details: { name: 'Pessoa Exemplo', contact_email: 'contact@example.test', phone: '+55 67 90000-0000', profession: 'Documentação', city: 'Campo Grande', region: 'MS' } });
  await saveResume(db, OWNER, { revision: 0, resume: { target_roles: ['Redator técnico'], skills: [{ name: 'Markdown', level: 4 }],
    preferences: { work_modes: ['remote'], states: ['MS'] } } });
  const brief = await run(db, OWNER, 'get_search_profile', {});
  assert.equal(brief.empty, false);
  assert.deepEqual(brief.profile.target_roles, ['Redator técnico']);
  assert.deepEqual(brief.profile.preferences.work_modes, ['remote']);
  assert.equal(brief.profile.home_region, 'Campo Grande, MS');
  assert.doesNotMatch(JSON.stringify(brief), /Pessoa Exemplo|contact@example|90000/);
  assert.equal((await run(db, friend.id, 'get_search_profile', {})).empty, true);
  await assert.rejects(run(db, OWNER, 'get_search_profile', { account: friend.id }), /Invalid arguments/);
});
