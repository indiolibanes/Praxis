import test from 'node:test';
import assert from 'node:assert/strict';
import { driveDocumentsBucket } from '../web/praxis/documents-drive.mjs';

const account = 'acct_example';
const prefix = 'documents/' + account + '/';
const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const folder = 'synthetic-folder';
const env = { PRAXIS_DRIVE_FOLDER_ID: folder, PRAXIS_DRIVE_CLIENT_ID: 'synthetic-client',
  PRAXIS_DRIVE_CLIENT_SECRET: 'synthetic-secret', PRAXIS_DRIVE_REFRESH_TOKEN: 'synthetic-refresh' };
const bytes = new TextEncoder().encode('%PDF-1.7 synthetic');
const folderInfo = { id: folder, mimeType: 'application/vnd.google-apps.folder', ownedByMe: true,
  shared: false, trashed: false, appProperties: { praxisArchive: 'v1' } };
const file = { id: 'synthetic-file', name: 'synthetic.pdf', mimeType: 'application/pdf', size: String(bytes.length),
  parents: [folder], createdTime: '2026-01-01T00:00:00Z', ownedByMe: true, shared: false, trashed: false,
  appProperties: { praxisArchiveAccount: account, praxisDocumentId: id, category: 'resume', status: 'sent' } };

function fake(options = {}) {
  const calls = [];
  let stored = options.initial ?? null;
  const request = async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.hostname === 'oauth2.googleapis.com') {
      assert.equal(init.body.get('grant_type'), 'refresh_token');
      return Response.json({ access_token: 'synthetic-access', scope: options.scope ?? 'https://www.googleapis.com/auth/drive.file' }, { status: options.tokenStatus ?? 200 });
    }
    assert.equal(url.hostname, 'www.googleapis.com');
    assert.equal(init.headers.get('Authorization'), 'Bearer synthetic-access');
    assert.equal(init.redirect, 'error');
    if (url.pathname.endsWith('/' + folder)) return Response.json({ ...folderInfo, ...options.folder });
    if (url.pathname.startsWith('/upload/')) {
      const body = await init.body.text();
      assert.match(init.headers.get('Content-Type'), /^multipart\/related; boundary=/);
      assert.match(body, /%PDF-1\.7 synthetic/);
      assert.match(body, /"parents":\["synthetic-folder"\]/);
      assert.match(body, /"praxisArchiveAccount":"acct_example"/);
      assert.match(body, /"praxisDocumentId":"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"/);
      stored = file;
      return Response.json(stored);
    }
    if (url.searchParams.get('alt') === 'media') return new Response(bytes);
    if (init.method === 'PATCH') {
      assert.deepEqual(JSON.parse(init.body), { trashed: true });
      stored = null;
      return Response.json({ id: file.id, trashed: true });
    }
    assert.match(url.searchParams.get('q'), /'synthetic-folder' in parents/);
    assert.match(url.searchParams.get('q'), /value='acct_example'/);
    return Response.json({ files: stored ? [stored] : [], ...(options.nextPageToken && { nextPageToken: options.nextPageToken }) });
  };
  return { calls, request };
}

test('Drive archive uploads original bytes, lists, downloads and moves to Trash', async () => {
  const f = fake();
  const bucket = await driveDocumentsBucket(env, account, f.request);
  const item = await bucket.put(prefix + id, bytes, { customMetadata: { name: 'synthetic.pdf', category: 'resume', status: 'sent' }, httpMetadata: { contentType: 'application/pdf' } });
  assert.equal(item.key, prefix + id);
  assert.equal(item.size, bytes.length);
  assert.equal((await bucket.list({ prefix })).objects.length, 1);
  const download = await bucket.get(prefix + id);
  assert.deepEqual(new Uint8Array(await new Response(download.body).arrayBuffer()), bytes);
  assert.equal((await bucket.head(prefix + id)).customMetadata.status, 'sent');
  await bucket.delete(prefix + id);
  assert.equal(await bucket.get(prefix + id), null);
  assert.equal(f.calls.filter(c => c.init.method === 'PATCH').length, 1);
  assert.equal(f.calls.filter(c => c.init.method === 'DELETE').length, 0);
});

test('missing credentials, shared or foreign folders, and broader scopes fail closed', async () => {
  const f = fake();
  await assert.rejects(driveDocumentsBucket({}, account, f.request));
  assert.equal(f.calls.length, 0);
  for (const options of [{ folder: { shared: true } }, { folder: { ownedByMe: false } },
    { folder: { appProperties: {} } }, { tokenStatus: 401 }, { scope: 'https://www.googleapis.com/auth/drive' }]) {
    const mock = fake(options);
    await assert.rejects(driveDocumentsBucket(env, account, mock.request));
    assert.equal(mock.calls.some(c => c.url.pathname.startsWith('/upload/')), false);
  }
});

test('archive rejects mismatched prefixes and ignores unrelated or shared files', async () => {
  const f = fake({ initial: { ...file, appProperties: { ...file.appProperties, praxisArchiveAccount: 'acct_other' } } });
  const bucket = await driveDocumentsBucket(env, account, f.request);
  await assert.rejects(bucket.list({ prefix: 'documents/acct_other/' }));
  await assert.rejects(bucket.get('documents/acct_other/' + id));
  assert.equal((await bucket.list({ prefix })).objects.length, 0);
  assert.equal(await bucket.get(prefix + id), null);
  await bucket.delete(prefix + id);
  assert.equal(f.calls.some(c => c.init.method === 'PATCH' || c.url.searchParams.get('alt') === 'media'), false);
  const shared = fake({ initial: { ...file, shared: true } });
  const sharedBucket = await driveDocumentsBucket(env, account, shared.request);
  assert.equal(await sharedBucket.get(prefix + id), null);
});

test('Drive page tokens are passed through without changing the account query', async () => {
  const f = fake({ initial: file, nextPageToken: 'synthetic-next' });
  const bucket = await driveDocumentsBucket(env, account, f.request);
  const page = await bucket.list({ prefix });
  assert.equal(page.cursor, 'synthetic-next');
  assert.equal(page.truncated, true);
  await bucket.list({ prefix, cursor: page.cursor });
  assert.equal(f.calls.at(-1).url.searchParams.get('pageToken'), 'synthetic-next');
});
