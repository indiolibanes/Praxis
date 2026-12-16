import type { MailFlag } from '../../../web/praxis/mail-api.mjs';
import type { Database } from '../../persistence-types';
import type { Recognition } from './recognition';

type Environment = {
  PRAXIS_DB: Database;
  PRAXIS_WATCHDOG_ENABLED?: string;
  PRAXIS_WATCHDOG_MAIL?: string;
  PRAXIS_MAIL_GATEWAY_TOKEN?: string;
  PRAXIS_WEBMAIL_KEY?: string;
};
type Source = {
  mode: 'legacy' | 'workspace'; mailbox_id: string; since: string; synced_at: string | null;
  next_run: string; failures: number; history_done: number; history_failures: number;
};
type Scan = Source & {
  account_id: string; live_since: string; cursor: string | null;
  history_retry_at: string | null; history_cursor: string | null;
};
type SourceView = Pick<Source, 'mode' | 'mailbox_id'> & Partial<Source> & {
  available: boolean; enabled: boolean; address?: string; protocol?: string;
};
type Configuration = {
  mode: Source['mode']; mailboxId: string; enabled: boolean; lookbackDays: number; restart?: boolean;
};
type Accounts = { items: { id: string; address: string; protocol: string }[] };
type Page = Parameters<typeof scanResult>[0];

import { addDays, date, defaultSettings, instant } from './model';
import { scanResult } from './mail-contract';
import { mailGateway, requestMailGateway } from '../../../web/praxis/mail-api.mjs';
import { findMailbox, listMailboxes, mailKey, openMailbox } from '../../../web/praxis/mail-accounts.mjs';
import { readMailJson } from '../webmail-contract';

const active = "EXISTS (SELECT 1 FROM praxis_accounts WHERE id=account_id AND status='active')";
const asIso = (value: number) => new Date(value).toISOString();
const sourceTable = 'praxis_watchdog_mail_sources';
const evidenceTable = 'praxis_watchdog_evidence';

async function gatewayCall<T>(env: Environment, flag: MailFlag, input: object, fetcher: typeof fetch) {
  const gateway = mailGateway(env,flag);
  if (!gateway) throw new Error('watchdog_mail_unavailable');
  const response = await requestMailGateway(gateway,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15_000),
    headers:{Authorization:'Bearer '+env.PRAXIS_MAIL_GATEWAY_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify(input),
  },fetcher);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('watchdog_mail_unavailable');
  }
  return readMailJson<T>(response,60*1024);
}

export async function mailSources(env: Environment, account: string, fetcher = fetch) {
  const db = env.PRAXIS_DB;
  const states = await db.prepare<Source>(`SELECT mode,mailbox_id,since,synced_at,next_run,failures,history_done,history_failures FROM ${sourceTable}
    WHERE account_id=?`).bind(account).all();
  const items = new Map<string, SourceView>(states.results.map(row => [row.mode+'/'+row.mailbox_id,{...row,enabled:true,available:false}]));
  const note = (mode: Source['mode'], id: string, address: string, protocol: string) => {
    const key = mode+'/'+id;
    items.set(key,{...(items.get(key) ?? {mode,mailbox_id:id,enabled:false}),address,protocol,available:true});
  };
  if (mailGateway(env,'PRAXIS_WEBMAIL_ENABLED')) {
    for (const row of await listMailboxes(db,account)) note('workspace',row.id,row.email,'imap');
  }
  if (mailGateway(env)) {
    try {
      const {items} = await gatewayCall<Accounts>(env,'PRAXIS_MAIL_ENABLED',{account,action:'accounts'},fetcher);
      for (const item of items) note('legacy',item.id,item.address,item.protocol);
    } catch { /* An unavailable legacy gateway does not hide workspace sources or their state. */ }
  }
  return [...items.values()];
}

export async function configureSource(env: Environment, account: string, input: Configuration, now: Date, fetcher = fetch) {
  const db = env.PRAXIS_DB;
  const { mode, mailboxId, enabled, lookbackDays, restart } = input;
  const keys = [account,mode,mailboxId];
  if (!enabled) {
    await db.prepare(`DELETE FROM ${sourceTable} WHERE account_id=? AND mode=? AND mailbox_id=?`).bind(...keys).run();
    return true;
  }
  const sources = await mailSources(env,account,fetcher);
  if (!sources.some(source => source.mode === mode && source.mailbox_id === mailboxId && source.available)) return false;
  const since = asIso(+now-lookbackDays*86_400_000);
  const liveSince = asIso(+now-86_400_000);
  const linked = mode === 'workspace'
    ? ' AND EXISTS (SELECT 1 FROM praxis_webmail_mailboxes WHERE account_id=? AND id=?)' : '';
  const at = now.toISOString();
  const result = await db.prepare(`INSERT INTO ${sourceTable}(account_id,mode,mailbox_id,since,live_since,next_run)
    SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM praxis_accounts WHERE id=? AND status='active')${linked}
    ON CONFLICT(account_id,mode,mailbox_id) DO UPDATE
    SET since=excluded.since,live_since=excluded.live_since,next_run=excluded.next_run,cursor=NULL,
      history_cursor=NULL,history_done=0,history_retry_at=NULL,history_failures=0,lease=NULL,failures=0,synced_at=NULL
    WHERE ?=1 RETURNING mailbox_id`)
    .bind(...keys,since,liveSince,at,account,...(linked ? [account,mailboxId] : []),restart ? 1 : 0).first();
  return Boolean(result ?? await db.prepare(`SELECT mailbox_id FROM ${sourceTable}
    WHERE account_id=? AND mode=? AND mailbox_id=?`).bind(...keys).first());
}

async function scanSource(env: Environment, row: Scan, query: { since: string; cursor: unknown; before?: string }, fetcher: typeof fetch) {
  const account = row.account_id;
  if (row.mode === 'legacy') return gatewayCall<Page>(env,'PRAXIS_MAIL_ENABLED',{
    account,action:'watchdog-scan',connection:row.mailbox_id,...query,
  },fetcher);
  const key = mailKey(env.PRAXIS_WEBMAIL_KEY);
  const mailbox = await findMailbox(env.PRAXIS_DB,account,row.mailbox_id);
  if (!mailbox || !key) throw new Error('watchdog_mail_unavailable');
  const box = await openMailbox(await key,account,mailbox);
  return gatewayCall<Page>(env,'PRAXIS_WEBMAIL_ENABLED',{mode:'workspace',account,action:'watchdog-scan',box,query},fetcher);
}

const kinds = new Set(['renewal','trial','price_change','payment_failed','refund','cancellation','receipt','invoice','signup','terms']);
function safeEvidence(data: Recognition) {
  if (!kinds.has(data.kind)) throw new TypeError('invalid_mail_kind');
  return {
    kind:data.kind, candidates:data.candidates.filter(kind => kinds.has(kind)).slice(0,10),
    language:['pt-BR','en','es'].includes(data.language!) ? data.language : null,
    senderDomain:typeof data.senderDomain === 'string' && /^[a-z0-9.-]{1,253}$/.test(data.senderDomain) ? data.senderDomain : null,
    dates:data.dates.slice(0,6).map(date).filter(Boolean),
    amounts:data.amounts.slice(0,6).filter(amount => /^[A-Z]{3}$/.test(amount.currency)
      && Number.isSafeInteger(amount.minor) && amount.minor >= 0 && amount.minor <= 1_000_000_000)
      .map(({minor,currency}) => ({minor,currency})),
    confidence:Number.isInteger(data.confidence) ? Math.min(85,Math.max(0,data.confidence)) : null,
    ambiguity:data.ambiguity === true,receivedAt:instant(data.receivedAt),
  };
}

async function savePage(db: Database, row: Scan, lease: string, result: ReturnType<typeof scanResult>, now: Date, history: boolean) {
  const at = now.toISOString();
  const keys = [row.account_id,row.mode,row.mailbox_id,lease];
  const fence = `WHERE account_id=? AND mode=? AND mailbox_id=? AND lease=? AND ${active}`;
  const exists = `EXISTS (SELECT 1 FROM ${sourceTable} ${fence})`;
  const operations = result.entries.flatMap(evidence => [
    db.prepare(`INSERT INTO ${evidenceTable}(account_id,id,content_key,data,created_at,updated_at)
      SELECT ?,?,?,?,?,? WHERE ${exists} ON CONFLICT DO NOTHING`)
      .bind(row.account_id,evidence.id,evidence.contentKey,JSON.stringify(safeEvidence(evidence.data as Recognition)),at,at,...keys),
    db.prepare(`INSERT INTO praxis_watchdog_mail_matches(account_id,mode,mailbox_id,evidence_id)
      SELECT account_id,?,?,id FROM ${evidenceTable}
      WHERE account_id=? AND (id=? OR content_key=?) AND ${exists}
      ORDER BY (id=?) DESC LIMIT 1 ON CONFLICT DO NOTHING`)
      .bind(row.mode,row.mailbox_id,row.account_id,evidence.id,evidence.contentKey,...keys,evidence.id),
  ]);
  const cursor = result.cursor == null ? null : JSON.stringify(result.cursor);
  operations.push(history
    ? db.prepare(`UPDATE ${sourceTable} SET history_cursor=?,history_done=?,history_failures=0,history_retry_at=NULL ${fence}`)
      .bind(cursor,result.more ? 0 : 1,...keys)
    : db.prepare(`UPDATE ${sourceTable} SET cursor=?,synced_at=?,failures=0 ${fence}`).bind(cursor,at,...keys));
  await db.batch(operations);
}

export async function runWatchdogMail(env: Environment, now = new Date(), fetcher = fetch) {
  if (env.PRAXIS_WATCHDOG_ENABLED !== 'true' || env.PRAXIS_WATCHDOG_MAIL !== 'true' || !env.PRAXIS_DB) return;
  const db = env.PRAXIS_DB;
  const at = now.toISOString();
  const { results } = await db.prepare<Scan>(`SELECT * FROM ${sourceTable} WHERE next_run<=? AND ${active}
    ORDER BY next_run,account_id,mode,mailbox_id LIMIT 8`).bind(at).all();
  for (const row of results) {
    const keys = [row.account_id,row.mode,row.mailbox_id];
    const lease = crypto.randomUUID();
    const claimed = await db.prepare(`UPDATE ${sourceTable} SET next_run=?,lease=?
      WHERE account_id=? AND mode=? AND mailbox_id=? AND next_run<=? AND ${active} RETURNING lease`)
      .bind(asIso(+now+15*60_000),lease,...keys,at).first();
    if (!claimed) continue;
    const record = await db.prepare<Scan>(`SELECT * FROM ${sourceTable}
      WHERE account_id=? AND mode=? AND mailbox_id=? AND lease=?`).bind(...keys,lease).first();
    if (!record) continue;
    let more = false;
    try {
      const query = {since:record.live_since,cursor:record.cursor ? JSON.parse(record.cursor) : null};
      const result = scanResult(await scanSource(env,record,query,fetcher),query.cursor);
      await savePage(db,record,lease,result,now,false);
      more = result.more;
    } catch {
      const delay = Math.min(24,2**Math.min(record.failures,5));
      await db.prepare(`UPDATE ${sourceTable} SET lease=NULL,failures=failures+1,next_run=?
        WHERE account_id=? AND mode=? AND mailbox_id=? AND lease=?`)
        .bind(asIso(+now+delay*60*60_000),...keys,lease).run();
      continue;
    }
    if (!more && !record.history_done && (!record.history_retry_at || record.history_retry_at <= at)) {
      try {
        const query = {since:record.since,before:record.live_since,
          cursor:record.history_cursor ? JSON.parse(record.history_cursor) : null};
        const result = scanResult(await scanSource(env,record,query,fetcher),query.cursor);
        await savePage(db,record,lease,result,now,true);
      } catch {
        const delay = Math.min(24,2**Math.min(record.history_failures,5));
        await db.prepare(`UPDATE ${sourceTable} SET history_failures=history_failures+1,history_retry_at=?
          WHERE account_id=? AND mode=? AND mailbox_id=? AND lease=?`).bind(asIso(+now+delay*60*60_000),...keys,lease).run();
      }
    }
    await db.prepare(`UPDATE ${sourceTable} SET lease=NULL,next_run=?
      WHERE account_id=? AND mode=? AND mailbox_id=? AND lease=?`)
      .bind(more ? at : asIso(+now+60*60_000),...keys,lease).run();
  }
}

export async function mailEvidenceList(db: Database, account: string) {
  const { results } = await db.prepare<{ data: string; id: string; state: string; created_at: string; updated_at: string; source_count: number }>(`SELECT evidence.id,evidence.data,evidence.state,evidence.created_at,evidence.updated_at,
    (SELECT count(*) FROM praxis_watchdog_mail_matches WHERE account_id=evidence.account_id AND evidence_id=evidence.id) AS source_count
    FROM ${evidenceTable} evidence WHERE account_id=? ORDER BY state='pending' DESC,created_at DESC,id LIMIT 120`).bind(account).all();
  return results.map(({data,...rest}) => ({...JSON.parse(data),...rest}));
}
export async function reviewEvidence(db: Database, account: string, id: string, state: string, at: string) {
  return Boolean(await db.prepare(`UPDATE ${evidenceTable} SET state=?,updated_at=?
    WHERE account_id=? AND id=? AND state='pending' RETURNING id`).bind(state,at,account,id).first()
    ?? await db.prepare(`SELECT id FROM ${evidenceTable} WHERE account_id=? AND id=? AND state=?`).bind(account,id,state).first());
}
export async function purgeMailEvidence(db: Database, now: Date) {
  const day = now.toISOString().slice(0,10);
  await db.prepare(`DELETE FROM ${evidenceTable} AS evidence WHERE updated_at<COALESCE((
    SELECT date(?,'-' || json_extract(data,'$.retentionDays') || ' days')
    FROM praxis_watchdog_settings WHERE account_id=evidence.account_id),?)`).bind(day,addDays(day,-defaultSettings.retentionDays)).run();
}
