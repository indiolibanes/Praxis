import { useLayoutEffect, useRef, useState } from 'react';
import { requestPraxis } from './http';
import { settle } from './motion';
import { failure } from './failure';

const api = '/api/praxis/v1/knowledge';
interface Entry { id: string; title: string; content: string }
interface Details { names: string[]; applications: string[]; versions: string[] }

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
      const [versions, refs] = await Promise.all([
        requestPraxis<{items: {version_number: number; content: string}[]}>(base + '/versions'),
        requestPraxis<{tags: {name: string}[]; categories: {name: string}[]; answers: {application_id: string}[]}>(base + '/references'),
      ]);
      // Read every field inside the try block: a malformed answer must fail here, next to the details,
      // not while rendering.
      setDetails({
        names: [...refs.tags, ...refs.categories].map((tag: { name: string }) => tag.name),
        applications: refs.answers.map((answer: { application_id: string }) => answer.application_id),
        versions: versions.items.map((version: { version_number: number; content: string }) => 'Versão ' + version.version_number + ' · ' + version.content),
      });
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
        {details.names.map((name, i) => <p key={i}>{name}</p>)}
        {details.applications.map((id, i) => <p key={i}>
          <a href={'?view=applications&app=' + encodeURIComponent(id)}>Candidatura relacionada</a>
        </p>)}
        {details.versions.map((text, i) => <p className="praxis-answer" key={i}>{text}</p>)}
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
    void requestPraxis<{items: Entry[]}>(api + '?q=' + encodeURIComponent(input.value)).then(data => {
      if (!Array.isArray(data.items)) throw new TypeError('The knowledge answer has no list of entries');
      setItems(data.items);
    }).catch(fail);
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
