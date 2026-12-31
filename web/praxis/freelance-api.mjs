import { feedBody, feedJson } from '../../src/feed-http.mjs';
import { importFreelance, listFreelance, prepareFreelanceDay, changeFreelance } from './freelance-queue.mjs';
import { driveDocumentsBucket } from './documents-drive.mjs';

const validResumeId = /^(?:[a-f0-9-]{36}|drive-[A-Za-z0-9_-]{1,200})$/;

// Verify the selected document again through the authorized owner Drive adapter.
// The content is extracted only in the browser; the queue stores the reference.
async function driveResume(env, account, id) {
  if (typeof id !== 'string' || !validResumeId.test(id)) throw new TypeError('Invalid document');
  if (env.PRAXIS_DOCUMENTS_BACKEND !== 'drive' || env.PRAXIS_DRIVE_MIRROR !== 'true') return null;
  const bucket = await driveDocumentsBucket(env, account);
  const stored = await bucket.get('documents/' + account + '/' + id);
  if (!stored) return null;
  await stored.body?.cancel();
  const meta = stored.customMetadata;
  if (!meta || !/\.(pdf|docx)$/i.test(meta.name) || (!stored.readOnly && meta.category !== 'resume') ||
      stored.size <= 0 || stored.size > 30_000_000) return null;
  return { id, name: meta.name };
}

export async function freelanceApi(request, env, identity, path, lookupResume = driveResume) {
  if (identity?.role !== 'owner' || !/^acct_[A-Za-z0-9_-]{1,120}$/.test(identity.account || '')) return feedJson({ error: 'account_required' }, 403);
  if (!env.PRAXIS_DB || env.PRAXIS_FREELANCE_QUEUE_ENABLED !== 'true' || env.PRAXIS_OPPORTUNITIES_OWNER_WRITE !== 'true') return feedJson({ error: 'service_unavailable' }, 503);
  const db = env.PRAXIS_DB, account = identity.account;
  try {
    if (path === 'freelance' && request.method === 'GET') return feedJson(await listFreelance(db, account));
    if (request.method !== 'POST') return feedJson({ error: 'not_found' }, 404);
    const body = await feedBody(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new TypeError('Invalid request');
    if (path === 'freelance/intake') {
      const result = await importFreelance(db, account, body);
      await prepareFreelanceDay(db, account);
      return feedJson(result, result.created ? 201 : 200);
    }
    if (path === 'freelance/day') {
      await prepareFreelanceDay(db, account);
      return feedJson(await listFreelance(db, account));
    }
    if (path === 'freelance/decision') {
      const resume = body.action === 'prepare' ? await lookupResume(env, account, body.resume_id) : null;
      if (body.action === 'prepare' && !resume) return feedJson({ error: 'resume_unavailable' }, 409);
      return await changeFreelance(db, account, body, resume) ? feedJson({ saved: true }) : feedJson({ error: 'stale_revision' }, 409);
    }
    return feedJson({ error: 'not_found' }, 404);
  } catch (error) {
    return feedJson({ error: error instanceof TypeError ? 'invalid_freelance' : 'service_unavailable' }, error instanceof TypeError ? 400 : 503);
  }
}
