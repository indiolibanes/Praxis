import type { Database } from '../../persistence-types';
import type { Preferences } from './model';

type Environment = {
  PRAXIS_DB: Database;
  PRAXIS_WATCHDOG_ENABLED?: string;
  PRAXIS_WATCHDOG_PUSH?: string;
  PRAXIS_WATCHDOG_PUSH_KEY?: string;
  PRAXIS_WATCHDOG_VAPID_PUBLIC?: string;
  PRAXIS_WATCHDOG_VAPID_PRIVATE?: string;
  PRAXIS_WATCHDOG_VAPID_SUBJECT?: string;
  PRAXIS_WATCHDOG_EMAIL_ALIASES?: string;
  PRAXIS_WATCHDOG_EMAIL?: string;
  PRAXIS_WATCHDOG_DIGEST_KEY?: string;
  PRAXIS_WATCHDOG_DIGEST_FROM?: string;
};
type Delivery = {
  account_id: string; device_id: string; subscription_id: string; kind: string; due_on: string;
  offset_days: number; zone: string | null; attempts: number; status: string; superseded: number;
  alert_state: string; state: string; next_run: string; snoozed_until: string | null; encrypted: string;
};
type Digest = {
  account_id: string; data: string | null; email: string; period: string; email_state: string;
  next_run: string; recipient_hash: string | null; status: string; attempts: number; created_at: string;
};
type PushInput = { keys: { p256dh?: unknown; auth?: unknown }; endpoint?: unknown };

import { buildPushPayload } from '@block65/webcrypto-web-push';
import { normalizeEmail } from '../accounts';
import { mailKey } from '../../../web/praxis/mail-accounts.mjs';
import { addDays, defaultSettings, fields, localDay } from './model';
import { projectedRenewals } from './finance';
import { fingerprint, listRecords, tables } from './store';

const devices = 'praxis_watchdog_push_devices';
const outbox = 'praxis_watchdog_push_deliveries';
const digests = 'praxis_watchdog_digests';
const alertTable = 'praxis_watchdog_alerts';
const at = (now: Date) => now.toISOString();
const after = (now: Date, ms: number) => new Date(+now+ms).toISOString();
const hour = 3_600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const url64 = /^[A-Za-z0-9_-]+$/;
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const bytesOf = (text: string) => Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),char => char.charCodeAt(0));

function endpoint(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) throw new TypeError('invalid_push_endpoint');
  const url = new URL(value);
  const allowed = url.hostname === 'fcm.googleapis.com' && url.pathname.startsWith('/fcm/send/')
    || url.hostname === 'updates.push.services.mozilla.com' && url.pathname.startsWith('/wpush/')
    || url.hostname === 'web.push.apple.com'
    || /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname);
  if (!allowed || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || url.search || url.pathname.length < 8) {
    throw new TypeError('invalid_push_endpoint');
  }
  return url.href;
}

function subscriptionData(input: PushInput) {
  fields(input,['endpoint','keys','expirationTime']);
  fields(input.keys,['p256dh','auth']);
  const { p256dh,auth } = input.keys;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length !== 87 || auth.length !== 22
    || !url64.test(p256dh) || !url64.test(auth) || bytesOf(p256dh)[0] !== 4) throw new TypeError('invalid_push_key');
  return {endpoint:endpoint(input.endpoint),keys:{p256dh,auth}};
}

type Vapid = { publicKey: string; privateKey: string | undefined; subject: string | undefined };
function vapidConfig(env: Environment, delivery: true): { publicKey: string; privateKey: string; subject: string } | null;
function vapidConfig(env: Environment): Vapid | null;
function vapidConfig(env: Environment, delivery = false) {
  const publicKey = env.PRAXIS_WATCHDOG_VAPID_PUBLIC;
  if (env.PRAXIS_WATCHDOG_PUSH !== 'true' || !/^[A-Za-z0-9_-]{87}$/.test(publicKey ?? '')
    || !/^[a-f0-9]{64}$/i.test(env.PRAXIS_WATCHDOG_PUSH_KEY ?? '')) return null;
  const privateKey = env.PRAXIS_WATCHDOG_VAPID_PRIVATE;
  const subject = env.PRAXIS_WATCHDOG_VAPID_SUBJECT;
  if (delivery && (!/^[A-Za-z0-9_-]{43}$/.test(privateKey ?? '') || !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject ?? ''))) return null;
  return {publicKey,privateKey,subject};
}
export function pushStatus(env: Environment) {
  const config = vapidConfig(env);
  return config ? {enabled:true,publicKey:config.publicKey} : {enabled:false};
}
async function pushCrypto(env: Environment, account: string, id: string, iv: Uint8Array<ArrayBuffer>) {
  const key = await mailKey(env.PRAXIS_WATCHDOG_PUSH_KEY);
  if (!key) throw new Error('push_key_unavailable');
  const cipher = {name:'AES-GCM',iv,additionalData:encoder.encode('praxis-watchdog-push:'+account+':'+id)};
  return {cipher,key};
}
async function encryptedPush(env: Environment, account: string, id: string, data: ReturnType<typeof subscriptionData>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const {cipher,key} = await pushCrypto(env,account,id,iv);
  return encode(iv)+'.'+encode(new Uint8Array(await crypto.subtle.encrypt(cipher,key,encoder.encode(JSON.stringify(data)))));
}
async function openPush(env: Environment, account: string, id: string, encrypted: string) {
  const [iv,body] = encrypted.split('.');
  const {cipher,key} = await pushCrypto(env,account,id,bytesOf(iv!));
  return subscriptionData(JSON.parse(decoder.decode(await crypto.subtle.decrypt(cipher,key,bytesOf(body!)))));
}

export async function registerPush(env: Environment, account: string, input: PushInput, now: Date) {
  if (!pushStatus(env).enabled) return null;
  const data = subscriptionData(input);
  await crypto.subtle.importKey('raw',bytesOf(data.keys.p256dh),{name:'ECDH',namedCurve:'P-256'},false,[]);
  const db = env.PRAXIS_DB;
  const id = await fingerprint(data.endpoint);
  const encrypted = await encryptedPush(env,account,id,data);
  return db.prepare(`INSERT INTO ${devices} SELECT ?,?,?,? WHERE EXISTS (
    SELECT 1 FROM praxis_accounts WHERE id=? AND status='active'
  ) AND ((SELECT COUNT(*) FROM ${devices} WHERE account_id=?) < 5 OR EXISTS (
    SELECT 1 FROM ${devices} WHERE account_id=? AND id=?))
    ON CONFLICT(account_id,id) DO UPDATE SET encrypted=excluded.encrypted RETURNING id`)
    .bind(account,id,encrypted,at(now),account,account,account,id).first();
}
export async function revokePush(db: Database, account: string, input: { endpoint?: unknown }) {
  const id = await fingerprint(endpoint(fields(input,['endpoint']).endpoint));
  await db.prepare(`DELETE FROM ${devices} WHERE account_id=? AND id=?`).bind(account,id).run();
}
function deliveryKey(row: Delivery) {
  return [row.account_id,row.device_id,row.subscription_id,row.kind,row.due_on,row.offset_days];
}
const hasNewerAlert = `EXISTS (SELECT 1 FROM ${alertTable} n WHERE n.account_id=a.account_id
  AND n.subscription_id=a.subscription_id AND n.kind=a.kind AND n.due_on=a.due_on AND n.offset_days<a.offset_days)`;

async function deliverPush(env: Environment, now: Date, fetcher: typeof fetch) {
  const config = vapidConfig(env,true);
  if (!config) return;
  const db = env.PRAXIS_DB;
  const stamp = at(now);
  await db.prepare(`INSERT INTO ${outbox}(account_id,device_id,subscription_id,kind,due_on,offset_days,next_run)
    SELECT a.account_id,d.id,a.subscription_id,a.kind,a.due_on,a.offset_days,? FROM ${alertTable} a
    JOIN ${devices} d ON d.account_id=a.account_id AND d.created_at<=a.created_at
    JOIN praxis_accounts u ON u.id=a.account_id AND u.status='active'
    WHERE a.due_on>=? AND a.state IN ('open','snoozed') AND (a.snoozed_until IS NULL OR a.snoozed_until<=?)
      AND NOT ${hasNewerAlert}
    ON CONFLICT DO NOTHING`).bind(stamp,addDays(stamp.slice(0,10),-1),stamp).run();
  const {results} = await db.prepare<Delivery>(`SELECT q.*, d.encrypted, a.state AS alert_state, a.snoozed_until,
    ${hasNewerAlert} AS superseded, u.status, json_extract(p.data,'$.timeZone') AS zone
    FROM ${outbox} q JOIN ${devices} d ON q.account_id=d.account_id AND q.device_id=d.id
    JOIN ${alertTable} a USING(account_id,subscription_id,kind,due_on,offset_days)
    JOIN praxis_accounts u ON u.id=q.account_id
    LEFT JOIN praxis_watchdog_settings p ON p.account_id=q.account_id
    WHERE q.state IN ('queued','sending') AND q.next_run<=?
    ORDER BY q.next_run,q.due_on LIMIT 12`).bind(stamp).all();
  const keyWhere = 'account_id=? AND device_id=? AND subscription_id=? AND kind=? AND due_on=? AND offset_days=?';
  for (const row of results) {
    const ids = deliveryKey(row);
    const zone = row.zone ?? defaultSettings.timeZone;
    if (row.attempts >= 3 || row.status !== 'active' || row.superseded || row.due_on < localDay(now,zone)
      || ['dismissed','resolved'].includes(row.alert_state)) {
      await db.prepare(`UPDATE ${outbox} SET state='expired' WHERE ${keyWhere} AND state=? AND next_run=?`)
        .bind(...ids,row.state,row.next_run).run();
      continue;
    }
    if (row.snoozed_until! > stamp) {
      await db.prepare(`UPDATE ${outbox} SET state='queued',next_run=? WHERE ${keyWhere} AND state=? AND next_run=?`)
        .bind(row.snoozed_until,...ids,row.state,row.next_run).run();
      continue;
    }
    const lease = after(now,hour);
    const claim = await db.prepare<{ attempts: number }>(`UPDATE ${outbox} SET state='sending',next_run=?,attempts=attempts+1
      WHERE ${keyWhere} AND state=? AND next_run=? AND EXISTS (SELECT 1 FROM praxis_accounts WHERE id=? AND status='active')
      RETURNING attempts`).bind(lease,...ids,row.state,row.next_run,row.account_id).first();
    if (!claim) continue;
    let state = 'queued';
    try {
      const subscription = await openPush(env,row.account_id,row.device_id,row.encrypted);
      const topic = (await fingerprint(ids)).slice(0,32);
      // The pinned push library reads only endpoint and keys. We deliberately
      // discard expirationTime at registration and never persist it.
      const request = await buildPushPayload({data:{topic},options:{ttl:3600,urgency:'normal',topic}}, subscription as Parameters<typeof buildPushPayload>[1],config);
      const response = await fetcher(subscription.endpoint,{...request,redirect:'error',signal:AbortSignal.timeout(10_000)});
      await response.body?.cancel();
      if (response.status === 404 || response.status === 410) {
        await db.prepare(`DELETE FROM ${devices} WHERE account_id=? AND id=? AND encrypted=?`)
          .bind(row.account_id,row.device_id,row.encrypted).run();
        continue;
      }
      if (response.ok) state = 'sent';
      else if (response.status !== 429 && response.status < 500) state = 'expired';
    } catch { /* Keep the same topic for a bounded retry. */ }
    await db.prepare(`UPDATE ${outbox} SET state=?,next_run=? WHERE ${keyWhere} AND state='sending' AND next_run=?`)
      .bind(claim.attempts >= 3 && state === 'queued' ? 'expired' : state,after(now,claim.attempts*hour),...ids,lease).run();
  }
}

function approvedRecipient(env: Environment, account: string, email: string, priorityEmail: string | null | undefined) {
  if (!priorityEmail) return null;
  let allowed = null;
  try { allowed = JSON.parse(env.PRAXIS_WATCHDOG_EMAIL_ALIASES ?? '{}')[account]; } catch { /* Default to the verified sign-in identity. */ }
  return priorityEmail === normalizeEmail(email) || priorityEmail === normalizeEmail(allowed) ? priorityEmail : null;
}

async function createDigests(env: Environment, now: Date) {
  const db = env.PRAXIS_DB;
  const stamp = at(now);
  const { results } = await db.prepare<{ account_id: string; revision: number; data: string; email: string }>(`SELECT p.account_id,p.revision,p.data,u.email FROM praxis_watchdog_settings p
    JOIN praxis_accounts u ON u.id=p.account_id AND u.status='active'
    WHERE json_extract(p.data,'$.digest') IN ('daily','weekly')`).all();
  for (const row of results) {
    const config: Preferences = JSON.parse(row.data);
    const day = localDay(now,config.timeZone);
    const period = config.digest === 'daily' ? 'd/'+day : 'w/'+addDays(day,-((new Date(day).getUTCDay()+6)%7));
    const localHour = Number(new Intl.DateTimeFormat('en',{hour:'numeric',hourCycle:'h23',timeZone:config.timeZone}).format(now));
    if (localHour < 8) continue;
    if (await db.prepare(`SELECT 1 AS present FROM ${digests} WHERE account_id=? AND period=?`).bind(row.account_id,period).first()) continue;
    const to = approvedRecipient(env,row.account_id,row.email,config.priorityEmail);
    const email = env.PRAXIS_WATCHDOG_EMAIL === 'true' && env.PRAXIS_WATCHDOG_DIGEST_FROM
      && env.PRAXIS_WATCHDOG_DIGEST_KEY && to ? 'queued' : 'disabled';
    const recipient = email === 'queued' ? await fingerprint(to) : null;
    const subscriptions = await listRecords(db,tables.subscriptions,row.account_id);
    const upcoming = projectedRenewals(subscriptions,day,addDays(day,7)).length;
    await db.prepare(`INSERT INTO ${digests}(account_id,period,created_at,upcoming,open_alerts,email_state,recipient_hash,next_run)
      SELECT p.account_id,?,?,?,
      (SELECT count(*) FROM ${alertTable} a WHERE a.account_id=p.account_id AND a.due_on>=?
        AND a.state IN ('open','snoozed') AND (a.snoozed_until IS NULL OR a.snoozed_until<=?)
        AND NOT ${hasNewerAlert}),?,?,?
      FROM praxis_watchdog_settings p WHERE p.account_id=? AND p.revision=?
      ON CONFLICT DO NOTHING`).bind(period,stamp,upcoming,day,stamp,email,recipient,stamp,row.account_id,row.revision).run();
  }
}

async function deliverDigestEmail(env: Environment, now: Date, fetcher: typeof fetch) {
  const db = env.PRAXIS_DB;
  if (env.PRAXIS_WATCHDOG_EMAIL !== 'true' || !env.PRAXIS_WATCHDOG_DIGEST_KEY || !env.PRAXIS_WATCHDOG_DIGEST_FROM) return;
  const stamp = at(now);
  const {results} = await db.prepare<Digest>(`SELECT d.*, a.email,a.status,p.data FROM ${digests} d
    JOIN praxis_accounts a ON a.id=d.account_id LEFT JOIN praxis_watchdog_settings p ON p.account_id=d.account_id
    WHERE d.email_state IN ('queued','sending') AND d.next_run<=? ORDER BY d.next_run LIMIT 8`).bind(stamp).all();
  const where = 'account_id=? AND period=? AND email_state=? AND next_run=?';
  for (const row of results) {
    const prefs: Partial<Preferences> = row.data ? JSON.parse(row.data) : {};
    const to = approvedRecipient(env,row.account_id,row.email,prefs.priorityEmail);
    const keys = [row.account_id,row.period,row.email_state,row.next_run];
    if (!to || row.recipient_hash !== await fingerprint(to) || prefs.digest === 'off' || row.status !== 'active' || row.attempts >= 3 || row.created_at < after(now,-12*hour)) {
      await db.prepare(`UPDATE ${digests} SET email_state='expired' WHERE ${where}`).bind(...keys).run();
      continue;
    }
    const lease = after(now,hour);
    const claim = await db.prepare<{ attempts: number }>(`UPDATE ${digests} SET email_state='sending',next_run=?,attempts=attempts+1
      WHERE ${where} AND EXISTS (SELECT 1 FROM praxis_watchdog_settings WHERE account_id=? AND data=?)
      RETURNING attempts`).bind(lease,...keys,row.account_id,row.data).first();
    if (!claim) continue;
    let state = 'queued';
    try {
      const key = await fingerprint([row.account_id,row.period]);
      const response = await fetcher('https://api.resend.com/emails',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10_000),
        headers:{Authorization:'Bearer '+env.PRAXIS_WATCHDOG_DIGEST_KEY,'Content-Type':'application/json','Idempotency-Key':'watchdog/'+key},
        body:JSON.stringify({from:env.PRAXIS_WATCHDOG_DIGEST_FROM,to:[to],subject:'Praxis · Resumo de assinaturas',
          text:'Seu resumo está disponível na Praxis.\n\nhttps://praxis.indiolibanes.dev/subscriptions'}),
      });
      await response.body?.cancel();
      if (response.ok) state = 'sent';
      else if (response.status !== 429 && response.status < 500) state = 'expired';
    } catch { /* The provider idempotency key remains identical on retry. */ }
    await db.prepare(`UPDATE ${digests} SET email_state=?,next_run=? WHERE ${where}`)
      .bind(claim.attempts >= 3 && state === 'queued' ? 'expired' : state,after(now,claim.attempts*hour),
        row.account_id,row.period,'sending',lease).run();
  }
}

export async function runNotificationHub(env: Environment, now = new Date(), fetcher = fetch) {
  if (env.PRAXIS_WATCHDOG_ENABLED !== 'true' || !env.PRAXIS_DB) return;
  await Promise.all([
    deliverPush(env,now,fetcher),
    createDigests(env,now).then(() => deliverDigestEmail(env,now,fetcher)),
  ]);
}
export async function latestDigest(db: Database, account: string) {
  return db.prepare(`SELECT period,created_at,upcoming,open_alerts,email_state FROM ${digests}
    WHERE account_id=? ORDER BY created_at DESC LIMIT 1`).bind(account).first();
}
export async function purgeDigests(db: Database, now: Date) {
  const day = at(now).slice(0,10);
  await db.prepare(`DELETE FROM ${digests} AS d WHERE created_at<COALESCE((
    SELECT date(?,'-' || json_extract(data,'$.retentionDays') || ' days')
    FROM praxis_watchdog_settings WHERE account_id=d.account_id),?)`).bind(day,addDays(day,-defaultSettings.retentionDays)).run();
}
