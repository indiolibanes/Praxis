import { documentFolder, maxDocumentBytes, validDocumentName } from './document-files.mjs';
import { exclusiveReaderAcl, mirrorReaderEmail, openDriveMirror, resourceOwnerId } from './documents-drive-mirror.mjs';
const api = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const folderMime = 'application/vnd.google-apps.folder';
const scope = 'https://www.googleapis.com/auth/drive.file';
const fileFields = 'id,name,mimeType,size,createdTime,parents,ownedByMe,shared,trashed,appProperties';
const safeId = /^[A-Za-z0-9_-]{1,200}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const categories = new Set(['resume', 'cover-letter', 'other']);
const statuses = new Set(['draft', 'sent', 'archive']);

function unavailable() { return new Error('Drive archive unavailable'); }

// This adapter is deliberately used only for the verified owner of this Praxis
// installation. Member accounts continue to use their account-scoped R2 archive.
export async function driveDocumentsBucket(env, account, request = fetch) {
  const folder = env.PRAXIS_DRIVE_FOLDER_ID;
  const clientId = env.PRAXIS_DRIVE_CLIENT_ID;
  const secret = env.PRAXIS_DRIVE_CLIENT_SECRET;
  const refresh = env.PRAXIS_DRIVE_REFRESH_TOKEN;
  if (!/^acct_[a-zA-Z0-9_-]{1,120}$/.test(account) || !safeId.test(folder || '') ||
      !clientId || !secret || !refresh) throw unavailable();
  const mirror = env.PRAXIS_DRIVE_MIRROR === 'true';
  const reader = mirror ? mirrorReaderEmail(env) : null;
  const permissionFields = ',owners(permissionId),permissions(id,type,role,emailAddress,deleted)';
  const fileFieldsForRequest = fileFields + (mirror ? permissionFields : '');
  const prefix = 'documents/' + account + '/';
  async function send(url, init) {
    try { return await request(url, init); }
    catch { throw unavailable(); }
  }
  const tokenResponse = await send(tokenUrl, { method: 'POST', redirect: 'error',
    body: new URLSearchParams({ client_id: clientId, client_secret: secret,
      refresh_token: refresh, grant_type: 'refresh_token' }) });
  if (!tokenResponse.ok) throw unavailable();
  const token = await tokenResponse.json();
  if (!token || typeof token.access_token !== 'string' || !token.access_token ||
      (token.scope !== undefined && (typeof token.scope !== 'string' || token.scope.trim() !== scope))) throw unavailable();

  async function call(url, init = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', 'Bearer ' + token.access_token);
    const response = await send(url, { ...init, headers, redirect: 'error' });
    if (!response.ok) throw unavailable();
    return response;
  }
  function urlAt(base, path = '', params = {}) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    return url.toString();
  }
  const folderInfo = await (await call(urlAt(api, '/' + folder, {
    fields: 'id,mimeType,ownedByMe,shared,trashed,appProperties' + (mirror ? permissionFields : '')
  }))).json();
  if (!folderInfo || folderInfo.id !== folder || folderInfo.mimeType !== folderMime || folderInfo.ownedByMe !== true ||
      (!mirror && folderInfo.shared !== false) || folderInfo.trashed !== false ||
      folderInfo.appProperties?.praxisArchive !== 'v1') throw unavailable();
  const ownerId = mirror ? resourceOwnerId(folderInfo) : null;
  if (mirror && !exclusiveReaderAcl(folderInfo, ownerId, reader)) throw unavailable();

  function validKey(key) {
    if (!key.startsWith(prefix) || !uuid.test(key.slice(prefix.length))) throw unavailable();
    return key.slice(prefix.length);
  }
  function object(file) {
    if (!file || typeof file !== 'object') return null;
    const meta = file.appProperties;
    const size = Number(file.size);
    const date = new Date(file.createdTime);
    if (!safeId.test(file.id || '') || file.ownedByMe !== true || (!mirror && file.shared !== false) ||
        file.trashed !== false || file.parents?.length !== 1 || !parents.has(file.parents[0]) ||
        meta?.praxisArchiveAccount !== account || !uuid.test(meta.praxisDocumentId || '') ||
        !categories.has(meta.category) || !statuses.has(meta.status) ||
        typeof file.mimeType !== 'string' || file.mimeType.startsWith('application/vnd.google-apps.') ||
        !validDocumentName(file.name) || !Number.isSafeInteger(size) || size < 0 ||
        size > maxDocumentBytes || !Number.isFinite(date.getTime())) return null;
    if (mirror && !exclusiveReaderAcl(file, ownerId, reader, false)) return null;
    return { driveId: file.id, key: prefix + meta.praxisDocumentId, size, uploaded: date,
      customMetadata: { name: file.name, category: meta.category, status: meta.status } };
  }
  // Subfolders Praxis created for this account, directly inside the archive.
  const parents = new Set([folder]);
  const subfolders = new Map();
  let subfoldersLoaded;
  function loadSubfolders() {
    return subfoldersLoaded ??= (async () => {
      const page = await (await call(urlAt(api, '', { fields: `nextPageToken,files(${fileFieldsForRequest})`, spaces: 'drive', pageSize: 100,
        q: `'${folder}' in parents and trashed = false and mimeType = '${folderMime}' and appProperties has { key='praxisFolderAccount' and value='${account}' }` }))).json();
      if (!page || !Array.isArray(page.files) || page.nextPageToken) throw unavailable();
      for (const item of page.files) {
        if (!safeId.test(item?.id || '') || item.mimeType !== folderMime || item.ownedByMe !== true || item.trashed !== false ||
            item.parents?.length !== 1 || item.parents[0] !== folder || item.appProperties?.praxisFolderAccount !== account ||
            (mirror ? !exclusiveReaderAcl(item, ownerId, reader, false) : item.shared !== false)) continue;
        parents.add(item.id);
        subfolders.set(item.name, item.id);
      }
    })();
  }
  async function subfolder(name) {
    await loadSubfolders();
    if (subfolders.has(name)) return subfolders.get(name);
    const created = await (await call(urlAt(api, '', { fields: 'id' }), { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: folderMime, parents: [folder],
        appProperties: { praxisFolderAccount: account } }) })).json();
    if (!safeId.test(created?.id || '')) throw unavailable();
    parents.add(created.id);
    subfolders.set(name, created.id);
    return created.id;
  }
  const marker = `trashed = false and appProperties has { key='praxisArchiveAccount' and value='${account}' }`;
  async function listFiles({ filter = '', ...params } = {}) {
    await loadSubfolders();
    const query = `(${[...parents].map(id => `'${id}' in parents`).join(' or ')}) and ${marker}${filter}`;
    const page = await (await call(urlAt(api, '', { fields: `nextPageToken,files(${fileFieldsForRequest})`,
      spaces: 'drive', pageSize: 100, q: query, ...params }))).json();
    if (!page || !Array.isArray(page.files)) throw unavailable();
    return { objects: page.files.map(object).filter(Boolean), truncated: Boolean(page.nextPageToken), cursor: page.nextPageToken };
  }
  async function find(key) {
    const id = validKey(key);
    const page = await listFiles({ filter: ` and appProperties has { key='praxisDocumentId' and value='${id}' }` });
    if (page.truncated || page.objects.length > 1) throw unavailable();
    return page.objects[0]?.key === key ? page.objects[0] : null;
  }
  // Read both views using distinct credentials. The writer's appProperties
  // are private to its OAuth client, so identify its managed files by Drive ID.
  // Limit enumeration and fail closed rather than silently duplicate records.
  async function managedIndex() {
    const records = new Map();
    const keys = new Set();
    const seen = new Set();
    let cursor;
    for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
      const page = await listFiles(cursor ? { pageToken: cursor } : {});
      for (const item of page.objects) {
        if (records.has(item.driveId) || keys.has(item.key)) throw unavailable();
        records.set(item.driveId, item);
        keys.add(item.key);
      }
      if (!page.truncated) return records;
      if (!page.cursor || seen.has(page.cursor)) throw unavailable();
      seen.add(page.cursor);
      cursor = page.cursor;
    }
    throw unavailable();
  }
  let readerConnection;
  function getReader() {
    return readerConnection ??= openDriveMirror(env, ownerId, prefix, request).catch(() => { throw unavailable(); });
  }
  return {
    async list(options) {
      if (options.prefix !== prefix) throw unavailable();
      if (!mirror) return listFiles(options.cursor ? { pageToken: options.cursor } : {});
      const [managed, client] = await Promise.all([managedIndex(), getReader()]);
      const page = await client.list(options.cursor).catch(() => { throw unavailable(); });
      return { ...page, mirror: true, objects: page.objects.map(item => managed.get(item.driveId) ?? item) };
    },
    async put(key, bytes, { customMetadata, httpMetadata }) {
      const id = validKey(key);
      const parent = await subfolder(documentFolder(customMetadata.category, customMetadata.name));
      const metadata = { name: customMetadata.name, mimeType: httpMetadata.contentType, parents: [parent],
        appProperties: { praxisArchiveAccount: account, praxisDocumentId: id,
          category: customMetadata.category, status: customMetadata.status } };
      const boundary = 'praxis-' + crypto.randomUUID();
      const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
        JSON.stringify(metadata), `\r\n--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`, bytes,
        `\r\n--${boundary}--\r\n`]);
      const file = await (await call(urlAt(upload, '', { uploadType: 'multipart', fields: fileFieldsForRequest }), {
        method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body
      })).json();
      const saved = object(file);
      if (!saved || saved.key !== key || saved.size !== bytes.byteLength) throw unavailable();
      return saved;
    },
    async head(key) { return find(key); },
    async get(key) {
      if (mirror && key.startsWith(prefix + 'drive-')) {
        return (await getReader()).get(key.slice((prefix + 'drive-').length)).catch(() => { throw unavailable(); });
      }
      const stored = await find(key);
      if (!stored) return null;
      const response = await call(urlAt(api, '/' + stored.driveId, { alt: 'media' }));
      return { ...stored, body: response.body };
    },
    async delete(key) {
      const stored = await find(key);
      if (!stored) return;
      // Recoverable deletion; never permanently delete a Drive file.
      await call(urlAt(api, '/' + stored.driveId, { fields: 'id,trashed' }), { method: 'PATCH',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    }
  };
}
