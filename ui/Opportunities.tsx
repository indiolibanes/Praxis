import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { postingSections } from './posting';
import indeedLogo from '../web/praxis/indeed.svg';
import { initials } from './format';
import { countUp, enter, settle } from './motion';
import { captureView, describeRefresh, describeSync, idsOf, radarDay, radarTime } from './refresh';
import { safeOriginal } from './application-data';
import { OpportunityCardActions, OpportunityEditor } from './OpportunityActions';
import { failure } from './failure';
import { availability, displayDate, filters, loadOpportunities, opportunityApi, opportunityUrl, salary, sourcePlatforms, states } from './opportunity-data';
import type { Feed, FilterKey, Match, Opportunity, OpportunityDetailData } from './opportunity-data';

const filterKeys = Object.keys(filters) as FilterKey[];
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const alpha = (a: string, b: string) => a.localeCompare(b, 'pt-BR');
const optionLabel = (key: FilterKey, value: string) => (key === 'manual_state' ? states[value] : key === 'availability' ? availability[value] : value) ?? value;
const resultsCount = (count: number) => count ? count + (count === 1 ? ' oportunidade encontrada.' : ' oportunidades encontradas.') : 'Nenhuma oportunidade encontrada.';

export function MatchSummary({ match }: { match: Match }) {
  const notes = [
    ...match.reasons.slice(0, 3).map(text => ({ text, gap: false })),
    ...match.gaps.slice(0, 2).map(text => ({ text, gap: true })),
  ];
  return <div className={'praxis-match' + (match.fit ? '' : ' praxis-match--off')}>
    <p className="praxis-match__head">
      <span className="praxis-match__bar" aria-hidden="true">
        <span className="praxis-match__fill" data-score={match.score} />
      </span>
      <span>{match.level + ' · ' + match.score + '%'}</span>
    </p>
    {notes.length > 0 && <ul className="praxis-match__notes" aria-label="Por que combina e o que falta">
      {notes.map(({ text, gap }, index) => <li key={index} className={gap ? 'is-gap' : undefined}>{(gap ? 'Atenção: ' : '') + text}</li>)}
    </ul>}
  </div>;
}

function Card({ item, match, writable }: { item: Opportunity; match: Match | undefined; writable: boolean }) {
  const meta = [
    [item.work_mode, item.location, item.employment_type].filter(Boolean).join(' · '),
    item.salary_min == null && item.salary_max == null ? '' : salary(item),
    [item.relevance == null ? '' : 'Relevância ' + item.relevance + '/100', 'descoberta em ' + displayDate(item.discovered_at)].filter(Boolean).join(' · '),
  ].filter(Boolean);
  return <article className="praxis-item opportunity-card">
    <a className="praxis-row" href={opportunityUrl + '&opportunity=' + encodeURIComponent(item.id)}>
      <span className="praxis-avatar" aria-hidden="true">{initials(item.company)}</span>
      <span className="praxis-row__main">
        <strong className="praxis-row__title">{item.role}</strong>
        <span className="praxis-row__text">{[item.company, sourcePlatforms(item).join(', ')].filter(Boolean).join(' · ')}</span>
        {meta.map((line, i) => <span key={i} className="praxis-row__meta">{line}</span>)}
        <span className={(item.relevance ?? 0) >= 80 ? 'praxis-chip praxis-chip--gold' : 'praxis-chip'}>{states[item.manual_state] ?? item.manual_state}</span>
      </span>
    </a>
    <div className="praxis-offer__extra">
      {match && <MatchSummary match={match} />}
      {item.summary && <p className="praxis-opportunity-summary">{item.summary}</p>}
      {writable && <OpportunityCardActions item={item} />}
    </div>
  </article>;
}

function Metrics({ data }: { data: Feed }) {
  const { items, status } = data;
  const last = status.items.find(run => run.status === 'complete');
  const facts = [
    ['Última sincronização', last ? displayDate(last.completed_at) : 'Ainda não realizada'],
    ['Novas', items.filter(item => item.manual_state === 'new').length],
    ['Abertas', items.filter(item => item.availability === 'open').length],
    ['Alta relevância', items.filter(item => (item.relevance ?? 0) >= 80).length],
  ];
  return <dl className="praxis-metrics">
    {facts.map(([name, value]) => <div key={name} className="praxis-metric"><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}

const sortValues = {
  match: 'Compatibilidade com meu perfil', relevance: 'Relevância', published_at: 'Publicação',
  discovered_at: 'Descoberta', company: 'Empresa', salary: 'Remuneração',
};
type Sort = keyof typeof sortValues | '';
const relevanceValues = { high: 'Alta · 80–100', medium: 'Média · 50–79', low: 'Baixa · 0–49', unknown: 'Não informada' };

function relevanceMatches(value: number | null, query: string) {
  if (!query) return true;
  if (query === 'unknown') return value == null;
  if (value == null) return false;
  return query === (value >= 80 ? 'high' : value >= 50 ? 'medium' : 'low');
}

function sorted(a: Opportunity, b: Opportunity, sort: Sort, matches: Feed['matches']) {
  const byDate = b.discovered_at.localeCompare(a.discovered_at);
  if (sort === '') return byDate;
  if (sort === 'match') return (matches.get(b.id)?.score ?? -1) - (matches.get(a.id)?.score ?? -1) || byDate;
  const left = sort === 'salary' ? a.salary_max ?? a.salary_min : a[sort];
  const right = sort === 'salary' ? b.salary_max ?? b.salary_min : b[sort];
  if (left == null || right == null) return Number(left == null) - Number(right == null) || byDate;
  if (sort === 'company') return alpha(String(left), String(right)) || byDate;
  return (typeof left === 'number' && typeof right === 'number' ? right - left : String(right).localeCompare(String(left))) || byDate;
}

const groupingLabels = { mode: 'Modalidade', contract: 'Vínculo', origin: 'Origem da oportunidade' } as const;
type Grouping = keyof typeof groupingLabels | '';

function groupLabel(item: Opportunity, grouping: Exclude<Grouping, ''>) {
  if (grouping === 'mode') {
    const mode = fold(item.work_mode ?? '');
    if (/remote|remot|home.?office/.test(mode)) return 'Remotas';
    if (/hybrid|hibrid/.test(mode)) return 'Híbridas';
    if (/onsite|on.site|presencial/.test(mode)) return 'Presenciais';
    return 'Modalidade não informada';
  }
  if (grouping === 'contract') {
    const contract = fold(item.employment_type ?? '');
    if (/tempor/.test(contract)) return 'Temporárias';
    if (/\bclt\b/.test(contract)) return 'CLT';
    if (/\bpj\b/.test(contract)) return 'PJ';
    if (/freelan|autonom/.test(contract)) return 'Freelancer';
    if (/contrat|project|projeto/.test(contract)) return 'Contrato ou projeto';
    return item.employment_type || 'Vínculo não informado';
  }
  const origin = fold(item.location ?? '').split(' · ')[0];
  if (origin === 'internacional') return 'Internacionais';
  if (origin === 'nacional') return 'Nacionais';
  return 'Origem não informada';
}

export type View = {
  query: string; platform: string; selects: Partial<Record<FilterKey, string>>;
  relevance: string; from: string; fitOnly: boolean; sort: Sort; grouping?: Grouping; panelOpen: boolean; restoreFocus?: boolean;
};

function OpportunityList({ data, history, refresh, waiting, message, kept }: {
  kept: View | undefined;
  data: Feed;
  history: boolean;
  refresh: (read: () => View, button: HTMLButtonElement) => Promise<void>;
  waiting: boolean;
  message: string;
}) {
  const [query, setQuery] = useState(kept?.query ?? '');
  const [platform, setPlatform] = useState(kept?.platform ?? '');
  const [selects, setSelects] = useState<Partial<Record<FilterKey, string>>>(kept?.selects ?? {});
  const [relevance, setRelevance] = useState(kept?.relevance ?? '');
  const [from, setFrom] = useState(kept?.from ?? '');
  const [fit, setFit] = useState(kept?.fitOnly ?? false);
  const [sort, setSort] = useState<Sort>(kept?.sort ?? (data.matches.size ? 'match' : 'relevance'));
  const [grouping, setGrouping] = useState<Grouping>(kept?.grouping ?? '');
  const panel = useRef<HTMLDetailsElement>(null);
  const categoryControls = useRef<Partial<Record<FilterKey, HTMLSelectElement>>>({});
  const sortControl = useRef<HTMLSelectElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const date = useRef<HTMLInputElement>(null);
  const [generation, resetCards] = useState(0);
  useLayoutEffect(() => {
    sortControl.current!.value = sort;
    if (kept) {
      for (const key of filterKeys) categoryControls.current[key]!.value = kept.selects[key] ?? '';
      panel.current!.open = kept.panelOpen;
      search.current!.value = kept.query;
      date.current!.value = kept.from;
      if (kept.restoreFocus) refreshButton.current!.focus();
    }
  }, [kept]);
  const { items, status, matches } = data;
  const platforms = [...new Set(items.flatMap(sourcePlatforms))].sort(alpha);
  const activePlatform = platforms.includes(platform) ? platform : '';
  const activeSort = sort === 'match' && !matches.size ? '' : sort;
  const options = Object.fromEntries(filterKeys.map(key => [key, [...new Set(items.map(item => item[key]).filter((name): name is string => Boolean(name)))].sort(alpha)])) as Record<FilterKey, string[]>;
  const currentFilters = filterKeys.flatMap(key => {
    const value = selects[key];
    return value && options[key].includes(value) ? [{ key, value }] : [];
  });
  const activeCount = currentFilters.length + Number(Boolean(query)) + Number(Boolean(relevance)) + Number(Boolean(from)) + Number(fit);
  const shown = items.filter(item =>
    fold(item.company + ' ' + item.role).includes(fold(query))
    && (!activePlatform || sourcePlatforms(item).includes(activePlatform))
    && currentFilters.every(({ key, value }) => item[key] === value)
    && (!from || radarDay(item.discovered_at) >= from)
    && (!fit || matches.get(item.id)?.fit !== false)
    && relevanceMatches(item.relevance, relevance));
  shown.sort((a, b) => sorted(a, b, activeSort, matches));
  const groups = new Map<string, Opportunity[]>();
  if (grouping) for (const item of shown) {
    const label = groupLabel(item, grouping);
    const members = groups.get(label);
    if (members) members.push(item);
    else groups.set(label, [item]);
  }
  const renderCard = (item: Opportunity) =>
    <Card key={generation + item.id} item={item} match={matches.get(item.id)} writable={Boolean(status.ownerWrite)} />;
  const current = useRef<View>(null);
  useLayoutEffect(() => {
    current.current = { query, platform: activePlatform, selects: Object.fromEntries(currentFilters.map(f => [f.key, f.value])),
      relevance, from, sort: activeSort, grouping, fitOnly: fit, panelOpen: panel.current!.open };
  });
  function clear() {
    resetCards(n => n + 1);
    search.current!.value = date.current!.value = '';
    for (const key of filterKeys) categoryControls.current[key]!.value = '';
    setQuery(''); setSelects({}); setFrom(''); setRelevance(''); setFit(false);
  }

  return <>
    {data.truncated && <p className="control-hint">O feed atingiu o limite de consulta desta visualização.</p>}
    <h2 className="praxis-heading">Oportunidades</h2>
    <div className="praxis-actions">
      <button type="button" className="praxis-button praxis-button--primary" disabled={waiting} ref={refreshButton}
        onClick={event => void refresh(() => captureView({ ...current.current!, panelOpen: panel.current!.open }), event.currentTarget)}>
        {status.manualSync ? 'Atualizar banco de dados' : 'Recarregar vagas'}
      </button>
      <a className="praxis-button" href={opportunityUrl + (history ? '' : '&history=1')}>
        {history ? 'Ocultar oportunidades tratadas' : 'Mostrar oportunidades tratadas'}
      </a>
    </div>
    <p className="praxis-feedback" role="status">{message}</p>
    {!status.configured && <p className="control-hint">Integração aguardando configuração</p>}
    <Metrics data={data} />
    {status.owner && !status.ownerWrite && <p className="control-hint">Ações de vagas aguardam ativação para o proprietário.</p>}
    <nav className="opportunity-platforms" aria-label="Filtrar oportunidades por plataforma">
      {['', ...platforms].map(name => <button type="button" key={name} className="opportunity-platform"
        aria-pressed={name === activePlatform} onClick={() => {
          enter(grid.current!);
          setPlatform(name);
          resetCards(n => n + 1);
          settle(grid.current!);
        }}>
        <span className="opportunity-platform__mark" aria-hidden="true">
          {name.toLowerCase() === 'indeed' ? <img src={indeedLogo} alt="" width={20} height={20} /> : name.trim().slice(0, 1).toUpperCase() || '✦'}
        </span>
        <span>{name || 'Todas'}</span>
      </button>)}
    </nav>
    <details ref={panel} className="opportunity-filter-panel" onChange={() => resetCards(n => n + 1)}>
      <summary>{'Busca e filtros' + (activeCount ? ' · ' + activeCount + (activeCount === 1 ? ' ativo' : ' ativos') : '')}</summary>
      <div className="praxis-filters">
        <label>Buscar<input type="search" placeholder="Empresa ou cargo" ref={search} onChange={event => setQuery(event.currentTarget.value)} /></label>
        {filterKeys.map(key => <label key={key}>{filters[key]}
          <select ref={control => { if (control) categoryControls.current[key] = control; }} onChange={event => setSelects({ ...selects, [key]: event.currentTarget.value })}>
            <option value="">Todas</option>
            {options[key].map(value => <option key={value} value={value}>{optionLabel(key, value)}</option>)}
          </select>
        </label>)}
        <label>Relevância<select value={relevance} onChange={event => setRelevance(event.currentTarget.value)}>
          <option value="">Todas</option>
          {Object.entries(relevanceValues).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Descobertas a partir de<input type="date" ref={date} onChange={event => setFrom(event.currentTarget.value)} /></label>
        <label>Ordenar por<select ref={sortControl} onChange={event => setSort(event.currentTarget.value as Sort)}>
          {Object.entries(sortValues).filter(([value]) => value !== 'match' || matches.size).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Agrupar por<select value={grouping} onChange={event => setGrouping(event.currentTarget.value as Grouping)}>
          <option value="">Sem agrupamento</option>
          {Object.entries(groupingLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className="praxis-check" hidden={!matches.size}><input type="checkbox" checked={fit}
          onChange={event => setFit(event.currentTarget.checked)} />Só vagas na minha modalidade e região</label>
      </div>
      <button type="button" className="praxis-button" disabled={!activeCount} onClick={clear}>Limpar filtros</button>
    </details>
    {data.incompleteProfile ? <p className="control-hint">Preencha cargos, experiências ou competências no <a href="?view=resume">seu currículo</a> para a Praxis ordenar as vagas pelo que combina com você.</p>
      : matches.size > 0 && <p className="control-hint">Ordenadas pelo que combina com o seu currículo e as vagas que você busca. <a href="?view=resume&secao=preferencias">Ajustar preferências</a></p>}
    <p className="praxis-count" role="status">{resultsCount(shown.length)}</p>
    <div ref={grid} className="praxis-list">{grouping
      ? [...groups].map(([label, members]) => <section key={label}>
        <h3>{label}</h3>
        {members.map(renderCard)}
      </section>)
      : shown.map(renderCard)}</div>
  </>;
}

function discardNote(event: OpportunityDetailData['events'][number]) {
  if (event.actor !== 'owner' || event.event_type !== 'manual_update') return '';
  try {
    const details = typeof event.details === 'string' ? JSON.parse(event.details) : event.details;
    return details?.state === 'discarded' && typeof details.discard_reason === 'string' ? details.discard_reason : '';
  } catch { return ''; }
}

function OpportunityDetail({ data, match, writable }: { data: OpportunityDetailData; match: Match | undefined; writable: boolean }) {
  const { item, sources, events } = data;

  const facts = [
    ['Empresa', item.company], ['Plataforma', item.platform], ['Senioridade', item.seniority],
    ['Modalidade', item.work_mode], ['Localização', item.location], ['Regime', item.employment_type], ['Área', item.professional_area],
    ['Remuneração', salary(item)], ['Relevância', item.relevance == null ? null : item.relevance + '/100'],
    ['Publicação', displayDate(item.published_at)], ['Descoberta', displayDate(item.discovered_at)], ['Última verificação', displayDate(item.verified_at)],
    ['Disponibilidade', availability[item.availability]], ['Situação', states[item.manual_state]],
  ];
  const texts = [['Compatibilidade', item.alignment_reason],
    ['Possíveis impeditivos', item.blockers], ['Notas pessoais', item.personal_notes]] as const;
  return <>
    <a className="praxis-back" href={opportunityUrl}>← Oportunidades</a>
    <h2 className="praxis-heading">{item.role}</h2>
    <dl className="praxis-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Não informada'}</dd></div>)}</dl>
    {match && <>
      <h3 className="praxis-subheading">Compatibilidade com o seu currículo</h3>
      <MatchSummary match={match} />
      {([['Por que combina', match.reasons], ['O que pode pesar', match.gaps]] as const).map(([label, notes]) =>
        notes.length ? <Fragment key={label}>
          <p className="praxis-match__title">{label}</p>
          <ul className="praxis-match__list">{notes.map((line, i) => <li key={i}>{line}</li>)}</ul>
        </Fragment> : null)}
    </>}
    {item.summary && <>
      <h3 className="praxis-subheading">Atribuições</h3>
      <div className="praxis-posting">{postingSections(item.summary).map((part, i) => <section key={i}>
        <h4>{part.title}</h4>
        {part.lead.map((line, n) => <p key={n}>{line}</p>)}
        {part.items.length > 0 && <ul>{part.items.map((line, n) => <li key={n}>{line}</li>)}</ul>}
      </section>)}</div>
    </>}
    {texts.filter(([, value]) => value).map(([title, value]) => <Fragment key={title}>
      <h3 className="praxis-subheading">{title}</h3><p className="praxis-answer">{value}</p>
    </Fragment>)}
    <h3 className="praxis-subheading">Fontes</h3>
    <div className="praxis-actions">{sources.map(({ platform, original_url }, i) => {
      const href = safeOriginal(original_url);
      return href ? <a key={i} className="praxis-button" href={href} rel="noreferrer">{platform}</a> : null;
    })}</div>
    {writable && <OpportunityEditor item={item} />}
    <h3 className="praxis-subheading">Histórico</h3>
    {!events.length && <p>Nenhuma atividade registrada.</p>}
    <ol className="praxis-timeline">{events.map((event, i) => {
      const reason = discardNote(event);
      return <li key={event.id ?? i}>
        {displayDate(event.created_at) + ' · ' + (event.actor === 'owner' ? 'Atualização manual' : 'Atualização da curadoria')}
        {reason.trim() && <p className="praxis-answer">{'Justificativa do descarte: ' + reason}</p>}
      </li>;
    })}</ol>
  </>;
}

export function Opportunities({ selected, history, section, fail, onWritable }: {
  selected: string | null;
  history: boolean;
  section: HTMLElement;
  fail: (error: unknown) => void;
  onWritable: (allowed: boolean) => void;
}) {
  const [data, setData] = useState<Feed>();
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState('');
  const busy = useRef(false);
  const [kept, setKept] = useState<View>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    void loadOpportunities(history, selected, onWritable).then(result => {
      if (active) setData(result);
    }).catch(reason => { if (active) fail(reason); });
    return () => { active = false; };
  }, [history, selected, fail, onWritable]);
  useLayoutEffect(() => {
    if (data) {
      if (data.detail) document.title = data.detail.item.role + ' · Praxis';
      if (!kept) countUp(section);
      settle(section);
    }
  }, [data, section, kept]);

  async function refresh(read: () => View, button: HTMLButtonElement) {
    if (!data || busy.current) return;
    busy.current = true;
    setWaiting(true);
    setMessage(data.status.manualSync ? 'Sincronizando lotes do radar…' : 'Consultando o banco de vagas…');
    let syncMessage = '';
    try {
      if (data.status.manualSync) {
        const response = await fetch(opportunityApi + 'sync', { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
        if (response.type === 'opaqueredirect' || response.status === 401) throw { code: 'authentication_required' };
        if (!response.ok) throw { code: response.status === 503 ? 'service_unavailable' : 'operation_failed' };
        syncMessage = describeSync(await response.json()) + ' ';
      }
      const view = read();
      const next = await loadOpportunities(history, selected, onWritable);
      setKept({ ...view, restoreFocus: document.activeElement === button || document.activeElement === document.body });
      setVersion(v => v + 1);
      setData(next);
      setMessage(syncMessage + describeRefresh({ previousIds: idsOf(data.items), items: next.items, runs: next.status.items,
        configured: Boolean(next.status.configured), checkedAt: radarTime(new Date()) }));
    } catch (error) {
      setMessage(syncMessage + failure(error));
    } finally {
      busy.current = false;
      setWaiting(false);
    }
  }

  if (!data) return null;
  if (data.detail) return <OpportunityDetail data={data.detail} match={data.matches.get(data.detail.item.id)} writable={Boolean(data.status.ownerWrite)} />;
  return <OpportunityList kept={kept} key={version} data={data} history={history} waiting={waiting} refresh={refresh} message={message} />;
}
