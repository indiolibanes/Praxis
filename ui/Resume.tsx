// "Currículo" in React. Ports web/share/src/scripts/praxis-resume.js: the same hero, tabs, sections, save bar and
// extras, rebuilt section by section like the legacy view. Two departures keep unsaved work (stage 6 no-loss
// criterion): edits made while a save is pending stay on screen and dirty, and unsaved profile edits survive a
// visit to another section. See docs/migration/design/S6-profile-resume.md.
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { buildPackage, destinations } from '../shared/praxis-handoff-core.mjs';
import {
  actionVerbs, completeness, experienceMonths, periodLabel, resumeOutline, reviewText, skillAreas, skillCatalog,
  suggestDescription, suggestHeadline, suggestSkills, suggestSummary, suggestTargetRoles, yearsLabel,
} from '../shared/praxis-resume-assist.mjs';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { message, personal } from './personal-api';
import { PersonalProfile, profileKeep, type ProfileKeep } from './Profile';
import { resumeRead, resumeSaved } from './personal-replies';

interface Experience { id: string; title: string; organization: string; location: string; work_mode: string | null; kind: string;
  start: string | null; end: string | null; current: boolean; description: string; skills: string[] }
interface Education { id: string; degree: string; institution: string; field: string; level: string; status: string; start: string | null; end: string | null }
interface Course { id: string; name: string; provider: string; hours: number | null; year: number | null; url: string | null }
interface Skill { name: string; level: number }
interface Language { name: string; level: string }
interface Preferences { work_modes: string[]; schedules: string[]; shifts: string[]; available_from: string; states: string[]; cities: string[];
  remote_anywhere: boolean; relocate: boolean }
interface Draft { headline: string; summary: string; target_roles: string[]; experiences: Experience[]; education: Education[]; courses: Course[];
  skills: Skill[]; languages: Language[]; preferences: Preferences }
type Details = Record<string, string | undefined>;
interface Saved { revision: number; resume: Draft }
type Choice = readonly [string, string];
type Section = typeof tabs[number][0];

const options = {
  work_mode: [['', 'Não informar'], ['remote', 'Remoto'], ['hybrid', 'Híbrido'], ['onsite', 'Presencial']],
  kind: [['employment', 'Emprego'], ['freelance', 'Freelance'], ['internship', 'Estágio'], ['project', 'Projeto'], ['volunteer', 'Voluntariado']],
  level: [['fundamental', 'Ensino fundamental'], ['medio', 'Ensino médio'], ['tecnico', 'Curso técnico'], ['graduacao', 'Graduação'],
    ['pos', 'Pós-graduação'], ['mestrado', 'Mestrado'], ['doutorado', 'Doutorado'], ['outro', 'Outro']],
  status: [['completed', 'Concluído'], ['in_progress', 'Em andamento'], ['paused', 'Trancado']],
  language: [['basic', 'Básico'], ['intermediate', 'Intermediário'], ['advanced', 'Avançado'], ['fluent', 'Fluente'], ['native', 'Nativo']],
  work_modes: [['remote', 'Remoto'], ['hybrid', 'Híbrido'], ['onsite', 'Presencial']],
  schedules: [['full_time', 'Tempo integral'], ['part_time', 'Meio período'], ['freelance', 'Freelance ou PJ'], ['internship', 'Estágio'], ['temporary', 'Temporário']],
  shifts: [['morning', 'Manhã'], ['afternoon', 'Tarde'], ['evening', 'Noite'], ['night', 'Madrugada'], ['flexible', 'Flexível']],
  available_from: [['immediate', 'Imediata'], ['15_days', 'Em 15 dias'], ['30_days', 'Em 30 dias'], ['60_days', 'Em 60 dias'], ['negotiable', 'A combinar']],
} satisfies Record<string, Choice[]>;
const states = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO'];
const skillLevels = ['Básico', 'Intermediário', 'Avançado', 'Referência'];
const tabs = [
  ['visao', 'Visão geral'], ['dados', 'Dados pessoais'], ['resumo', 'Resumo'], ['experiencias', 'Experiências'],
  ['formacao', 'Formação'], ['cursos', 'Cursos'], ['competencias', 'Competências'], ['preferencias', 'Vagas que busco'],
] as const;
const failures = {
  invalid_input: 'Confira os campos: datas no formato AAAA-MM, término depois do início, links começando com https:// e níveis válidos.',
  resume_conflict: 'O currículo foi alterado em outra sessão. Suas mudanças continuam na tela; recarregue a página para ver a versão salva.',
  account_required: 'Sua conta não está ativa para editar o currículo.',
  not_found: 'O currículo está disponível no endereço próprio da Praxis.',
};
const unsaved = 'Alterações ainda não salvas.';

const newId = (prefix: string) => prefix + '-' + Math.random().toString(36).slice(2, 10);
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const number = (value: string) => value === '' ? null : Number(value);
const orNull = (value: string) => value || null;
const label = (choices: readonly Choice[], key: unknown) => choices.find(([name]) => name === key)?.[1];
const findSkills = suggestSkills as unknown as (resume: Draft, details: Details) => { name: string; sources: string[] }[];
const targetRoles = suggestTargetRoles as unknown as (resume: Draft, details: Details) => string[];
const pack = buildPackage as unknown as (input: { request: string; files: { name: string; text: string }[] }) => { text: string };

/** What every section needs; one stable object for the life of the view. */
interface Context {
  draft: Draft;
  details: () => Details;
  markDirty: () => void;
  open: (key: Section, user?: boolean, after?: (panel: HTMLElement) => void) => void;
  current: () => Section;
  profile: ProfileKeep;
}

// Legacy reads a field on both input and change. A change without an input carries the same value, so the input
// event is enough; it is used instead of React's onChange, which skips a value the browser reports as unchanged.
function Input({ label, type = 'text', value, max, onValue, className, inputRef, extra }: {
  label: string; type?: string; value: string | number | null | undefined; max?: number; onValue: (value: string) => void;
  className?: string; inputRef?: React.Ref<HTMLInputElement> | undefined; extra?: Record<string, string | boolean>;
}) {
  return <label className={className}>{label}<input ref={inputRef} type={type} defaultValue={value ?? ''} maxLength={max}
    onInput={event => onValue(event.currentTarget.value)} {...extra} /></label>;
}

function Month({ label, value, onValue, inputRef, disabled }: {
  label: string; value: string | null; onValue: (value: string) => void; inputRef?: React.Ref<HTMLInputElement>; disabled?: boolean;
}) {
  return <Input label={label} type="month" value={value} onValue={onValue} inputRef={inputRef}
    extra={{ placeholder: 'AAAA-MM', pattern: '\\d{4}-\\d{2}', ...(disabled && { disabled: true }) }} />;
}

// The value and checked state are set as properties once, as legacy does, so no selected or checked attribute
// appears in the markup.
function Select({ label, choices, value, onValue }: { label: string; choices: readonly Choice[]; value: string | null | undefined; onValue: (value: string) => void }) {
  const node = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => { node.current!.value = value ?? choices[0]![0]; }, []);
  return <label>{label}<select ref={node} onInput={event => onValue(event.currentTarget.value)}>
    {choices.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select></label>;
}

function Checkbox({ checked, onToggle, inputRef }: { checked: boolean; onToggle: (checked: boolean) => void; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  const own = useRef<HTMLInputElement>(null);
  const node = inputRef ?? own;
  useLayoutEffect(() => { node.current!.checked = checked; }, []);
  return <input ref={node} type="checkbox" onChange={event => onToggle(event.currentTarget.checked)} />;
}

function Button({ children, onClick, disabled, primary, className, aria }: {
  children: string; onClick: () => void; disabled?: boolean; primary?: boolean; className?: string; aria?: string;
}) {
  return <button type="button" className={'praxis-button' + (primary ? ' praxis-button--primary' : '') + (className ? ' ' + className : '')}
    disabled={disabled} aria-label={aria} onClick={onClick}>{children}</button>;
}

function Tips({ items, wide }: { items: string[]; wide?: boolean }) {
  return <ul className={'praxis-tips' + (wide ? ' praxis-profile-wide' : '')} aria-live="polite" hidden={!items.length}>
    {items.map((item, index) => <li key={index}>{item}</li>)}
  </ul>;
}

/** Text chips with an input to add more; edits `values` in place, like legacy chipEditor. */
function ChipEditor({ label, values, placeholder = '', max = 20, length = 80, suggestions = [], onChange }: {
  label: string; values: string[]; placeholder?: string; max?: number; length?: number; suggestions?: string[]; onChange: () => void;
}) {
  const [id] = useState(() => newId('chips'));
  const [generation, setGeneration] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // Every draw replaces the chips, as legacy does, so focus never lands on a reused button.
  const draw = () => setGeneration(value => value + 1);
  const commit = () => {
    const value = input.current!.value.trim();
    if (!value || values.length >= max || values.some(item => item.toLowerCase() === value.toLowerCase())) return;
    values.push(value);
    input.current!.value = '';
    draw();
    onChange();
  };
  const open = suggestions.filter(value => !values.some(item => item.toLowerCase() === value.toLowerCase()));
  return <div className="praxis-chip-editor">
    <p className="praxis-chip-editor__label" id={id}>{label}</p>
    <ul className="praxis-chip-list" aria-label={label}>{values.map((value, index) =>
      <li key={generation + ':' + index} className="praxis-chip praxis-chip--removable"><span>{value}</span>
        <button type="button" aria-label={'Remover ' + value} onClick={() => { values.splice(index, 1); draw(); onChange(); }}>×</button></li>)}
    </ul>
    <div className="praxis-chip-editor__add">
      <input ref={input} type="text" maxLength={length} placeholder={placeholder} aria-label={'Adicionar a ' + label.toLowerCase()}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
      <Button disabled={values.length >= max} onClick={commit}>Adicionar</Button>
    </div>
    <div className="praxis-chip-suggestions">
      {open.length > 0 && <span key={generation + ':hint'} className="control-hint">Sugestões:</span>}
      {open.map(value => <button key={generation + ':' + value} type="button" className="praxis-chip praxis-chip--suggestion"
        onClick={() => { if (values.length < max) { values.push(value); draw(); onChange(); } }}>{'+ ' + value}</button>)}
    </div>
  </div>;
}

function ToggleGroup({ legend, choices, values, onChange, className = '' }: {
  legend: string; choices: readonly Choice[]; values: string[]; onChange: () => void; className?: string;
}) {
  return <fieldset className={'praxis-toggle-group ' + className}>
    <legend>{legend}</legend>
    {choices.map(([key, text]) => <label key={key} className="praxis-toggle">
      <Checkbox checked={values.includes(key)} onToggle={checked => {
        const index = values.indexOf(key);
        if (checked && index < 0) values.push(key);
        if (!checked && index >= 0) values.splice(index, 1);
        onChange();
      }} />
      <span>{text}</span>
    </label>)}
  </fieldset>;
}

function ItemControls({ list, index, section, ctx }: { list: unknown[]; index: number; section: Section; ctx: Context }) {
  const swap = (other: number) => { [list[other], list[index]] = [list[index], list[other]]; ctx.markDirty(); ctx.open(section); };
  return <div className="praxis-actions praxis-item-controls">
    <Button disabled={index === 0} onClick={() => swap(index - 1)}>↑ Subir</Button>
    <Button disabled={index === list.length - 1} onClick={() => swap(index + 1)}>↓ Descer</Button>
    <Button onClick={() => {
      if (!confirm('Remover este item do currículo? Ele só some de vez quando você salvar.')) return;
      list.splice(index, 1); ctx.markDirty(); ctx.open(section);
    }}>Remover</Button>
  </div>;
}

function Ring({ percent, text }: { percent: number; text: string }) {
  const circumference = 2 * Math.PI * 52;
  return <div className="praxis-ring" role="img" aria-label={text + ': ' + percent + '%'}>
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
      <circle cx="60" cy="60" r="52" className="praxis-ring__track" />
      <circle cx="60" cy="60" r="52" className="praxis-ring__value"
        strokeDasharray={`${(circumference * percent / 100).toFixed(1)} ${circumference.toFixed(1)}`} transform="rotate(-90 60 60)" />
    </svg>
    <p className="praxis-ring__label"><strong>{percent + '%'}</strong><span>{text}</span></p>
  </div>;
}

function Hero({ ctx, photo, hasPhoto }: { ctx: Context; photo: string; hasPhoto: boolean }) {
  const { draft } = ctx;
  const details = ctx.details();
  const months = experienceMonths(draft);
  const place = [details.city, details.region].filter(Boolean).join(' · ');
  const progress = completeness(draft, details, hasPhoto);
  const hours = draft.courses.reduce((sum, item) => sum + (item.hours || 0), 0);
  const metrics: [string, string][] = [
    ['Experiência', yearsLabel(months) || '—'],
    ['Competências', String(draft.skills.length)],
    ['Cursos', draft.courses.length ? draft.courses.length + (draft.courses.some(item => item.hours) ? ' · ' + hours + ' h' : '') : '0'],
    ['Idiomas', String(draft.languages.length)],
  ];
  return <section className="praxis-resume-hero">
    <div className="praxis-resume-person">
      {photo ? <img className="praxis-profile-avatar" src={'data:image/jpeg;base64,' + photo} alt="" />
        : <span className="praxis-resume-initial" aria-hidden="true">{(details.preferred_name || details.name || '?').slice(0, 1).toUpperCase()}</span>}
      <div>
        <p className="praxis-resume-name">{details.preferred_name || details.name || 'Seu nome aparece aqui'}</p>
        <p className="praxis-resume-headline">{draft.headline || details.profession || 'Escreva um título profissional na aba Resumo'}</p>
        {place && <p className="control-hint">{place}</p>}
      </div>
    </div>
    <div className="praxis-resume-progress">
      <Ring percent={progress.percent} text="Currículo completo" />
      <div className="praxis-resume-next">
        {progress.missing.length ? <>
          <p className="praxis-resume-next__title">Próximos passos</p>
          <ul>{progress.missing.slice(0, 4).map(step => <li key={step.key}>
            <button type="button" className="praxis-link-button" onClick={() => ctx.open(step.tab as Section, true)}>{step.label}</button>
          </li>)}</ul>
        </> : <p className="praxis-resume-next__title">Tudo preenchido. A Praxis já tem o que precisa para procurar vagas para você.</p>}
      </div>
    </div>
    <dl className="praxis-resume-metrics">{metrics.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

function searchSentence(draft: Draft) {
  const prefs = draft.preferences;
  const pick = (list: string[], key: 'work_modes' | 'schedules' | 'shifts') =>
    list.map(value => label(options[key], value)?.toLowerCase()).filter((value): value is string => Boolean(value));
  const roles = draft.target_roles.length ? draft.target_roles.join(', ') : 'cargos ligados às suas experiências';
  const modes = pick(prefs.work_modes, 'work_modes');
  const where = [...prefs.cities, ...prefs.states];
  const parts = ['Vagas de ' + roles];
  if (modes.length) parts.push('em regime ' + modes.join(' ou '));
  if (where.length) parts.push((modes.length === 1 && modes[0] === 'remoto' ? 'com preferência por ' : 'em ') + where.join(', '));
  if (prefs.work_modes.includes('remote') && prefs.remote_anywhere) parts.push('e remotas de qualquer lugar');
  const schedule = pick(prefs.schedules, 'schedules');
  if (schedule.length) parts.push('· ' + schedule.join(', '));
  const shifts = pick(prefs.shifts, 'shifts');
  if (shifts.length) parts.push('· turnos: ' + shifts.join(', '));
  parts.push('· início: ' + label(options.available_from, prefs.available_from)!.toLowerCase());
  return parts.join(' ') + '.';
}

function SuggestionCard({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  const found = findSkills(draft, ctx.details());
  const roles = targetRoles(draft, ctx.details());
  if (!found.length && !roles.length) return null;
  return <aside className="praxis-suggest">
    <h3 className="praxis-suggest__title">A Praxis encontrou nos seus textos</h3>
    {found.length > 0 && <>
      <p className="control-hint">Competências que você citou e ainda não estão na lista:</p>
      <div className="praxis-chip-suggestions">{found.slice(0, 8).map(skill =>
        <button key={skill.name} type="button" className="praxis-chip praxis-chip--suggestion" title={'Aparece em: ' + skill.sources.join('; ')}
          onClick={() => { if (draft.skills.length >= 50) return; draft.skills.push({ name: skill.name, level: 2 }); ctx.markDirty(); ctx.open(ctx.current()); }}>
          {'+ ' + skill.name}</button>)}</div>
    </>}
    {roles.length > 0 && <>
      <p className="control-hint">Cargos que combinam com o seu histórico:</p>
      <div className="praxis-chip-suggestions">{roles.map(role =>
        <button key={role} type="button" className="praxis-chip praxis-chip--suggestion"
          onClick={() => { if (draft.target_roles.length >= 10) return; draft.target_roles.push(role); ctx.markDirty(); ctx.open(ctx.current()); }}>
          {'+ ' + role}</button>)}</div>
    </>}
  </aside>;
}

function Overview({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  const events = [
    ...draft.experiences.map(item => ({ ...item, type: 'Experiência', name: item.title, place: item.organization })),
    ...draft.education.map(item => ({ ...item, type: 'Formação', name: item.degree, place: item.institution, current: item.status === 'in_progress' })),
  ].sort((a, b) => Number(b.current) - Number(a.current) || (b.start ?? '').localeCompare(a.start ?? ''));
  const areas = skillAreas(draft);
  return <>
    <SuggestionCard ctx={ctx} />
    <div className="praxis-resume-grid">
      <section className="praxis-resume-card">
        <h3 className="praxis-subheading">Linha do tempo</h3>
        {!events.length && <p className="control-hint">Adicione experiências e formação para ver sua trajetória aqui.</p>}
        <ol className="praxis-journey">{events.slice(0, 12).map((event, index) => {
          const meta = [event.place, event.start || event.end ? periodLabel(event) : ''].filter(Boolean).join(' · ');
          return <li key={index} className={'praxis-journey__item' + (event.current ? ' is-current' : '') + (event.type === 'Formação' ? ' is-study' : '')}>
            <span className="praxis-journey__type">{event.type + (event.current ? ' · atual' : '')}</span>
            <strong>{event.name}</strong>
            {meta && <span className="praxis-journey__meta">{meta}</span>}
          </li>;
        })}</ol>
      </section>
      <section className="praxis-resume-card">
        <h3 className="praxis-subheading">Mapa de competências</h3>
        {!areas.length ? <p className="control-hint">Cadastre competências para ver em que áreas você é mais forte.</p> : <>
          <div className="praxis-area-bar" role="img" aria-label={areas.map(area => area.label + ' ' + Math.round(area.share * 100) + '%').join(', ')}>
            {/* Weights come from generated rules in praxis.css (1 to 200, the most a valid résumé can reach); no style attribute. */}
            {areas.map((area, index) => <span key={area.area} className={'praxis-area-bar__part praxis-area-' + (index % 6)}
              data-weight={Math.min(200, Math.max(1, Math.round(area.weight)))} />)}
          </div>
          <ul className="praxis-area-legend">{areas.map((area, index) =>
            <li key={area.area}><span className={'praxis-area-dot praxis-area-' + (index % 6)} />{area.label + ' · ' + Math.round(area.share * 100) + '%'}</li>)}</ul>
          <ul className="praxis-skill-bars">{[...draft.skills].sort((a, b) => b.level - a.level).slice(0, 8).map((skill, index) =>
            <li key={index}><span>{skill.name}</span>
              <span className="praxis-skill-meter" role="img" aria-label={skillLevels[skill.level - 1]}>
                {[1, 2, 3, 4].map(step => <span key={step} className={step <= skill.level ? 'is-on' : undefined} />)}
              </span></li>)}</ul>
        </>}
      </section>
      <section className="praxis-resume-card praxis-resume-card--wide">
        <h3 className="praxis-subheading">O que a Praxis vai procurar</h3>
        <p>{searchSentence(draft)}</p>
        <Button onClick={() => ctx.open('preferencias', true)}>Ajustar preferências</Button>
      </section>
    </div>
  </>;
}

function Personal({ ctx }: { ctx: Context }) {
  return <>
    <p className="control-hint">Estes dados ficam na sua conta. O e-mail de contato pode ser diferente do e-mail com que você entra na Praxis.</p>
    <PersonalProfile keep={ctx.profile} />
  </>;
}

function Summary({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  const [init] = useState(() => ({ headline: draft.headline, summary: draft.summary, roles: targetRoles(draft, ctx.details()) }));
  const headline = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [, setHint] = useState(0);
  const [tips, setTips] = useState(() => reviewText(draft.summary, 'summary'));
  const words = draft.summary.trim() ? draft.summary.trim().split(/\s+/).length : 0;
  const suggestion = suggestHeadline(draft, ctx.details());
  const changed = () => { ctx.markDirty(); setTips(reviewText(draft.summary, 'summary')); };
  return <>
    <div className="praxis-form">
      <Input label="Título profissional" value={init.headline} max={140} inputRef={headline}
        onValue={value => { draft.headline = value; ctx.markDirty(); setHint(value => value + 1); }} />
      <div className="praxis-inline-suggest">{suggestion && suggestion !== draft.headline && <>
        <span className="control-hint">{'Sugestão: ' + suggestion}</span>
        <Button onClick={() => { headline.current!.value = draft.headline = suggestion; ctx.markDirty(); setHint(value => value + 1); }}>Usar</Button>
      </>}</div>
      <label>Resumo profissional<textarea ref={text} rows={6} maxLength={2400} defaultValue={init.summary}
        onInput={event => { draft.summary = event.currentTarget.value; changed(); }} /></label>
      <p className="control-hint">{words + ' palavras · ideal entre 40 e 80'}</p>
      <Tips items={tips} />
      <div className="praxis-actions">
        <Button onClick={() => {
          const draftText = suggestSummary(draft, ctx.details(), experienceMonths(draft));
          if (!draftText) { setTips(['Preencha cargos desejados, experiências ou competências para a Praxis montar um rascunho.']); return; }
          if (draft.summary.trim() && !confirm('Substituir o resumo atual pelo rascunho? Você pode editar depois.')) return;
          text.current!.value = draft.summary = draftText;
          changed();
        }}>Montar rascunho com meus dados</Button>
      </div>
    </div>
    <ChipEditor label="Cargos que você procura" values={draft.target_roles} placeholder="Ex.: Redator técnico" max={10}
      suggestions={init.roles} onChange={ctx.markDirty} />
  </>;
}

function ExperienceCard({ item, index, ctx }: { item: Experience; index: number; ctx: Context }) {
  const { draft } = ctx;
  const [init] = useState(() => ({
    ...clone(item), open: !item.title || draft.experiences.length === 1,
    suggestions: findSkills({ ...draft, experiences: [item], education: [], courses: [], target_roles: [], summary: '', skills: [] }, {})
      .map(skill => skill.name).filter(name => !item.skills.includes(name)).slice(0, 6),
  }));
  const [tips, setTips] = useState(() => item.description ? reviewText(item.description) : []);
  const end = useRef<HTMLInputElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const set = (key: keyof Experience, transform: (value: string) => unknown = value => value) =>
    (value: string) => { (item as unknown as Record<string, unknown>)[key] = transform(value); ctx.markDirty(); };
  return <details className="praxis-entry-card" open={init.open}>
    <summary><strong>{init.title || 'Nova experiência'}</strong>
      <span className="control-hint">{[init.organization, periodLabel(init)].filter(Boolean).join(' · ')}</span></summary>
    <div className="praxis-entry-grid">
      <Input label="Cargo *" value={init.title} max={140} onValue={set('title')} />
      <Input label="Empresa ou cliente" value={init.organization} max={140} onValue={set('organization')} />
      <Input label="Local" value={init.location} max={100} onValue={set('location')} />
      <Select label="Modalidade" choices={options.work_mode} value={init.work_mode ?? ''} onValue={set('work_mode', orNull)} />
      <Select label="Tipo" choices={options.kind} value={init.kind} onValue={set('kind')} />
      <Month label="Início" value={init.start} onValue={set('start', orNull)} />
      <Month label="Término" value={init.end} inputRef={end} disabled={init.current} onValue={set('end', orNull)} />
      <label className="praxis-check"><Checkbox checked={init.current} onToggle={checked => {
        item.current = checked;
        end.current!.disabled = checked;
        if (checked) { item.end = null; end.current!.value = ''; }
        ctx.markDirty();
      }} />Trabalho aqui atualmente</label>
      <label className="praxis-profile-wide">O que você fez e conquistou<textarea ref={description} rows={5} maxLength={2000} defaultValue={init.description}
        onInput={event => { item.description = event.currentTarget.value; ctx.markDirty(); setTips(reviewText(item.description)); }} /></label>
      <Tips items={tips} wide />
      <div className="praxis-actions praxis-profile-wide">
        <Button onClick={() => {
          const text = suggestDescription(item);
          description.current!.value = item.description = item.description ? item.description.replace(/\s*$/, '\n') + text : text;
          ctx.markDirty(); setTips(reviewText(item.description));
          description.current!.focus();
        }}>Inserir modelo de tópicos</Button>
      </div>
      <p className="control-hint praxis-profile-wide">{'Verbos que funcionam bem: ' + actionVerbs.join(', ') + '.'}</p>
      <div className="praxis-profile-wide">
        <ChipEditor label="Competências usadas" values={item.skills} placeholder="Ex.: Markdown" max={15} onChange={ctx.markDirty} suggestions={init.suggestions} />
      </div>
    </div>
    <ItemControls list={draft.experiences} index={index} section="experiencias" ctx={ctx} />
  </details>;
}

const focusFirstEntry = (panel: HTMLElement) => panel.querySelector<HTMLInputElement>('.praxis-entry-card input')?.focus();

function Experiences({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  return <>
    <p className="control-hint">Comece pela mais recente. Use tópicos com verbos de ação e números: a Praxis avisa o que pode melhorar.</p>
    <div className="praxis-entries">{draft.experiences.map((item, index) => <ExperienceCard key={index} item={item} index={index} ctx={ctx} />)}</div>
    <Button primary disabled={draft.experiences.length >= 30} onClick={() => {
      draft.experiences.unshift({ id: newId('exp'), title: '', organization: '', location: '', work_mode: null, kind: 'employment',
        start: null, end: null, current: false, description: '', skills: [] });
      ctx.markDirty();
      ctx.open('experiencias', false, focusFirstEntry);
    }}>+ Adicionar experiência</Button>
  </>;
}

function EducationCard({ item, index, ctx }: { item: Education; index: number; ctx: Context }) {
  const [init] = useState(() => clone(item));
  const set = (key: keyof Education, transform: (value: string) => unknown = value => value) =>
    (value: string) => { (item as unknown as Record<string, unknown>)[key] = transform(value); ctx.markDirty(); };
  return <details className="praxis-entry-card" open={!init.degree}>
    <summary><strong>{init.degree || 'Nova formação'}</strong>
      <span className="control-hint">{[init.institution, label(options.status, init.status)].filter(Boolean).join(' · ')}</span></summary>
    <div className="praxis-entry-grid">
      <Input label="Curso *" value={init.degree} max={140} onValue={set('degree')} />
      <Input label="Instituição" value={init.institution} max={140} onValue={set('institution')} />
      <Input label="Área" value={init.field} max={140} onValue={set('field')} />
      <Select label="Nível" choices={options.level} value={init.level} onValue={set('level')} />
      <Select label="Situação" choices={options.status} value={init.status} onValue={set('status')} />
      <Month label="Início" value={init.start} onValue={set('start', orNull)} />
      <Month label="Conclusão (ou previsão)" value={init.end} onValue={set('end', orNull)} />
    </div>
    <ItemControls list={ctx.draft.education} index={index} section="formacao" ctx={ctx} />
  </details>;
}

function EducationList({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  return <>
    <div className="praxis-entries">{draft.education.map((item, index) => <EducationCard key={index} item={item} index={index} ctx={ctx} />)}</div>
    <Button primary disabled={draft.education.length >= 15} onClick={() => {
      draft.education.unshift({ id: newId('edu'), degree: '', institution: '', field: '', level: 'graduacao', status: 'completed', start: null, end: null });
      ctx.markDirty();
      ctx.open('formacao', false, focusFirstEntry);
    }}>+ Adicionar formação</Button>
  </>;
}

function CourseCard({ item, index, ctx }: { item: Course; index: number; ctx: Context }) {
  const [init] = useState(() => clone(item));
  const set = (key: keyof Course, transform: (value: string) => unknown = value => value) =>
    (value: string) => { (item as unknown as Record<string, unknown>)[key] = transform(value); ctx.markDirty(); };
  return <details className="praxis-entry-card" open={!init.name}>
    <summary><strong>{init.name || 'Novo curso'}</strong>
      <span className="control-hint">{[init.provider, init.hours ? init.hours + ' h' : '', init.year ?? ''].filter(Boolean).join(' · ')}</span></summary>
    <div className="praxis-entry-grid">
      <Input label="Nome do curso *" value={init.name} max={160} onValue={set('name')} />
      <Input label="Instituição ou plataforma" value={init.provider} max={140} onValue={set('provider')} />
      <Input label="Carga horária (horas)" type="number" value={init.hours} onValue={set('hours', number)} extra={{ min: '0', max: '10000', step: '1' }} />
      <Input label="Ano de conclusão" type="number" value={init.year} onValue={set('year', number)} extra={{ min: '1950', max: '2100', step: '1' }} />
      <Input label="Link do certificado (https://)" type="url" value={init.url} max={500} onValue={set('url', value => value.trim() || null)} />
    </div>
    <ItemControls list={ctx.draft.courses} index={index} section="cursos" ctx={ctx} />
  </details>;
}

function Courses({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  return <>
    <p className="control-hint">Cursos livres, certificações e bootcamps. A carga horária soma no seu painel.</p>
    <div className="praxis-entries">{draft.courses.map((item, index) => <CourseCard key={index} item={item} index={index} ctx={ctx} />)}</div>
    <Button primary disabled={draft.courses.length >= 40} onClick={() => {
      draft.courses.unshift({ id: newId('course'), name: '', provider: '', hours: null, year: null, url: null });
      ctx.markDirty();
      ctx.open('cursos', false, focusFirstEntry);
    }}>+ Adicionar curso</Button>
  </>;
}

const catalog = [...new Set((skillCatalog as unknown as [RegExp, string, string][]).map(([, name]) => name))];

function Skills({ ctx }: { ctx: Context }) {
  const { draft } = ctx;
  const input = useRef<HTMLInputElement>(null);
  const commit = () => {
    const name = input.current!.value.trim();
    if (!name || draft.skills.length >= 50 || draft.skills.some(skill => skill.name.toLowerCase() === name.toLowerCase())) return;
    draft.skills.push({ name, level: 2 });
    ctx.markDirty();
    ctx.open('competencias', false, panel => panel.querySelector<HTMLInputElement>('.praxis-chip-editor__add input')?.focus());
  };
  return <>
    <SuggestionCard ctx={ctx} />
    <h3 className="praxis-subheading">Competências</h3>
    <p className="control-hint">Marque o nível com honestidade: Básico, Intermediário, Avançado ou Referência (você ensina outras pessoas).</p>
    <ul className="praxis-skill-editor">{draft.skills.map((skill, index) => <li key={index}>
      <span className="praxis-skill-editor__name">{skill.name}</span>
      <div className="praxis-level" role="radiogroup" aria-label={'Nível em ' + skill.name}>{skillLevels.map((text, step) =>
        <button key={step} type="button" className={'praxis-level__step' + (step < skill.level ? ' is-on' : '')} role="radio"
          aria-checked={String(step + 1 === skill.level) as 'true' | 'false'} aria-label={text} title={text}
          onClick={() => {
            skill.level = step + 1;
            ctx.markDirty();
            ctx.open('competencias', false, panel =>
              panel.querySelectorAll('.praxis-skill-editor > li')[index]?.querySelectorAll<HTMLElement>('.praxis-level__step')[step]?.focus());
          }} />)}
      </div>
      <span className="praxis-level__label">{skillLevels[skill.level - 1]}</span>
      <Button aria={'Remover ' + skill.name} onClick={() => { draft.skills.splice(index, 1); ctx.markDirty(); ctx.open('competencias'); }}>×</Button>
    </li>)}</ul>
    <div className="praxis-chip-editor__add">
      <input ref={input} type="text" maxLength={80} placeholder="Nova competência, ex.: Figma" aria-label="Nova competência" list="praxis-skill-catalog"
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
      <datalist id="praxis-skill-catalog">{catalog.map(name => <option key={name} value={name} />)}</datalist>
      <Button onClick={commit}>Adicionar</Button>
    </div>
    <h3 className="praxis-subheading">Idiomas</h3>
    <div className="praxis-entries">{draft.languages.map((language, index) => <div key={index} className="praxis-language">
      <Input label="Idioma" value={language.name} max={60} onValue={value => { language.name = value; ctx.markDirty(); }} />
      <Select label="Nível" choices={options.language} value={language.level} onValue={value => { language.level = value; ctx.markDirty(); }} />
      <Button onClick={() => { draft.languages.splice(index, 1); ctx.markDirty(); ctx.open('competencias'); }}>Remover</Button>
    </div>)}</div>
    <Button disabled={draft.languages.length >= 15}
      onClick={() => { draft.languages.push({ name: '', level: 'intermediate' }); ctx.markDirty(); ctx.open('competencias'); }}>+ Adicionar idioma</Button>
  </>;
}

function PreferencesPanel({ ctx }: { ctx: Context }) {
  const prefs = ctx.draft.preferences;
  const [city] = useState(() => ctx.details().city);
  const [sentence, setSentence] = useState(() => searchSentence(ctx.draft));
  const update = () => { ctx.markDirty(); setSentence(searchSentence(ctx.draft)); };
  return <>
    <p className="praxis-search-sentence" aria-live="polite">{sentence}</p>
    <ToggleGroup legend="Modalidade" choices={options.work_modes} values={prefs.work_modes} onChange={update} className="praxis-toggle-group--big" />
    <ToggleGroup legend="Horário e contrato" choices={options.schedules} values={prefs.schedules} onChange={update} />
    <ToggleGroup legend="Turnos disponíveis" choices={options.shifts} values={prefs.shifts} onChange={update} />
    <Select label="Disponibilidade para começar" choices={options.available_from} value={prefs.available_from}
      onValue={value => { prefs.available_from = value; update(); }} />
    <ToggleGroup legend="Estados (para vagas presenciais e híbridas)" choices={states.map(uf => [uf, uf] as const)} values={prefs.states}
      onChange={update} className="praxis-toggle-group--states" />
    <ChipEditor label="Cidades" values={prefs.cities} placeholder="Ex.: Campo Grande" max={20} length={100} onChange={update}
      suggestions={city ? [city] : []} />
    {([['remote_anywhere', 'Aceito vagas remotas de qualquer lugar do Brasil ou do exterior'], ['relocate', 'Aceito mudar de cidade']] as const)
      .map(([key, text]) => <label key={key} className="praxis-check">
        <Checkbox checked={prefs[key]} onToggle={checked => { prefs[key] = checked; update(); }} />{text}</label>)}
    <p className="control-hint">A Praxis usa estas preferências para ordenar as oportunidades pelo que combina com você. Nada é enviado a empresas.</p>
  </>;
}

const sections = {
  visao: Overview, dados: Personal, resumo: Summary, experiencias: Experiences, formacao: EducationList,
  cursos: Courses, competencias: Skills, preferencias: PreferencesPanel,
} satisfies Record<Section, (props: { ctx: Context }) => React.ReactNode>;

// Remounted on every open(), like the legacy redraw; never re-rendered by the hero, so a field never loses its caret.
const Panel = memo(function Panel({ section, ctx }: { section: Section; ctx: Context }) {
  const Body = sections[section];
  return <Body ctx={ctx} />;
});

function cleanDraft(draft: Draft) {
  const copy = clone(draft);
  copy.languages = copy.languages.filter(item => item.name.trim());
  copy.experiences = copy.experiences.filter(item => item.title.trim() || item.organization.trim() || item.description.trim());
  copy.education = copy.education.filter(item => item.degree.trim() || item.institution.trim());
  copy.courses = copy.courses.filter(item => item.name.trim() || item.provider.trim());
  return copy;
}

function element(parent: HTMLElement, tag: string, text?: string | null, className?: string) {
  const node = document.createElement(tag);
  if (text != null && text !== '') node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

/** Fills the print article from the local draft only, exactly as legacy. */
function fillPrint(area: HTMLElement, draft: Draft, details: Details) {
  area.replaceChildren();
  const name = details.preferred_name || details.name;
  if (name) element(area, 'h1', name);
  const headline = draft.headline || details.profession;
  if (headline) element(area, 'p', headline, 'praxis-print__headline');
  const contact = [details.contact_email, details.phone, [details.city, details.region].filter(Boolean).join(' · '), details.linkedin_url, details.portfolio_url].filter(Boolean);
  if (contact.length) element(area, 'p', contact.join(' · '), 'praxis-print__contact');
  const section = (title: string) => element(area, 'h2', title);
  const summary = draft.summary || details.introduction;
  if (summary) { section('Resumo'); element(area, 'p', summary); }
  if (draft.experiences.length) {
    section('Experiência');
    for (const item of draft.experiences) {
      element(area, 'h3', item.title);
      const meta = [item.organization, item.location, periodLabel(item)].filter(Boolean).join(' · ');
      if (meta) element(area, 'p', meta, 'praxis-print__meta');
      if (item.description) element(area, 'p', item.description, 'praxis-print__text');
    }
  }
  if (draft.education.length) {
    section('Formação');
    const list = element(area, 'ul');
    for (const item of draft.education) element(list, 'li', [item.degree + (item.field ? ' em ' + item.field : ''), item.institution, periodLabel(item)].filter(Boolean).join(' · '));
  }
  if (draft.courses.length) {
    section('Cursos complementares');
    const list = element(area, 'ul');
    for (const item of draft.courses) element(list, 'li', [item.name, item.provider, item.hours ? item.hours + ' h' : '', item.year ?? ''].filter(Boolean).join(' · '));
  }
  if (draft.skills.length) { section('Competências'); element(area, 'p', [...draft.skills].sort((a, b) => b.level - a.level).map(skill => skill.name).join(' · ')); }
  if (draft.languages.length) {
    section('Idiomas');
    element(area, 'p', draft.languages.map(item => item.name + ' (' + label(options.language, item.level)!.toLowerCase() + ')').join(' · '));
  }
}

interface Loaded { revision: number; draft: Draft; details: Details; photo: string; hasPhoto: boolean }

function Editor({ start }: { start: Loaded }) {
  const revision = useRef(start.revision);
  const dirty = useRef(false);
  const generation = useRef(0);
  const details = useRef(start.details);
  const [photo, setPhoto] = useState({ photo: start.photo, hasPhoto: start.hasPhoto });
  const [, setTick] = useState(0);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const initial = new URLSearchParams(location.search).get('secao');
  const [view, setView] = useState(() => ({
    key: (tabs.some(([key]) => key === initial) ? initial : 'visao') as Section, version: 0,
  }));
  const current = useRef(view.key);
  const pending = useRef<{ user: boolean; after?: ((panel: HTMLElement) => void) | undefined } | null>({ user: false });
  const panel = useRef<HTMLElement>(null);
  const tabButtons = useRef(new Map<Section, HTMLButtonElement>()).current;
  const printArea = useRef<HTMLElement>(null);

  const ctx = useRef<Context>(null as unknown as Context);
  if (!ctx.current) {
    ctx.current = {
      draft: clone(start.draft),
      details: () => details.current,
      markDirty: () => { dirty.current = true; generation.current++; setStatus(unsaved); setTick(value => value + 1); },
      open: (key, user = false, after) => {
        const leaving = current.current;
        current.current = key;
        const url = new URL(location.href);
        url.searchParams.set('secao', key);
        history.replaceState(null, '', url);
        pending.current = { user, after };
        setView(previous => ({ key, version: previous.version + 1 }));
        if (leaving === 'dados' && key !== 'dados') void refreshProfile();
      },
      current: () => current.current,
      profile: profileKeep(),
    };
  }
  const { draft } = ctx.current;

  async function refreshProfile() {
    try { details.current = (await personal<{ details?: Details }>('me/profile')).details ?? {}; } catch { /* keep the last copy */ }
    try {
      const value = (await personal<{ photo?: string | null }>('me/photo')).photo ?? '';
      setPhoto({ photo: value, hasPhoto: Boolean(value) });
    } catch { /* keep */ }
    setTick(value => value + 1);
  }

  useLayoutEffect(() => {
    // Initial open: legacy rewrites the address once without focusing the panel.
    const url = new URL(location.href);
    url.searchParams.set('secao', view.key);
    history.replaceState(null, '', url);
    const area = document.createElement('article');
    area.className = 'praxis-print';
    area.setAttribute('aria-hidden', 'true');
    document.body.append(area);
    printArea.current = area;
    const guard = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener('beforeunload', guard);
    return () => { window.removeEventListener('beforeunload', guard); area.remove(); };
  }, []);

  useLayoutEffect(() => {
    const next = pending.current;
    pending.current = null;
    if (!next || !panel.current) return;
    if (next.user) panel.current.focus({ preventScroll: true });
    next.after?.(panel.current);
  }, [view]);

  async function save() {
    const payload = cleanDraft(draft);
    const missing = payload.experiences.find(item => !item.title.trim()) ? 'Toda experiência precisa de um cargo.'
      : payload.education.find(item => !item.degree.trim()) ? 'Toda formação precisa do nome do curso.'
      : payload.courses.find(item => !item.name.trim()) ? 'Todo curso precisa de um nome.' : '';
    if (missing) { setStatus(missing); return; }
    const snapshot = generation.current;
    setSaving(true);
    setStatus('Salvando…');
    try {
      const base = revision.current;
      const saved = await personal<Saved>('me/resume', 'PUT', { revision: base, resume: payload }, true);
      // Only the next revision with the canonical form of exactly this payload confirms the save. Anything else keeps
      // the edits, the revision, the dirty guard and the retry; nothing is sent again without a click.
      if (!resumeSaved(saved, base, payload as unknown as Record<string, unknown>)) throw { code: 'operation_failed' };
      revision.current = saved.revision;
      if (generation.current === snapshot) {
        Object.assign(draft, clone(saved.resume));
        dirty.current = false;
        setStatus('Currículo salvo.');
        ctx.current.open(current.current);
      } else {
        // Edits made while the request was pending were not in it: keep them, keep the guard, take the new revision.
        setStatus('Currículo salvo. As alterações feitas durante o salvamento ainda não foram salvas.');
      }
      setTick(value => value + 1);
    } catch (error) {
      setStatus(message(error, failures, 'Não foi possível salvar. Suas alterações continuam na tela.'));
    } finally {
      setSaving(false);
    }
  }

  async function download() {
    if (dirty.current) { setStatus('Salve antes de baixar, para o arquivo sair com as últimas alterações.'); return; }
    try {
      const text = await personal<string>('me/resume/markdown');
      if (typeof text !== 'string') throw { code: 'operation_failed' };
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
      link.download = 'praxis-curriculo.md';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch { setStatus('Não foi possível gerar o arquivo. Tente novamente.'); }
  }

  function print() {
    fillPrint(printArea.current!, draft, details.current);
    window.print();
  }

  function gemini() {
    // Synchronous on click: the clipboard write and the new tab both need the gesture.
    const { text } = pack({
      request: 'Revise o meu currículo abaixo em português do Brasil. Para cada experiência, sugira tópicos mais claros começando por verbos de ação e com resultados mensuráveis, sem inventar fatos. Aponte competências que faltam para os cargos desejados e diga o que eu deveria cortar. Não reescreva dados pessoais.',
      files: [{ name: 'curriculo.md', text: resumeOutline(cleanDraft(draft)) }],
    });
    const copying = navigator.clipboard.writeText(text);
    const tab = window.open(destinations.gemini.url, '_blank', 'noopener');
    copying.then(
      () => { setStatus('Currículo copiado sem nome, contatos nem endereço. Cole no Gemini' + (tab ? ', na aba que abriu.' : '.')); },
      () => { setStatus('Não foi possível copiar. Use “Abrir com o Gemini” no menu para levar o currículo baixado.'); },
    );
  }

  const keys = tabs.map(([key]) => key);
  return <>
    <Hero ctx={ctx.current} photo={photo.photo} hasPhoto={photo.hasPhoto} />
    <div className="praxis-tabs" role="tablist" aria-label="Seções do currículo">{tabs.map(([key, text]) =>
      <button key={key} type="button" className="praxis-tab" id={'praxis-tab-' + key} role="tab" aria-selected={key === view.key}
        tabIndex={key === view.key ? 0 : -1} ref={node => { if (node) tabButtons.set(key, node); else tabButtons.delete(key); }}
        onClick={() => ctx.current.open(key, true)}
        onKeyDown={event => {
          const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[event.key];
          if (!step) return;
          event.preventDefault();
          const next = keys[(keys.indexOf(key) + step + keys.length) % keys.length]!;
          ctx.current.open(next, true, () => tabButtons.get(next)?.focus());
        }}>{text}</button>)}
    </div>
    <section ref={panel} className="praxis-resume-panel" role="tabpanel" tabIndex={-1} aria-labelledby={'praxis-tab-' + view.key}>
      <Panel key={view.key + ':' + view.version} section={view.key} ctx={ctx.current} />
    </section>
    <div className="praxis-savebar">
      <Button primary disabled={saving} onClick={() => void save()}>Salvar currículo</Button>
      <p className="praxis-feedback" role="status">{status}</p>
    </div>
    <div className="praxis-savebar__extras">
      <Button onClick={() => void download()}>Baixar Markdown</Button>
      <Button onClick={print}>Imprimir ou salvar PDF</Button>
      <Button onClick={gemini}>Revisar com o Gemini</Button>
    </div>
  </>;
}

type Props = { section: HTMLElement; writer: boolean; fail: (reason: unknown) => void };

/** The résumé route. Only an owner or member edits their own résumé; any other role sees no write control. */
export function Resume({ section, writer }: Props) {
  const [state, setState] = useState<{ loaded?: Loaded; error?: string }>({});
  useLayoutEffect(() => {
    if (!writer) { settle(section); return; }
    let details: Details = {}, hasPhoto = false;
    void (async () => {
      let loaded: Saved;
      try {
        [loaded] = await Promise.all([
          personal<Saved>('me/resume', 'GET', undefined, true),
          personal<{ details?: Details }>('me/profile').then(profile => { details = profile.details ?? {}; }).catch(() => {}),
          personal<{ photo?: string | null }>('me/photo').then(photo => { hasPhoto = Boolean(photo.photo); }).catch(() => {}),
        ]);
        if (!resumeRead(loaded)) throw { code: 'operation_failed' };
      } catch (error) {
        setState({ error: message(error, failures, 'Não foi possível carregar o currículo. Recarregue a página para tentar de novo.') });
        settle(section);
        return;
      }
      let photo = '';
      try { photo = hasPhoto ? (await personal<{ photo?: string | null }>('me/photo')).photo ?? '' : ''; } catch { /* the initial is enough */ }
      setState({ loaded: { revision: loaded.revision, draft: loaded.resume, details, photo, hasPhoto } });
      settle(section);
    })();
  }, [section, writer]);
  return <>
    <h2 className="praxis-heading">Currículo</h2>
    {!writer ? <p className="control-hint">{failures.account_required}</p>
      : state.loaded ? <Editor start={state.loaded} />
      : <p className="control-hint">{state.error ?? 'Carregando seu currículo…'}</p>}
  </>;
}
