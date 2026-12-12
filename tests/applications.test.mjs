import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { findDuplicates, mergeApplications, recordApplicationFeedback, writeApplication } from '../src/application-lifecycle.mjs';
import { ingestOpportunities } from '../src/opportunities.mjs';
import { createApplication, getApplication, listApplications, updateApplication } from '../src/applications.mjs';
import { runApplicationTool } from '../mcp/application-tools.mjs';

const ACCOUNT = 'acct_owner';

export function database() {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  sql.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0003_opportunities.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0004_application_lifecycle.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0005_accounts.sql', import.meta.url), 'utf8'));
  let tail = Promise.resolve();
  return {
    sql,
    prepare(text) {
      return { bind(...values) {
        const query = sql.prepare(text);
        return {
          all: async () => ({ results: query.all(...values) }),
          first: async () => query.get(...values),
          run: async () => ({ meta: query.run(...values) }),
          read: /^(SELECT|WITH)/i.test(text.trim()) || text.includes('RETURNING created,updated'),
        };
      } };
    },
    async batch(queries) {
      const previous = tail;
      let release;
      tail = new Promise(resolve => { release = resolve; });
      await previous;
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const query of queries) results.push(await (query.read ? query.all() : query.run()));
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      } finally { release(); }
    },
  };
}
test('idempotent creation, duplicate URL rejection, guarded transitions and history', async () => {
  const db = database();
  const input = { company: 'Synthetic', role: 'Fixture', status: 'submitted', job_url: 'https://example.test/job?utm_source=x' };
  const key = 'synthetic-example-key';
  const record = await createApplication(db,ACCOUNT, 'test-owner', key, input);
  assert.deepEqual(await createApplication(db,ACCOUNT, 'test-owner', key, input), record);
  assert.deepEqual(await createApplication(db,ACCOUNT, 'test-owner', key, { ...input, role: 'Changed' }), { error: 'idempotency_conflict' });
  await assert.rejects(createApplication(db,ACCOUNT, 'test-owner', 'another-example-key', input), /UNIQUE constraint failed/);
  assert.equal((await listApplications(db,ACCOUNT)).items.length, 1);
  assert.equal((await getApplication(db,ACCOUNT, record.id)).item.reference_number, 1);
  assert.equal((await updateApplication(db,ACCOUNT, record.id, { revision: 1, status: 'interview' })).revision, 2);
  assert.equal((await updateApplication(db,ACCOUNT, record.id, { revision: 1, status: 'offer' })).error, 'revision_conflict');
  await updateApplication(db,ACCOUNT, record.id, { revision: 2, status: 'archived' });
  await updateApplication(db,ACCOUNT, record.id, { revision: 3, status: 'interview' });
  const detail = await getApplication(db,ACCOUNT, record.id);
  assert.equal(detail.item.archived_at, null);
  assert.equal(detail.item.status, 'interview');
  assert.deepEqual(detail.events.map(event => event.event_type).sort(), ['archived', 'created', 'restored', 'status_changed']);
});

test('competing submissions with different URLs for the same job commit only one record', async () => {
  const db = database();
  const submit = suffix => writeApplication(db,ACCOUNT,'owner','confirm',{
    key:'test-alias-confirm-' + suffix, confirmed:true, company:'Synthetic', role:'Example',
    platform:'Trampos.co', job_url:'https://trampos.co/oportunidades/1966' + suffix,
  });
  const results = await Promise.all([submit(''),submit('-slug')]);
  assert.equal(results.filter(result => result.receipt_id).length,1);
  assert.equal((await listApplications(db,ACCOUNT)).items.length,1);
});

test('merge preview reports conflicting dates and leaves both rows untouched', async () => {
  const db = database();
  const source = await createApplication(db,ACCOUNT,'owner','test-preview-source',{company:'Synthetic',role:'Example',job_url:'https://trampos.co/oportunidades/1888'});
  const target = await createApplication(db,ACCOUNT,'owner','test-preview-target',{company:'Synthetic',role:'Example',job_url:'https://example.test/other'});
  db.sql.prepare("UPDATE applications SET canonical_url='https://trampos.co/oportunidades/1888-example',submitted_at='2026-09-15' WHERE id=?").run(target.id);
  db.sql.prepare("UPDATE applications SET submitted_at='2026-09-16' WHERE id=?").run(source.id);
  const preview = await runApplicationTool(db,ACCOUNT,'owner','praxis_preview_merge',{
    source_id:source.id,target_id:target.id,source_revision:1,target_revision:1,
  });
  assert.deepEqual(preview.conflicts,['submitted_at']);
  assert.equal(preview.target.id,target.id);
  assert.equal((await listApplications(db,ACCOUNT)).items.length,2);
  assert.equal(db.sql.prepare('SELECT count(*) AS count FROM praxis_application_merges').get().count,0);
});

test('a direct confirmation links a matching feed record and preserves its submitted answers', async () => {
  const db = database();
  const job = {
    company:'Synthetic',role:'Manual entry',platform:'Trampos.co',job_url:'https://trampos.co/oportunidades/42756-role',
    discovered_at:'2026-11-04T12:00:00Z',
  };
  await ingestOpportunities(db,ACCOUNT,{schema_version:1,run_id:'synthetic-direct-radar',items:[job]});
  const result = await runApplicationTool(db,ACCOUNT,'owner','praxis_confirm_application',{
    key:'synthetic-direct-confirm-01',company:job.company,role:job.role,job_url:'https://trampos.co/oportunidades/42756',
    confirmed:true,submitted_at:'2026-11-05',answers:[{question:'Question',content:'Exact text',state:'submitted'}],
  });
  const opp = db.sql.prepare('SELECT id,revision,application_id,manual_state FROM praxis_opportunities').get();
  assert.equal(opp.application_id,result.id);
  assert.equal(opp.manual_state,'submitted');
  assert.equal((await getApplication(db,ACCOUNT,result.id)).questions[0].versions[0].content,'Exact text');
  assert.deepEqual(await runApplicationTool(db,ACCOUNT,'owner','praxis_decide_opportunity',{
    id:opp.id,revision:opp.revision,key:'synthetic-deny-discard-01',confirmed:true,decision:'discard',reason:'No longer interested',
  }),{error:'opportunity_already_applied'});
  assert.equal((await getApplication(db,ACCOUNT,result.id)).item.status,'submitted');
});

test('confirms one application with full immutable answers and atomically links the opportunity', async () => {
  const db = database();
  await ingestOpportunities(db,ACCOUNT, {schema_version:1,run_id:'synthetic-opportunity-001',items:[{
    company:'Example', role:'QA', platform:'Trampos', job_url:'https://trampos.co/oportunidades/123-qa',
    discovered_at:'2026-12-03T12:00:00Z',
  }]});
  const opp = db.sql.prepare('SELECT * FROM praxis_opportunities').get();
  const input = {
    key:'synthetic-confirm-001', opportunity_id:opp.id, opportunity_revision:1, confirmed:true,
    submitted_at:'2026-12-03', requested_salary:2500, currency:'BRL', salary_period:'monthly',
    professional_intro:'Portfolio', cover_letter:'Letter', selected_skills:['QA'], submission_evidence:['Receipt retained'],
    answers:[{question:'Por quê?', content:'  Texto integral.  ', state:'submitted'}, {question:'Outras informações?',content:'Versão elaborada',state:'unverified'}],
  };
  const first = await writeApplication(db,ACCOUNT, 'owner', 'confirm', input);
  assert.equal(first.status,'submitted');
  assert.deepEqual(await writeApplication(db,ACCOUNT, 'owner', 'confirm', input), first);
  assert.deepEqual(await writeApplication(db,ACCOUNT, 'owner', 'confirm', {...input, requested_salary:2600}), {error:'idempotency_conflict'});
  const record = await getApplication(db,ACCOUNT, first.id);
  assert.equal(record.item.requested_salary, 2500);
  assert.equal(record.item.cover_letter, 'Letter');
  assert.equal(record.item.submitted_at, '2026-12-03');
  assert.equal(db.sql.prepare('SELECT application_id FROM praxis_opportunities').get().application_id, first.id);
  const [question, unverified] = record.questions;
  assert.equal(unverified.versions[0].verification_status, 'unknown');
  assert.equal(unverified.submitted_version_id, null);
  const revise = content => ({key: 'synthetic-revision-' + content, id:first.id, revision:1, answers:[{
    question_id:question.id, expected_version_id:question.current_version_id, state:'draft', content,
  }]});
  const results = await Promise.all([writeApplication(db,ACCOUNT,'owner','answers',revise('one')), writeApplication(db,ACCOUNT,'owner','answers',revise('two'))]);
  assert.equal(results.filter(result => result.error === 'revision_conflict').length, 1);
  const after = await getApplication(db,ACCOUNT, first.id);
  assert.equal(after.questions[0].versions.length, 2);
  assert.equal(after.questions[0].versions.find(v=>v.id===question.submitted_version_id).content,'  Texto integral.  ');
  assert.equal(after.questions[0].submitted_version_id,question.submitted_version_id);
});

test('merge retains provenance, questions and linked opportunities, and radar follows the original URL', async () => {
  const db = database();
  db.sql.exec("INSERT INTO companies(id,account_id,name,created_at,updated_at) VALUES('a','acct_owner','Examplé Co','x','x'),('b','acct_owner','Example  Co','x','x')");
  const insert = db.sql.prepare("INSERT INTO applications(id,account_id,reference_number,company_id,role,canonical_url,job_url,status,submitted_at,notes,created_at,updated_at) VALUES(?,'acct_owner',?,?,'Analista',?,?,'submitted',?,?,'x','x')");
  const primary = 'https://www.trampos.co/oportunidades/123-analista';
  const alternate = 'https://trampos.co/oportunidades/123-outro-slug';
  insert.run('keep',1,'a',primary,primary,'2026-12-02',null);
  insert.run('merge',2,'b',alternate,alternate,'2026-12-01','nota original');
  insert.run('similar',3,'a','https://trampos.co/oportunidades/456','https://trampos.co/oportunidades/456','2026-12-01',null);
  db.sql.exec(`INSERT INTO praxis_opportunities(id,account_id,canonical_url,company,role,discovered_at,created_at,updated_at,application_id,manual_state)
    VALUES('radar','acct_owner','https://trampos.co/oportunidades/123-outro-slug','Example Co','Analista','x','x','x','merge','submitted');
    INSERT INTO praxis_opportunity_sources(id,account_id,opportunity_id,platform,original_url,canonical_url,created_at)
    VALUES('src','acct_owner','radar','Trampos','https://trampos.co/oportunidades/123-outro-slug','https://trampos.co/oportunidades/123-outro-slug','x');`);
  await writeApplication(db,ACCOUNT,'owner','answers',{key:'synthetic-source-answer',id:'merge',revision:1,answers:[{question:'Q?',content:'A',state:'draft'}]});
  const matches = await findDuplicates(db,ACCOUNT,{id:'keep'});
  assert.equal(matches.items.find(row=>row.id==='merge').evidence,'job_identity');
  assert.equal(matches.items.find(row=>row.id==='similar').evidence,'company_and_role');
  const input = {key:'synthetic-merge-001',source_id:'merge',target_id:'keep',source_revision:2,target_revision:1,confirmed:true};
  assert.deepEqual(await mergeApplications(db,ACCOUNT,'owner',{...input,source_id:'similar'}),{error:'job_identity_mismatch'});
  const result = await mergeApplications(db,ACCOUNT,'owner',input);
  assert.equal(result.id,'keep');
  assert.deepEqual(await mergeApplications(db,ACCOUNT,'owner',input),result);
  assert.equal((await listApplications(db,ACCOUNT)).items.length,2);
  const archived = await getApplication(db,ACCOUNT,'merge');
  assert.equal(archived.item.id,'keep');
  assert.equal(archived.item.submitted_at,'2026-12-02');
  assert.equal(archived.questions[0].versions[0].content,'A');
  assert.equal(archived.merged_records[0].notes,'nota original');
  assert.equal(archived.merged_records[0].submitted_at,'2026-12-01');
  assert.equal(db.sql.prepare("SELECT application_id FROM praxis_opportunities WHERE id='radar'").get().application_id,'keep');
  const replay = await ingestOpportunities(db,ACCOUNT,{schema_version:1,run_id:'synthetic-radar-replay-01',items:[{
    company:'Example Co',role:'Analista',platform:'Trampos.co',job_url:'https://www.trampos.co/oportunidades/123-new-slug',discovered_at:'2026-12-04T12:00:00Z',
  }]});
  assert.equal(replay.created,0);
  assert.equal(db.sql.prepare('SELECT count(*) AS n FROM praxis_opportunities').get().n,1);
});

test('confirming an application recorded earlier by its ID links the feed record of the same job', async () => {
  const db = database();
  const job = { company:'Synthetic Plyn', role:'Technical writer', platform:'Synthetic board',
    job_url:'https://jobs.example.test/vagas/3003?utm_source=feed', discovered_at:'2026-10-01T12:00:00Z' };
  await ingestOpportunities(db,ACCOUNT,{schema_version:1,run_id:'synthetic-prior-app-feed',items:[job]});
  const draft = await runApplicationTool(db,ACCOUNT,'owner','praxis_upsert_application',{
    key:'synthetic-prior-app-upsert',company:job.company,role:job.role,platform:job.platform,job_url:'https://jobs.example.test/vagas/3003',
  });
  const confirmed = await runApplicationTool(db,ACCOUNT,'owner','praxis_confirm_application',{
    key:'synthetic-prior-app-confirm',id:draft.id,revision:draft.revision,confirmed:true,submitted_at:'2026-10-03',
  });
  assert.equal(confirmed.status,'submitted');
  const opp = db.sql.prepare('SELECT application_id,manual_state FROM praxis_opportunities').get();
  assert.equal(opp.application_id,draft.id);
  assert.equal(opp.manual_state,'submitted');
  assert.equal(db.sql.prepare('SELECT submitted_at FROM applications WHERE id=?').get(draft.id).submitted_at,'2026-10-03');
  assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM applications').get().n,1);
});

test('recruiter feedback is scoped, durable and independent of the last active stage during a hold', async () => {
  const db = database();
  const { id } = await createApplication(db, ACCOUNT, 'principal', 'synthetic-feedback-create', {
    company: 'Synthetic', role: 'Example', status: 'submitted',
  });
  const feedback = {
    id, revision:1, key:'synthetic-feedback-hold', outcome:'on_hold', channel:'email',
    received_on:'2026-10-12', description:'Hiring paused while the team reviews its needs.',
  };
  assert.deepEqual(await recordApplicationFeedback(db, 'acct_other', 'principal', feedback), {error:'not_found'});
  const first = await recordApplicationFeedback(db, ACCOUNT, 'principal', feedback);
  assert.equal(first.revision, 2);
  assert.deepEqual(await recordApplicationFeedback(db, ACCOUNT, 'principal', feedback), first);
  assert.deepEqual(await recordApplicationFeedback(db, ACCOUNT, 'principal', {...feedback, description:'Edited'}), {error:'idempotency_conflict'});
  assert.deepEqual(await recordApplicationFeedback(db, ACCOUNT, 'principal', {...feedback, key:'synthetic-feedback-stale'}), {error:'revision_conflict'});
  const detail = await getApplication(db, ACCOUNT, id);
  assert.equal(detail.item.status, 'submitted');
  assert.equal(detail.item.feedback_status, 'on_hold');
  const entries = detail.events.filter(event => event.event_type === 'recruiter_feedback');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].description, feedback.description);
  assert.equal(entries[0].event_at, feedback.received_on);
  assert.equal(entries[0].source, 'email');

  await updateApplication(db, ACCOUNT, id, {revision:2, notes:'Keep this note'});
  assert.equal((await listApplications(db, ACCOUNT)).items[0].feedback_status, 'on_hold');
  const followup = await recordApplicationFeedback(db, ACCOUNT, 'principal', {
    ...feedback, revision:3, key:'synthetic-feedback-resumed', outcome:'interview', channel:'manual',
  });
  assert.equal(followup.revision, 4);
  const resumed = (await getApplication(db, ACCOUNT, id)).item;
  assert.equal(resumed.status, 'interview');
  assert.equal(resumed.feedback_status, null);
  assert.equal(resumed.notes, 'Keep this note');
});
