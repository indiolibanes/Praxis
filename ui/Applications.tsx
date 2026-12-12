import { useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import { initials } from '../web/share/src/scripts/praxis-format.js';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { applicationStatus, date, labels } from './Overview';
import type { Application } from './Overview';

export const switchSubmission = 'Trocar de formulário e descartar os campos ainda não salvos?';

interface ListRow {
  href: string;
  initials: string;
  title: string;
  company: string;
  meta: string;
  chip: string;
  highlight: boolean;
  platform: string | null;
  status: string;
  search: string;
}

interface ListProps {
  items: Application[];
  section: HTMLElement;
  fail: (error: unknown) => void;
  renderSubmission: (draft: boolean, instance: number, cancel: () => void) => ReactNode;
}

function fold(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function row(item: Application): ListRow {
  const status = applicationStatus(item);
  return {
    href: '?view=applications&app=' + encodeURIComponent(item.id),
    initials: initials(item.company_name),
    title: String(item.role ?? ''),
    company: String(item.company_name || 'Empresa não informada'),
    meta: [item.platform_name || 'Plataforma não informada',
      item.submitted_at ? 'enviada em ' + date(item.submitted_at) : 'sem data de envio',
      '#' + String(item.reference_number).padStart(3, '0')].join(' · '),
    chip: String(labels[status] || 'Não informada'),
    highlight: ['interview', 'offer', 'hired'].includes(status),
    platform: item.platform_name,
    status,
    search: fold([item.role, item.company_name, item.platform_name].join(' ')),
  };
}

export function Applications({ items, section, fail, renderSubmission }: ListProps) {
  const [enabled, setEnabled] = useState<boolean>();
  const [platforms, setPlatforms] = useState<string[]>();
  const [rows, setRows] = useState<ListRow[]>();
  const [form, setForm] = useState<{ draft: boolean; instance: number }>();
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState('');

  useLayoutEffect(() => {
    void lifecycle(undefined, undefined).catch(() => ({ enabled: false })).then(answer => {
      setEnabled(Boolean(answer.enabled));
      const names = [...new Set(items.map(item => item.platform_name).filter((name): name is string => Boolean(name)))];
      setPlatforms(names.sort((a, b) => a.localeCompare(b, 'pt-BR')));
      setRows(items.map(row));
    }).catch(fail);
  }, [items, fail]);

  useLayoutEffect(() => { if (rows) settle(section); }, [rows, section]);

  function open(draft: boolean) {
    if (form && !window.confirm(switchSubmission)) return;
    setForm({ draft, instance: (form?.instance ?? 0) + 1 });
  }

  const matches = rows?.filter(item => (!status || item.status === status)
    && (!platform || item.platform === platform) && item.search.includes(query));

  return <>
    <h2 className="praxis-heading">Candidaturas</h2>
    {enabled && <>
      <div className="praxis-actions">
        <button type="button" className="praxis-button" onClick={() => open(false)}>Registrar candidatura enviada</button>
        <button type="button" className="praxis-button" onClick={() => open(true)}>Criar rascunho</button>
      </div>
      <div>{form && renderSubmission(form.draft, form.instance, () => setForm(undefined))}</div>
    </>}
    {enabled !== undefined && <div className="praxis-filters">
      <label>Buscar<input type="search" placeholder="Cargo ou empresa"
        onInput={event => setQuery(fold(event.currentTarget.value.trim()))} /></label>
      <label>Plataforma<select onChange={event => setPlatform(event.currentTarget.value)}>
        <option value="">Todas</option>
        {platforms?.map(name => <option key={name} value={name}>{name}</option>)}
      </select></label>
      {platforms && <label>Situação<select onChange={event => setStatus(event.currentTarget.value)}>
        <option value="">Todas</option>
        {Object.entries(labels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select></label>}
    </div>}
    {platforms && <>
      <p className="praxis-count" role="status">{matches && (matches.length
        ? matches.length + (matches.length === 1 ? ' candidatura encontrada.' : ' candidaturas encontradas.')
        : 'Nenhuma candidatura encontrada.')}</p>
      <div className="praxis-list">
        {matches?.map((item, index) => <article key={item.href + ':' + index} className="praxis-item">
          <a href={item.href} className="praxis-row">
            <span className="praxis-avatar" aria-hidden="true">{item.initials}</span>
            <span className="praxis-row__main">
              <strong className="praxis-row__title">{item.title}</strong>
              <span className="praxis-row__text">{item.company}</span>
              <span className="praxis-row__meta">{item.meta}</span>
              <span className={item.highlight ? 'praxis-chip praxis-chip--gold' : 'praxis-chip'}>{item.chip}</span>
            </span>
          </a>
        </article>)}
      </div>
    </>}
  </>;
}
