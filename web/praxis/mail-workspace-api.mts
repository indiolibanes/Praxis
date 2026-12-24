import type { Gateway, MailEnvironment, MailIdentity } from './mail-api.mjs';

type Box = Awaited<ReturnType<typeof openMailbox>>;
type Query = Parameters<typeof folderQuery>[1];
type GatewayReply = { error?: string; verified?: unknown; sentCopy?: unknown };
type ReadAction = 'flags' | 'list-folders' | 'list-messages' | 'search-messages' | 'update-messages' | 'get-message' | 'inline-image' | 'attachment';

import { inlineImageTypes, maxSendRequestBytes } from '../../src/domain/mail-attachments';
import { feedJson } from '../../src/domain/feed-http';
import {
  configuredMailboxLimit, folderQuery, mailboxInput, mailboxLabel, missingMessage, providerUnavailable, readMailJson, sendAction,
  validMailboxId, WebmailError, workspaceMailWrite,
} from '../../src/domain/webmail-contract';
import { mailGateway, requestMailGateway } from './mail-api.mjs';
import {
  addMailbox, findMailbox, listMailboxes, mailKey, openMailbox, recordSend, removeMailbox, renameMailbox, reserveSend,
} from './mail-accounts.mjs';

const routePattern = /^accounts\/([^/]+)(?:\/(folders|send|messages)(?:\/([1-9]\d{0,9})(?:\/(attachments|images)\/(\d{1,2}))?)?)?$/;
const providerErrors = {
  mail_server_invalid:400, mail_invalid:400, mail_credentials:422, mail_folder_changed:409,
  mail_send_rejected:502, mail_send_uncertain:502, mail_server_unavailable:502,
  mail_action_failed:502, mail_pin_unsupported:422, mail_delete_unsupported:422,
  not_found:404, rate_limited:429,
};

// A binding can ignore cancellation, even after returning the response headers.
// Keep the original signal alive and bound both waits to the same deadline.
async function withinDeadline<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort: () => void;
  const expired = new Promise<never>((_,reject) => {
    abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort',abort,{once:true});
  });
  try {
    return await Promise.race([expired,pending]);
  } finally {
    signal.removeEventListener('abort',abort!);
  }
}

type ProviderArgs = [gateway: Gateway, env: MailEnvironment, fetcher: typeof fetch, account: string];
function provider(...args: [...ProviderArgs, action: 'verify', box: Box]): Promise<GatewayReply>;
function provider(...args: [...ProviderArgs, action: 'send' | 'send-rich' | 'send-v2', box: Box,
  query: { confirmed: true; requestId: string; to: string; subject: string; text: string }]): Promise<GatewayReply>;
function provider(...args: [...ProviderArgs, action: ReadAction, box: Box, query: object]): Promise<GatewayReply | Response>;
async function provider(gateway: Gateway, env: MailEnvironment, fetcher: typeof fetch, account: string,
  action: 'verify' | 'send' | 'send-rich' | 'send-v2' | ReadAction, box: Box, query: object = {}) {
  const rich = action === 'send-rich' || action === 'send-v2';
  const sending = action === 'send' || rich;
  const unavailable = () => sending ? new WebmailError('mail_send_uncertain',502) : providerUnavailable();
  const signal = AbortSignal.timeout(sending ? 35000 : 15500);
  let response;
  try {
    response = await withinDeadline(requestMailGateway(gateway,{
      method:'POST',redirect:'error',signal,
      headers:{Authorization:'Bearer ' + env.PRAXIS_MAIL_GATEWAY_TOKEN,'Content-Type':'application/json',
        ...(rich ? {'X-Praxis-Mail-Mode':'rich'} : {})},
      body:JSON.stringify({mode:'workspace',account,action,box,query}),
    },fetcher),signal);
  } catch {
    throw unavailable();
  }
  if ((action === 'attachment' || action === 'inline-image') && response.ok) {
    const disposition = response.headers.get('Content-Disposition');
    const type = response.headers.get('Content-Type');
    const safe = action === 'attachment'
      ? type === 'application/octet-stream' && /^attachment; filename\*=UTF-8''[\w.%!#$&+^_`|~-]+$/.test(disposition || '')
      : inlineImageTypes.has(type!) && disposition === 'inline';
    if (response.body && safe) {
      return new Response(response.body,{headers:{
        'Content-Type':type!, 'Content-Disposition':disposition!, 'Content-Security-Policy':"default-src 'none'; sandbox",
        'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin',
      }});
    }
    await response.body?.cancel();
    throw unavailable();
  }
  let value: GatewayReply;
  try {
    value = await withinDeadline(readMailJson<GatewayReply>(response,800 * 1024),signal);
  } catch {
    throw unavailable();
  }
  if (!response.ok) {
    if (rich && response.status === 400 && value?.error === 'invalid_input')
      throw new WebmailError('mail_rich_unavailable',503);
    // A gateway published before these actions rejects them as unknown input.
    if ((action === 'search-messages' || action === 'update-messages') && response.status === 400 && value?.error === 'invalid_input')
      throw new WebmailError('mail_update_required',503);
    if (Object.hasOwn(providerErrors,value?.error!)) throw new WebmailError(value.error!,providerErrors[value.error as keyof typeof providerErrors]);
    throw unavailable();
  }
  return value;
}

export async function workspaceMailApi(request: Request, env: MailEnvironment, identity: MailIdentity | null, path: string, fetcher = fetch) {
  if (!identity?.account || !['owner','member'].includes(identity.role)) return feedJson({error:'account_required'},403);
  const gateway = mailGateway(env,'PRAXIS_WEBMAIL_ENABLED');
  const db = env.PRAXIS_DB;
  const keyPromise = mailKey(env.PRAXIS_WEBMAIL_KEY);
  if (!gateway || !db || !keyPromise) return feedJson({error:'mail_unavailable'},503);
  if (request.method !== 'GET' && (!workspaceMailWrite(request.method,path) ||
      request.headers.get('Origin') !== new URL(request.url).origin)) return feedJson({error:'method_not_allowed'},405);
  const { account } = identity;
  try {
    const key = await keyPromise;
    if (path === 'accounts') {
      const maxMailboxes = configuredMailboxLimit(env.PRAXIS_WEBMAIL_MAX_ACCOUNTS);
      const items = await listMailboxes(db,account);
      if (request.method === 'GET') return feedJson({items,limit:maxMailboxes});
      const box = mailboxInput(await readMailJson<Parameters<typeof mailboxInput>[0]>(request));
      if (items.some(item => item.email.toLowerCase() === box.email.toLowerCase())) throw new WebmailError('mail_duplicate',409);
      if (items.length >= maxMailboxes) throw new WebmailError('mail_limit',409);
      const verify = await provider(gateway,env,fetcher,account,'verify',box);
      if (verify?.verified !== true) throw providerUnavailable();
      return feedJson(await addMailbox(db,key,account,box,maxMailboxes),201);
    }
    const route = routePattern.exec(path);
    if (!route || !validMailboxId(route[1])) throw missingMessage();
    const [, id, section, uid, media, index] = route as RegExpExecArray & { 1: string };
    if ((section !== 'messages' && uid) || (!section && !['DELETE','PUT'].includes(request.method))) throw missingMessage();
    if (!section && request.method === 'DELETE') {
      if (!await removeMailbox(db,account,id)) throw missingMessage();
      return feedJson({removed:true});
    }
    const row = await findMailbox(db,account,id);
    if (!section && request.method === 'PUT') {
      if (!row) throw missingMessage();
      const input = await readMailJson<{ label?: unknown }>(request) ?? {};
      const renamed = await renameMailbox(db,account,id,mailboxLabel(input.label,row.email));
      if (!renamed) throw missingMessage();
      return feedJson(renamed);
    }
    if (!row || !section) throw missingMessage();
    const box = await openMailbox(key,account,row);
    const params = new URL(request.url).searchParams;
    const routeQuery: Query = {folder:params.get('folder'),validity:params.get('validity'),before:params.get('before'),uid,index};
    if (section === 'send' && request.method === 'POST') {
      const input = await readMailJson<Query>(request,maxSendRequestBytes);
      const action = sendAction(input as Parameters<typeof sendAction>[0]);
      const draft = folderQuery(action,input);
      if (!await reserveSend(db,account,id,draft.requestId)) throw new WebmailError('mail_send_conflict',409);
      try {
        const result = await provider(gateway,env,fetcher,account,action,box,draft);
        if (typeof result?.sentCopy !== 'boolean') throw new WebmailError('mail_send_uncertain',502);
        await recordSend(db,account,id,draft.requestId,'sent');
        return feedJson(result,201);
      } catch (error) {
        const definitive = ['mail_invalid','mail_send_rejected','mail_server_invalid','mail_rich_unavailable','rate_limited'].includes((error as Error).message);
        await recordSend(db,account,id,draft.requestId,definitive ? 'rejected' : 'uncertain');
        if (error instanceof WebmailError && ['mail_rich_unavailable','rate_limited','mail_invalid'].includes(error.message)) throw error;
        throw definitive ? new WebmailError('mail_send_rejected',502) : new WebmailError('mail_send_uncertain',502);
      }
    }
    let action: ReadAction | undefined;
    if (section === 'folders' && !uid && request.method === 'GET') action = 'list-folders';
    if (section === 'messages') {
      if (request.method === 'PUT' && !uid) {
        const input = await readMailJson<Query>(request) ?? {};
        Object.assign(routeQuery,{uids:input.uids, operation:input.operation, destination:input.destination});
        action = 'update-messages';
      } else if (request.method === 'PUT' && uid && !media) {
        const { read } = await readMailJson<{ read?: unknown }>(request) ?? {};
        routeQuery.read = read;
        action = 'flags';
      } else if (request.method === 'GET') {
        if (!uid && params.has('q')) routeQuery.q = params.get('q');
        action = media === 'images' ? 'inline-image' : media === 'attachments' ? 'attachment' : uid ? 'get-message'
          : params.has('q') ? 'search-messages' : 'list-messages';
      }
    }
    if (!action) throw missingMessage();
    const result = await provider(gateway,env,fetcher,account,action,box,folderQuery(action,routeQuery));
    return result instanceof Response ? result : feedJson(result);
  } catch (error) {
    if (error instanceof WebmailError) return feedJson({error:error.message},error.status);
    return feedJson({error:'mail_unavailable'},503);
  }
}
