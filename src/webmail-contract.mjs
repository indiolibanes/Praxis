import { scanQuery } from './watchdog/mail-contract.mjs';
import { mailSettings } from './mail-providers.mjs';

export const maxMailboxes = 5;
export function configuredMailboxLimit(value) {
  return typeof value === 'string' && /^(?:[5-9]|1[0-9]|20)$/.test(value) ? Number(value) : maxMailboxes;
}
export const maxMessageBytes = 8 * 1024 * 1024;
export const maxMailRequestBytes = 160 * 1024;
export const webmailActions = new Set(['verify', 'list-folders', 'list-messages', 'get-message', 'attachment', 'flags', 'send', 'watchdog-scan']);
const email = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const control = /[\u0000-\u001f\u007f]/u;
const messageId = /^<[^<>\s\u0000-\u001f\u007f]+>$/u;
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export class WebmailError extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

const invalid = () => new WebmailError('mail_invalid', 400);
export const providerUnavailable = () => new WebmailError('mail_unavailable', 503);
export const missingMessage = () => new WebmailError('not_found', 404);
export const folderChanged = () => new WebmailError('mail_folder_changed', 409);
export const validMailboxId = value => typeof value === 'string' && uuid.test(value);

export function workspaceMailWrite(method, path) {
  const [, id, action] = /^accounts(?:\/([^/]+)(?:\/(send|messages\/[1-9]\d{0,9}))?)?$/.exec(path) ?? [];
  if (method === 'POST' && path === 'accounts') return true;
  if (!validMailboxId(id)) return false;
  return (method === 'POST' && action === 'send') || (method === 'DELETE' && !action) ||
    (method === 'PUT' && action?.startsWith('messages/'));
}

function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && email.test(value);
}

export function mailboxInput(input) {
  if (!input || !validEmail(input.email) || !['gmail', 'custom'].includes(input.provider)
      || typeof input.label !== 'string' || input.label.length > 40 || control.test(input.label)) throw invalid();
  let settings;
  try {
    settings = mailSettings(input.provider, input, input.email);
  } catch {
    throw new WebmailError('mail_server_invalid', 400);
  }
  return { email:input.email, label:input.label.trim() || input.email, provider:input.provider, settings };
}

export function sendInput(input) {
  if (!input || input.confirmed !== true || !validMailboxId(input.requestId) || !validEmail(input.to)
      || typeof input.subject !== 'string' || input.subject.length > 200 || control.test(input.subject)
      || typeof input.text !== 'string' || !input.text.trim() || input.text.length > 24000 || input.text.includes('\0')
      || (input.inReplyTo != null && (typeof input.inReplyTo !== 'string' ||
        input.inReplyTo.length > 512 || !messageId.test(input.inReplyTo)))) throw invalid();
  return { to:input.to, subject:input.subject.trim(), text:input.text, inReplyTo:input.inReplyTo ?? undefined,
    requestId:input.requestId, confirmed:true };
}

function uid(value) {
  if (!/^[1-9]\d{0,9}$/.test(value || '') || Number(value) > 0xffffffff) throw invalid();
  return Number(value);
}

export function folderQuery(action, query) {
  if (action === 'watchdog-scan') return { ...scanQuery(query),folder:'INBOX' };
  if (action === 'verify' || action === 'list-folders') return {};
  if (action === 'send') return sendInput(query);
  const { folder, validity, before } = query;
  if (typeof folder !== 'string' || !folder || folder.length > 512 || control.test(folder)) throw invalid();
  if (validity != null && (typeof validity !== 'string' || !/^[1-9]\d{0,19}$/.test(validity))) throw invalid();
  if (action === 'list-messages' && before == null) return { folder };
  if (!validity) throw invalid();
  if (action === 'list-messages') return { folder, validity, before:uid(before) };
  const result = { folder, validity, uid:uid(query.uid) };
  if (action === 'attachment') {
    if (!/^\d{1,2}$/.test(query.index ?? '') || Number(query.index) >= 32) throw invalid();
    result.index = Number(query.index);
  }
  if (action === 'flags') {
    if (typeof query.read !== 'boolean') throw invalid();
    result.read = query.read;
  }
  return result;
}

export async function readMailJson(request, limit = maxMailRequestBytes) {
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
