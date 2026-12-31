import type { AccessContext, AccessEnvironment, AccessPlugin, Role, Roles } from '../access-types';

type Options = { collection?: string; api?: boolean; opportunityWrite?: boolean; standalone?: boolean };
type Identity = { id: string; role: Role; email?: string | null };

import { linkWrite } from './mail-link-contract';
import { limitsWrite } from './limits-contract';
const productionOrigin = 'https://share.horologiarius.com';
const previewOrigin = 'https://feat-praxis-read-only-access.horologiarius-share.pages.dev';
const praxisOrigin = 'https://praxis.indiolibanes.dev';
import { OWNER_ACCOUNT, resolveAccount } from './accounts';
import { personalRadarEnabled } from './radar-profile';
import { watchdogPrefix, watchdogWrite } from './watchdog/contract';
import { workspaceMailWrite } from './webmail-contract';

const collections = ['pi', 'relatorio', 'praxis'];

export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

export function denied(status: number, error: string) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

// The public welcome page needs no identity, but still only exists on the production site.
export function praxisProduction(env: { PRAXIS_PRODUCTION_BRANCH?: string; CF_PAGES_BRANCH?: string }, origin: string) {
  return origin === praxisOrigin && Boolean(env.PRAXIS_PRODUCTION_BRANCH) &&
    env.CF_PAGES_BRANCH === env.PRAXIS_PRODUCTION_BRANCH;
}

function accessConfig(env: AccessEnvironment, origin: string) {
  const target = env.SHARE_RUNTIME;
  if (target === 'production' && origin === productionOrigin && env.CF_PAGES_BRANCH === 'share-vault') return target;
  if (target === 'preview' && origin === previewOrigin && env.CF_PAGES_BRANCH === 'feat/praxis-read-only-access') return target;
  return null;
}

function rolesFor(env: AccessEnvironment, email: string): Roles {
  const rules: Record<string, Record<string, string>> = JSON.parse(env.SHARE_COLLECTION_ACCESS || '{}');
  const roles: Roles = Object.create(null);
  for (const collection of collections) {
    const grants = rules[collection];
    if (!grants || !Object.hasOwn(grants, email)) continue;
    const role = grants[email];
    if (['owner', 'editor', 'reader'].includes(role!)) roles[collection] = role as Role;
  }
  const praxisOwners = (env.PRAXIS_OWNER_EMAILS || '').split(',').map(value => value.trim().toLowerCase());
  if (roles.praxis && praxisOwners.includes(email)) roles.praxis = 'owner';
  return roles;
}

export async function guardShare(context: AccessContext, accessPlugin: AccessPlugin, { collection, api = false, opportunityWrite = false, standalone = false }: Options = {}) {
  const { request, env, data } = context;
  const { origin, pathname } = new URL(request.url);
  const target = standalone
    ? (praxisProduction(env, origin) ? 'production' : null)
    : accessConfig(env, origin);
  if (!target) return denied(403, 'environment_denied');
  const issuer = env.ACCESS_TEAM_DOMAIN;
  const audience = standalone ? env.PRAXIS_SITE_ACCESS_AUD : env.SHARE_ACCESS_AUD;
  const cutoff = Number(standalone ? env.PRAXIS_SESSION_NOT_BEFORE : env.SHARE_SESSION_NOT_BEFORE);
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '') ||
      !/^[a-f0-9]{64}$/.test(audience || '') || !Number.isSafeInteger(cutoff) || cutoff < 1) {
    return denied(503, 'service_unavailable');
  }
  if (!request.headers.has('Cf-Access-Jwt-Assertion')) return denied(401, 'authentication_required');
  const reading = request.method === 'GET' || (!api && request.method === 'HEAD');
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if ((!reading && request.headers.get('Origin') !== origin) || (api && fetchSite && !['same-origin', 'none'].includes(fetchSite))) {
    return denied(403, 'origin_denied');
  }

  // Only the verified callback may expose application state or call downstream handlers.
  let verified = false;
  let response;
  try {
    response = await accessPlugin({ domain: issuer!, aud: audience! })({
      ...context,
      next: async (...args) => {
        verified = true;
        const jwt = data.cloudflareAccess?.JWT?.payload;
        const now = Date.now() / 1000;
        if (!jwt || jwt.iss !== issuer || ![jwt.aud].flat().includes(audience!) ||
            typeof jwt.sub !== 'string' || !jwt.sub.trim() ||
            typeof jwt.email !== 'string' || !jwt.email.trim() || !Number.isFinite(jwt.exp) ||
            !Number.isFinite(jwt.iat) || jwt.iat > now + 60) return denied(403, 'invalid_identity');
        if (jwt.exp <= now || jwt.iat < cutoff) return denied(401, 'session_expired');
        let roles: Roles, account: Identity | null = null;
        try {
          const email = jwt.email.trim().toLowerCase();
          if (standalone) {
            // Standalone Praxis: the identity must map to an active account in the database.
            if (env.PRAXIS_ENABLED !== 'true' || !env.PRAXIS_DB || !env.PRAXIS_SITE_OWNER) return denied(503, 'service_unavailable');
            account = await resolveAccount(env.PRAXIS_DB, email, env.PRAXIS_SITE_OWNER);
            roles = { praxis: account?.role };
          } else {
            roles = rolesFor(env, email);
            // Share keeps its single-owner view; its readers see the owner's records only.
            if (roles.praxis) account = { id: OWNER_ACCOUNT, role: roles.praxis };
          }
        }
        catch { return denied(503, 'service_unavailable'); }
        const role = roles[collection!];
        if (collection && !role) return denied(403, standalone ? 'account_required' : 'collection_denied');
        const readOnly = target === 'production' || env.PRAXIS_READ_ONLY !== 'false';
        if (!api && !reading) return denied(405, 'method_not_allowed');
        data.share = { roles, role, target, readOnly, account: account?.id ?? null, accountEmail: account?.email ?? null };
        if (api && collection === 'praxis') {
          // Standalone members write their own records; on Share only the owner writes.
          const writer = role === 'owner' || (standalone && role === 'member');
          const ownerFeedWrite = opportunityWrite && ((request.method === 'PATCH' && /^\/api\/praxis-opportunities\/v1\/opportunities\/[a-zA-Z0-9_-]{1,128}$/.test(pathname)) || (request.method === 'POST' && /^\/api\/praxis-opportunities\/v1\/opportunities\/[a-zA-Z0-9_-]{1,128}\/(?:confirm-application|decision)$/.test(pathname))) && writer && env.PRAXIS_OPPORTUNITIES_OWNER_WRITE === 'true';
          const freelanceWrite = standalone && role === 'owner' && request.method === 'POST'
            && env.PRAXIS_FREELANCE_QUEUE_ENABLED === 'true' && env.PRAXIS_OPPORTUNITIES_OWNER_WRITE === 'true' && /^\/api\/praxis\/v1\/freelance\/(?:intake|day|decision)$/.test(pathname);
          const ownerLifecycleWrite = request.method === 'POST' && pathname === '/api/praxis/v1/lifecycle'
            && writer && env.PRAXIS_APPLICATIONS_OWNER_WRITE === 'true';
          const draftSuggestion = standalone && writer && request.method === 'POST'
            && pathname === '/api/praxis/v1/draft-suggestion' && env.PRAXIS_APPLICATIONS_OWNER_WRITE === 'true';
          const profileWrite = standalone && writer && request.method === 'PUT'
            && ['/api/praxis/v1/me/profile', '/api/praxis/v1/me/photo', '/api/praxis/v1/me/resume'].includes(pathname);
          const documentsWrite = standalone && writer && ((request.method === 'POST' && pathname === '/api/praxis/v1/documents') || (request.method === 'DELETE' && /^\/api\/praxis\/v1\/documents\/[a-f0-9-]{36}$/.test(pathname)));
          const ownerAccountsWrite = standalone && role === 'owner'
            && ((request.method === 'POST' && pathname === '/api/praxis/v1/accounts')
              || (request.method === 'PATCH' && /^\/api\/praxis\/v1\/accounts\/acct_[a-zA-Z0-9_-]{1,120}$/.test(pathname)));
          const ownerRadarSync = standalone && request.method === 'POST'
            && pathname === '/api/praxis-opportunities/v1/sync'
            && role === 'owner' && env.PRAXIS_RADAR_SYNC === 'true';
          const radarWrite = standalone && personalRadarEnabled(env, data.share)
            && ((request.method === 'PUT' && pathname === '/api/praxis-radar/v1/profile')
              || (['PUT', 'DELETE'].includes(request.method) && pathname === '/api/praxis-radar/v1/resume'));
          const mailWrite = standalone && writer && env.PRAXIS_WEBMAIL_ENABLED === 'true'
            && pathname.startsWith('/api/praxis-mail/v2/')
            && workspaceMailWrite(request.method,pathname.slice('/api/praxis-mail/v2/'.length).replace(/\/$/,''));
          const mailLinkWrite = standalone && writer && env.PRAXIS_MAIL_LINKS_ENABLED === 'true'
            && env.PRAXIS_WEBMAIL_ENABLED === 'true' && linkWrite(request.method, pathname);
          const labWrite = standalone && writer && env.PRAXIS_LIMITS_ENABLED === 'true' && limitsWrite(request.method, pathname);
          const financialWrite = standalone && writer && env.PRAXIS_WATCHDOG_ENABLED === 'true'
            && pathname.startsWith(watchdogPrefix)
            && watchdogWrite(request.method, pathname.slice(watchdogPrefix.length).replace(/\/$/,''));
          if (!reading && readOnly && !ownerFeedWrite && !freelanceWrite && !ownerLifecycleWrite && !draftSuggestion && !profileWrite && !documentsWrite
            && !ownerRadarSync && !radarWrite && !ownerAccountsWrite && !mailWrite && !financialWrite && !labWrite && !mailLinkWrite) return denied(405, 'read_only');
          if (!reading && !writer) return denied(403, 'write_denied');
          if (env.PRAXIS_ENABLED !== 'true' || !env.PRAXIS_DB) return denied(503, 'service_unavailable');
          const minute = Math.floor(now / 60);
          const limit = await env.PRAXIS_DB.prepare<{ requests: number }>(`INSERT INTO praxis_rate_limits(principal,minute,requests)
            VALUES(?,?,1) ON CONFLICT(principal) DO UPDATE SET
            requests=CASE WHEN minute=excluded.minute THEN requests+1 ELSE 1 END,
            minute=excluded.minute RETURNING requests`).bind(jwt.sub, minute).first();
          if (limit!.requests > 90) return denied(429, 'rate_limited');
        }
        return context.next(...args);
      },
    });
  } catch {
    return denied(503, 'service_unavailable');
  }
  if (!verified) return denied(401, 'invalid_session');
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(privateHeaders)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}
