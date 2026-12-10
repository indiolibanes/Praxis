import test from 'node:test';
import assert from 'node:assert/strict';
import { captureView, dateLabel, describeRefresh, idsOf, radarDay } from '../web/share/src/scripts/praxis-refresh.js';

const item = id => ({ id });
const run = (status, completed_at = '2026-12-02T12:00:00Z') => ({ status, completed_at, started_at: completed_at });

test('interprets the radar day in Campo Grande while keeping calendar-only dates', () => {
  assert.equal(radarDay('2026-12-10T01:21:03.701Z'), '2026-12-09');
  assert.equal(dateLabel('2026-12-10T01:21:03.701Z'), '09/12/2026');
  assert.equal(dateLabel('2026-12-10'), '10/12/2026');
  assert.equal(dateLabel(null), null);
});

test('reports new listings and the last completed sync', () => {
  const text = describeRefresh({
    previousIds: idsOf([item('a')]),
    items: [item('a'), item('b'), item('c')],
    runs: [run('complete')],
    configured: true,
    checkedAt: '20:47',
  });
  assert.match(text, /^2 vagas novas desde o último carregamento\./);
  assert.match(text, /Última sincronização do radar: 02\/12\/2026\./);
  assert.match(text, /Consultado às 20:47\./);
  assert.doesNotMatch(text, /aguarda configuração/);
});

test('says plainly when nothing new arrived instead of claiming an update', () => {
  const text = describeRefresh({ previousIds: idsOf([item('a')]), items: [item('a')], runs: [run('complete')], configured: true });
  assert.match(text, /^Nenhuma vaga nova desde o último carregamento\./);
  assert.doesNotMatch(text, /atualizada/i);
});

test('uses the singular for one new listing', () => {
  const text = describeRefresh({ previousIds: new Set(), items: [item('a')], runs: [run('complete')], configured: true });
  assert.match(text, /^1 vaga nova desde/);
});

test('mentions listings that left the visible list', () => {
  const text = describeRefresh({ previousIds: idsOf([item('a'), item('b')]), items: [item('a')], runs: [run('complete')], configured: true });
  assert.match(text, /1 vaga saiu da lista/);
});

test('explains that the button only rereads the database when no sync was ever recorded', () => {
  const text = describeRefresh({ previousIds: idsOf([]), items: [], runs: [], configured: false });
  assert.match(text, /só recarrega o que já está no banco/);
  assert.match(text, /aguarda configuração/);
});

test('flags a latest run that did not complete, and does not invent a sync date', () => {
  const failed = describeRefresh({ previousIds: idsOf([]), items: [], runs: [run('failed')], configured: true });
  assert.match(failed, /Nenhuma sincronização do radar foi concluída/);
  assert.match(failed, /A tentativa mais recente falhou\./);
  const partial = describeRefresh({ previousIds: idsOf([]), items: [], runs: [run('partial', '2026-12-05T10:00:00Z'), run('complete')], configured: true });
  assert.match(partial, /Última sincronização do radar: 02\/12\/2026\./);
  assert.match(partial, /foi parcial\./);
});

test('first load has no comparison sentence', () => {
  const text = describeRefresh({ previousIds: null, items: [item('a')], runs: [run('complete')], configured: true });
  assert.doesNotMatch(text, /desde o último carregamento/);
});

test('captureView copies the selects so later edits do not leak into the snapshot', () => {
  const selects = { work_mode: 'remote' };
  const view = captureView({ query: 'ux', platform: 'Indeed', selects, relevance: 'high', from: '', sort: 'relevance', panelOpen: true });
  selects.work_mode = 'onsite';
  assert.equal(view.selects.work_mode, 'remote');
  assert.equal(view.panelOpen, true);
});
