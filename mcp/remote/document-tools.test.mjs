import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { archiveDocument, archiveEnabled, documentRequestLimit, isLargeArchiveRequest } from '../document-tools.mjs';

const env = { PRAXIS_MCP_DOCUMENTS:'true', PRAXIS_DOCUMENTS_BACKEND:'drive', PRAXIS_DRIVE_FOLDER_ID:'synthetic-folder',
  PRAXIS_DRIVE_CLIENT_ID:'synthetic-id', PRAXIS_DRIVE_CLIENT_SECRET:'synthetic-secret', PRAXIS_DRIVE_REFRESH_TOKEN:'synthetic-refresh' };
const owner = { account:'acct_owner', role:'owner' };
const bytes = Buffer.from('%PDF-1.7 synthetic');
const input = { name:'synthetic.pdf', category:'resume', status:'draft', content_base64:bytes.toString('base64'),
  sha256:createHash('sha256').update(bytes).digest('hex') };

test('owner-only opt-in requires the private Drive backend and all credentials', async () => {
  assert.equal(archiveEnabled(env,'owner'),true);
  assert.equal(archiveEnabled(env,'member'),false);
  for (const configuration of [{...env, PRAXIS_MCP_DOCUMENTS:'false'}, {...env, PRAXIS_DRIVE_REFRESH_TOKEN:''},
    {...env, PRAXIS_DOCUMENTS_BACKEND:'r2'}, {...env, PRAXIS_DRIVE_FOLDER_ID:'https://example.test'}]) {
    assert.equal(archiveEnabled(configuration,'owner'),false);
    assert.deepEqual(await archiveDocument(configuration,owner,input),{error:'document_archive_unavailable'});
  }
  assert.deepEqual(await archiveDocument(env,{...owner,role:'member'},input),{error:'document_archive_unavailable'});
  assert.deepEqual(await archiveDocument(env,{...owner,account:'invalid'},input),{error:'document_archive_unavailable'});
});
test('archive sends exact validated bytes to the shared Documents API and returns only a receipt', async () => {
  let calls=0;
  const result=await archiveDocument(env,owner,input,async (request, configuration, identity, path) => {
    calls++;
    assert.equal(configuration,env); assert.equal(identity,owner); assert.equal(path,'documents');
    assert.equal(request.method,'POST'); assert.equal(request.headers.get('Content-Type'),'application/pdf');
    assert.equal(request.headers.get('X-Praxis-Filename'),input.name);
    assert.equal(request.headers.get('X-Praxis-Category'),'resume');
    assert.equal(request.headers.get('X-Praxis-Status'),'draft');
    assert.deepEqual(Buffer.from(await request.arrayBuffer()),bytes);
    return Response.json({item:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:input.name,category:input.category,status:input.status,
      size:bytes.length,created:'2026-12-01T00:00:00Z',extra:'never return'}},{status:201});
  });
  assert.equal(calls,1); assert.equal(result.item.size,bytes.length); assert.equal(result.sha256,input.sha256);
  assert.equal(result.item.extra,undefined); assert.ok(!JSON.stringify(result).includes(input.content_base64));
});
test('invalid inputs, mismatched hash and storage errors fail closed', async () => {
  const noCall=()=>assert.fail('unexpected archive request');
  for (const bad of [{...input,url:'https://example.test'},{...input,name:'../synthetic.pdf'},{...input,name:'synthetic.txt'},
    {...input,status:'submitted'},{...input,content_base64:'https://example.test'},{...input,content_base64:'a'.repeat(documentRequestLimit)}])
    assert.deepEqual(await archiveDocument(env,owner,bad,noCall),{error:'invalid_document'});
  assert.deepEqual(await archiveDocument(env,owner,{...input,sha256:'0'.repeat(64)},noCall),{error:'checksum_mismatch'});
  assert.deepEqual(await archiveDocument(env,owner,input,async()=>Response.json({error:'provider detail'},{status:503})),{error:'document_archive_unavailable'});
  assert.deepEqual(await archiveDocument(env,owner,input,async()=>Response.json({item:{name:input.name}},{status:201})),{error:'document_archive_unavailable'});
});
test('large body is allowed only for a single archive call', () => {
  assert.equal(isLargeArchiveRequest(JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name:'praxis_archive_document'}})),true);
  assert.equal(isLargeArchiveRequest(JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name:'praxis_list_applications'}})),false);
  assert.equal(isLargeArchiveRequest(JSON.stringify([{jsonrpc:'2.0',method:'tools/call',params:{name:'praxis_archive_document'}}])),false);
});
