import type { AccessContext, AccessPlugin } from '../access-types';
import { denied, privateHeaders } from './share-gate';

// The machine identity has its own Access application, audience and service-token Client ID.
export async function guardCurator(context: AccessContext, accessPlugin: AccessPlugin) {
  const { request, env, data } = context;
  const url = new URL(request.url);
  const production = env.SHARE_RUNTIME === 'production' && url.origin === 'https://share.horologiarius.com' && env.CF_PAGES_BRANCH === 'share-vault';
  const preview = env.SHARE_RUNTIME === 'preview' && url.origin === 'https://feat-praxis-read-only-access.horologiarius-share.pages.dev' && env.CF_PAGES_BRANCH === 'feat-praxis-read-only-access';
  if (!production && !preview) return denied(403, 'environment_denied');
  if (env.PRAXIS_FEED_ENABLED !== 'true' || !env.PRAXIS_DB ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN || '') ||
      !/^[a-f0-9]{64}$/.test(env.PRAXIS_FEED_ACCESS_AUD || '') ||
      !/^[a-f0-9]{32}\.access$/.test(env.PRAXIS_FEED_SERVICE_TOKEN_ID || '')) return denied(503, 'service_unavailable');
  // The edge may add cookies. They do not authenticate API calls: only the
  // signed, audience-bound Access service assertion below can grant access.
  if (request.headers.has('Origin')) return denied(403, 'machine_only');
  if (!request.headers.has('Cf-Access-Jwt-Assertion')) return denied(401, 'authentication_required');
  let verified = false;
  let response;
  try {
    response = await accessPlugin({ domain: env.ACCESS_TEAM_DOMAIN!, aud: env.PRAXIS_FEED_ACCESS_AUD! })({
      ...context,
      next: async () => {
        verified = true;
        const jwt = data.cloudflareAccess?.JWT?.payload, now = Date.now() / 1000;
        if (!jwt || jwt.iss !== env.ACCESS_TEAM_DOMAIN || ![jwt.aud].flat().includes(env.PRAXIS_FEED_ACCESS_AUD!) ||
            jwt.type !== 'app' || jwt.sub !== '' || jwt.common_name !== env.PRAXIS_FEED_SERVICE_TOKEN_ID || !Number.isFinite(jwt.exp) || jwt.exp <= now ||
            !Number.isFinite(jwt.iat) || jwt.iat > now + 60) return denied(403, 'invalid_identity');
        const minute = Math.floor(now / 60);
        const count = await env.PRAXIS_DB!.prepare<{ requests: number }>(`INSERT INTO praxis_rate_limits(principal,minute,requests) VALUES(?,?,1)
          ON CONFLICT(principal) DO UPDATE SET requests=CASE WHEN minute=excluded.minute THEN requests+1 ELSE 1 END,
          minute=excluded.minute RETURNING requests`).bind('praxis-curator:' + jwt.common_name,minute).first();
        if (count!.requests > 30) return denied(429, 'rate_limited');
        return context.next();
      },
    });
  } catch { return denied(503, 'service_unavailable'); }
  if (!verified) return denied(401, 'invalid_session');
  const headers = new Headers(response.headers);
  for (const [key,value] of Object.entries(privateHeaders)) headers.set(key,value);
  return new Response(response.body, {status:response.status,headers});
}
