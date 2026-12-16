// Generated from src/domain/watchdog/store.ts by scripts/domain-runtime.mjs.
import { defaultSettings } from "./model.mjs";
export const tables = {
  subscriptions: "praxis_watchdog_subscriptions",
  cases: "praxis_watchdog_cases",
  ledger: "praxis_watchdog_ledger",
  settings: "praxis_watchdog_settings",
  alerts: "praxis_watchdog_alerts",
  audit: "praxis_watchdog_audit",
  evidence: "praxis_watchdog_evidence",
  mail_sources: "praxis_watchdog_mail_sources",
  mail_matches: "praxis_watchdog_mail_matches",
  digests: "praxis_watchdog_digests",
  push_devices: "praxis_watchdog_push_devices"
};
export function unpack(row) {
  if (!row) return null;
  const { data, request_hash, account_id, ...metadata } = row;
  return { ...JSON.parse(data), ...metadata };
}
export async function settingsFor(db, account) {
  const stored = unpack(await db.prepare("SELECT * FROM praxis_watchdog_settings WHERE account_id=?").bind(account).first());
  return { ...defaultSettings, revision: 0, ...stored };
}
export async function getRecord(db, table, account, id) {
  return db.prepare(`SELECT * FROM ${table} WHERE account_id=? AND id=?`).bind(account, id).first();
}
export async function listRecords(db, table, account, id) {
  const filter = id == null ? "" : " AND subscription_id=?";
  const args = id == null ? [account] : [account, id];
  const { results } = await db.prepare(`SELECT * FROM ${table} WHERE account_id=?${filter} ORDER BY created_at DESC,id`).bind(...args).all();
  return results.map(unpack);
}
export async function fingerprint(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function exportAccount(db, account) {
  const results = await db.batch(Object.entries(tables).map(([key, table]) => db.prepare(`SELECT ${key === "push_devices" ? "id,created_at" : "*"} FROM ${table} WHERE account_id=?`).bind(account)));
  return Object.fromEntries(Object.keys(tables).map((key, index) => [
    key,
    results[index].results.map((row) => key === "mail_sources" ? publicSource(row) : key === "digests" ? publicDigest(row) : row.data ? unpack(row) : omitAccount(row))
  ]));
}
function publicSource(row) {
  const { cursor, history_cursor, lease, ...record } = row;
  return omitAccount(record);
}
function publicDigest(row) {
  const { recipient_hash, ...record } = row;
  return omitAccount(record);
}
export function omitAccount(row) {
  const { account_id, ...record } = row;
  return record;
}
export async function eraseAccount(db, account) {
  await db.batch([tables.subscriptions, tables.settings, tables.mail_sources, tables.evidence, tables.push_devices, tables.digests, tables.audit].map((table) => db.prepare(`DELETE FROM ${table} WHERE account_id=?`).bind(account)));
}
