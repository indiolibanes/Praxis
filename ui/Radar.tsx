import { messages, requestPraxis } from '../web/praxis/http.js';

const api = '/api/praxis-radar/v1/';
const contracts = { clt: 'CLT', pj: 'PJ', gig: 'Bicos e serviços avulsos' };
const states = { MS: 'Mato Grosso do Sul', SP: 'São Paulo' };
const sourceStates = { complete: 'Conferida', partial: 'Consulta parcial', failed: 'Falha de consulta', running: 'Conferindo' };
const failures: Record<string, string> = {
  ...messages,
  radar_file_size: 'O currículo deve ter até 5 MB.',
  radar_invalid: 'Confira os campos preenchidos ou o formato do arquivo.',
  radar_conflict: 'O perfil mudou em outra aba. Recarregue a página antes de salvar.',
};
export function explain(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code && Object.hasOwn(failures, code) ? failures[code]! : 'O Radar Pessoal está indisponível no momento.';
}

interface Search {
  roles: string[];
  states: string[];
  cities: string[];
  contracts: string[];
  skills: string[];
  email: boolean;
  hour: number;
  timezone: string;
  revision: number;
}
interface Job {
  title: string;
  company: string;
  city: string;
  uf: string;
  contract: keyof typeof contracts | null;
  source: string;
  description: string;
  compensation?: string;
  eligibility?: string;
  ends_on?: string;
  ends_at?: string;
  reason: string;
  skills: string[];
  published_at?: string;
  verified_at: string;
  url: string;
}
interface Results {
  profile: Search;
  resume: { name: string } | null;
  items: Job[];
  total: number;
  sources: { label: string; state: keyof typeof sourceStates; checked_at: string }[];
  counts: { complete: number; pending: number; failed: number; partial: number };
  marketplacePending: string[];
  careersConfigured: boolean;
}

export async function loadRadar(): Promise<Results> {
  return requestPraxis(api + 'profile');
}

function Jobs({ data }: { data: Results }) {
  const { profile, items, total, counts } = data;
  const date = (value: string) => new Intl.DateTimeFormat('pt-BR', {
    timeZone: profile.timezone, dateStyle: 'short', timeStyle: 'short',
  }).format(new Date(value));
  const day = (value: string) => value.split('-').reverse().join('/');
  const summary = !profile.revision ? 'Salve a busca para ver oportunidades.'
    : total ? total + (total === 1 ? ' oportunidade encontrada' : ' oportunidades encontradas')
    : !counts.complete ? 'A consulta de hoje ainda está pendente ou incompleta.'
    : counts.pending || counts.failed || counts.partial ? 'Nenhum resultado nos dados conferidos. A consulta de algumas fontes está incompleta.'
    : 'Nenhuma oportunidade para os filtros selecionados.';
  return <>
    <h3>Oportunidades</h3>
    <p>{summary}</p>
    {total > items.length && <p>Mostrando as primeiras {items.length}. Ajuste os filtros para restringir a busca.</p>}
    <details>
      <summary>Fontes e última consulta</summary>
      <ul>
        {data.sources.map((source, i) => <li key={i}>{source.label} · {sourceStates[source.state]} · {date(source.checked_at)}</li>)}
        {!data.careersConfigured && <li>Páginas de carreira · Coleta aguardando configuração</li>}
        {data.marketplacePending.map(name => <li key={name}>{name} · Integração pendente</li>)}
      </ul>
      <a href="https://br.indeed.com/jobs?q=eletricista+eletrot%C3%A9cnica" rel="noreferrer">Buscar no Indeed</a>
      {' · '}<a href="https://www.infojobs.com.br/vagas-de-emprego-eletricista.aspx" rel="noreferrer">Buscar no InfoJobs</a>
      {' · '}<a href="https://contratamaisbrasil.sistema.gov.br/oportunidades/" rel="noreferrer">Abrir Contrata+Brasil</a>
    </details>
    {items.map((item, index) => <article key={index} className="praxis-item radar-job">
      <h4>{item.title}</h4>
      <p>{[item.company, [item.city, item.uf].filter(Boolean).join(' / '),
        (item.contract && contracts[item.contract]) || 'Vínculo a confirmar', item.source].join(' · ')}</p>
      <p>{item.description}</p>
      {item.compensation && <p>{item.compensation}</p>}
      {item.eligibility && <p>{item.eligibility}</p>}
      {item.ends_on ? <p>Prazo: {day(item.ends_on)}</p> : item.ends_at && <p>Prazo: {date(item.ends_at)}</p>}
      <p>Correspondência: {[item.reason, ...item.skills].join(' · ')}</p>
      {item.published_at && <p>Publicada em {item.published_at.length === 10 ? day(item.published_at) : date(item.published_at)}</p>}
      <p>Conferida em {date(item.verified_at)}</p>
      <a href={item.url} rel="noreferrer">Abrir anúncio original</a>
    </article>)}
  </>;
}

function Choices({ title, options, selected }: { title: string; options: Record<string, string>; selected: string[] }) {
  return <fieldset>
    <legend>{title}</legend>
    {Object.entries(options).map(([value, label]) =>
      <label key={value}><input type="checkbox" value={value} defaultChecked={selected.includes(value)} /> {label}</label>)}
  </fieldset>;
}

export function Radar({ data, email }: { data: Results; email: string }) {
  const { profile } = data;
  return <>
    <h2 className="praxis-heading">Radar Pessoal</h2>
    <section>
      <h3>Currículo</h3>
      <label className="radar-input">PDF ou DOCX, até 5 MB<input type="file" accept=".pdf,.docx" /></label>
      <div>{data.resume && <a href={api + 'resume'} rel="noreferrer">Baixar {data.resume.name}</a>}</div>
    </section>
    <p role="status" />
    <form onSubmit={event => event.preventDefault()}>
      <h3>Minha busca</h3>
      <label className="radar-input">Cargos, separados por vírgula<input type="text" defaultValue={profile.roles.join(', ')} required maxLength={810} /></label>
      <Choices title="Onde buscar" options={states} selected={profile.states} />
      <label className="radar-input">Cidades, se quiser limitar a busca<input type="text" defaultValue={profile.cities.join(', ')} maxLength={1620} /></label>
      <Choices title="Tipo de trabalho" options={contracts} selected={profile.contracts} />
      <label className="radar-input">Competências para priorizar, separadas por vírgula<input type="text" defaultValue={profile.skills.join(', ')} maxLength={1620} /></label>
      <label className="radar-input">Receber resumo diário em {email}<input type="checkbox" value="" defaultChecked={profile.email} /></label>
      <label className="radar-input">Hora do resumo<input type="number" defaultValue={profile.hour} min={7} max={22} required /></label>
      <label className="radar-input">Fuso horário<select defaultValue={profile.timezone}>
        <option value="America/Campo_Grande">Mato Grosso do Sul</option>
        <option value="America/Sao_Paulo">São Paulo</option>
      </select></label>
    </form>
    <section><Jobs data={data} /></section>
  </>;
}
