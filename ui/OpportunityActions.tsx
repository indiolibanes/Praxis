import { useLayoutEffect, useRef, useState } from 'react';
import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import { requestPraxis } from '../web/praxis/http.js';
import { SubmissionForm } from './SubmissionForm';
import { applicationLocation, writeKey } from './application-data';
import { mutable, opportunityDetailPath, states } from './opportunity-data';
import type { Opportunity } from './opportunity-data';

function useOpportunityActions(item: Opportunity) {
  const [form, setForm] = useState<'draft' | 'sent'>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const probing = useRef(false);
  const [keyFor] = useState(writeKey);
  const path = opportunityDetailPath(item.id);

  async function open(draft: boolean, explanation = '') {
    if (probing.current) return;
    if (form) {
      setMessage('Conclua ou cancele o formulário aberto para esta vaga.');
      return;
    }
    probing.current = true;
    try {
      const access = await lifecycle(undefined, undefined);
      if (!access.enabled) {
        setMessage(draft ? 'O rascunho de candidatura está indisponível nesta sessão.' : 'O registro de candidaturas está indisponível nesta sessão.');
        return;
      }
      setForm(draft ? 'draft' : 'sent');
      setMessage(explanation);
    } catch {
      setMessage(draft ? 'Não foi possível abrir o rascunho.' : 'Não foi possível abrir o formulário.');
    } finally {
      probing.current = false;
    }
  }

  async function save(input: { decision?: 'restore' | 'select' | 'discard'; reason?: string; state?: string; personal_notes?: string }) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setMessage('Salvando…');
    const values = { revision: item.revision, ...input };
    const body = input.decision ? { key: keyFor(values), confirmed: true, ...values } : values;
    try {
      await requestPraxis(path + (input.decision ? '/decision' : ''), {
        method: input.decision ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      location.reload();
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code;
      const messages: Record<string, string> = {
        revision_conflict: 'A vaga foi atualizada em outra sessão. Recarregue a página para continuar.',
        opportunity_already_applied: 'Esta vaga já tem candidatura. Abra a candidatura para revisar o processo.',
        invalid_transition: 'A situação atual da vaga não permite essa ação.',
      };
      setMessage((code && messages[code]) || 'Não foi possível atualizar a vaga. Tente novamente.');
      writing.current = false;
      setBusy(false);
    }
  }

  const editor = form && <SubmissionForm draft={form === 'draft'} opportunity={item} cancel={() => setForm(undefined)} />;
  const prepare = mutable(item) && item.availability !== 'closed'
    ? <button type="button" className="praxis-button" onClick={() => void open(true)}>Preparar candidatura</button>
    : null;
  return { editor, prepare, open, save, busy, message, setMessage };
}

function DiscardReason({ value, change, input }: {
  value: string;
  change: (value: string) => void;
  input: React.Ref<HTMLTextAreaElement>;
}) {
  return <>
    <label>Justificativa do descarte<textarea rows={3} maxLength={1000} required ref={input}
      placeholder="Ex.: A vaga não aceita mais candidaturas no LinkedIn."
      value={value} onChange={event => change(event.currentTarget.value)} /></label>
    <p className="praxis-feedback">O descarte é uma decisão pessoal, não uma rejeição pelo empregador.</p>
  </>;
}

export function OpportunityCardActions({ item }: { item: Opportunity }) {
  const { editor, prepare, open, save, busy, message, setMessage } = useOpportunityActions(item);
  const [discard, setDiscard] = useState(false);
  const [reason, setReason] = useState('');
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (discard) reasonInput.current?.focus(); }, [discard]);

  return <>
    <div className="opportunity-actions">
      <button type="button" className="opportunity-action opportunity-action--primary" disabled={busy || item.manual_state === 'submitted'}
        onClick={() => void open(false)}>Candidatura enviada</button>
      <button type="button" className="opportunity-action" ref={discardButton} aria-expanded={discard}
        disabled={busy || !mutable(item)} onClick={() => setDiscard(true)}>Descartar oportunidade</button>
      {prepare}
    </div>
    <p className="praxis-feedback" role="status">{message}</p>
    <div className="praxis-form" hidden={!discard}>
      <DiscardReason value={reason} change={setReason} input={reasonInput} />
      <div className="opportunity-actions">
        <button type="button" className="opportunity-action opportunity-action--primary" disabled={busy} onClick={() => {
          if (reason.trim()) void save({ decision: 'discard', reason: reason.trim() });
          else { setMessage('Informe o motivo do descarte.'); reasonInput.current?.focus(); }
        }}>Confirmar descarte</button>
        <button type="button" className="opportunity-action" disabled={busy} onClick={() => {
          setDiscard(false); setReason(''); discardButton.current?.focus();
        }}>Cancelar</button>
      </div>
    </div>
    {editor}
  </>;
}

export function OpportunityEditor({ item }: { item: Opportunity }) {
  const { editor, prepare, open, save, busy, message, setMessage } = useOpportunityActions(item);
  const [status, setStatus] = useState(item.manual_state);
  const [notes, setNotes] = useState(item.personal_notes ?? '');
  const [reason, setReason] = useState('');
  const reasonInput = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const common = { personal_notes: notes };
    if (item.application_id || (status === 'submitted' && item.manual_state === status)) {
      return void save(common);
    }
    if (status === 'submitted') {
      return void open(false, 'Use o formulário de envio. Para salvar notas da oportunidade, faça isso antes de registrar a candidatura.');
    }
    if (status === 'discarded' && (item.manual_state !== status || reason.trim())) {
      if (!reason.trim()) {
        setMessage('Informe o motivo do descarte.');
        reasonInput.current?.focus();
        return;
      }
      return void save({ ...common, decision: 'discard', reason: reason.trim() });
    }
    if (status !== item.manual_state) {
      if (status === 'selected') return void save({ ...common, decision: 'select' });
      if (status === 'evaluating' && item.manual_state === 'discarded') return void save({ ...common, decision: 'restore' });
    }
    return void save({ ...common, state: status });
  }

  return <>
    <h3 className="praxis-subheading">Gerenciar oportunidade</h3>
    <div className="praxis-form">
      <label>Situação<select value={status} disabled={busy || Boolean(item.application_id)}
        onChange={event => setStatus(event.currentTarget.value)}>
        {Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Notas pessoais<textarea rows={5} maxLength={5000} value={notes} disabled={busy}
        onChange={event => setNotes(event.currentTarget.value)} /></label>
      <div hidden={status !== 'discarded'}><DiscardReason value={reason} change={setReason} input={reasonInput} /></div>
      {item.application_id && <a href={applicationLocation(item.application_id)}>Abrir candidatura vinculada</a>}
      <button type="button" className="praxis-button praxis-button--primary" onClick={submit} disabled={busy}>Salvar</button>
      <p className="praxis-feedback" role="status">{message}</p>
      {prepare}
    </div>
    <div>{editor}</div>
  </>;
}
