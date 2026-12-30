import { strToU8, zipSync } from 'fflate';
import { readResume } from '../web/praxis/radar-api.mjs';
import type { Database } from '../src/persistence-types';
import type { DocumentsEnvironment, documentsApi } from '../web/praxis/documents-api.mjs';

export type DocumentToolEnvironment = DocumentsEnvironment & { PRAXIS_MCP_DOCUMENTS?: string; PRAXIS_MCP_ENVIRONMENT?: string; PRAXIS_APPLICATIONS_DB?: Database };
export const documentWrite = 'praxis:documents:write';
export const archiveToolName = 'praxis_archive_document';
const maxBytes = 5 * 1024 * 1024;
const maxBase64 = Math.ceil(maxBytes / 3) * 4;
export const documentRequestLimit = maxBase64 + 16 * 1024;
const fields = ['name', 'category', 'status', 'content_base64', 'sha256', 'confirmed'];
const categories = ['resume', 'cover-letter', 'other'];
const statuses = ['draft', 'sent', 'archive'];

export const archiveDefinition = {
  name: archiveToolName,
  description: 'Archive one original PDF or DOCX in the private Praxis Google Drive archive after explicit owner confirmation. Only use the actual file bytes supplied by the owner or generated for them, never a link, reference, or reconstructed file. Compute the SHA-256 from the original bytes. This does not submit an application. A successful response contains a document receipt, not the file. Do not automatically retry after an ambiguous failure; inspect the Documents view first.',
  inputSchema: { type: 'object' as const, additionalProperties: false, required: fields, properties: {
    name: { type: 'string', minLength: 1, maxLength: 140 },
    category: { type: 'string', enum: categories },
    status: { type: 'string', enum: statuses },
    content_base64: { type: 'string', minLength: 4, maxLength: maxBase64 },
    sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    confirmed: { type: 'boolean', const: true },
  } },
  outputSchema: { type: 'object' as const },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
};
export function archiveEnabled(env: DocumentToolEnvironment, role: unknown) {
  return role === 'owner' && env.PRAXIS_MCP_ENVIRONMENT === 'production' && Boolean(env.PRAXIS_APPLICATIONS_DB) && env.PRAXIS_MCP_DOCUMENTS === 'true' && env.PRAXIS_DOCUMENTS_BACKEND === 'drive' &&
    /^[A-Za-z0-9_-]{1,200}$/.test(env.PRAXIS_DRIVE_FOLDER_ID ?? '') &&
    Boolean(env.PRAXIS_DRIVE_CLIENT_ID && env.PRAXIS_DRIVE_CLIENT_SECRET && env.PRAXIS_DRIVE_REFRESH_TOKEN);
}
export function isLargeArchiveRequest(body: string) {
  try {
    const message = JSON.parse(body);
    return message?.jsonrpc === '2.0' && message.method === 'tools/call' &&
      (typeof message.id === 'string' || typeof message.id === 'number') && message.params?.name === archiveToolName;
  } catch { return false; }
}
const fail = (error: string) => ({ error });

export async function archiveDocument(env: DocumentToolEnvironment, identity: { account: string | null; role: string }, input: unknown,
  api?: typeof documentsApi): Promise<Record<string, unknown>> {
  if (!archiveEnabled(env, identity.role) || !/^acct_[A-Za-z0-9_-]{1,120}$/.test(identity.account ?? '')) return fail('document_archive_unavailable');
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== fields.length ||
    !Object.keys(input).every(key => fields.includes(key))) return fail('invalid_document');
  const { name, category, status, content_base64, sha256, confirmed } = input as Record<string, unknown>;
  if (confirmed !== true || typeof name !== 'string' || !name || name.length > 140 || /[\u0000-\u001f\u007f/\\]/.test(name) ||
      typeof category !== 'string' || !categories.includes(category) || typeof status !== 'string' || !statuses.includes(status) ||
      typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) ||
      typeof content_base64 !== 'string' || !content_base64 || content_base64.length > maxBase64 ||
      content_base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content_base64)) return fail('invalid_document');
  const mime = /\.pdf$/i.test(name) ? 'application/pdf' : /\.docx$/i.test(name)
    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : null;
  if (!mime) return fail('invalid_document');
  try {
    const decoded = atob(content_base64);
    if (decoded.length > maxBytes) return fail('document_too_large');
    if (btoa(decoded) !== content_base64) return fail('invalid_document');
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
    if (digest !== sha256) return fail('checksum_mismatch');
    const request = new Request('https://praxis.indiolibanes.dev/api/praxis/v1/documents', {
      method: 'POST', headers: { 'Content-Type': mime, 'X-Praxis-Filename': encodeURIComponent(name),
        'X-Praxis-Category': category, 'X-Praxis-Status': status }, body: bytes,
    });
    // Validate the original before any Drive call, using the same checks as Pages.
    try { await readResume(request.clone()); }
    catch { return fail('invalid_document'); }
    const quota = await env.PRAXIS_APPLICATIONS_DB!.prepare<{requests: number}>(`INSERT INTO praxis_rate_limits(principal,minute,requests)
      VALUES(?,?,1) ON CONFLICT(principal) DO UPDATE SET requests=CASE WHEN minute=excluded.minute THEN requests+1 ELSE 1 END,
      minute=excluded.minute RETURNING requests`).bind('praxis-mcp-documents:' + identity.account, Math.floor(Date.now() / 60000)).first();
    if (!quota || quota.requests > 10) return fail('rate_limited');
    const handler = api ?? (await import('../web/praxis/documents-api.mjs')).documentsApi;
    const response = await handler(request, env, identity, 'documents');
    if (response.status === 400) return fail('invalid_document');
    if (response.status === 413) return fail('document_too_large');
    if (response.status !== 201) return fail('document_archive_unavailable');
    const { item } = await response.json();
    if (!item || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(item.id ?? '') ||
      item.name !== name || item.category !== category || item.status !== status || item.size !== bytes.length ||
      typeof item.created !== 'string' || !Number.isFinite(Date.parse(item.created))) return fail('document_archive_unavailable');
    return { item: { id: item.id, name, category, status, size: bytes.length, created: item.created }, sha256: digest };
  } catch { return fail('document_archive_unavailable'); }
}

export const textToolName = 'praxis_save_resume';
export const textDefinition = {
  name: textToolName,
  description: 'Save a tailored resume or cover letter to the private Praxis Google Drive archive from its text, after explicit owner confirmation. Praxis builds the DOCX. Use "# " for the name, "## " for section headings, "- " for bullets and blank lines between blocks. Send only facts the owner supplied. This does not submit an application. Do not automatically retry after an ambiguous failure; inspect the Documents view first.',
  inputSchema: { type: 'object' as const, additionalProperties: false, required: ['title', 'category', 'text', 'confirmed'], properties: {
    title: { type: 'string', minLength: 1, maxLength: 130 },
    category: { type: 'string', enum: ['resume', 'cover-letter'] },
    text: { type: 'string', minLength: 1, maxLength: 40000 },
    confirmed: { type: 'boolean', const: true },
  } },
  outputSchema: { type: 'object' as const },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
};

const xml = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function resumeDocx(text: string): Uint8Array {
  const body = text.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const [, mark = '', content = ''] = /^(#{1,3} |[-*] )?(.*)$/.exec(line.trim())!;
    const size = mark === '# ' ? 36 : mark.startsWith('##') ? 26 : 21;
    const bullet = mark === '- ' || mark === '* ';
    const run = `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${mark.startsWith('#') ? '<w:b/>' : ''}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xml((bullet ? '• ' : '') + content.replace(/\*\*/g, ''))}</w:t></w:r>`;
    return `<w:p><w:pPr>${mark.startsWith('#') ? '<w:keepNext/>' : ''}<w:spacing w:before="${mark.startsWith('##') ? 220 : 0}" w:after="80"/>${bullet ? '<w:ind w:left="360" w:hanging="220"/>' : ''}</w:pPr>${run}</w:p>`;
  }).join('');
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
  return zipSync({
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${type}"/></Types>`),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`),
  });
}

export async function saveResumeText(env: DocumentToolEnvironment, identity: { account: string | null; role: string }, input: unknown,
  api?: typeof documentsApi): Promise<Record<string, unknown>> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 4) return fail('invalid_document');
  const { title, category, text, confirmed } = input as Record<string, unknown>;
  if (confirmed !== true || typeof title !== 'string' || !title.trim() || title.length > 130 ||
      (category !== 'resume' && category !== 'cover-letter') ||
      typeof text !== 'string' || !text.trim() || text.length > 40000) return fail('invalid_document');
  const bytes = resumeDocx(text);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))), n => n.toString(16).padStart(2, '0')).join('');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return archiveDocument(env, identity, { name: title.trim() + '.docx', category, status: 'draft',
    content_base64: btoa(binary), sha256: digest, confirmed }, api);
}

export const listToolName = 'praxis_list_documents';
export const listDefinition = {
  name: listToolName,
  description: 'List the documents stored in the private Praxis Google Drive archive: id, name, category, status, size and upload date. Returns metadata only, never file contents. Use it to confirm an upload or to check before retrying one. Filters apply to the returned page; when cursor is not null there are more documents.',
  inputSchema: { type: 'object' as const, additionalProperties: false, properties: {
    category: { type: 'string', enum: categories },
    status: { type: 'string', enum: statuses },
    cursor: { type: 'string', minLength: 1, maxLength: 4096 },
  } },
  outputSchema: { type: 'object' as const },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

export async function listDocuments(env: DocumentToolEnvironment, identity: { account: string | null; role: string }, input: unknown,
  api?: typeof documentsApi): Promise<Record<string, unknown>> {
  if (!archiveEnabled(env, identity.role) || !/^acct_[A-Za-z0-9_-]{1,120}$/.test(identity.account ?? '')) return fail('document_archive_unavailable');
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).every(key => ['category', 'status', 'cursor'].includes(key))) return fail('invalid_request');
  const { category, status, cursor } = input as Record<string, unknown>;
  if ((category !== undefined && (typeof category !== 'string' || !categories.includes(category))) ||
      (status !== undefined && (typeof status !== 'string' || !statuses.includes(status))) ||
      (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 4096))) return fail('invalid_request');
  try {
    const url = new URL('https://praxis.indiolibanes.dev/api/praxis/v1/documents');
    if (typeof cursor === 'string') url.searchParams.set('cursor', cursor);
    const handler = api ?? (await import('../web/praxis/documents-api.mjs')).documentsApi;
    const response = await handler(new Request(url), env, identity, 'documents');
    if (response.status !== 200) return fail('document_archive_unavailable');
    const page = await response.json() as { items?: Record<string, unknown>[]; cursor?: unknown };
    if (!Array.isArray(page.items)) return fail('document_archive_unavailable');
    const items = page.items
      .filter(item => (!category || item.category === category) && (!status || item.status === status))
      .map(item => ({ id: item.id, name: item.name, category: item.category, status: item.status, size: item.size, created: item.created }));
    return { items, cursor: typeof page.cursor === 'string' ? page.cursor : null };
  } catch { return fail('document_archive_unavailable'); }
}
