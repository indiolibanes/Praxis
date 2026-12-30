import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { settle } from './motion';
import { requestPraxis } from './http';

const base = '/api/praxis/v1/documents';
const categories = { resume: 'Currículo', 'cover-letter': 'Carta de apresentação', other: 'Outro documento' };
const statuses = { draft: 'Preparado', sent: 'Enviado', archive: 'Arquivo histórico' };
type Category = keyof typeof categories;
type Status = keyof typeof statuses;
type Item = { id: string; name: string; category: Category; status: Status; size: number; created: string; readOnly?: boolean };
type Page = { items: Item[]; cursor: string | null; mirror?: boolean };
const contentTypes = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

function explanation(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === 'document_too_large') return 'O arquivo ultrapassa 5 MB.';
  if (code === 'invalid_document') return 'Arquivo inválido. Escolha um PDF ou DOCX válido.';
  if (code === 'service_unavailable') return 'O armazenamento privado está indisponível. Tente novamente mais tarde.';
  return 'Não foi possível concluir a operação. Tente novamente.';
}

export function Documents({ section, writer }: { section: HTMLElement; writer: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [mirror, setMirror] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('resume');
  const [status, setStatus] = useState<Status>('draft');
  const [selected, setSelected] = useState<File[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { settle(section); }, [section]);
  useEffect(() => {
    let active = true;
    requestPraxis<Page>(base).then(page => {
      if (active) { setItems(page.items); setCursor(page.cursor); setMirror(page.mirror === true); }
    }).catch(reason => { if (active) setError(explanation(reason)); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function refresh(next?: string) {
    const page = await requestPraxis<Page>(base + (next ? '?cursor=' + encodeURIComponent(next) : ''));
    setItems(previous => next ? [...previous, ...page.items] : page.items);
    setCursor(page.cursor);
    setMirror(page.mirror === true);
  }
  async function refreshFromDrive() {
    if (busy) return;
    setBusy(true); setError('');
    try { await refresh(); } catch (reason) { setError(explanation(reason)); }
    finally { setBusy(false); }
  }
  // A fresh page reads Drive itself. Recheck automatically while this first
  // page is visible, without interfering with an upload or a pending removal.
  useEffect(() => {
    if (!mirror || busy || removing || cursor) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshFromDrive();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [mirror, busy, removing, cursor]);
  async function loadMore() {
    if (!cursor || busy) return;
    setBusy(true); setError('');
    try { await refresh(cursor); } catch (reason) { setError(explanation(reason)); }
    finally { setBusy(false); }
  }
  async function upload() {
    if (!writer || busy || selected.length === 0) return;
    setBusy(true); setError(''); setNotice('');
    const pending = [...selected];
    let count = 0;
    try {
      for (const file of selected) {
        const extension = file.name.split('.').pop()?.toLowerCase() as keyof typeof contentTypes;
        if (!contentTypes[extension]) throw { code: 'invalid_document' };
        if (file.size > 5 * 1024 * 1024) throw { code: 'document_too_large' };
        const result = await requestPraxis<{ item: Item }>(base, { method: 'POST', body: file,
          headers: { 'Content-Type': contentTypes[extension], 'X-Praxis-Filename': encodeURIComponent(file.name),
            'X-Praxis-Category': category, 'X-Praxis-Status': status } });
        setItems(previous => [result.item, ...previous]); pending.shift(); count++;
      }
    } catch (reason) { setError(explanation(reason)); }
    finally {
      setSelected(pending);
      if (input.current) input.current.value = '';
      if (count) setNotice(count + (count === 1 ? ' documento armazenado.' : ' documentos armazenados.'));
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (!writer || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await requestPraxis(base + '/' + id, { method: 'DELETE' });
      setItems(previous => previous.filter(item => item.id !== id)); setNotice('Documento removido.');
    } catch (reason) { setError(explanation(reason)); }
    finally { setRemoving(null); setBusy(false); }
  }
  const filtered = items.filter(item => [item.name, ...(item.readOnly ? ['Google Drive', 'Somente leitura'] : [categories[item.category], statuses[item.status]])]
    .join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())).sort((a,b) => b.created.localeCompare(a.created));
  return <>
    <h2 className="praxis-heading">Documentos</h2>
    <p>{mirror ? "Acervo privado sincronizado com a pasta do Google Drive. Arquivos adicionados diretamente aparecem em somente leitura." : "Acervo privado de currículos e documentos profissionais, separado por conta."}</p>
    {writer && <section className="praxis-resume-card">
      <h3 className="praxis-subheading">Adicionar documentos</h3>
      <form onSubmit={event => { event.preventDefault(); void upload(); }}>
        <div className="praxis-resume-grid">
          <label>Categoria<select value={category} disabled={busy} onChange={event => setCategory(event.target.value as Category)}>
            {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Situação<select value={status} disabled={busy} onChange={event => setStatus(event.target.value as Status)}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        <label>Arquivos PDF ou DOCX (até 5 MB cada)<input ref={input} type="file" multiple accept=".pdf,.docx" disabled={busy} onChange={event => setSelected(Array.from(event.target.files ?? []))} /></label>
        {selected.length > 0 && <p>{selected.length} arquivo(s) selecionado(s)</p>}
        <div className="praxis-actions"><button className="praxis-button" disabled={busy || !selected.length} type="submit">Armazenar documentos</button></div>
      </form>
    </section>}
    <h3 className="praxis-subheading">Acervo de documentos</h3>
    {mirror && <button className="praxis-button" type="button" disabled={busy || Boolean(removing)} onClick={() => void refreshFromDrive()}>Atualizar do Drive</button>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <label>Pesquisar documentos<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {busy && <p role="status">Aguarde…</p>}
    {!busy && !error && !filtered.length && <p>Nenhum documento encontrado.</p>}
    <ul className="praxis-list">
      {filtered.map(item => <li key={item.id} className="praxis-resume-card">
        <strong>{item.name}</strong>
        <p>{item.readOnly ? 'Google Drive · Somente leitura' : <>{categories[item.category]} · {statuses[item.status]}</>} · {Math.ceil(item.size / 1024)} KB · {new Date(item.created).toLocaleDateString('pt-BR')}</p>
        <div className="praxis-actions">
          <a className="praxis-button" href={base + '/' + item.id} download={item.name}>Baixar</a>
          {writer && !item.readOnly && removing !== item.id && <button type="button" disabled={busy} onClick={() => setRemoving(item.id)}>Remover</button>}
          {writer && !item.readOnly && removing === item.id && <><button type="button" disabled={busy} onClick={() => void remove(item.id)}>Confirmar remoção</button>
            <button type="button" disabled={busy} onClick={() => setRemoving(null)}>Cancelar</button></>}
        </div>
      </li>)}
    </ul>
    {cursor && <button type="button" disabled={busy} onClick={() => void loadMore()}>Carregar mais</button>}
    <div className="praxis-actions"><a href="?view=applications" className="praxis-button">Abrir candidaturas</a></div>
  </>;
}
