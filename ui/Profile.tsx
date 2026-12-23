import { useLayoutEffect, useRef, useState } from 'react';
import { message, personal } from './personal-api';
import { encodePhoto } from './photo';
import { photoRead, photoSaved, profileRead, profileSaved } from './personal-replies';

type Definition = [name: string, label: string, type: string, max?: number, autocomplete?: string];
const identityFields: Definition[] = [
  ['name', 'Nome completo', 'text', 160, 'name'],
  ['preferred_name', 'Nome de preferência', 'text', 100, 'nickname'],
  ['contact_email', 'E-mail de contato', 'email', 320, 'email'],
  ['phone', 'Telefone', 'tel', 40, 'tel'],
  ['city', 'Cidade', 'text', 100, 'address-level2'],
  ['region', 'Estado ou região', 'text', 100, 'address-level1'],
  ['country', 'País', 'text', 100, 'country-name'],
];
const careerFields: Definition[] = [
  ['profession', 'Profissão ou área de atuação', 'text', 140],
  ['experience_years', 'Anos de experiência profissional', 'number'],
  ['management_years', 'Anos de experiência em gestão', 'number'],
  ['introduction', 'Apresentação profissional', 'textarea', 1800],
  ['education', 'Formação e certificações', 'textarea', 500],
  ['skills', 'Competências (uma por linha)', 'textarea', 3300],
  ['languages', 'Idiomas', 'text', 300],
  ['linkedin_url', 'LinkedIn', 'url', 500],
  ['portfolio_url', 'Site ou portfólio', 'url', 500, 'url'],
];
const privateFields: Definition[] = [
  ['cpf', 'CPF', 'text', 14, 'off'],
  ['street', 'Rua e número', 'text', 200, 'address-line1'],
  ['complement', 'Complemento', 'text', 120, 'address-line2'],
  ['district', 'Bairro', 'text', 100, 'address-level3'],
  ['postal_code', 'CEP ou código postal', 'text', 20, 'postal-code'],
];
type Control = HTMLInputElement | HTMLTextAreaElement;
type Controls = Map<string, Control>;
type Values = Record<string, unknown>;
export interface StoredProfile { revision: number; details: Values; private_available?: boolean; private_details?: Values | null }
const saveErrors = {
  invalid_input: 'Confira e-mail, links HTTPS, CPF e competências. Use até 20 competências de até 160 caracteres cada.',
  profile_conflict: 'Seu perfil foi atualizado em outra sessão. Seus campos continuam aqui. Carregue a versão salva para continuar.',
  private_fields_unavailable: 'O armazenamento de CPF e endereço ficou indisponível. Seus campos continuam aqui.',
};

function Group({ id, title, note, definitions, controls, disabled }: { id?: string; title: string; note?: string; definitions: Definition[]; controls: Controls; disabled: boolean }) {
  return <fieldset className="praxis-profile-fields" id={id}>
    <legend>{title}</legend>
    {note && <p className="control-hint praxis-profile-wide">{note}</p>}
    {definitions.map(([name, label, type, max, autocomplete]) => {
      const bind = (node: Control | null) => { if (node) controls.set(name, node); else controls.delete(name); };
      if (type === 'textarea') return <label key={name} className="praxis-profile-wide">{label}
        <textarea ref={bind} rows={3} maxLength={max} disabled={disabled} /></label>;
      return <label key={name}>{label}<input ref={bind} type={type} maxLength={max} autoComplete={autocomplete}
        inputMode={name === 'cpf' ? 'numeric' : undefined} disabled={disabled}
        {...(type === 'number' && { min: '0', max: '100', step: '1' })} /></label>;
    })}
  </fieldset>;
}

const sections = [['praxis-profile-identity', 'Identificação'], ['praxis-profile-career', 'Histórico']] as const;
const countable = [...identityFields, ...careerFields];
const filledFields = (controls: Controls) => countable.filter(([name]) => controls.get(name)?.value.trim()).length;
function jump(id: string) {
  const target = document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  target?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  target?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
}

function applyValues(controls: Controls, values: Values) {
  for (const [name, input] of controls) {
    const value = values[name];
    input.value = Array.isArray(value) ? value.join('\n') : String(value ?? '');
  }
}

function readValues(controls: Controls, order: Definition[]) {
  return Object.fromEntries(order.map(([name]) => {
    const input = controls.get(name)!;
    const value = input.value.trim();
    if (input instanceof HTMLInputElement && input.type === 'number') return [name, value ? input.valueAsNumber : null];
    if (name === 'skills') return [name, value.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean)];
    return [name, value];
  }));
}

function PhotoEditor() {
  const picker = useRef<HTMLInputElement>(null);
  const live = useRef(true);
  const [photo, setPhoto] = useState<string | null>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState(false);
  const [status, setStatus] = useState('');
  useLayoutEffect(() => {
    live.current = true;
    void personal<unknown>('me/photo').then(data => {
      if (!live.current) return;
      // A malformed answer is a failed read: the picker stays closed.
      if (!photoRead(data)) throw new Error('Invalid photo');
      setPhoto(data.photo);
      setReady(true);
    }).catch(() => { if (live.current) setStatus('Não foi possível consultar a foto. Recarregue a página para tentar novamente.'); });
    return () => { live.current = false; };
  }, []);
  async function update(file: File | null) {
    setBusy(true);
    setStatus('Salvando foto…');
    try {
      let value: string | null = null;
      if (file) {
        try { value = await encodePhoto(file); } catch { if (live.current) setStatus('Escolha uma foto JPEG, PNG ou WebP válida de até 8 MB.'); return; }
      }
      const reply = await personal<unknown>('me/photo', 'PUT', { photo: value });
      // Only the server's echo of the photo just sent, or null after a removal, confirms the write.
      if (!photoSaved(reply, value)) throw new Error('Unconfirmed photo');
      if (!live.current) return;
      setPhoto(value);
      picker.current!.value = '';
      setStatus(value ? 'Foto salva.' : 'Foto removida.');
    } catch {
      if (live.current) setStatus('Não foi possível alterar a foto. Tente novamente.');
    } finally {
      if (live.current) {
        setBusy(false);
        setChosen(Boolean(picker.current?.files?.length));
      }
    }
  }
  return <div className="praxis-profile-photo">
    <img className="praxis-profile-avatar" alt="Sua foto de perfil" hidden={!photo} src={photo ? 'data:image/jpeg;base64,' + photo : undefined} />
    <div className="praxis-form">
      <label>Foto de perfil (opcional)<input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" disabled={!ready || busy}
        onChange={event => setChosen(Boolean(event.currentTarget.files?.length))} /></label>
      <div className="praxis-actions">
        <button type="button" className="praxis-button" disabled={!ready || busy || !chosen}
          onClick={() => { const file = picker.current?.files?.[0]; if (file) void update(file); }}>Salvar foto</button>
        <button type="button" className="praxis-button" hidden={!photo} disabled={busy} onClick={() => void update(null)}>Remover foto</button>
      </div>
      <p className="praxis-feedback" role="status">{status}</p>
    </div>
  </div>;
}

/**
 * Profile state that outlives one rendering of the editor. The résumé rebuilds the editor on each visit to dados, so
 * the unsaved values, the stored record they are based on and the edit generations live here. `generation` counts
 * edits; `saved` is the generation the stored record matches. Edits are unsaved while the two differ.
 */
export interface ProfileKeep {
  generation: number;
  saved: number;
  stored?: StoredProfile;
  normal?: Record<string, string>;
  sensitive?: Record<string, string>;
}
export const profileKeep = (): ProfileKeep => ({ generation: 0, saved: 0 });
const unsaved = (keep: ProfileKeep) => keep.generation !== keep.saved;
const raw = (controls: Controls) => Object.fromEntries([...controls].map(([name, input]) => [name, input.value]));
const restore = (controls: Controls, values: Record<string, string> = {}) => {
  for (const [name, input] of controls) if (Object.hasOwn(values, name)) input.value = values[name]!;
};

// Each rendering owns the snapshot only once it has shown values. A rendering that retires before its read answers
// never writes the snapshot, and its late read is ignored. A save that answers after newer edits advances the stored
// revision to the one it produced (its own write, so nothing external is skipped) and leaves the newer edits unsaved;
// a competing session still meets the server's revision check.
export function PersonalProfile({ keep: shared }: { keep?: ProfileKeep }) {
  const own = useRef<ProfileKeep>(null);
  const keep = shared ?? (own.current ??= profileKeep());
  const normal = useRef<Controls>(new Map()).current;
  const sensitive = useRef<Controls>(new Map()).current;
  const live = useRef(true);
  const owned = useRef(false);
  const shown = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(false);
  const [status, setStatus] = useState('');
  const [retries, setRetries] = useState<number[]>([]);
  const [hint, setHint] = useState('');
  const [filled, setFilled] = useState(0);
  const [pending, setPending] = useState(false);
  const measure = () => { setFilled(filledFields(normal)); setPending(unsaved(keep)); };
  function render(profile: StoredProfile) {
    applyValues(normal, profile.details);
    applyValues(sensitive, profile.private_details ?? {});
    setAvailable(Boolean(profile.private_available));
    setHint(profile.private_available
      ? 'O CPF e o endereço completo são guardados com criptografia e ficam fora das sugestões de candidatura.'
      : 'O armazenamento de CPF e endereço completo ainda está indisponível nesta instalação.');
  }
  // discard = true is the confirmed “Carregar perfil salvo”. From the confirmation until the read settles the panel is
  // read-only (fields, save and reload disabled), and the read applies only to the generation that was confirmed, so
  // nothing typed after consent can be replaced. A failed or invalid read keeps the inputs and the reload for retry.
  async function load(discard = false) {
    const confirmed = keep.generation;
    if (discard) setBusy(true);
    try {
      const fresh = await personal<unknown>('me/profile');
      if (!live.current) return;
      if (!profileRead(fresh)) throw new Error('Invalid profile');
      if (discard && keep.generation !== confirmed) return;
      if (!discard && unsaved(keep) && keep.stored && keep.normal) {
        render(keep.stored);
        restore(normal, keep.normal);
        restore(sensitive, keep.sensitive);
      } else {
        Object.assign(keep, { stored: fresh, saved: keep.generation, normal: undefined, sensitive: undefined });
        render(fresh as StoredProfile);
      }
      owned.current = true;
      shown.current = true;
      setLoaded(true);
      measure();
      setReload(false);
      setStatus('');
    } catch {
      if (!live.current) return;
      setStatus('Não foi possível carregar os dados do seu perfil.');
      if (!shown.current) setRetries(list => [...list, (list.at(-1) ?? -1) + 1]);
    } finally {
      if (discard && live.current) setBusy(false);
    }
  }
  useLayoutEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
      if (!owned.current) return;
      if (unsaved(keep)) Object.assign(keep, { normal: raw(normal), sensitive: raw(sensitive) });
      else Object.assign(keep, { normal: undefined, sensitive: undefined });
    };
  }, []);
  async function submit() {
    const base = keep.stored!;
    const generation = keep.generation;
    const payload: { revision: number; details: Values; private_details?: Values } =
      { revision: base.revision, details: { ...readValues(normal, identityFields), ...readValues(normal, careerFields) } };
    if (base.private_available) payload.private_details = readValues(sensitive, privateFields);
    setBusy(true);
    setStatus('Salvando perfil…');
    try {
      const reply = await personal<unknown>('me/profile', 'PUT', payload);
      // An incomplete or foreign reply is a failure: inputs, revision and unsaved state stay as they were.
      if (!profileSaved(reply, payload)) throw { code: 'operation_failed' };
      const saved = reply as StoredProfile;
      if (keep.stored?.revision === base.revision) keep.stored = saved;
      if (keep.generation === generation) {
        Object.assign(keep, { saved: generation, normal: undefined, sensitive: undefined });
        if (live.current) render(saved);
      }
      if (live.current) measure();
      if (live.current) { setReload(false); setStatus('Perfil salvo.'); }
    } catch (error) {
      if (!live.current) return;
      setStatus(message(error, saveErrors, 'Não foi possível salvar seu perfil. Tente novamente.'));
      setReload((error as { code?: string } | null)?.code === 'profile_conflict');
    } finally { if (live.current) setBusy(false); }
  }
  return <section className="praxis-profile">
    <h3 className="praxis-subheading">Meu perfil</h3>
    <p className="control-hint">Os campos são opcionais e ficam na sua conta. Você pode reaproveitar os dados profissionais ao preparar uma candidatura.</p>
    <PhotoEditor />
    <form className="praxis-form praxis-profile-form" hidden={!loaded} onInput={() => { keep.generation++; measure(); }} onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="praxis-profile-overview">
        <p><strong>{filled}</strong> de {countable.length} campos preenchidos</p>
        <progress max={countable.length} value={filled} aria-label="Campos do perfil preenchidos" />
        <div className="praxis-profile-jumps">{sections.map(([id, label]) =>
          <button key={id} type="button" className="praxis-button" onClick={() => jump(id)}>{label}</button>)}</div>
      </div>
      <Group id={sections[0][0]} title="Identificação e contato" note="Como as empresas vão encontrar você."
        definitions={identityFields} controls={normal} disabled={busy} />
      <Group id={sections[1][0]} title="Histórico profissional" note="Usado para comparar vagas e preparar candidaturas."
        definitions={careerFields} controls={normal} disabled={busy} />
      <details>
        <summary>CPF e endereço</summary>
        <Group title="Dados privados" definitions={privateFields} controls={sensitive} disabled={busy || !available} />
        <p className="control-hint">{hint}</p>
      </details>
      <div className={'praxis-actions praxis-profile-savebar' + (pending ? ' praxis-profile-savebar--pending' : '')}>
        {pending && <span className="praxis-profile-pending">Alterações não salvas</span>}
        <button type="submit" className="praxis-button praxis-button--primary" disabled={busy}>Salvar perfil</button>
        <button type="button" className="praxis-button" hidden={!reload} disabled={busy}
          onClick={() => { if (!busy && confirm('Carregar a versão salva e descartar as alterações ainda não salvas?')) void load(true); }}>Carregar perfil salvo</button>
      </div>
    </form>
    <p className="praxis-feedback" role="status">{status}</p>
    {retries.map(id => <RetryButton key={id} onRetry={() => { setRetries(list => list.filter(item => item !== id)); void load(); }} />)}
  </section>;
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
  return <button type="button" className="praxis-button" onClick={onRetry}>Tentar carregar perfil</button>;
}
