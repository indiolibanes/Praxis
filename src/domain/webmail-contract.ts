type MailboxInput = Parameters<typeof mailSettings>[1] & {
  email?: unknown; label?: unknown; provider: string;
};
type FileInput = { name?: unknown; data?: unknown; cid?: unknown };
type DraftInput = {
  confirmed?: unknown; requestId?: unknown; to?: unknown; subject?: unknown; text?: unknown;
  inReplyTo?: unknown; html?: unknown; attachments?: FileInput[]; cc?: unknown; bcc?: unknown; fromName?: unknown;
};
type Query = DraftInput & {
  since?: unknown; before?: string | null; cursor?: unknown; folder?: unknown; validity?: unknown;
  uid?: string | undefined; index?: string | undefined; read?: unknown;
  q?: unknown; uids?: unknown; operation?: unknown; destination?: unknown;
};

export const messageOperations = ['read', 'unread', 'star', 'unstar', 'pin', 'unpin', 'archive', 'spam', 'inbox', 'trash', 'move', 'delete'] as const;
export type MessageOperation = typeof messageOperations[number];
export const maxBulkMessages = 100;

import { scanQuery } from './watchdog/mail-contract';
import { attachmentName, base64FileSize, maxMailFiles, maxMailFileBytes, maxMailFilesBytes } from './mail-attachments';
import { contentId, mailNodes, mailPlainText, maxMailHtml, serializeMail } from './mail-html';
import { mailSettings } from './mail-providers';

export const maxMailboxes = 10;
export function configuredMailboxLimit(value: unknown) {
  return typeof value === 'string' && /^(?:[5-9]|1[0-9]|20)$/.test(value) ? Number(value) : maxMailboxes;
}
export const maxMessageBytes = 8 * 1024 * 1024;
export const maxMailRequestBytes = 160 * 1024;
export const webmailActions = new Set(['verify', 'list-folders', 'list-messages', 'get-message', 'attachment', 'inline-image', 'flags', 'search-messages', 'update-messages', 'send', 'send-rich', 'send-v2', 'watchdog-scan']);
const email = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const control = /[\u0000-\u001f\u007f]/u;
const messageId = /^<[^<>\s\u0000-\u001f\u007f]+>$/u;
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export class WebmailError extends Error {
  declare readonly status: number;
  constructor(code: string, status: number) {
    super(code);
    this.status = status;
  }
}

const invalid = () => new WebmailError('mail_invalid', 400);
export const providerUnavailable = () => new WebmailError('mail_unavailable', 503);
export const missingMessage = () => new WebmailError('not_found', 404);
export const folderChanged = () => new WebmailError('mail_folder_changed', 409);
export const validMailboxId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);

export function workspaceMailWrite(method: string, path: string) {
  const [, id, action] = /^accounts(?:\/([^/]+)(?:\/(send|messages(?:\/[1-9]\d{0,9})?))?)?$/.exec(path) ?? [];
  if (method === 'POST' && path === 'accounts') return true;
  if (!validMailboxId(id)) return false;
  return (method === 'POST' && action === 'send') || ((method === 'DELETE' || method === 'PUT') && !action) ||
    (method === 'PUT' && (action === 'messages' || action?.startsWith('messages/')));
}

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && email.test(value);
}

export function mailboxLabel(value: unknown, email: string) {
  if (typeof value !== 'string' || value.length > 40 || control.test(value)) throw invalid();
  return value.trim() || email;
}

export function mailboxInput(input: MailboxInput) {
  if (!input || !validEmail(input.email) || !['gmail', 'custom', 'icloud'].includes(input.provider)
      || typeof input.label !== 'string' || input.label.length > 40 || control.test(input.label)) throw invalid();
  let settings;
  try {
    settings = mailSettings(input.provider, input, input.email);
  } catch {
    throw new WebmailError('mail_server_invalid', 400);
  }
  // Keep the approved iCloud preset compatible with existing encrypted mailbox rows.
  const provider = input.provider === 'icloud' ? 'custom' : input.provider;
  return { email:input.email, label:input.label.trim() || input.email, provider, settings };
}

function sendFiles(input: FileInput[] = []) {
  if (!Array.isArray(input) || input.length > maxMailFiles) throw invalid();
  const cids = new Set<string>();
  let total = 0;
  const files = input.map(file => {
    if (!file || typeof file.name !== 'string' || file.name.length > 180 ||
        typeof file.data !== 'string' || file.data.length > Math.ceil(maxMailFileBytes / 3) * 4) throw invalid();
    const bytes = base64FileSize(file.data);
    if (!bytes || bytes > maxMailFileBytes || (total += bytes) > maxMailFilesBytes) throw invalid();
    const cid = file.cid == null ? undefined : contentId(file.cid);
    if (file.cid != null && (!cid || cids.has(cid))) throw invalid();
    if (cid) cids.add(cid);
    return { name:attachmentName(file.name), data:file.data, ...(cid ? {cid} : {}) };
  });
  return { files, cids };
}

export const maxRecipients = 20;
export function recipients(value: unknown) {
  if (value === undefined || value === '') return [];
  if (typeof value !== 'string' || value.length > 6000 || control.test(value)) throw invalid();
  return value.split(/[,;]/).map(item => item.trim()).filter(Boolean).map(item => {
    if (!validEmail(item)) throw invalid();
    return item;
  });
}
// Anything an earlier gateway would silently drop or reject travels under its own action.
export function sendAction(input: { to?: unknown; cc?: unknown; bcc?: unknown; fromName?: unknown; html?: unknown; attachments?: unknown }) {
  if (input?.cc || input?.bcc || input?.fromName || /[,;]/.test(String(input?.to))) return 'send-v2';
  return input?.html !== undefined || input?.attachments !== undefined ? 'send-rich' : 'send';
}

export function sendInput(input: DraftInput, rich = false) {
  if (!input || input.confirmed !== true || !validMailboxId(input.requestId) 
      || typeof input.subject !== 'string' || input.subject.length > 200 || control.test(input.subject)
      || typeof input.text !== 'string' || input.text.length > 24000 || input.text.includes('\0')
      || (!rich && (!input.text.trim() || input.html !== undefined || input.attachments !== undefined))
      || (input.inReplyTo != null && (typeof input.inReplyTo !== 'string' ||
        input.inReplyTo.length > 512 || !messageId.test(input.inReplyTo)))) throw invalid();
  const to = recipients(input.to), cc = recipients(input.cc), bcc = recipients(input.bcc);
  const fromName = input.fromName ?? '';
  if (!to.length || to.length + cc.length + bcc.length > maxRecipients ||
      typeof fromName !== 'string' || fromName.length > 80 || control.test(fromName) ||
      (!rich && sendAction(input) === 'send-v2')) throw invalid();
  const result = { to:to.join(', '), ...(cc.length ? {cc:cc.join(', ')} : {}), ...(bcc.length ? {bcc:bcc.join(', ')} : {}),
    ...(fromName.trim() ? {fromName:fromName.trim()} : {}), subject:input.subject.trim(), text:input.text, inReplyTo:input.inReplyTo ?? undefined,
    requestId:input.requestId, confirmed:true as const };
  if (!rich) return result;

  const { files, cids } = sendFiles(input.attachments);
  const html = input.html;
  if (html !== undefined && (typeof html !== 'string' || html.length > maxMailHtml)) throw invalid();
  const nodes = html === undefined ? [] : mailNodes(html, { outgoingCids:cids });
  const clean = serializeMail(nodes);
  // The second validation in the gateway must accept the normalized document.
  if (clean.length > maxMailHtml) throw invalid();
  const used = new Set<string>();
  function images(entries: ReturnType<typeof mailNodes>) {
    for (const node of entries) {
      if (node.tag === 'img') used.add(node.attrs.src!.slice(4));
      if (node.children) images(node.children);
    }
  }
  images(nodes);
  if (html !== undefined) result.text = mailPlainText(nodes).slice(0,24000).replace(/\0/g, '');
  if (!result.text.trim() && !files.length) throw invalid();
  return { ...result, ...(clean ? { html:clean } : {}), attachments:files.map(({cid,...file}) =>
    cid && used.has(cid) ? {...file,cid} : file) };
}

function uid(value: string | null | undefined) {
  if (!/^[1-9]\d{0,9}$/.test(value || '') || Number(value) > 0xffffffff) throw invalid();
  return Number(value);
}

export function folderQuery(action: 'send' | 'send-rich' | 'send-v2', query: Query): ReturnType<typeof sendInput>;
export function folderQuery(action: string, query: Query): object;
export function folderQuery(action: string, query: Query) {
  if (action === 'watchdog-scan') return { ...scanQuery(query),folder:'INBOX' };
  if (action === 'verify' || action === 'list-folders') return {};
  if (action === 'send' || action === 'send-rich' || action === 'send-v2') return sendInput(query, action !== 'send');
  const { folder, validity, before } = query;
  if (typeof folder !== 'string' || !folder || folder.length > 512 || control.test(folder)) throw invalid();
  if (validity != null && (typeof validity !== 'string' || !/^[1-9]\d{0,19}$/.test(validity))) throw invalid();
  if (action === 'list-messages' && before == null) return { folder };
  if (action === 'search-messages') {
    const search = typeof query.q === 'string' ? query.q.trim() : '';
    if (!search || search.length > 200 || control.test(search)) throw invalid();
    return { folder, search };
  }
  if (!validity) throw invalid();
  if (action === 'update-messages') {
    const operation = messageOperations.find(name => name === query.operation);
    const uids = query.uids;
    if (!operation || !Array.isArray(uids) || !uids.length || uids.length > maxBulkMessages
        || !uids.every(value => Number.isInteger(value) && value > 0 && value <= 0xffffffff)) throw invalid();
    const { destination } = query;
    if (operation === 'move' && (typeof destination !== 'string' || !destination || destination.length > 512
        || control.test(destination) || destination === folder)) throw invalid();
    return { folder, validity, operation, uids:[...new Set(uids as number[])],
      ...(operation === 'move' ? { destination:destination as string } : {}) };
  }
  if (action === 'list-messages') return { folder, validity, before:uid(before) };
  const result: { folder: string; validity: string; uid: number; index?: number; read?: boolean } = { folder, validity, uid:uid(query.uid) };
  if (action === 'attachment' || action === 'inline-image') {
    if (!/^\d{1,2}$/.test(query.index ?? '') || Number(query.index) >= 32) throw invalid();
    result.index = Number(query.index);
  }
  if (action === 'flags') {
    if (typeof query.read !== 'boolean') throw invalid();
    result.read = query.read;
  }
  return result;
}

export async function readMailJson<T = unknown>(request: Request | Response, limit = maxMailRequestBytes): Promise<T> {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) throw invalid();
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal:true });
  let count = 0;
  let data = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > limit) {
        await reader.cancel();
        throw invalid();
      }
      data += decoder.decode(value, { stream:true });
    }
    return JSON.parse(data + decoder.decode());
  } catch {
    throw invalid();
  } finally {
    reader.releaseLock();
  }
}
