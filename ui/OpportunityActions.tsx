import { useLayoutEffect, useRef, useState } from 'react';
import { SubmissionForm } from './SubmissionForm';
import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import { writeKey } from './application-data';
import { opportunityDetailPath, states } from './opportunity-data';
import type { Opportunity } from './opportunity-data';
import type { Ref } from 'react';

const draftUnavailable = 'O rascunho de candidatura está indisponível nesta sessão.';
const submissionUnavailable = 'O registro de candidaturas está indisponível nesta sessão.';

function useOpportunityForm(item: Opportunity, feedback: (text: string) => void) {
  const [form, setForm] = useState<'draft' | 'submitted'>();
  const current = useRef(form);
  async function open(draft: boolean, explanation?: string) {
    try {
      if (!(await lifecycle()).enabled) {
        feedback(draft ? draftUnavailable : submissionUnavailable);
        return;
      }
      if (!current.current) {
        current.current = draft ? 'draft' : 'submitted';
        setForm(current.current);
      } else if (draft) {
        feedback('Conclua ou cancele o formulário aberto para esta vaga.');
        return;
      }
      if (draft || explanation) feedback(explanation ?? '');
    } catch { feedback(draft ? 'Não foi possível abrir o rascunho.' : 'Não foi possível abrir o formulário.'); }
  }
  const prepare = !(item.application_id || ['discarded','submitted','closed','archived'].includes(item.manual_state)
    || item.availability === 'closed') && <button type="button" className="praxis-button" onClick={() => void open(true)}>Preparar candidatura</button>;
  const editor = form && <SubmissionForm draft={form === 'draft'} opportunity={item} cancel={() => {
    current.current = undefined;
    setForm(undefined);
  }} />;
  return { open, prepare, editor };
}

type Decision = { decision: 'discard' | 'restore' | 'select'; personal_notes?: string; reason?: string };

const decisionErrors: Record<string, string> = {
  opportunity_already_applied: 'Esta vaga já tem candidatura. Abra a candidatura para revisar o processo.',
  revision_conflict: 'A vaga foi atualizada em outra sessão. Recarregue a página para continuar.',
  invalid_transition: 'A situação atual da vaga não permite essa ação.',
};

function useDecision(item: Opportunity, feedback: (text: string) => void) {
  const [keyFor] = useState(writeKey);
  return async (values: Decision) => {
    const key = keyFor(values);
    try {
      const response = await fetch(opportunityDetailPath(item.id) + '/decision', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ key, revision: item.revision, confirmed: true, ...values }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        if (Object.hasOwn(decisionErrors, data?.error)) {
          feedback(decisionErrors[data.error]!);
          return;
        }
        throw new Error('Decision failed');
      }
      location.reload();
    } catch { feedback('Não foi possível atualizar a vaga. Tente novamente.'); }
  };
}

function DiscardReason({ input, disabled = false }: { input: Ref<HTMLTextAreaElement>; disabled?: boolean }) {
  return <>
    <label>Justificativa do descarte<textarea ref={input} rows={3} maxLength={1000}
      placeholder="Ex.: A vaga não aceita mais candidaturas no LinkedIn." required disabled={disabled} /></label>
    <p className="praxis-feedback">O descarte é uma decisão pessoal, não uma rejeição pelo empregador.</p>
  </>;
}

export function OpportunityCardActions({ item }: { item: Opportunity }) {
  const [openReason, setOpenReason] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const discard = useRef<HTMLButtonElement>(null);
  const reason = useRef<HTMLTextAreaElement>(null);
  const decide = useDecision(item, setFeedback);
  const { open, prepare, editor } = useOpportunityForm(item, setFeedback);
  useLayoutEffect(() => { if (openReason) reason.current!.focus(); }, [openReason]);

  async function save() {
    const text = reason.current!.value.trim();
    if (!text) {
      setFeedback('Informe o motivo do descarte.');
      reason.current!.focus();
      return;
    }
    setBusy(true);
    setFeedback('Salvando…');
    try { await decide({ decision: 'discard', reason: text }); }
    finally { setBusy(false); }
  }

  return <>
    <div className="opportunity-actions">
      <button type="button" className="opportunity-action opportunity-action--primary" disabled={busy || item.manual_state === 'submitted'} onClick={() => void open(false)}>Candidatura enviada</button>
      <button type="button" className="opportunity-action" ref={discard} aria-expanded={openReason}
        disabled={busy || Boolean(item.application_id) || ['discarded','submitted','closed','archived'].includes(item.manual_state)}
        onClick={() => { if (openReason) reason.current!.focus(); else setOpenReason(true); }}>Descartar oportunidade</button>
      {prepare}
    </div>
    <p className="praxis-feedback" role="status">{feedback}</p>
    <div className="praxis-form" hidden={!openReason}>
      <DiscardReason input={reason} disabled={busy} />
      <div className="opportunity-actions">
        <button type="button" className="opportunity-action opportunity-action--primary" disabled={busy} onClick={() => void save()}>Confirmar descarte</button>
        <button type="button" className="opportunity-action" disabled={busy} onClick={() => {
          setOpenReason(false);
          reason.current!.value = '';
          discard.current!.focus();
        }}>Cancelar</button>
      </div>
    </div>
    {editor}
  </>;
}

export function OpportunityEditor({ item }: { item: Opportunity }) {
  const [status, setStatus] = useState(item.manual_state);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const state = useRef<HTMLSelectElement>(null);
  const notes = useRef<HTMLTextAreaElement>(null);
  const reason = useRef<HTMLTextAreaElement>(null);
  const decide = useDecision(item, setFeedback);
  const { open, prepare, editor } = useOpportunityForm(item, setFeedback);
  useLayoutEffect(() => {
    state.current!.value = item.manual_state;
    notes.current!.value = item.personal_notes || '';
  }, [item]);

  async function save() {
    const current = state.current!.value;
    const personal_notes = notes.current!.value;
    const text = reason.current!.value.trim();
    const addReason = current === 'discarded' && (item.manual_state !== 'discarded' || text);
    if (addReason && !text) {
      setFeedback('Informe o motivo do descarte.');
      reason.current!.focus();
      return;
    }
    if (current === 'submitted' && !item.application_id && item.manual_state !== 'submitted') {
      await open(false, 'Use o formulário de envio. Para salvar notas da oportunidade, faça isso antes de registrar a candidatura.');
      return;
    }
    const decision = current === item.manual_state || item.application_id ? null :
      item.manual_state === 'discarded' && current === 'evaluating' ? 'restore' :
      current === 'selected' ? 'select' : current === 'discarded' ? 'discard' : null;
    setBusy(true);
    setFeedback('Salvando…');
    if (decision) {
      try { await decide({ decision, personal_notes, ...(decision === 'discard' ? { reason: text } : {}) }); }
      finally { setBusy(false); }
      return;
    }
    const body = item.application_id || current === 'submitted'
      ? { revision: item.revision, personal_notes }
      : { revision: item.revision, state: current, personal_notes, ...(addReason ? { discard_reason: text } : {}) };
    try {
      const response = await fetch(opportunityDetailPath(item.id), {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('PATCH failed');
      location.reload();
    } catch {
      setBusy(false);
      setFeedback('Não foi possível salvar. Recarregue e tente novamente.');
    }
  }

  return <>
    <h3 className="praxis-subheading">Gerenciar oportunidade</h3>
    <div className="praxis-form">
      <label>Situação<select ref={state} disabled={Boolean(item.application_id)} onChange={event => setStatus(event.currentTarget.value)}>
        {Object.entries(states).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <label>Notas pessoais<textarea ref={notes} rows={5} maxLength={5000} /></label>
      <div hidden={status !== 'discarded'}><DiscardReason input={reason} /></div>
      {item.application_id && <a href={'?view=applications&app=' + encodeURIComponent(item.application_id)}>Abrir candidatura vinculada</a>}
      <button type="button" className="praxis-button praxis-button--primary" disabled={busy} onClick={() => void save()}>Salvar</button>
      <p className="praxis-feedback" role="status">{feedback}</p>
      {prepare}
    </div>
    <div>{editor}</div>
  </>;
}
