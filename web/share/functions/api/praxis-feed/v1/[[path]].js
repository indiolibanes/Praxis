import { ingestVerifiedOpportunities, listOpportunities, getFeedStatus } from '../../../../../../src/opportunities.mjs';
import { OWNER_ACCOUNT } from '../../../../../../src/accounts.mjs';

// The machine feed belongs to the curator's radar, which serves the owner account.
import { feedBody, feedJson } from '../../../../../../src/feed-http.mjs';

export async function onRequest({request,env,params}) {
  const parts = params.path || [];
  const method = request.method;
  try {
    if (method === 'GET' && parts.length === 1 && parts[0] === 'opportunities') {
      const result=await listOpportunities(env.PRAXIS_DB,OWNER_ACCOUNT,Number(new URL(request.url).searchParams.get('offset') || 0));
      return feedJson({...result,items:result.items.map(({personal_notes,application_id,...item})=>item)});
    }
    if (method === 'GET' && parts.length === 1 && parts[0] === 'status') return feedJson({items:await getFeedStatus(env.PRAXIS_DB,OWNER_ACCOUNT)});
    if (method === 'POST' && parts.length === 1 && parts[0] === 'ingest') {
      const url = new URL(request.url);
      const dry = url.searchParams.get('dry_run');
      if (dry !== null && !['true','false'].includes(dry)) throw new TypeError('Invalid dry_run');
      return feedJson(await ingestVerifiedOpportunities(env.PRAXIS_DB,OWNER_ACCOUNT,await feedBody(request),dry === 'true'));
    }
    return feedJson({error:'not_found'},404);
  } catch (error) {
    if (error instanceof TypeError) return feedJson({error:'invalid_input',message:error.message},400);
    return feedJson({error:'operation_failed'},500);
  }
}
