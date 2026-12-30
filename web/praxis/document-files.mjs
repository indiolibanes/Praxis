// What the private archive accepts and where each file belongs. Shared by the
// Pages API, the Drive adapter, the mirror and the MCP Worker.
export const maxDocumentBytes = 30_000_000;

const types = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm',
  zip: 'application/zip',
};
const groups = [
  ['Imagens', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'avif', 'bmp', 'tiff']],
  ['Áudio e vídeo', ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'mp4', 'webm', 'mov', 'mkv']],
  ['Compactados', ['zip', '7z', 'rar', 'tar', 'gz', 'tgz']],
  ['Planilhas', ['xlsx', 'xls', 'ods', 'csv']],
  ['Apresentações', ['pptx', 'ppt', 'odp']],
  ['Textos', ['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'md']],
];
const extensionOf = name => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
export const documentType = name => types[extensionOf(name)] ?? 'application/octet-stream';

export function documentFolder(category, name) {
  const group = groups.find(([, extensions]) => extensions.includes(extensionOf(name)))?.[0];
  if (group === 'Textos' && category === 'resume') return 'Currículos';
  if (group === 'Textos' && category === 'cover-letter') return 'Cartas';
  return group ?? 'Outros';
}

export const validDocumentName = name => typeof name === 'string' && name.length > 0 && name.length <= 140 &&
  name !== '.' && name !== '..' && !/[\u0000-\u001f\u007f/\\]/.test(name);

export async function readDocument(request) {
  const name = decodeURIComponent(request.headers.get('X-Praxis-Filename') || '');
  if (!validDocumentName(name) || !request.body) throw new TypeError('Invalid document');
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxDocumentBytes) {
      // The Access verifier clones the request. Canceling one branch can wait on the other.
      void reader.cancel().catch(() => {});
      throw new RangeError('Document too large');
    }
    parts.push(value);
  }
  if (!size) throw new TypeError('Empty document');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  // A file that claims to be a PDF or DOCX must at least carry its signature.
  const magic = { pdf: '%PDF-', docx: 'PK' }[extensionOf(name)];
  if (magic && new TextDecoder().decode(bytes.slice(0, magic.length)) !== magic) throw new TypeError('Invalid document');
  return { bytes, name, type: documentType(name) };
}
