import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResume } from '../src/resume.mjs';
import { canMatch, detectModes, detectSchedules, detectStates, matchOpportunity } from '../web/share/src/scripts/praxis-match.js';

const resume = parseResume({
  target_roles: ['Redator técnico', 'Analista de QA'],
  experiences: [{ title: 'Analista de suporte', start: '2023-01', end: '2024-12', description: 'Documentação em Markdown.' }],
  skills: [{ name: 'Markdown', level: 4 }, { name: 'Playwright', level: 2 }, { name: 'Jira', level: 2 }],
  preferences: { work_modes: ['remote', 'hybrid'], schedules: ['full_time'], states: ['MS'], cities: ['Campo Grande'] },
});

test('detectors read work mode, contract and Brazilian states', () => {
  assert.deepEqual(detectModes({ work_mode: 'Remoto' }), ['remote']);
  assert.deepEqual(detectModes({ work_mode: '', location: 'Home office, Brasil' }), ['remote']);
  assert.deepEqual(detectSchedules({ employment_type: 'CLT' }), ['full_time']);
  assert.deepEqual(detectSchedules({ employment_type: 'PJ' }), ['freelance']);
  assert.deepEqual(detectStates('Três Lagoas, MS'), ['MS']);
  assert.deepEqual(detectStates('São Paulo - SP'), ['SP']);
  assert.deepEqual(detectStates('Cuiabá, Mato Grosso'), ['MT']);
  assert.deepEqual(detectStates('Vaga para pessoas no Brasil'), [], '“para” is not Pará');
});

test('a remote writing job in the target role ranks high', () => {
  const result = matchOpportunity({ role: 'Redator(a) técnico(a) júnior', work_mode: 'Remoto', location: 'Brasil',
    employment_type: 'Full-time', summary: 'Documentação de APIs em Markdown.' }, resume, {}, 24);
  assert.equal(result.fit, true);
  assert.ok(result.score >= 70, String(result.score));
  assert.equal(result.level, 'Muito compatível');
  assert.ok(result.reasons.includes('Cargo que você procura'));
  assert.ok(result.reasons.some(reason => reason.includes('Markdown')));
});

test('on-site work outside the chosen region is ruled out unless the person relocates', () => {
  const item = { role: 'Analista de QA', work_mode: 'Presencial', location: 'Porto Alegre, RS', employment_type: 'CLT' };
  const out = matchOpportunity(item, resume, {}, 24);
  assert.equal(out.fit, false);
  assert.ok(out.gaps.some(gap => gap.includes('região')) || out.gaps.some(gap => gap.includes('Modalidade')));
  const relocating = parseResume({ ...resume, preferences: { ...resume.preferences, work_modes: ['onsite'], relocate: true } });
  const moved = matchOpportunity(item, relocating, {}, 24);
  assert.equal(moved.fit, true);
  assert.ok(moved.gaps.some(gap => gap.includes('aceita mudar')));
});

test('hybrid work in the chosen state fits; a different mode does not', () => {
  const hybrid = matchOpportunity({ role: 'Analista de QA', work_mode: 'Híbrido', location: 'Campo Grande, MS' }, resume, {}, 24);
  assert.equal(hybrid.fit, true);
  assert.ok(hybrid.reasons.includes('Na região escolhida'));
  const onsite = matchOpportunity({ role: 'Analista de QA', work_mode: 'Presencial', location: 'Campo Grande, MS' }, resume, {}, 24);
  assert.equal(onsite.fit, false);
});

test('seniority, contract and abroad-only remote become gaps, not hidden scores', () => {
  const senior = matchOpportunity({ role: 'Senior QA Engineer', work_mode: 'Remote', location: 'United States', employment_type: 'Part-time' }, resume, {}, 24);
  assert.ok(senior.gaps.includes('Pede senioridade acima do seu histórico'));
  assert.ok(senior.gaps.some(gap => gap.includes('fora do Brasil')));
  assert.ok(senior.gaps.some(gap => gap.includes('Regime')));
});

test('unrelated jobs score low and an empty résumé yields no score', () => {
  const unrelated = matchOpportunity({ role: 'Vendedor de loja', work_mode: 'Remoto', location: 'Brasil' }, resume, {}, 24);
  assert.ok(unrelated.score < 45, String(unrelated.score));
  const empty = parseResume({});
  assert.equal(canMatch(empty), false);
  assert.equal(matchOpportunity({ role: 'Redator' }, empty), null);
});
