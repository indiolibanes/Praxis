import test from 'node:test';
import assert from 'node:assert/strict';
import { documentsApi } from '../web/praxis/documents-api.mjs';

function bucket() {
  const objects = new Map();
  return {
    async list({ prefix }) { return { objects: [...objects.values()].filter(object => object.key.startsWith(prefix)), truncated: false }; },
    async put(key, bytes, metadata) {
      const object = { ...metadata, key, size: bytes.byteLength, uploaded: new Date(), body: bytes.slice() };
      objects.set(key, object); return object;
    },
    async get(key) { return objects.get(key); },
    async head(key) { return objects.get(key); },
    async delete(key) { objects.delete(key); },
  };
}
const owner = { account: 'acct_owner', role: 'owner' };
const member = { account: 'acct_example', role: 'member' };
const url = 'https://example.test/api/praxis/v1/';
const headers = { 'Content-Type': 'application/pdf', 'X-Praxis-Filename': 'example.pdf',
  'X-Praxis-Category': 'resume', 'X-Praxis-Status': 'sent' };
function request(path, method = 'GET', body) {
  return new Request(url + path, { method, ...(body && { body, headers }) });
}

test('private archive keeps multiple originals and enforces account isolation', async () => {
  const env = { PRAXIS_RADAR_RESUMES: bucket() };
  const bytes = '%PDF-1.7 synthetic';
  const create = () => documentsApi(request('documents', 'POST', bytes), env, owner, 'documents');
  const first = await create();
  assert.equal(first.status, 201);
  const { item } = await first.json();
  const second = await (await create()).json();
  assert.notEqual(item.id, second.item.id);
  assert.equal(item.status, 'sent');
  const list = await (await documentsApi(request('documents'), env, owner, 'documents')).json();
  assert.equal(list.items.length, 2);
  assert.deepEqual((await (await documentsApi(request('documents'), env, member, 'documents')).json()).items, []);
  const path = 'documents/' + item.id;
  assert.equal((await documentsApi(request(path), env, member, path)).status, 404);
  assert.equal((await documentsApi(request(path, 'DELETE'), env, member, path)).status, 404);
  const download = await documentsApi(request(path), env, owner, path);
  assert.equal(await download.text(), bytes);
  assert.match(download.headers.get('content-disposition'), /^attachment/);
  assert.match(download.headers.get('cache-control'), /no-store/);
  assert.equal((await documentsApi(request(path, 'DELETE'), env, owner, path)).status, 200);
  assert.equal((await documentsApi(request(path), env, owner, path)).status, 404);
});
test('archive fails closed and rejects invalid files and identifiers', async () => {
  const env = { PRAXIS_RADAR_RESUMES: bucket() };
  assert.equal((await documentsApi(request('documents'), {}, owner, 'documents')).status, 503);
  assert.equal((await documentsApi(request('documents'), env, null, 'documents')).status, 403);
  assert.equal((await documentsApi(request('documents'), env, { ...owner, role: 'reader' }, 'documents')).status, 403);
  assert.equal((await documentsApi(request('documents', 'POST', 'not a PDF'), env, owner, 'documents')).status, 400);
  assert.equal((await documentsApi(request('documents', 'POST', '%PDF-' + 'x'.repeat(30_000_000)), env, owner, 'documents')).status, 413);
  assert.equal((await documentsApi(request('documents'), env, owner, 'documents/../acct_example')).status, 404);
});


test('Drive opt-in is owner-only and never falls back to R2', async () => {
  const env = { PRAXIS_DOCUMENTS_BACKEND: 'drive', PRAXIS_RADAR_RESUMES: bucket() };
  assert.equal((await documentsApi(request('documents'), env, owner, 'documents')).status, 503);
  assert.equal((await documentsApi(request('documents', 'POST', '%PDF-1.7 synthetic'), env, member, 'documents')).status, 201);
  assert.equal((await (await documentsApi(request('documents'), env, member, 'documents')).json()).items.length, 1);
  assert.equal((await documentsApi(request('documents'), env, null, 'documents')).status, 403);
});


test('mirror IDs are owner GET only, and members never access the Drive reader', async () => {
  const env = { PRAXIS_DOCUMENTS_BACKEND: 'drive', PRAXIS_DRIVE_MIRROR: 'true', PRAXIS_RADAR_RESUMES: bucket() };
  const path = 'documents/drive-synthetic-file';
  assert.equal((await documentsApi(request(path, 'DELETE'), env, owner, path)).status, 404);
  assert.equal((await documentsApi(request(path), env, member, path)).status, 404);
  assert.equal((await documentsApi(request(path), { ...env, PRAXIS_DRIVE_MIRROR: 'false' }, owner, path)).status, 404);
  // Authorized shape reaches the unavailable Drive adapter instead of R2.
  assert.equal((await documentsApi(request(path), env, owner, path)).status, 503);
});

test('any file type is stored byte for byte and placed in its folder', async () => {
  const env = { PRAXIS_RADAR_RESUMES: bucket() };
  for (const [name, folder, category] of [['backup.zip', 'Compactados', 'resume'], ['photo.PNG', 'Imagens', 'other'],
    ['cv.pdf', 'Currículos', 'resume'], ['note.md', 'Cartas', 'cover-letter'], ['data.bin', 'Outros', 'other']]) {
    const upload = new Request(url + 'documents', { method: 'POST', body: '%PDF- synthetic ' + name,
      headers: { ...headers, 'X-Praxis-Filename': name, 'X-Praxis-Category': category } });
    const { item } = await (await documentsApi(upload, env, owner, 'documents')).json();
    assert.equal(item.folder, folder, name);
    const path = 'documents/' + item.id;
    const download = await documentsApi(request(path), env, owner, path);
    assert.equal(download.headers.get('Content-Type'), 'application/octet-stream');
    assert.equal(await download.text(), '%PDF- synthetic ' + name);
  }
});
