/* Praxis knowledge service. D1 is injected; callers must authorize each operation. */
const STATES = new Set(['draft','reviewed','submitted_confirmed','submitted_exact_text_unverified','recovered_summary','unknown']);
const AUTHORS = new Set(['human','ai_assisted','ai_generated','imported']);
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
function required(v, field, max = 20000) {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new TypeError(`Invalid ${field}`);
  return v.trim();
}
function textExact(v, field, max = 20000) {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new TypeError(`Invalid ${field}`);
  return v;
}
function changes(result) { return result.meta?.changes ?? 0; }
function value(v, fallback = null) { return v == null || v === '' ? fallback : v; }
function stmt(db, sql, ...args) { return db.prepare(sql).bind(...args); }
export async function createQuestion(db, input) {
  const application = required(input.application_id, 'application id', 128);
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
export async function listQuestions(db, applicationId) {
  return (await stmt(db, `SELECT q.*,a.id AS answer_id,a.current_version_id,a.submitted_version_id FROM questions q LEFT JOIN answers a ON a.question_id=q.id WHERE q.application_id=? ORDER BY q.display_order,q.created_at,q.id`,required(applicationId,'application id',128)).all()).results;
}
export async function answerHistory(db, answerId) {
  return (await stmt(db, `SELECT * FROM answer_versions WHERE answer_id=? ORDER BY version_number`,required(answerId,'answer id',128)).all()).results;
}
/** expectedVersion is the currently observed version id, or null for the first version. */
export async function saveAnswer(db, answerId, input) {
  answerId = required(answerId,'answer id',128);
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
export async function confirmSubmittedAnswer(db, answerId, input) {
  answerId=required(answerId,'answer id',128);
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
export async function createKnowledge(db,input) {
  const title=required(input.title,'title',300), content=textExact(input.content,'content');
  const status=value(input.verification_status,'unknown');
  if(!STATES.has(status)) throw new TypeError('Invalid verification status');
  const entry=id(), version=id(), time=now();
  await db.batch([
    stmt(db,`INSERT INTO knowledge_entries(id,title,language,provenance,verification_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`,entry,title,value(input.language,'pt-BR'),value(input.provenance),status,time,time),
    stmt(db,`INSERT INTO knowledge_versions(id,entry_id,version_number,content,provenance,verification_status,created_at) VALUES(?,?,1,?,?,?,?)`,version,entry,content,value(input.provenance),status,time),
    stmt(db,`UPDATE knowledge_entries SET current_version_id=? WHERE id=?`,version,entry)
  ]);
  return {id:entry,version_id:version,revision:1};
}
export async function reviseKnowledge(db,entry,input) {
  entry=required(entry,'entry id',128); const content=textExact(input.content,'content');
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
export async function searchKnowledge(db, query='') {
  if(typeof query!=='string' || query.length>200) throw new TypeError('Invalid query');
  const term='%'+query.replace(/[\\%_]/g,'\\$&')+'%';
  return (await stmt(db,`SELECT k.id,k.title,k.language,k.verification_status,k.revision,v.content FROM knowledge_entries k JOIN knowledge_versions v ON v.id=k.current_version_id WHERE k.title LIKE ? ESCAPE '\\' OR v.content LIKE ? ESCAPE '\\' ORDER BY k.updated_at DESC,k.id LIMIT 100`,term,term).all()).results;
}
export async function knowledgeHistory(db, entry) {
  return (await stmt(db,`SELECT * FROM knowledge_versions WHERE entry_id=? ORDER BY version_number`,required(entry,'entry id',128)).all()).results;
}
export async function linkKnowledgeAnswer(db,entry,answer) {
  await stmt(db,`INSERT INTO knowledge_answers(entry_id,answer_id) VALUES(?,?) ON CONFLICT DO NOTHING`,required(entry,'entry id',128),required(answer,'answer id',128)).run();
}
export async function linkKnowledgeTag(db, entry, name) {
  entry=required(entry,'entry id',128);name=required(name,'tag',100);
  const tag=id();
  await db.batch([
    stmt(db,`INSERT INTO tags(id,name) VALUES(?,?) ON CONFLICT(name) DO NOTHING`,tag,name),
    stmt(db,`INSERT INTO knowledge_tags(entry_id,tag_id) SELECT ?,id FROM tags WHERE name=? ON CONFLICT DO NOTHING`,entry,name)
  ]);
}
export async function listKnowledgeReferences(db,entry) {
  entry=required(entry,'entry id',128);
  const [tags,categories,answers]=await db.batch([
    stmt(db,`SELECT t.id,t.name FROM tags t JOIN knowledge_tags k ON k.tag_id=t.id WHERE k.entry_id=? ORDER BY t.name`,entry),
    stmt(db,`SELECT c.id,c.name FROM categories c JOIN knowledge_categories k ON k.category_id=c.id WHERE k.entry_id=? ORDER BY c.name`,entry),
    stmt(db,`SELECT a.id,a.question_id,q.application_id FROM answers a JOIN knowledge_answers k ON k.answer_id=a.id JOIN questions q ON q.id=a.question_id WHERE k.entry_id=?`,entry)
  ]);
  return {tags:tags.results,categories:categories.results,answers:answers.results};
}
