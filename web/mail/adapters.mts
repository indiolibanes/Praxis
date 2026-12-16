import { ImapFlow } from 'imapflow';
import { convert } from 'html-to-text';
import { scanPageSize } from '../../src/domain/watchdog/mail-contract';
import { mailEvidence } from '../../src/domain/watchdog/recognition';
import { scanImap } from './watchdog-scan.mjs';
import { bodyLimit, pageSize } from './config.mjs';

import type { Address, Part, Row, Client, Options } from 'imapflow';
import type { Connection, mailRequest } from './config.mjs';

type Bytes = { length: number; subarray(start: number, end: number): Bytes; toString(encoding: 'utf8'): string };
declare const Buffer: { concat(chunks: Uint8Array[]): Bytes };
type Query = Exclude<ReturnType<typeof mailRequest>, {action:'accounts'}> & { before?: string | null };
type Session = {
  apiUrl: string; primaryAccounts?: Record<string,string>;
  accounts?: Record<string,{accountCapabilities?: Record<string,unknown>}>;
};
type Body = { partId: string; type: string };
type Email = {
  id: string; from?: Address[] | null; to?: Address[] | null; subject?: string; receivedAt?: string;
  keywords?: Record<string,boolean>; hasAttachment?: boolean; preview?: string; messageId?: string[] | null;
  mailboxIds?: Record<string,boolean>; textBody?: Body[]; htmlBody?: Body[];
  bodyValues?: Record<string,{value: string; isTruncated?: boolean}>;
};
type Results = {
  'Mailbox/get': { list: { id: string; name?: string; role?: string | null; unreadEmails?: number }[] };
  'Email/query': { ids: string[]; position: number; total: number };
  'Email/get': { list: Email[] };
};
type Method = keyof Results;
type Arguments = {
  'Mailbox/get': { properties: string[] };
  'Email/query': {
    filter: { inMailbox: string; after?: string; before?: string };
    sort: { property: string; isAscending: boolean }[];
    limit: number; position?: number; calculateTotal?: boolean; anchor?: string; anchorOffset?: number;
  };
  'Email/get': {
    properties: string[]; bodyProperties?: string[]; fetchTextBodyValues?: boolean;
    fetchHTMLBodyValues?: boolean; maxBodyValueBytes?: number;
  } & ({ ids: string[] } | { '#ids': { resultOf: string; name: 'Email/query'; path: '/ids' } });
};
type Call = { [K in Method]: [K, Arguments[K] & {accountId: string}, string] }[Method];
type MethodResponse = [string, {accountId?: string; type?: string}, string];

const core = 'urn:ietf:params:jmap:core';
const mail = 'urn:ietf:params:jmap:mail';
const fields = ['id', 'from', 'to', 'subject', 'receivedAt', 'keywords', 'hasAttachment', 'preview'];
const clip = (value: unknown, length = 300) => typeof value === 'string' ? value.slice(0, length) : '';
const stamp = (value: unknown) => typeof value === 'string' || value instanceof Date ? clip(new Date(value).toJSON(), 32) : '';
const addresses = (list?: Address[] | null) => (list || []).slice(0, 12).map(({ name, address, email }) => ({
  name:clip(name, 160), address:clip(address ?? email, 254),
}));
const plainHtml = (input: string) => convert(input, {
  wordwrap:false, limits:{maxInputLength:bodyLimit},
  selectors:[{selector:'img',format:'skip'},{selector:'a',options:{ignoreHref:true}},{selector:'style',format:'skip'}],
}).slice(0, bodyLimit);

function jmapSummary(row: Email) {
  return { id:row.id, from:addresses(row.from), to:addresses(row.to), subject:clip(row.subject),
    date:stamp(row.receivedAt), unread:!row.keywords?.$seen, attachments:Boolean(row.hasAttachment), preview:clip(row.preview, 300) };
}

async function boundedJson<T>(response: Response, maximum = 2 * 1024 * 1024) {
  if (!response.ok || !response.body) throw new Error('Mail provider request failed');
  const parts = [];
  let size = 0;
  for await (const bytes of response.body) {
    size += bytes.byteLength;
    if (size > maximum) throw new Error('Mail provider response too large');
    parts.push(bytes);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8')) as T;
}

const messageFields = [...fields,'messageId','mailboxIds','textBody','htmlBody','bodyValues'];
function jmapText(row: Email, limit: number) {
  const parts = [row.textBody, row.htmlBody].flatMap(parts => parts || []).slice(0,12).map(part => ({
    type:part.type, ...row.bodyValues?.[part.partId],
  }));
  const textParts = parts.filter(part => part.type === 'text/plain' && part.value);
  const chosen = textParts.length ? textParts : parts.filter(part => part.type === 'text/html' && part.value).slice(0,1);
  const text = chosen.map(part => part.type === 'text/html' ? plainHtml(part.value!) : clip(part.value,limit)).join('\n\n');
  return {...jmapSummary(row),messageId:row.messageId?.[0],text:clip(text,limit),
    truncated:text.length > limit || chosen.some(part => part.isTruncated)};
}

export async function readJmap(box: Extract<Connection,{protocol:"jmap"}>, request: Query, fetcher = fetch) {
  const headers = { Authorization:'Bearer ' + box.secret, Accept:'application/json' };
  const options = {headers, redirect:'error' as const, signal:AbortSignal.timeout(12_000)};
  const session = await boundedJson<Session>(await fetcher(box.sessionUrl, options));
  const accountId = session.primaryAccounts?.[mail];
  const api = new URL(session.apiUrl);
  if (api.origin !== (box.apiOrigin ?? new URL(box.sessionUrl).origin) || api.username || api.password || !accountId
      || !session.accounts?.[accountId]?.accountCapabilities?.[mail]) throw new Error('Invalid JMAP session');
  async function methods(methodCalls: Call[]) {
    const response = await boundedJson<{methodResponses: MethodResponse[]}>(await fetcher(api.href, {
      ...options, method:'POST', headers:{...headers,'Content-Type':'application/json'},
      body:JSON.stringify({using:[core,mail], methodCalls}),
    }));
    if (!Array.isArray(response.methodResponses)) throw new Error('Invalid JMAP response');
    return response.methodResponses;
  }
  function reply<K extends Method>(responses: MethodResponse[], name: K, callId: string) {
    const result = responses.find(item => item[0] === name && item[2] === callId)?.[1];
    if (!result || result.accountId !== accountId) throw new Error('JMAP method failed');
    return result as Results[K];
  }
  if (request.action === 'watchdog-scan') {
    const mailbox = reply(await methods([['Mailbox/get',{accountId,properties:['id','role']},'f']]),'Mailbox/get','f')
      .list.find(row => row.role === 'inbox');
    if (!mailbox) throw new Error('No JMAP inbox');
    const prior = request.cursor?.protocol === 'jmap' ? request.cursor : null;
    // Keep messages sharing the checkpoint second in the query and resume with the stable ID anchor.
    const from = prior ? new Date(Date.parse(prior.at)-1000).toISOString() : request.since;
    async function page(anchor?: string) {
      const query = {accountId:accountId!,filter:{inMailbox:mailbox!.id,after:from,...(request.before ? {before:request.before} : {})},
        sort:[{property:'receivedAt',isAscending:true}],limit:scanPageSize,
        ...(anchor ? {anchor,anchorOffset:1} : {})};
      return methods([
        ['Email/query',query,'q'],
        ['Email/get',{accountId:accountId!,'#ids':{resultOf:'q',name:'Email/query',path:'/ids'},properties:messageFields,
          bodyProperties:['partId','type'],fetchTextBodyValues:true,fetchHTMLBodyValues:true,maxBodyValueBytes:8000},'m'],
      ]);
    }
    let response = await page(prior?.anchor);
    if (response.some(item => item[0] === 'error' && item[2] === 'q' && item[1]?.type === 'anchorNotFound')) response = await page();
    const {ids} = reply(response,'Email/query','q');
    const items = new Map(reply(response,'Email/get','m').list.map(item => [item.id,item]));
    const entries = [];
    let cursor = prior;
    for (const id of ids) {
      const row = items.get(id);
      const message = row && jmapText(row,8000);
      if (!message?.date || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) continue;
      cursor = {protocol:'jmap',at:message.date,anchor:id};
      const evidence = await mailEvidence(message);
      if (evidence) entries.push(evidence);
    }
    if (ids.length && (!cursor || cursor.anchor === prior?.anchor)) throw new Error('JMAP scan did not advance');
    return {entries,cursor,more:ids.length >= scanPageSize};
  }
  if (request.action === 'folders') {
    const rows = reply(await methods([['Mailbox/get',{accountId, properties:['id','name','role','unreadEmails']},'f']]), 'Mailbox/get','f').list;
    return {items:rows.slice(0,200).map(row => ({ id:row.id, name:clip(row.name), role:clip(row.role,30), unread:row.unreadEmails }))};
  }
  if (request.action === 'messages') {
    const responses = await methods([
      ['Email/query',{accountId, filter:{inMailbox:request.folder}, sort:[{property:'receivedAt',isAscending:false}],
        position:request.offset, limit:pageSize, calculateTotal:true},'q'],
      ['Email/get',{accountId, '#ids':{resultOf:'q', name:'Email/query', path:'/ids'}, properties:fields},'m'],
    ]);
    const result = reply(responses,'Email/query','q');
    const byId = new Map(reply(responses,'Email/get','m').list.map(row => [row.id, row]));
    const items = (result.ids.map(id => byId.get(id)).filter(Boolean) as Email[]).slice(0,pageSize).map(jmapSummary);
    return {items, next:result.ids.length && result.position + result.ids.length < result.total
      ? result.position + result.ids.length : null};
  }
  const responses = await methods([['Email/get',{
    accountId, ids:[request.id], properties:messageFields,
    bodyProperties:['partId','type'], fetchTextBodyValues:true, fetchHTMLBodyValues:true, maxBodyValueBytes:bodyLimit,
  },'m']]);
  const row = reply(responses,'Email/get','m').list.find(item => item.id === request.id);
  if (!row || !Object.hasOwn(row.mailboxIds || {}, request.folder) || row.mailboxIds![request.folder] !== true) return {item:null};
  return {item:jmapText(row,bodyLimit)};
}

function imapSummary(row: Row, validity: string) {
  return { id:validity + '.' + row.uid, from:addresses(row.envelope?.from), to:addresses(row.envelope?.to),
    subject:clip(row.envelope?.subject), date:stamp(row.internalDate || row.envelope?.date),
    unread:!row.flags?.has('\\Seen') };
}

function partsOf(part?: Part): Part[] {
  if (!part || part.disposition?.toLowerCase() === 'attachment') return [];
  if (part.childNodes?.length) return part.childNodes.flatMap(partsOf);
  return ['text/plain','text/html'].includes(part.type) ? [part] : [];
}

export async function imapText(client: Pick<Client,'fetchOne'|'download'>,uid: number,validity: string,limit: number) {
  const row = await client.fetchOne(uid,{uid:true,envelope:true,flags:true,internalDate:true,bodyStructure:true},{uid:true});
  if (!row) return null;
  const parts = partsOf(row.bodyStructure);
  const part = parts.find(node => node.type === 'text/plain') ?? parts[0];
  let text = '';
  let truncated = false;
  if (part) {
    const { meta,content } = await client.download(uid,part.part || '1',{uid:true,maxBytes:limit+1});
    if (content) {
      const chunks = [];
      for await (const chunk of content) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      truncated = bytes.length > limit;
      const decoded = bytes.subarray(0,limit).toString('utf8');
      text = (meta?.contentType || part.type).toLowerCase().startsWith('text/html') ? plainHtml(decoded) : decoded;
    }
  }
  return {...imapSummary(row,validity),messageId:row.envelope?.messageId,text,truncated};
}

export async function readImap(box: Extract<Connection,{protocol:"imap"}>, request: Query, createClient: (options: Options) => Client = options => new ImapFlow(options)) {
  const client = createClient({
    host:box.host, port:993, secure:true, tls:{rejectUnauthorized:true},
    auth:{user:box.user, [box.oauth ? 'accessToken' : 'pass']:box.secret},
    logger:false, disableAutoIdle:true, connectionTimeout:8000, greetingTimeout:8000, socketTimeout:12000,
  });
  client.on('error', () => {});
  const timeout = setTimeout(() => client.close(), 13_000);
  try {
    await client.connect();
    if (request.action === 'folders') {
      const rows = await client.list();
      return {items:rows.filter(row => !row.flags.has('\\Noselect')).slice(0,200).map(row => ({
        id:row.path, name:clip(row.path), role:row.path.toUpperCase() === 'INBOX' ? 'inbox' : clip(row.specialUse?.slice(1).toLowerCase(),30),
      }))};
    }
    const folder = await client.mailboxOpen(request.action === 'watchdog-scan' ? 'INBOX' : request.folder, {readOnly:true});
    if (request.action === 'watchdog-scan') return await scanImap(client,folder,request,
      (uid,validity) => imapText(client,uid,validity,8000));
    const validity = String(folder.uidValidity);
    const summary = {uid:true, envelope:true, flags:true, internalDate:true} as const;
    if (request.action === 'messages') {
      const last = folder.exists - request.offset;
      if (last < 1) return {items:[], next:null};
      const first = Math.max(1,last - pageSize + 1);
      const rows = await client.fetchAll(first + ':' + last, summary);
      return {items:rows.reverse().map(row => imapSummary(row,validity)), next:first > 1 ? request.offset + pageSize : null};
    }
    const possible = /^(\d+)\.(\d{1,10})$/.exec(request.id);
    if (!possible || possible[1] !== validity || Number(possible[2]) < 1 || Number(possible[2]) > 0xffffffff) return {item:null};
    const uid = Number(possible[2]);
    return {item:await imapText(client,uid,validity,bodyLimit)};
  } finally {
    clearTimeout(timeout);
    client.close();
  }
}
