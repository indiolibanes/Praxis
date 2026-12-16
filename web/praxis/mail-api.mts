import type { Database } from '../../src/persistence-types';

type Service = { fetch(request: Request): Promise<Response> };
export type Gateway = { url: string; service?: Service };
export type MailFlag = 'PRAXIS_MAIL_ENABLED' | 'PRAXIS_WEBMAIL_ENABLED';
export type MailEnvironment = {
  PRAXIS_DB?: Database;
  PRAXIS_MAIL_GATEWAY?: Service;
  PRAXIS_MAIL_GATEWAY_TOKEN?: string;
  PRAXIS_MAIL_GATEWAY_URL?: string;
  PRAXIS_MAIL_ENABLED?: string;
  PRAXIS_WEBMAIL_ENABLED?: string;
  PRAXIS_WEBMAIL_KEY?: string;
  PRAXIS_WEBMAIL_MAX_ACCOUNTS?: string;
  PRAXIS_MAIL_LINKS_ENABLED?: string;
};
export type MailIdentity = { account: string | null; role: string };

import { feedJson } from '../../src/domain/feed-http';
import { mailRequest } from '../mail/config.mjs';

export function mailGateway(env: MailEnvironment, flag: MailFlag = 'PRAXIS_MAIL_ENABLED'): Gateway | null {
  if (env[flag] !== 'true' || typeof env.PRAXIS_MAIL_GATEWAY_TOKEN !== 'string'
      || env.PRAXIS_MAIL_GATEWAY_TOKEN.length < 32) return null;
  if (typeof env.PRAXIS_MAIL_GATEWAY?.fetch === 'function') {
    return { url:'https://praxis-mail.internal/v1/mail', service:env.PRAXIS_MAIL_GATEWAY };
  }
  try {
    const url = new URL(env.PRAXIS_MAIL_GATEWAY_URL!);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
        && url.pathname === '/v1/mail') return { url:url.href };
  } catch { /* Missing configuration is handled by the route. */ }
  return null;
}

export function requestMailGateway(gateway: Gateway, options: RequestInit, fetcher: typeof fetch) {
  return gateway.service ? gateway.service.fetch(new Request(gateway.url,options)) : fetcher(gateway.url,options);
}

export async function mailApi(request: Request, env: MailEnvironment, identity: MailIdentity | null, action: string, fetcher = fetch) {
  if (!identity?.account || !['owner','member'].includes(identity.role)) return feedJson({error:'account_required'},403);
  if (request.method !== 'GET') return feedJson({error:'method_not_allowed'},405);
  const gateway = mailGateway(env);
  if (!gateway) return feedJson({error:'mail_unconfigured'},503);
  if (action === 'watchdog-scan') return feedJson({error:'not_found'},404);
  const params = new URL(request.url).searchParams;
  let input;
  try {
    input = mailRequest({account:identity.account, action, connection:params.get('connection'),
      folder:params.get('folder'), id:params.get('id'), offset:Number(params.get('offset') ?? 0)});
  } catch { return feedJson({error:'invalid_input'},400); }
  try {
    const upstream = await requestMailGateway(gateway,{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15_000),
      headers:{Authorization:'Bearer ' + env.PRAXIS_MAIL_GATEWAY_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify(input),
    },fetcher);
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
