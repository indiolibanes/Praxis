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
      assert.match(body, /"parents":\["synthetic-subfolder"\]/);
      assert.match(body, /"praxisArchiveAccount":"acct_example"/);
      assert.match(body, /"praxisDocumentId":"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"/);
      stored = { ...file, parents: ['synthetic-subfolder'] };
      return Response.json(stored);
    }
    if (url.searchParams.get('alt') === 'media') return new Response(bytes);
    if (init.method === 'PATCH') {
      assert.deepEqual(JSON.parse(init.body), { trashed: true });
      stored = null;
      return Response.json({ id: file.id, trashed: true });
    }
    if (init.method === 'POST') return Response.json({ id: 'synthetic-subfolder' });
    if (url.searchParams.get('q').includes('praxisFolderAccount')) return Response.json({ files: [] });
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


const mirrorEmail = 'praxis-reader@synthetic-project.iam.gserviceaccount.com';
const ownerId = 'synthetic-owner';
const permissions = [{ id: ownerId, type: 'user', role: 'owner' },
  { id: 'synthetic-reader', type: 'user', role: 'reader', emailAddress: mirrorEmail }];
const owners = [{ permissionId: ownerId }];
const sharedFolder = { ...folderInfo, shared: true, owners, permissions };
const managedFile = { ...file, shared: true, owners, permissions };
const readerFile = { ...file, owners, capabilities: { canEdit: false, canDownload: true } };
const incoming = { ...readerFile, id: 'external-file', name: 'manual.pdf', appProperties: undefined };
const mirrorEnv = { ...env, PRAXIS_DRIVE_MIRROR: 'true', PRAXIS_DRIVE_MIRROR_CLIENT_EMAIL: mirrorEmail };
const key = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
  publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const privateDer = new Uint8Array(await crypto.subtle.exportKey('pkcs8', key.privateKey));
const pem = '-----BEGIN PRIVATE KEY-----\n' + btoa(String.fromCharCode(...privateDer)) + '\n-----END PRIVATE KEY-----';

function mirrorFake(opts = {}) {
  const calls = [];
  let files = opts.files ?? [readerFile, incoming];
  const request = async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.hostname === 'oauth2.googleapis.com') {
      if (init.body.get('grant_type') === 'refresh_token') {
        return Response.json({ access_token: 'writer-token', scope: 'https://www.googleapis.com/auth/drive.file' });
      }
      assert.equal(init.body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const [header, claim, sig] = init.body.get('assertion').split('.');
      const from64url = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      assert.equal(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key.publicKey, from64url(sig),
        new TextEncoder().encode(header + '.' + claim)), true);
      const claims = JSON.parse(new TextDecoder().decode(from64url(claim)));
      assert.equal(claims.iss, mirrorEmail);
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/drive.readonly');
      assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
      assert.equal(claims.exp - claims.iat, 300);
      assert.equal(claims.sub, undefined);
      return Response.json({ access_token: 'reader-token', scope: opts.readerScope ?? claims.scope, token_type: 'Bearer' });
    }
    assert.equal(url.hostname, 'www.googleapis.com');
    assert.equal(init.redirect, 'error');
    if (init.headers.get('Authorization') === 'Bearer writer-token') {
      if (url.pathname.endsWith('/' + folder)) return Response.json(opts.writerFolder ?? sharedFolder);
      if (url.pathname.startsWith('/upload/')) {
        return Response.json(managedFile);
      }
      if (init.method === 'POST') return Response.json({ id: 'synthetic-subfolder' });
      assert.match(url.searchParams.get('q'), /value='acct_example'/);
      if (url.searchParams.get('q').includes('praxisFolderAccount')) return Response.json({ files: [] });
      return Response.json({ files: [managedFile] });
    }
    assert.equal(init.headers.get('Authorization'), 'Bearer reader-token');
    assert.equal(init.method, 'GET');
    if (url.pathname.endsWith('/' + folder)) return Response.json({ id: folder, mimeType: folderInfo.mimeType,
      owners, trashed: false, capabilities: { canListChildren: true, canEdit: false }, ...(opts.readerFolder ?? {}) });
    if (url.searchParams.get('alt') === 'media') return new Response(bytes);
    if (url.pathname === '/drive/v3/files') {
      const q = url.searchParams.get('q');
      if (q.includes("mimeType = '")) return Response.json({ files: opts.folders ?? [] });
      assert.match(q, /^\('synthetic-folder' in parents.*\) and trashed = false and mimeType != 'application\/vnd\.google-apps\.folder'$/);
      return Response.json({ files, ...(opts.nextPageToken && { nextPageToken: opts.nextPageToken }) });
    }
    const target = files.find(file => url.pathname.endsWith('/' + file.id));
    return target ? Response.json(target) : new Response(null, { status: 404 });
  };
  return { calls, request, setFiles(next) { files = next; } };
}

test('mirror reads direct uploads live, deduplicates by Drive ID and keeps managed metadata', async () => {
  const f = mirrorFake();
  const bucket = await driveDocumentsBucket({ ...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: pem }, account, f.request);
  const page = await bucket.list({ prefix });
  assert.equal(page.mirror, true);
  assert.deepEqual(page.objects.map(o => [o.key, o.customMetadata.name, o.readOnly ?? false]), [
    [prefix + id, 'synthetic.pdf', false], [prefix + 'drive-external-file', 'manual.pdf', true]]);
  assert.equal(page.objects[0].customMetadata.status, 'sent');
  const download = await bucket.get(prefix + 'drive-external-file');
  assert.deepEqual(new Uint8Array(await new Response(download.body).arrayBuffer()), bytes);
  f.setFiles([readerFile, { ...incoming, name: 'renamed.pdf' }]);
  assert.equal((await bucket.list({ prefix })).objects[1].customMetadata.name, 'renamed.pdf');
  f.setFiles([readerFile]);
  assert.equal((await bucket.list({ prefix })).objects.length, 1);
  assert.equal(await bucket.get(prefix + 'drive-external-file'), null);
  await assert.rejects(bucket.delete(prefix + 'drive-external-file'));
  await assert.rejects(bucket.get('documents/acct_other/drive-external-file'));
  assert.equal(f.calls.some(c => c.init.method === 'PATCH' || c.init.method === 'DELETE'), false);
});

test('mirror rejects extra ACL grants and a reader with write access or broader scope', async () => {
  for (const extra of [{ type: 'anyone', role: 'reader' },
    { type: 'user', role: 'writer', emailAddress: mirrorEmail },
    { type: 'user', role: 'reader', emailAddress: 'other@example.test' }]) {
    const f = mirrorFake({ writerFolder: { ...sharedFolder, permissions: [...permissions, extra] } });
    await assert.rejects(driveDocumentsBucket(mirrorEnv, account, f.request));
  }
  for (const opts of [{ readerFolder: { capabilities: { canEdit: true, canListChildren: true } } },
    { readerScope: 'https://www.googleapis.com/auth/drive' }]) {
    const f = mirrorFake(opts);
    const bucket = await driveDocumentsBucket({ ...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: pem }, account, f.request);
    await assert.rejects(bucket.list({ prefix }));
    assert.equal(f.calls.some(c => c.url.searchParams.get('alt') === 'media'), false);
  }
});

test('mirror never downloads moved, foreign, shared-outside, or unsupported files', async () => {
  const disallowed = [
    { ...incoming, id: 'outside', parents: ['other-folder'] },
    { ...incoming, id: 'foreign', owners: [{ permissionId: 'other-owner' }] },
    { ...incoming, id: 'editor', capabilities: { canEdit: true, canDownload: true } },
    { ...incoming, id: 'restricted', capabilities: { canEdit: false, canDownload: false } },
    { ...incoming, id: 'shortcut', mimeType: 'application/vnd.google-apps.shortcut' },
    { ...incoming, id: 'trashed', trashed: true },
    { ...incoming, id: 'oversize', size: String(30_000_001) }
  ];
  const f = mirrorFake({ files: disallowed });
  const bucket = await driveDocumentsBucket({ ...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: pem }, account, f.request);
  assert.deepEqual((await bucket.list({ prefix })).objects, []);
  for (const entry of disallowed) assert.equal(await bucket.get(prefix + 'drive-' + entry.id), null);
  assert.equal(f.calls.some(c => c.url.searchParams.get('alt') === 'media'), false);
});

test('mirror writer archives without needing the reader private key or calling its OAuth endpoint', async () => {
  const f = mirrorFake();
  const bucket = await driveDocumentsBucket(mirrorEnv, account, f.request);
  const item = await bucket.put(prefix + id, bytes, { customMetadata: { name: 'synthetic.pdf', category: 'resume', status: 'sent' }, httpMetadata: { contentType: 'application/pdf' } });
  assert.equal(item.key, prefix + id);
  assert.equal(f.calls.filter(c => c.url.hostname === 'oauth2.googleapis.com').length, 1);
  await assert.rejects(bucket.list({ prefix }));
});

test('mirror forwards the reader cursor and does not change accounts or folders', async () => {
  const f = mirrorFake({ nextPageToken: 'reader-next' });
  const bucket = await driveDocumentsBucket({ ...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: pem }, account, f.request);
  const page = await bucket.list({ prefix });
  assert.equal(page.cursor, 'reader-next');
  assert.equal(page.truncated, true);
  const other = await bucket.list({ prefix, cursor: page.cursor });
  assert.equal(other.objects[0].key, prefix + id);
  assert.equal(f.calls.at(-1).url.searchParams.get('pageToken'), 'reader-next');
  assert.equal(f.calls.at(-1).init.headers.get('Authorization'), 'Bearer reader-token');
  await assert.rejects(bucket.list({ prefix: 'documents/acct_other/' }));
});

test('reader accepts a service-account JSON secret but refuses a mismatched principal', async () => {
  const credentials = { type: 'service_account', client_email: mirrorEmail, private_key: pem,
    token_uri: 'https://untrusted.example/token' };
  const f = mirrorFake();
  const bucket = await driveDocumentsBucket({ ...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: JSON.stringify(credentials) }, account, f.request);
  assert.equal((await bucket.list({ prefix })).objects.length, 2);
  assert.equal(f.calls.some(c => c.url.hostname === 'untrusted.example'), false);
  const wrong = mirrorFake();
  const wrongBucket = await driveDocumentsBucket({ ...mirrorEnv,
    PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: JSON.stringify({ ...credentials, client_email: 'other@example.test' }) }, account, wrong.request);
  await assert.rejects(wrongBucket.list({ prefix }));
  assert.equal(wrong.calls.filter(c => c.url.hostname === 'oauth2.googleapis.com').length, 1);
});

test('reader accepts PEM secrets with whitespace, escaped line breaks, and JSON string quoting', async () => {
  for (const secret of ['  '+pem+'\n  ', pem.replace(/\n/g, '\\n')+'\\n', JSON.stringify(pem+'\n'), JSON.stringify(JSON.stringify({type:'service_account',client_email:mirrorEmail,private_key:pem}))]) {
    const f = mirrorFake();
    const bucket = await driveDocumentsBucket({...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY:secret}, account, f.request);
    assert.equal((await bucket.list({prefix})).objects.length, 2);
  }
});

test('mirror includes subfolders of the archive that the owner holds and the reader cannot edit', async () => {
  const sub = { id: 'sub-ok', mimeType: folderInfo.mimeType, parents: [folder], owners, trashed: false, capabilities: { canEdit: false } };
  const inside = { ...incoming, id: 'inside', name: 'backup.zip', mimeType: 'application/zip', parents: ['sub-ok'] };
  const foreign = { ...incoming, id: 'elsewhere', parents: ['sub-bad'] };
  const f = mirrorFake({ files: [inside, foreign], folders: [sub, { ...sub, id: 'sub-bad', owners: [{ permissionId: 'other-owner' }] }] });
  const bucket = await driveDocumentsBucket({ ...mirrorEnv, PRAXIS_DRIVE_MIRROR_PRIVATE_KEY: pem }, account, f.request);
  assert.deepEqual((await bucket.list({ prefix })).objects.map(o => o.customMetadata.name), ['backup.zip']);
  assert.equal(await bucket.get(prefix + 'drive-elsewhere'), null);
});
