import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { createPraxisTools, toolDefinitions } from '../mcp/tools.mjs';

const environment = {PRAXIS_MCP_ENVIRONMENT:'preview', PRAXIS_CF_ACCESS_CLIENT_ID:'synthetic-id', PRAXIS_CF_ACCESS_CLIENT_SECRET:'synthetic-secret'};
const sample = {company:'Example',role:'Example',platform:'Example',job_url:'https://example.test/1',discovered_at:'2026-01-01T00:00:00Z'};
test('the tool boundary only calls the configured feed with Access headers', async () => {
  const requests=[];
  const bridge=createPraxisTools(environment,async (url,options)=>{
    requests.push({url,options});
    return Response.json({received:1,created:1,updated:0,duplicates:0,rejected:0,errors:[],replayed:false,dry_run:true});
  });
  const result=await bridge.call('praxis_upsert_opportunities',{run_id:'synthetic-run-00001',items:[sample],dry_run:true});
  assert.equal(result.structuredContent.received,1);
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'https://feat-praxis-read-only-access.horologiarius-share.pages.dev/api/praxis-feed/v1/ingest?dry_run=true');
  assert.equal(requests[0].options.headers['CF-Access-Client-Id'],'synthetic-id');
  assert.equal(requests[0].options.headers['CF-Access-Client-Secret'],'synthetic-secret');
  assert.equal(requests[0].options.redirect,'manual');
  assert.doesNotMatch(JSON.stringify(result),/synthetic-secret/);
  assert.equal((await bridge.call('praxis_upsert_opportunities',{run_id:'synthetic-run-00001',items:[{...sample,manual_state:'submitted'}],dry_run:false})).isError,true);
  assert.equal((await bridge.call('anything_else',{})).isError,true);
  assert.equal(requests.length,1);
  assert.throws(()=>createPraxisTools({...environment,PRAXIS_MCP_ENVIRONMENT:'https://invalid.test'}));
});
test('upstream authentication failure does not expose upstream response or credentials', async () => {
  const bridge=createPraxisTools(environment,async()=>Response.json({error:'invalid_identity',message:'synthetic-secret'}, {status:403}));
  const result=await bridge.call('praxis_get_feed_status',{});
  assert.equal(result.isError,true);
  assert.equal(result.structuredContent.error,'invalid_identity');
  assert.doesNotMatch(JSON.stringify(result),/synthetic-secret/);
});
test('stdio MCP initializes and exposes exactly three curator tools', async () => {
  const processHandle=spawn(process.execPath,[new URL('../mcp/stdio.mjs',import.meta.url).pathname],{
    env:{...process.env,...environment},stdio:['pipe','pipe','pipe'],
  });
  let output='',errors='';
  processHandle.stdout.on('data',chunk=>{output+=chunk;});
  processHandle.stderr.on('data',chunk=>{errors+=chunk;});
  processHandle.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}})+'\n');
  processHandle.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  processHandle.stdin.write(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})+'\n');
  processHandle.stdin.end();
  const code=await new Promise(resolve=>processHandle.on('close',resolve));
  assert.equal(code,0);
  const messages=output.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(messages[0].result.protocolVersion,'2025-06-18');
  assert.deepEqual(messages[1].result.tools.map(tool=>tool.name),toolDefinitions.map(tool=>tool.name));
  assert.doesNotMatch(output+errors,/synthetic-secret/);
});

test('serialized UTF-8 limit is checked before contacting the feed', async () => {
  const bridge=createPraxisTools(environment,async()=>assert.fail('unexpected request'));
  const items=Array.from({length:30},()=>({...sample,summary:'é'.repeat(4000)}));
  const result=await bridge.call('praxis_upsert_opportunities',{run_id:'synthetic-limit-01',items,dry_run:true});
  assert.equal(result.structuredContent.error,'invalid_arguments');
});

test('network cancellation reports a timeout and does not retry', async () => {
  let calls=0;
  const bridge=createPraxisTools(environment,async(_url,{signal})=>{
    calls++;
    await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  },5);
  const keepAlive=setTimeout(()=>{},100);
  try {
    assert.equal((await bridge.call('praxis_get_feed_status',{})).structuredContent.error,'upstream_timeout');
    assert.equal(calls,1);
  } finally { clearTimeout(keepAlive); }
});

test('malformed responses fail and partial ingestion preserves the counts', async () => {
  const malformed=createPraxisTools(environment,async()=>Response.json({items:[{}],next:null}));
  assert.equal((await malformed.call('praxis_list_opportunities',{})).structuredContent.error,'upstream_invalid');
  assert.equal((await malformed.call('praxis_get_feed_status',{})).structuredContent.error,'upstream_invalid');
  const args={run_id:'synthetic-partial-01',items:[sample],dry_run:false};
  assert.equal((await malformed.call('praxis_upsert_opportunities',args)).structuredContent.error,'upstream_invalid');
  const partial=createPraxisTools(environment,async()=>Response.json({
    received:1,created:0,updated:0,duplicates:1,rejected:0,errors:[{code:'ambiguous_duplicate'}],replayed:false,dry_run:false,
  }));
  const result=await partial.call('praxis_upsert_opportunities',args);
  assert.equal(result.isError,true);
  assert.equal(result.structuredContent.partial,true);
  assert.equal(result.structuredContent.duplicates,1);
});

test('redirects are rejected without contacting their destination', async () => {
  let calls=0;
  const tools=createPraxisTools(environment,async (_url, options)=>{
    calls++;
    assert.equal(options.redirect,'manual');
    return Response.redirect('https://example.test/redirect',302);
  });
  const result=await tools.call('praxis_get_feed_status',{});
  assert.equal(result.structuredContent.error,'upstream_authentication');
  assert.equal(calls,1);
});
