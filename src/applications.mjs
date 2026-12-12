import { applicationCandidates, jobIdentity, matchingApplications } from './job-identity.mjs';
import { validateApplication, STATUSES } from './validation.mjs';

const selection = `SELECT a.*, (
    SELECT CASE WHEN e.event_type='recruiter_feedback' AND e.new_status='on_hold' THEN 'on_hold' END
    FROM application_events e WHERE e.application_id=a.id
      AND (e.event_type='recruiter_feedback' OR e.previous_status IS NOT e.new_status)
    ORDER BY e.created_at DESC,e.rowid DESC LIMIT 1
  ) AS feedback_status, c.name AS company_name, p.name AS platform_name
  FROM applications a JOIN companies c ON c.id = a.company_id
  LEFT JOIN platforms p ON p.id = a.platform_id`;

function owner(account) {
  if (typeof account !== 'string' || !/^acct_[a-zA-Z0-9_-]{1,120}$/.test(account)) throw new TypeError('Account required');
  return account;
}

export { owner as requireAccount };

export async function listApplications(db, account, offset = 0) {
  const { results } = await db.prepare(`${selection}
    WHERE a.account_id=? AND a.merged_into_id IS NULL ORDER BY a.reference_number DESC LIMIT 101 OFFSET ?`).bind(owner(account), offset).all();
  return { items: results.slice(0, 100), next: results.length > 100 ? offset + 100 : null };
}

export async function getApplication(db, account, id) {
  const record = await db.prepare(`WITH RECURSIVE lineage(id, merged_into_id) AS (
    SELECT id, merged_into_id FROM applications WHERE id=? AND account_id=?
    UNION ALL SELECT a.id,a.merged_into_id FROM applications a JOIN lineage l ON a.id=l.merged_into_id
  ) SELECT id FROM lineage WHERE merged_into_id IS NULL`).bind(id, owner(account)).first();
  if (!record) return null;
  id = record.id;
  const [application, questions, events, sources] = await db.batch([
    db.prepare(`${selection} WHERE a.id = ?`).bind(id),
    db.prepare(`SELECT q.id, q.question_text, q.question_type, a.id AS answer_id, q.provenance AS question_provenance, q.verification_status AS question_verification,
      a.current_version_id, a.submitted_version_id, v.id AS version_id, v.version_number,
      v.content, v.language, v.author_type, v.source_assistant, v.provenance, v.version_notes, v.verification_status, v.created_at
      FROM questions q LEFT JOIN answers a ON a.question_id=q.id
      LEFT JOIN answer_versions v ON v.answer_id=a.id
      WHERE q.application_id=? ORDER BY q.display_order,q.id,v.version_number DESC LIMIT 1001`).bind(id),
    db.prepare(`SELECT id,event_type,previous_status,new_status,event_at,description,source FROM application_events
      WHERE application_id=? ORDER BY event_at DESC,id DESC LIMIT 201`).bind(id),
    db.prepare(`WITH RECURSIVE lineage(id) AS (
      SELECT id FROM applications WHERE merged_into_id=?
      UNION ALL SELECT a.id FROM applications a JOIN lineage l ON a.merged_into_id=l.id
    ) SELECT a.*, c.name AS company_name, p.name AS platform_name
      FROM lineage l JOIN applications a ON a.id=l.id JOIN companies c ON c.id=a.company_id
      LEFT JOIN platforms p ON p.id=a.platform_id ORDER BY a.reference_number`).bind(id),
  ]);
  const item = application.results[0];
  if (!item) return null;
  const groups = new Map();
  for (const row of questions.results.slice(0, 1000)) {
    const { id, question_text, question_type, answer_id, question_provenance, question_verification, current_version_id, submitted_version_id, version_id, version_number, content, language, author_type, source_assistant, provenance, version_notes, verification_status, created_at } = row;
    if (!groups.has(id)) groups.set(id, { id, question_text, question_type, answer_id, question_provenance, question_verification, current_version_id, submitted_version_id, versions: [] });
    if (version_id) groups.get(id).versions.push({ id: version_id, version_number, content, language, author_type, source_assistant, provenance, version_notes, verification_status, created_at });
  }
  return { item, merged_records: sources.results, questions: [...groups.values()], events: events.results.slice(0, 200),
    truncated: questions.results.length > 1000 || events.results.length > 200 };
}

export async function createApplication(db, account, principal, key, input) {
  owner(account);
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(key || '')) throw new TypeError('Invalid idempotency key');
  const values = validateApplication(input);
  if (values.status === 'archived') throw new TypeError('Use archive');
  const timestamp = new Date().toISOString();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(values)));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const old = await db.prepare('SELECT request_hash,response_json FROM idempotency_keys WHERE principal=? AND operation=? AND key=?')
    .bind(principal, 'create_application', key).first();
  if (old) return old.request_hash === hash ? JSON.parse(old.response_json) : { error:'idempotency_conflict' };
  if (values.canonical_url && matchingApplications(await applicationCandidates(db, account), jobIdentity(values.canonical_url)).length) {
    throw new Error('UNIQUE constraint failed: application job identity');
  }
  const id = crypto.randomUUID();
  const companyId = crypto.randomUUID();
  const operation = 'create_application';
  const args = [principal, operation, key];
  await db.batch([
    db.prepare(`INSERT INTO companies (id,account_id,name,created_at,updated_at)
      SELECT ?,?,?,?,? WHERE NOT EXISTS (
        SELECT 1 FROM idempotency_keys WHERE principal=? AND operation=? AND key=?)`)
      .bind(companyId, account, values.company, timestamp, timestamp, ...args),
    db.prepare(`INSERT INTO applications (id,account_id,reference_number,company_id,role,job_url,canonical_url,status,created_at,updated_at)
      SELECT ?,?, COALESCE((SELECT MAX(reference_number) FROM applications WHERE account_id=?),0)+1,?,?,?,?,?,?,?
      WHERE NOT EXISTS (SELECT 1 FROM idempotency_keys WHERE principal=? AND operation=? AND key=?)`)
      .bind(id, account, account, companyId, values.role, values.job_url, values.canonical_url, values.status, timestamp, timestamp, ...args),
    db.prepare(`INSERT INTO application_events (id,application_id,event_type,new_status,event_at,created_at)
      SELECT ?,id,'created',status,?,? FROM applications WHERE id=?`)
      .bind(crypto.randomUUID(), timestamp, timestamp, id),
    db.prepare(`INSERT INTO idempotency_keys (principal,operation,key,request_hash,response_json,created_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING`).bind(...args, hash, JSON.stringify({ id }), timestamp),
  ]);
  const saved = await db.prepare('SELECT request_hash,response_json FROM idempotency_keys WHERE principal=? AND operation=? AND key=?').bind(...args).first();
  if (saved.request_hash !== hash) return { error: 'idempotency_conflict' };
  return JSON.parse(saved.response_json);
}

export async function updateApplication(db, account, id, input) {
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) throw new TypeError('Invalid revision');
  const current = await db.prepare('SELECT role,job_url,status,notes,archived_at,revision FROM applications WHERE id=? AND account_id=? AND merged_into_id IS NULL').bind(id, owner(account)).first();
  if (!current) return { error: 'not_found' };
  if (current.revision !== input.revision) return { error: 'revision_conflict' };
  const fields = ['role', 'job_url', 'status', 'notes'];
  if (!fields.some(key => Object.hasOwn(input, key))) throw new TypeError('No changes');
  const values = validateApplication({ ...current, ...input, company: 'existing' });
  const notes = Object.hasOwn(input, 'notes') ? input.notes : current.notes;
  if (notes !== null && (typeof notes !== 'string' || notes.length > 10000)) throw new TypeError('Invalid notes');
  if (!STATUSES.includes(values.status)) throw new TypeError('Invalid status');
  const time = new Date().toISOString();
  const event = values.status === 'archived' && current.status !== 'archived' ? 'archived'
    : current.status === 'archived' && values.status !== 'archived' ? 'restored'
      : current.status !== values.status ? 'status_changed' : 'metadata_updated';
  const archived = values.status === 'archived' ? (current.archived_at || time) : null;
  const [result] = await db.batch([
    db.prepare(`INSERT INTO application_events (id,application_id,event_type,previous_status,new_status,event_at,created_at)
      SELECT ?,id,?,status,?,?,? FROM applications WHERE id=? AND revision=?`)
      .bind(crypto.randomUUID(), event, values.status, time, time, id, input.revision),
    db.prepare(`UPDATE applications SET role=?,job_url=?,canonical_url=?,status=?,notes=?,archived_at=?,updated_at=?,revision=revision+1
      WHERE id=? AND revision=?`).bind(values.role, values.job_url, values.canonical_url, values.status, notes, archived, time, id, input.revision),
  ]);
  return result.meta.changes ? { id, revision: input.revision + 1 } : { error: 'revision_conflict' };
}
