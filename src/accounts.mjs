// Generated from src/domain/accounts.ts by scripts/domain-runtime.mjs.
export const OWNER_ACCOUNT = "acct_owner";
const emailPattern = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const accountPattern = /^acct_[a-zA-Z0-9_-]{1,120}$/;
const now = () => (/* @__PURE__ */ new Date()).toISOString();
export function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 320 && emailPattern.test(email) ? email : null;
}
export function validAccountId(value) {
  return typeof value === "string" && accountPattern.test(value);
}
const view = (row) => row && {
  id: row.id,
  email: row.email,
  role: row.role,
  status: row.status,
  display_name: row.display_name,
  created_at: row.created_at,
  activated_at: row.activated_at
};
export async function resolveAccount(db, rawEmail, ownerEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const time = now();
  if (normalizeEmail(ownerEmail) === email) {
    await db.prepare(`UPDATE praxis_accounts SET email=?, status='active', activated_at=?, updated_at=?
      WHERE id=? AND status='unclaimed' AND NOT EXISTS (SELECT 1 FROM praxis_accounts WHERE email=?)`).bind(email, time, time, OWNER_ACCOUNT, email).run();
  }
  let row = await db.prepare("SELECT * FROM praxis_accounts WHERE email=?").bind(email).first();
  if (!row || row.status === "disabled" || row.status === "unclaimed") return null;
  if (row.status === "invited") {
    await db.prepare(`UPDATE praxis_accounts SET status='active', activated_at=?, updated_at=? WHERE id=? AND status='invited'`).bind(time, time, row.id).run();
    row = await db.prepare("SELECT * FROM praxis_accounts WHERE id=?").bind(row.id).first();
  }
  return row?.status === "active" ? view(row) : null;
}
export async function listAccounts(db) {
  const { results } = await db.prepare(`SELECT * FROM praxis_accounts WHERE status <> 'unclaimed'
    ORDER BY role='owner' DESC, created_at, id LIMIT 200`).all();
  return results.map(view);
}
export async function getAccount(db, id) {
  if (!validAccountId(id)) return null;
  return view(await db.prepare("SELECT * FROM praxis_accounts WHERE id=?").bind(id).first());
}
export async function inviteAccount(db, inviter, input) {
  if (!input || typeof input !== "object" || Object.keys(input).some((key) => !["email", "display_name"].includes(key))) {
    throw new TypeError("Invalid invitation");
  }
  const email = normalizeEmail(input.email);
  if (!email) throw new TypeError("Invalid email");
  const name = input.display_name == null ? null : String(input.display_name).trim().slice(0, 120) || null;
  const existing = await db.prepare("SELECT * FROM praxis_accounts WHERE email=?").bind(email).first();
  if (existing) return { error: "already_invited", account: view(existing) };
  const id = "acct_" + crypto.randomUUID().replaceAll("-", "");
  const time = now();
  await db.prepare(`INSERT INTO praxis_accounts(id,email,role,status,display_name,invited_by,created_at,updated_at)
    VALUES(?,?,'member','invited',?,?,?,?)`).bind(id, email, name, inviter, time, time).run();
  return { account: view(await db.prepare("SELECT * FROM praxis_accounts WHERE id=?").bind(id).first()) };
}
export async function setAccountStatus(db, id, input) {
  if (!validAccountId(id) || id === OWNER_ACCOUNT) throw new TypeError("Invalid account");
  if (!input || Object.keys(input).some((key) => key !== "status") || !["active", "disabled"].includes(input.status)) {
    throw new TypeError("Invalid status");
  }
  const current = await db.prepare("SELECT * FROM praxis_accounts WHERE id=?").bind(id).first();
  if (!current || current.role === "owner") return { error: "not_found" };
  const next = input.status === "active" && !current.activated_at ? "invited" : input.status;
  await db.prepare("UPDATE praxis_accounts SET status=?, updated_at=? WHERE id=?").bind(next, now(), id).run();
  return { account: view(await db.prepare("SELECT * FROM praxis_accounts WHERE id=?").bind(id).first()) };
}
