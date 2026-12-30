import OAuthProvider, { AuthorizationError, OAuthError, authorizationErrorRedirect } from '@cloudflare/workers-oauth-provider';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createPraxisTools, toolDefinitions } from '../tools.mjs';
import { applicationDefinitions, applicationToolScopes, applicationRead, applicationWrite, applicationMerge, opportunityManage, runApplicationTool } from '../application-tools.mjs';
import { financialRead, financialWrite, watchdogDefinitions, watchdogToolScopes, runWatchdogTool } from '../watchdog-tools.mjs';
import { archiveDefinition, archiveDocument, archiveEnabled, archiveToolName, documentWrite, documentRequestLimit, isLargeArchiveRequest, saveResumeText, textDefinition, textToolName, listDefinition, listDocuments, listToolName } from '../document-tools.mjs';
import type { DocumentToolEnvironment } from '../document-tools.mjs';
import { consumeInbox } from './curator-inbox.mjs';
import { collectOpenings, runDailyFeed } from './daily-feed.mjs';
import { consentError, consentPageHeaders } from './consent-page.mjs';
import { resolveAccount, validAccountId } from '../../src/domain/accounts';

import {
  origin, resource, read, write, scopes, connectionScopes, requiresClientAssertion, epoch, one,
  validClientId, validRedirect, boundedForm, boundedText, registrationPolicy, toolScopes, bearerChallenge, oauthJSON,
} from './oauth-policy.mjs';
export { PraxisOAuthReplay } from './replay.mjs';

import type { OAuthHelpers, OAuthResourceAuth } from '@cloudflare/workers-oauth-provider';
import type { Database } from '../../src/persistence-types';
import type { CuratorEnvironment } from './curator-inbox.mjs';

type Environment = CuratorEnvironment & DocumentToolEnvironment & {
  ACCESS_TEAM_DOMAIN?: string;
  PRAXIS_MCP_OWNER_EMAIL?: string;
  PRAXIS_MCP_OWNER_AUD?: string;
  PRAXIS_APPLICATIONS_DB?: Database;
  PRAXIS_MCP_WATCHDOG?: string;
  PRAXIS_MCP_LOOPBACK_CLIENT?: string;
  PRAXIS_OAUTH_GRANT_EPOCH?: string;
  OAUTH_PROVIDER: OAuthHelpers;
  OAUTH_REPLAY: { getByName(name: string): { claimCode(): Promise<boolean> } };
};
type GrantProps = { account?: string; issuer?: string; epoch?: string };
type ResourceContext = ExecutionContext<GrantProps> & { auth?: OAuthResourceAuth };

const version = '2.3.0';
const statusTool = {
  name:'praxis_connection_status',
  description:'Check the authenticated Praxis connection: the account role, the granted scopes and whether the application store is ready. Returns no records or credentials.',
  inputSchema:{type:'object' as const,additionalProperties:false,properties:{}},
  outputSchema:{type:'object' as const},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
};
const collectTool = {
  name:'praxis_collect_openings',
  description:'Run the openings collection now, using the résumé and profession saved in Praxis. It only saves openings for review; it never applies or sends anything. Once a complete collection exists for the day it reports already_collected.',
  inputSchema:{type:'object' as const,additionalProperties:false,properties:{}},
  outputSchema:{type:'object' as const},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true},
};
const deny = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c as '&' | '<' | '>' | '"' | "'"]!);

// Verifies the Access assertion and maps its email to an active Praxis account.
// Returns { subject, account, role } or null; strangers and paused people are refused.
async function accessIdentity(request: Request, env: Environment) {
  const issuer = env.ACCESS_TEAM_DOMAIN;
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!assertion || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer ?? '') ||
      !env.PRAXIS_MCP_OWNER_EMAIL || !env.PRAXIS_MCP_OWNER_AUD || !env.PRAXIS_APPLICATIONS_DB) return null;
  try {
    const keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
    const { payload } = await jwtVerify(assertion, keys, {
      issuer: issuer!, audience: env.PRAXIS_MCP_OWNER_AUD, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat'],
    });
    if (!payload.sub || typeof payload.email !== 'string') return null;
    const account = await resolveAccount(env.PRAXIS_APPLICATIONS_DB, payload.email, env.PRAXIS_MCP_OWNER_EMAIL);
    return account ? { subject: payload.sub, account: account.id, role: account.role } : null;
  } catch {
    return null;
  }
}

// A grant stays valid only while its account is active; pausing someone cuts their connector off.
async function activeRole(env: Environment, account: unknown) {
  if (typeof account !== 'string' || !validAccountId(account) || !env.PRAXIS_APPLICATIONS_DB) return null;
  const row = await env.PRAXIS_APPLICATIONS_DB.prepare<{ role: string }>("SELECT role FROM praxis_accounts WHERE id=? AND status='active'").bind(account).first();
  return row?.role ?? null;
}
const curatorTools = new Set([...toolDefinitions.map(tool => tool.name), collectTool.name]);

// Dependency options are used by the local integration suite. The production
// export below always binds these to the real Access verifier and Feed client.
export function createWorker({ identify = accessIdentity, tools = createPraxisTools, cimd = true, accessTokenTTL = 600 } = {}) {
  const authorization = {
    async fetch(request: Request, env: Environment) {
      const url = new URL(request.url);
      if (url.pathname !== '/authorize') return deny(404);
      const identity = await identify(request, env);
      if (!identity?.subject || !validAccountId(identity.account)) return consentError(403, 'owner');
      const subject = identity.subject;
      const oauth = env.OAUTH_PROVIDER;
      let stage: 'start' | 'expired' | 'unavailable' = request.method === 'GET' ? 'start' : 'expired';
      try {
        if (request.method === 'GET') {
          if (url.href.length > 8192 || !validClientId(one(url.searchParams, 'client_id')) ||
              !validRedirect(one(url.searchParams, 'client_id'), one(url.searchParams, 'redirect_uri'), env) ||
              new Set(url.searchParams.keys()).size !== [...url.searchParams.keys()].length) return consentError(400, 'start');
          const auth = await oauth.parseAuthRequest(request);
          if (auth.codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(auth.codeChallenge ?? '') ||
              auth.resource !== resource || !auth.state || !auth.scope.some(scope => scopes.includes(scope)) ||
              auth.scope.some(scope => ![...scopes, 'offline_access'].includes(scope))) {
            return new Response(null, { status:303, headers:{
              Location:authorizationErrorRedirect(auth, 'invalid_request'), 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer',
            }});
          }
          stage = 'unavailable';
          const consent = await oauth.describeConsent(auth);
          const { handle, headers } = await oauth.beginConsent(auth);
          for (const [name, value] of Object.entries(consentPageHeaders(auth.redirectUri))) headers.set(name, value);
          const readLabel = auth.scope.includes(read) ? '<p>Permitir leitura de oportunidades e do status das sincronizações.</p>' : '';
          const writeLabel = auth.scope.includes(write) && identity.role === 'owner' ?
            '<label><input type="checkbox" name="write">Permitir ingestão de oportunidades</label>' : '';
          const applicationLabels = [
            [applicationRead, 'application_read', 'Permitir leitura de candidaturas e respostas pessoais'],
            [applicationWrite, 'application_write', 'Permitir criar, editar e confirmar registros de candidaturas'],
            [applicationMerge, 'application_merge', 'Permitir mesclar duplicatas com confirmação'],
            [opportunityManage, 'opportunity_manage', 'Permitir selecionar, descartar e restaurar oportunidades'],
            ...(archiveEnabled(env, identity.role) ? [[documentWrite, 'document_write', 'Permitir arquivar PDFs e DOCX originais na pasta privada da Praxis e listar os documentos guardados']] : []),
            ...(env.PRAXIS_MCP_WATCHDOG === 'true' ? [
              [financialRead, 'financial_read', 'Permitir consultar assinaturas, alertas e valores do Watchdog'],
              [financialWrite, 'financial_write', 'Permitir registrar dados financeiros confirmados no Watchdog'],
            ] : []),
          ].filter(([scope]) => auth.scope.includes(scope!)).map(([, name, label]) =>
            `<p><label><input type="checkbox" name="${name}">${label}</label></p>`).join('');
          return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1"><title>Autorizar Praxis</title>
            <h1>Autorizar acesso à Praxis</h1><p>Cliente: ${escape(consent.clientName)}</p>
            <p>Retorno: ${escape(auth.redirectUri)}</p>
            <form method="post" action="/authorize">
            <input type="hidden" name="handle" value="${escape(handle)}">
            ${readLabel}${writeLabel}${applicationLabels}
            <button name="decision" value="allow">Autorizar</button>
            <button name="decision" value="deny">Recusar</button></form></html>`, { headers });
        }
        if (request.method !== 'POST') return consentError(405, 'form');
        if (request.headers.get('Origin') !== origin) return consentError(403, 'origin');
        const form = await boundedForm(request, 4096);
        const handle = form && one(form, 'handle');
        const decision = form && one(form, 'decision');
        if (!handle || !['allow', 'deny'].includes(decision!)) return consentError(400, 'form');
        if (decision === 'deny') {
          const { headers } = await oauth.denyConsent(request, handle);
          headers.set('Referrer-Policy', 'no-referrer');
          return new Response(null, { status: 303, headers });
        }
        const approved = await oauth.approveConsent(request, handle);
        stage = 'unavailable';
        // The consent helper verified the browser binding. Claim the handle
        // atomically as KV alone cannot serialize simultaneous submissions.
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(handle));
        const consentKey = 'consent:' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
        if (!await env.OAUTH_REPLAY.getByName(consentKey).claimCode()) return consentError(400, 'expired');
        const auth = approved.request;
        if (!validRedirect(auth.clientId, auth.redirectUri, env) || auth.resource !== resource ||
            auth.codeChallengeMethod !== 'S256' || !validClientId(auth.clientId)) return consentError(400, 'start');
        const consentFields = new Map<string, string>([[write,'write'], [applicationRead,'application_read'],
          [applicationWrite,'application_write'], [applicationMerge,'application_merge'], [opportunityManage,'opportunity_manage'],
          ...(archiveEnabled(env, identity.role) ? [[documentWrite, 'document_write']] as [string, string][] : []),
          ...(env.PRAXIS_MCP_WATCHDOG === 'true' ? [[financialRead,'financial_read'],[financialWrite,'financial_write']] as [string, string][] : []),
        ]);
        // Feed ingestion belongs to the curator's radar, which only the owner account runs.
        const scope = auth.scope.filter(value => value === read || (consentFields.has(value) && form!.get(consentFields.get(value)!) === 'on'))
          .filter(value => value !== write || identity.role === 'owner')
          .filter(value => value !== documentWrite || archiveEnabled(env, identity.role));
        if (!scope.length) {
          approved.headers.set('Location', authorizationErrorRedirect(auth, 'access_denied'));
        } else {
          const { redirectTo } = await oauth.completeAuthorization({
            request: auth, userId: subject, metadata: {},
            scope: auth.scope.includes('offline_access') ? [...scope, 'offline_access'] : scope,
            props: { account: identity.account, issuer: origin, epoch: epoch(env) },
          });
          approved.headers.set('Location', redirectTo);
        }
        approved.headers.set('Cache-Control', 'no-store');
        approved.headers.set('Referrer-Policy', 'no-referrer');
        return new Response(null, { status: 303, headers: approved.headers });
      } catch (error) {
        // The provider validates redirect URI and returns RFC 9207 errors where applicable.
        if (error instanceof AuthorizationError && error.issuer === origin && error.redirectTo &&
            validRedirect(one(url.searchParams, 'client_id'), error.redirectUri, env)) {
          return new Response(null, {status:303, headers:{Location:error.redirectTo, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer'}});
        }
        return consentError(stage === 'unavailable' ? 503 : 400, stage);
      }
    },
  };

  const mcp = {
    async fetch(request: Request, env: Environment, ctx: ResourceContext) {
      if (new URL(request.url).pathname !== '/mcp') return deny(404);
      const requestOrigin = request.headers.get('Origin');
      if (requestOrigin && requestOrigin !== origin && requestOrigin !== 'https://chatgpt.com') return deny(403);
      const auth = ctx.auth;
      const account = ctx.props?.account;
      const role = ctx.props?.issuer === origin && ctx.props?.epoch === epoch(env) ? await activeRole(env, account) : null;
      if (!role || !auth?.userId || auth.audience !== resource) {
        return new Response(null, {status:401, headers:{
          'Cache-Control':'no-store', 'WWW-Authenticate':bearerChallenge(read, 'invalid_token'),
        }});
      }
      const largeUpload = archiveEnabled(env, role) && auth.scope.includes(documentWrite);
      if (request.method === 'POST') {
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) return deny(415);
        const body = await boundedText(request, largeUpload ? documentRequestLimit : 160 * 1024);
        if (body === null || (new TextEncoder().encode(body).byteLength > 160 * 1024 && !isLargeArchiveRequest(body))) return deny(413);
        request = new Request(request, {body});
      }
      const server = new Server({ name: 'praxis-mcp', version }, { capabilities: { tools: {} } });
      server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: [statusTool, ...(role === 'owner' ? toolDefinitions : []),
          ...(role === 'owner' && env.PRAXIS_APPLICATIONS_DB ? [collectTool] : []), ...(env.PRAXIS_APPLICATIONS_DB ? applicationDefinitions : []),
          ...(env.PRAXIS_MCP_WATCHDOG === 'true' && env.PRAXIS_APPLICATIONS_DB ? watchdogDefinitions : []),
          ...(archiveEnabled(env, role) ? [archiveDefinition, textDefinition, listDefinition] : [])].map(tool => {
          const securitySchemes = [{type:'oauth2', scopes:[toolScopes.get(tool.name) ?? read]}];
          return { ...tool, securitySchemes, _meta:{securitySchemes} };
        }),
      }));
      server.setRequestHandler(CallToolRequestSchema, async ({params}) => {
        const inspection = params.name === statusTool.name;
        const scope = inspection ? (auth.scope.includes(applicationRead) ? applicationRead : read) : toolScopes.get(params.name);
        if (([archiveToolName, textToolName, listToolName].includes(params.name) && !archiveEnabled(env, role)) || (watchdogToolScopes.has(params.name) && env.PRAXIS_MCP_WATCHDOG !== 'true') || !scope || (curatorTools.has(params.name) && role !== 'owner')) return {isError:true, content:[{type:'text',text:'Unknown Praxis tool.'}]};
        if (!auth.scope.includes(scope)) {
          const requested = [...new Set([...auth.scope.filter(value => scopes.includes(value)), scope])].join(' ');
          return {isError:true, content:[{type:'text',text:'Additional Praxis consent is required.'}],
            structuredContent:{error:'insufficient_scope',required_scope:scope},
            _meta:{'mcp/www_authenticate':[bearerChallenge(requested, 'insufficient_scope')]}};
        }
        try {
          if (inspection) {
            if (Object.keys(params.arguments ?? {}).length) throw new TypeError('Unexpected arguments');
            let application_storage = 'unavailable';
            if (auth.scope.includes(applicationRead) && env.PRAXIS_APPLICATIONS_DB) {
              const table = await env.PRAXIS_APPLICATIONS_DB.prepare('SELECT 1 AS ok FROM applications WHERE account_id=? LIMIT 1').bind(account!).first();
              application_storage = table?.ok === 1 ? 'ready' : 'empty';
            } else if (!auth.scope.includes(applicationRead)) {
              application_storage = 'not_authorized';
            }
            const status = {authenticated:true,version,role,application_storage,scopes:auth.scope.filter(value => scopes.includes(value))};
            return {content:[{type:'text',text:JSON.stringify(status)}],structuredContent:status};
          }
          if (params.name === collectTool.name) {
            if (Object.keys(params.arguments ?? {}).length) throw new TypeError('Unexpected arguments');
            const result = await collectOpenings(env.PRAXIS_APPLICATIONS_DB!, account!);
            return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:{...result}};
          }
          if (params.name === archiveToolName) {
            const result = await archiveDocument(env, {account:account ?? null, role}, params.arguments ?? {});
            return {isError:Boolean(result.error),content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};
          }
          if (params.name === textToolName) {
            const result = await saveResumeText(env, {account:account ?? null, role}, params.arguments ?? {});
            return {isError:Boolean(result.error),content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};
          }
          if (params.name === listToolName) {
            const result = await listDocuments(env, {account:account ?? null, role}, params.arguments ?? {});
            return {isError:Boolean(result.error),content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};
          }
          if (watchdogToolScopes.has(params.name)) {
            const result = await runWatchdogTool(env,{account,role},params.name,params.arguments ?? {});
            return {isError:Boolean(result && 'error' in result && result.error),content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result!};
          }
          if (applicationToolScopes.has(params.name)) {
            if (!env.PRAXIS_APPLICATIONS_DB) return {isError:true, content:[{type:'text',text:'Application storage is unavailable.'}]};
            const result = await runApplicationTool(env.PRAXIS_APPLICATIONS_DB, account!, auth.userId!, params.name, params.arguments ?? {});
            return {isError:Boolean(result && 'error' in result && result.error), content:[{type:'text',text:JSON.stringify(result)}], structuredContent:result!};
          }
          return await tools(env).call(params.name, params.arguments ?? {});
        } catch (error) {
          const message = error instanceof TypeError ? 'Invalid Praxis tool arguments.' : 'Praxis could not complete the operation.';
          return {isError:true, content:[{type:'text',text:message}]};
        }
      });
      const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
        maxRequestBodySize: largeUpload ? documentRequestLimit : 160 * 1024,
      });
      await server.connect(transport);
      return transport.handleRequest(request);
    },
  };

  const provider = new OAuthProvider<Environment>({
    apiRoute: '/mcp', apiHandler: mcp, defaultHandler: authorization,
    authorizeEndpoint: origin + '/authorize', tokenEndpoint: origin + '/token',
    clientRegistrationEndpoint: origin + '/register', clientRegistrationCallback: registrationPolicy,
    clientIdMetadataDocumentEnabled: cimd,
    resourceMetadata: { resource, resource_name: 'Praxis — Career Intelligence', authorization_servers: [origin] },
    scopesSupported: [...scopes, 'offline_access'], requiredScopes: [read],
    accessTokenTTL, refreshTokenTTL: 30 * 24 * 3600, refreshTokenIdleTTL: 30 * 24 * 3600,
    async tokenExchangeCallback({ env, props, grantType, grantId, resource: audience }) {
      const grant = props as GrantProps | undefined;
      if (audience !== resource || grant?.issuer !== origin || grant?.epoch !== epoch(env) || !await activeRole(env, grant?.account)) {
        throw new OAuthError('invalid_grant', {description:'The authorization grant is not valid.'});
      }
      if (grantType === 'authorization_code' &&
          !await env.OAUTH_REPLAY.getByName(grantId).claimCode()) throw new OAuthError('invalid_request', {description:'The code has already been exchanged.'});
    },
  });

  return {
    async fetch(request: Request, env: Environment, ctx: ExecutionContext) {
      const url = new URL(request.url);
      if (url.origin !== origin) return deny(404);
      if (url.pathname === '/register' && request.method === 'POST') {
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) return oauthJSON('invalid_client_metadata');
        const raw = await boundedText(request, 16384);
        if (raw === null) return oauthJSON('invalid_client_metadata', 413);
        let client: { redirect_uris?: unknown } | null;
        try { client = JSON.parse(raw); } catch { return oauthJSON('invalid_client_metadata'); }
        const redirects = client?.redirect_uris;
        if (!Array.isArray(redirects) || redirects.length !== 1 || !validRedirect('registered', redirects[0], env)) {
          return oauthJSON('invalid_redirect_uri');
        }
        request = new Request(request, {body:raw});
      }
      if (url.pathname === '/token' && request.method === 'POST') {
        const form = await boundedForm(request.clone(), 16384);
        if (!form || (form.has('client_id') && !validClientId(form.get('client_id')))) return oauthJSON('invalid_request');
        const flow = form.get('grant_type');
        if (flow === 'authorization_code' &&
            (!validRedirect(form.get('client_id') ?? 'registered', form.get('redirect_uri'), env) || form.get('resource') !== resource ||
             !/^[A-Za-z0-9._~-]{43,128}$/.test(form.get('code_verifier') ?? ''))) return oauthJSON('invalid_request');
        if (flow === 'refresh_token' && form.has('resource') && form.get('resource') !== resource) return oauthJSON('invalid_target');
        if (requiresClientAssertion(form.get('client_id')) && !form.has('client_assertion')) return oauthJSON('invalid_client', 401);
      }
      if ((url.pathname === '/authorize' || url.pathname === '/register') && request.method === 'POST' &&
          Number(request.headers.get('Content-Length')) > 16384) return url.pathname === '/authorize' ? consentError(413, 'form') : deny(413);
      const response = await provider.fetch(request, env, ctx);
      if (url.pathname === '/mcp' && response.status === 401 && !request.headers.has('Authorization')) {
        // Claude uses the initial 401 to select scopes and does not ask again for
        // more later. The write scopes are offered here so the owner can tick them;
        // each one still requires its own checkbox on the consent page.
        const headers = new Headers(response.headers);
        const advertised = [connectionScopes, ...(env.PRAXIS_MCP_WATCHDOG === 'true' ? [financialRead, financialWrite] : []),
          ...(archiveEnabled(env, 'owner') ? [documentWrite] : [])].join(' ');
        headers.set('WWW-Authenticate', bearerChallenge(advertised));
        return new Response(response.body, {status:401, headers});
      }
      return response;
    },
  };
}

const worker = createWorker();
export default {
  fetch: worker.fetch,
  async scheduled(event: { scheduledTime?: number }, env: Environment) {
    await consumeInbox(env);
    await runDailyFeed(env, event.scheduledTime);
  },
};

