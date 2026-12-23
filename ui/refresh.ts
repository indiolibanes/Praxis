import type { FeedStatus, Opportunity } from './opportunity-data';
import type { View } from './Opportunities';
// Pure helpers for the "reload opportunities" button. No DOM access, so they can be tested with plain Node.
//
// Reloads can follow an ingestion on the standalone site, which may also consult official employer boards.

const latestRun: Record<string, string> = { partial: 'A tentativa mais recente foi parcial.', failed: 'A tentativa mais recente falhou.', running: 'Há uma tentativa em andamento.' };

const plural = (count: number, one: string, many: string) => count + ' ' + (count === 1 ? one : many);

const radarZone = 'America/Campo_Grande';
const radarDate = new Intl.DateTimeFormat('sv-SE', { timeZone: radarZone });
const radarClock = new Intl.DateTimeFormat('pt-BR', { timeZone: radarZone, hour: '2-digit', minute: '2-digit' });

export function radarDay(value: string | null | undefined): string {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const instant = Date.parse(value ?? '');
  return Number.isFinite(instant) ? radarDate.format(instant) : '';
}

export const radarTime = (date: Date) => radarClock.format(date);
export const dateLabel = (value?: string | null) => radarDay(value).split('-').reverse().join('/') || null;

export function describeSync({ created, updated, applied, pending, rejected, checkedSources, failedSources }: {created: number; updated: number; applied: number; pending: number; rejected: number; checkedSources?: number; failedSources?: number}) {
  const parts = [];
  if (applied) parts.push('Gravação confirmada: ' + plural(created, 'vaga inserida', 'vagas inseridas') +
    ' e ' + plural(updated, 'vaga atualizada', 'vagas atualizadas') + '.');
  if (pending) parts.push('Há lote sendo processado pelo radar.');
  if (rejected) parts.push('Há resultados que precisam de revisão.');
  if (checkedSources) parts.push(plural(checkedSources, 'fonte oficial consultada', 'fontes oficiais consultadas') + '.');
  if (failedSources) parts.push(plural(failedSources, 'fonte indisponível', 'fontes indisponíveis') + '.');
  if (checkedSources && !applied && !rejected) parts.push('Nenhuma vaga nova elegível para gravar.');
  if (!parts.length) parts.push('Nenhum lote recente aguardava gravação.');
  return parts.join(' ');
}

/** Identifiers of the opportunities currently on screen, kept to compare with the next reload. */
export const idsOf = (items: Pick<Opportunity, 'id'>[]) => new Set(items.map(item => item.id));

/**
 * Builds the feedback shown after a reload.
 */
export function describeRefresh({ previousIds, items, runs = [], configured = false, checkedAt = '' }: {previousIds: Set<string> | null; items: Pick<Opportunity, 'id'>[]; runs: FeedStatus['items']; configured: boolean; checkedAt: string}) {
  const parts = [];
  if (previousIds) {
    const added = items.filter(item => !previousIds.has(item.id)).length;
    const gone = [...previousIds].filter(id => !items.some(item => item.id === id)).length;
    parts.push(added ? plural(added, 'vaga nova', 'vagas novas') + ' desde o último carregamento.' : 'Nenhuma vaga nova desde o último carregamento.');
    if (gone) parts.push(plural(gone, 'vaga saiu', 'vagas saíram') + ' da lista (tratadas ou encerradas).');
  }
  const last = runs[0];
  const lastComplete = runs.find(run => run.status === 'complete');
  const completedOn = lastComplete && dateLabel(lastComplete.completed_at);
  if (!last) {
    parts.push('O banco ainda não tem uma sincronização registrada.');
  } else {
    parts.push(completedOn ? 'Última sincronização do radar: ' + completedOn + '.' : 'Nenhuma sincronização do radar foi concluída até agora.');
    if (last.status !== 'complete') parts.push(latestRun[last.status] || 'A tentativa mais recente não foi concluída.');
  }
  if (!configured) parts.push('A integração do radar aguarda configuração.');
  if (checkedAt) parts.push('Consultado às ' + checkedAt + '.');
  return parts.join(' ');
}

/** Values of the filter controls, so a reload does not throw away what the person had selected. */
export function captureView({ query, platform, selects, relevance, from, sort, grouping, panelOpen, fitOnly = false }: View) {
  return { query, platform, selects: { ...selects }, relevance, from, sort, ...(grouping ? { grouping } : {}), panelOpen, fitOnly };
}
