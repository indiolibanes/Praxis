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
const filters = { all: 'Todos', resume: 'Currículos', 'cover-letter': 'Cartas', other: 'Outros' };
type Filter = keyof typeof filters;
const contentTypes = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

const Icon = ({ path }: { path: string }) =>
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
const icons = {
  add: 'M12 16V5m0 0-4 4m4-4 4 4M5 16v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
  remove: 'M5 7h14M10 7V5h4v2m-7 0 1 12h8l1-12',
  sync: 'M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3M18 3v4h-4M6 21v-4h4'
};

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
  const [filter, setFilter] = useState<Filter>('all');
  const [dragging, setDragging] = useState(false);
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
  const kind = (item: Item): Category => item.readOnly ? 'other' : item.category;
  const filtered = items.filter(item => filter === 'all' || kind(item) === filter).filter(item => [item.name, ...(item.readOnly ? ['Google Drive', 'Somente leitura'] : [categories[item.category], statuses[item.status]])]
    .join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())).sort((a,b) => b.created.localeCompare(a.created));
  const count = (value: Filter) => value === 'all' ? items.length : items.filter(item => kind(item) === value).length;
  function clearSelection() {
    setSelected([]);
    if (input.current) input.current.value = '';
  }
  return <div className="praxis-docs">
    <h2 className="praxis-heading">Documentos</h2>
    <p className="praxis-docs-lead">{mirror ? 'Seus currículos e cartas, guardados no seu Google Drive.' : 'Seus currículos e cartas, em um acervo privado separado por conta.'}</p>
    {mirror && <div className="praxis-docs-sync">
      <span><i aria-hidden="true" />Espelho da pasta no Google Drive</span>
      <button className="praxis-button" type="button" disabled={busy || Boolean(removing)} onClick={() => void refreshFromDrive()}><Icon path={icons.sync} />Atualizar do Drive</button>
    </div>}
    {writer && <form className={'praxis-docs-add' + (dragging ? ' is-dragging' : '')}
      onSubmit={event => { event.preventDefault(); void upload(); }}
      onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); if (!busy && event.dataTransfer.files.length) setSelected(Array.from(event.dataTransfer.files)); }}>
      <label className="praxis-docs-drop">
        <span className="praxis-docs-drop-icon"><Icon path={icons.add} /></span>
        <span><strong>Adicionar documentos</strong><small>Toque para escolher ou arraste aqui · PDF ou DOCX, até 5 MB</small></span>
        <input ref={input} type="file" multiple accept=".pdf,.docx" disabled={busy} onChange={event => setSelected(Array.from(event.target.files ?? []))} />
      </label>
      {selected.length > 0 && <div className="praxis-docs-pending">
        <ul>{selected.map((file, index) => <li key={index + file.name}>{file.name}</li>)}</ul>
        <div className="praxis-docs-fields">
          <label>Categoria<select value={category} disabled={busy} onChange={event => setCategory(event.target.value as Category)}>
            {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Situação<select value={status} disabled={busy} onChange={event => setStatus(event.target.value as Status)}>
            {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>
        <div className="praxis-actions">
          <button className="praxis-button praxis-button--primary" disabled={busy} type="submit">Salvar {selected.length === 1 ? 'documento' : selected.length + ' documentos'}</button>
          <button className="praxis-button" disabled={busy} type="button" onClick={clearSelection}>Cancelar</button>
        </div>
      </div>}
    </form>}
    <h3 className="praxis-subheading">Acervo de documentos</h3>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <input className="praxis-docs-search" type="search" aria-label="Pesquisar documentos" placeholder="Pesquisar documentos" value={query} onChange={event => setQuery(event.target.value)} />
    <div className="praxis-docs-filters" role="group" aria-label="Filtrar por categoria">
      {(Object.keys(filters) as Filter[]).map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
        {filters[value]}{!cursor && !busy && <small>{count(value)}</small>}
      </button>)}
    </div>
    {busy && <p role="status">Aguarde…</p>}
    {!busy && !error && !filtered.length && <p className="praxis-docs-empty">Nenhum documento encontrado.</p>}
    {filtered.length > 0 && <ul className="praxis-docs-list">
      {filtered.map(item => {
        const extension = /\.(pdf|docx)$/i.exec(item.name)?.[1]?.toLowerCase();
        return <li key={item.id}>
          <span className={'praxis-docs-type' + (extension ? ' praxis-docs-type--' + extension : '')} aria-hidden="true">{extension ?? 'doc'}</span>
          <div className="praxis-docs-text">
            <strong>{item.name}</strong>
            <p>
              <span className={'praxis-docs-tag' + (!item.readOnly && item.status !== 'archive' ? ' praxis-docs-tag--' + item.status : '')}>{item.readOnly ? 'Google Drive · Somente leitura' : statuses[item.status]}</span>
              <span>{item.readOnly ? '' : categories[item.category] + ' · '}{new Date(item.created).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })} · {Math.ceil(item.size / 1024)} KB</span>
            </p>
          </div>
          <div className="praxis-docs-tools">
            <a href={base + '/' + item.id} download={item.name} aria-label={'Baixar ' + item.name} title="Baixar"><Icon path={icons.download} /></a>
            {writer && !item.readOnly && <button type="button" disabled={busy} aria-label={'Remover ' + item.name} title="Remover" aria-expanded={removing === item.id} onClick={() => setRemoving(removing === item.id ? null : item.id)}><Icon path={icons.remove} /></button>}
          </div>
          {writer && !item.readOnly && removing === item.id && <div className="praxis-docs-confirm">
            <span>Remover este documento?</span>
            <button className="praxis-button praxis-docs-danger" type="button" disabled={busy} onClick={() => void remove(item.id)}>Confirmar remoção</button>
            <button className="praxis-button" type="button" disabled={busy} onClick={() => setRemoving(null)}>Cancelar</button>
          </div>}
        </li>;
      })}
    </ul>}
    {cursor && <button className="praxis-button" type="button" disabled={busy} onClick={() => void loadMore()}>Carregar mais</button>}
    <div className="praxis-actions"><a href="?view=applications" className="praxis-button">Abrir candidaturas</a></div>
  </div>;
}
