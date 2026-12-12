import { useLayoutEffect, useRef, useState } from 'react';
import { requestPraxis } from '../web/praxis/http.js';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { failure } from './failure';

const api = '/api/praxis/v1/knowledge';
interface Entry { id: string; title: string; content: string }
interface Details {
  versions: { items: { version_number: number; content: string }[] };
  refs: { tags: { name: string }[]; categories: { name: string }[]; answers: { application_id: string }[] };
}

function Answer({ item }: { item: Entry }) {
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [details, setDetails] = useState<Details>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(item.content);
      setFeedback('Texto copiado.');
    } catch {
      setFeedback('Não foi possível copiar. Selecione o texto para copiá-lo.');
    }
  }
  async function expand(node: HTMLDetailsElement) {
    if (!node.open || node.dataset.loaded) return;
    node.dataset.loaded = 'true';
    try {
      const base = api + '/' + encodeURIComponent(item.id);
      const [versions, refs] = await Promise.all([requestPraxis(base + '/versions'), requestPraxis(base + '/references')]);
      setDetails({ versions, refs });
    } catch (reason) { setError(failure(reason)); }
  }
  return <article className="praxis-entry">
    <h3>{item.title}</h3>
    <p className="praxis-answer">{item.content}</p>
    <div className="praxis-actions">
      <button className="praxis-button" type="button" onClick={copy}>Copiar texto</button>
      <span className="praxis-feedback" role="status">{feedback}</span>
    </div>
    <details onToggle={event => expand(event.currentTarget)}>
      <summary>Versões e referências</summary>
      {error && <p>{error}</p>}
      {details && <>
        {[...details.refs.tags, ...details.refs.categories].map((tag, i) => <p key={i}>{tag.name}</p>)}
        {details.refs.answers.map((answer, i) => <p key={i}>
          <a href={'?view=applications&app=' + encodeURIComponent(answer.application_id)}>Candidatura relacionada</a>
        </p>)}
        {details.versions.items.map(version => <p className="praxis-answer" key={version.version_number}>
          {'Versão ' + version.version_number + ' · ' + version.content}
        </p>)}
      </>}
    </details>
  </article>;
}

export function Knowledge({ section, fail }: { section: HTMLElement; fail: (reason: unknown) => void }) {
  const query = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Entry[]>();
  useLayoutEffect(() => {
    const input = query.current!;
    input.value = new URLSearchParams(location.search).get('q') || '';
    void requestPraxis(api + '?q=' + encodeURIComponent(input.value)).then(data => setItems(data.items)).catch(fail);
  }, [fail]);
  useLayoutEffect(() => { if (items) settle(section); }, [items, section]);
  return <>
    <h2 className="praxis-heading">Banco de respostas</h2>
    <form className="praxis-search">
      <label>Buscar no banco de respostas <input ref={query} type="search" maxLength={200} name="q" /></label>
      <input type="hidden" name="view" value="knowledge" />
      <button className="praxis-button praxis-button--primary" type="submit">Buscar</button>
    </form>
    {items?.length === 0 && <p>Nenhuma entrada encontrada.</p>}
    {items?.map(item => <Answer key={item.id} item={item} />)}
  </>;
}
