import type { MailEnvironment, MailIdentity } from './mail-api.mjs';

type Link = { linkId: string; revision: number; applicationId: string; recorded: number };
type ListedLink = Link & { reference: string; available: number };
type MailEvent = Parameters<typeof confirmMailEvent>[3];

import { validAccountId } from '../../src/domain/accounts';
import { feedJson } from '../../src/domain/feed-http';
import { linkBase, linkWrite, uuid } from '../../src/domain/mail-link-contract';
import { confirmMailEvent } from '../../src/domain/application-lifecycle';
import { mailGateway } from './mail-api.mjs';

const error = (status: number, code: string) => feedJson({error:code},status);
const missing = () => error(404,'not_found');
const unavailable = () => error(503,'service_unavailable');
const id = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
function check(ok: unknown): asserts ok {
  if (!ok) throw new TypeError('Invalid link input');
}

// Only flat objects with primitive values are accepted. Check decoded names before trusting JSON.parse.
async function body<T extends object>(request: Request, fields: (keyof T)[]): Promise<T> {
  check(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('Content-Type') || ''));
  const reader = request.body?.getReader();
  check(reader);
  const buffer = new Uint8Array(4096);
  let size = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    if (size + value.length > buffer.length) {
      void reader.cancel().catch(()=>{});
      throw new TypeError('Too large');
    }
    buffer.set(value,size);
    size += value.length;
  }
  const raw = new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,size));
  const input = JSON.parse(raw);
  check(input && Object.getPrototypeOf(input) === Object.prototype);
  const names = [...raw.matchAll(/("(?:[^"\\]|\\.)*")\s*:/g)].map(match => JSON.parse(match[1]!));
  check(names.length === fields.length && fields.every(k => Object.hasOwn(input,k)));
  return input;
}
const projection = `link_id AS linkId, application_id AS applicationId, revision,
  confirmed_event_id IS NOT NULL AS recorded`;

export async function mailLinksApi(request: Request, env: MailEnvironment, identity: MailIdentity | null) {
  const db = env.PRAXIS_DB;
  if (!db || env.PRAXIS_MAIL_LINKS_ENABLED !== 'true' || !mailGateway(env,'PRAXIS_WEBMAIL_ENABLED') ||
      !/^[a-f0-9]{64}$/i.test(env.PRAXIS_WEBMAIL_KEY || '')) return unavailable();
  if (!validAccountId(identity?.account) || !['owner','member'].includes(identity!.role)) return error(403,'account_required');
  const account = identity!.account!;
  const {method} = request;
  const {origin,pathname,searchParams,search} = new URL(request.url);
  if (origin !== 'https://praxis.indiolibanes.dev') return error(403,'environment_denied');
  const path = pathname.slice(linkBase.length);
  try {
    if (method === 'GET') {
      if (pathname !== linkBase+'links') return missing();
      const app = searchParams.get('applicationId'), cursor = searchParams.get('cursor') ?? '';
      check(id(app) && (!searchParams.has('cursor') || uuid(cursor)) && searchParams.size === (cursor ? 2 : 1));
      const {results} = await db.prepare<ListedLink>(`SELECT ${projection},substr(message_ref,1,10) AS reference,
        EXISTS(SELECT 1 FROM praxis_webmail_mailboxes m WHERE m.account_id=l.account_id AND m.id=l.mailbox_id) AS available
        FROM praxis_mail_application_links l WHERE account_id=? AND application_id=? AND link_id>?
        AND EXISTS(SELECT 1 FROM applications a WHERE a.account_id=l.account_id AND a.id=l.application_id AND merged_into_id IS NULL)
        ORDER BY link_id LIMIT 51`).bind(account,app,cursor).all();
      return feedJson({items:results.slice(0,50),next:results.length>50 ? results[49]!.linkId : null});
    }
    if (!linkWrite(method,pathname) || request.headers.get('Origin') !== origin || search) return error(403,'write_denied');
    const linkId = path.split('/')[1];
    if (method === 'DELETE') {
      const {confirmed,revision} = await body<{ confirmed: unknown; revision: number }>(request,['confirmed','revision']);
      check(confirmed === true && Number.isSafeInteger(revision) && revision>0);
      const deleted = await db.prepare(`DELETE FROM praxis_mail_application_links
        WHERE account_id=? AND link_id=? AND revision=? AND EXISTS(SELECT 1 FROM praxis_accounts WHERE id=account_id AND status='active' AND role IN ('owner','member')) RETURNING link_id`).bind(account,linkId!,revision).first();
      if (deleted) return feedJson({deleted:true});
      const exists = await db.prepare('SELECT 1 FROM praxis_mail_application_links WHERE account_id=? AND link_id=?').bind(account,linkId!).first();
      return exists ? error(409,'revision_conflict') : missing();
    }
    if (linkId) {
      const input = await body<MailEvent>(request,['requestId','confirmed','applicationRevision','linkRevision','status']);
      check(uuid(input.requestId));
      const result = await confirmMailEvent(db,account,linkId,input);
      return result.error ? error(result.error==='not_found'?404:409,result.error) : feedJson(result);
    }
    const lookup = path === 'lookup';
    const {mailboxId,messageRef,applicationId,requestId} = await body<{ mailboxId: unknown; messageRef: unknown; applicationId?: unknown; requestId?: unknown }>(request,
      lookup ? ['mailboxId','messageRef'] : ['mailboxId','messageRef','applicationId','requestId']);
    check(uuid(mailboxId) && typeof messageRef==='string' && /^[a-f0-9]{64}$/.test(messageRef));
    const owned = await db.prepare('SELECT 1 FROM praxis_webmail_mailboxes WHERE account_id=? AND id=?').bind(account,mailboxId).first();
    if (!owned) return missing();
    const find = async (): Promise<Link | { linkId: string; revision: number; merged: true; applicationId?: never } | null> => {
      const row = await db.prepare<Link & { merged: number }>(`SELECT l.link_id AS linkId,l.revision,l.application_id AS applicationId,
        l.confirmed_event_id IS NOT NULL AS recorded,a.merged_into_id IS NOT NULL AS merged
        FROM praxis_mail_application_links l
        JOIN applications a ON a.account_id=l.account_id AND a.id=l.application_id
        JOIN praxis_webmail_mailboxes m ON m.account_id=l.account_id AND m.id=l.mailbox_id
        WHERE l.account_id=? AND l.mailbox_id=? AND l.message_ref=?`)
        .bind(account,mailboxId,messageRef).first();
      if (!row) return null;
      const {merged,...link} = row;
      return merged ? {linkId:link.linkId,revision:link.revision,merged:true} : link;
    };
    if (lookup) return feedJson({link:await find()});
    check(id(applicationId) && uuid(requestId));
    const created = await db.prepare<Link>(`INSERT INTO praxis_mail_application_links(account_id,link_id,mailbox_id,message_ref,application_id)
      SELECT a.account_id,?,m.id,?,a.id FROM applications a JOIN praxis_webmail_mailboxes m ON m.account_id=a.account_id
      WHERE a.account_id=? AND a.id=? AND a.merged_into_id IS NULL AND m.id=?
      AND EXISTS(SELECT 1 FROM praxis_accounts WHERE id=a.account_id AND status='active' AND role IN ('owner','member'))
      ON CONFLICT DO NOTHING RETURNING ${projection}`).bind(requestId,messageRef,account,applicationId,mailboxId).first();
    if (created) return feedJson(created,201);
    if (!await db.prepare('SELECT 1 FROM applications WHERE account_id=? AND id=? AND merged_into_id IS NULL')
      .bind(account,applicationId).first()) return missing();
    const saved = await find();
    return saved?.linkId===requestId && saved.applicationId===applicationId ? feedJson(saved) : error(409,'idempotency_conflict');
  } catch (cause) {
    return cause instanceof TypeError || cause instanceof SyntaxError ? error(400,'invalid_input') : unavailable();
  }
}
