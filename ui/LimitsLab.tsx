import { useLayoutEffect, useRef, useState } from 'react';
import { recordsPath, outcomes, validMetrics } from '../src/limits-contract.mjs';
import { destinations } from '../shared/praxis-handoff-core.mjs';
import { requestPraxis } from './http';
import { settle } from './motion';
import { recent, type PackageSize } from './limits-bridge';

const language = new URLSearchParams(location.search).get('lang');
const lang = language === 'en' || language === 'it' ? language : 'pt-BR';
const t = (pt: string, en: string, it: string) => lang === 'en' ? en : lang === 'it' ? it : pt;
const title = t('Laboratório de limites', 'Limits Lab', 'Laboratorio dei limiti');
const plan = t('Plano', 'Plan', 'Piano');
const edit = t('Editar', 'Edit', 'Modifica');
const cancel = t('Cancelar', 'Cancel', 'Annulla');
const remove = t('Excluir', 'Delete', 'Elimina');
const failure = t('Não foi possível concluir. Tente novamente.', 'Could not complete. Try again.', 'Operazione non riuscita. Riprova.');
const labels: Record<string, string> = {
  pending: t('Pendente', 'Pending', 'In attesa'),
  accepted: t('Aceito', 'Accepted', 'Accettato'),
  truncated: t('Cortado', 'Truncated', 'Troncato'),
  refused: t('Recusado', 'Refused', 'Rifiutato'),
  rate_limited: t('Limite de frequência', 'Rate limited', 'Limite di frequenza'),
  unknown: t('Desconhecido', 'Unknown', 'Sconosciuto'),
};
const sizes = {
  characters: t('Caracteres (UTF-16)', 'Characters (UTF-16)', 'Caratteri (UTF-16)'),
  bytes: 'Bytes (UTF-8)',
  files: t('Arquivos incluídos', 'Included files', 'File inclusi'),
  skipped: t('Arquivos ignorados', 'Skipped files', 'File esclusi'),
  redactions: t('Segredos removidos', 'Redactions', 'Dati oscurati'),
};
const keys = Object.keys(sizes) as (keyof typeof sizes)[];
type Entry = PackageSize & { id: string; plan: string; outcome: string; note: string; revision: number; created_at: string };
const number = (n: number) => n.toLocaleString(lang);
const button = 'praxis-button';

function Comparison({ rows }: { rows: Entry[] }) {
  const groups = new Map<string, Entry[]>();
  for (const row of rows) {
    const key = row.provider + '/' + row.plan.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return <section>
    <h3>{t('Comparação por plano', 'Compare plans', 'Confronto per piano')}</h3>
    <p>{t('São relatos, não limites oficiais. A frequência não entra no cálculo de tamanho.',
      'These reports are not official limits. Rate limits are excluded from size comparisons.',
      'Le segnalazioni non sono limiti ufficiali. La frequenza è esclusa dal confronto delle dimensioni.')}</p>
    {[...groups].map(([key, group]) => {
      const first = group[0]!;
      let largest: number | null = null;
      let smallest: number | null = null;
      const counts = new Map<string, number>();
      for (const row of group) {
        counts.set(row.outcome, (counts.get(row.outcome) ?? 0) + 1);
        if (row.outcome === 'accepted') largest = Math.max(largest ?? 0, row.bytes);
        if (['truncated', 'refused'].includes(row.outcome)) smallest = Math.min(smallest ?? row.bytes, row.bytes);
      }
      return <article key={key} className="praxis-item">
        <h4>{destinations[first.provider].label} · {first.plan} ({number(group.length)})</h4>
        <p>{t('Maior aceito', 'Largest accepted', 'Massimo accettato')} · {largest === null ? '—' : number(largest) + ' bytes'}</p>
        <p>{t('Menor cortado ou recusado', 'Smallest truncated or refused', 'Minimo troncato o rifiutato')} · {smallest === null ? '—' : number(smallest) + ' bytes'}</p>
        <p>{outcomes.map(o => labels[o] + ' ' + number(counts.get(o) ?? 0)).join(' · ')}</p>
      </article>;
    })}
  </section>;
}

// A reader can follow the menu link but cannot record handoffs: explain it without any Limits request.
export function LimitsReadOnly({ section }: { section: HTMLElement }) {
  useLayoutEffect(() => {
    document.title = title + ' · Praxis';
    settle(section);
  }, [section]);
  return <div className="limits-lab" lang={lang}>
    <h2 className="praxis-heading">{title}</h2>
    <p className="control-hint">{t('Sua conta não está ativa para registrar envios.', 'Your account is not active for recording handoffs.',
      'Il tuo account non è attivo per registrare gli invii.')}</p>
  </div>;
}

export function LimitsLab({ section }: { section: HTMLElement }) {
  const [rows, setRows] = useState<Entry[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(t('Consultando…', 'Loading…', 'Caricamento…'));
  const [editing, setEditing] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [offer, setOffer] = useState(() => !!recent());
  const form = useRef<HTMLFormElement>(null);
  const live = useRef(true);
  const locked = useRef(false);
  const pending = useRef<{ payload: string; requestId: string } | null>(null);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const nextFocus = useRef<'plan' | 'return' | 'cancel' | null>(null);
  const focusPlan = () => form.current?.querySelector<HTMLInputElement>('input[name=plan]')?.focus();
  // Apply focus after React has mounted the new form and enabled its controls.
  useLayoutEffect(() => {
    if (busy || !nextFocus.current) return;
    const target = nextFocus.current;
    nextFocus.current = null;
    if (target === 'plan') focusPlan();
    else if (target === 'return') returnTo.current?.focus();
    else section.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();
  }, [busy, editing, deleting, rows, section]);

  useLayoutEffect(() => {
    document.title = title + ' · Praxis';
    settle(section);
    live.current = true;
    requestPraxis<{items: Entry[]}>(recordsPath).then(({ items }) => {
      if (!live.current) return;
      setRows(items);
      setReady(true);
      setMessage('');
    }).catch(() => { if (live.current) setMessage(failure); });
    return () => { live.current = false; };
  }, [section]);

  function reset() {
    setEditing(null);
    setDeleting(null);
    form.current?.reset();
    pending.current = null;
  }
  async function save(target?: Entry) {
    if (locked.current || !ready) return;
    const data = new FormData(form.current!);
    const fields = { plan: String(data.get('plan')), note: String(data.get('note')), outcome: String(data.get('outcome')) };
    const record = target ?? editing;
    const method = target ? 'DELETE' : editing ? 'PUT' : 'POST';
    let body: object;
    if (target) body = { revision: target.revision, confirm: true };
    else if (editing) body = { ...fields, revision: editing.revision };
    else {
      const metrics = Object.fromEntries(keys.map(k => [k, Number(data.get(k))]));
      if (!validMetrics(metrics)) {
        setMessage(t('Confira os caracteres e bytes.', 'Check characters and bytes.', 'Controlla caratteri e byte.'));
        return;
      }
      const values = { ...fields, provider: data.get('provider'), ...metrics };
      const payload = JSON.stringify(values);
      if (pending.current?.payload !== payload) pending.current = { payload, requestId: crypto.randomUUID() };
      body = { ...values, requestId: pending.current.requestId };
    }
    locked.current = true;
    setBusy(true);
    setMessage(t('Salvando…', 'Saving…', 'Salvataggio…'));
    try {
      const saved = await requestPraxis<Entry | {deleted: true}>(recordsPath + (record ? '/' + record.id : ''), {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!live.current) return;
      if (target) setRows(old => old.filter(row => row.id !== target.id));
      else {
        if ('deleted' in saved) throw new Error('Missing record');
        setRows(old => editing ? old.map(row => row.id === saved.id ? saved : row)
          : [saved, ...old.filter(row => row.id !== saved.id)]);
      }
      if (target) setDeleting(null);
      else reset();
      setMessage(target ? t('Registro excluído.', 'Record deleted.', 'Voce eliminata.') : t('Registro salvo.', 'Record saved.', 'Voce salvata.'));
      nextFocus.current = 'plan';
    } catch (error) {
      if (live.current) setMessage((error as {code?: string}).code === 'revision_conflict'
        ? t('Registro alterado. Recarregue a página.', 'Record changed. Reload the page.', 'Voce modificata. Ricarica la pagina.') : failure);
    } finally {
      locked.current = false;
      if (live.current) setBusy(false);
    }
  }
  return <div className="limits-lab" lang={lang}>
    <h2 className="praxis-heading">{title}</h2>
    <p>{t('Registre o que aconteceu no chat. Não inclua conteúdo do pacote ou dados privados.',
      'Report what happened in chat. Leave out package contents and private data.',
      'Indica cosa è successo nella chat. Ometti il contenuto del pacchetto e i dati privati.')}</p>
    <p role="status" className="praxis-feedback">{message}</p>
    {ready && <>
      <form key={editing?.id ?? 'new'} ref={form} onSubmit={event => { event.preventDefault(); if (!deleting) void save(); }}>
        <fieldset className="praxis-form" disabled={busy || !!deleting}>
          <legend>{editing ? edit : t('Novo registro', 'New record', 'Nuova voce')}</legend>
          {!editing && offer && <button type="button" className={button} onClick={() => {
            const size = recent();
            setOffer(false);
            if (!size) return setMessage(t('Pacote expirado.', 'Package expired.', 'Pacchetto scaduto.'));
            for (const key of ['provider', ...keys] as const) {
              const field = form.current!.elements.namedItem(key) as HTMLInputElement;
              field.value = String(size[key]);
            }
            focusPlan();
          }}>{t('Usar último pacote', 'Use last package', 'Usa ultimo pacchetto')}</button>}
          <label>{t('Provedor', 'Provider', 'Fornitore')}<select name="provider" disabled={!!editing} defaultValue={editing?.provider}>
            {Object.entries(destinations).map(([id, d]) => <option key={id} value={id}>{d.label}</option>)}
          </select></label>
          <label>{plan}<input name="plan" required pattern=".*\S.*" maxLength={40} defaultValue={editing?.plan} /></label>
          <div className="limits-sizes">{keys.map(k => <label key={k}>{sizes[k]}
            <input type="number" min={0} max={k === 'characters' ? 3600000 : 10800000} required name={k}
              readOnly={!!editing} defaultValue={editing?.[k] ?? (k === 'bytes' || k === 'characters' ? '' : 0)} />
          </label>)}</div>
          <label>{t('Resultado', 'Outcome', 'Esito')}<select name="outcome" defaultValue={editing?.outcome}>
            {outcomes.map(o => <option key={o} value={o}>{labels[o]}</option>)}
          </select></label>
          <label>{t('Nota opcional', 'Optional note', 'Nota facoltativa')}<textarea name="note" maxLength={280} defaultValue={editing?.note} /></label>
          <div className="praxis-actions">
            <button className={button+' praxis-button--primary'} type="submit">{t('Salvar', 'Save', 'Salva')}</button>
            {editing && <button type="button" className={button} onClick={() => { reset(); setMessage(''); nextFocus.current = 'return'; }}>{cancel}</button>}
          </div>
        </fieldset>
      </form>
      {rows.length ? <Comparison rows={rows} /> : <p>{t('Nenhum registro.', 'No records.', 'Nessuna voce.')}</p>}
      <h3>{t('Histórico', 'History', 'Cronologia')}</h3>
      {rows.map(row => <article className="praxis-item" key={row.id} data-record="">
        <h4>{destinations[row.provider].label} · {row.plan} · {labels[row.outcome]}</h4>
        <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleDateString(lang)}</time>
        <p>{keys.map(k => sizes[k] + ' ' + number(row[k])).join(' · ')}</p>
        {row.note && <p>{row.note}</p>}
        <div className="praxis-actions">
          <button type="button" disabled={busy || !!editing || !!deleting} className={button} onClick={event => {
            returnTo.current = event.currentTarget;
            setMessage('');
            setEditing(row);
            nextFocus.current = 'plan';
          }}>{edit}</button>
          <button type="button" disabled={busy || !!editing || !!deleting} className={button} onClick={event => {
            returnTo.current = event.currentTarget;
            setDeleting(row.id);
            nextFocus.current = 'cancel';
          }}>{remove}</button>
          {deleting === row.id && <>
            <button type="button" disabled={busy} data-cancel="" className={button} onClick={() => {
              setDeleting(null);
              nextFocus.current = 'return';
            }}>{cancel}</button>
            <button type="button" disabled={busy} className={button} onClick={() => void save(row)}>
              {t('Confirmar exclusão', 'Confirm deletion', 'Conferma eliminazione')}
            </button>
          </>}
        </div>
      </article>)}
    </>}
  </div>;
}
