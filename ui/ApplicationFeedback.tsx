import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { communicationFailure, saveLifecycle, writeKey } from './application-data';
import type { ApplicationRecord } from './application-data';
import { labels } from './Overview';

const outcomes = ['on_hold', 'screening', 'interview', 'technical_assessment', 'offer', 'rejected', 'hired'];

export function ApplicationFeedback({ item }: { item: ApplicationRecord }) {
  const [keyFor] = useState(writeKey);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(event.currentTarget);
    const description = String(form.get('description') ?? '').trim();
    if (!description) {
      setMessage('Descreva o retorno recebido.');
      return;
    }
    const receivedOn = form.get('received_on');
    const values = {
      id: item.id, revision: item.revision, outcome: form.get('outcome'),
      channel: form.get('channel'), description,
      ...(receivedOn ? { received_on: receivedOn } : {}),
    };
    inFlight.current = true;
    setSaving(true);
    setMessage('Salvando retorno…');
    try {
      const result = await saveLifecycle('record_application_feedback', keyFor(values), values);
      if (result.error === 'revision_conflict') {
        setMessage('A candidatura mudou. Copie sua anotação e recarregue para registrar o retorno.');
      } else if (result.error) {
        setMessage('O retorno não foi salvo. Confira os campos e tente novamente.');
      } else {
        window.location.reload();
        return;
      }
    } catch {
      setMessage(communicationFailure);
    }
    inFlight.current = false;
    setSaving(false);
  }

  return <details className="praxis-entry">
    <summary>Registrar retorno</summary>
    <form onSubmit={event => void submit(event)}>
      <fieldset className="praxis-form" disabled={saving}>
        <legend>Retorno sobre a candidatura</legend>
        <label>Resultado<select name="outcome" required defaultValue="">
          <option value="" disabled>Selecione</option>
          {outcomes.map(value => <option key={value} value={value}>{labels[value]}</option>)}
        </select></label>
        <label>Canal<select name="channel" defaultValue="manual">
          <option value="manual">Outro canal</option>
          <option value="email">E-mail</option>
        </select></label>
        <label>Data do retorno (opcional)<input type="date" name="received_on" /></label>
        <label>Resumo do retorno<textarea name="description" required maxLength={4000} rows={3} /></label>
        <div className="praxis-actions">
          <button type="submit" className="praxis-button">Salvar retorno</button>
        </div>
      </fieldset>
      <p className="praxis-feedback" role="status">{message}</p>
    </form>
  </details>;
}
