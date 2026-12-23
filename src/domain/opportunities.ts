import type { Database, Row } from '../persistence-types';

type Source = { canonical_url: string; platform: string; external_id: string | null };
type Incoming = Record<string, string | number | null> & { availability?: string };
type Batch = { schema_version: number; run_id: string; items: Incoming[] };
type Item = Row & Source & {
  job_url: string; source_url: string; availability: string; verified_at: string | null;
  company: string; role: string; salary_min: number | null; salary_max: number | null;
};
type Opportunity = Row & {
  company: string; role: string; canonical_url: string;
  platform: string | null; job_url: string | null;
  id: string; revision: number; application_id: string | null; manual_state: string;
  platform_names: string; personal_notes: string | null;
};
type Run = {
  account_id: string; request_hash: string; status: string; received: number; created: number;
  updated: number; duplicates: number; rejected: number; errors_json: string;
};
type Issue = { index: number; code: string; message?: string };
type Sent = { id: string; reference_number: number; status: string; submitted_at: string | null };
type Change = {
  revision: number; state?: string; personal_notes?: string | null; discard_reason?: string;
  confirmed?: boolean; application_id?: string;
};

import { applicationCandidates, applicationSent, jobIdentity, matchingApplications, normalizedPlatform, sameJob } from './job-identity';
import { canonicalizeJobUrl } from './validation';
import { verifyJobPostings } from './posting-availability';

export const opportunityStates = ['new','evaluating','favorite','selected','submitted','discarded','closed','archived'];
const optionalText = ['seniority','work_mode','location','professional_area','employment_type','currency','salary_period','summary','alignment_reason','blockers','external_id'];
const dateFields = ['published_at','discovered_at','verified_at'];
const curatorFields = ['company','role','seniority','work_mode','location','professional_area','employment_type','salary_min','salary_max','currency','salary_period','relevance','published_at','verified_at','availability','summary','alignment_reason','blockers'];
const own = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);

export function validateOpportunity(input: Incoming) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid opportunity');
  const allowed = ['company','role','platform','job_url','canonical_url','availability','salary_min','salary_max','relevance',...optionalText,...dateFields];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new TypeError('Unknown or protected field');
  const text = (key: string, required = false, max = 300) => {
    const value = input[key];
    if (value == null || value === '') {
      if (required) throw new TypeError(key + ' is required');
      return null;
    }
    if (typeof value !== 'string' || !value.trim() || value.length > max) throw new TypeError('Invalid ' + key);
    return value.trim();
  };
  const item = { company: text('company', true), role: text('role', true), platform: text('platform', true),
    job_url: text('job_url', true, 4096) } as Item;
  item.source_url = canonicalizeJobUrl(item.job_url);
  item.canonical_url = canonicalizeJobUrl(input.canonical_url || item.job_url);
  for (const key of optionalText) item[key] = text(key, false, ['summary','alignment_reason','blockers'].includes(key) ? 5000 : 300);
  for (const key of dateFields) {
    const value = text(key, key === 'discovered_at', 40);
    if (value && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) || !Number.isFinite(Date.parse(value)))) throw new TypeError('Invalid UTC ' + key);
    item[key] = value ? new Date(value).toISOString() : null;
  }
  for (const key of ['salary_min','salary_max','relevance']) {
    const value = input[key] as number | null | undefined;
    if (value != null && (!Number.isFinite(value) || value < 0 || value > (key === 'relevance' ? 100 : 1000000000) || (key === 'relevance' && !Number.isInteger(value)))) throw new TypeError('Invalid ' + key);
    item[key] = value ?? null;
  }
  if (item.salary_min != null && item.salary_max != null && item.salary_min > item.salary_max) throw new TypeError('Invalid salary range');
  item.availability = input.availability ?? 'unknown';
  if (!['open','closed','unknown'].includes(item.availability)) throw new TypeError('Invalid availability');
  return item;
}

const opportunitySelection = `SELECT o.*, (SELECT s.platform FROM praxis_opportunity_sources s WHERE s.opportunity_id=o.id ORDER BY s.created_at LIMIT 1) AS platform,
    (SELECT s.original_url FROM praxis_opportunity_sources s WHERE s.opportunity_id=o.id ORDER BY s.created_at LIMIT 1) AS job_url,
    (SELECT json_group_array(s.platform) FROM praxis_opportunity_sources s WHERE s.opportunity_id=o.id) AS platform_names
    FROM praxis_opportunities o`;
// A job already sent through an application that was never linked to its feed record (an older entry, a manual
// record, another platform) is treated: it leaves the active feed, and the history names the application.
function requireAccount(account: string) {
  if (typeof account !== 'string' || !/^acct_[a-zA-Z0-9_-]{1,120}$/.test(account)) throw new TypeError('Account required');
  return account;
}

async function sentApplications(db: Database, account: string, rows: Opportunity[]) {
  const unlinked = rows.filter(row => !row.application_id);
  if (!unlinked.length) return new Map<string, Sent>();
  const candidates = (await applicationCandidates(db, account)).filter(applicationSent);
  if (!candidates.length) return new Map<string, Sent>();
  const { results: sources } = await db.prepare<Source & {opportunity_id: string}>(`SELECT opportunity_id,canonical_url,platform,external_id
    FROM praxis_opportunity_sources WHERE opportunity_id IN (${unlinked.map(() => '?').join(',')})`).bind(...unlinked.map(row => row.id)).all();
  const sent = new Map<string, Sent>();
  for (const row of unlinked) {
    const identities = [jobIdentity(row.canonical_url), ...sources.filter(source => source.opportunity_id === row.id)
      .map(source => jobIdentity(source.canonical_url, source.platform, source.external_id))];
    const matches = new Map(identities.flatMap(identity => matchingApplications(candidates, identity)).map(app => [app.id, app]));
    // Several candidates need a human decision (merge or link); the record stays visible until then.
    if (matches.size === 1) {
      const [app] = matches.values();
      sent.set(row.id, { id: app!.id, reference_number: app!.reference_number, status: app!.status, submitted_at: app!.submitted_at });
    }
  }
  return sent;
}

export async function listOpportunities(db: Database, account: string, offset = 0, includeHandled = false) {
  requireAccount(account);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000 || typeof includeHandled !== 'boolean') throw new TypeError('Invalid offset');
  const handledFilter = includeHandled ? '' : " AND o.manual_state NOT IN ('submitted','discarded','closed','archived')";
  const data = await db.prepare<Opportunity>(opportunitySelection + ' WHERE o.account_id=?' + handledFilter + ' ORDER BY o.relevance IS NULL, o.relevance DESC, o.discovered_at DESC LIMIT 101 OFFSET ?').bind(account, offset).all();
  const page = data.results.slice(0,100);
  const sent = await sentApplications(db, account, page);
  const items = page.filter(row => includeHandled || !sent.has(row.id)).map(({platform_names,...row})=>({...row,
    platforms:JSON.parse(platform_names || '[]') as string[], ...(sent.has(row.id) && { matched_application: sent.get(row.id) })}));
  return {items,next:data.results.length > 100 ? offset+100 : null};
}
export async function getOpportunity(db: Database, account: string, id: string) {
  return db.prepare<Opportunity>(opportunitySelection + ' WHERE o.id=? AND o.account_id=?').bind(id, requireAccount(account)).first();
}
export async function getFeedStatus(db: Database, account: string) {
  const rows = await db.prepare<{errors_json: string} & Row>('SELECT id,status,received,created,updated,duplicates,rejected,errors_json,started_at,completed_at FROM praxis_feed_sync_runs WHERE account_id=? ORDER BY started_at DESC LIMIT 20').bind(requireAccount(account)).all();
  return rows.results.map(({errors_json,...run})=>({...run,errors:(JSON.parse(errors_json) as Issue[]).length}));
}
const hashText = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');

export function ingestVerifiedOpportunities(db: Database, account: string, payload: Batch, dryRun = false) {
  return ingestOpportunities(db, account, payload, dryRun, verifyJobPostings);
}

export async function ingestOpportunities(db: Database, account: string, payload: Batch, dryRun = false, verifyPostings?: typeof verifyJobPostings, collectionIssues: Issue[] = []) {
  requireAccount(account);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some(k => !['schema_version','run_id','items'].includes(k)) || payload.schema_version !== 1 ||
      typeof payload.run_id !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(payload.run_id) ||
      !Array.isArray(payload.items) || payload.items.length > 50) throw new TypeError('Invalid batch');
  const hash = await hashText(JSON.stringify(collectionIssues.length ? { payload, collectionIssues } : payload));
  const previous = await db.prepare<Run>('SELECT * FROM praxis_feed_sync_runs WHERE id=?').bind(payload.run_id).first();
  if (previous && previous.account_id !== account) throw new TypeError('Run ID is already in use');
  if (previous) {
    if (previous.request_hash !== hash) throw new TypeError('Run ID conflict');
    if (['running','failed'].includes(previous.status)) throw new TypeError('Run incomplete; use a new run ID');
    return {received:previous.received, created:previous.created, updated:previous.updated, duplicates:previous.duplicates, rejected:previous.rejected, errors:JSON.parse(previous.errors_json) as Issue[], replayed:true, dry_run:dryRun};
  }
  const now = new Date().toISOString();
  const result = {received:payload.items.length, created:0, updated:0, duplicates:0, rejected:0, errors:[...collectionIssues], replayed:false, dry_run:dryRun};
  const parsed = [];
  for (const [index, input] of payload.items.entries()) {
    try {
      parsed.push({index,item:validateOpportunity(input)});
    } catch (error) {
      result.rejected++;
      result.errors.push({index,code:'invalid_record',message:(error as Error).message});
    }
  }
  const verified = verifyPostings && await verifyPostings(parsed.map(({item}) => item.source_url));
  const verifiedAt = new Date().toISOString();
  const valid: (Item & {id: string})[] = [];
  const candidates = await applicationCandidates(db, account);
  const { results: sources } = await db.prepare<Source & {opportunity_url: string}>(`SELECT o.canonical_url AS opportunity_url,
    s.canonical_url, s.platform, s.external_id FROM praxis_opportunity_sources s
    JOIN praxis_opportunities o ON o.id=s.opportunity_id WHERE o.account_id=?`).bind(account).all();
  const seen = new Set<string>();
  const planned = new Set<string>();
  for (const {index,item} of parsed) {
    try {
      if (verified) {
        const availability = verified.get(item.source_url);
        if (availability !== 'open') {
          result.rejected++;
          result.errors.push({index,code:availability === 'inactive_posting' ? availability : 'unverified_posting'});
          continue;
        }
        item.availability = 'open';
        item.verified_at = verifiedAt;
      }
      const identity = jobIdentity(item.canonical_url, item.platform, item.external_id);
      const equivalentSources = sources.filter(source =>
        sameJob(identity, jobIdentity(source.canonical_url, source.platform, source.external_id)) ||
        sameJob(identity, jobIdentity(source.opportunity_url)));
      const knownUrls = new Set(equivalentSources.map(source => source.opportunity_url));
      if (knownUrls.size > 1) {
        result.duplicates++;
        result.errors.push({ index, code:'ambiguous_duplicate' });
        continue;
      }
      if (knownUrls.size === 1) {
        item.canonical_url = knownUrls.values().next().value!;
        const alternate = equivalentSources.find(source => normalizedPlatform(source.platform) === normalizedPlatform(item.platform) &&
          sameJob(identity, jobIdentity(source.canonical_url, source.platform, source.external_id)));
        if (alternate) {
          item.source_url = alternate.canonical_url;
          item.platform = alternate.platform;
        }
      } else if (matchingApplications(candidates, identity).some(record => record.submitted_at || record.status === 'submitted')) {
        result.duplicates++;
        continue;
      }
      if (seen.has(item.source_url)) {
        result.duplicates++; continue;
      }
      seen.add(item.source_url);
      const match = await db.prepare<{id: string; canonical_url: string}>(`SELECT o.id,o.canonical_url FROM praxis_opportunities o
        LEFT JOIN praxis_opportunity_sources s ON s.opportunity_id=o.id
        WHERE o.account_id=? AND (o.canonical_url=? OR s.canonical_url=? OR (s.platform=? AND s.external_id=? AND s.external_id IS NOT NULL)) LIMIT 2`)
        .bind(account,item.canonical_url,item.source_url,item.platform,item.external_id).all();
      const ids = [...new Set(match.results.map(row => row.id))];
      if (ids.length > 1 || (ids.length === 1 && match.results.some(row => row.canonical_url !== item.canonical_url))) {
        result.duplicates++; result.errors.push({index, code:'ambiguous_duplicate'}); continue;
      }
      item.id = crypto.randomUUID();
      if (planned.has(item.canonical_url)) result.duplicates++;
      else if (ids.length) result.updated++;
      else result.created++;
      planned.add(item.canonical_url);
      valid.push(item as Item & {id: string});
    } catch (error) { result.rejected++; result.errors.push({index, code:'invalid_record', message:(error as Error).message}); }
  }
  if (dryRun) return result;
  const statements = [];
  const counted = new Set<string>();
  const columns = ['id','account_id','canonical_url',...curatorFields,'discovered_at','created_at','updated_at'];
  for (const item of valid) {
    const values = columns.map(column => column === 'account_id' ? account : column === 'created_at' || column === 'updated_at' ? now : item[column]!);
    const updates = curatorFields.map(key => key === 'availability'
      ? "availability=CASE WHEN excluded.availability='unknown' THEN praxis_opportunities.availability ELSE excluded.availability END"
      : key + '=COALESCE(excluded.' + key + ',praxis_opportunities.' + key + ')').join(',');
    const count = !counted.has(item.canonical_url);
    counted.add(item.canonical_url);
    statements.push(db.prepare(`INSERT INTO praxis_opportunities (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})
      ON CONFLICT(account_id, canonical_url) DO NOTHING`).bind(...values));
    if (count) {
      statements.push(db.prepare(`UPDATE praxis_feed_sync_runs
        SET created=created+changes(), updated=updated+1-changes() WHERE id=? AND status='running'`)
        .bind(payload.run_id));
    }
    const assignments = updates.replaceAll(/excluded\.([a-z_]+)/g,'?');
    const updateValues = curatorFields.flatMap(key => key === 'availability' ? [item[key]!,item[key]!] : [item[key]!]);
    statements.push(db.prepare(`UPDATE praxis_opportunities SET ${assignments}, updated_at=?, revision=revision+1
      WHERE account_id=? AND canonical_url=? AND id<>?`).bind(...updateValues,now,account,item.canonical_url,item.id));
    statements.push(db.prepare(`INSERT INTO praxis_opportunity_sources (id,account_id,opportunity_id,platform,external_id,original_url,canonical_url,created_at)
      SELECT ?,account_id,id,?,?,?,?,? FROM praxis_opportunities WHERE account_id=? AND canonical_url=?
      ON CONFLICT(account_id, canonical_url) DO UPDATE SET original_url=CASE
        WHEN praxis_opportunity_sources.opportunity_id=excluded.opportunity_id THEN excluded.original_url
        ELSE NULL END`)
      .bind(crypto.randomUUID(),item.platform,item.external_id,item.job_url,item.source_url,now,account,item.canonical_url));
    statements.push(db.prepare('INSERT INTO praxis_opportunity_events(id,opportunity_id,event_type,actor,details,created_at) SELECT ?,id,?,?,?,? FROM praxis_opportunities WHERE account_id=? AND canonical_url=?')
      .bind(crypto.randomUUID(),'curated','curator',JSON.stringify(Object.fromEntries(curatorFields.map(key=>[key,item[key]]))),now,account,item.canonical_url));
  }
  const status = result.rejected || result.errors.length ? 'partial' : 'complete';
  try {
    await db.prepare(`INSERT INTO praxis_feed_sync_runs(id,account_id,request_hash,status,received,created,updated,duplicates,rejected,errors_json,started_at,completed_at)
      VALUES(?,?,?,'running',?,0,0,0,0,'[]',?,NULL)`).bind(payload.run_id,account,hash,result.received,now).run();
  } catch (error) {
    const existing = await db.prepare<Run>('SELECT * FROM praxis_feed_sync_runs WHERE id=?').bind(payload.run_id).first();
    if (existing && existing.account_id === account && existing.request_hash === hash && ['complete','partial'].includes(existing.status)) return {received:existing.received,created:existing.created,updated:existing.updated,duplicates:existing.duplicates,rejected:existing.rejected,errors:JSON.parse(existing.errors_json) as Issue[],replayed:true,dry_run:false};
    if (existing) throw new TypeError('Run ID is already in use');
    throw error;
  }
  statements.push(db.prepare(`UPDATE praxis_feed_sync_runs SET status=?,duplicates=?,rejected=?,errors_json=?,completed_at=? WHERE id=? AND status='running' RETURNING created,updated`)
    .bind(status,result.duplicates,result.rejected,JSON.stringify(result.errors),now,payload.run_id));
  try {
    const write = await db.batch(statements);
    const actual = write.at(-1)!.results[0] as {created: number; updated: number};
    result.created = actual.created;
    result.updated = actual.updated;
  }
  catch (error) {
    await db.prepare("UPDATE praxis_feed_sync_runs SET status='failed',errors_json=?,completed_at=? WHERE id=? AND status='running'").bind('[{"code":"batch_failed"}]',new Date().toISOString(),payload.run_id).run();
    throw error;
  }
  return result;
}

export async function updateOpportunity(db: Database, account: string, id: string, input: Change) {
  requireAccount(account);
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['state','personal_notes','revision','application_id','confirmed','discard_reason'].includes(key)) ||
      !Number.isSafeInteger(input.revision) || input.revision < 1 ||
      (own(input,'state') && !opportunityStates.includes(input.state!)) ||
      (own(input,'personal_notes') && input.personal_notes !== null && (typeof input.personal_notes !== 'string' || input.personal_notes.length > 5000)) ||
      (own(input,'discard_reason') && (input.state !== 'discarded' || typeof input.discard_reason !== 'string' || !input.discard_reason!.trim() || input.discard_reason.length > 1000)) ||
      (!own(input,'state') && !own(input,'personal_notes'))) throw new TypeError('Invalid update');
  if (input.state === 'submitted') {
    if (input.confirmed !== true || typeof input.application_id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.application_id)) throw new TypeError('Explicit confirmation and an application ID are required');
    const application = await db.prepare("SELECT id FROM applications WHERE id=? AND account_id=? AND (submitted_at IS NOT NULL OR status='submitted')").bind(input.application_id, account).first();
    if (!application) throw new TypeError('Submitted application not found');
  } else if (own(input,'application_id') || own(input,'confirmed')) throw new TypeError('Confirmation is only accepted for submitted applications');
  const current = await db.prepare<Pick<Opportunity, 'manual_state' | 'personal_notes' | 'revision'>>('SELECT manual_state,personal_notes,revision FROM praxis_opportunities WHERE id=? AND account_id=?').bind(id, account).first();
  if (!current) return {error:'not_found'};
  if (current.revision !== input.revision) return {error:'revision_conflict'};
  const state = input.state ?? current.manual_state, notes = own(input,'personal_notes') ? input.personal_notes! : current.personal_notes;
  const now = new Date().toISOString();
  const applicationId = input.state === 'submitted' ? input.application_id! : null;
  const [event] = await db.batch([
    db.prepare(`INSERT INTO praxis_opportunity_events(id,opportunity_id,event_type,actor,details,created_at)
      SELECT ?,id,'manual_update','owner',?,? FROM praxis_opportunities WHERE id=? AND revision=?`)
      .bind(crypto.randomUUID(),JSON.stringify({previous_state:current.manual_state,state,...(own(input,'discard_reason') ? {discard_reason:input.discard_reason!.trim()} : {})}),now,id,input.revision),
    db.prepare('UPDATE praxis_opportunities SET manual_state=?,personal_notes=?,application_id=COALESCE(?,application_id),revision=revision+1,updated_at=? WHERE id=? AND revision=?')
      .bind(state,notes,applicationId,now,id,input.revision),
  ]);
  return event.meta.changes ? {id,revision:input.revision+1} : {error:'revision_conflict'};
}

// An explicit owner action records a submitted application without inventing its submission date.
export async function confirmOpportunityApplication(db: Database, account: string, id: string, input: {revision: number; confirmed: boolean; submitted_at?: string | null}) {
  requireAccount(account);
  if (!input || input.confirmed !== true || !Number.isSafeInteger(input.revision) || input.revision < 1 ||
      Object.keys(input).some(key=>!['revision','confirmed','submitted_at'].includes(key))) throw new TypeError('Explicit confirmation and revision are required');
  const submittedAt = input.submitted_at ?? null;
  if (submittedAt !== null && (typeof submittedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(submittedAt) ||
      !Number.isFinite(Date.parse(submittedAt + 'T00:00:00Z')) || new Date(submittedAt + 'T00:00:00Z').toISOString().slice(0,10) !== submittedAt)) {
    throw new TypeError('Invalid submission date');
  }
  const item=await db.prepare<Opportunity>(opportunitySelection + ' WHERE o.id=? AND o.account_id=?').bind(id, account).first();
  if (!item) return {error:'not_found'};
  if (item.application_id && item.manual_state === 'submitted') return {id,application_id:item.application_id,replayed:true};
  if (item.revision !== input.revision) return {error:'revision_conflict'};
  if (item.application_id) {
    const result=await updateOpportunity(db,account,id,{revision:input.revision,state:'submitted',application_id:item.application_id,confirmed:true});
    return result.error ? result : {id,application_id:item.application_id,replayed:false};
  }
  const sourceRows = await db.prepare<Source>('SELECT canonical_url,platform,external_id FROM praxis_opportunity_sources WHERE opportunity_id=?').bind(id).all();
  const candidates = await applicationCandidates(db, account);
  const matches = new Map(sourceRows.results.flatMap(source => matchingApplications(candidates,
    jobIdentity(source.canonical_url, source.platform, source.external_id))).map(app => [app.id, app]));
  for (const app of matchingApplications(candidates, jobIdentity(item.canonical_url))) matches.set(app.id, app);
  if (matches.size > 1) return {error:'application_requires_review'};
  const existing=matches.values().next().value;
  if (existing && existing.status !== 'submitted' && !existing.submitted_at) return {error:'application_requires_review'};
  const now=new Date().toISOString(), applicationId=existing?.id || crypto.randomUUID(), companyId=crypto.randomUUID();
  const actions=[];
  if (!existing) {
    actions.push(db.prepare(`INSERT INTO companies(id,account_id,name,created_at,updated_at)
      SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM praxis_opportunities WHERE id=? AND revision=? AND application_id IS NULL)`)
      .bind(companyId,account,item.company,now,now,id,input.revision));
    actions.push(db.prepare(`INSERT INTO applications(id,account_id,reference_number,company_id,platform_id,role,job_url,canonical_url,status,submitted_at,source,created_at,updated_at)
      SELECT ?,?,COALESCE((SELECT MAX(reference_number) FROM applications WHERE account_id=?),0)+1,?,
        (SELECT id FROM platforms WHERE lower(name)=lower(?) LIMIT 1),?,?,?,'submitted',?,'praxis_opportunities',?,?
      WHERE EXISTS (SELECT 1 FROM praxis_opportunities WHERE id=? AND revision=? AND application_id IS NULL)`)
      .bind(applicationId,account,account,companyId,item.platform,item.role,item.job_url,item.canonical_url,submittedAt,now,now,id,input.revision));
    actions.push(db.prepare(`INSERT INTO application_events(id,application_id,event_type,new_status,event_at,description,source,created_at)
      SELECT ?,id,'created','submitted',?,'User confirmed a previously submitted application.','praxis_opportunities',?
      FROM applications WHERE id=?`).bind(crypto.randomUUID(),now,now,applicationId));
  }
  actions.push(db.prepare(`INSERT INTO praxis_opportunity_events(id,opportunity_id,event_type,actor,details,created_at)
    SELECT ?,id,'application_confirmed','owner',?,? FROM praxis_opportunities WHERE id=? AND revision=? AND application_id IS NULL`)
    .bind(crypto.randomUUID(),JSON.stringify({application_id:applicationId}),now,id,input.revision));
  actions.push(db.prepare(`UPDATE praxis_opportunities SET application_id=?,manual_state='submitted',revision=revision+1,updated_at=?
    WHERE id=? AND revision=? AND application_id IS NULL`).bind(applicationId,now,id,input.revision));
  try {
    const results=await db.batch(actions);
    if (results.at(-1)!.meta.changes) return {id,application_id:applicationId,replayed:false};
    // A second click with the same revision loses the race to the first: report the application it saved.
    const saved=await db.prepare<Pick<Opportunity, 'application_id' | 'manual_state'>>('SELECT application_id,manual_state FROM praxis_opportunities WHERE id=?').bind(id).first();
    return saved?.application_id && saved.manual_state === 'submitted' ? {id,application_id:saved.application_id,replayed:true} : {error:'revision_conflict'};
  } catch (error) {
    if (/UNIQUE constraint failed/.test((error as Error)?.message || '')) return {error:'application_requires_review'};
    throw error;
  }
}
