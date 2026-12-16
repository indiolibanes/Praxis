import type { Database, Row } from '../../persistence-types';
import type { Preferences, Subscription, dispute, transaction } from './model';

type Stored = Row & { data: string };
type Metadata = { id: string; revision: number; created_at: string; updated_at: string };
type Linked<T> = T & { id: string; subscription_id: string };
type RecordData = Subscription & Metadata;

import { defaultSettings } from './model';

export const tables = {
  subscriptions:'praxis_watchdog_subscriptions',
  cases:'praxis_watchdog_cases',
  ledger:'praxis_watchdog_ledger',
  settings:'praxis_watchdog_settings',
  alerts:'praxis_watchdog_alerts',
  audit:'praxis_watchdog_audit',
  evidence:'praxis_watchdog_evidence',
  mail_sources:'praxis_watchdog_mail_sources',
  mail_matches:'praxis_watchdog_mail_matches',
  digests:'praxis_watchdog_digests',
  push_devices:'praxis_watchdog_push_devices',
} as const;

export function unpack<T extends object = Record<string, unknown>>(row: Stored): T;
export function unpack<T extends object = Record<string, unknown>>(row: Stored | null): T | null;
export function unpack<T extends object>(row: Stored | null): T | null {
  if (!row) return null;
  const { data, request_hash, account_id, ...metadata } = row;
  return { ...JSON.parse(data), ...metadata };
}
export async function settingsFor(db: Database, account: string) {
  const stored = unpack<Preferences & { revision: number }>(await db.prepare<Stored>('SELECT * FROM praxis_watchdog_settings WHERE account_id=?').bind(account).first());
  return {...defaultSettings,revision:0,...stored};
}
export async function getRecord(db: Database, table: string, account: string, id: string) {
  return db.prepare<Stored>(`SELECT * FROM ${table} WHERE account_id=? AND id=?`).bind(account,id).first();
}
export function listRecords(db: Database, table: typeof tables.subscriptions, account: string): Promise<RecordData[]>;
export function listRecords(db: Database, table: typeof tables.cases, account: string): Promise<Linked<ReturnType<typeof dispute>>[]>;
export function listRecords(db: Database, table: typeof tables.ledger, account: string): Promise<Linked<ReturnType<typeof transaction>>[]>;
export function listRecords(db: Database, table: string, account: string, id?: string | null): Promise<Record<string, unknown>[]>;
export async function listRecords(db: Database, table: string, account: string, id?: string | null) {
  const filter = id == null ? '' : ' AND subscription_id=?';
  const args = id == null ? [account] : [account,id];
  const { results } = await db.prepare<Stored>(`SELECT * FROM ${table} WHERE account_id=?${filter} ORDER BY created_at DESC,id`)
    .bind(...args).all();
  return results.map(unpack);
}
export async function fingerprint(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
}
export async function exportAccount(db: Database, account: string) {
  const results = await db.batch(Object.entries(tables).map(([key,table]) =>
    db.prepare(`SELECT ${key === 'push_devices' ? 'id,created_at' : '*'} FROM ${table} WHERE account_id=?`).bind(account)));
  return Object.fromEntries(Object.keys(tables).map((key,index) => [
    key,results[index]!.results.map(row => key === 'mail_sources' ? publicSource(row) : key === 'digests' ? publicDigest(row) : row.data ? unpack(row as Stored) : omitAccount(row)),
  ]));
}
function publicSource(row: Row) {
  const { cursor, history_cursor, lease, ...record } = row;
  return omitAccount(record);
}
function publicDigest(row: Row) {
  const {recipient_hash,...record} = row;
  return omitAccount(record);
}
export function omitAccount(row: Row) {
  const { account_id, ...record } = row;
  return record;
}
export async function eraseAccount(db: Database, account: string) {
  await db.batch([tables.subscriptions,tables.settings,tables.mail_sources,tables.evidence,tables.push_devices,tables.digests,tables.audit].map(table =>
    db.prepare(`DELETE FROM ${table} WHERE account_id=?`).bind(account)));
}
