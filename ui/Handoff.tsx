import { useLayoutEffect, useRef, useState } from 'react';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { MAX_FILE_BYTES, blocked, buildPackage, destinations, looksBinary, templates } from '../shared/praxis-handoff-core.mjs';

type Template = keyof typeof templates;
type Destination = keyof typeof destinations;
type Picked = {
  files: { name: string; text: string }[];
  skipped: { name: string; reason: string }[];
};

async function readFiles(selected: File[]): Promise<Picked> {
  const files: Picked['files'] = [];
  const skipped: Picked['skipped'] = [];
  for (const file of selected) {
    const name = file.webkitRelativePath || file.name;
    if (blocked(name)) { skipped.push({ name, reason: 'arquivo de credenciais, nunca incluído' }); continue; }
    if (file.size > MAX_FILE_BYTES) { skipped.push({ name, reason: 'maior que 2 MB; anexe direto no chat' }); continue; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (looksBinary(bytes)) { skipped.push({ name, reason: 'imagem ou binário; anexe direto no chat' }); continue; }
    files.push({ name, text: new TextDecoder().decode(bytes) });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { files, skipped };
}

function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'praxis-pacote-' + new Date().toISOString().slice(0, 10) + '.md';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Handoff({ section }: { section: HTMLElement }) {
  const [template, setTemplate] = useState<Template>('review');
  const [request, setRequest] = useState('');
  const [picked, setPicked] = useState<Picked>({ files: [], skipped: [] });
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState('');
  const [touched, setTouched] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  useLayoutEffect(() => { settle(section); }, [section]);

  const bundle = buildPackage({ request, template, ...picked });
  const lines = [picked.files.length + (picked.files.length === 1 ? ' arquivo' : ' arquivos'), '≈ ' + bundle.tokens.toLocaleString('pt-BR') + ' tokens'];
  if (bundle.redactions) lines.push(bundle.redactions + (bundle.redactions === 1 ? ' segredo removido' : ' segredos removidos'));
  if (picked.skipped.length) lines.push(picked.skipped.length + ' fora do pacote');
  const summary = lines.join(' · ') + (bundle.tooLarge ? '. Grande demais para um envio; divida em partes.' : '');

  function changed() {
    setNotice('');
    setTouched(true);
  }

  async function selectFiles() {
    const run = ++version.current;
    changed();
    setReading(true);
    try {
      const files = [...(file.current?.files ?? []), ...(folder.current?.files ?? [])];
      const result = await readFiles(files);
      if (run === version.current) setPicked(result);
    } catch {
      if (run === version.current) setNotice('Não foi possível ler os arquivos escolhidos.');
    } finally {
      if (run === version.current) setReading(false);
    }
  }

  function copyAndOpen(key: Destination) {
    changed();
    if (!request.trim() && !picked.files.length) {
      setNotice('Escreva o pedido ou escolha ao menos um arquivo.');
      return;
    }
    if (bundle.tooLarge) return;
    const destination = destinations[key];
    const copy = navigator.clipboard?.writeText(bundle.text) ?? Promise.reject(new Error('Clipboard unavailable'));
    const tab = window.open(destination.url, '_blank', 'noopener');
    void copy.then(
      () => setNotice(summary + '. Pacote copiado: cole no ' + destination.label + '.' + (!tab ? ' Abra o ' + destination.label + ' manualmente.' : '')),
      () => setNotice(summary + '. Não foi possível copiar; use “Baixar .md” e anexe o arquivo.'),
    );
  }

  return <>
    <h2 className="praxis-heading">Abrir com o Gemini</h2>
    <p>Transforme arquivos, código ou um pedido num pacote único, pronto para colar no Gemini, no Claude ou no ChatGPT.</p>
    <p className="control-hint">Tudo acontece neste aparelho: nada é enviado à Praxis. Chaves, senhas e arquivos de credenciais são removidos antes da cópia.</p>
    <div className="praxis-form praxis-handoff">
      <label>Tipo de pedido<select value={template} onChange={event => { setTemplate(event.currentTarget.value as Template); changed(); }}>
        {Object.entries(templates).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
      </select></label>
      <label>O que você precisa<textarea rows={4} maxLength={20000} placeholder="Ex.: por que este teste falha só no celular?"
        value={request} onChange={event => { setRequest(event.currentTarget.value); changed(); }} /></label>
      <label>Arquivos (opcional)<input ref={file} type="file" multiple onChange={() => void selectFiles()} /></label>
      <label>Ou uma pasta inteira (opcional)<input ref={folder} type="file" webkitdirectory="" onChange={() => void selectFiles()} /></label>
      <p className="praxis-feedback" role="status">{reading ? 'Lendo arquivos…' : notice || (touched ? summary : '')}</p>
      <details className="praxis-handoff__preview" hidden={!request.trim() && !picked.files.length}>
        <summary>Ver o pacote</summary><pre>{bundle.text.length > 6000 ? bundle.text.slice(0, 6000) + '\n…' : bundle.text}</pre>
      </details>
      <div className="praxis-actions">
        <button type="button" className="praxis-button praxis-button--primary" disabled={reading} onClick={() => copyAndOpen('gemini')}>Copiar e abrir o Gemini</button>
        {Object.entries(destinations).filter(([key]) => key !== 'gemini').map(([key, item]) =>
          <button type="button" key={key} className="praxis-button" disabled={reading}
            onClick={() => copyAndOpen(key as Destination)}>{'Copiar e abrir o ' + item.label}</button>)}
        <button type="button" className="praxis-button" disabled={reading} onClick={() => { changed(); if (bundle.text.trim()) download(bundle.text); }}>Baixar .md</button>
      </div>
    </div>
  </>;
}
