import { requestPraxis } from '../web/praxis/http.js';
import { dateLabel } from '../web/share/src/scripts/praxis-refresh.js';
import { salaryRange } from '../web/share/src/scripts/praxis-format.js';
import { canMatch, matchOpportunity } from '../web/share/src/scripts/praxis-match.js';
import { experienceMonths } from '../shared/praxis-resume-assist.mjs';

export const opportunityApi = '/api/praxis-opportunities/v1/';
export const opportunityUrl = '?view=opportunities';
export const states: Record<string, string> = {
  new: 'Nova', evaluating: 'Em análise', favorite: 'Favoritada', selected: 'Selecionada',
  submitted: 'Candidatura enviada', discarded: 'Descartada', closed: 'Encerrada', archived: 'Arquivada',
};
export const availability: Record<string, string> = { open: 'Aberta', closed: 'Encerrada', unknown: 'Não verificada' };
export const filters = {
  seniority: 'Senioridade', work_mode: 'Modalidade', location: 'Localização',
  professional_area: 'Área profissional', employment_type: 'Regime', availability: 'Disponibilidade', manual_state: 'Situação',
} as const;
export type FilterKey = keyof typeof filters;

export interface Opportunity extends Record<FilterKey, string | null> {
  id: string;
  revision: number;
  role: string;
  company: string;
  platform: string | null;
  platforms?: string[];
  discovered_at: string;
  published_at: string | null;
  verified_at: string | null;
  relevance: number | null;
  salary_min: number | null;
  salary_max: number | null;
  currency: string | null;
  salary_period: string | null;
  summary?: string | null;
  alignment_reason?: string | null;
  blockers?: string | null;
  personal_notes?: string | null;
  application_id?: string | null;
  manual_state: string;
  availability: string;
}
interface Run {
  status: string;
  completed_at: string | null;
  started_at: string;
  received: number;
  created: number;
  duplicates: number;
  rejected: number;
  errors: number;
}
export interface FeedStatus {
  items: Run[];
  configured?: boolean;
  manualSync?: boolean;
  owner?: boolean;
  ownerWrite?: boolean;
}
export interface OpportunityDetailData {
  item: Opportunity;
  sources: { platform: string; original_url: string }[];
  events: { id: string; event_type: string; actor: string; created_at: string; details: unknown }[];
}
export interface Match {
  fit: boolean;
  level: string;
  score: number;
  reasons: string[];
  gaps: string[];
}
interface Page {
  items: Opportunity[];
  next: number | null;
}

export function sourcePlatforms(item: Opportunity) {
  return (item.platforms?.length ? item.platforms : [item.platform]).filter((name): name is string => Boolean(name));
}

export const displayDate = (value?: string | null) => dateLabel(value) || 'Não informada';
export const salary = (item: Opportunity) => salaryRange(item.salary_min, item.salary_max, item.currency, item.salary_period);
export const mutable = (item: Opportunity) => !item.application_id
  && !['discarded', 'submitted', 'closed', 'archived'].includes(item.manual_state);
export const opportunityDetailPath = (id: string) => opportunityApi + 'opportunities/' + encodeURIComponent(id);

async function careerProfile() {
  try {
    const [saved, profile] = await Promise.all([
      requestPraxis('/api/praxis/v1/me/resume'),
      requestPraxis('/api/praxis/v1/me/profile').catch(() => ({ details: {} })),
    ]);
    const details = profile.details ?? {};
    const resume = saved.resume;
    return { resume, details, months: experienceMonths(resume), ready: canMatch(resume, details) };
  } catch {
    return null;
  }
}

export async function loadOpportunities(history: boolean, selected: string | null, writable: (allowed: boolean) => void) {
  const [first, status, profile]: [Page, FeedStatus, Awaited<ReturnType<typeof careerProfile>>] = await Promise.all([
    requestPraxis(opportunityApi + 'opportunities' + (history ? '?history=1' : '')),
    requestPraxis(opportunityApi + 'status'), careerProfile(),
  ]);
  if (!status || !Array.isArray(status.items) || status.items.some(run => !run)) throw new TypeError('Invalid feed status');
  if (status.ownerWrite) writable(true);
  const items = [...first.items];
  let next = first.next;
  while (next !== null && next < 100000) {
    const page: Page = await requestPraxis(opportunityApi + 'opportunities?offset=' + next + (history ? '&history=1' : ''));
    items.push(...page.items);
    next = page.next;
  }
  if (items.some(item => !item || typeof item.discovered_at !== 'string')) throw new TypeError('Invalid opportunity list');
  const detail: OpportunityDetailData | null = selected ? await requestPraxis(opportunityDetailPath(selected)) : null;
  if (selected && (!detail?.item || !Array.isArray(detail.sources) || detail.sources.some(source => !source)
    || !Array.isArray(detail.events) || detail.events.some(event => !event))) throw new TypeError('Invalid opportunity detail');
  const matches = new Map<string, Match>();
  if (profile?.ready) {
    for (const item of detail ? [detail.item] : items) {
      const match = matchOpportunity(item, profile.resume, profile.details, profile.months);
      if (match) matches.set(item.id, match);
    }
  }
  return { items, status, detail, matches, incompleteProfile: profile && !profile.ready, truncated: next !== null };
}
export type Feed = Awaited<ReturnType<typeof loadOpportunities>>;
