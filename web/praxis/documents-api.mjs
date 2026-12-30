import { driveDocumentsBucket } from './documents-drive.mjs';
import { documentFolder, readDocument } from './document-files.mjs';
import { feedJson } from '../../src/feed-http.mjs';

const categories = new Set(['resume', 'cover-letter', 'other']);
const statuses = new Set(['draft', 'sent', 'archive']);
const validId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const mirrorId = /^drive-[A-Za-z0-9_-]{1,200}$/;

function record(object, prefix) {
  const id = object.key.slice(prefix.length);
  const meta = object.customMetadata;
  const readOnly = object.readOnly === true;
  if (!(readOnly ? mirrorId.test(id) : validId.test(id)) || !meta || !categories.has(meta.category) || !statuses.has(meta.status)) return null;
  return { id, name: meta.name, category: meta.category, status: meta.status,
    folder: documentFolder(meta.category, meta.name),
    size: object.size, created: object.uploaded.toISOString(), ...(readOnly ? { readOnly: true } : {}) };
}

export async function documentsApi(request, env, identity, path) {
  if (!identity || !['owner', 'member'].includes(identity.role) ||
      !/^acct_[a-zA-Z0-9_-]{1,120}$/.test(identity.account || '')) return feedJson({ error: 'account_required' }, 403);
  const prefix = 'documents/' + identity.account + '/';
  const id = path === 'documents' ? null : path.startsWith('documents/') ? path.slice(10) : '';
  const isDriveMirror = identity.role === 'owner' && env.PRAXIS_DOCUMENTS_BACKEND === 'drive' && env.PRAXIS_DRIVE_MIRROR === 'true';
  if (id !== null && !validId.test(id) && !(isDriveMirror && request.method === 'GET' && mirrorId.test(id))) return feedJson({ error: 'not_found' }, 404);
  try {
    const bucket = identity.role === 'owner' && env.PRAXIS_DOCUMENTS_BACKEND === 'drive'
      ? await driveDocumentsBucket(env, identity.account)
      : env.PRAXIS_RADAR_RESUMES;
    if (!bucket || typeof bucket.list !== 'function') return feedJson({ error: 'service_unavailable' }, 503);
    if (id === null && request.method === 'GET') {
      const cursor = new URL(request.url).searchParams.get('cursor');
      if (cursor && cursor.length > 4096) return feedJson({ error: 'invalid_document' }, 400);
      const page = await bucket.list({ prefix, limit: 100, include: ['customMetadata'], ...(cursor && { cursor }) });
      return feedJson({ items: page.objects.map(object => record(object, prefix)).filter(Boolean),
        cursor: page.truncated ? page.cursor : null, ...(page.mirror === true ? { mirror: true } : {}) });
    }
    if (id === null && request.method === 'POST') {
      const category = request.headers.get('X-Praxis-Category');
      const status = request.headers.get('X-Praxis-Status');
      if (!categories.has(category) || !statuses.has(status)) return feedJson({ error: 'invalid_document' }, 400);
      const { bytes, name, type } = await readDocument(request);
      const id = crypto.randomUUID();
      const object = await bucket.put(prefix + id, bytes, {
        customMetadata: { name, category, status }, httpMetadata: { contentType: type }
      });
      return feedJson({ item: record(object, prefix) }, 201);
    }
    if (id !== null && request.method === 'GET') {
      const stored = await bucket.get(prefix + id);
      if (!stored) return feedJson({ error: 'not_found' }, 404);
      const item = record(stored, prefix);
      if (!item) return feedJson({ error: 'not_found' }, 404);
      const name = encodeURIComponent(item.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16));
      return new Response(stored.body, { headers: {
        'Content-Disposition': "attachment; filename*=UTF-8''" + name,
        'Content-Type': 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      } });
    }
    if (id !== null && request.method === 'DELETE') {
      if (!await bucket.head(prefix + id)) return feedJson({ error: 'not_found' }, 404);
      await bucket.delete(prefix + id);
      return feedJson({ deleted: true });
    }
    return feedJson({ error: 'not_found' }, 404);
  } catch (error) {
    if (error instanceof RangeError) return feedJson({ error: 'document_too_large' }, 413);
    if (error instanceof TypeError || error instanceof URIError) return feedJson({ error: 'invalid_document' }, 400);
    return feedJson({ error: 'service_unavailable' }, 503);
  }
}

