import { useLayoutEffect } from 'react';
import { requestPraxis } from '../web/praxis/http.js';
import { initials } from '../web/share/src/scripts/praxis-format.js';
import { countUp, settle } from '../web/share/src/scripts/praxis-motion.js';

export interface Application {
  id: string;
  role: string;
  reference_number: number;
  status: string;
  feedback_status?: 'on_hold' | null;
  company_name: string | null;
  platform_name: string | null;
  submitted_at: string | null;
}

export const labels: Record<string, string> = {
  on_hold: 'Em pausa', discovered: 'Encontrada', evaluating: 'Em avaliação', preparing: 'Em preparação', submitted: 'Enviada',
  screening: 'Triagem', interview: 'Entrevista', technical_assessment: 'Avaliação técnica', offer: 'Proposta',
  rejected: 'Não aprovada', withdrawn: 'Retirada', hired: 'Contratação', closed_without_response: 'Encerrada sem resposta', archived: 'Arquivada',
};

export function date(value: string) {
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10).split('-').reverse().join('/') : 'Data não informada';
}

export async function records() {
  const items: Application[] = [];
  let offset = 0;
  do {
    const page: { items: Application[]; next: number } = await requestPraxis('/api/praxis/v1/applications?offset=' + offset);
    items.push(...page.items);
    offset = page.next;
  } while (offset && offset < 1000);
  return items;
}

export function applicationStatus(item: Application) {
  return item.feedback_status ?? item.status;
}

const active = new Set(['submitted','screening','interview','technical_assessment','offer']);

function Recent({ item }: { item: Application }) {
  const status = applicationStatus(item);
  const highlight = ['interview','offer','hired'].includes(status);
  const meta = [item.platform_name || 'Plataforma não informada',
    item.submitted_at ? 'enviada em ' + date(item.submitted_at) : 'sem data de envio',
    '#' + String(item.reference_number).padStart(3, '0')].join(' · ');
  return <article className="praxis-item">
    <a className="praxis-row" href={'?view=applications&app=' + encodeURIComponent(item.id)}>
      <span className="praxis-avatar" aria-hidden="true">{initials(item.company_name)}</span>
      <span className="praxis-row__main">
        <strong className="praxis-row__title">{item.role}</strong>
        <span className="praxis-row__text">{item.company_name || 'Empresa não informada'}</span>
        <span className="praxis-row__meta">{meta}</span>
        <span className={highlight ? 'praxis-chip praxis-chip--gold' : 'praxis-chip'}>{labels[status] || 'Não informada'}</span>
      </span>
    </a>
  </article>;
}

export function Overview({ items, section }: { items: Application[]; section: HTMLElement }) {
  useLayoutEffect(() => {
    countUp(section);
    settle(section);
  }, [section]);
  return <>
    <a href="?view=applications" className="praxis-balance">
      <span className="praxis-balance__title">Processos ativos</span>
      <strong className="praxis-balance__value">{items.filter(item => active.has(applicationStatus(item))).length}</strong>
      <span className="praxis-balance__hint">{'de ' + items.length + (items.length === 1 ? ' candidatura registrada' : ' candidaturas registradas')}</span>
    </a>
    <dl className="praxis-metrics praxis-metrics--three">
      <div className="praxis-metric"><dt>Entrevistas</dt><dd>{items.filter(item => applicationStatus(item) === 'interview').length}</dd></div>
      <div className="praxis-metric"><dt>Propostas</dt><dd>{items.filter(item => applicationStatus(item) === 'offer').length}</dd></div>
      <div className="praxis-metric"><dt>Plataformas</dt><dd>{new Set(items.map(item => item.platform_name).filter(Boolean)).size}</dd></div>
    </dl>
    <h2 className="praxis-subheading">Candidaturas recentes</h2>
    <div className="praxis-list">{items.slice(0, 6).map(item => <Recent key={item.id} item={item} />)}</div>
    {!items.length && <p>Nenhuma candidatura disponível.</p>}
    <div className="praxis-actions">
      <a href="?view=applications" className="praxis-button praxis-button--primary">Ver todas as candidaturas</a>
      <a href="?view=history" className="praxis-button">Histórico de candidaturas</a>
      <a href="?view=handoff" className="praxis-button">Abrir com o Gemini</a>
    </div>
  </>;
}
