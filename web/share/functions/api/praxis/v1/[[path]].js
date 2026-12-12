import { createApplication, getApplication, listApplications, updateApplication } from '../../../../../../src/applications.mjs';
import { applicationMarkdown } from '../../../../../../src/markdown-export.mjs';
import {createQuestion,listQuestions,saveAnswer,answerHistory,confirmSubmittedAnswer,createKnowledge,reviseKnowledge,searchKnowledge,knowledgeHistory,linkKnowledgeAnswer,linkKnowledgeTag,listKnowledgeReferences} from '../../../../../../src/knowledge-service.mjs';

import { recordApplicationFeedback } from '../../../../../../src/application-lifecycle.mjs';
import { runApplicationTool } from '../../../../../../mcp/application-tools.mjs';
import { getAccount, inviteAccount, listAccounts, setAccountStatus } from '../../../../../../src/accounts.mjs';
import { suggestDraft } from '../../../../../../src/draft-suggestions.mjs';
import { getCareerDetails, getPersonalProfile, getProfilePhoto, savePersonalProfile, saveProfilePhoto } from '../../../../../../src/personal-profile.mjs';
import { getResume, resumeMarkdown, saveResume } from '../../../../../../src/resume.mjs';

const headers={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'};
const json=(data,status=200)=>Response.json(data,{status,headers});
const identifier=s=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
async function body(request,limit=32768){
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||'')) throw new TypeError('Expected JSON');
  if(Number(request.headers.get('Content-Length')||0)>limit) throw new TypeError('Body too large');
  const reader=request.body?.getReader(); if(!reader) throw new TypeError('Missing body');
  let total=0,parts=[];for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw new TypeError('Body too large')}parts.push(value)}
  const bytes=new Uint8Array(total);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}
  let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{throw new TypeError('Invalid JSON')}
  if(!data || typeof data!=='object' || Array.isArray(data))throw new TypeError('Expected object');return data;
}
export async function onRequest({request,env,params,data}, { standalone = false } = {}){
  const db=env.PRAXIS_DB, parts=params.path||[], method=request.method;
  if(!Array.isArray(parts) || parts.some(p=>!identifier(p)))return json({error:'invalid_path'},400);
  // Every route works inside the signed-in person's account; there is no cross-account route.
  const account=data.share?.account, owner=data.share?.role==='owner';
  const writer=owner || data.share?.role==='member';
  if(!account)return json({error:'account_required'},403);
  try {
    if (standalone && parts.length === 2 && parts[0] === 'me' && ['profile', 'photo'].includes(parts[1])) {
      if (!writer) return json({error:'account_required'},403);
      const secret = env.PRAXIS_PROFILE_PRIVATE_KEY;
      const photo = parts[1] === 'photo';
      if (method === 'GET') return json(await (photo ? getProfilePhoto(db, account) : getPersonalProfile(db, account, secret)));
      if (method !== 'PUT') return json({error:'method_not_allowed'},405);
      const input = await body(request);
      const result = await (photo ? saveProfilePhoto(db, account, input) : savePersonalProfile(db, account, input, secret));
      return json(result, { profile_conflict:409, private_fields_unavailable:503, account_required:403 }[result.error] ?? 200);
    }
    if (standalone && parts[0] === 'me' && parts[1] === 'resume' && parts.length <= 3) {
      if (!writer) return json({error:'account_required'},403);
      if (parts.length === 3) {
        if (parts[2] !== 'markdown' || method !== 'GET') return json({error:'not_found'},404);
        const [{ resume }, details] = await Promise.all([getResume(db, account), getCareerDetails(db, account)]);
        return new Response(resumeMarkdown(resume, details), {headers: {
          ...headers, 'Content-Type':'text/markdown; charset=utf-8',
          'Content-Disposition':'attachment; filename="praxis-curriculo.md"',
        }});
      }
      if (method === 'GET') return json(await getResume(db, account));
      if (method !== 'PUT') return json({error:'method_not_allowed'},405);
      const result = await saveResume(db, account, await body(request, 131072));
      return json(result, result.error ? 409 : 200);
    }
    if (standalone && parts.length === 1 && parts[0] === 'draft-suggestion') {
      const enabled = writer && env.PRAXIS_APPLICATIONS_OWNER_WRITE === 'true';
      const ai = env.PRAXIS_DRAFT_AI_ENABLED === 'true' ? env.PRAXIS_DRAFT_AI : undefined;
      if (method === 'GET') return json({ enabled, ai:enabled && typeof ai?.run === 'function' });
      if (method !== 'POST' || !enabled) return json({error:'write_denied'},403);
      return json(await suggestDraft(db, account, await body(request), ai));
    }
    if (parts.length === 1 && parts[0] === 'me' && method === 'GET') {
      const me = await getAccount(db, account);
      return me ? json({account:me}) : json({error:'account_required'},403);
    }
    if (parts[0] === 'accounts') {
      if (!owner) return json({error:'owner_only'},403);
      if (parts.length === 1 && method === 'GET') return json({items:await listAccounts(db)});
      if (parts.length === 1 && method === 'POST') {
        const result = await inviteAccount(db, account, await body(request));
        return json(result, result.error ? 409 : 201);
      }
      if (parts.length === 2 && method === 'PATCH') {
        const result = await setAccountStatus(db, parts[1], await body(request));
        return json(result, result.error === 'not_found' ? 404 : 200);
      }
      return json({error:'not_found'},404);
    }
    if (parts.length === 1 && parts[0] === 'lifecycle') {
      const enabled = writer && env.PRAXIS_APPLICATIONS_OWNER_WRITE === 'true';
      if (method === 'GET') return json({ enabled });
      if (method !== 'POST' || !enabled) return json({ error:'write_denied' }, 403);
      const payload = await body(request);
      if (Object.keys(payload).some(key => !['tool','arguments'].includes(key))) throw new TypeError('Unexpected field');
      if (payload.tool === 'praxis_decide_opportunity' && env.PRAXIS_OPPORTUNITIES_OWNER_WRITE !== 'true') {
        return json({error:'write_denied'},403);
      }
      const principal = data.cloudflareAccess.JWT.payload.sub;
      const result = standalone && payload.tool === 'praxis_record_application_feedback'
        ? await recordApplicationFeedback(db, account, principal, payload.arguments)
        : await runApplicationTool(db, account, principal, payload.tool, payload.arguments);
      return json(result, result.error === 'not_found' ? 404 : result.error ? 409 : 200);
    }
    if (method === 'GET' && parts.length === 1 && parts[0] === 'diagnostics') {
      if (data.share.role !== 'owner') return json({error:'collection_denied'},403);
      const result = await db.prepare('SELECT COUNT(*) AS count FROM applications WHERE account_id=?').bind(account).first();
      return json({ database: 'available', applications: result.count, readOnly: data.share.readOnly });
    }
    if (parts.length === 1 && parts[0] === 'applications') {
      if (method === 'GET') {
        const offset = Number(new URL(request.url).searchParams.get('offset') || 0);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new TypeError('Invalid offset');
        return json(await listApplications(db, account, offset));
      }
      if (method === 'POST') {
        const key = request.headers.get('Idempotency-Key');
        const result = await createApplication(db, account, data.cloudflareAccess.JWT.payload.sub, key, await body(request));
        return json(result,result.error ? 409 : 201);
      }
    }
    if (method === 'GET' && parts.length === 3 && parts[0] === 'applications' && parts[2] === 'markdown') {
      const result = await getApplication(db, account, parts[1]);
      if (!result) return json({error:'not_found'},404);
      if (result.truncated) return json({error:'export_incomplete'},409);
      return new Response(applicationMarkdown(result), {headers: {
        ...headers,
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'attachment; filename="praxis-' + String(result.item.reference_number).padStart(3, '0') + '.md"',
      }});
    }
    if (parts.length === 2 && parts[0] === 'applications') {
      if (method === 'GET') {
        const result = await getApplication(db, account, parts[1]);
        return result ? json(result) : json({error:'not_found'},404);
      }
      if (method === 'PATCH') {
        const result = await updateApplication(db, account, parts[1],await body(request));
        return json(result,result.error === 'not_found' ? 404 : result.error ? 409 : 200);
      }
    }
    if(parts[0]==='applications' && identifier(parts[1]) && parts[2]==='questions' && parts.length===3){
      if(method==='GET')return json({items:await listQuestions(db,account,parts[1])});
      if(method==='POST'){const result=await createQuestion(db,account,{...await body(request),application_id:parts[1]});return json(result,result.error?404:201)}
    }
    if(parts[0]==='applications' && identifier(parts[1]) && parts[2]==='events' && parts.length===3 && method==='GET'){
      const x=await db.prepare('SELECT e.* FROM application_events e JOIN applications a ON a.id=e.application_id WHERE e.application_id=? AND a.account_id=? ORDER BY e.event_at,e.id LIMIT 200').bind(parts[1],account).all();return json({items:x.results});
    }
    if(parts[0]==='answers' && identifier(parts[1]) && parts[2]==='versions' && parts.length===3){
      if(method==='GET')return json({items:await answerHistory(db,account,parts[1])});
      if(method==='POST'){const result=await saveAnswer(db,account,parts[1],await body(request));return json(result,result.error?409:201)}
    }
    if(parts[0]==='answers' && identifier(parts[1]) && parts[2]==='confirm' && parts.length===3 && method==='POST'){
      const result=await confirmSubmittedAnswer(db,account,parts[1],await body(request));return json(result,result.error?409:201);
    }
    if(parts[0]==='knowledge' && parts.length===1){
      if(method==='GET')return json({items:await searchKnowledge(db,account,new URL(request.url).searchParams.get('q')||'')});
      if(method==='POST')return json(await createKnowledge(db,account,await body(request)),201);
    }
    if(parts[0]==='knowledge' && identifier(parts[1]) && parts.length===2 && method==='PATCH'){
      const result=await reviseKnowledge(db,account,parts[1],await body(request));return json(result,result.error?409:200);
    }
    if(parts[0]==='knowledge' && identifier(parts[1]) && parts[2]==='versions' && parts.length===3 && method==='GET')return json({items:await knowledgeHistory(db,account,parts[1])});
    if(parts[0]==='knowledge' && identifier(parts[1]) && parts[2]==='answers' && parts.length===3 && method==='POST'){
      const input=await body(request);const result=await linkKnowledgeAnswer(db,account,parts[1],input.answer_id);return json(result,result.error?404:201);
    }
    if(parts[0]==='knowledge' && identifier(parts[1]) && parts[2]==='references' && parts.length===3 && method==='GET')return json(await listKnowledgeReferences(db,account,parts[1]));
    if(parts[0]==='knowledge' && identifier(parts[1]) && parts[2]==='tags' && parts.length===3 && method==='POST'){const input=await body(request);const result=await linkKnowledgeTag(db,account,parts[1],input.name);return json(result,result.error?404:201)}
    return json({error:'not_found'},404);
  } catch (error) {
    if (error instanceof TypeError) return json({error:'invalid_input'},400);
    if (/UNIQUE constraint failed/.test(error?.message || '')) return json({error:'duplicate'},409);
    return json({error:'operation_failed'},500);
  }
}

