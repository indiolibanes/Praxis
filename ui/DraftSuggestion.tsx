import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import { applicationLocation } from './application-data';
import { FormFeedback } from './ApplicationFormFields';

const endpoint = '/api/praxis/v1/draft-suggestion';
const roleChanged = 'O cargo mudou. Peça uma sugestão para o cargo atual.';
interface Props {
  role: () => string;
  intro: RefObject<HTMLTextAreaElement | null>;
  skills: RefObject<HTMLTextAreaElement | null>;
}
interface Preview {
  role: string;
  path: string;
  source: string;
  values: [string, string];
}

export function DraftSuggestion({ role, intro, skills }: Props) {
  const [availability, setAvailability] = useState<{ ai: boolean }>();
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<Preview>();
  useLayoutEffect(() => {
    let mounted = true;
    void fetch(endpoint, { credentials: 'same-origin' }).then(async response => {
      if (!response.ok) return;
      const { enabled, ai } = await response.json();
      if (enabled && mounted) setAvailability({ ai: Boolean(ai) });
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  async function suggest(control: HTMLButtonElement) {
    const job = role().trim();
    if (!job) { setMessage('Informe o cargo para pedir uma sugestão.'); return; }
    control.disabled = true;
    setPreview(undefined);
    setMessage('Consultando seu perfil e histórico…');
    try {
      const result = await fetch(endpoint, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: job }),
      });
      if (!result.ok) throw new Error('Suggestion failed');
      const { suggestion, method } = await result.json();
      if (job !== role().trim()) { setMessage(roleChanged); return; }
      if (!suggestion) {
        setMessage(method === 'ai'
          ? 'A IA não encontrou dados salvos relevantes para esta vaga.'
          : 'Ainda não há dados profissionais para reaproveitar. Você pode preencher Meu perfil na sua conta.');
        return;
      }
      setMessage(method === 'profile' ? 'Sugestão com os dados do seu perfil. Revise para esta vaga.'
        : method === 'ai' ? 'A IA selecionou estes dados. Confira se ainda estão atualizados.'
          : 'Encontrei dados salvos. Confira se são relevantes para esta vaga.');
      const path = method === 'profile' ? '?view=accounts' : applicationLocation(suggestion.source.id);
      const source = method === 'profile' ? 'Origem: meu perfil' : 'Origem: candidatura #' + suggestion.source.reference;
      setPreview({ role: job, path, source, values: [String(suggestion.introduction || ''), suggestion.skills.join('\n')] });
    } catch {
      setMessage('Não foi possível buscar uma sugestão. Você pode preencher o rascunho manualmente.');
    } finally {
      control.disabled = false;
    }
  }

  function apply(item: Preview) {
    if (item.role !== role().trim()) {
      setMessage(roleChanged);
      setPreview(undefined);
      return;
    }
    const changes = ([intro.current!, skills.current!] as const)
      .map((field, index) => ({ field, value: item.values[index]! }))
      .filter(({ field, value }) => value && !field.value.trim());
    for (const { field, value } of changes) field.value = value;
    setMessage(changes.length
      ? 'Revise os dados preenchidos e salve o rascunho quando estiver pronto.'
      : 'Os campos disponíveis para esta sugestão já estão preenchidos.');
    changes[0]?.field.focus();
  }

  return <div>{availability && <>
    <button type="button" className="praxis-button" onClick={event => void suggest(event.currentTarget)}>Sugerir com dados salvos</button>
    {availability.ai && <p className="control-hint">Se o seu perfil estiver vazio, a IA da Cloudflare pode comparar o cargo com apresentações e competências de candidaturas anteriores.</p>}
    <FormFeedback>{message}</FormFeedback>
    <div>{preview && <>
      <a href={preview.path} target="_blank" rel="noopener">{preview.source}</a>
      {preview.values.map((text, index) => text && <p key={index} className="praxis-answer">{text}</p>)}
      <button type="button" className="praxis-button" onClick={() => apply(preview)}>Preencher campos vazios</button>
    </>}</div>
  </>}</div>;
}
