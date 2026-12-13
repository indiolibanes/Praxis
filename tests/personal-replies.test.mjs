// The browser accepts a save only when the reply equals the canonical form of what it sent. Its canonical form is a
// mirror of the server's normalization, so this test feeds the same synthetic payloads to both and requires equality:
// a drift would make legitimate saves fail in the interface.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { build } from 'esbuild';
import { d1 } from './sqlite-d1.mjs';
import { OWNER_ACCOUNT, resolveAccount } from '../src/accounts.mjs';
import { parseResume, saveResume } from '../src/resume.mjs';
import { getPersonalProfile, savePersonalProfile } from '../src/personal-profile.mjs';

const { outputFiles } = await build({ entryPoints: ['ui/personal-replies.ts'], bundle: true, write: false, format: 'esm' });
const replies = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const owner = 'owner@example.test';

const resumes = [
  {},
  {
    headline: '  Técnico de campo  ', summary: ' Resumo sintético. ', target_roles: [' Analista ', 'analista', '', 'Redator'],
    experiences: [
      { id: 'exp-a1', title: ' Cargo ', organization: '', location: ' Cidade ', work_mode: null, kind: 'freelance',
        start: '2020-02', end: '2021-01', current: true, description: ' Fiz algo. ', skills: ['Markdown', ' markdown ', 'Git'] },
      { id: 'exp-b2', title: 'Outro', organization: 'Empresa', location: '', work_mode: 'remote', kind: 'employment',
        start: null, end: null, current: false, description: '', skills: [] },
    ],
    education: [{ id: 'edu-c3', degree: ' Curso ', institution: '', field: ' Área ', level: 'tecnico', status: 'in_progress', start: '2019-03', end: null }],
    courses: [
      { id: 'course-d4', name: 'Curso livre', provider: ' Plataforma ', hours: 40, year: 2024, url: 'https://Example.test/certificado?a=1' },
      { id: 'course-e5', name: 'Outro curso', provider: '', hours: null, year: null, url: null },
    ],
    skills: [{ name: ' Python ', level: 4 }, { name: 'python', level: 1 }, { name: 'Figma', level: 2 }],
    languages: [{ name: ' Italiano ', level: 'basic' }],
    preferences: { work_modes: ['remote', 'hybrid'], schedules: ['full_time'], shifts: [], available_from: '30_days',
      states: ['MS', 'SP'], cities: [' Campo Grande ', 'campo grande'], remote_anywhere: false, relocate: true },
  },
];

test('the browser canonical résumé equals parseResume for the payloads it sends', () => {
  for (const payload of resumes) assert.deepEqual(replies.canonicalResume(payload), parseResume(payload));
});

test('a real résumé save reply is accepted and partial or foreign replies are refused', async t => {
  const db = d1();
  t.after(() => db.sql.close());
  await resolveAccount(db, owner, owner);
  const payload = resumes[1];
  const reply = await saveResume(db, OWNER_ACCOUNT, { revision: 0, resume: payload });
  assert.equal(replies.resumeSaved(JSON.parse(JSON.stringify(reply)), 0, payload), true);
  for (const bad of [{ ...reply, revision: 2 }, { ...reply, resume: {} }, { ...reply, resume: { ...reply.resume, summary: '' } },
    { revision: 1 }, { ...reply, extra: true }, null, []]) {
    assert.equal(replies.resumeSaved(bad, 0, payload), false, JSON.stringify(bad)?.slice(0, 80));
  }
  assert.equal(replies.resumeRead({ revision: 0, resume: parseResume({}) }), true);
  assert.equal(replies.resumeRead({ revision: 0, resume: {} }), false);
});

test('a real profile save reply is accepted, with and without private fields, and partial replies are refused', async t => {
  const db = d1();
  t.after(() => db.sql.close());
  await resolveAccount(db, owner, owner);
  const secret = randomBytes(32).toString('hex');
  const details = {
    name: ' Nome Sintético ', preferred_name: '', contact_email: ' Contato@Example.TEST ', phone: '', city: 'Cidade', region: '',
    country: '', profession: ' Profissão ', experience_years: 3, management_years: null, introduction: '', education: '',
    skills: ['Git', ' git', 'Git', ''], languages: '', linkedin_url: 'https://Example.test/perfil', portfolio_url: '',
  };
  let revision = 0;
  for (const private_details of [undefined, { cpf: '529.982.247-25', street: ' Rua Sintética 1 ', complement: '', district: '', postal_code: '' }]) {
    const payload = { revision, details, ...(private_details && { private_details }) };
    const reply = JSON.parse(JSON.stringify(await savePersonalProfile(db, OWNER_ACCOUNT, payload, secret)));
    assert.equal(replies.profileSaved(reply, payload), true, JSON.stringify(reply));
    for (const bad of [{ ...reply, details: {} }, { ...reply, revision: reply.revision + 1 }, { ...reply, private_available: 'yes' },
      { ...reply, details: { ...reply.details, name: 'Outro' } }, { revision: reply.revision }]) {
      assert.equal(replies.profileSaved(bad, payload), false, JSON.stringify(bad).slice(0, 80));
    }
    revision = reply.revision;
  }
  // GET contract (review of bd8ec9d, R03-B): the real reply passes with and without a key; broken private groups fail.
  const loaded = JSON.parse(JSON.stringify(await getPersonalProfile(db, OWNER_ACCOUNT, secret)));
  assert.equal(replies.profileRead(loaded), true);
  assert.equal(loaded.private_details.street, 'Rua Sintética 1');
  assert.equal(replies.profileRead(JSON.parse(JSON.stringify(await getPersonalProfile(db, OWNER_ACCOUNT, undefined)))), true);
  const broken = [
    data => { delete data.private_details; }, data => { data.private_details = null; }, data => { data.private_details = []; },
    data => { data.private_details = { street: 42 }; }, data => { data.private_details.other = 'x'; }, data => { delete data.private_available; },
    data => { data.private_available = 'true'; }, data => { data.private_available = false; }, data => { data.details = null; },
    data => { data.details.name = 7; }, data => { data.details.unknown = 'x'; }, data => { data.extra = true; }, data => { data.revision = -1; },
  ];
  for (const change of broken) {
    const data = structuredClone(loaded);
    change(data);
    assert.equal(replies.profileRead(data), false, change.toString());
  }
  assert.equal(replies.photoRead({ photo: null }), true);
  for (const bad of [{}, { photo: 42 }, { photo: '' }, [], null]) assert.equal(replies.photoRead(bad), false);
  assert.equal(replies.photoSaved({ photo: 'AAAA' }, 'AAAA'), true);
  assert.equal(replies.photoSaved({ photo: 'AAAA' }, null), false);
});
