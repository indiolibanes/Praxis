import { zipSync, strToU8 } from 'fflate';

const limit = 5 * 1024 * 1024;
const invalid = 'Confira os campos preenchidos ou o formato do arquivo.';
const wrong = 'Selecione um arquivo PDF ou DOCX.';
const manual = 'Currículo salvo. Você pode informar as competências abaixo.';
const found = 'Currículo salvo. Confira as sugestões extraídas.';

// All PDF objects and offsets are ASCII. Padding precedes the cross-reference table.
export function pdf(pages, size = 0, encrypted = false) {
  const ids = pages.map((_, i) => 4 + 2 * i);
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + ids.map(id => id + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (const [i, text] of pages.entries()) {
    const stream = 'BT /F1 12 Tf 72 720 Td (' + text + ') Tj ET';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ' + (ids[i] + 1) +
      ' 0 R /Resources << /Font << /F1 3 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  }
  if (encrypted) objects.push('<< /Filter /Standard /V 1 /R 2 /O <' + '00'.repeat(32) + '> /U <' + '00'.repeat(32) + '> /P -4 >>');
  let body = '%PDF-1.4\n';
  const offsets = objects.map((value, i) => {
    const start = body.length;
    body += (i + 1) + ' 0 obj\n' + value + '\nendobj\n';
    return String(start).padStart(10, '0') + ' 00000 n \n';
  });
  const count = objects.length + 1;
  const footer = 'xref\n0 ' + count + '\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size ' + count + (encrypted ? ' /Encrypt ' + objects.length + ' 0 R /ID [<0123><0123>]' : '') + ' /Root 1 0 R >>\nstartxref\n';
  const end = '\n%%EOF\n';
  if (size) body = body.padEnd(size - footer.length - String(size).length - end.length);
  return Buffer.from(body + footer + body.length + end);
}

export function word(text, prefix = '', member = 'word/document.xml') {
  const xml = typeof text === 'string' ? strToU8(prefix + '<w:document xmlns:w="urn:test"><w:t>' +
    text + '</w:t></w:document>') : text;
  return Buffer.from(zipSync({ [member]: xml }, { mtime: new Date(2020, 0, 1) }));
}

export const uploads = [
  ['empty', '', null, 0, 'Selecione um currículo.'],
  ['large', 'large.pdf', () => Buffer.alloc(limit + 1), 0, 'O currículo deve ter até 5 MB.'],
  ['order', 'large.txt', () => Buffer.alloc(limit + 1), 0, 'O currículo deve ter até 5 MB.'],
  ...['x.txt', 'x.doc', 'plain'].map(name => [name, name, () => Buffer.from('test'), 0, wrong]),
  ['magic', 'x.pdf', () => Buffer.from('test'), 400, invalid],
  ['longpdf', 'x'.repeat(137) + '.pdf', () => pdf(['SEP']), 400, invalid],
  ['longword', 'x'.repeat(136) + '.docx', () => word('SEP'), 400, invalid],
  ['notzip', 'x.docx', () => Buffer.from('test'), 400, invalid],
  ['missing', 'x.docx', () => word('SEP', '', 'word/other.xml'), 400, invalid],
  ['bigxml', 'x.docx', () => word('a'.repeat(4000001)), 400, invalid],
  ['unavailable', 'x.docx', () => word('SEP'), 503, 'O serviço está temporariamente indisponível.'],
  ['limit', 'até 5.PDF', () => pdf(['NR-10'], limit), 200, found, 'NR-10'],
  ['plainpdf', 'x.pdf', () => pdf(['sample']), 200, manual],
  ['encrypted', 'x.pdf', () => pdf(['SEP'], 0, true), 200, manual],
  ['pages', 'x.pdf', () => pdf([...Array(12).fill('sample'), 'SEP']), 200, manual],
  ['characters', 'x.pdf', () => pdf(['x'.repeat(12001) + ' SEP']), 200, manual],
  ['catalog', 'ação.DOCX', () => word('montagem de painéis, automação industrial, energia solar, instalações elétricas, manutenção industrial, comandos elétricos, SEP, nr35, NR 10'), 200, found,
    'NR-10, NR-35, SEP, Comandos elétricos, Manutenção industrial, Instalações elétricas, Energia solar, Automação industrial, Montagem de painéis'],
  ['doctype', 'x.docx', () => word('SEP', '<!DOCTYPE doc>'), 200, manual],
  ['entity', 'x.docx', () => word('SEP', '<!ENTITY test "a">'), 200, manual],
  ['encoding', 'x.docx', () => word(Buffer.from('<t>SEP #</t>').map(c => c === 35 ? 255 : c)), 200, manual],
  ['wordcap', 'x.docx', () => word('x'.repeat(100001) + ' SEP'), 200, manual],
];
