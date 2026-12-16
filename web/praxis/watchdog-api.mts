import type { Database, Statement, Row } from '../../src/persistence-types';

type Environment = Parameters<typeof mailSources>[0] & Parameters<typeof pushStatus>[0] & { PRAXIS_DB: Database };
type Identity = { account?: string; role: string };
type Collection = 'subscriptions' | 'cases' | 'ledger';
type Editable = Exclude<Collection,'ledger'>;
type Payload = Parameters<typeof subscription>[0];
type Create = { id: string; subscriptionId?: string; data: Payload };
type Update = { revision: number; data: Payload };
type Alert = { subscriptionId: string; kind: string; dueOn: string; offsetDays: number; action: string; until?: unknown };
type FinancialState = Parameters<typeof financialSummary>[0];
type Receipt = ReturnType<typeof dispute>;
type Entry = ReturnType<typeof transaction>;
type Plan = ReturnType<typeof subscription>;

// The path selects one validator. The other variants have no receipt or ledger timestamps.
type Created = (Plan | Receipt | Entry) & { receivedAt?: Receipt['receivedAt']; occurredAt?: Entry['occurredAt'] };
type Edited = (Plan | Receipt) & Partial<Pick<Receipt,'kind' | 'receivedAt' | 'receivedAmount'>>;

import { latestDigest, pushStatus, registerPush, revokePush } from '../../src/domain/watchdog/notifications';
import { financialCalendar, financialSummary } from '../../src/domain/watchdog/finance';
import { feedBody, feedJson } from '../../src/domain/feed-http';
import { recordId, watchdogPrefix, watchdogWrite } from '../../src/domain/watchdog/contract';
import { choice, date, daysBetween, dispute, fields, instant, integer, localDay, settings, subscription, transaction } from '../../src/domain/watchdog/model';
import { configureSource, mailEvidenceList, mailSources, reviewEvidence } from '../../src/domain/watchdog/mail-store';
import { insertAlerts } from '../../src/domain/watchdog/sentinel';
import { eraseAccount, exportAccount, fingerprint, getRecord, listRecords, omitAccount, settingsFor, tables, unpack } from '../../src/domain/watchdog/store';

const error = (status: number, code: string) => feedJson({error:code},status);
const notFound = () => error(404,'not_found');
const conflict = () => error(409,'revision_conflict');

async function create(db: Database, account: string, path: Collection, input: Create, now: Date) {
  const table = tables[path];
  const detached = path === 'subscriptions';
  const { id, subscriptionId, ...payload } = fields(input,detached ? ['id','data'] : ['id','subscriptionId','data']);
  if (!recordId(id ?? '') || (!detached && !recordId(subscriptionId ?? ''))) throw new TypeError('invalid_id');
  const data: Created = path === 'subscriptions' ? subscription(payload.data)
    : path === 'cases' ? dispute(payload.data) : transaction(payload.data);
  if (path === 'ledger') {
    if (!data.occurredAt) throw new TypeError('date_required');
    const prefs = await settingsFor(db,account);
    if (data.occurredAt > (data.occurredAt.length === 10 ? localDay(now,prefs.timeZone) : now.toISOString())) {
      throw new TypeError('future_ledger');
    }
  }
  if (data.receivedAt && data.receivedAt > now.toISOString()) throw new TypeError('future_receipt');
  const hash = await fingerprint([subscriptionId ?? null,data]);
  const at = now.toISOString();
  const insert = detached
    ? db.prepare(`INSERT INTO ${table}(account_id,id,data,request_hash,created_at,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(account_id,id) DO NOTHING RETURNING id`).bind(account,id,JSON.stringify(data),hash,at,at)
    : db.prepare(`INSERT INTO ${table}(account_id,id,subscription_id,data,request_hash,created_at${path === 'cases' ? ',updated_at' : ''})
      SELECT account_id,?,?,?,?${path === 'cases' ? ',?,?' : ',?'}
      FROM ${tables.subscriptions} WHERE account_id=? AND id=?
      ON CONFLICT(account_id,id) DO NOTHING RETURNING id`).bind(id,subscriptionId!,JSON.stringify(data),hash,at,...(path === 'cases' ? [at] : []),account,subscriptionId!);
  const writes: [Statement<Row>, ...Statement<Row>[]] = [insert];
  if (detached) writes.push(...insertAlerts(db,account,{id,revision:1,data:JSON.stringify(data),requestHash:hash},await settingsFor(db,account),now));
  const [result] = await db.batch(writes);
  const saved = await getRecord(db,table,account,id);
  if (!saved) return notFound();
  if (saved.request_hash !== hash) return error(409,'idempotency_conflict');
  return feedJson(unpack(saved),result.results?.length === 1 ? 201 : 200);
}

async function update(db: Database, account: string, path: Editable | 'settings', id: string | undefined, input: Update, now: Date) {
  const at = now.toISOString();
  const { revision, data:inputData } = fields(input,['revision','data']);
  integer(revision,path === 'settings' ? 0 : 1,Number.MAX_SAFE_INTEGER-1);
  if (path === 'settings') {
    const data = JSON.stringify(settings(inputData));
    const result = revision === 0
      ? await db.prepare(`INSERT INTO ${tables.settings} VALUES(?,1,?,?)
        ON CONFLICT(account_id) DO NOTHING RETURNING revision`).bind(account,data,at).first()
      : await db.prepare(`UPDATE ${tables.settings} SET revision=revision+1,data=?,updated_at=?
        WHERE account_id=? AND revision=? RETURNING revision`).bind(data,at,account,revision).first();
    return result ? feedJson(await settingsFor(db,account)) : conflict();
  }
  const table = tables[path];
  const existing = await getRecord(db,table,account,id!);
  if (!existing) return notFound();
  if (existing.revision !== revision) return conflict();
  const detached = path === 'subscriptions';
  const data: Edited = detached ? subscription(inputData) : dispute(inputData);
  if (data.receivedAt && data.receivedAt > at) throw new TypeError('future_receipt');
  if (!detached) {
    const prior = unpack<Receipt>(existing);
    if (prior.kind !== data.kind) return error(409,'case_kind_fixed');
    if (prior.status === 'received' && (data.status !== 'received' || data.receivedAt !== prior.receivedAt
      || JSON.stringify(data.receivedAmount) !== JSON.stringify(prior.receivedAmount)
      || JSON.stringify(data.amount) !== JSON.stringify(prior.amount))) return error(409,'receipt_already_confirmed');
  }
  const serialized = JSON.stringify(data);
  const writes: [Statement<Row>, ...Statement<Row>[]] = [db.prepare(`UPDATE ${table} SET revision=revision+1,data=?,updated_at=?
    WHERE account_id=? AND id=? AND revision=? RETURNING id`).bind(serialized,at,account,id!,revision)];
  if (detached) writes.push(...insertAlerts(db,account,{id:id!,revision:revision+1,data:serialized,updatedAt:at},await settingsFor(db,account),now));
  const [result] = await db.batch(writes);
  return result.results?.length === 1 ? feedJson(unpack(await getRecord(db,table,account,id!))) : conflict();
}

async function listAlerts(db: Database, account: string, now: Date) {
  const at = now.toISOString();
  const prefs = await settingsFor(db,account);
  const day = localDay(now,prefs.timeZone);
  const { results } = await db.prepare(`SELECT alert.* FROM ${tables.alerts} alert
    WHERE account_id=? AND due_on>=? AND state IN ('open','snoozed')
    AND (snoozed_until IS NULL OR snoozed_until<=?)
    AND offset_days=(SELECT min(newer.offset_days) FROM ${tables.alerts} newer
      WHERE newer.account_id=alert.account_id AND newer.subscription_id=alert.subscription_id
      AND newer.kind=alert.kind AND newer.due_on=alert.due_on)
    ORDER BY due_on,subscription_id,kind`).bind(account,day,at).all();
  return results.map(omitAccount);
}

async function setAlert(db: Database, account: string, input: Alert, now: Date) {
  fields(input,['subscriptionId','kind','dueOn','offsetDays','action','until']);
  const { subscriptionId, dueOn, offsetDays, action } = input;
  if (!recordId(subscriptionId ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(dueOn ?? '')) throw new TypeError('invalid_alert');
  choice(input.kind,['renewal','trial']);
  choice(action,['snoozed','resolved','dismissed']);
  integer(offsetDays,0,365);
  const at = now.toISOString();
  const until = instant(input.until);
  if (action === 'snoozed' ? !until || until <= at || until > new Date(+now + 30*86_400_000).toISOString() : until != null) {
    throw new TypeError('invalid_snooze');
  }
  const keys = [account,subscriptionId,input.kind,dueOn,offsetDays];
  const where = 'account_id=? AND subscription_id=? AND kind=? AND due_on=? AND offset_days=?';
  const row = await db.prepare(`UPDATE ${tables.alerts} SET state=?,snoozed_until=?,updated_at=?
    WHERE ${where} AND state IN ('open','snoozed') RETURNING *`).bind(action,until,at,...keys).first();
  if (row) return feedJson(omitAccount(row));
  const saved = await db.prepare(`SELECT * FROM ${tables.alerts} WHERE ${where}`).bind(...keys).first();
  return saved?.state === action ? feedJson(omitAccount(saved)) : saved ? conflict() : notFound();
}

export async function watchdogApi(request: Request, env: Environment, identity: Identity | null | undefined, path: string, now = new Date(), fetcher = fetch) {
  const { PRAXIS_DB:db } = env;
  if (env.PRAXIS_WATCHDOG_ENABLED !== 'true' || !db) return error(503,'watchdog_unavailable');
  if (!identity?.account || !['owner','member'].includes(identity.role)) return error(403,'account_required');
  const account = identity.account;
  const url = new URL(request.url);
  if (request.method !== 'GET' && (request.headers.get('Origin') !== url.origin
      || !url.pathname.startsWith(watchdogPrefix) || !watchdogWrite(request.method,path))) return error(403,'write_denied');
  const [area,id,extra] = path.split('/') as [string, string?, ...string[]];
  if (extra || (id && !recordId(id))) return notFound();
  try {
    if (request.method === 'GET') {
      if (path === 'summary' || path === 'calendar') {
        const [subscriptions,cases,ledger,settings] = await Promise.all([
          listRecords(db,tables.subscriptions,account),listRecords(db,tables.cases,account),
          listRecords(db,tables.ledger,account),settingsFor(db,account),
        ]);
        const today = localDay(now,settings.timeZone);
        const data: FinancialState = {subscriptions,cases,ledger,settings};
        if (path === 'summary') return feedJson(financialSummary(data,today));
        const from = date(url.searchParams.get('from'));
        const to = date(url.searchParams.get('to'));
        if (!from || !to || daysBetween(from,to) < 0 || daysBetween(from,to) > 366) throw new TypeError('invalid_calendar_range');
        return feedJson({today,items:financialCalendar(data,from,to,today).map(({item,...event}) => ({
          ...event,subscriptionId:item.id,service:item.name,
        }))});
      }
      if (path === 'evidence') return feedJson({items:await mailEvidenceList(db,account)});
      if (path === 'mail-sources') {
        const enabled = env.PRAXIS_WATCHDOG_MAIL === 'true';
        return feedJson({enabled,items:enabled ? await mailSources(env,account,fetcher) : []});
      }
      if (path === 'push') return feedJson(pushStatus(env));
      if (path === 'digest') return feedJson({latest:await latestDigest(db,account)});
      if (path === 'settings') return feedJson(await settingsFor(db,account));
      if (path === 'alerts') return feedJson({items:await listAlerts(db,account,now)});
      if (path === 'data') return feedJson(await exportAccount(db,account));
      if (['subscriptions','cases','ledger'].includes(area)) {
        if (id) {
          const record = await getRecord(db,tables[area as Collection],account,id);
          return record ? feedJson(unpack(record)) : notFound();
        }
        const subscriptionId = url.searchParams.get('subscriptionId');
        if (subscriptionId != null && (area === 'subscriptions' || !recordId(subscriptionId))) throw new TypeError('invalid_id');
        return feedJson({items:await listRecords(db,tables[area as Collection],account,subscriptionId)});
      }
      return notFound();
    }
    const input = await feedBody(request) as Record<string, unknown>;
    if (request.method === 'POST') return await create(db,account,path as Collection,input as Create,now);
    if (path === 'push') {
      if (request.method === 'DELETE') {
        await revokePush(db,account,input);
        return feedJson({revoked:true});
      }
      if (!pushStatus(env).enabled) return error(503,'push_unavailable');
      const device = await registerPush(env,account,input as Parameters<typeof registerPush>[2],now);
      return device ? feedJson({registered:true}) : error(409,'push_limit');
    }
    if (path === 'mail-sources') {
      if (env.PRAXIS_WATCHDOG_MAIL !== 'true') return error(503,'mail_unavailable');
      fields(input,['mode','mailboxId','enabled','lookbackDays','restart']);
      choice(input.mode,['workspace','legacy']);
      if (typeof input.mailboxId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.mailboxId) ||
          typeof input.enabled !== 'boolean' || (input.restart != null && typeof input.restart !== 'boolean')) {
        throw new TypeError('invalid_source');
      }
      integer(input.lookbackDays,1,180);
      if (!await configureSource(env,account,input as Parameters<typeof configureSource>[2],now,fetcher)) return notFound();
      return feedJson({items:await mailSources(env,account,fetcher)});
    }
    if (area === 'evidence' && request.method === 'PATCH') {
      const state = choice(fields(input,['state']).state,['reviewed','dismissed']);
      return (await reviewEvidence(db,account,id!,state,now.toISOString())) ? feedJson({id,state}) : notFound();
    }
    if (request.method === 'PUT') return await update(db,account,area as Editable | 'settings',id,input as Update,now);
    if (request.method === 'PATCH') return await setAlert(db,account,input as Alert,now);
    if (path === 'data') {
      if (fields(input,['confirm']).confirm !== 'erase_watchdog_data') throw new TypeError('confirmation_required');
      await eraseAccount(db,account);
      return feedJson({deleted:true});
    }
    const revision = integer(fields(input,['revision']).revision,1,Number.MAX_SAFE_INTEGER);
    const result = await db.prepare(`DELETE FROM ${tables.subscriptions} WHERE account_id=? AND id=? AND revision=? RETURNING id`)
      .bind(account,id!,revision).first();
    if (result) return feedJson({deleted:true});
    return (await getRecord(db,tables.subscriptions,account,id!)) ? conflict() : notFound();
  } catch (cause) {
    if (cause instanceof TypeError) return error(400,'invalid_watchdog_input');
    return error(503,'watchdog_unavailable');
  }
}
