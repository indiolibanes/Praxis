// "Abrir com o Gemini": everything happens in the browser. No file or text is
// sent to Praxis; the package goes to the clipboard or to a download.
import { button, feedback, field } from './praxis-editor.js';
import {
  MAX_FILE_BYTES, blocked, buildPackage, destinations, looksBinary, templates,
} from './praxis-handoff-core.js';

function add(parent, tag, value, className) {
  const element = document.createElement(tag);
  if (value != null) element.textContent = value;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

async function readFiles(list) {
  const files = [];
  const skipped = [];
  for (const file of list) {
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

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function download(text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'praxis-pacote-' + new Date().toISOString().slice(0, 10) + '.md';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function handoff(results) {
  add(results, 'h2', 'Abrir com o Gemini', 'praxis-heading');
  add(results, 'p', 'Transforme arquivos, código ou um pedido num pacote único, pronto para colar no Gemini, no Claude ou no ChatGPT.');
  add(results, 'p', 'Tudo acontece neste aparelho: nada é enviado à Praxis. Chaves, senhas e arquivos de credenciais são removidos antes da cópia.', 'control-hint');

  const panel = add(results, 'div', null, 'praxis-form praxis-handoff');
  const label = add(panel, 'label', 'Tipo de pedido');
  const choice = add(label, 'select');
  for (const [value, item] of Object.entries(templates)) add(choice, 'option', item.label).value = value;
  choice.value = 'review';
  const request = field(panel, 'O que você precisa', 'textarea', '', 20000);
  request.rows = 4;
  request.placeholder = 'Ex.: por que este teste falha só no celular?';

  const fileLabel = add(panel, 'label', 'Arquivos (opcional)');
  const picker = add(fileLabel, 'input');
  picker.type = 'file';
  picker.multiple = true;
  const folderLabel = add(panel, 'label', 'Ou uma pasta inteira (opcional)');
  const folder = add(folderLabel, 'input');
  folder.type = 'file';
  folder.setAttribute('webkitdirectory', '');

  const summary = feedback(panel);
  const preview = add(panel, 'details', null, 'praxis-handoff__preview');
  add(preview, 'summary', 'Ver o pacote');
  const output = add(preview, 'pre');
  preview.hidden = true;

  const bar = add(panel, 'div', null, 'praxis-actions');
  const primary = button(bar, 'Copiar e abrir o Gemini');
  primary.classList.add('praxis-button--primary');
  const others = Object.entries(destinations).filter(([key]) => key !== 'gemini')
    .map(([key, item]) => [key, button(bar, 'Copiar e abrir o ' + item.label)]);
  const save = button(bar, 'Baixar .md');

  let picked = { files: [], skipped: [] };
  let reading = Promise.resolve();
  function build() {
    const { files, skipped } = picked;
    const item = buildPackage({ request: request.value, template: choice.value, files, skipped });
    const lines = [files.length + (files.length === 1 ? ' arquivo' : ' arquivos'), '≈ ' + item.tokens.toLocaleString('pt-BR') + ' tokens'];
    if (item.redactions) lines.push(item.redactions + (item.redactions === 1 ? ' segredo removido' : ' segredos removidos'));
    if (skipped.length) lines.push(skipped.length + ' fora do pacote');
    summary.textContent = lines.join(' · ') + (item.tooLarge ? '. Grande demais para um envio; divida em partes.' : '');
    output.textContent = item.text.length > 6000 ? item.text.slice(0, 6000) + '\n…' : item.text;
    preview.hidden = !request.value.trim() && !files.length;
    return item;
  }
  function pick() {
    summary.textContent = 'Lendo arquivos…';
    for (const element of bar.querySelectorAll('button')) element.disabled = true;
    reading = readFiles([...picker.files, ...folder.files])
      .then(result => { picked = result; build(); })
      .catch(() => { summary.textContent = 'Não foi possível ler os arquivos escolhidos.'; })
      .finally(() => { for (const element of bar.querySelectorAll('button')) element.disabled = false; });
  }

  // Synchronous on click: browsers only allow pop-ups and clipboard writes
  // during the user's gesture.
  function send(key) {
    const item = build();
    if (!request.value.trim() && !picked.files.length) {
      summary.textContent = 'Escreva o pedido ou escolha ao menos um arquivo.';
      return;
    }
    if (item.tooLarge) return;
    const copying = copy(item.text);
    const tab = window.open(destinations[key].url, '_blank', 'noopener');
    copying.then(copied => {
      summary.textContent += copied
        ? '. Pacote copiado: cole no ' + destinations[key].label + '.'
        : '. Não foi possível copiar; use “Baixar .md” e anexe o arquivo.';
      if (!tab && copied) summary.textContent += ' Abra o ' + destinations[key].label + ' manualmente.';
    });
  }

  picker.addEventListener('change', pick);
  folder.addEventListener('change', pick);
  choice.addEventListener('change', build);
  request.addEventListener('input', build);
  primary.addEventListener('click', () => send('gemini'));
  for (const [key, element] of others) element.addEventListener('click', () => send(key));
  save.addEventListener('click', async () => {
    await reading;
    const item = build();
    if (item.text.trim()) download(item.text);
  });
}
