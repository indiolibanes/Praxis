import { timingSafeEqual } from 'node:crypto';
import { maxSendRequestBytes } from '../../src/domain/mail-attachments';
import { mailRequest, mailboxLimit } from './config.mjs';
import { readImap, readJmap } from './adapters.mjs';
import { createWorkspaceMail, type WorkspaceQueries } from './workspace.mjs';
import { folderQuery, mailboxInput, readMailJson, webmailActions, WebmailError } from '../../src/domain/webmail-contract';

import type { Connection, readMailConfig } from './config.mjs';

declare const Buffer: { from(value: string): Uint8Array };
type Config = ReturnType<typeof readMailConfig>;
type MailQuery = ReturnType<typeof mailRequest>;
type ProviderQuery = Exclude<MailQuery, { action: 'accounts' }>;
type SelectedReader = (box: Connection, query: ProviderQuery) => Promise<object & { item?: unknown }>;
type WorkspaceQuery = ReturnType<typeof workspaceRequest>;
type WorkspaceInput = {
  mode: 'workspace';
  account: string;
  action: string;
  box: { email: unknown; provider: string; settings: Omit<Parameters<typeof mailboxInput>[0], 'provider' | 'email' | 'label'> };
  query: Parameters<typeof folderQuery>[1] & { search?: unknown };
};
type Input = WorkspaceInput | (Parameters<typeof mailRequest>[0] & { mode?: undefined });

const headers = { 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff' };
const reply = (status: number, value: object) => Response.json(value,{status,headers});

// The action allowlist and folderQuery validate the matching payload before dispatch.
function workspaceRequest(input: WorkspaceInput) {
  if (!/^acct_[\w-]{1,120}$/.test(input.account || '') || !webmailActions.has(input.action)) throw new TypeError();
  const { email, provider, settings } = input.box;
  // Pages sends the validated search field, not the original URL parameter q.
  const query = input.action === 'search-messages' && input.query.q === undefined
    ? { ...input.query, q:input.query.search } : input.query;
  return {
    account:input.account, action:input.action as keyof WorkspaceQueries,
    box:mailboxInput({ ...settings,email,provider,label:'' }),
    query:folderQuery(input.action,query) as WorkspaceQueries[keyof WorkspaceQueries],
  };
}

export function createMailGateway(config: Config, adapters = { imap:readImap, jmap:readJmap }, workspace = createWorkspaceMail()) {
  const expected = Buffer.from('Bearer ' + config.token);
  const running = new Map<string, number>();
  let total = 0;
  let richRequests = 0;
  return async function route(request: Request) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/v1/mail') return reply(404,{error:'not_found'});
    const authorization = Buffer.from(request.headers.get('Authorization') || '');
    if (authorization.length !== expected.length || !timingSafeEqual(authorization,expected)) {
      return reply(401,{error:'authentication_required'});
    }
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
      return reply(415,{error:'invalid_input'});
    }
    const rich = request.headers.get('X-Praxis-Mail-Mode') === 'rich';
    if (!rich) return dispatch(request, false);
    if (richRequests >= 2) return reply(429,{error:'rate_limited'});
    richRequests++;
    try {
      return await dispatch(request, true);
    } finally {
      richRequests--;
    }
  };

  async function dispatch(request: Request, rich: boolean) {
    let query: WorkspaceQuery | MailQuery, isWorkspace: boolean;
    try {
      const input = await readMailJson<Input>(request, rich ? maxSendRequestBytes : undefined);
      if ((input?.action === 'send-rich' || input?.action === 'send-v2') !== rich) return reply(400,{error:'invalid_input'});
      isWorkspace = input?.mode === 'workspace';
      query = isWorkspace ? workspaceRequest(input as WorkspaceInput) : mailRequest(input);
    } catch { return reply(400,{error:'invalid_input'}); }
    const allowed = isWorkspace ? [] : config.accounts.get(query.account) || [];
    if (query.action === 'accounts') {
      return reply(200,{items:allowed.map(({id,address,protocol}) => ({id,address,protocol})),limit:mailboxLimit});
    }
    // The same mode selects both the validator and the mailbox source.
    // TypeScript does not correlate the separate query and box unions.
    const box = isWorkspace ? (query as WorkspaceQuery).box
      : allowed.find(item => item.id === (query as MailQuery).connection);
    if (!box) return reply(404,{error:'not_found'});
    const count = running.get(query.account) || 0;
    if (count >= 6 || total >= 24) return reply(429,{error:'rate_limited'});
    running.set(query.account,count + 1);
    total++;
    try {
      if (isWorkspace) {
        const result = await workspace((query as WorkspaceQuery).action,box as WorkspaceQuery['box'],(query as WorkspaceQuery).query);
        if (result instanceof Response) {
          const attachmentHeaders = new Headers(result.headers);
          for (const [name,value] of Object.entries(headers)) attachmentHeaders.set(name,value);
          return new Response(result.body,{status:result.status,headers:attachmentHeaders});
        }
        return reply(200,result);
      }
      // The protocol selects the matching reader. Account listings have already returned above.
      const result = await (adapters[(box as Connection).protocol] as SelectedReader)(box as Connection,query as ProviderQuery);
      if (query.action === 'message' && !result.item) return reply(404,{error:'not_found'});
      return reply(200,result);
    } catch (error) {
      if (error instanceof WebmailError) return reply(error.status,{error:error.message});
      return reply(502,{error:'mail_provider_unavailable'});
    } finally {
      const remaining = running.get(query.account)! - 1;
      if (remaining) running.set(query.account,remaining);
      else running.delete(query.account);
      total--;
    }
  }
}
