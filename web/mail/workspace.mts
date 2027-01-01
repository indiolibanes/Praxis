import { imapText } from './adapters.mjs';
import { scanImap } from './watchdog-scan.mjs';
import { lookup } from 'node:dns/promises';
import { ImapFlow } from 'imapflow';
import { convert } from 'html-to-text';
import ipaddr from 'ipaddr.js';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { bodyLimit, pageSize } from './config.mjs';
import { attachmentName, maxMailFileBytes, rasterImageType } from '../../src/domain/mail-attachments';
import { contentId, mailNodes, maxReceivedHtml, maxRenderedHtml, serializeMail } from '../../src/domain/mail-html';
import { validMailHostname } from '../../src/domain/mail-providers';
import { folderChanged, maxMessageBytes, missingMessage, WebmailError } from '../../src/domain/webmail-contract';

import type { Address, Row, WorkspaceClient, WorkspaceOptions } from 'imapflow';
import type { Attachment } from 'mailparser';
import type { Compiler, Prepared, SmtpOptions, Transport } from 'nodemailer';
import type { mailboxInput, MessageOperation, sendInput } from '../../src/domain/webmail-contract';

declare const Buffer: { from(data: string, encoding: 'base64'): Uint8Array };
type Box = ReturnType<typeof mailboxInput>;
type Settings = Box['settings'];
type Draft = ReturnType<typeof sendInput> & {
  html?: string; attachments?: { name: string; data: string; cid?: string }[];
};
type Page = { folder: string; validity?: string; before?: number };
type Message = { folder: string; validity: string; uid: number; read?: boolean; index?: number };
type Scan = Parameters<typeof scanImap>[2] & { folder: string };
type Search = { folder: string; search: string };
type Update = { folder: string; validity: string; operation: MessageOperation; uids: number[]; destination?: string };
export type WorkspaceQueries = {
  verify: Record<string, never>;
  'list-folders': Record<string, never>;
  'list-messages': Page;
  'search-messages': Search;
  'update-messages': Update;
  'watchdog-scan': Scan;
  'get-message': Message;
  flags: Message & { read: boolean };
  attachment: Message & { index: number };
  'inline-image': Message & { index: number };
  send: Draft;
  'send-rich': Draft;
  'send-v2': Draft;
};
type Action = keyof WorkspaceQueries;
type Failure = { responseCode?: number; code?: string; command?: string; message?: string; authenticationFailed?: boolean };
type Dependencies = {
  pairs?: ReadonlySet<string>; resolve?: (host: string) => Promise<string>; requireImplicitTls?: boolean;
  imap?: (options: WorkspaceOptions) => WorkspaceClient;
  smtp?: (options: SmtpOptions) => Transport;
  compile?: Compiler;
};

const seen = '\\Seen';
const flagged = '\\Flagged';
// A keyword kept by the mail server, so pins follow the person to any computer.
const pinned = '$Pinned';
const searchLimit = 50;
const summaryFields = {uid:true, envelope:true, flags:true, internalDate:true} as const;
// Where each action files a message: the special use first, then a folder by name.
const destinations = {
  archive:{ uses:['\\Archive','\\All'], name:'Archive' },
  spam:{ uses:['\\Junk'], name:'Junk' },
  trash:{ uses:['\\Trash'], name:'Trash' },
} as const;
const defaultPairs = [
  'imap.gmail.com:smtp.gmail.com',
  'imap.purelymail.com:smtp.purelymail.com',
  'imap.fastmail.com:smtp.fastmail.com',
  'imap.mail.me.com:smtp.mail.me.com',
];
// iCloud offers submission only through STARTTLS on port 587.
const startTlsSubmission = 'smtp.mail.me.com';

export function approvedPairs(value = '') {
  const additional = value.split(',').map(pair => pair.trim().toLowerCase()).filter(Boolean);
  if (additional.some(pair => {
    const [imap, smtp, extra] = pair.split(':');
    return extra !== undefined || !validMailHostname(imap) || !validMailHostname(smtp);
  })) throw new Error('Invalid additional mail provider');
  return new Set([...defaultPairs, ...additional]);
}

export async function publicAddress(host: string, resolve = lookup) {
  const addresses = await resolve(host, { all:true });
  if (!addresses.length || addresses.some(({ address }) => ipaddr.parse(address).range() !== 'unicast')) {
    throw new WebmailError('mail_server_invalid',400);
  }
  return (addresses.find(({ family }) => family === 4) ?? addresses[0]!).address;
}

const trim = (value: unknown, length: number) => typeof value === 'string' ? value.slice(0,length) : '';
const addresses = (value?: Address[]) => (value || []).slice(0,20).map(({name,address}) => ({
  name:trim(name,160), address:trim(address,254),
}));
const viewDate = (date: unknown) => date instanceof Date ? date.toJSON() : null;

function summary(row: Row) {
  const envelope = row.envelope ?? {};
  return { uid:row.uid, subject:trim(envelope.subject,300), from:addresses(envelope.from), to:addresses(envelope.to),
    unread:!row.flags?.has(seen), date:viewDate(row.internalDate || envelope.date),
    ...(row.flags?.has(flagged) ? {starred:true} : {}), ...(row.flags?.has(pinned) ? {pinned:true} : {}) };
}

function contentDisposition(name: unknown) {
  const clean = attachmentName(name);
  return "attachment; filename*=UTF-8''" + encodeURIComponent(clean).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16));
}

// Nodemailer labels every socket failure CONN, also one that happens after the message was sent.
const beforeDelivery = /^(Connection timeout|Greeting never received|SMTP (TLS )?connection timed out)$/;
function rejected(error: Failure) {
  return error.responseCode! >= 400 || ['EAUTH','EENVELOPE','ECONNREFUSED','EDNS','ETLS'].includes(error.code!)
    || /^(EHLO|HELO|AUTH|MAIL FROM|RCPT TO)/.test(error.command || '')
    || (error.command === 'CONN' && beforeDelivery.test(error.message || ''));
}

function authFailure(error: Failure) {
  return error.code === 'EAUTH' || error.authenticationFailed || error.responseCode === 535;
}

function validFolder(client: WorkspaceClient, validity?: string) {
  const current = String(client.mailbox.uidValidity);
  if (validity && validity !== current) throw folderChanged();
  return current;
}

async function listMessages(client: WorkspaceClient, query: Page, validity: string) {
  let last = client.mailbox.exists;
  if (query.before) {
    const anchor = await client.fetchOne(query.before,{uid:true},{uid:true});
    if (!anchor) throw folderChanged();
    last = anchor.seq - 1;
  }
  if (last < 1) return { items:[], uidValidity:validity, next:null };
  const first = Math.max(1,last - pageSize + 1);
  const rows = await client.fetchAll(first + ':' + last, summaryFields);
  const items = rows.reverse().map(summary);
  const page = { items, uidValidity:validity, next:first > 1 ? items.at(-1)?.uid ?? null : null };
  // Pinned messages older than the first page are looked up only where the folder knows the keyword.
  if (query.before || first === 1 || !client.mailbox.flags?.has(pinned)) return page;
  const found = await client.search({keyword:pinned},{uid:true}) || [];
  const missing = found.slice(-pageSize).filter(uid => !items.some(item => item.uid === uid));
  if (!missing.length) return page;
  const older = await client.fetchAll(missing.join(','), summaryFields, {uid:true});
  return { ...page, pinned:older.reverse().map(summary) };
}

async function searchMessages(client: WorkspaceClient, query: Search, validity: string) {
  const found = await client.search({text:query.search},{uid:true}) || [];
  const uids = found.slice(-searchLimit);
  const rows = uids.length ? await client.fetchAll(uids.join(','), summaryFields, {uid:true}) : [];
  return { items:rows.reverse().map(summary), uidValidity:validity, next:null, total:found.length };
}

async function updateMessages(client: WorkspaceClient, query: Update) {
  const { operation } = query;
  const range = query.uids.join(',');
  const options = {uid:true} as const;
  const failed = () => new WebmailError('mail_action_failed',502);
  const flags = { read:[true,seen], unread:[false,seen], star:[true,flagged], unstar:[false,flagged],
    pin:[true,pinned], unpin:[false,pinned] } as const;
  if (operation in flags) {
    const [add,flag] = flags[operation as keyof typeof flags];
    if (!await client[add ? 'messageFlagsAdd' : 'messageFlagsRemove'](range,[flag],options)) {
      throw flag === pinned ? new WebmailError('mail_pin_unsupported',422) : failed();
    }
    return { done:true };
  }
  const folders = (await client.list()).filter(folder => !folder.flags.has('\\Noselect'));
  const find = (target: keyof typeof destinations) => {
    const { uses,name } = destinations[target];
    return uses.map(use => folders.find(folder => folder.specialUse === use)).find(Boolean)
      ?? folders.find(folder => folder.path.toLowerCase() === name.toLowerCase());
  };
  if (operation === 'delete') {
    // Only what was already discarded can be erased, and only the chosen messages.
    if (![find('trash')?.path, find('spam')?.path].includes(query.folder)) throw new WebmailError('mail_invalid',400);
    if (!client.capabilities.has('UIDPLUS')) throw new WebmailError('mail_delete_unsupported',422);
    if (!await client.messageDelete(range,options)) throw failed();
    return { done:true };
  }
  let destination: string;
  if (operation === 'inbox') destination = 'INBOX';
  else if (operation === 'move') {
    if (!folders.some(folder => folder.path === query.destination)) throw missingMessage();
    destination = query.destination!;
  } else {
    const target = operation as keyof typeof destinations;
    destination = find(target)?.path ?? destinations[target].name;
    if (!find(target)) await client.mailboxCreate(destination);
  }
  if (destination === query.folder) return { done:true, destination };
  // Servers that learn from these keywords get the correction; others ignore them.
  if (operation === 'spam' || operation === 'inbox') {
    await client.messageFlagsAdd(range,[operation === 'spam' ? '$Junk' : '$NotJunk'],options);
    await client.messageFlagsRemove(range,[operation === 'spam' ? '$NotJunk' : '$Junk'],options);
  }
  if (!await client.messageMove(range,destination,options)) throw failed();
  return { done:true, destination };
}

async function messageContent(client: WorkspaceClient, action: Action, query: Message) {
  const row = await client.fetchOne(query.uid,{uid:true,envelope:true,flags:true,internalDate:true,size:true},{uid:true});
  if (!row) throw missingMessage();
  if (action === 'flags') {
    const operation = query.read ? 'messageFlagsAdd' : 'messageFlagsRemove';
    if (!await client[operation](query.uid,[seen],{uid:true})) throw missingMessage();
    return { unread:!query.read };
  }
  const basic = { ...summary(row), cc:addresses(row.envelope?.cc), replyTo:addresses(row.envelope?.replyTo),
    messageId:trim(row.envelope?.messageId,512), text:'', attachments:[] };
  if (row.size > maxMessageBytes) {
    if (action === 'attachment' || action === 'inline-image') throw new WebmailError('mail_invalid',413);
    return { ...basic, oversized:true };
  }
  // ImapFlow returns false for a missing UID. The optional property read below also covers that sentinel.
  const raw = await client.fetchOne(query.uid,{source:{maxLength:maxMessageBytes + 1}},{uid:true}) as {source?: Uint8Array};
  if (!raw?.source) throw missingMessage();
  if (raw.source.length > maxMessageBytes) throw new WebmailError('mail_invalid',413);
  const parsed = await simpleParser(raw.source,{skipHtmlToText:true,skipTextToHtml:true,skipImageLinks:true});
  const files = parsed.attachments.slice(0,32);
  if (action === 'inline-image') {
    const file = files[query.index!];
    const type = previewImage(file);
    if (!type) throw missingMessage();
    return new Response(file!.content, { headers:{'Content-Type':type, 'Content-Disposition':'inline'} });
  }
  if (action === 'attachment') {
    const file = files[query.index!];
    if (!file) throw missingMessage();
    return new Response(file.content, { headers:{
      'Content-Type':'application/octet-stream', 'Content-Disposition':contentDisposition(file.filename),
    } });
  }
  const source = parsed.text || (parsed.html ? convert(parsed.html,{
    wordwrap:false, limits:{maxInputLength:maxReceivedHtml,maxDepth:100},
    selectors:[{selector:'img',format:'skip'},{selector:'a',options:{hideLinkHrefIfSameAsText:true}}],
  }) : '');
  const html = serializeMail(mailNodes(parsed.html as string,{received:true}));
  return { ...basic, text:source.slice(0,bodyLimit), ...(html && html.length <= maxRenderedHtml ? {html} : {}),
    truncated:source.length > bodyLimit || (parsed.html as string)?.length > maxReceivedHtml || html.length > maxRenderedHtml,
    attachments:files.map((file,index) => {
      const imageType = previewImage(file);
      return { index, name:attachmentName(file.filename), size:file.size,
        ...(imageType ? { imageType, cid:contentId(file.cid ?? file.contentId) } : {}) };
    }) };
}

function previewImage(file?: Attachment) {
  if (!file?.content?.length || file.content.length > maxMailFileBytes) return null;
  const imageType = rasterImageType(file.content);
  return imageType === file.contentType ? imageType : null;
}

export function createWorkspaceMail({
  pairs = approvedPairs(), resolve = publicAddress, requireImplicitTls = false,
  imap = options => new ImapFlow(options),
  smtp = options => nodemailer.createTransport(options),
  compile = nodemailer.createTransport({streamTransport:true,buffer:true,newline:'windows'}),
}: Dependencies = {}) {
  async function withImap<T,>(settings: Settings, task: (client: WorkspaceClient) => Promise<T>) {
    const target = settings.imap;
    const client = imap({
      host:await resolve(target.host), servername:target.host, port:target.port!, secure:target.secure,
      doSTARTTLS:!target.secure, tls:{rejectUnauthorized:true},
      auth:{user:settings.imapUser,pass:settings.password}, logger:false, disableAutoIdle:true,
      disableCompression:true, disableAutoEnable:true,
      connectionTimeout:5500, greetingTimeout:5500, socketTimeout:8500,
    });
    client.on('error', () => {});
    const timer = setTimeout(() => client.close(),12000);
    try {
      await client.connect();
      return await task(client);
    } finally {
      clearTimeout(timer);
      client.close();
    }
  }

  async function smtpTransport(settings: Settings) {
    const target = settings.smtp;
    return smtp({
      host:await resolve(target.host), servername:target.host, port:target.port!, secure:target.secure,
      requireTLS:!target.secure, tls:{servername:target.host,rejectUnauthorized:true},
      auth:{user:settings.smtpUser,pass:settings.smtpPassword}, connectionTimeout:5500,
      greetingTimeout:5500,socketTimeout:20000,disableFileAccess:true,disableUrlAccess:true,logger:false,
    });
  }

  async function send(box: Box, draft: Draft) {
    const { settings } = box;
    const attachments = (draft.attachments ?? []).map(file => {
      const content = Buffer.from(file.data, 'base64');
      const imageType = file.cid ? rasterImageType(content) : null;
      if (file.cid && !imageType) throw new WebmailError('mail_invalid',400);
      return { filename:file.name, content, contentType:imageType ?? 'application/octet-stream',
        ...(file.cid ? { cid:file.cid, contentDisposition:'inline' } : {}) };
    });
    let prepared: Prepared;
    try {
      prepared = await compile.sendMail({
        from:draft.fromName ? {name:draft.fromName,address:box.email} : box.email,to:draft.to,
        ...(draft.cc ? {cc:draft.cc} : {}),subject:draft.subject,text:draft.text,
        html:draft.html,attachments,inReplyTo:draft.inReplyTo,references:draft.inReplyTo,
        disableFileAccess:true,disableUrlAccess:true});
      // Hidden recipients go in the envelope only: the stream compiler would write a Bcc header.
      if (draft.bcc) prepared.envelope.to.push(...draft.bcc.split(', '));
      if (prepared.message.length > maxMessageBytes) throw new Error('Message exceeds the MIME size limit');
    } catch {
      throw new WebmailError('mail_invalid',400);
    }
    let result;
    let transport;
    try {
      transport = await smtpTransport(settings);
      result = await transport.sendMail({envelope:prepared.envelope,raw:prepared.message});
    } catch (error) {
      if (error instanceof WebmailError) throw error;
      throw !transport || rejected(error as Failure) ? new WebmailError('mail_send_rejected',502)
        : new WebmailError('mail_send_uncertain',502);
    }
    if (!result.accepted?.length) throw new WebmailError('mail_send_rejected',502);
    // Some recipients can be refused while others are accepted; the person needs to know which.
    const refused = result.rejected?.length ? { rejected:result.rejected.map(String).slice(0,20) } : {};
    if (settings.serverSavesSent) return { sentCopy:true,...refused };
    try {
      const copy = await withImap(settings, async client => {
        const sent = (await client.list()).find(folder => folder.specialUse === '\\Sent' && !folder.flags.has('\\Noselect'));
        return sent ? client.append(sent.path,prepared.message,[seen]) : false;
      });
      return { sentCopy:Boolean(copy),...refused };
    } catch {
      return { sentCopy:false,...refused };
    }
  }

  return async function workspaceMail<A extends Action>(action: A, box: Box, query: WorkspaceQueries[NoInfer<A>]) {
    const { settings } = box;
    if (!pairs.has(settings.imap.host + ':' + settings.smtp.host)
      || (requireImplicitTls && (!settings.imap.secure
        || (!settings.smtp.secure && settings.smtp.host !== startTlsSubmission)))) {
      throw new WebmailError('mail_server_invalid',400);
    }
    if (action === 'send' || action === 'send-rich' || action === 'send-v2') return send(box,query as Draft);
    try {
      if (action === 'verify') {
        await Promise.all([withImap(settings, client => client.list()), smtpTransport(settings).then(transport => transport.verify())]);
        return { verified:true };
      }
      return await withImap(settings, async client => {
        if (action === 'list-folders') {
          const rows = await client.list();
          return {items:rows.filter(row => !row.flags.has('\\Noselect')).slice(0,200).map(row =>
            ({path:row.path,name:row.name || row.path,specialUse:row.specialUse || null}))};
        }
        const { folder } = query as Page;
        // Opening by path needs no folder listing first: that saves two round trips per read.
        client.folders?.set(folder,{path:folder});
        const lock = await client.getMailboxLock(folder,{readOnly:action !== 'flags' && action !== 'update-messages'});
        try {
          if (action === 'watchdog-scan') return await scanImap(client,client.mailbox,query as Scan,
            (uid,validity) => imapText(client,uid,validity,8000));
          const validity = validFolder(client,(query as Page).validity);
          if (action === 'list-messages') return await listMessages(client,query as Page,validity);
          if (action === 'search-messages') return await searchMessages(client,query as Search,validity);
          if (action === 'update-messages') return await updateMessages(client,query as Update);
          return await messageContent(client,action,query as Message);
        } finally {
          lock.release();
        }
      });
    } catch (error) {
      if (error instanceof WebmailError) throw error;
      throw authFailure(error as Failure) ? new WebmailError('mail_credentials',422) : new WebmailError('mail_server_unavailable',502);
    }
  };
}
