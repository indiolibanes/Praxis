import type { Database, Row, Scalar, Statement } from '../persistence-types';

type Condition = { sql: string; args: Scalar[] };
type Write = Statement<Row>;
type Guard = { guard: string; args: string[] };
type Receipt = { request_hash: string; response_json: string };
type Outcome = { id: string; revision: number; status?: string; state?: string; merged_id?: string; unchanged?: boolean };
type Reply = (Outcome & {receipt_id: string; error?: never}) | {error: string};
type Job = { company?: string; role?: string; platform?: string; external_job_id?: string; job_url?: string; id?: string };
type Merge = {
  key?: string; source_id: string; target_id: string; source_revision: number;
  target_revision: number; confirmed?: boolean; dry_run?: boolean;
};
type Decision = {
  key: string; id: string; revision: number; decision: 'select' | 'discard' | 'restore';
  confirmed: boolean; reason?: string; personal_notes?: string | null;
};
type Answer = {
  question_id?: string; question?: string; question_confirmed?: boolean; kind?: string;
  content: string; state: 'draft' | 'unverified' | 'submitted'; expected_version_id?: string | null;
};
type ApplicationInput = Job & {
  key: string; revision?: number; opportunity_id?: string; opportunity_revision?: number;
  confirmed?: boolean; submitted_at?: string | null; status?: string; notes?: string | null;
  requested_salary?: number | null; currency?: string | null; salary_period?: string | null;
  professional_intro?: string | null; cover_letter?: string | null;
  selected_skills?: string[]; submission_evidence?: string[]; answers?: Answer[];
};
type MailEvent = {
  requestId: string; confirmed: boolean; linkRevision: number; applicationRevision: number; status: string | null;
};
type Opportunity = { id: string; revision: number; company: string; role: string; application_id: string | null };
type Source = Opportunity & { canonical_url: string; platform: string | null; external_id: string | null; source_url: string | null };
type Application = {
  id: string; company_id: string; role: string; job_url: string | null; canonical_url: string | null;
  revision: number; status: string; submitted_at: string | null; archived_at: string | null; external_job_id: string | null;
};

import { activeStatuses, mailStatuses } from './mail-link-contract';
import { getApplication, listApplications, requireAccount } from './applications';
import { STATUSES } from './validation';
import { applicationIdentity, applicationCandidates, jobIdentity, matchingApplications, normalizedLabel, sameJob } from './job-identity';

const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const keyPattern = /^[a-zA-Z0-9_-]{16,100}$/;
const submitStates = new Set<string | undefined>(['submitted', 'screening', 'interview', 'technical_assessment', 'offer', 'rejected', 'withdrawn', 'hired', 'closed_without_response']);
const keys = (value: unknown, allowed: readonly string[]) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !allowed.includes(key))) throw new TypeError('Invalid fields');
};
function string(value: unknown, max: number, field: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new TypeError('Invalid ' + field);
  return value;
}
function identifier(value: unknown) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new TypeError('Invalid identifier');
  return value;
}
function revision(value: number | undefined) {
  if (!Number.isSafeInteger(value) || value! < 1) throw new TypeError('Invalid revision');
  return value;
}
function date(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)
      || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new TypeError('Invalid submission date');
  }
  return value;
}
function stamp() { return new Date().toISOString(); }

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable((value as Record<string, unknown>)[key])]));
  return value;
}

async function receipt<T extends { key?: string }>(db: Database, principal: string, operation: string, input: T) {
  if (typeof input.key !== 'string' || !keyPattern.test(input.key) || !principal) throw new TypeError('Invalid idempotency key');
  const bytes = new TextEncoder().encode(JSON.stringify(stable(input)));
  if (bytes.length > 32768) throw new TypeError('Request too large');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
  const lookup = [principal, operation, input.key];
  const find = () => db.prepare<Receipt>('SELECT request_hash,response_json FROM idempotency_keys WHERE principal=? AND operation=? AND key=?').bind(...lookup).first();
  const previously = await find();
  const decode = (row: Receipt): Reply => row.request_hash === hash ? JSON.parse(row.response_json) as Reply : { error:'idempotency_conflict' };
  if (previously) return { previous:decode(previously) };
  const nonce = crypto.randomUUID();
  const guard = "EXISTS (SELECT 1 FROM idempotency_keys WHERE principal=? AND operation=? AND key=? AND json_extract(response_json,'$.receipt_id')=?)";
  return {
    nonce, guard, args:[...lookup, nonce],
    async commit(result: Outcome, conditions: Condition[], writes: Write[]) {
      try {
        await db.batch([
          db.prepare(`INSERT INTO idempotency_keys(principal,operation,key,request_hash,response_json,created_at)
            SELECT ?,?,?,?,?,? WHERE ${conditions.map(condition => '(' + condition.sql + ')').join(' AND ') || '1'}
            ON CONFLICT DO NOTHING`).bind(...lookup, hash, JSON.stringify({ ...result, receipt_id:nonce }), stamp(), ...conditions.flatMap(condition => condition.args)),
          ...writes,
        ]);
      } catch (error) {
        if (/UNIQUE constraint failed|merge_revision_conflict/.test((error as Error)?.message || '')) return { error:'conflict_or_duplicate' };
        throw error;
      }
      const row = await find();
      return row ? decode(row) : { error:'revision_conflict' };
    },
  };
}

export async function findDuplicates(db: Database, account: string, input: Job) {
  keys(input, ['id', 'company', 'role', 'platform', 'external_job_id', 'job_url']);
  const rows = await applicationCandidates(db, requireAccount(account));
  const subject = input.id ? rows.find(row => row.id === identifier(input.id)) : null;
  if (input.id && !subject) return { error:'not_found' };
  const company = subject?.company_name ?? input.company;
  const role = subject?.role ?? input.role;
  const identity = subject ? applicationIdentity(subject) : jobIdentity(input.job_url, input.platform, input.external_job_id);
  for (const field of ['company','role','platform','external_job_id'] as const) {
    if (Object.hasOwn(input, field)) string(input[field], 300, field);
  }
  if (!subject && !identity.canonical && !identity.key && (!company || !role)) throw new TypeError('Job identity required');
  const matches = new Set(matchingApplications(rows, identity).map(row => row.id));
  const items = rows.filter(row => !row.merged_into_id && row.id !== subject?.id)
    .flatMap(row => {
      const strong = matches.has(row.id);
      const sameTitle = normalizedLabel(company) && normalizedLabel(company) === normalizedLabel(row.company_name)
        && normalizedLabel(role) === normalizedLabel(row.role);
      return strong || sameTitle ? [{ ...row, evidence:strong ? 'job_identity' : 'company_and_role' }] : [];
    });
  return { items, opportunities:await matchingOpportunities(db,account,identity,subject?.id) };
}

async function matchingOpportunities(db: Database, account: string, identity: ReturnType<typeof jobIdentity>, applicationId?: string) {
  if (!identity.canonical && !identity.key && !applicationId) return [];
  const sources = await db.prepare<Source>(`SELECT o.id, o.revision, o.company, o.role, o.canonical_url,
    o.application_id, s.canonical_url AS source_url, s.platform, s.external_id
    FROM praxis_opportunities o LEFT JOIN praxis_opportunity_sources s ON s.opportunity_id=o.id
    WHERE o.account_id=?`).bind(account).all();
  const opportunities = new Map<string, Opportunity>();
  for (const row of sources.results) {
    if ((applicationId && row.application_id === applicationId) || sameJob(identity, jobIdentity(row.canonical_url)) ||
        sameJob(identity, jobIdentity(row.source_url, row.platform, row.external_id))) {
      opportunities.set(row.id, { id:row.id, revision:row.revision, company:row.company, role:row.role, application_id:row.application_id });
    }
  }
  return [...opportunities.values()];
}

export async function mergeApplications(db: Database, account: string, principal: string, input: Merge) {
  requireAccount(account);
  keys(input, ['key', 'source_id', 'target_id', 'source_revision', 'target_revision', 'confirmed', 'dry_run']);
  const source = identifier(input.source_id), target = identifier(input.target_id);
  revision(input.source_revision); revision(input.target_revision);
  if (source === target || (input.dry_run !== true && input.confirmed !== true)) throw new TypeError('Explicit merge confirmation required');
  const tx = input.dry_run === true ? null : await receipt(db, principal, 'merge_application', input);
  if (tx?.previous) return tx.previous;
  const rows = await applicationCandidates(db, account);
  const sourceRow = rows.find(row => row.id === source && !row.merged_into_id);
  const targetRow = rows.find(row => row.id === target && !row.merged_into_id);
  if (!sourceRow || !targetRow) return { error:'not_found' };
  if (!sameJob(applicationIdentity(sourceRow), applicationIdentity(targetRow))) return { error:'job_identity_mismatch' };
  if (sourceRow.revision !== input.source_revision || targetRow.revision !== input.target_revision) return {error:'revision_conflict'};
  if (input.dry_run === true) {
    const fields = ['submitted_at', 'status', 'platform_name'] as const;
    return {dry_run:true, source:sourceRow, target:targetRow,
      conflicts:fields.filter(field => sourceRow[field] != null && targetRow[field] != null && sourceRow[field] !== targetRow[field]),
      preserves:['questions','answer_versions','attachments','opportunity_links','application_events','source_record']};
  }
  return tx!.commit({ id:target, revision:input.target_revision + 1, merged_id:source }, [{
    sql:'(SELECT count(*) FROM applications WHERE account_id=? AND merged_into_id IS NULL AND ((id=? AND revision=?) OR (id=? AND revision=?)))=2',
    args:[account, source, input.source_revision, target, input.target_revision],
  }], [db.prepare(`INSERT INTO praxis_application_merges(id,source_id,target_id,source_revision,target_revision,created_at)
    SELECT ?,?,?,?,?,? WHERE ${tx!.guard}`).bind(tx!.nonce, source, target, input.source_revision, input.target_revision, stamp(), ...tx!.args)]);
}

export async function decideOpportunity(db: Database, account: string, principal: string, input: Decision) {
  requireAccount(account);
  keys(input, ['key','id','revision','decision','reason','confirmed','personal_notes']);
  const id = identifier(input.id);
  revision(input.revision);
  const states = {select:'selected',discard:'discarded',restore:'evaluating'};
  if (input.confirmed !== true || !Object.hasOwn(states,input.decision)) throw new TypeError('Explicit opportunity decision required');
  const reason = input.decision === 'discard' ? string(input.reason,1000,'discard reason').trim() : null;
  if (reason === null && Object.hasOwn(input,'reason')) throw new TypeError('Reason is only accepted for discard');
  if (Object.hasOwn(input,'personal_notes') && input.personal_notes !== null &&
      (typeof input.personal_notes !== 'string' || input.personal_notes.length > 5000)) throw new TypeError('Invalid personal notes');
  const tx = await receipt(db,principal,'opportunity_decision',input);
  if (tx.previous) return tx.previous;
  const current = await db.prepare<{manual_state: string; application_id: string | null; revision: number; personal_notes: string | null}>('SELECT manual_state, application_id, revision, personal_notes FROM praxis_opportunities WHERE id=? AND account_id=?').bind(id, account).first();
  if (!current) return {error:'not_found'};
  if (current.revision !== input.revision) return {error:'revision_conflict'};
  if (current.application_id || current.manual_state === 'submitted') return {error:'opportunity_already_applied'};
  const state = states[input.decision], previous = current.manual_state;
  if (['archived','closed'].includes(previous) ||
      (previous === 'discarded' ? input.decision === 'select' : input.decision === 'restore')) return {error:'invalid_transition'};
  const notes = Object.hasOwn(input,'personal_notes') ? input.personal_notes! : current.personal_notes;
  const conditions = [{
    sql:'EXISTS (SELECT 1 FROM praxis_opportunities WHERE id=? AND account_id=? AND revision=? AND application_id IS NULL AND manual_state=?)',
    args:[id,account,input.revision,previous],
  }];
  if (state === previous && notes === current.personal_notes) {
    return tx.commit({id,revision:current.revision,state,unchanged:true},conditions,[]);
  }
  const now = stamp();
  return tx.commit({id,revision:input.revision+1,state},conditions,[
    db.prepare(`INSERT INTO praxis_opportunity_events(id,opportunity_id,event_type,actor,details,created_at)
      SELECT ?,?,'manual_update','owner',?,? WHERE ${tx.guard}`)
      .bind(tx.nonce,id,JSON.stringify({previous_state:previous,state,...(reason ? {discard_reason:reason} : {})}),now,...tx.args),
    db.prepare(`UPDATE praxis_opportunities SET manual_state=?, personal_notes=?, revision=revision+1, updated_at=? WHERE id=? AND ${tx.guard}`)
      .bind(state,notes,now,id,...tx.args),
  ]);
}

function answerInputs(value: Answer[] | undefined, submitting: boolean) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw new TypeError('Invalid answers');
  const seen = new Set();
  return value.map((answer: Answer) => {
    keys(answer, ['question_id','question','question_confirmed','kind','content','state','expected_version_id']);
    if (answer.question_id) {
      identifier(answer.question_id);
      if (seen.has(answer.question_id)) throw new TypeError('Repeated question');
      seen.add(answer.question_id);
      if (!Object.hasOwn(answer, 'expected_version_id')) throw new TypeError('Expected answer version required');
      if (answer.expected_version_id !== null) identifier(answer.expected_version_id);
    } else {
      string(answer.question, 1000, 'question');
      if (answer.kind && !['question','professional_intro','cover_letter'].includes(answer.kind)) throw new TypeError('Invalid response kind');
    }
    string(answer.content, 20000, 'answer');
    if (!['draft','unverified','submitted'].includes(answer.state)
        || (answer.state === 'submitted' && !submitting)) throw new TypeError('Invalid answer state');
    return answer;
  });
}

function addAnswer(db: Database, tx: Guard, applicationId: string, answer: Answer, time: string, conditions: Condition[], writes: Write[]) {
  const questionId = answer.question_id ?? crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const state = {draft:'draft',unverified:'unknown',submitted:'submitted_confirmed'}[answer.state];
  if (answer.question_id) {
    conditions.push({
      sql:`EXISTS(SELECT 1 FROM questions q LEFT JOIN answers a ON a.question_id=q.id
        WHERE q.id=? AND q.application_id=? AND a.current_version_id IS ?
        AND (? <> 'submitted_confirmed' OR a.submitted_version_id IS NULL))`,
      args:[questionId, applicationId, answer.expected_version_id!, state],
    });
  } else {
    writes.push(db.prepare(`INSERT INTO questions(id,application_id,question_text,question_type,display_order,
      verification_status,provenance,created_at,updated_at) SELECT ?,?,?,?,
      COALESCE((SELECT MAX(display_order) FROM questions WHERE application_id=?),0)+1,?, 'praxis_owner',?,?
      WHERE ${tx.guard}`).bind(questionId, applicationId, answer.question!, answer.kind ?? 'question',
      applicationId, answer.question_confirmed === true ? 'confirmed' : 'unknown', time, time, ...tx.args));
  }
  writes.push(
    db.prepare(`INSERT INTO answers(id,question_id,created_at,updated_at) SELECT ?,?,?,? WHERE ${tx.guard}
      ON CONFLICT(question_id) DO NOTHING`).bind(crypto.randomUUID(), questionId, time, time, ...tx.args),
    db.prepare(`INSERT INTO answer_versions(id,answer_id,version_number,content,language,author_type,provenance,verification_status,created_at)
      SELECT ?,id,COALESCE((SELECT MAX(v.version_number) FROM answer_versions v WHERE v.answer_id=a.id),0)+1,
      ?,'pt-BR','imported','praxis_owner',?,? FROM answers a WHERE a.question_id=? AND ${tx.guard}`)
      .bind(versionId, answer.content, state, time, questionId, ...tx.args),
    db.prepare(`UPDATE answers SET current_version_id=?, updated_at=?,
      submitted_version_id=CASE WHEN ?='submitted_confirmed' THEN ? ELSE submitted_version_id END
      WHERE question_id=? AND ${tx.guard}`).bind(versionId, time, state, versionId, questionId, ...tx.args),
  );
}

export async function writeApplication(db: Database, account: string, principal: string, operation: 'upsert' | 'answers' | 'confirm' | 'status', input: ApplicationInput) {
  requireAccount(account);
  keys(input, ['key','id','revision','opportunity_id','opportunity_revision','confirmed','submitted_at',
    'company','role','job_url','platform','external_job_id','status','notes','requested_salary','currency',
    'salary_period','professional_intro','cover_letter','selected_skills','submission_evidence','answers']);
  const submitting = operation === 'confirm';
  if (submitting && input.confirmed !== true) throw new TypeError('Explicit submission confirmation required');
  if (!submitting && (Object.hasOwn(input, 'submitted_at') || Object.hasOwn(input, 'confirmed'))) throw new TypeError('Use confirmation operation');
  const answers = answerInputs(input.answers, submitting);
  if (operation === 'answers' && (!input.id || !answers.length || Object.keys(input).some(key => !['key','id','revision','answers'].includes(key)))) throw new TypeError('Only answers may be changed');
  if (operation === 'status' && (!input.id || !input.status || Object.keys(input).some(key => !['key','id','revision','status'].includes(key)))) throw new TypeError('Only status may be changed');
  const tx = await receipt(db, principal, operation, input);
  if (tx.previous) return tx.previous;
  const rows = await applicationCandidates(db, account);
  const explicitId = input.id ? identifier(input.id) : null;
  let declaredIdentity = jobIdentity(input.job_url,input.platform,input.external_job_id);
  // Confirming a record by its ID alone still names a job: the one recorded on it, which the feed may also hold.
  // A feed record already linked elsewhere is left to the merge review instead of blocking this confirmation.
  const recorded = submitting && explicitId && !input.job_url && !input.external_job_id &&
    rows.find(row => row.id === explicitId && !row.merged_into_id);
  if (recorded) declaredIdentity = applicationIdentity(recorded);
  const linkedByIdentity = submitting && !input.opportunity_id && (declaredIdentity.canonical || declaredIdentity.key)
    ? (await matchingOpportunities(db,account,declaredIdentity)).filter(item => !recorded || !item.application_id || item.application_id === explicitId) : [];
  if (linkedByIdentity.length > 1) return {error:'opportunity_requires_review'};
  const opportunityId = input.opportunity_id ?? linkedByIdentity[0]?.id;
  const opportunityRevision = input.opportunity_id ? revision(input.opportunity_revision) : linkedByIdentity[0]?.revision;
  const opportunity = opportunityId ? await db.prepare<Opportunity & {original_url: string; platform: string; external_id: string | null; canonical_url: string}>(`SELECT o.*, s.platform, s.original_url, s.external_id
    FROM praxis_opportunities o LEFT JOIN praxis_opportunity_sources s ON s.opportunity_id=o.id
    WHERE o.id=? AND o.account_id=? ORDER BY s.created_at, s.id LIMIT 1`).bind(identifier(opportunityId), account).first() : null;
  if (opportunityId && !opportunity) return { error:'not_found' };
  const company = input.company ?? opportunity?.company, role = input.role ?? opportunity?.role;
  const jobUrl = input.job_url ?? opportunity?.original_url;
  const platform = input.platform ?? opportunity?.platform;
  const externalId = input.external_job_id ?? opportunity?.external_id;
  if (platform != null) string(platform, 300, 'platform');
  if (externalId != null) string(externalId, 300, 'external job ID');
  const identity = jobIdentity(jobUrl, platform, externalId);
  const matched = new Map(matchingApplications(rows, identity).map(row => [row.id,row]));
  if (opportunity) {
    const sources = await db.prepare('SELECT canonical_url,platform,external_id FROM praxis_opportunity_sources WHERE opportunity_id=?').bind(opportunity.id).all();
    const sourceIdentities = [jobIdentity(opportunity.canonical_url), ...sources.results.map(s => jobIdentity(s.canonical_url,s.platform,s.external_id))];
    if ((input.job_url || input.external_job_id) && !sourceIdentities.some(source => sameJob(identity,source))) return {error:'job_identity_mismatch'};
    for (const source of sourceIdentities) for (const row of matchingApplications(rows,source)) matched.set(row.id,row);
  }
  const matches = [...matched.values()];
  if (matches.length > 1) return { error:'possible_duplicate' };
  const target = explicitId ?? opportunity?.application_id ?? matches[0]?.id;
  const current = (target && await db.prepare<Application>('SELECT * FROM applications WHERE id=? AND account_id=? AND merged_into_id IS NULL').bind(target, account).first()) as Application | null | undefined;
  if (target && !current) return { error:'not_found' };
  if (current && !explicitId) return { error:'existing_application', id:current.id, revision:current.revision };
  if (matches[0] && explicitId && matches[0].id !== explicitId) return { error:'possible_duplicate' };
  if (opportunity?.application_id && opportunity.application_id !== target) return { error:'opportunity_link_conflict' };
  if (current && opportunity && !opportunity.application_id && matches[0]?.id !== current.id) return { error:'job_identity_mismatch' };
  if (current) revision(input.revision);
  else if (Object.hasOwn(input, 'revision')) throw new TypeError('Unexpected revision');
  if (!current) { string(company, 300, 'company'); string(role, 300, 'role'); }
  if (input.status && !STATUSES.includes(input.status)) throw new TypeError('Invalid status');
  if (!submitting && submitStates.has(input.status) && !current?.submitted_at && !submitStates.has(current?.status)) throw new TypeError('Confirm submission first');
  if (submitting && input.status && input.status !== 'submitted') throw new TypeError('Invalid confirmation status');
  const submittedAt = input.submitted_at == null ? current?.submitted_at ?? null : date(input.submitted_at);
  if (submitting && current?.submitted_at && current.submitted_at !== submittedAt) return { error:'submission_date_conflict' };
  const status = submitting && !submitStates.has(current?.status) ? 'submitted' : input.status ?? current?.status ?? 'discovered';
  const values: Record<string, Scalar> & { currency?: string | null } = {};
  for (const [field, limit] of [['notes',10000],['professional_intro',20000],['cover_letter',20000],['currency',3],['salary_period',40]] as const) {
    if (Object.hasOwn(input, field)) values[field] = input[field] == null ? null : string(input[field], limit, field);
  }
  if (values.currency && !/^[A-Z]{3}$/.test(values.currency)) throw new TypeError('Invalid currency');
  if (Object.hasOwn(input, 'requested_salary')) {
    if (input.requested_salary !== null && (!Number.isFinite(input.requested_salary) || input.requested_salary! < 0 || input.requested_salary! > 1e9)) throw new TypeError('Invalid requested salary');
    values.requested_salary = input.requested_salary!;
  }
  for (const [field, limit] of [['selected_skills',160],['submission_evidence',1500]] as const) {
    if (!Object.hasOwn(input, field)) continue;
    if (!Array.isArray(input[field]) || input[field].length > 20) throw new TypeError('Invalid ' + field);
    values[field + '_json'] = JSON.stringify(input[field].map(value => string(value, limit, field)));
  }
  const appId = current?.id ?? crypto.randomUUID();
  const time = stamp(), conditions: Condition[] = [], writes: Write[] = [];
  const push = (sql: string, ...args: Scalar[]) => writes.push(db.prepare(sql).bind(...args, ...tx.args));
  if (!current || input.job_url || input.platform || input.external_job_id) {
    // The cross-platform identity check is performed before the batch. Reject
    // a stale snapshot even when aliases have different indexed URLs.
    conditions.push({sql:'(SELECT count(*) FROM applications WHERE account_id=?)=? AND (SELECT coalesce(sum(revision),0) FROM applications WHERE account_id=?)=?',
      args:[account,rows.length,account,rows.reduce((sum,row) => sum + row.revision, 0)]});
  }
  if (current) conditions.push({sql:'EXISTS(SELECT 1 FROM applications WHERE id=? AND account_id=? AND revision=? AND merged_into_id IS NULL)',args:[appId,account,input.revision!]});
  if (opportunity) conditions.push({sql:'EXISTS(SELECT 1 FROM praxis_opportunities WHERE id=? AND account_id=? AND revision=? AND (application_id IS NULL OR application_id=?))',
    args:[opportunity.id, account, opportunityRevision!, appId]});

  const companyId = input.company || !current ? crypto.randomUUID() : current.company_id;
  if (input.company || !current) push(`INSERT INTO companies(id,account_id,name,created_at,updated_at) SELECT ?,?,?,?,? WHERE ${tx.guard}`,
    companyId, account, string(company, 300, 'company'), time, time);
  if (platform && (!current || input.platform)) push(`INSERT INTO platforms(id,name,created_at) SELECT ?,?,? WHERE
    NOT EXISTS (SELECT 1 FROM platforms WHERE lower(name)=lower(?)) AND ${tx.guard} ON CONFLICT(name) DO NOTHING`,
    crypto.randomUUID(), platform, time, platform);
  const archivedAt = status === 'archived' ? current?.archived_at ?? time : null;
  const metadata = Object.keys(values);
  if (current) {
    if (input.role != null) string(input.role, 300, 'role');
    push(`UPDATE applications SET company_id=?, role=?, job_url=?, canonical_url=?, external_job_id=?,
      platform_id=COALESCE((SELECT id FROM platforms WHERE lower(name)=lower(?) ORDER BY id LIMIT 1), platform_id),
      status=?, submitted_at=?, archived_at=?, updated_at=?, revision=revision+1
      ${metadata.map(key => ', ' + key + '=?').join('')} WHERE id=? AND ${tx.guard}`,
    companyId, input.role ?? current.role, input.job_url ?? current.job_url, input.job_url ? identity.canonical : current.canonical_url,
    input.external_job_id ?? current.external_job_id, input.platform ?? null, status, submittedAt, archivedAt, time, ...metadata.map(key => values[key]!), appId);
  } else {
    push(`INSERT INTO applications(id,account_id,reference_number,company_id,platform_id,role,job_url,canonical_url,external_job_id,
      status,submitted_at,archived_at,created_at,updated_at${metadata.map(key => ',' + key).join('')})
      SELECT ?,?,COALESCE((SELECT MAX(reference_number) FROM applications WHERE account_id=?),0)+1,?,
      (SELECT id FROM platforms WHERE lower(name)=lower(?) ORDER BY id LIMIT 1),?,?,?,?,?,?,?,?,?${metadata.map(() => ',?').join('')}
      WHERE ${tx.guard}`, appId, account, account, companyId, platform ?? null, role!, jobUrl ?? null, identity.canonical, externalId ?? null,
    status, submittedAt, archivedAt, time, time, ...metadata.map(key => values[key]!));
  }
  for (const answer of answers) addAnswer(db, tx, appId, answer, time, conditions, writes);
  push(`INSERT INTO application_events(id,application_id,event_type,previous_status,new_status,event_at,source,created_at)
    SELECT ?,?,?,?,?,?,'praxis_lifecycle',? WHERE ${tx.guard}`, tx.nonce, appId,
    submitting ? 'submission_confirmed' : !current ? 'created' : operation === 'answers' ? 'answers_saved' : status !== current.status ? 'status_changed' : 'metadata_updated',
  current?.status ?? null, status, time, time);
  if (opportunity && submitting) {
    push(`UPDATE praxis_opportunities SET application_id=?,manual_state='submitted',revision=revision+1,updated_at=?
      WHERE id=? AND ${tx.guard}`, appId, time, opportunity.id);
    push(`INSERT INTO praxis_opportunity_events(id,opportunity_id,event_type,actor,details,created_at)
      SELECT ?,?,'application_confirmed','owner',json_object('application_id',?),? WHERE ${tx.guard}`,
    crypto.randomUUID(), opportunity.id, appId, time);
  }
  return tx.commit({ id:appId, revision:(current?.revision ?? 0) + 1, status }, conditions, writes);
}

export { getApplication, listApplications };

// Only the mail endpoint invokes this operation. The client cannot set event source.
export async function confirmMailEvent(db: Database, account: string, linkId: string, input: MailEvent) {
  requireAccount(account);
  const { requestId, confirmed, linkRevision, applicationRevision, status } = input;
  revision(linkRevision);
  revision(applicationRevision);
  if (confirmed !== true || (status !== null && !mailStatuses.includes(status))) throw new TypeError('Invalid confirmation');
  const from = `FROM praxis_mail_application_links l
    JOIN applications a ON a.account_id=l.account_id AND a.id=l.application_id
    JOIN praxis_webmail_mailboxes m ON m.account_id=l.account_id AND m.id=l.mailbox_id
    JOIN praxis_accounts p ON p.id=l.account_id AND p.status='active' AND p.role IN ('owner','member')
    WHERE l.account_id=? AND l.link_id=? AND a.merged_into_id IS NULL`;
  const row = await db.prepare<{id: string; status: string; revision: number; link_revision: number; confirmed_event_id: string | null}>(`SELECT a.id,a.status,a.revision,l.revision AS link_revision,l.confirmed_event_id ${from}`)
    .bind(account,linkId).first();
  if (!row) return { error:'not_found' };
  const tx = await receipt(db,account,'mail_reply',{key:requestId,linkId,linkRevision,applicationRevision,status});
  if (tx.previous) return tx.previous;
  if (row.confirmed_event_id || row.revision !== applicationRevision || row.link_revision !== linkRevision ||
      !activeStatuses.includes(row.status)) return { error:'revision_conflict' };
  const next = status ?? row.status;
  const time = stamp();
  return tx.commit({id:row.id,revision:applicationRevision+1,status:next}, [{
    sql:`EXISTS(SELECT 1 ${from} AND a.id=? AND a.revision=? AND a.status=? AND l.revision=? AND l.confirmed_event_id IS NULL)`,
    args:[account,linkId,row.id,applicationRevision,row.status,linkRevision],
  }], [
    db.prepare(`UPDATE applications SET status=?,revision=revision+1,updated_at=?
      WHERE account_id=? AND id=? AND ${tx.guard}`).bind(next,time,account,row.id,...tx.args),
    db.prepare(`INSERT INTO application_events(id,application_id,event_type,previous_status,new_status,event_at,source,created_at)
      SELECT ?,?,'mail_reply',?,?,?,'mail',? WHERE ${tx.guard}`).bind(tx.nonce,row.id,row.status,next,time,time,...tx.args),
    db.prepare(`UPDATE praxis_mail_application_links SET confirmed_event_id=?,revision=revision+1
      WHERE account_id=? AND link_id=? AND ${tx.guard}`).bind(tx.nonce,account,linkId,...tx.args),
  ]);
}
