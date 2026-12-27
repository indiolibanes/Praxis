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
