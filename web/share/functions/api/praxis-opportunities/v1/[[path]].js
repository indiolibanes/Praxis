import { listOpportunities, getFeedStatus, updateOpportunity, getOpportunity, confirmOpportunityApplication } from '../../../../../../src/opportunities.mjs';
import { feedBody, feedJson } from '../../../../../../src/feed-http.mjs';
import { decideOpportunity } from '../../../../../../src/application-lifecycle.mjs';

export async function onRequest({request,env,params,data}) {
  const parts = params.path || [];
  const account = data.share?.account;
  if (!account) return feedJson({error:'account_required'},403);
  const writer = data.share.role === 'owner' || data.share.role === 'member';
  try {
    if (request.method === 'GET' && parts.length === 1 && parts[0] === 'opportunities') return feedJson(await listOpportunities(env.PRAXIS_DB,account,Number(new URL(request.url).searchParams.get('offset') || 0),new URL(request.url).searchParams.get('history') === '1'));
    if (request.method === 'GET' && parts.length === 1 && parts[0] === 'status') return feedJson({items:await getFeedStatus(env.PRAXIS_DB,account),configured:env.PRAXIS_FEED_ENABLED === 'true' && /^[a-f0-9]{64}$/.test(env.PRAXIS_FEED_ACCESS_AUD || '') && /^[a-f0-9]{32}\.access$/.test(env.PRAXIS_FEED_SERVICE_TOKEN_ID || ''),owner:data.share.role === 'owner',ownerWrite:writer && env.PRAXIS_OPPORTUNITIES_OWNER_WRITE === 'true'});
    if (request.method === 'GET' && parts.length === 2 && parts[0] === 'opportunities' && /^[a-zA-Z0-9_-]{1,128}$/.test(parts[1])) {
      const item = await getOpportunity(env.PRAXIS_DB,account,parts[1]);
      if (!item) return feedJson({error:'not_found'},404);
      const [sources,events] = await env.PRAXIS_DB.batch([
        env.PRAXIS_DB.prepare('SELECT platform,original_url FROM praxis_opportunity_sources WHERE opportunity_id=? ORDER BY created_at').bind(item.id),
        env.PRAXIS_DB.prepare('SELECT event_type,actor,details,created_at FROM praxis_opportunity_events WHERE opportunity_id=? ORDER BY created_at DESC LIMIT 200').bind(item.id),
      ]);
      return feedJson({item,sources:sources.results,events:events.results});
    }
    if (request.method === 'POST' && parts.length === 3 && parts[0] === 'opportunities' && parts[2] === 'confirm-application' && /^[a-zA-Z0-9_-]{1,128}$/.test(parts[1])) {
      const result=await confirmOpportunityApplication(env.PRAXIS_DB,account,parts[1],await feedBody(request));
      return feedJson(result,result.error === 'not_found' ? 404 : result.error ? 409 : 200);
    }
    if (request.method === 'POST' && parts.length === 3 && parts[0] === 'opportunities' && parts[2] === 'decision' && /^[a-zA-Z0-9_-]{1,128}$/.test(parts[1])) {
      if (!writer || env.PRAXIS_OPPORTUNITIES_OWNER_WRITE !== 'true') return feedJson({error:'write_denied'},403);
      const payload = await feedBody(request);
      const result = await decideOpportunity(env.PRAXIS_DB,account,data.cloudflareAccess.JWT.payload.sub,{...payload,id:parts[1]});
      return feedJson(result,result.error === 'not_found' ? 404 : result.error ? 409 : 200);
    }
    if (request.method === 'PATCH' && parts.length === 2 && parts[0] === 'opportunities' && /^[a-zA-Z0-9_-]{1,128}$/.test(parts[1])) {
      const result = await updateOpportunity(env.PRAXIS_DB,account,parts[1],await feedBody(request));
      return feedJson(result,result.error === 'not_found' ? 404 : result.error ? 409 : 200);
    }
    return feedJson({error:'not_found'},404);
  } catch (error) {
    if (error instanceof TypeError) return feedJson({error:'invalid_input',message:error.message},400);
    return feedJson({error:'operation_failed'},500);
  }
}
