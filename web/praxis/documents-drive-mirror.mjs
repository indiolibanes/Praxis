import { maxDocumentBytes, validDocumentName } from './document-files.mjs';
// Read-only Google Drive mirror. The service account has access solely to the
// configured folder through a direct Viewer permission. No domain delegation.
const tokenUrl = 'https://oauth2.googleapis.com/token';
const api = 'https://www.googleapis.com/drive/v3/files';
const scope = 'https://www.googleapis.com/auth/drive.readonly';
const folderMime = 'application/vnd.google-apps.folder';
const safeId = /^[A-Za-z0-9_-]{1,200}$/;
const emailPattern = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.iam\.gserviceaccount\.com$/i;
const fields = 'id,name,mimeType,size,createdTime,parents,owners(permissionId),trashed,capabilities(canDownload,canEdit)';
const unavailable = () => new Error('Drive mirror unavailable');

export function mirrorReaderEmail(env) {
  const email = env.PRAXIS_DRIVE_MIRROR_CLIENT_EMAIL;
  if (typeof email !== 'string' || !emailPattern.test(email)) throw unavailable();
  return email.toLowerCase();
}

export function resourceOwnerId(file) {
  const owners = file?.owners;
  if (!Array.isArray(owners) || owners.length !== 1 || !safeId.test(owners[0]?.permissionId || '')) throw unavailable();
  return owners[0].permissionId;
}

// Verify the ACL as the owner, not as the reader. No public, group, domain,
// editor, or additional direct permissions are permitted on the archive.
export function exclusiveReaderAcl(file, ownerId, reader, requireReader = true) {
  if (!file || file.ownedByMe !== true || file.owners?.length !== 1 ||
      file.owners[0]?.permissionId !== ownerId || !Array.isArray(file.permissions)) return false;
  const permissions = file.permissions;
  const owners = permissions.filter(p => p?.type === 'user' && p.role === 'owner' &&
    p.id === ownerId && p.deleted !== true);
  const readers = permissions.filter(p => p?.type === 'user' && p.role === 'reader' &&
    typeof p.emailAddress === 'string' && p.emailAddress.toLowerCase() === reader && p.deleted !== true);
  return owners.length === 1 && readers.length <= 1 && (!requireReader || readers.length === 1) &&
    permissions.length === owners.length + readers.length &&
    file.shared === (readers.length === 1);
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const encodeJson = value => base64url(new TextEncoder().encode(JSON.stringify(value)));

async function readerToken(env, request, email) {
  let pem = env.PRAXIS_DRIVE_MIRROR_PRIVATE_KEY;
  // Accept the downloaded service-account JSON directly in the secret store,
  // or the PKCS#8 PEM. Never take token endpoints or identity from the JSON.
  if (typeof pem !== 'string') throw unavailable();
  pem = pem.trim();
  // Secret managers and copy/paste workflows may preserve JSON string quoting
  // and literal escaped newlines. Normalize those representations only.
  if (pem.startsWith('"')) {
    pem = JSON.parse(pem);
    if (typeof pem !== 'string') throw unavailable();
    pem = pem.trim();
  }
  if (pem.startsWith('{')) {
    const credentials = JSON.parse(pem);
    if (credentials?.type !== 'service_account' ||
        credentials.client_email?.toLowerCase() !== email) throw unavailable();
    pem = credentials.private_key;
  }
  if (typeof pem === 'string') pem = pem.trim().replace(/\\r\\n|\\n|\\r/g, '\n').trim();
  if (typeof pem !== 'string' || !/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----\s*$/.test(pem)) throw unavailable();
  const der = Uint8Array.from(atob(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = encodeJson({ alg: 'RS256', typ: 'JWT' }) + '.' +
    encodeJson({ iss: email, scope, aud: tokenUrl, iat: now, exp: now + 300 });
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const response = await request(tokenUrl, { method: 'POST', redirect: 'error', body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: unsigned + '.' + base64url(new Uint8Array(signature))
  }) });
  if (!response.ok) throw unavailable();
  const result = await response.json();
  if (!result || typeof result.access_token !== 'string' || !result.access_token ||
      (result.scope !== undefined && result.scope !== scope) ||
      (result.token_type !== undefined && String(result.token_type).toLowerCase() !== 'bearer')) throw unavailable();
  return result.access_token;
}

export async function openDriveMirror(env, ownerId, prefix, request = fetch) {
  const folder = env.PRAXIS_DRIVE_FOLDER_ID;
  const email = mirrorReaderEmail(env);
  if (!safeId.test(folder || '') || !safeId.test(ownerId || '')) throw unavailable();
  const token = await readerToken(env, request, email);
  async function get(path = '', params = {}, allowMissing = false) {
    const url = new URL(api + path);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
    const response = await request(url.toString(), { method: 'GET',
      headers: new Headers({ Authorization: 'Bearer ' + token }), redirect: 'error' });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw unavailable();
    return response;
  }
  const root = await (await get('/' + folder, { fields: 'id,mimeType,owners(permissionId),trashed,capabilities(canListChildren,canEdit)' })).json();
  if (root?.id !== folder || root.mimeType !== folderMime || root.trashed !== false ||
      resourceOwnerId(root) !== ownerId || root.capabilities?.canListChildren !== true ||
      root.capabilities?.canEdit !== false) throw unavailable();

  // One level of subfolders inside the archive is mirrored as well.
  const parents = new Set([folder]);
  const folders = await (await get('', { q: "'"+folder+"' in parents and trashed = false and mimeType = '"+folderMime+"'",
    fields: 'nextPageToken,files(id,mimeType,parents,owners(permissionId),trashed,capabilities(canEdit))', spaces: 'drive', pageSize: 100 })).json();
  if (!folders || !Array.isArray(folders.files) || folders.nextPageToken) throw unavailable();
  for (const item of folders.files) {
    if (safeId.test(item?.id || '') && item.mimeType === folderMime && item.trashed === false &&
        item.parents?.length === 1 && item.parents[0] === folder && item.owners?.length === 1 &&
        item.owners[0]?.permissionId === ownerId && item.capabilities?.canEdit === false) parents.add(item.id);
  }
  function object(file) {
    if (!file || !safeId.test(file.id || '') || file.trashed !== false ||
        file.parents?.length !== 1 || !parents.has(file.parents[0]) ||
        file.owners?.length !== 1 || file.owners[0]?.permissionId !== ownerId ||
        file.capabilities?.canDownload !== true || file.capabilities?.canEdit !== false ||
        typeof file.mimeType !== 'string' || file.mimeType.startsWith('application/vnd.google-apps.') ||
        !validDocumentName(file.name)) return null;
    const size = Number(file.size);
    const uploaded = new Date(file.createdTime);
    if (!Number.isSafeInteger(size) || size < 1 || size > maxDocumentBytes || !Number.isFinite(uploaded.getTime())) return null;
    return { driveId: file.id, key: prefix + 'drive-' + file.id, size, uploaded, readOnly: true,
      customMetadata: { name: file.name, category: 'other', status: 'archive' } };
  }
  return {
    async list(cursor) {
      const page = await (await get('', { q: '(' + [...parents].map(id => "'"+id+"' in parents").join(' or ') + ") and trashed = false and mimeType != '"+folderMime+"'",
        fields: 'nextPageToken,files('+fields+')', spaces: 'drive', pageSize: 100, orderBy: 'createdTime desc',
        ...(cursor ? { pageToken: cursor } : {}) })).json();
      if (!page || !Array.isArray(page.files) || (page.nextPageToken !== undefined && typeof page.nextPageToken !== 'string')) throw unavailable();
      return { objects: page.files.map(object).filter(Boolean), truncated: Boolean(page.nextPageToken), cursor: page.nextPageToken };
    },
    async get(id) {
      if (!safeId.test(id)) return null;
      // Check the current parent/owner/capabilities before reading. Never accept
      // a client-supplied resource URL or access a sibling/moved file.
      const metadata = await get('/' + id, { fields }, true);
      if (!metadata) return null;
      const file = await metadata.json();
      const stored = object(file);
      if (!stored || stored.driveId !== id) return null;
      const response = await get('/' + id, { alt: 'media' });
      return { ...stored, body: response.body };
    }
  };
}
