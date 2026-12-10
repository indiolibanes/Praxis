import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inviteAccount, resolveAccount, setAccountStatus } from '../src/accounts.mjs';
import { experienceMonths, parseResume, resumeMarkdown, searchProfile } from '../src/resume.mjs';
import { d1 } from './sqlite-d1.mjs';
import { onRequest } from '../web/share/functions/api/praxis/v1/[[path]].js';

const owner = 'acct_owner';

const sample = {
  headline: 'Redator técnico e QA',
  target_roles: ['Redator técnico', 'Analista de QA', 'redator técnico'],
  experiences: [
    { id: 'exp-1', title: 'Analista de suporte', organization: 'Empresa Sintética', work_mode: 'remote',
      start: '2022-01', end: '2023-12', description: 'Documentei 40 procedimentos.', skills: ['Documentação'] },
    { id: 'exp-2', title: 'Redator freelance', kind: 'freelance', start: '2023-06', current: true, end: '2024-01' },
  ],
  education: [{ degree: 'Técnico em Automação Industrial', institution: 'Escola Sintética', level: 'tecnico', status: 'in_progress', start: '2025-02' }],
  courses: [{ name: 'Testes de software', provider: 'Plataforma Sintética', hours: 40, year: 2024, url: 'https://example.test/c' }],
  skills: [{ name: 'Markdown', level: 4 }, { name: 'markdown', level: 1 }, { name: 'Playwright' }],
  languages: [{ name: 'Inglês', level: 'advanced' }],
  preferences: { work_modes: ['remote', 'hybrid'], schedules: ['full_time'], states: ['MS', 'SP'], cities: ['Campo Grande'], available_from: 'immediate' },
};

test('parseResume normalizes, deduplicates and fills defaults', () => {
  const resume = parseResume(sample);
  assert.deepEqual(resume.target_roles, ['Redator técnico', 'Analista de QA']);
  assert.deepEqual(resume.skills, [{ name: 'Markdown', level: 4 }, { name: 'Playwright', level: 2 }]);
  assert.equal(resume.experiences[1].end, null, 'a current job has no end date');
  assert.equal(resume.experiences[0].kind, 'employment');
  assert.equal(resume.education[0].id, 'edu-1');
  assert.equal(resume.preferences.remote_anywhere, true);
  assert.equal(resume.preferences.relocate, false);
});

test('parseResume rejects unexpected or unsafe input', () => {
  const bad = [
    { unknown: 1 },
    { experiences: [{ organization: 'Sem cargo' }] },
    { experiences: [{ title: 'X', start: '2024-05', end: '2023-01' }] },
    { experiences: [{ title: 'X', start: '2024-13' }] },
    { experiences: [{ id: 'a', title: 'X' }, { id: 'a', title: 'Y' }] },
    { courses: [{ name: 'X', url: 'http://example.test' }] },
    { courses: [{ name: 'X', url: 'https://user:pass@example.test' }] },
    { skills: [{ name: 'X', level: 5 }] },
    { preferences: { work_modes: ['moon'] } },
    { preferences: { states: ['XX'] } },
    { headline: 'a\u0000b' },
    { skills: Array.from({ length: 51 }, (_, index) => ({ name: 'S' + index })) },
  ];
  for (const input of bad) assert.throws(() => parseResume(input), TypeError, JSON.stringify(input));
});

test('experienceMonths counts overlapping months once and skips volunteering', () => {
  const resume = parseResume({ experiences: [
    { title: 'A', start: '2024-01', end: '2024-06' },
    { title: 'B', start: '2024-04', end: '2024-09' },
    { title: 'C', kind: 'volunteer', start: '2020-01', end: '2020-12' },
  ] });
  assert.equal(experienceMonths(resume), 9);
  assert.equal(experienceMonths(parseResume({ experiences: [{ title: 'Atual', start: '2026-01', current: true }] }), new Date('2026-06-15')), 6);
});

test('searchProfile carries career signals but no personal identifiers', () => {
  const brief = searchProfile(parseResume(sample), {
    name: 'Pessoa Exemplo', contact_email: 'contact@example.test', phone: '+55 67 90000-0000',
    profession: 'Documentação técnica', city: 'Campo Grande', region: 'MS',
  }, new Date('2026-12-10'));
  const serialized = JSON.stringify(brief);
  assert.doesNotMatch(serialized, /Pessoa Exemplo|contact@example|90000/);
  assert.equal(brief.home_region, 'Campo Grande, MS');
  assert.deepEqual(brief.preferences.work_modes, ['remote', 'hybrid']);
  assert.ok(brief.experience_months > 30);
});

test('resumeMarkdown renders every section and escapes Markdown', () => {
  const markdown = resumeMarkdown(parseResume({ ...sample, summary: 'Uso *IA* com cuidado.' }), { name: 'Pessoa Exemplo', contact_email: 'contact@example.test' });
  for (const heading of ['# Pessoa Exemplo', '## Resumo', '## Experiência', '## Formação', '## Cursos complementares', '## Competências', '## Idiomas']) {
    assert.ok(markdown.includes(heading), heading);
  }
  assert.ok(markdown.includes('Uso \\*IA\\* com cuidado.'));
  assert.ok(markdown.includes('Redator freelance (Freelance)'));
  assert.ok(markdown.includes('06/2023 – atual'));
});

async function fixture() {
  const db = d1();
  await resolveAccount(db, 'owner@example.test', 'owner@example.test');
  const { account } = await inviteAccount(db, owner, { email: 'member@example.test' });
  await resolveAccount(db, 'member@example.test', 'owner@example.test');
  const call = (id, route, input, method = 'PUT') => onRequest({
    request: new Request('https://example.test/api/praxis/v1/me/' + route.join('/'), input === undefined ? {} : {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    }),
    env: { PRAXIS_DB: db },
    data: { share: { account: id, role: id === owner ? 'owner' : 'member' } },
    params: { path: ['me', ...route] },
  }, { standalone: true });
  return { db, member: account.id, call };
}

test('résumé API is per account, revision-guarded and exportable', async () => {
  const { db, member, call } = await fixture();
  const empty = await call(member, ['resume']);
  assert.equal(empty.status, 200);
  assert.match(empty.headers.get('Cache-Control'), /no-store/);
  assert.equal((await empty.json()).revision, 0);

  const saved = await call(member, ['resume'], { revision: 0, resume: sample });
  assert.equal(saved.status, 200);
  const first = await saved.json();
  assert.equal(first.revision, 1);

  const stale = await call(member, ['resume'], { revision: 0, resume: sample });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'resume_conflict');

  const ownerView = await (await call(owner, ['resume'])).json();
  assert.equal(ownerView.revision, 0, 'the owner does not see another account’s résumé');

  const invalid = await call(member, ['resume'], { revision: 1, resume: { skills: [{ name: 'X', level: 9 }] } });
  assert.equal(invalid.status, 400);

  const markdown = await call(member, ['resume', 'markdown']);
  assert.equal(markdown.status, 200);
  assert.match(markdown.headers.get('Content-Type'), /text\/markdown/);
  assert.match(await markdown.text(), /## Experiência/);

  const wrongMethod = await call(member, ['resume'], { revision: 1, resume: sample }, 'POST');
  assert.equal(wrongMethod.status, 405);

  await setAccountStatus(db, member, { status: 'disabled' });
  const paused = await call(member, ['resume'], { revision: 1, resume: sample });
  assert.equal(paused.status, 409, 'a paused account cannot write');
});

test('résumé routes exist only on the standalone site and for signed-in writers', async () => {
  const { member } = await fixture();
  const shareRequest = await onRequest({
    request: new Request('https://example.test/api/praxis/v1/me/resume'),
    env: { PRAXIS_DB: d1() }, data: { share: { account: member, role: 'member' } }, params: { path: ['me', 'resume'] },
  });
  assert.equal(shareRequest.status, 404);
  const reader = await onRequest({
    request: new Request('https://example.test/api/praxis/v1/me/resume'),
    env: { PRAXIS_DB: d1() }, data: { share: { account: member, role: 'reader' } }, params: { path: ['me', 'resume'] },
  }, { standalone: true });
  assert.equal(reader.status, 403);
});

test('draft suggestions prefer the résumé summary and the skills named in the job title', async () => {
  const { suggestDraft } = await import('../src/draft-suggestions.mjs');
  const { saveResume } = await import('../src/resume.mjs');
  const { db, member } = await fixture();
  await saveResume(db, member, { revision: 0, resume: { summary: 'Redator técnico com foco em documentação clara.',
    skills: [{ name: 'Figma', level: 4 }, { name: 'Markdown', level: 2 }] } });
  const result = await suggestDraft(db, member, { role: 'Technical writer (Markdown)' });
  assert.equal(result.method, 'profile');
  assert.equal(result.suggestion.introduction, 'Redator técnico com foco em documentação clara.');
  assert.deepEqual(result.suggestion.skills, ['Markdown', 'Figma']);
});
