// Generated from web/praxis/mail-accounts.mts by scripts/mail-runtime.mjs.
import { maxMailboxes, WebmailError } from "../../src/webmail-contract.mjs";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const fromHex = (data) => Uint8Array.from(data.match(/../g), (byte) => parseInt(byte, 16));
const toHex = (data) => Array.from(data, (byte) => byte.toString(16).padStart(2, "0")).join("");
const active = "SELECT 1 FROM praxis_accounts WHERE id = ? AND status = 'active'";
export function mailKey(value) {
  if (!/^[\da-f]{64}$/i.test(value || "")) return null;
  return crypto.subtle.importKey("raw", fromHex(value), "AES-GCM", false, ["encrypt", "decrypt"]);
}
function cipher(account, id, iv) {
  return { name: "AES-GCM", iv, additionalData: encoder.encode("praxis-webmail-v1:" + account + ":" + id) };
}
async function seal(key, account, id, input) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(cipher(account, id, iv), key, encoder.encode(JSON.stringify(input)));
  return toHex(iv) + "." + toHex(new Uint8Array(bytes));
}
export async function openMailbox(key, account, row) {
  const [iv, stored] = row.credentials.split(".");
  const bytes = await crypto.subtle.decrypt(cipher(account, row.id, fromHex(iv)), key, fromHex(stored));
  return { email: row.email, provider: row.provider, settings: JSON.parse(decoder.decode(bytes)) };
}
export async function listMailboxes(db, account) {
  const { results } = await db.prepare(`SELECT id,email,label,provider FROM praxis_webmail_mailboxes
    WHERE account_id=? AND EXISTS (${active}) ORDER BY created_at,id`).bind(account, account).all();
  return results;
}
export function findMailbox(db, account, id) {
  return db.prepare(`SELECT id,email,label,provider,credentials FROM praxis_webmail_mailboxes
    WHERE account_id=? AND id=? AND EXISTS (${active})`).bind(account, id, account).first();
}
export async function addMailbox(db, key, account, box, limit = maxMailboxes) {
  const { email, label, provider, settings } = box;
  const id = crypto.randomUUID();
  const credentials = await seal(key, account, id, settings);
  const row = await db.prepare(`INSERT INTO praxis_webmail_mailboxes(account_id,id,email,label,provider,credentials)
    SELECT ?,?,?,?,?,?
    WHERE EXISTS (${active}) AND (SELECT count(*) FROM praxis_webmail_mailboxes WHERE account_id=?) < ?
    ON CONFLICT(account_id,email) DO NOTHING RETURNING id,email,label,provider`).bind(account, id, email, label, provider, credentials, account, account, limit).first();
  if (row) return row;
  const existing = await listMailboxes(db, account);
  if (existing.some((row2) => row2.email.toLowerCase() === email.toLowerCase())) {
    throw new WebmailError("mail_duplicate", 409);
  }
  if (existing.length >= limit) throw new WebmailError("mail_limit", 409);
  throw new WebmailError("account_required", 403);
}
export function renameMailbox(db, account, id, label) {
  return db.prepare(`UPDATE praxis_webmail_mailboxes SET label=?
    WHERE account_id=? AND id=? AND EXISTS (${active}) RETURNING id,email,label,provider`).bind(label, account, id, account).first();
}
export async function removeMailbox(db, account, id) {
  const row = await db.prepare(`DELETE FROM praxis_webmail_mailboxes
    WHERE account_id=? AND id=? AND EXISTS (${active}) RETURNING id`).bind(account, id, account).first();
  return Boolean(row);
}
export async function reserveSend(db, account, id, requestId) {
  const row = await db.prepare(`INSERT INTO praxis_webmail_sends(account_id,mailbox_id,request_id,state)
    SELECT ?,?,?,'pending'
    WHERE EXISTS (${active}) AND EXISTS (SELECT 1 FROM praxis_webmail_mailboxes WHERE account_id=? AND id=?)
    ON CONFLICT DO NOTHING RETURNING request_id`).bind(account, id, requestId, account, account, id).first();
  return Boolean(row);
}
export function recordSend(db, account, id, requestId, state) {
  return db.prepare(`UPDATE praxis_webmail_sends SET state=?
    WHERE account_id=? AND mailbox_id=? AND request_id=? AND state='pending'`).bind(state, account, id, requestId).run();
}
