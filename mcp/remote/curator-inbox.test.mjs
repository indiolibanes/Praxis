import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consumeInbox } from './curator-inbox.mjs';
const id='praxis-synthetic-test-001';
const batch={schema_version:1,run_id:id,items:[{company:'Synthetic'}]};
const complete=(dry_run,replayed=false)=>({received:1,created:1,updated:0,duplicates:0,rejected:0,errors:[],dry_run,replayed});
function harness({payload=batch,enabled='true',status=[],dry,live}={}){
  const map=new Map([['batch:'+id,JSON.stringify(payload)],['probe-connection-test','probe']]);
  const kv={
    async list({prefix,limit}){return {keys:[...map.keys()].filter(k=>k.startsWith(prefix)).slice(0,limit).map(name=>({name})),list_complete:true};},
    async get(key,type){const v=map.get(key);return v==null?null:type==='json'?JSON.parse(v):v;},
    async put(key,value){map.set(key,value);},
  };
  const calls=[];
  const env={PRAXIS_INBOX_ENABLED:enabled,PRAXIS_CURATOR_INBOX:kv};
  const factory=()=>({async call(name,args){
    calls.push({name,args});
    if(name==='praxis_get_feed_status')return {structuredContent:{items:status}};
    if(args.dry_run)return dry?.()??{structuredContent:complete(true)};
    return live?.()??{structuredContent:complete(false)};
  }});
  return {map,calls,run:()=>consumeInbox(env,factory),receipt:()=>JSON.parse(map.get('receipt:'+id)??'null')};
}
test('disabled consumer makes no calls',async()=>{
  const h=harness({enabled:'false'});await h.run();assert.equal(h.calls.length,0);assert.equal(h.receipt(),null);
});
test('dry run then ingestion, private receipt, and skip completed batch',async()=>{
  const h=harness();await h.run();
  assert.deepEqual(h.calls.map(c=>[c.name,c.args.dry_run]),[['praxis_get_feed_status',undefined],['praxis_upsert_opportunities',true],['praxis_upsert_opportunities',false]]);
  assert.equal(h.receipt().state,'complete');assert.equal(h.receipt().created,1);
  assert.equal(h.map.has('batch:'+id),true);assert.equal(h.map.has('probe-connection-test'),true);
  await h.run();assert.equal(h.calls.length,3);
});
test('invalid payload never reaches Feed API',async()=>{
  const h=harness({payload:{...batch,run_id:'wrong'}});await h.run();assert.equal(h.calls.length,0);assert.equal(h.receipt().state,'rejected');
});
test('dry run exceptions prevent writes',async()=>{
  const h=harness({dry:()=>({isError:true,structuredContent:{partial:true,rejected:1,replayed:false}})});
  await h.run();assert.equal(h.calls.length,2);assert.equal(h.receipt().state,'rejected');
});
test('dry run exclusions for unavailable postings still commit confirmed postings',async()=>{
  const mixed=dry_run=>({isError:true,structuredContent:{
    ...complete(dry_run),received:2,rejected:1,partial:true,errors:[{index:1,code:'inactive_posting'}],
  }});
  const h=harness({payload:{...batch,items:[{company:'Synthetic'},{company:'Expired'}]},
    dry:()=>mixed(true),live:()=>mixed(false)});
  await h.run();
  assert.equal(h.calls.filter(c=>c.args.dry_run===false).length,1);
  assert.equal(h.receipt().state,'partial');
  assert.equal(h.receipt().created,1);
  assert.equal(h.receipt().rejected,1);
});
test('unknown commit outcome retries identical run ID and accepts replay',async()=>{
  let fail=true;
  const h=harness({dry:()=>({structuredContent:complete(true,!fail)}),live:()=>{fail=false;return {isError:true,structuredContent:{error:'upstream_timeout'}};}});
  await h.run();assert.equal(h.receipt().state,'pending');
  await h.run();assert.equal(h.receipt().state,'complete');
  assert.equal(h.calls.filter(c=>c.args.dry_run===false).length,1);
});
test('failed backend run is not reissued; running run remains pending',async()=>{
  for(const [state,receipt] of [['failed','needs_review'],['running','pending']]){
    const h=harness({status:[{id,status:state}]});await h.run();
    assert.equal(h.calls.length,1);assert.equal(h.receipt().state,receipt);
  }
});
test('partial production result is reported without duplicate retry',async()=>{
  const h=harness({live:()=>({isError:true,structuredContent:{partial:true,rejected:1}})});
  await h.run();assert.equal(h.receipt().state,'partial');
  await h.run();assert.equal(h.calls.length,3);
});
