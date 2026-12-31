import { unzipSync } from 'fflate';

async function readPdf(file: File) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc = '/assets/radar-pdf.mjs';
  const options = {
    data: new Uint8Array(await file.arrayBuffer()),
    stopAtErrors:true, useWasm:false, isEvalSupported:false, disableFontFace:true, enableXfa:false,
  };
  const task = getDocument(options);
  try {
    const document = await task.promise;
    const pages = [];
    for (let index = 1; index <= Math.min(document.numPages, 12); index++) {
      const page = await document.getPage(index);
      const content = await page.getTextContent();
      pages.push(content.items.map(item => 'str' in item ? item.str : '').join(' ').slice(0, 12_000));
    }
    return pages.join('\n');
  } finally {
    await task.destroy();
  }
}

async function readWord(file: File) {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: entry => entry.name === 'word/document.xml' && entry.originalSize <= 4_000_000,
  });
  if (!entries['word/document.xml']) return '';
  const xml = new TextDecoder('utf-8',{fatal:true}).decode(entries['word/document.xml']);
  if (/<!\s*(?:doctype|entity)\b/i.test(xml)) return '';
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.getElementsByTagNameNS('*','t'), node => node.textContent).join(' ').slice(0, 100_000);
}

export async function readResumeText(file: File) {
  if (file.size > 30_000_000 || !/\.(pdf|docx)$/i.test(file.name)) throw new TypeError('Unsupported résumé');
  return /\.pdf$/i.test(file.name) ? readPdf(file) : readWord(file);
}

export async function resumeSkills(file: File) {
  const text = (await readResumeText(file)).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const catalog: [RegExp, string][] = [
    [/\bnr[-\s]?10\b/, 'NR-10'], [/\bnr[-\s]?35\b/, 'NR-35'], [/\bsep\b/, 'SEP'],
    [/\bcomandos eletricos\b/, 'Comandos elétricos'], [/\bmanutencao industrial\b/, 'Manutenção industrial'],
    [/\binstalacoes eletricas\b/, 'Instalações elétricas'], [/\benergia solar\b/, 'Energia solar'],
    [/\bautomacao industrial\b/, 'Automação industrial'], [/\bmontagem de paineis\b/, 'Montagem de painéis'],
  ];
  return catalog.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
}
