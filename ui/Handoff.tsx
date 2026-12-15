import { useLayoutEffect, useRef, useState } from 'react';
import { bridgeKey } from './limits-bridge';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { MAX_FILE_BYTES, MAX_PACKAGE_CHARS, blocked, buildPackage, destinations, looksBinary, redact, templates } from '../shared/praxis-handoff-core.mjs';

type Template = keyof typeof templates;
type Destination = keyof typeof destinations;
type Picked = {
  files: { name: string; text: string }[];
  skipped: { name: string; reason: string }[];
};

// The JavaScript defaults infer never[] for optional arrays in TypeScript.
const assemble = buildPackage as unknown as (input: Picked & { request: string; template: Template }) => ReturnType<typeof buildPackage>;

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
  document.body.append(link);
  link.click();
  link.remove();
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
  const pending = useRef(false);
  const latestCopy = useRef(0);
  useLayoutEffect(() => { settle(section); }, [section]);
  useLayoutEffect(() => { folder.current!.setAttribute('webkitdirectory', ''); }, []);

  // The core redacts the request and each file's text, but lists file names as they are. Names are redacted here,
  // before assembly: running the redactor again over the finished package would let a pattern match across parts,
  // so a key header in one file and a footer in the next swallowed everything between them (audit finding S5-01).
  function build() {
    let names = 0;
    const safe = <T extends { name: string }>(entry: T): T => {
      const clean = redact(entry.name);
      names += clean.count;
      return clean.count ? { ...entry, name: clean.text } : entry;
    };
    const item = assemble({ request, template, files: picked.files.map(safe), skipped: picked.skipped.map(safe) });
    return names ? { ...item, redactions: item.redactions + names } : item;
  }
  const bundle = touched ? build() : null;
  const lines = [picked.files.length + (picked.files.length === 1 ? ' arquivo' : ' arquivos'), '≈ ' + (bundle?.tokens ?? 0).toLocaleString('pt-BR') + ' tokens'];
  if (bundle?.redactions) lines.push(bundle.redactions + (bundle.redactions === 1 ? ' segredo removido' : ' segredos removidos'));
  if (picked.skipped.length) lines.push(picked.skipped.length + ' fora do pacote');
  const summary = lines.join(' · ') + (bundle?.tooLarge ? '. Grande demais para um envio; divida em partes.' : '');

  function changed() {
    setNotice('');
    setTouched(true);
  }

  async function selectFiles() {
    const run = ++version.current;
    changed();
    pending.current = true;
    setReading(true);
    try {
      const files = [...(file.current?.files ?? []), ...(folder.current?.files ?? [])];
      const result = await readFiles(files);
      if (run === version.current) setPicked(result);
    } catch {
      if (run === version.current) setNotice('Não foi possível ler os arquivos escolhidos.');
    } finally {
      if (run === version.current) {
        pending.current = false;
        setReading(false);
      }
    }
  }

  function copyAndOpen(key: Destination) {
    if (pending.current) return;
    changed();
    if (!request.trim() && !picked.files.length) {
      setNotice('Escreva o pedido ou escolha ao menos um arquivo.');
      return;
    }
    const item = build();
    if (item.text.length > MAX_PACKAGE_CHARS) return;
    const destination = destinations[key];
    const attempt = ++latestCopy.current;
    const copy = copyPackage(item.text);
    const tab = window.open(destination.url, '_blank', 'noopener');
    void copy.then(
      () => {
        if (attempt === latestCopy.current) {
          try {
            sessionStorage.setItem(bridgeKey, JSON.stringify({
              at: Date.now(), provider: key, characters: item.text.length,
              bytes: new TextEncoder().encode(item.text).length, files: picked.files.length,
              skipped: picked.skipped.length, redactions: item.redactions,
            }));
          } catch { /* A blocked or full store must not change the copy result. */ }
        }
        setNotice(summary + '. Pacote copiado: cole no ' + destination.label + '.' + (!tab ? ' Abra o ' + destination.label + ' manualmente.' : ''));
      },
      () => setNotice(summary + '. Não foi possível copiar; use “Baixar .md” e anexe o arquivo.'),
    );
  }

  async function copyPackage(text: string) {
    await navigator.clipboard.writeText(text);
  }

  const preview = bundle?.text ?? '';
  return <>
    <h2 className="praxis-heading">Abrir com o Gemini</h2>
    <p>Transforme arquivos, código ou um pedido num pacote único, pronto para colar no Gemini, no Claude ou no ChatGPT.</p>
    <p className="control-hint">Tudo acontece neste aparelho: nada é enviado à Praxis. Chaves, senhas e arquivos de credenciais são removidos antes da cópia.</p>
    <div className="praxis-form praxis-handoff">
      <label>Tipo de pedido<select value={template} onChange={event => { setTemplate(event.currentTarget.value as Template); changed(); }}>
        {Object.entries(templates).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
      </select></label>
      <label>O que você precisa<textarea rows={4} maxLength={20000} placeholder="Ex.: por que este teste falha só no celular?"
        onChange={event => { setRequest(event.currentTarget.value); changed(); }} /></label>
      <label>Arquivos (opcional)<input ref={file} type="file" multiple onChange={() => void selectFiles()} /></label>
      <label>Ou uma pasta inteira (opcional)<input ref={folder} type="file" onChange={() => void selectFiles()} /></label>
      <p className="praxis-feedback" role="status">{reading ? 'Lendo arquivos…' : notice || (touched ? summary : '')}</p>
      <details className="praxis-handoff__preview" hidden={!request.trim() && !picked.files.length}>
        <summary>Ver o pacote</summary><pre>{preview.length > 6000 ? preview.slice(0, 6000) + '\n…' : preview}</pre>
      </details>
      <div className="praxis-actions">
        <button type="button" className="praxis-button praxis-button--primary" disabled={reading} onClick={() => copyAndOpen('gemini')}>Copiar e abrir o Gemini</button>
        {Object.entries(destinations).filter(([key]) => key !== 'gemini').map(([key, item]) =>
          <button type="button" key={key} className="praxis-button" disabled={reading}
            onClick={() => copyAndOpen(key as Destination)}>{'Copiar e abrir o ' + item.label}</button>)}
        <button type="button" className="praxis-button" disabled={reading} onClick={() => {
          if (pending.current) return;
          changed();
          const item = build();
          if (item.text.trim()) download(item.text);
        }}>Baixar .md</button>
      </div>
    </div>
  </>;
}
