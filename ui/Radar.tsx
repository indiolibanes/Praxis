import { useRef, useState, type FormEvent, type Ref, type RefObject } from 'react';
import { messages, requestPraxis } from './http';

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
    {total > items.length && <p>{'Mostrando as primeiras ' + items.length + '. Ajuste os filtros para restringir a busca.'}</p>}
    <details>
      <summary>Fontes e última consulta</summary>
      <ul>
        {data.sources.map((source, i) => <li key={i}>{source.label + ' · ' + sourceStates[source.state] + ' · ' + date(source.checked_at)}</li>)}
        {!data.careersConfigured && <li>Páginas de carreira · Coleta aguardando configuração</li>}
        {data.marketplacePending.map(name => <li key={name}>{name + ' · Integração pendente'}</li>)}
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
      {item.ends_on ? <p>{'Prazo: ' + day(item.ends_on)}</p> : item.ends_at && <p>{'Prazo: ' + date(item.ends_at)}</p>}
      <p>{'Correspondência: ' + [item.reason, ...item.skills].join(' · ')}</p>
      {item.published_at && <p>{'Publicada em ' + (item.published_at.length === 10 ? day(item.published_at) : date(item.published_at))}</p>}
      <p>{'Conferida em ' + date(item.verified_at)}</p>
      <a href={item.url} rel="noreferrer">Abrir anúncio original</a>
    </article>)}
  </>;
}

const split = (text: string) => text.split(',').map(value => value.trim()).filter(Boolean);

function Choices({ group, title, options, selected }: { group: Ref<HTMLFieldSetElement>; title: string; options: Record<string, string>; selected: string[] }) {
  return <fieldset ref={group}>
    <legend>{title}</legend>
    {Object.entries(options).map(([value, label]) =>
      <label key={value}><input type="checkbox" value={value} defaultChecked={selected.includes(value)} />{' ' + label}</label>)}
  </fieldset>;
}

function ResumeFile({ initial, skills, report }: {
  initial: Results['resume'];
  skills: RefObject<HTMLInputElement | null>;
  report: (message: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [stored, setStored] = useState(initial);
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'extracting'>('idle');
  const [removing, setRemoving] = useState(false);

  // A local extraction can overlap deletion, but two writes must never overlap.
  const writing = removing || phase === 'uploading';
  const uploadDisabled = writing || phase === 'extracting';
  const generation = useRef(0);
  const removalAttempt = useRef(0);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [used, setUsed] = useState(false);

  function apply() {
    const input = skills.current!;
    input.value = [...new Set([...split(input.value), ...suggestions])].slice(0, 20).join(', ');
    setUsed(true);
    report('Revise as competências abaixo e salve a busca.');
  }

  async function remove() {
    removalAttempt.current++;
    setRemoving(true);
    try {
      await requestPraxis(api + 'resume', { method: 'DELETE' });
      picker.current!.value = '';
      generation.current++;
      setSuggestions([]);
      setStored(null);
      report('Currículo removido.');
    } catch (error) { report(explain(error)); }
    finally { setRemoving(false); }
  }

  async function upload() {
    const file = picker.current!.files?.[0];
    if (!file) return report('Selecione um currículo.');
    if (file.size > 5 * 1024 * 1024) return report(explain({ code: 'radar_file_size' }));
    const extension = /\.(pdf|docx)$/i.exec(file.name)?.[1]?.toLowerCase();
    if (!extension) return report('Selecione um arquivo PDF ou DOCX.');
    const type = extension === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    setPhase('uploading');
    try {
      const { resume } = await requestPraxis<{resume: Results['resume']}>(api + 'resume', {
        method: 'PUT', body: file, headers: { 'Content-Type': type, 'X-Praxis-Filename': encodeURIComponent(file.name) },
      });
      setPhase('extracting');
      const current = ++generation.current;
      const removalAtStart = removalAttempt.current;
      setSuggestions([]);
      setUsed(false);
      setStored(resume);
      report('Currículo salvo. Você pode informar as competências abaixo.');
      try {
        const { resumeSkills } = await import('./radar-extract');
        const found = await resumeSkills(file);
        // A successful removal retires the file even if the worker finishes later.
        if (current === generation.current && found.length) {
          setSuggestions(found);
          if (removalAtStart === removalAttempt.current)
            report('Currículo salvo. Confira as sugestões extraídas.');
        }
      } catch {
        // The file is already stored. Manual entry remains available.
      }
    } catch (error) { report(explain(error)); }
    finally { setPhase('idle'); }
  }

  return <section>
    <h3>Currículo</h3>
    <label className="radar-input">PDF ou DOCX, até 5 MB<input type="file" accept=".pdf,.docx" ref={picker} disabled={uploadDisabled} /></label>
    <div>
      {stored && <>
        <a href={api + 'resume'} rel="noreferrer">{'Baixar ' + stored.name}</a>{' '}
        <button type="button" className="praxis-button" disabled={writing} onClick={remove}>Remover currículo</button>
      </>}
      {suggestions.length > 0 && <p>{'Encontramos no currículo: ' + suggestions.join(', ') + '. '}
        <button className="praxis-button" type="button" onClick={apply} disabled={used}>Usar sugestões</button>
      </p>}
    </div>
    <button type="button" className="praxis-button" disabled={uploadDisabled} onClick={upload}>Salvar currículo</button>
  </section>;
}

export function Radar({ data, email }: { data: Results; email: string }) {
  const { profile } = data;
  const [feedback, setFeedback] = useState('');
  const [jobs, setJobs] = useState(data);
  const [hints, setHints] = useState(0);
  const [saving, setSaving] = useState(false);
  const revision = useRef(profile.revision);
  const roles = useRef<HTMLInputElement>(null);
  const places = useRef<HTMLFieldSetElement>(null);
  const cities = useRef<HTMLInputElement>(null);
  const types = useRef<HTMLFieldSetElement>(null);
  const skills = useRef<HTMLInputElement>(null);
  const notify = useRef<HTMLInputElement>(null);
  const hour = useRef<HTMLInputElement>(null);
  const timezone = useRef<HTMLSelectElement>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const checked = (group: HTMLFieldSetElement) =>
      Array.from(group.querySelectorAll<HTMLInputElement>('input:checked'), input => input.value);
    const values = {
      roles: split(roles.current!.value), states: checked(places.current!), cities: split(cities.current!.value),
      contracts: checked(types.current!), skills: split(skills.current!.value), email: notify.current!.checked,
      hour: Number(hour.current!.value), timezone: timezone.current!.value, revision: revision.current,
    };
    if (!values.roles.length || !values.states.length || !values.contracts.length) {
      setFeedback('Informe um cargo, um estado e um tipo de trabalho.');
      return;
    }
    setSaving(true);
    try {
      const { profile: saved } = await requestPraxis<{profile: Search}>(api + 'profile', {
        method: 'PUT', body: JSON.stringify(values), headers: { 'Content-Type': 'application/json' },
      });
      if (saved?.revision !== values.revision + 1 || typeof saved.email !== 'boolean') throw new Error();
      revision.current = saved.revision;
      setFeedback(saved.email ? 'Busca salva. Resumo diário ativado.' : 'Busca salva. Resumo diário pausado.');
      try {
        setJobs(await loadRadar());
        setHints(0);
      } catch { setHints(n => n + 1); }
    } catch (error) { setFeedback(explain(error)); }
    finally { setSaving(false); }
  }
  return <>
    <h2 className="praxis-heading">Radar Pessoal</h2>
    <ResumeFile initial={data.resume} skills={skills} report={setFeedback} />
    <p role="status">{feedback}</p>
    <form onSubmit={save}>
      <h3>Minha busca</h3>
      <label className="radar-input">Cargos, separados por vírgula<input type="text" ref={roles} defaultValue={profile.roles.join(', ')} required maxLength={810} /></label>
      <Choices group={places} title="Onde buscar" options={states} selected={profile.states} />
      <label className="radar-input">Cidades, se quiser limitar a busca<input type="text" ref={cities} defaultValue={profile.cities.join(', ')} maxLength={1620} /></label>
      <Choices group={types} title="Tipo de trabalho" options={contracts} selected={profile.contracts} />
      <label className="radar-input">Competências para priorizar, separadas por vírgula<input type="text" ref={skills} defaultValue={profile.skills.join(', ')} maxLength={1620} /></label>
      <label className="radar-input">{'Receber resumo diário em ' + email}<input type="checkbox" ref={notify} value="" defaultChecked={profile.email} /></label>
      <label className="radar-input">Hora do resumo<input type="number" ref={hour} defaultValue={profile.hour} min={7} max={22} required /></label>
      <label className="radar-input">Fuso horário<select ref={timezone} defaultValue={profile.timezone}>
        <option value="America/Campo_Grande">Mato Grosso do Sul</option>
        <option value="America/Sao_Paulo">São Paulo</option>
      </select></label>
      <button className="praxis-button" type="submit" disabled={saving}>Salvar busca e alertas</button>
    </form>
    <section>
      <Jobs key={jobs.profile.revision} data={jobs} />
      {Array.from({ length: hints }, (_, i) => <p key={i}>Recarregue a página para ver os resultados com os novos filtros.</p>)}
    </section>
  </>;
}
