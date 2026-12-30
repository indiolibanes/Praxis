import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { createHash } from 'node:crypto';
import { archiveDocument, archiveEnabled, listDocuments, documentRequestLimit, isLargeArchiveRequest, saveResumeText } from '../document-tools.mjs';

const env = { PRAXIS_MCP_ENVIRONMENT:'production', PRAXIS_APPLICATIONS_DB:{prepare:()=>({bind:()=>({first:async()=>({requests:1})})})}, PRAXIS_MCP_DOCUMENTS:'true', PRAXIS_DOCUMENTS_BACKEND:'drive', PRAXIS_DRIVE_FOLDER_ID:'synthetic-folder',
  PRAXIS_DRIVE_CLIENT_ID:'synthetic-id', PRAXIS_DRIVE_CLIENT_SECRET:'synthetic-secret', PRAXIS_DRIVE_REFRESH_TOKEN:'synthetic-refresh' };
const owner = { account:'acct_owner', role:'owner' };
const bytes = Buffer.from('%PDF-1.7 synthetic');
const input = { name:'synthetic.pdf', category:'resume', status:'draft', content_base64:bytes.toString('base64'),
  sha256:createHash('sha256').update(bytes).digest('hex'), confirmed:true };

test('owner-only opt-in requires the private Drive backend and all credentials', async () => {
  assert.equal(archiveEnabled(env,'owner'),true);
  assert.equal(archiveEnabled(env,'member'),false);
  for (const configuration of [{...env, PRAXIS_MCP_ENVIRONMENT:'preview'}, {...env, PRAXIS_MCP_DOCUMENTS:'false'}, {...env, PRAXIS_DRIVE_REFRESH_TOKEN:''},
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
  for (const bad of [{...input,confirmed:false},{...input,url:'https://example.test'},{...input,name:'../synthetic.pdf'},{...input,name:'..'},
    {...input,status:'submitted'},{...input,content_base64:'https://example.test'},{...input,content_base64:'a'.repeat(documentRequestLimit)}])
    assert.deepEqual(await archiveDocument(env,owner,bad,noCall),{error:'invalid_document'});
  assert.deepEqual(await archiveDocument(env,owner,{...input,sha256:'0'.repeat(64)},noCall),{error:'checksum_mismatch'});
  assert.deepEqual(await archiveDocument(env,owner,input,async()=>Response.json({error:'provider detail'},{status:503})),{error:'document_archive_unavailable'});
  assert.deepEqual(await archiveDocument(env,owner,input,async()=>Response.json({item:{name:input.name}},{status:201})),{error:'document_archive_unavailable'});
});
test('large body is allowed only for a single archive call', () => {
  assert.equal(isLargeArchiveRequest(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'praxis_archive_document'}})),true);
  assert.equal(isLargeArchiveRequest(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'praxis_list_applications'}})),false);
  assert.equal(isLargeArchiveRequest(JSON.stringify([{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'praxis_archive_document'}}])),false);
});

test('archive quota and actual file signature are checked before the storage adapter', async () => {
  const noCall = () => assert.fail('unexpected storage request');
  const invalid = Buffer.from('not a PDF');
  assert.deepEqual(await archiveDocument(env,owner,{...input,content_base64:invalid.toString('base64'),
    sha256:createHash('sha256').update(invalid).digest('hex')},noCall),{error:'invalid_document'});
  const limited = {...env,PRAXIS_APPLICATIONS_DB:{prepare:()=>({bind:()=>({first:async()=>({requests:11})})})}};
  assert.deepEqual(await archiveDocument(limited,owner,input,noCall),{error:'rate_limited'});
});

test('DOCX original is sent byte-for-byte using the shared private Drive adapter', async t => {
  const docx = Buffer.from(zipSync({'word/document.xml':strToU8('<document>synthetic</document>')}));
  const args = {name:'synthetic.docx',category:'cover-letter',status:'draft',confirmed:true,
    content_base64:docx.toString('base64'),sha256:createHash('sha256').update(docx).digest('hex')};
  let uploads = 0, shared = false;
  t.mock.method(globalThis,'fetch', async (input, init) => {
    const url = new URL(input);
    assert.equal(init.redirect,'error');
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({access_token:'synthetic-access',scope:'https://www.googleapis.com/auth/drive.file'});
    assert.equal(url.hostname,'www.googleapis.com');
    assert.equal(init.headers.get('Authorization'),'Bearer synthetic-access');
    if (url.pathname === '/drive/v3/files/synthetic-folder') return Response.json({id:'synthetic-folder',
      mimeType:'application/vnd.google-apps.folder',ownedByMe:true,shared,trashed:false,appProperties:{praxisArchive:'v1'}});
    if (url.pathname === '/drive/v3/files') return Response.json(init.method === 'POST' ? {id:'synthetic-subfolder'} : {files:[]});
    assert.equal(url.pathname,'/upload/drive/v3/files');
    const data = Buffer.from(await init.body.arrayBuffer());
    const boundary = init.headers.get('Content-Type').split('boundary=')[1];
    const metadataStart = data.indexOf('\r\n\r\n')+4;
    const metadataEnd = data.indexOf('\r\n--'+boundary,metadataStart);
    const metadata = JSON.parse(data.subarray(metadataStart,metadataEnd).toString());
    const start = data.indexOf('\r\n\r\n',metadataEnd)+4;
    const end = data.lastIndexOf('\r\n--'+boundary);
    assert.deepEqual(data.subarray(start,end),docx);
    assert.deepEqual(metadata.parents,['synthetic-subfolder']);
    assert.equal(metadata.appProperties.praxisArchiveAccount,'acct_owner');
    assert.equal(metadata.mimeType,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    uploads++;
    return Response.json({...metadata,id:'synthetic-file',size:String(docx.length),createdTime:'2026-01-01T00:00:00Z',
      ownedByMe:true,shared:false,trashed:false});
  });
  const receipt = await archiveDocument(env,owner,args);
  assert.equal(receipt.item.size,docx.length);
  assert.equal(receipt.sha256,args.sha256);
  assert.equal(uploads,1);
  shared = true;
  assert.deepEqual(await archiveDocument(env,owner,args),{error:'document_archive_unavailable'});
  assert.equal(uploads,1);
});

test('resume text becomes a valid DOCX archived as a draft', async () => {
  const { unzipSync, strFromU8 } = await import('fflate');
  let sent;
  const api = async request => {
    sent = new Uint8Array(await request.arrayBuffer());
    return Response.json({item:{id:'00000000-0000-4000-8000-000000000000',name:'Synthetic Role.docx',category:'resume',status:'draft',size:sent.length,created:new Date(0).toISOString()}},{status:201});
  };
  const args = {title:'Synthetic Role',category:'resume',text:'# Person <A&B>\n\n## Skills\n- Writing',confirmed:true};
  const result = await saveResumeText(env,owner,args,api);
  assert.equal(result.item.name,'Synthetic Role.docx');
  const document = strFromU8(unzipSync(sent)['word/document.xml']);
  assert.match(document,/Person &lt;A&amp;B&gt;/);
  assert.match(document,/• Writing/);
  for (const bad of [{...args,confirmed:false},{...args,title:'a/b'},{...args,text:' '},{...args,category:'other'}]) {
    assert.deepEqual(await saveResumeText(env,owner,bad,api),{error:'invalid_document'});
  }
  assert.deepEqual(await saveResumeText(env,{...owner,role:'member'},args,api),{error:'document_archive_unavailable'});
});

test('listing returns filtered metadata only and stays owner-only', async () => {
  const item={id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'synthetic.pdf',category:'resume',status:'draft',folder:'Currículos',size:18,created:'2026-12-01T00:00:00Z',extra:'never return'};
  const api=async (request,configuration,identity,path)=>{
    assert.equal(request.method,'GET'); assert.equal(path,'documents');
    assert.equal(new URL(request.url).searchParams.get('cursor'),'next');
    return Response.json({items:[item,{...item,category:'other'}],cursor:null});
  };
  const {extra,...expected}=item;
  assert.deepEqual(await listDocuments(env,owner,{category:'resume',cursor:'next'},api),{items:[expected],cursor:null});
  const noCall=()=>assert.fail('unexpected storage request');
  assert.deepEqual(await listDocuments(env,{...owner,role:'member'},{},noCall),{error:'document_archive_unavailable'});
  assert.deepEqual(await listDocuments(env,owner,{url:'https://example.test'},noCall),{error:'invalid_request'});
  assert.deepEqual(await listDocuments(env,owner,{},async()=>Response.json({error:'x'},{status:503})),{error:'document_archive_unavailable'});
});
