import { feedJson } from '../../src/feed-http.mjs';
import { mailRequest } from '../mail/config.mjs';

export function mailGateway(env, flag = 'PRAXIS_MAIL_ENABLED') {
  if (env[flag] !== 'true' || typeof env.PRAXIS_MAIL_GATEWAY_TOKEN !== 'string'
      || env.PRAXIS_MAIL_GATEWAY_TOKEN.length < 32) return null;
  try {
    const url = new URL(env.PRAXIS_MAIL_GATEWAY_URL);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
        && url.pathname === '/v1/mail') return url.href;
  } catch { /* Missing configuration is handled by the route. */ }
  return null;
}

export async function mailApi(request, env, identity, action, fetcher = fetch) {
  if (!identity?.account || !['owner','member'].includes(identity.role)) return feedJson({error:'account_required'},403);
  if (request.method !== 'GET') return feedJson({error:'method_not_allowed'},405);
  const url = mailGateway(env);
  if (!url) return feedJson({error:'mail_unconfigured'},503);
  const params = new URL(request.url).searchParams;
  let input;
  try {
    input = mailRequest({account:identity.account, action, connection:params.get('connection'),
      folder:params.get('folder'), id:params.get('id'), offset:Number(params.get('offset') ?? 0)});
  } catch { return feedJson({error:'invalid_input'},400); }
  try {
    const upstream = await fetcher(url,{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15_000),
      headers:{Authorization:'Bearer ' + env.PRAXIS_MAIL_GATEWAY_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify(input),
    });
    if (upstream.status === 404 || upstream.status === 429) {
      await upstream.body?.cancel();
      return feedJson({error:upstream.status === 404 ? 'not_found' : 'rate_limited'},upstream.status);
    }
    if (!upstream.ok || !/^application\/json\b/i.test(upstream.headers.get('Content-Type') || '')) {
      await upstream.body?.cancel();
      return feedJson({error:'mail_provider_unavailable'},502);
    }
    return new Response(upstream.body,{headers:{
      'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff',
    }});
  } catch {
    return feedJson({error:'mail_provider_unavailable'},502);
  }
}
