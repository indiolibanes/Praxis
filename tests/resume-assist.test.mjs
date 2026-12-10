import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseResume } from '../src/resume.mjs';
import {
  completeness, resumeOutline, reviewText, skillAreas, suggestDescription, suggestHeadline, suggestSkills,
  suggestSummary, suggestTargetRoles,
} from '../web/share/src/scripts/praxis-resume-assist.js';

const resume = parseResume({
  target_roles: ['Redator técnico'],
  experiences: [{ title: 'Analista de suporte', organization: 'Empresa Sintética', start: '2022-01', end: '2024-06',
    description: 'Fui responsável por documentação em Markdown e testes de software com Playwright.' }],
  education: [{ degree: 'Técnico em Automação Industrial', status: 'in_progress' }],
  skills: [{ name: 'Markdown', level: 4 }, { name: 'Figma', level: 2 }],
  languages: [{ name: 'Inglês', level: 'advanced' }],
  preferences: { work_modes: ['remote'] },
});

test('suggestSkills finds cited skills that are not listed yet, with their sources', () => {
  const names = suggestSkills(resume).map(skill => skill.name);
  assert.ok(names.includes('Playwright'));
  assert.ok(names.includes('Testes de software'));
  assert.ok(!names.includes('Markdown'), 'listed skills are not suggested again');
  const context = parseResume({ experiences: [{ title: 'Operador', description: 'Atuei em um contexto de alta demanda.' }] });
  assert.ok(!suggestSkills(context).some(skill => skill.name === 'Redação'), '“contexto” is not writing');
  const playwright = suggestSkills(resume).find(skill => skill.name === 'Playwright');
  assert.deepEqual(playwright.sources, ['Experiência: Analista de suporte']);
});

test('suggestTargetRoles avoids false positives and duplicates', () => {
  const roles = suggestTargetRoles(resume);
  assert.ok(roles.includes('Analista de QA'));
  assert.ok(!roles.includes('Designer UX/UI'), '“fui” is not “UI”');
  assert.ok(!roles.includes('Desenvolvedor(a) de software'), 'testing software is not development');
  assert.ok(!roles.includes('Redator(a) técnico(a)'), 'already listed as “Redator técnico”');
});

test('reviewText flags weak phrasing, missing numbers and empty text', () => {
  const tips = reviewText('Fui responsável por textos.');
  assert.ok(tips.some(tip => tip.includes('verbo de ação')));
  assert.ok(tips.some(tip => tip.includes('número')));
  assert.equal(reviewText('', 'summary').length, 1);
  assert.deepEqual(reviewText('Documentei 40 procedimentos de suporte em Markdown, reduzindo em 30% as dúvidas repetidas da equipe de atendimento ao longo de seis meses.'), []);
});

test('suggestions are assembled only from saved facts', () => {
  assert.equal(suggestHeadline(resume), 'Redator técnico · Markdown · Figma');
  const summary = suggestSummary(resume, {}, 30);
  assert.match(summary, /^Redator técnico com 2 anos de experiência\./);
  assert.match(summary, /Técnico em Automação Industrial/);
  assert.match(summary, /Inglês avançado/);
  assert.match(summary, /regime remoto/);
  assert.match(suggestDescription(resume.experiences[0]), /^• Atuei como analista de suporte na Empresa Sintética\./);
});

test('completeness weighs the steps and points to the right tab', () => {
  const empty = completeness(parseResume({}), {}, false);
  assert.equal(empty.percent, 0);
  assert.equal(empty.missing[0].tab, 'dados');
  const partial = completeness(resume, { contact_email: 'a@example.test', city: 'X', region: 'MS' }, true);
  assert.ok(partial.percent > 40 && partial.percent < 100);
  assert.ok(partial.missing.some(step => step.key === 'courses'));
});

test('skillAreas splits weight by area and resumeOutline omits identity by default', () => {
  const areas = skillAreas(resume);
  assert.equal(Math.round(areas.reduce((sum, area) => sum + area.share, 0) * 100), 100);
  const outline = resumeOutline(resume);
  assert.doesNotMatch(outline, /^# /m, 'no name heading without identity');
  assert.match(outline, /## Experiência/);
  assert.match(resumeOutline(resume, { name: 'Pessoa Exemplo' }), /^# Pessoa Exemplo/);
});
