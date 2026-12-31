import assert from 'node:assert/strict';
import test from 'node:test';
import { d1 } from './sqlite-d1.mjs';
import { freelanceApi } from '../web/praxis/freelance-api.mjs';
const account = 'acct_synthetic_owner';
const identity = {role:'owner', account};
const request = (path, body) => new Request('https://example.invalid/api/praxis/v1/' + path, body === undefined ? {} :
  {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const intake = {platform:'upwork',url:'https://www.upwork.com/jobs/~1234567890',title:'Synthetic UX writing',brief:'Write interface copy for a synthetic project.',source:'official_alert'};
test('API fails closed on owner, feature flag, Drive lookup and stale revision', async () => {
  const db = d1({schema:['0016_freelance_queue.sql']});
  const env = {PRAXIS_DB:db, PRAXIS_FREELANCE_QUEUE_ENABLED:'true', PRAXIS_OPPORTUNITIES_OWNER_WRITE:'true'};
  const call = (path, body, who = identity, lookup = async () => null, config = env) =>
    freelanceApi(request(path,body), config, who, path, lookup);
  assert.equal((await call('freelance',undefined,{role:'member',account})).status,403);
  assert.equal((await call('freelance',undefined,identity,undefined,{PRAXIS_DB:db})).status,503);
  assert.equal((await call('freelance',undefined,identity,undefined,{PRAXIS_DB:db,PRAXIS_OPPORTUNITIES_OWNER_WRITE:'true'})).status,503);
  assert.equal((await call('freelance',undefined,identity,undefined,{PRAXIS_DB:db,PRAXIS_FREELANCE_QUEUE_ENABLED:'true'})).status,503);
  assert.equal((await call('freelance/intake',intake)).status,201);
  assert.equal((await call('freelance/intake',intake)).status,200);
  const {items} = await (await call('freelance')).json();
  const decision = {id:items[0].id,revision:1,action:'prepare',resume_id:'drive-synthetic',proposal:'Synthetic proposal for owner review.'};
  assert.equal((await call('freelance/decision',decision)).status,409);
  assert.equal((await call('freelance/decision',decision,identity,async () => ({id:'drive-synthetic',name:'Synthetic.pdf'}))).status,200);
  assert.equal((await call('freelance/decision',{id:decision.id,revision:1,action:'approve',confirm:true})).status,409);
  assert.equal((await call('freelance/decision',{id:decision.id,revision:2,action:'approve',confirm:false})).status,400);
  assert.equal((await call('freelance/decision',{id:decision.id,revision:2,action:'approve',confirm:true})).status,200);
  const approved = await (await call('freelance')).json();
  assert.equal(approved.items[0].state,'approved');
  assert.equal((await call('freelance/send',{id:decision.id})).status,404);
  db.sql.close();
});
