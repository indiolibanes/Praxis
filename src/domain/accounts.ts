import type { Database } from '../persistence-types';

type Account = {
  id: string; email: string | null; role: 'owner' | 'member';
  status: 'unclaimed' | 'invited' | 'active' | 'disabled';
  display_name: string | null; created_at: string; activated_at: string | null;
};

// Accounts. Every record in Praxis belongs to one account; an identity without an
// active account sees nothing. The owner account is created by migration 0005 with
// no email and is claimed by the configured owner identity on first sign-in.

export const OWNER_ACCOUNT = 'acct_owner';
const emailPattern = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
const accountPattern = /^acct_[a-zA-Z0-9_-]{1,120}$/;
const now = () => new Date().toISOString();

export function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 320 && emailPattern.test(email) ? email : null;
}

export function validAccountId(value: unknown) {
  return typeof value === 'string' && accountPattern.test(value);
}

const view = (row: Account | null) => row && ({
  id: row.id, email: row.email, role: row.role, status: row.status,
  display_name: row.display_name, created_at: row.created_at, activated_at: row.activated_at,
});

/**
 * Maps a verified identity to its account. Returns null when the identity is not
 * invited, is disabled, or claims the owner account that someone else already holds.
 */
export async function resolveAccount(db: Database, rawEmail: unknown, ownerEmail: unknown) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const time = now();
  if (normalizeEmail(ownerEmail) === email) {
    await db.prepare(`UPDATE praxis_accounts SET email=?, status='active', activated_at=?, updated_at=?
      WHERE id=? AND status='unclaimed' AND NOT EXISTS (SELECT 1 FROM praxis_accounts WHERE email=?)`)
      .bind(email, time, time, OWNER_ACCOUNT, email).run();
  }
  let row = await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE email=?').bind(email).first();
  if (!row || row.status === 'disabled' || row.status === 'unclaimed') return null;
  if (row.status === 'invited') {
    await db.prepare(`UPDATE praxis_accounts SET status='active', activated_at=?, updated_at=? WHERE id=? AND status='invited'`)
      .bind(time, time, row.id).run();
    row = await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE id=?').bind(row.id).first();
  }
  return row?.status === 'active' ? view(row) : null;
}

export async function listAccounts(db: Database) {
  const { results } = await db.prepare<Account>(`SELECT * FROM praxis_accounts WHERE status <> 'unclaimed'
    ORDER BY role='owner' DESC, created_at, id LIMIT 200`).all();
  return results.map(view);
}

export async function getAccount(db: Database, id: string) {
  if (!validAccountId(id)) return null;
  return view(await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE id=?').bind(id).first());
}

/** Owner only: invite a person by the email they will sign in with. */
export async function inviteAccount(db: Database, inviter: string, input: { email?: unknown; display_name?: unknown }) {
  if (!input || typeof input !== 'object' || Object.keys(input).some(key => !['email', 'display_name'].includes(key))) {
    throw new TypeError('Invalid invitation');
  }
  const email = normalizeEmail(input.email);
  if (!email) throw new TypeError('Invalid email');
  const name = input.display_name == null ? null : String(input.display_name).trim().slice(0, 120) || null;
  const existing = await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE email=?').bind(email).first();
  if (existing) return { error: 'already_invited', account: view(existing) };
  const id = 'acct_' + crypto.randomUUID().replaceAll('-', '');
  const time = now();
  await db.prepare(`INSERT INTO praxis_accounts(id,email,role,status,display_name,invited_by,created_at,updated_at)
    VALUES(?,?,'member','invited',?,?,?,?)`).bind(id, email, name, inviter, time, time).run();
  return { account: view(await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE id=?').bind(id).first()) };
}

/** Owner only: pause or restore a member. The owner account cannot be disabled. */
export async function setAccountStatus(db: Database, id: string, input: { status: string }) {
  if (!validAccountId(id) || id === OWNER_ACCOUNT) throw new TypeError('Invalid account');
  if (!input || Object.keys(input).some(key => key !== 'status') || !['active', 'disabled'].includes(input.status)) {
    throw new TypeError('Invalid status');
  }
  const current = await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE id=?').bind(id).first();
  if (!current || current.role === 'owner') return { error: 'not_found' };
  // Re-enabling someone who never signed in returns them to the invitation state.
  const next = input.status === 'active' && !current.activated_at ? 'invited' : input.status;
  await db.prepare('UPDATE praxis_accounts SET status=?, updated_at=? WHERE id=?').bind(next, now(), id).run();
  return { account: view(await db.prepare<Account>('SELECT * FROM praxis_accounts WHERE id=?').bind(id).first()) };
}
