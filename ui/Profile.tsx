import { useLayoutEffect, useRef, useState } from 'react';
import { message, personal } from './personal-api';
import { encodePhoto } from './photo';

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

function Group({ title, definitions, controls, disabled }: { title: string; definitions: Definition[]; controls: Controls; disabled: boolean }) {
  return <fieldset className="praxis-profile-fields">
    <legend>{title}</legend>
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
  const [photo, setPhoto] = useState<string | null>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState(false);
  const [status, setStatus] = useState('');
  useLayoutEffect(() => {
    let live = true;
    void personal<{ photo?: string | null }>('me/photo').then(data => {
      if (!live) return;
      setPhoto(data.photo);
      setReady(true);
    }).catch(() => { if (live) setStatus('Não foi possível consultar a foto. Recarregue a página para tentar novamente.'); });
    return () => { live = false; };
  }, []);
  async function update(file: File | null) {
    setBusy(true);
    setStatus('Salvando foto…');
    try {
      let value: string | null = null;
      if (file) {
        try { value = await encodePhoto(file); } catch { setStatus('Escolha uma foto JPEG, PNG ou WebP válida de até 8 MB.'); return; }
      }
      const saved = (await personal<{ photo?: string | null }>('me/photo', 'PUT', { photo: value })).photo;
      setPhoto(saved);
      picker.current!.value = '';
      setStatus(saved ? 'Foto salva.' : 'Foto removida.');
    } catch {
      setStatus('Não foi possível alterar a foto. Tente novamente.');
    } finally {
      setBusy(false);
      setChosen(Boolean(picker.current?.files?.length));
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

/** Unsaved profile edits kept by the résumé while its dados panel is closed (stage 6 no-loss criterion). */
export interface ProfileKeep { dirty: boolean; stored?: StoredProfile; normal?: Record<string, string>; sensitive?: Record<string, string> }
const raw = (controls: Controls) => Object.fromEntries([...controls].map(([name, input]) => [name, input.value]));
const restore = (controls: Controls, values: Record<string, string> = {}) => {
  for (const [name, input] of controls) if (Object.hasOwn(values, name)) input.value = values[name]!;
};

// The profile keeps its own revision. Inside the résumé it is rebuilt on each visit to dados, as in legacy, but
// the reads that legacy repeats never replace edits that were not saved: they come back with their old revision,
// so saving them still meets a conflict instead of overwriting a newer stored profile.
export function PersonalProfile({ keep }: { keep?: ProfileKeep }) {
  const normal = useRef<Controls>(new Map()).current;
  const sensitive = useRef<Controls>(new Map()).current;
  const stored = useRef<StoredProfile>(undefined);
  const shown = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(false);
  const [status, setStatus] = useState('');
  const [retries, setRetries] = useState<number[]>([]);
  const [hint, setHint] = useState('');
  function render(profile: StoredProfile) {
    stored.current = profile;
    applyValues(normal, profile.details);
    applyValues(sensitive, profile.private_details ?? {});
    setAvailable(Boolean(profile.private_available));
    setHint(profile.private_available
      ? 'O CPF e o endereço completo são guardados com criptografia e ficam fora das sugestões de candidatura.'
      : 'O armazenamento de CPF e endereço completo ainda está indisponível nesta instalação.');
  }
  async function load(discard = false) {
    try {
      const fresh = await personal<StoredProfile>('me/profile');
      if (keep?.dirty && keep.stored && !discard) {
        render(keep.stored);
        restore(normal, keep.normal);
        restore(sensitive, keep.sensitive);
      } else {
        if (keep) keep.dirty = false;
        render(fresh);
      }
      shown.current = true;
      setLoaded(true);
      setReload(false);
      setStatus('');
    } catch {
      setStatus('Não foi possível carregar os dados do seu perfil.');
      if (!shown.current) setRetries(list => [...list, (list.at(-1) ?? -1) + 1]);
    }
  }
  useLayoutEffect(() => {
    void load();
    return () => {
      if (keep?.dirty) Object.assign(keep, { stored: stored.current, normal: raw(normal), sensitive: raw(sensitive) });
    };
  }, []);
  async function submit() {
    const profile = stored.current!;
    const payload: Values = { revision: profile.revision, details: { ...readValues(normal, identityFields), ...readValues(normal, careerFields) } };
    if (profile.private_available) payload.private_details = readValues(sensitive, privateFields);
    setBusy(true);
    setStatus('Salvando perfil…');
    try {
      render(await personal<StoredProfile>('me/profile', 'PUT', payload));
      if (keep) keep.dirty = false;
      setReload(false);
      setStatus('Perfil salvo.');
    } catch (error) {
      setStatus(message(error, saveErrors, 'Não foi possível salvar seu perfil. Tente novamente.'));
      setReload((error as { code?: string } | null)?.code === 'profile_conflict');
    } finally { setBusy(false); }
  }
  return <section className="praxis-profile">
    <h3 className="praxis-subheading">Meu perfil</h3>
    <p className="control-hint">Os campos são opcionais e ficam na sua conta. Você pode reaproveitar os dados profissionais ao preparar uma candidatura.</p>
    <PhotoEditor />
    <form className="praxis-form" hidden={!loaded} onInput={() => { if (keep) keep.dirty = true; }} onSubmit={event => { event.preventDefault(); void submit(); }}>
      <Group title="Identificação e contato" definitions={identityFields} controls={normal} disabled={busy} />
      <Group title="Histórico profissional" definitions={careerFields} controls={normal} disabled={busy} />
      <details>
        <summary>CPF e endereço</summary>
        <Group title="Dados privados" definitions={privateFields} controls={sensitive} disabled={busy || !available} />
        <p className="control-hint">{hint}</p>
      </details>
      <div className="praxis-actions">
        <button type="submit" className="praxis-button praxis-button--primary" disabled={busy}>Salvar perfil</button>
        <button type="button" className="praxis-button" hidden={!reload} disabled={busy}
          onClick={() => { if (confirm('Carregar a versão salva e descartar as alterações ainda não salvas?')) void load(true); }}>Carregar perfil salvo</button>
      </div>
    </form>
    <p className="praxis-feedback" role="status">{status}</p>
    {retries.map(id => <RetryButton key={id} onRetry={() => { setRetries(list => list.filter(item => item !== id)); void load(); }} />)}
  </section>;
}

function RetryButton({ onRetry }: { onRetry: () => void }) {
  return <button type="button" className="praxis-button" onClick={onRetry}>Tentar carregar perfil</button>;
}
