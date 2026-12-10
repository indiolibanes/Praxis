import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createQuestion,listQuestions,saveAnswer,answerHistory,confirmSubmittedAnswer,createKnowledge,reviseKnowledge,searchKnowledge,knowledgeHistory,linkKnowledgeAnswer,linkKnowledgeTag,listKnowledgeReferences } from '../src/knowledge-service.mjs';

const ACCOUNT = 'acct_owner';
class FakeD1 {
  constructor() {this.db=new DatabaseSync(':memory:'); this.db.exec('PRAGMA foreign_keys=ON'); for(const name of ['0001_initial.sql','0003_opportunities.sql','0004_application_lifecycle.sql','0005_accounts.sql']) this.db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));}
  prepare(sql) { const db=this.db; return {bind(...args){return {run:async()=>{let statement=db.prepare(sql); if(statement.columns().length) return {results:statement.all(...args),meta:{changes:0}}; let x=statement.run(...args);return {meta:{changes:Number(x.changes)}}},all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args)}}}; }
  async batch(stmts) {this.db.exec('BEGIN');try {let results=[];for(const s of stmts) results.push(await s.run());this.db.exec('COMMIT');return results}catch(e){this.db.exec('ROLLBACK');throw e}}
}
function setup(){const d=new FakeD1();d.db.exec("INSERT INTO companies(id,account_id,name,created_at,updated_at) VALUES('c','acct_owner','Example','t','t'); INSERT INTO applications(id,account_id,reference_number,company_id,role,status,created_at,updated_at) VALUES('app','acct_owner',1,'c','Example role','submitted','t','t')");return d}
test('question, draft, explicit submission and later edits preserve submitted text',async()=>{
 const db=setup();const q=await createQuestion(db,ACCOUNT,{application_id:'app',question_text:'What did you do?'});
 assert.equal((await listQuestions(db,ACCOUNT,'app'))[0].id,q.id);
 let a=await saveAnswer(db,ACCOUNT,q.answer_id,{content:'  Draft\n',author_type:'ai_assisted'});
 await assert.rejects(()=>confirmSubmittedAnswer(db,ACCOUNT,q.answer_id,{expected_version_id:a.id,exact:true}));
 let b=await confirmSubmittedAnswer(db,ACCOUNT,q.answer_id,{expected_version_id:a.id,exact:true,confirmed:true});
 let c=await saveAnswer(db,ACCOUNT,q.answer_id,{content:'Later revision',expected_version_id:b.id});
 assert.ok(c.id);const rows=await answerHistory(db,ACCOUNT,q.answer_id);assert.equal(rows.length,3);assert.equal(rows[1].content,'  Draft\n');assert.equal(rows[1].verification_status,'submitted_confirmed');
 const ptr=db.db.prepare('SELECT submitted_version_id FROM answers WHERE id=?').get(q.answer_id);assert.equal(ptr.submitted_version_id,b.id);
 assert.deepEqual(await saveAnswer(db,ACCOUNT,q.answer_id,{content:'stale',expected_version_id:b.id}),{error:'conflict_or_not_found'});
 assert.equal((await answerHistory(db,ACCOUNT,q.answer_id)).length,3);
});
test('knowledge revisions, text search and cross-reference are persistent and reject stale writes',async()=>{
 const db=setup();const q=await createQuestion(db,ACCOUNT,{application_id:'app',question_text:'Question'});
 const k=await createKnowledge(db,ACCOUNT,{title:'Example identity',content:'First version'});
 const v=await reviseKnowledge(db,ACCOUNT,k.id,{content:'Second version',expected_revision:1,verification_status:'reviewed'});assert.equal(v.revision,2);
 assert.deepEqual(await reviseKnowledge(db,ACCOUNT,k.id,{content:'Stale',expected_revision:1}),{error:'conflict_or_not_found'});
 assert.equal((await knowledgeHistory(db,ACCOUNT,k.id)).length,2);assert.equal((await searchKnowledge(db,ACCOUNT,'Second'))[0].id,k.id);
 await linkKnowledgeAnswer(db,ACCOUNT,k.id,q.answer_id);await linkKnowledgeAnswer(db,ACCOUNT,k.id,q.answer_id);
 assert.equal(db.db.prepare('SELECT count(*) AS n FROM knowledge_answers').get().n,1);
 await linkKnowledgeTag(db,ACCOUNT,k.id,'Example tag');await linkKnowledgeTag(db,ACCOUNT,k.id,'Example tag');
 const refs=await listKnowledgeReferences(db,ACCOUNT,k.id);assert.equal(refs.tags.length,1);assert.equal(refs.answers[0].application_id,'app');
});
test('recovered text is not treated as submitted and FK errors roll back',async()=>{
 const db=setup();const q=await createQuestion(db,ACCOUNT,{application_id:'app',question_text:'Question'});
 await saveAnswer(db,ACCOUNT,q.answer_id,{content:'Summary',author_type:'imported',verification_status:'recovered_summary'});
 assert.equal(db.db.prepare('SELECT submitted_version_id FROM answers WHERE id=?').get(q.answer_id).submitted_version_id,null);
 assert.deepEqual(await createQuestion(db,ACCOUNT,{application_id:'missing',question_text:'Question'}),{error:'not_found'});
 assert.equal(db.db.prepare('SELECT count(*) AS n FROM questions').get().n,1);
});
