import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { unstable_splitSqlQuery } from 'wrangler';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { chatgptClient, chatgptRedirect, claudeConfidentialClient, claudeMetadataClient, claudeRedirect, localClientRedirect, origin, resource, read, write } from './oauth-policy.mjs';
import { archiveToolName, documentWrite } from '../document-tools.mjs';
import { financialRead, financialWrite } from '../watchdog-tools.mjs';
import { applicationRead, applicationWrite, applicationMerge, opportunityManage } from '../application-tools.mjs';
import { onRequest as shareApplications } from '../../web/share/functions/api/praxis/v1/[[path]].js';
import { onRequest as shareOpportunities } from '../../web/share/functions/api/praxis-opportunities/v1/[[path]].js';
import { createHash, randomBytes } from 'node:crypto';
const url = path => origin + path;
const owner = 'synthetic-owner@example.test';
const ownerHarness = publicKey => `
  import { createWorker } from './worker.mjs';
  import { createPraxisTools } from '../tools.mjs';
  import { claudeConfidentialClient, claudeMetadataClient, claudeRedirect } from './oauth-policy.mjs';
  export { PraxisOAuthReplay } from './replay.mjs';
  const jwksUri = 'https://claude.ai/v1/mcp/jwks';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = (input instanceof Request ? input.url : String(input));
    if (url === 'https://oauth2.googleapis.com/token') {
      return Response.json({access_token:'synthetic-drive-access',scope:'https://www.googleapis.com/auth/drive.file'});
    }
    if (url.startsWith('https://www.googleapis.com/drive/v3/files/synthetic-folder?')) {
      return Response.json({id:'synthetic-folder',mimeType:'application/vnd.google-apps.folder',ownedByMe:true,shared:false,trashed:false,appProperties:{praxisArchive:'v1'}});
    }
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) return Response.json(init?.method === 'POST' ? {id:'synthetic-subfolder'} : {files:[]});
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files?')) {
      const chunks = Buffer.from(await init.body.arrayBuffer()).toString('latin1').split('\\r\\n\\r\\n');
      const metadata = JSON.parse(chunks[1].split('\\r\\n')[0]);
      const bytes = chunks[2].slice(0,chunks[2].lastIndexOf('\\r\\n--'));
      if (metadata.appProperties.praxisArchiveAccount !== 'acct_owner' || !['%PDF-','PK\\x03\\x04'].some(magic => bytes.startsWith(magic)) ||
          init.headers.get('Authorization') !== 'Bearer synthetic-drive-access') throw Error('Unexpected archive data');
      return Response.json({...metadata,id:'synthetic-file',size:String(bytes.length),createdTime:'2026-12-01T00:00:00Z',
        ownedByMe:true,shared:false,trashed:false});
    }
    if (url === jwksUri) return Promise.resolve(Response.json({ keys: [${JSON.stringify(publicKey)}] }));
    if (url !== claudeMetadataClient && url !== claudeConfidentialClient) return originalFetch(input, init);
    return Promise.resolve(Response.json({
      client_id: url,
      client_name: 'Claude',
      redirect_uris: [claudeRedirect],
      grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
      response_types: ['code'],
      ...(url === claudeConfidentialClient ? {
        token_endpoint_auth_method: 'private_key_jwt',
        token_endpoint_auth_signing_alg: 'ES256',
        jwks_uri: jwksUri,
      } : {token_endpoint_auth_method: 'none'}),
    }));
  };
  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  const worker = createWorker({
    identify: request => request.headers.get('X-Test-Owner') === 'true' ? {subject:'local-owner', account:'acct_owner', role:'owner'}
      : request.headers.get('X-Test-Owner') === 'member' ? {subject:'local-member', account:'acct_member', role:'member'} : null,
    tools: env => createPraxisTools(env, async (url, init) => {
      if (init.headers['CF-Access-Client-Id'] !== 'local-id' || init.headers['CF-Access-Client-Secret'] !== 'local-secret') throw Error();
      const path = new URL(url);
      const response = path.pathname.split('/').at(-1);
      if (response === 'status') return Response.json({items:[]});
      if (response === 'opportunities') return Response.json({items:[],next:null});
      if (response === 'ingest' && path.searchParams.get('dry_run') === 'true' && JSON.parse(init.body).items[0]?.company === 'Synthetic'){
        return Response.json({received:1,created:1,updated:0,duplicates:0,rejected:0,errors:[],replayed:false,dry_run:true});
      }
      throw Error('Unexpected upstream path');
    }),
  });
  export default {fetch(request,env,ctx) {
    if (new URL(request.url).pathname === '/test-expire') { offset = 601000; return new Response(null,{status:204}); }
    return worker.fetch(request,env,ctx);
  }};
`;
test('OAuth discovery, real provider exchange and MCP authorization', async () => {
  const {publicKey, privateKey} = await generateKeyPair('ES256');
  const publicJwk = {...await exportJWK(publicKey), kid:'claude-test-key', alg:'ES256', use:'sig'};
  const { outputFiles } = await build({stdin:{contents:ownerHarness(publicJwk),resolveDir:new URL('.',import.meta.url).pathname},bundle:true,format:'esm',external:['cloudflare:workers'],write:false});
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules:[{type:'ESModule',path:'worker.mjs',contents:outputFiles[0].text}],
    compatibilityDate:'2026-12-02', compatibilityFlags:['global_fetch_strictly_public'],
    d1Databases:['PRAXIS_APPLICATIONS_DB'],
    kvNamespaces:['OAUTH_KV'],durableObjects:{OAUTH_REPLAY:{className:'PraxisOAuthReplay',useSQLite:true}},
    bindings:{ PRAXIS_MCP_OWNER_EMAIL:owner,PRAXIS_MCP_ENVIRONMENT:'production',PRAXIS_CF_ACCESS_CLIENT_ID:'local-id',PRAXIS_CF_ACCESS_CLIENT_SECRET:'local-secret',PRAXIS_MCP_LOOPBACK_CLIENT:'true',PRAXIS_MCP_WATCHDOG:'true',
      PRAXIS_MCP_DOCUMENTS:'true',PRAXIS_DOCUMENTS_BACKEND:'drive',PRAXIS_DRIVE_FOLDER_ID:'synthetic-folder',
      PRAXIS_DRIVE_CLIENT_ID:'synthetic-id',PRAXIS_DRIVE_CLIENT_SECRET:'synthetic-secret',PRAXIS_DRIVE_REFRESH_TOKEN:'synthetic-refresh' },
  }));
  const fetch = (path, options) => mf.dispatchFetch(url(path), options);
  const form = (obj, opts = {}) => ({method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...opts},body:new URLSearchParams(obj).toString(),redirect:'manual'});
  const status = async (result, expected) => assert.equal(result.status, expected, result.status === expected ? undefined : await result.text());
  try {
    const db = await mf.getD1Database('PRAXIS_APPLICATIONS_DB');
    for (const filename of ['0001_initial.sql','0002_rate_limits.sql','0003_opportunities.sql','0004_application_lifecycle.sql','0005_accounts.sql','0007_personal_profiles.sql','0008_resumes.sql','0010_webmail.sql','0011_watchdog.sql','0012_watchdog_mail.sql','0013_watchdog_notifications.sql']) {
      const sql = readFileSync(new URL('../../migrations/' + filename, import.meta.url),'utf8');
      await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
    }
    await db.prepare("UPDATE praxis_accounts SET email=?, status='active', activated_at='2026-12-01' WHERE id='acct_owner'").bind(owner).run();
    const discovery = await (await fetch('/.well-known/oauth-authorization-server')).json();
    assert.equal(discovery.issuer, origin);
    assert.deepEqual(discovery.code_challenge_methods_supported,['S256']);
    assert.equal(discovery.client_id_metadata_document_supported,true);
    assert.ok(discovery.token_endpoint_auth_methods_supported.includes('none'));
    assert.ok(discovery.token_endpoint_auth_methods_supported.includes('private_key_jwt'));
    assert.equal((await (await fetch('/.well-known/oauth-protected-resource/mcp')).json()).resource,resource);
    const challenge=await fetch('/mcp'); await status(challenge,401);
    assert.match(challenge.headers.get('WWW-Authenticate'), /oauth-protected-resource\/mcp/);
    const connectionScopes = challenge.headers.get('WWW-Authenticate').match(/scope="([^"]+)"/)[1];
    assert.equal(connectionScopes, [read,write,applicationRead,applicationWrite,financialRead,financialWrite,documentWrite].join(' '));
    await status(await fetch('/authorize'),403);
    const register = (redirect, method = 'client_secret_post') => fetch('/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      redirect_uris:[redirect],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:method,
    })});
    await status(await register('https://chatgpt.com/other'),400);
    await status(await register(claudeRedirect + '?next=/'),400);
    for (const callback of ['https://antigravity.google/oauth-callback', 'https://antigravity.google.com/oauth/callback',
      'https://chatgpt.com/connector/oauth/synthetic-app_1']) await status(await register(callback),201);
    await status(await register('https://antigravity.google/oauth-callback/x'),400);
    await status(await register('https://chatgpt.com/connector/oauth/a/b'),400);
    const registered=await register(chatgptRedirect); await status(registered,201);
    const {client_id,client_secret}=await registered.json();
    const client={client_id,client_secret};
    const start = async (scope, checked, decision='allow', extras={}, credentials=client, callbackUrl=chatgptRedirect, actor='true') => {
      const code_verifier=randomBytes(32).toString('base64url');
      const params=new URLSearchParams({client_id:credentials.client_id,scope,response_type:'code',redirect_uri:callbackUrl,resource,
        code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url'),
        state:'local-test-state',...extras});
      const page=await fetch('/authorize?'+params,{headers:{'X-Test-Owner':actor},redirect:'manual'});
      if (extras.redirect_uri) { await status(page,400); return; }
      if (extras.resource) { assert.notEqual(page.status,200); return; }
      await status(page,200);
      assert.equal(page.headers.get('Referrer-Policy'),'strict-origin');
      assert.ok(page.headers.get('Content-Security-Policy').includes("form-action 'self' " + new URL(callbackUrl).origin + ';'));
      const html=await page.text(), handle=html.match(/name="handle" value="([^"]+)"/)[1];
      assert.equal(html.includes('name="write"'),scope.includes(write) && actor === 'true');
      const cookie=page.headers.get('Set-Cookie').split(';')[0];
      const rejected=await fetch('/authorize',form({handle,decision}, {Origin:'null',Cookie:cookie,'X-Test-Owner':actor}));
      await status(rejected,403);
      assert.match(await rejected.text(),/PRAXIS-ORIGIN/);
      const response=await fetch('/authorize',form({handle,decision,...(checked === true ? {write:'on'} : checked || {})},
        {Origin:origin,Cookie:cookie,'X-Test-Owner':actor}));
      await status(response,303);
      const callback=new URL(response.headers.get('Location'));
      assert.equal(callback.href.split('?')[0],callbackUrl);
      assert.equal(callback.searchParams.get('iss'),origin);
      assert.equal(callback.searchParams.get('state'),'local-test-state');
      if(decision==='deny') {assert.equal(callback.searchParams.get('error'),'access_denied');return;}
      const code=callback.searchParams.get('code'); assert.ok(code);
      return {...credentials,code,code_verifier,redirect_uri:callbackUrl,resource,grant_type:'authorization_code'};
    };
    await start(read,false,'allow',{redirect_uri:'https://chatgpt.com/other'});
    await start(read,false,'allow',{resource:'https://rhea-mcp.horologiarius.com/mcp'});
    await start(read,false,'deny');
    const code=await start(read,true);
    await status(await fetch('/token',form({...code,code_verifier:'A'.repeat(43)})),400);
    const results=await Promise.all([fetch('/token',form(code)),fetch('/token',form(code))]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
    assert.equal((await results.find(r=>r.ok).json()).scope,read);
    // The provider may revoke the winning grant on a replay. Use a fresh grant for routine renewal.
    let tokens=await (await fetch('/token',form(await start(read,false)))).json();
    assert.equal(tokens.scope,read);
    const refresh = await fetch('/token',form({...client,grant_type:'refresh_token',refresh_token:tokens.refresh_token,resource}));
    await status(refresh,200); const renewed=await refresh.json();
    assert.notEqual(renewed.refresh_token,tokens.refresh_token);
    const mcp = (method, params, token=renewed.access_token) => fetch('/mcp',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
    });
    const rpc=async (...args)=>{const r=await mcp(...args);await status(r,200);const d=await r.json();assert.ok(d.result,JSON.stringify(d.error));return d.result;};
    await start(read, false, 'allow', {redirect_uri:claudeRedirect});
    const claudeRegistration = await register(claudeRedirect, 'none');
    await status(claudeRegistration,201);
    const claudeClient = {client_id:(await claudeRegistration.json()).client_id};
    const mismatchedConsent = await fetch('/authorize?' + new URLSearchParams({
      client_id:chatgptClient, redirect_uri:claudeRedirect,
    }), {headers:{'X-Test-Owner':'true'},redirect:'manual'});
    await status(mismatchedConsent,400);
    const unknownMetadata = await fetch('/authorize?' + new URLSearchParams({
      client_id:claudeMetadataClient + '?other=1', redirect_uri:claudeRedirect,
    }), {headers:{'X-Test-Owner':'true'},redirect:'manual'});
    await status(unknownMetadata,400);
    assert.match(await unknownMetadata.text(),/Conectores do Claude/);
    await start(read,false,'allow',{redirect_uri:chatgptRedirect},{client_id:claudeMetadataClient},claudeRedirect);
    const claudeCode = await start(connectionScopes + ' offline_access', {application_read:'on'}, 'allow', {}, claudeClient, claudeRedirect);
    const claudeGrant = await fetch('/token',form(claudeCode));
    await status(claudeGrant,200);
    const claudeTokens = await claudeGrant.json();
    assert.equal(claudeTokens.scope, [read,applicationRead,'offline_access'].join(' '));
    const claudeRenewal = await fetch('/token',form({...claudeClient,grant_type:'refresh_token',refresh_token:claudeTokens.refresh_token,resource}));
    await status(claudeRenewal,200);
    const claudeAccess = (await claudeRenewal.json()).access_token;
    assert.deepEqual((await rpc('tools/call',{name:'praxis_list_applications',arguments:{}},claudeAccess)).structuredContent,{items:[],next:null});
    assert.deepEqual((await rpc('tools/call',{name:'praxis_upsert_application',arguments:{}},claudeAccess)).structuredContent,
      {error:'insufficient_scope',required_scope:applicationWrite});
    // The owner can grant ingestion from the first connection; it is never granted unless its checkbox is ticked.
    const ingestionCode = await start(connectionScopes + ' offline_access', {write:'on'}, 'allow', {}, claudeClient, claudeRedirect);
    const ingestionGrant = await fetch('/token',form(ingestionCode));
    await status(ingestionGrant,200);
    assert.equal((await ingestionGrant.json()).scope, [read,write,'offline_access'].join(' '));
    for (const clientId of [claudeMetadataClient, claudeConfidentialClient]) {
      const code = await start(connectionScopes + ' offline_access', {application_read:'on'}, 'allow', {}, {client_id:clientId}, claudeRedirect);
      const credentials = {};
      if (clientId === claudeConfidentialClient) {
        const missingAssertion = await fetch('/token',form(code));
        await status(missingAssertion,401);
        assert.equal((await missingAssertion.json()).error,'invalid_client');
        credentials.client_assertion_type = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer';
        credentials.client_assertion = await new SignJWT({})
          .setProtectedHeader({alg:'ES256',kid:publicJwk.kid})
          .setIssuer(clientId).setSubject(clientId).setAudience(origin + '/token')
          .setIssuedAt().setExpirationTime('1m').setJti(randomBytes(16).toString('hex'))
          .sign(privateKey);
      }
      const grant = await fetch('/token',form({...code,...credentials}));
      await status(grant,200);
      const token = (await grant.json()).access_token;
      const catalog = await rpc('tools/list',{},token);
      assert.ok(catalog.tools.some(tool => tool.name === 'praxis_list_applications'));
      assert.deepEqual((await rpc('tools/call',{name:'praxis_list_applications',arguments:{}},token)).structuredContent,{items:[],next:null});
    }
    const handshake=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'local-test',version:'1'}});
    assert.equal(handshake.serverInfo.name,'praxis-mcp');
    const {tools}=await rpc('tools/list',{});
    assert.equal(tools.length,37);
    const archive = tools.find(tool => tool.name === archiveToolName);
    assert.deepEqual(archive._meta.securitySchemes,[{type:'oauth2',scopes:[documentWrite]}]);
    assert.deepEqual((await rpc('tools/call',{name:archiveToolName,arguments:{} })).structuredContent,
      {error:'insufficient_scope',required_scope:documentWrite});
    const docsClientResponse = await register(chatgptRedirect); await status(docsClientResponse,201);
    const docsRegistered = await docsClientResponse.json();
    const docsClient = {client_id:docsRegistered.client_id,client_secret:docsRegistered.client_secret};
    const docsScopes = [read,documentWrite].join(' ');
    await db.prepare("INSERT INTO praxis_accounts(id,email,role,status,created_at,updated_at) VALUES('acct_member','synthetic-member@example.test','member','active','2026-12-01','2026-12-01')").run();
    const memberRegistration = await register(chatgptRedirect); await status(memberRegistration,201);
    const {client_id:memberId,client_secret:memberSecret} = await memberRegistration.json();
    const memberGrant = await (await fetch('/token',form(await start(docsScopes,{document_write:'on'},'allow',{},
      {client_id:memberId,client_secret:memberSecret},chatgptRedirect,'member')))).json();
    assert.equal(memberGrant.scope,read);
    assert.ok(!(await rpc('tools/list',{},memberGrant.access_token)).tools.some(tool=>tool.name===archiveToolName));
    assert.equal((await rpc('tools/call',{name:archiveToolName,arguments:{}},memberGrant.access_token)).isError,true);
    const noDocsGrant = await (await fetch('/token',form(await start(docsScopes,{},'allow',{},docsClient)))).json();
    assert.equal(noDocsGrant.scope,read);
    const pdfBytes = Buffer.alloc(5*1024*1024,97);
    pdfBytes.write('%PDF-1.7\n');
    const documentArgs = {name:'synthetic.pdf',category:'resume',status:'draft',content_base64:pdfBytes.toString('base64'),
      sha256:createHash('sha256').update(pdfBytes).digest('hex'),confirmed:true};
    const oversizedUnscoped = {...documentArgs,content_base64:Buffer.alloc(180*1024,97).toString('base64')};
    await status(await mcp('tools/call',{name:archiveToolName,arguments:oversizedUnscoped},noDocsGrant.access_token),413);
    const docsGrant = await (await fetch('/token',form(await start(docsScopes,{document_write:'on'},'allow',{},docsClient)))).json();
    assert.equal(docsGrant.scope,docsScopes);
    await status(await mcp('tools/call',{name:'praxis_list_applications',arguments:oversizedUnscoped},docsGrant.access_token),413);
    const saved = await rpc('tools/call',{name:archiveToolName,arguments:documentArgs},docsGrant.access_token);
    assert.equal(saved.isError,false);
    assert.equal(saved.structuredContent.item.name,documentArgs.name);
    assert.equal(saved.structuredContent.item.size,pdfBytes.length);
    assert.equal(saved.structuredContent.sha256,documentArgs.sha256);
    const fromText = await rpc('tools/call',{name:'praxis_save_resume',arguments:{title:'Synthetic Role',category:'resume',
      text:'# Synthetic Person\n\n## Skills\n- Writing',confirmed:true}},docsGrant.access_token);
    assert.equal(fromText.structuredContent.item?.name,'Synthetic Role.docx',JSON.stringify(fromText.structuredContent));
    assert.ok(!JSON.stringify(saved).includes(documentArgs.content_base64));
    const listed = await rpc('tools/call',{name:'praxis_list_documents',arguments:{}},docsGrant.access_token);
    assert.equal(listed.isError,false,JSON.stringify(listed.structuredContent));
    assert.ok(Array.isArray(listed.structuredContent.items));
    assert.equal((await rpc('tools/call',{name:'praxis_list_documents',arguments:{}},memberGrant.access_token)).isError,true);
    await db.prepare("UPDATE praxis_accounts SET role='member' WHERE id='acct_owner'").run();
    assert.ok(!(await rpc('tools/list',{},docsGrant.access_token)).tools.some(tool=>tool.name===archiveToolName));
    assert.equal((await rpc('tools/call',{name:archiveToolName,arguments:{}},docsGrant.access_token)).isError,true);
    await db.prepare("UPDATE praxis_accounts SET role='owner' WHERE id='acct_owner'").run();
    const listApplications = {name:'praxis_list_applications',arguments:{}};
    const listSubscriptions = {name:'praxis_list_subscriptions',arguments:{}};
    const createSubscription = {name:'praxis_create_subscription',arguments:{
      id:'synthetic_access_example',confirmed:true,data:{name:'Synthetic Service'},
    }};
    assert.deepEqual((await rpc('tools/call',listSubscriptions)).structuredContent,
      {error:'insufficient_scope',required_scope:financialRead});
    const financialScopes = [read,financialRead,financialWrite].join(' ');
    const financialClient = async () => {
      const response = await register(chatgptRedirect);
      await status(response,201);
      const {client_id,client_secret} = await response.json();
      return {client_id,client_secret};
    };
    const readerClient = await financialClient();
    const writerClient = await financialClient();
    const financialGrant = await fetch('/token',form(await start(financialScopes,{financial_read:'on'},'allow',{},readerClient)));
    await status(financialGrant,200);
    const readGrant = await financialGrant.json();
    assert.equal(readGrant.scope,[read,financialRead].join(' '));
    assert.deepEqual((await rpc('tools/call',listSubscriptions,readGrant.access_token)).structuredContent,{items:[],next:null});
    assert.deepEqual((await rpc('tools/call',createSubscription,readGrant.access_token)).structuredContent,
      {error:'insufficient_scope',required_scope:financialWrite});
    const both = await (await fetch('/token',form(await start(financialScopes,{financial_read:'on',financial_write:'on'},'allow',{},writerClient)))).json();
    assert.equal(both.scope,financialScopes);
    assert.equal((await rpc('tools/call',createSubscription,both.access_token)).structuredContent.name,'Synthetic Service');
    assert.equal((await rpc('tools/call',listSubscriptions,readGrant.access_token)).structuredContent.items.length,1);

    const missingApplicationRead = await rpc('tools/call',listApplications);
    assert.equal(missingApplicationRead.isError,true);
    assert.deepEqual(missingApplicationRead.structuredContent,{error:'insufficient_scope',required_scope:applicationRead});
    const stepUp = missingApplicationRead._meta['mcp/www_authenticate'][0];
    assert.match(stepUp,/error="insufficient_scope"/);
    assert.match(stepUp,/error_description="[^"]+"/);
    const requestedScopes = stepUp.match(/scope="([^"]+)"/)[1];
    assert.deepEqual(requestedScopes.split(' '),[read,applicationRead]);
    const scopedCode = await start(requestedScopes,{application_read:'on'});
    const scopedGrant = await fetch('/token',form(scopedCode)); await status(scopedGrant,200);
    const scopedTokens = await scopedGrant.json();
    assert.equal(scopedTokens.scope,requestedScopes);
    assert.deepEqual((await rpc('tools/call',listApplications,scopedTokens.access_token)).structuredContent,{items:[],next:null});
    for (const name of ['praxis_get_feed_status','praxis_list_opportunities']) {
      const info=await rpc('tools/call',{name,arguments:{}},scopedTokens.access_token);assert.deepEqual(info.structuredContent?.items,[]);
    }
    const dryRun={name:'praxis_upsert_opportunities',arguments:{run_id:'praxis-oauth-synthetic-001',dry_run:true,items:[{
      company:'Synthetic',role:'Synthetic',platform:'Synthetic',job_url:'https://example.test/jobs/one',discovered_at:'2026-12-02T00:00:00Z',
    }]}};
    const denied=await rpc('tools/call',dryRun,scopedTokens.access_token);
    assert.equal(denied.isError,true);
    assert.match(denied._meta['mcp/www_authenticate'][0],/insufficient_scope/);
    const collect={name:'praxis_collect_openings',arguments:{}};
    assert.match((await rpc('tools/call',collect,scopedTokens.access_token))._meta['mcp/www_authenticate'][0],/insufficient_scope/);
    const writeCode=await start(read+' '+write,true);
    tokens=await (await fetch('/token',form(writeCode))).json();
    for (const name of ['praxis_list_applications','praxis_get_application','praxis_confirm_application','praxis_merge_duplicates','praxis_decide_opportunity']) {
      assert.equal((await rpc('tools/call',{name,arguments:{}},tokens.access_token)).isError,true);
    }
    const dry=await rpc('tools/call',dryRun,tokens.access_token);
    assert.equal(dry.structuredContent?.dry_run,true,JSON.stringify(dry));
    // Without a saved résumé the collection stops before any request leaves the Worker.
    assert.deepEqual((await rpc('tools/call',collect,tokens.access_token)).structuredContent,{state:'no_profile'});
    assert.equal((await rpc('tools/call',{...collect,arguments:{account:'other'}},tokens.access_token)).isError,true);
    const revoked=await fetch('/token',form({...client,token:tokens.refresh_token}));await status(revoked,200);
    await status(await fetch('/token',form({...client,grant_type:'refresh_token',refresh_token:tokens.refresh_token,resource})),400);
    const consented = await start([read, applicationRead, applicationWrite, applicationMerge].join(' '),{application_read:'on'});
    const appTokens = await (await fetch('/token',form(consented))).json();
    assert.deepEqual(appTokens.scope.split(' ').sort(),[read,applicationRead].sort());
    assert.deepEqual((await rpc('tools/call',listApplications,appTokens.access_token)).structuredContent,{items:[],next:null});
    for (const name of ['praxis_confirm_application','praxis_merge_duplicates']) {
      const forbidden = await rpc('tools/call',{name,arguments:{}},appTokens.access_token);
      assert.equal(forbidden.isError,true);
      assert.match(forbidden._meta['mcp/www_authenticate'][0],/insufficient_scope/);
      assert.match(forbidden._meta['mcp/www_authenticate'][0],/praxis:applications:read/);
    }
    await status(await register('http://127.0.0.1:8766/callback','none'),400);
    const loopback = await register(localClientRedirect,'none');
    await status(loopback,201);
    const publicClient = {client_id:(await loopback.json()).client_id};
    const codeForSdk = await start([read,applicationRead,applicationWrite,opportunityManage].join(' '),
      {application_read:'on',application_write:'on',opportunity_manage:'on'},'allow',{},publicClient,localClientRedirect);
    const exchange = await fetch('/token',form(codeForSdk)); await status(exchange,200);
    const token = (await exchange.json()).access_token;
    const messages = [];
    const connect = async () => {
      const sdk = new Client({name:'praxis-independent',version:'1'});
      const transport = new StreamableHTTPClientTransport(new URL(resource),{
        requestInit:{headers:{Authorization:'Bearer ' + token}},
        fetch:async (url, options) => {
          if (options?.body) messages.push(JSON.parse(options.body).method);
          return mf.dispatchFetch(String(url), options);
        },
      });
      await sdk.connect(transport);
      return sdk;
    };
    let sdk = await connect();
    assert.equal(sdk.getServerVersion().version,'2.3.0');
    const catalog = await sdk.listTools();
    assert.ok(!catalog.nextCursor && catalog.tools.some(tool => tool.name === 'praxis_preview_merge'));
    assert.equal((await sdk.callTool({name:'praxis_connection_status'})).structuredContent.application_storage,'empty');
    const submission = {key:'sdk-test-confirm-001',confirmed:true,company:'Synthetic',role:'Isolated SDK',platform:'Example',
      job_url:'https://example.test/jobs/sdk',submitted_at:'2026-12-03',
      answers:[{question:'Original question',state:'submitted',content:'  Exact answer\nPreserve spacing.  '}]};
    const call = (name, args) => sdk.callTool({name,arguments:args});
    const created = (await call('praxis_confirm_application',submission)).structuredContent;
    assert.ok(created.receipt_id);
    assert.deepEqual((await call('praxis_confirm_application',submission)).structuredContent,created);
    const detail = (await call('praxis_get_application',{id:created.id})).structuredContent;
    const byReference = {name:'praxis_get_application',arguments:{reference_number:detail.item.reference_number}};
    assert.equal((await rpc('tools/call',byReference,appTokens.access_token)).structuredContent.item.id,created.id);
    assert.equal(detail.questions[0].versions[0].content,submission.answers[0].content);
    const edit = await call('praxis_save_application_answers',{key:'sdk-test-edit-answer',id:created.id,revision:1,answers:[
      {question_id:detail.questions[0].id,expected_version_id:detail.questions[0].current_version_id,state:'draft',content:'A later draft.'},
    ]});
    assert.equal(edit.structuredContent.revision,2);
    await sdk.close();
    sdk = await connect();
    const history = await call('praxis_get_answer_history',{question_id:detail.questions[0].id});
    assert.equal(history.structuredContent.items[0].verification_status,'draft');
    assert.equal(history.structuredContent.items[1].content,submission.answers[0].content);
    assert.equal((await call('praxis_list_applications',{query:'isolated SDK'})).structuredContent.items.length,1);
    assert.equal((await call('praxis_get_application_history',{id:created.id})).structuredContent.items.length,2);
    const testShare = (handler, path, json, role = 'owner') => handler({
      request:new Request('https://share.horologiarius.com/', json ? {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(json),
      } : undefined),
      params:{path},data:{share:{role,account:'acct_owner'},cloudflareAccess:{JWT:{payload:{sub:'local-owner'}}}},
      env:{PRAXIS_DB:db,PRAXIS_APPLICATIONS_OWNER_WRITE:'true',PRAXIS_OPPORTUNITIES_OWNER_WRITE:'true'},
    });
    const draft = {tool:'praxis_upsert_application',arguments:{
      key:'share-past-draft-001',company:'Synthetic',role:'Historic direct submission',status:'preparing',
      answers:[{question:'Historic question',state:'draft',content:'Historic draft'}],
    }};
    assert.equal((await testShare(shareApplications,['lifecycle'],draft,'reader')).status,403);
    const draftResponse = await testShare(shareApplications,['lifecycle'],draft);
    assert.equal(draftResponse.status,200);
    const historicId = (await draftResponse.json()).id;
    const historic = (await call('praxis_get_application',{id:historicId})).structuredContent;
    const question = historic.questions[0];
    assert.equal(historic.item.status,'preparing');
    assert.equal(question.versions[0].content,'Historic draft');
    const retro = await call('praxis_confirm_application',{
      key:'sdk-historic-confirm',id:historicId,revision:1,confirmed:true,submitted_at:'2021-02-17',
      answers:[{question_id:question.id,expected_version_id:question.current_version_id,state:'unverified',content:'Unverified historical version'}],
    });
    assert.ok(retro.structuredContent.receipt_id);
    const onShare = await (await testShare(shareApplications,['applications',historicId])).json();
    assert.equal(onShare.item.submitted_at,'2021-02-17');
    assert.equal(onShare.questions[0].submitted_version_id,null);
    assert.deepEqual(onShare.questions[0].versions.map(v=>v.verification_status),['unknown','draft']);
    await db.prepare(`INSERT INTO praxis_opportunities(id,account_id,canonical_url,company,role,discovered_at,created_at,updated_at)
      VALUES('sdk-opportunity','acct_owner','https://example.test/jobs/discard','Synthetic','Disposable feed fixture','2026-12-03','2026-12-03','2026-12-03')`).run();
    const decision = {key:'sdk-confirm-discard',id:'sdk-opportunity',revision:1,confirmed:true,decision:'discard',reason:'No longer accepting applications'};
    const discarded = (await call('praxis_decide_opportunity',decision)).structuredContent;
    assert.equal(discarded.state,'discarded');
    assert.deepEqual((await call('praxis_decide_opportunity',decision)).structuredContent,discarded);
    const removed = await (await testShare(shareOpportunities,['opportunities'])).json();
    assert.deepEqual(removed.items,[]);
    const restored = await testShare(shareOpportunities,['opportunities','sdk-opportunity','decision'],{
      key:'share-restore-opp-01',revision:2,confirmed:true,decision:'restore',
    });
    assert.equal(restored.status,200);
    const available = await (await testShare(shareOpportunities,['opportunities'])).json();
    assert.equal(available.items[0].manual_state,'evaluating');
    assert.equal(available.items[0].application_id,null);
    assert.ok(messages.includes('initialize') && messages.includes('notifications/initialized') &&
      messages.includes('tools/list') && messages.includes('tools/call'));
    await sdk.close();
    const oversized = await fetch('/mcp',{method:'POST',headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
      body:' '.repeat(160 * 1024 + 1)});
    await status(oversized,413);
    await status(await mcp('tools/list',{},'synthetic-relay-grant'),401);
    // Pausing an account cuts off grants that were already issued to it.
    await db.prepare("UPDATE praxis_accounts SET status='disabled' WHERE id='acct_owner'").run();
    await status(await mcp('tools/list',{},token),401);
    await db.prepare("UPDATE praxis_accounts SET status='active' WHERE id='acct_owner'").run();
    await status(await fetch('/test-expire'),204);
    await status(await mcp('tools/list',{},appTokens.access_token),401);
  } finally { await mf.dispose(); }
});

