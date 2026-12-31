import { freelanceApi } from '../freelance-api.mjs';
import { documentsApi } from '../documents-api.mjs';
import { mailLinksApi } from '../mail-links-api.mjs';
import { limitsApi } from '../limits-api.mjs';
import accessPlugin from '@cloudflare/pages-plugin-cloudflare-access';
import { denied, guardShare, praxisProduction } from '../../../src/domain/share-gate';
import { feedJson, feedHeaders } from '../../../src/domain/feed-http';
import { personalRadarEnabled } from '../../../src/domain/radar-profile';
import { onRequest as applications } from '../../share/functions/api/praxis/v1/[[path]].js';
import { onRequest as opportunities } from '../../share/functions/api/praxis-opportunities/v1/[[path]].js';
import { syncOpportunityFeed } from '../sync.mjs';
import { radarApi } from '../radar-api.mjs';
import { mailApi } from '../mail-api.mjs';
import { updatesApi } from '../updates-api.mjs';
import { watchdogApi } from '../watchdog-api.mjs';
import { workspaceMailApi } from '../mail-workspace-api.mjs';

import type { AccessContext, AccessPlugin } from '../../../src/access-types';
import type { Inbox } from '../sync.mjs';

type Environment = AccessContext['env'] & Parameters<typeof radarApi>[1] &
  Parameters<typeof documentsApi>[1] & Parameters<typeof watchdogApi>[1] & Parameters<typeof updatesApi>[1] & Parameters<typeof workspaceMailApi>[1] & {
    PRAXIS_CURATOR_INBOX?: Inbox;
  };
type PagesContext = AccessContext & { env: Environment };

const publicFonts = new Set([
  "/assets/font-atkinson-bold.woff",
  "/assets/font-atkinson-regular.woff",
  "/assets/font-garamond-italic-ext-latin.woff2",
  "/assets/font-garamond-italic-latin.woff2",
  "/assets/font-plex-mono-ext-latin.woff2",
  "/assets/font-plex-mono-latin.woff2",
  "/assets/font-source-serif.woff",
]);
const policies = {
  'Content-Security-Policy': "default-src 'none'; manifest-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export async function onRequest(context: PagesContext) {
  const { request, env } = context;
  const url = new URL(request.url);
  const apiRoute = /^\/api\/(praxis|praxis-opportunities|praxis-radar|praxis-mail|praxis-watchdog|praxis-limits|praxis-mail-links|praxis-updates)\/v1\/([a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)\/?$/.exec(url.pathname);
  const webmailRoute = /^\/api\/praxis-mail\/v2\/([a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)\/?$/.exec(url.pathname);
  const api = url.pathname.startsWith('/api/');
  // The only public addresses: the welcome page at the bare root and its own files.
  const read = request.method === 'GET' || request.method === 'HEAD';
  const welcome = url.pathname === '/' && !url.search;
  const publicFile = ["/privacy", "/terms", "/home/home.css", "/home/home.js", "/home/fonts.css", "/home/mark.svg"].includes(url.pathname) || publicFonts.has(url.pathname);
  // Views used to live at the root: saved links move to /app, which asks for sign-in.
  const moved = url.pathname === '/' && !welcome;
  if (read && praxisProduction(env, url.origin) && (welcome || publicFile || moved)) {
    if (moved) {
      const mail = url.searchParams.get('view') === 'mail';
      if (mail) url.searchParams.delete('view');
      return new Response(null, { status: 302, headers: { Location: (mail ? '/webmail' : '/app') + url.search, ...feedHeaders } });
    }
    const source = welcome ? '/home/' : url.pathname === '/privacy' ? '/home/privacy' : url.pathname === '/terms' ? '/home/terms' : null;
    const page = await context.next(source ? new Request(new URL(source, url), request) : undefined);
    const publicHeaders = new Headers(page.headers);
    for (const [name, value] of Object.entries({ ...feedHeaders, ...policies })) publicHeaders.set(name, value);
    return new Response(page.body, { status: page.status, headers: publicHeaders });
  }
  const response = await guardShare({
    ...context,
    next: async () => {
      if (api) {
        // The gate establishes this identity before calling next.
        const share = context.data.share!;
        const identity = share as NonNullable<Parameters<typeof radarApi>[2]>;
        if (webmailRoute) return workspaceMailApi(request, env, identity, webmailRoute[1]!);
        if (!apiRoute) return denied(404, 'not_found');
        const area = apiRoute[1]!;
        const path = apiRoute[2]!;
        if (area === 'praxis' && (path === 'freelance' || path.startsWith('freelance/'))) return freelanceApi(request, env, share, path);
        if (area === 'praxis' && (path === 'documents' || path.startsWith('documents/'))) return documentsApi(request, env, identity, path);
        if (area === 'praxis-radar') return radarApi(request, env, identity, path);
        if (area === 'praxis-mail-links') return mailLinksApi(request, env, identity);
        if (area === 'praxis-limits') return limitsApi(request, env, identity);
        if (area === 'praxis-updates') return updatesApi(request, env, identity);
        if (area === 'praxis-watchdog') return watchdogApi(request, env, identity, path);
        if (area === 'praxis-mail') return mailApi(request, env, identity, path);
        if (area === 'praxis' && path === 'session' && request.method === 'GET') {
          const { roles, readOnly, role, accountEmail } = share;
          return feedJson({ roles, readOnly, account: { role, email: accountEmail },
            ...(personalRadarEnabled(env, identity) ? {personalRadar:true} : {}),
            ...(env.PRAXIS_MAIL_LINKS_ENABLED === 'true' && env.PRAXIS_WEBMAIL_ENABLED === 'true' ? {mailLinks:true} : {}),
            ...(env.PRAXIS_WATCHDOG_ENABLED === 'true' ? {watchdog:true} : {}),
            ...(role === 'owner' && env.PRAXIS_FREELANCE_QUEUE_ENABLED === 'true' && env.PRAXIS_OPPORTUNITIES_OWNER_WRITE === 'true' ? {freelance:true} : {}),
            ...(env.PRAXIS_UPDATES_ENABLED === 'true' ? {updates:true} : {}),
          });
        }
        if (area === 'praxis-opportunities' && path === 'sync' && request.method === 'POST') {
          if (env.PRAXIS_RADAR_SYNC !== 'true' || !env.PRAXIS_CURATOR_INBOX) return denied(503, 'service_unavailable');
          return feedJson(await syncOpportunityFeed(env.PRAXIS_DB, env.PRAXIS_CURATOR_INBOX));
        }
        if (area === 'praxis-opportunities' && path === 'status' && request.method === 'GET') {
          const status = await opportunities({ ...context, params: { path: ['status'] } });
          if (!status.ok) return status;
          return feedJson({
            ...await status.json(),
            manualSync: share.role === 'owner'
              && env.PRAXIS_RADAR_SYNC === 'true' && Boolean(env.PRAXIS_CURATOR_INBOX),
          });
        }
        const route = { ...context, params: { path: path.split('/') } };
        return area === 'praxis' ? applications(route, { standalone:true }) : opportunities(route);
      }
      if (url.pathname === '/career' || url.pathname === '/career/') {
        return new Response(null, { status: 302, headers: { Location: '/app' + url.search, ...feedHeaders } });
      }
      if (url.pathname === '/webmail/' || (url.pathname === '/app' && url.searchParams.get('view') === 'mail')) {
        url.searchParams.delete('view');
        return new Response(null, { status:302, headers:{ Location:'/webmail' + url.search,...feedHeaders } });
      }
      if (url.pathname === '/app/') {
        return new Response(null, { status:302, headers:{ Location:'/app' + url.search,...feedHeaders } });
      }
      if (url.pathname === '/subscriptions/') {
        return new Response(null, { status:302, headers:{ Location:'/subscriptions' + url.search,...feedHeaders } });
      }
      if (url.pathname === '/subscriptions' && env.PRAXIS_WATCHDOG_ENABLED !== 'true') return denied(404,'not_found');
      if (!['/webmail','/subscriptions','/watchdog-sw.js','/app'].includes(url.pathname) && !/^\/assets\/(?:[a-z0-9.-]+|radar-[A-Z0-9]+\.js)$/.test(url.pathname)) {
        return denied(404, 'not_found');
      }
      return context.next();
    },
  }, accessPlugin as AccessPlugin, { collection: 'praxis', standalone: true, api, opportunityWrite: true });
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries({ ...feedHeaders, ...policies })) {
    if (name !== 'Content-Security-Policy' || !headers.has(name)) headers.set(name, value);
  }
  if (url.pathname === '/webmail') {
    headers.set('Content-Security-Policy',policies['Content-Security-Policy'].replace("img-src 'self' data:", "img-src 'self' data: https:"));
    headers.set('Referrer-Policy','no-referrer');
  }
  return new Response(response.body, { status: response.status, headers });
}

