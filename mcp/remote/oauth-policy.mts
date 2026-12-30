import { archiveToolName, documentWrite, listToolName, textToolName } from '../document-tools.mjs';
import { financialRead, financialWrite, watchdogToolScopes } from '../watchdog-tools.mjs';
import { applicationRead, applicationWrite, applicationMerge, opportunityManage, applicationToolScopes } from '../application-tools.mjs';
import type { ClientRegistrationCallbackOptions, ClientRegistrationCallbackResult } from '@cloudflare/workers-oauth-provider';

type PolicyEnvironment = { PRAXIS_OAUTH_GRANT_EPOCH?: string; PRAXIS_MCP_LOOPBACK_CLIENT?: string };
export const origin = 'https://praxis-mcp.horologiarius.com';
export const resource = origin + '/mcp';
export const metadata = origin + '/.well-known/oauth-protected-resource/mcp';
export const chatgptClient = 'https://chatgpt.com/oauth/client.json';
export const chatgptRedirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
export const claudeMetadataClient = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
export const claudeConfidentialClient = claudeMetadataClient + '/confidential_client';
export const claudeRedirect = 'https://claude.ai/api/mcp/auth_callback';
// Google Antigravity registers itself (RFC 7591): one callback for the app, CLI and IDE, another for Remote Agents.
// https://antigravity.google/docs/build-mcp-servers/
export const antigravityRedirect = 'https://antigravity.google/oauth-callback';
export const antigravityRemoteRedirect = 'https://antigravity.google.com/oauth/callback';
// Local surfaces prefer a client ID metadata document over registration when the server advertises it.
export const antigravityClient = 'https://antigravity.google/oauth/client-metadata.json';
// ChatGPT issues one callback per app under this exact path.
const chatgptAppRedirect = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/;
export const localClientRedirect = 'http://127.0.0.1:8765/callback';
export const read = 'praxis:opportunities:read';
export const write = 'praxis:opportunities:write';
export const scopes: string[] = [read, write, applicationRead, applicationWrite, applicationMerge, opportunityManage, financialRead, financialWrite, documentWrite];
export const connectionScopes = [read, write, applicationRead, applicationWrite].join(' ');
const registeredRedirects: readonly unknown[] = [chatgptRedirect, claudeRedirect, antigravityRedirect, antigravityRemoteRedirect, localClientRedirect];
export const knownRedirect = (value: unknown) => registeredRedirects.includes(value) ||
  (typeof value === 'string' && chatgptAppRedirect.test(value));
const metadataRedirects = new Map<string, string>([
  [chatgptClient, chatgptRedirect],
  [claudeMetadataClient, claudeRedirect],
  [claudeConfidentialClient, claudeRedirect],
  [antigravityClient, antigravityRedirect],
]);
export const requiresClientAssertion = (clientId: unknown) => clientId === chatgptClient || clientId === claudeConfidentialClient;
export const toolScopes = new Map<string, string>([
  ['praxis_list_opportunities', read],
  ['praxis_get_feed_status', read],
  ['praxis_upsert_opportunities', write],
  ['praxis_collect_openings', write],
  ...applicationToolScopes,
  ...watchdogToolScopes,
  [archiveToolName, documentWrite],
  [textToolName, documentWrite],
  [listToolName, documentWrite],
]);
export const epoch = (env: PolicyEnvironment) => env.PRAXIS_OAUTH_GRANT_EPOCH || 'praxis-registration-v1';
export const oauthJSON = (error: string, status = 400) => Response.json({ error }, {
  status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
});
export const validClientId = (value: unknown): value is string => typeof value === 'string' &&
  (metadataRedirects.has(value) || /^[A-Za-z0-9_-]{1,128}$/.test(value));
export const one = (params: URLSearchParams, key: string) => params.getAll(key).length === 1 ? params.get(key) : null;

export function validRedirect(clientId: unknown, redirect: unknown, env: PolicyEnvironment) {
  if (!validClientId(clientId)) return false;
  const metadataRedirect = metadataRedirects.get(clientId);
  if (metadataRedirect) return redirect === metadataRedirect;
  return knownRedirect(redirect) &&
    (redirect !== localClientRedirect || env.PRAXIS_MCP_LOOPBACK_CLIENT === 'true');
}

export async function boundedText(request: Request, max: number) {
  if (!request.body || Number(request.headers.get('Content-Length')) > max) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal:true });
  let body = '', bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) { void reader.cancel().catch(() => {}); return null; }
      body += decoder.decode(value, { stream:true });
    }
    return body + decoder.decode();
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function boundedForm(request: Request, max: number) {
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) return null;
  const body = await boundedText(request, max);
  if (body === null) return null;
  const form = new URLSearchParams(body);
  return new Set(form.keys()).size === [...form.keys()].length ? form : null;
}

export function registrationPolicy({ clientMetadata: client }: ClientRegistrationCallbackOptions): ClientRegistrationCallbackResult | undefined {
  const redirects = client.redirect_uris;
  if (!Array.isArray(redirects) || redirects.length !== 1 || !knownRedirect(redirects[0])) {
    return { code: 'invalid_redirect_uri', description: 'The callback must match a Praxis configured client redirect.' };
  }
  if (redirects[0] === localClientRedirect && client.token_endpoint_auth_method !== 'none') {
    return { code:'invalid_client_metadata', description:'The loopback client uses PKCE without a static secret.' };
  }
  const grants = client.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || !grants.includes('authorization_code') ||
      grants.some(value => !['authorization_code', 'refresh_token'].includes(value)))) {
    return { code: 'invalid_client_metadata' };
  }
}

export function bearerChallenge(scope: string, error?: string) {
  const challenge = 'Bearer resource_metadata="' + metadata + '", scope="' + scope + '"';
  if (error === 'insufficient_scope') {
    return challenge + ', error="insufficient_scope", error_description="Authorize the requested Praxis permission to use this tool."';
  }
  if (error === 'invalid_token') {
    return challenge + ', error="invalid_token", error_description="The Praxis access token is invalid or expired."';
  }
  return challenge;
}

