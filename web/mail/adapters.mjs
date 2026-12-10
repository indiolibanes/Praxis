import { ImapFlow } from 'imapflow';
import { convert } from 'html-to-text';
import { bodyLimit, pageSize } from './config.mjs';

const core = 'urn:ietf:params:jmap:core';
const mail = 'urn:ietf:params:jmap:mail';
const fields = ['id', 'from', 'to', 'subject', 'receivedAt', 'keywords', 'hasAttachment', 'preview'];
const clip = (value, length = 300) => typeof value === 'string' ? value.slice(0, length) : '';
const stamp = value => typeof value === 'string' || value instanceof Date ? clip(new Date(value).toJSON(), 32) : '';
const addresses = list => (list || []).slice(0, 12).map(({ name, address, email }) => ({
  name:clip(name, 160), address:clip(address ?? email, 254),
}));
const plainHtml = input => convert(input, {
  wordwrap:false, limits:{maxInputLength:bodyLimit},
  selectors:[{selector:'img',format:'skip'},{selector:'a',options:{ignoreHref:true}},{selector:'style',format:'skip'}],
}).slice(0, bodyLimit);

function jmapSummary(row) {
  return { id:row.id, from:addresses(row.from), to:addresses(row.to), subject:clip(row.subject),
    date:stamp(row.receivedAt), unread:!row.keywords?.$seen, attachments:Boolean(row.hasAttachment), preview:clip(row.preview, 300) };
}

async function boundedJson(response, maximum = 2 * 1024 * 1024) {
  if (!response.ok || !response.body) throw new Error('Mail provider request failed');
  const parts = [];
  let size = 0;
  for await (const bytes of response.body) {
    size += bytes.byteLength;
    if (size > maximum) throw new Error('Mail provider response too large');
    parts.push(bytes);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

export async function readJmap(box, request, fetcher = fetch) {
  const headers = { Authorization:'Bearer ' + box.secret, Accept:'application/json' };
  const options = {headers, redirect:'error', signal:AbortSignal.timeout(12_000)};
  const session = await boundedJson(await fetcher(box.sessionUrl, options));
  const accountId = session.primaryAccounts?.[mail];
  const api = new URL(session.apiUrl);
  if (api.origin !== (box.apiOrigin ?? new URL(box.sessionUrl).origin) || api.username || api.password || !accountId
      || !session.accounts?.[accountId]?.accountCapabilities?.[mail]) throw new Error('Invalid JMAP session');
  async function methods(methodCalls) {
    const response = await boundedJson(await fetcher(api.href, {
      ...options, method:'POST', headers:{...headers,'Content-Type':'application/json'},
      body:JSON.stringify({using:[core,mail], methodCalls}),
    }));
    if (!Array.isArray(response.methodResponses)) throw new Error('Invalid JMAP response');
    return response.methodResponses;
  }
  function reply(responses, name, callId) {
    const result = responses.find(item => item[0] === name && item[2] === callId)?.[1];
    if (!result || result.accountId !== accountId) throw new Error('JMAP method failed');
    return result;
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
    const items = result.ids.map(id => byId.get(id)).filter(Boolean).slice(0,pageSize).map(jmapSummary);
    return {items, next:result.ids.length && result.position + result.ids.length < result.total
      ? result.position + result.ids.length : null};
  }
  const responses = await methods([['Email/get',{
    accountId, ids:[request.id], properties:[...fields,'mailboxIds','textBody','htmlBody','bodyValues'],
    bodyProperties:['partId','type'], fetchTextBodyValues:true, fetchHTMLBodyValues:true, maxBodyValueBytes:bodyLimit,
  },'m']]);
  const row = reply(responses,'Email/get','m').list.find(item => item.id === request.id);
  if (!row || !Object.hasOwn(row.mailboxIds || {}, request.folder) || row.mailboxIds[request.folder] !== true) return {item:null};
  const parts = [row.textBody, row.htmlBody].flatMap(parts => parts || []).slice(0,12).map(part => ({
    type:part.type, ...row.bodyValues?.[part.partId],
  }));
  const textParts = parts.filter(part => part.type === 'text/plain' && part.value);
  const chosen = textParts.length ? textParts : parts.filter(part => part.type === 'text/html' && part.value).slice(0,1);
  const text = chosen.map(part => part.type === 'text/html' ? plainHtml(part.value) : clip(part.value,bodyLimit)).join('\n\n');
  return {item:{...jmapSummary(row), text:clip(text,bodyLimit), truncated:text.length > bodyLimit || chosen.some(part => part.isTruncated)}};
}

function imapSummary(row, validity) {
  return { id:validity + '.' + row.uid, from:addresses(row.envelope?.from), to:addresses(row.envelope?.to),
    subject:clip(row.envelope?.subject), date:stamp(row.internalDate || row.envelope?.date),
    unread:!row.flags?.has('\\Seen') };
}

function partsOf(part) {
  if (!part || part.disposition?.toLowerCase() === 'attachment') return [];
  if (part.childNodes?.length) return part.childNodes.flatMap(partsOf);
  return ['text/plain','text/html'].includes(part.type) ? [part] : [];
}

export async function readImap(box, request, createClient = options => new ImapFlow(options)) {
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
    const folder = await client.mailboxOpen(request.folder, {readOnly:true});
    const validity = String(folder.uidValidity);
    const summary = {uid:true, envelope:true, flags:true, internalDate:true};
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
    const row = await client.fetchOne(uid,{...summary,bodyStructure:true},{uid:true});
    if (!row) return {item:null};
    const parts = partsOf(row.bodyStructure);
    const part = parts.find(node => node.type === 'text/plain') ?? parts[0];
    let text = '';
    let truncated = false;
    if (part) {
      const { meta, content } = await client.download(uid,part.part || '1',{uid:true,maxBytes:bodyLimit + 1});
      if (content) {
        const chunks = [];
        for await (const chunk of content) chunks.push(chunk);
        // ImapFlow yields decoded UTF-8 for inline text.
        const bytes = Buffer.concat(chunks);
        truncated = bytes.length > bodyLimit;
        const decoded = bytes.subarray(0,bodyLimit).toString('utf8');
        text = (meta?.contentType || part.type).toLowerCase().startsWith('text/html') ? plainHtml(decoded) : decoded;
      }
    }
    return {item:{...imapSummary(row,validity), text, truncated}};
  } finally {
    clearTimeout(timeout);
    client.close();
  }
}
