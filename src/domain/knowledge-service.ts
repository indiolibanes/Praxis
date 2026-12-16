import type { Database, Result, Scalar } from '../persistence-types';

type Provenance = { verification_status?: string; provenance?: string; language?: string };
type Question = Provenance & {
  application_id: string; question_text: string; question_type?: string;
  display_order?: number; character_limit?: number; required?: boolean;
};
type Answer = Provenance & {
  content: string; author_type?: string; source_assistant?: string;
  expected_version_id?: string | null; version_notes?: string;
};
type Confirmation = { expected_version_id: string; exact: boolean; confirmed: boolean; version_notes?: string };

/* Praxis knowledge service. D1 is injected; callers must authorize each operation. */
const STATES = new Set(['draft','reviewed','submitted_confirmed','submitted_exact_text_unverified','recovered_summary','unknown']);
const AUTHORS = new Set(['human','ai_assisted','ai_generated','imported']);
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
function required(v: unknown, field: string, max = 20000) {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new TypeError(`Invalid ${field}`);
  return v.trim();
}
function textExact(v: unknown, field: string, max = 20000) {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new TypeError(`Invalid ${field}`);
  return v;
}
function changes(result: Result<unknown>) { return result.meta?.changes ?? 0; }
function value(v: string | undefined): string | null;
function value(v: string | undefined, fallback: string): string;
function value(v: string | undefined, fallback: string | null = null) { return v == null || v === '' ? fallback : v; }
function stmt(db: Database, sql: string, ...args: Scalar[]) { return db.prepare(sql).bind(...args); }
function accountOf(account: string) {
  if (typeof account !== 'string' || !/^acct_[a-zA-Z0-9_-]{1,120}$/.test(account)) throw new TypeError('Account required');
  return account;
}
// Records reached by ID are checked against their account before any read or write.
async function ownsApplication(db: Database, account: string, application: string) {
  return Boolean(await stmt(db, 'SELECT 1 AS ok FROM applications WHERE id=? AND account_id=?', application, accountOf(account)).first());
}
async function ownsAnswer(db: Database, account: string, answer: string) {
  return Boolean(await stmt(db, `SELECT 1 AS ok FROM answers a JOIN questions q ON q.id=a.question_id
    JOIN applications p ON p.id=q.application_id WHERE a.id=? AND p.account_id=?`, answer, accountOf(account)).first());
}
async function ownsEntry(db: Database, account: string, entry: string) {
  return Boolean(await stmt(db, 'SELECT 1 AS ok FROM knowledge_entries WHERE id=? AND account_id=?', entry, accountOf(account)).first());
}
export async function createQuestion(db: Database, account: string, input: Question) {
  const application = required(input.application_id, 'application id', 128);
  if (!await ownsApplication(db, account, application)) return {error:'not_found'};
  const question = textExact(input.question_text, 'question', 10000);
  const verification = value(input.verification_status, 'unknown');
  if (!STATES.has(verification)) throw new TypeError('Invalid verification status');
  const q = id(), answer = id(), time = now();
  await db.batch([
    stmt(db, `INSERT INTO questions(id,application_id,question_text,question_type,display_order,character_limit,required,provenance,verification_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,q,application,question,value(input.question_type),input.display_order ?? 0,input.character_limit ?? null,input.required == null ? null : Number(input.required),value(input.provenance),verification,time,time),
    stmt(db, `INSERT INTO answers(id,question_id,created_at,updated_at) VALUES(?,?,?,?)`,answer,q,time,time),
  ]);
  return {id:q, answer_id:answer};
}
export async function listQuestions(db: Database, account: string, applicationId: string) {
  return (await stmt(db, `SELECT q.*,a.id AS answer_id,a.current_version_id,a.submitted_version_id FROM questions q JOIN applications p ON p.id=q.application_id LEFT JOIN answers a ON a.question_id=q.id WHERE q.application_id=? AND p.account_id=? ORDER BY q.display_order,q.created_at,q.id`,required(applicationId,'application id',128),accountOf(account)).all()).results;
}
export async function answerHistory(db: Database, account: string, answerId: string) {
  answerId = required(answerId,'answer id',128);
  if (!await ownsAnswer(db, account, answerId)) return [];
  return (await stmt(db, `SELECT * FROM answer_versions WHERE answer_id=? ORDER BY version_number`,answerId).all()).results;
}
/** expectedVersion is the currently observed version id, or null for the first version. */
export async function saveAnswer(db: Database, account: string, answerId: string, input: Answer) {
  answerId = required(answerId,'answer id',128);
  if (!await ownsAnswer(db, account, answerId)) return {error:'conflict_or_not_found'};
  const content = textExact(input.content,'content');
  const author = value(input.author_type,'human'), state = value(input.verification_status,'draft');
  if (!AUTHORS.has(author) || !STATES.has(state)) throw new TypeError('Invalid author or verification status');
  // Confirmation is an explicit operation; a suggested or recovered text cannot silently become submitted.
  if (state === 'submitted_confirmed' || state === 'submitted_exact_text_unverified') throw new TypeError('Use confirmSubmittedAnswer');
  const expected = input.expected_version_id ?? null, version = id(), time = now();
  const result = await db.batch([
    stmt(db, `INSERT INTO answer_versions(id,answer_id,version_number,content,language,author_type,source_assistant,provenance,verification_status,version_notes,created_at) SELECT ?,a.id,COALESCE((SELECT MAX(version_number) FROM answer_versions WHERE answer_id=a.id),0)+1,?,?,?,?,?,?,?,? FROM answers a WHERE a.id=? AND a.current_version_id IS ?`, version,content,value(input.language,'pt-BR'),author,value(input.source_assistant),value(input.provenance),state,value(input.version_notes),time,answerId,expected),
    stmt(db, `UPDATE answers SET current_version_id=?,updated_at=? WHERE id=? AND current_version_id IS ? AND EXISTS (SELECT 1 FROM answer_versions WHERE id=? AND answer_id=answers.id)`,version,time,answerId,expected,version)
  ]);
  if (changes(result[0]) !== 1 || changes(result[1]) !== 1) return {error:'conflict_or_not_found'};
  return {id:version};
}
/** Creates a distinct immutable submission version. Caller must receive explicit human confirmation. */
export async function confirmSubmittedAnswer(db: Database, account: string, answerId: string, input: Confirmation) {
  answerId=required(answerId,'answer id',128);
  if (!await ownsAnswer(db, account, answerId)) return {error:'conflict_or_not_found'};
  const expected=required(input.expected_version_id,'expected version',128);
  const state=input.exact === true ? 'submitted_confirmed' : input.exact === false ? 'submitted_exact_text_unverified' : null;
  if (!state || input.confirmed !== true) throw new TypeError('Explicit confirmation and exactness are required');
  const version=id(), time=now();
  const result=await db.batch([
    stmt(db, `INSERT INTO answer_versions(id,answer_id,version_number,content,language,author_type,source_assistant,provenance,verification_status,version_notes,created_at) SELECT ?,a.id,COALESCE((SELECT MAX(version_number) FROM answer_versions WHERE answer_id=a.id),0)+1,v.content,v.language,v.author_type,v.source_assistant,v.provenance,?,?,? FROM answers a JOIN answer_versions v ON v.id=a.current_version_id AND v.answer_id=a.id WHERE a.id=? AND a.current_version_id=? AND a.submitted_version_id IS NULL`,version,state,value(input.version_notes),time,answerId,expected),
    stmt(db, `UPDATE answers SET current_version_id=?,submitted_version_id=?,updated_at=? WHERE id=? AND current_version_id=? AND submitted_version_id IS NULL AND EXISTS(SELECT 1 FROM answer_versions WHERE id=? AND answer_id=answers.id)`,version,version,time,answerId,expected,version)
  ]);
  if(changes(result[0])!==1 || changes(result[1])!==1) return {error:'conflict_or_not_found'};
  return {id:version};
}
export async function createKnowledge(db: Database, account: string, input: Provenance & { title: string; content: string }) {
  accountOf(account);
  const title=required(input.title,'title',300), content=textExact(input.content,'content');
  const status=value(input.verification_status,'unknown');
  if(!STATES.has(status)) throw new TypeError('Invalid verification status');
  const entry=id(), version=id(), time=now();
  await db.batch([
    stmt(db,`INSERT INTO knowledge_entries(id,account_id,title,language,provenance,verification_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)`,entry,account,title,value(input.language,'pt-BR'),value(input.provenance),status,time,time),
    stmt(db,`INSERT INTO knowledge_versions(id,entry_id,version_number,content,provenance,verification_status,created_at) VALUES(?,?,1,?,?,?,?)`,version,entry,content,value(input.provenance),status,time),
    stmt(db,`UPDATE knowledge_entries SET current_version_id=? WHERE id=?`,version,entry)
  ]);
  return {id:entry,version_id:version,revision:1};
}
export async function reviseKnowledge(db: Database, account: string, entry: string, input: Provenance & { content: string; expected_revision: number }) {
  entry=required(entry,'entry id',128); const content=textExact(input.content,'content');
  if(!await ownsEntry(db,account,entry)) return {error:'conflict_or_not_found'};
  if(!Number.isSafeInteger(input.expected_revision) || input.expected_revision < 1) throw new TypeError('Expected revision required');
  const state=value(input.verification_status,'unknown'); if(!STATES.has(state)) throw new TypeError('Invalid verification status');
  const version=id(),time=now(), revision=input.expected_revision;
  const result=await db.batch([
    stmt(db,`INSERT INTO knowledge_versions(id,entry_id,version_number,content,provenance,verification_status,created_at) SELECT ?,id,revision+1,?,?,?,? FROM knowledge_entries WHERE id=? AND revision=?`,version,content,value(input.provenance),state,time,entry,revision),
    stmt(db,`UPDATE knowledge_entries SET current_version_id=?,verification_status=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=? AND EXISTS(SELECT 1 FROM knowledge_versions WHERE id=? AND entry_id=knowledge_entries.id)`,version,state,time,entry,revision,version)
  ]);
  if(changes(result[0])!==1 || changes(result[1])!==1) return {error:'conflict_or_not_found'};
  return {id:entry,version_id:version,revision:revision+1};
}
export async function searchKnowledge(db: Database, account: string, query='') {
  if(typeof query!=='string' || query.length>200) throw new TypeError('Invalid query');
  const term='%'+query.replace(/[\\%_]/g,'\\$&')+'%';
  return (await stmt(db,`SELECT k.id,k.title,k.language,k.verification_status,k.revision,v.content FROM knowledge_entries k JOIN knowledge_versions v ON v.id=k.current_version_id WHERE k.account_id=? AND (k.title LIKE ? ESCAPE '\\' OR v.content LIKE ? ESCAPE '\\') ORDER BY k.updated_at DESC,k.id LIMIT 100`,accountOf(account),term,term).all()).results;
}
export async function knowledgeHistory(db: Database, account: string, entry: string) {
  return (await stmt(db,`SELECT v.* FROM knowledge_versions v JOIN knowledge_entries k ON k.id=v.entry_id WHERE v.entry_id=? AND k.account_id=? ORDER BY v.version_number`,required(entry,'entry id',128),accountOf(account)).all()).results;
}
export async function linkKnowledgeAnswer(db: Database, account: string, entry: string, answer: string) {
  entry=required(entry,'entry id',128); answer=required(answer,'answer id',128);
  if(!await ownsEntry(db,account,entry) || !await ownsAnswer(db,account,answer)) return {error:'not_found'};
  await stmt(db,`INSERT INTO knowledge_answers(entry_id,answer_id) VALUES(?,?) ON CONFLICT DO NOTHING`,entry,answer).run();
  return {ok:true};
}
export async function linkKnowledgeTag(db: Database, account: string, entry: string, name: string) {
  entry=required(entry,'entry id',128);name=required(name,'tag',100);
  if(!await ownsEntry(db,account,entry)) return {error:'not_found'};
  const tag=id();
  await db.batch([
    stmt(db,`INSERT INTO tags(id,name) VALUES(?,?) ON CONFLICT(name) DO NOTHING`,tag,name),
    stmt(db,`INSERT INTO knowledge_tags(entry_id,tag_id) SELECT ?,id FROM tags WHERE name=? ON CONFLICT DO NOTHING`,entry,name)
  ]);
  return {ok:true};
}
export async function listKnowledgeReferences(db: Database, account: string, entry: string) {
  entry=required(entry,'entry id',128);
  if(!await ownsEntry(db,account,entry)) return {tags:[],categories:[],answers:[]};
  const [tags,categories,answers]=await db.batch([
    stmt(db,`SELECT t.id,t.name FROM tags t JOIN knowledge_tags k ON k.tag_id=t.id WHERE k.entry_id=? ORDER BY t.name`,entry),
    stmt(db,`SELECT c.id,c.name FROM categories c JOIN knowledge_categories k ON k.category_id=c.id WHERE k.entry_id=? ORDER BY c.name`,entry),
    stmt(db,`SELECT a.id,a.question_id,q.application_id FROM answers a JOIN knowledge_answers k ON k.answer_id=a.id JOIN questions q ON q.id=a.question_id WHERE k.entry_id=?`,entry)
  ]);
  return {tags:tags.results,categories:categories.results,answers:answers.results};
}
