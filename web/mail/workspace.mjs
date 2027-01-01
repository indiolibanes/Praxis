// Generated from web/mail/workspace.mts by scripts/mail-runtime.mjs.
import { imapText } from "./adapters.mjs";
import { scanImap } from "./watchdog-scan.mjs";
import { lookup } from "node:dns/promises";
import { ImapFlow } from "imapflow";
import { convert } from "html-to-text";
import ipaddr from "ipaddr.js";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { bodyLimit, pageSize } from "./config.mjs";
import { attachmentName, maxMailFileBytes, rasterImageType } from "../../src/mail-attachments.mjs";
import { contentId, mailNodes, maxReceivedHtml, maxRenderedHtml, serializeMail } from "../../src/mail-html.mjs";
import { validMailHostname } from "../../src/mail-providers.mjs";
import { folderChanged, maxMessageBytes, missingMessage, WebmailError } from "../../src/webmail-contract.mjs";
const seen = "\\Seen";
const flagged = "\\Flagged";
const pinned = "$Pinned";
const searchLimit = 50;
const summaryFields = { uid: true, envelope: true, flags: true, internalDate: true };
const destinations = {
  archive: { uses: ["\\Archive", "\\All"], name: "Archive" },
  spam: { uses: ["\\Junk"], name: "Junk" },
  trash: { uses: ["\\Trash"], name: "Trash" }
};
const defaultPairs = [
  "imap.gmail.com:smtp.gmail.com",
  "imap.purelymail.com:smtp.purelymail.com",
  "imap.fastmail.com:smtp.fastmail.com",
  "imap.mail.me.com:smtp.mail.me.com"
];
const startTlsSubmission = "smtp.mail.me.com";
export function approvedPairs(value = "") {
  const additional = value.split(",").map((pair) => pair.trim().toLowerCase()).filter(Boolean);
  if (additional.some((pair) => {
    const [imap, smtp, extra] = pair.split(":");
    return extra !== void 0 || !validMailHostname(imap) || !validMailHostname(smtp);
  })) throw new Error("Invalid additional mail provider");
  return /* @__PURE__ */ new Set([...defaultPairs, ...additional]);
}
export async function publicAddress(host, resolve = lookup) {
  const addresses2 = await resolve(host, { all: true });
  if (!addresses2.length || addresses2.some(({ address }) => ipaddr.parse(address).range() !== "unicast")) {
    throw new WebmailError("mail_server_invalid", 400);
  }
  return (addresses2.find(({ family }) => family === 4) ?? addresses2[0]).address;
}
const trim = (value, length) => typeof value === "string" ? value.slice(0, length) : "";
const addresses = (value) => (value || []).slice(0, 20).map(({ name, address }) => ({
  name: trim(name, 160),
  address: trim(address, 254)
}));
const viewDate = (date) => date instanceof Date ? date.toJSON() : null;
function summary(row) {
  const envelope = row.envelope ?? {};
  return {
    uid: row.uid,
    subject: trim(envelope.subject, 300),
    from: addresses(envelope.from),
    to: addresses(envelope.to),
    unread: !row.flags?.has(seen),
    date: viewDate(row.internalDate || envelope.date),
    ...row.flags?.has(flagged) ? { starred: true } : {},
    ...row.flags?.has(pinned) ? { pinned: true } : {}
  };
}
function contentDisposition(name) {
  const clean = attachmentName(name);
  return "attachment; filename*=UTF-8''" + encodeURIComponent(clean).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16));
}
const beforeDelivery = /^(Connection timeout|Greeting never received|SMTP (TLS )?connection timed out)$/;
function rejected(error) {
  return error.responseCode >= 400 || ["EAUTH", "EENVELOPE", "ECONNREFUSED", "EDNS", "ETLS"].includes(error.code) || /^(EHLO|HELO|AUTH|MAIL FROM|RCPT TO)/.test(error.command || "") || error.command === "CONN" && beforeDelivery.test(error.message || "");
}
function authFailure(error) {
  return error.code === "EAUTH" || error.authenticationFailed || error.responseCode === 535;
}
function validFolder(client, validity) {
  const current = String(client.mailbox.uidValidity);
  if (validity && validity !== current) throw folderChanged();
  return current;
}
async function listMessages(client, query, validity) {
  let last = client.mailbox.exists;
  if (query.before) {
    const anchor = await client.fetchOne(query.before, { uid: true }, { uid: true });
    if (!anchor) throw folderChanged();
    last = anchor.seq - 1;
  }
  if (last < 1) return { items: [], uidValidity: validity, next: null };
  const first = Math.max(1, last - pageSize + 1);
  const rows = await client.fetchAll(first + ":" + last, summaryFields);
  const items = rows.reverse().map(summary);
  const page = { items, uidValidity: validity, next: first > 1 ? items.at(-1)?.uid ?? null : null };
  if (query.before || first === 1 || !client.mailbox.flags?.has(pinned)) return page;
  const found = await client.search({ keyword: pinned }, { uid: true }) || [];
  const missing = found.slice(-pageSize).filter((uid) => !items.some((item) => item.uid === uid));
  if (!missing.length) return page;
  const older = await client.fetchAll(missing.join(","), summaryFields, { uid: true });
  return { ...page, pinned: older.reverse().map(summary) };
}
async function searchMessages(client, query, validity) {
  const found = await client.search({ text: query.search }, { uid: true }) || [];
  const uids = found.slice(-searchLimit);
  const rows = uids.length ? await client.fetchAll(uids.join(","), summaryFields, { uid: true }) : [];
  return { items: rows.reverse().map(summary), uidValidity: validity, next: null, total: found.length };
}
async function updateMessages(client, query) {
  const { operation } = query;
  const range = query.uids.join(",");
  const options = { uid: true };
  const failed = () => new WebmailError("mail_action_failed", 502);
  const flags = {
    read: [true, seen],
    unread: [false, seen],
    star: [true, flagged],
    unstar: [false, flagged],
    pin: [true, pinned],
    unpin: [false, pinned]
  };
  if (operation in flags) {
    const [add, flag] = flags[operation];
    if (!await client[add ? "messageFlagsAdd" : "messageFlagsRemove"](range, [flag], options)) {
      throw flag === pinned ? new WebmailError("mail_pin_unsupported", 422) : failed();
    }
    return { done: true };
  }
  const folders = (await client.list()).filter((folder) => !folder.flags.has("\\Noselect"));
  const find = (target) => {
    const { uses, name } = destinations[target];
    return uses.map((use) => folders.find((folder) => folder.specialUse === use)).find(Boolean) ?? folders.find((folder) => folder.path.toLowerCase() === name.toLowerCase());
  };
  if (operation === "delete") {
    if (![find("trash")?.path, find("spam")?.path].includes(query.folder)) throw new WebmailError("mail_invalid", 400);
    if (!client.capabilities.has("UIDPLUS")) throw new WebmailError("mail_delete_unsupported", 422);
    if (!await client.messageDelete(range, options)) throw failed();
    return { done: true };
  }
  let destination;
  if (operation === "inbox") destination = "INBOX";
  else if (operation === "move") {
    if (!folders.some((folder) => folder.path === query.destination)) throw missingMessage();
    destination = query.destination;
  } else {
    const target = operation;
    destination = find(target)?.path ?? destinations[target].name;
    if (!find(target)) await client.mailboxCreate(destination);
  }
  if (destination === query.folder) return { done: true, destination };
  if (operation === "spam" || operation === "inbox") {
    await client.messageFlagsAdd(range, [operation === "spam" ? "$Junk" : "$NotJunk"], options);
    await client.messageFlagsRemove(range, [operation === "spam" ? "$NotJunk" : "$Junk"], options);
  }
  if (!await client.messageMove(range, destination, options)) throw failed();
  return { done: true, destination };
}
async function messageContent(client, action, query) {
  const row = await client.fetchOne(query.uid, { uid: true, envelope: true, flags: true, internalDate: true, size: true }, { uid: true });
  if (!row) throw missingMessage();
  if (action === "flags") {
    const operation = query.read ? "messageFlagsAdd" : "messageFlagsRemove";
    if (!await client[operation](query.uid, [seen], { uid: true })) throw missingMessage();
    return { unread: !query.read };
  }
  const basic = {
    ...summary(row),
    cc: addresses(row.envelope?.cc),
    replyTo: addresses(row.envelope?.replyTo),
    messageId: trim(row.envelope?.messageId, 512),
    text: "",
    attachments: []
  };
  if (row.size > maxMessageBytes) {
    if (action === "attachment" || action === "inline-image") throw new WebmailError("mail_invalid", 413);
    return { ...basic, oversized: true };
  }
  const raw = await client.fetchOne(query.uid, { source: { maxLength: maxMessageBytes + 1 } }, { uid: true });
  if (!raw?.source) throw missingMessage();
  if (raw.source.length > maxMessageBytes) throw new WebmailError("mail_invalid", 413);
  const parsed = await simpleParser(raw.source, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
  const files = parsed.attachments.slice(0, 32);
  if (action === "inline-image") {
    const file = files[query.index];
    const type = previewImage(file);
    if (!type) throw missingMessage();
    return new Response(file.content, { headers: { "Content-Type": type, "Content-Disposition": "inline" } });
  }
  if (action === "attachment") {
    const file = files[query.index];
    if (!file) throw missingMessage();
    return new Response(file.content, { headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": contentDisposition(file.filename)
    } });
  }
  const source = parsed.text || (parsed.html ? convert(parsed.html, {
    wordwrap: false,
    limits: { maxInputLength: maxReceivedHtml, maxDepth: 100 },
    selectors: [{ selector: "img", format: "skip" }, { selector: "a", options: { hideLinkHrefIfSameAsText: true } }]
  }) : "");
  const html = serializeMail(mailNodes(parsed.html, { received: true }));
  return {
    ...basic,
    text: source.slice(0, bodyLimit),
    ...html && html.length <= maxRenderedHtml ? { html } : {},
    truncated: source.length > bodyLimit || parsed.html?.length > maxReceivedHtml || html.length > maxRenderedHtml,
    attachments: files.map((file, index) => {
      const imageType = previewImage(file);
      return {
        index,
        name: attachmentName(file.filename),
        size: file.size,
        ...imageType ? { imageType, cid: contentId(file.cid ?? file.contentId) } : {}
      };
    })
  };
}
function previewImage(file) {
  if (!file?.content?.length || file.content.length > maxMailFileBytes) return null;
  const imageType = rasterImageType(file.content);
  return imageType === file.contentType ? imageType : null;
}
export function createWorkspaceMail({
  pairs = approvedPairs(),
  resolve = publicAddress,
  requireImplicitTls = false,
  imap = (options) => new ImapFlow(options),
  smtp = (options) => nodemailer.createTransport(options),
  compile = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" })
} = {}) {
  async function withImap(settings, task) {
    const target = settings.imap;
    const client = imap({
      host: await resolve(target.host),
      servername: target.host,
      port: target.port,
      secure: target.secure,
      doSTARTTLS: !target.secure,
      tls: { rejectUnauthorized: true },
      auth: { user: settings.imapUser, pass: settings.password },
      logger: false,
      disableAutoIdle: true,
      disableCompression: true,
      disableAutoEnable: true,
      connectionTimeout: 5500,
      greetingTimeout: 5500,
      socketTimeout: 8500
    });
    client.on("error", () => {
    });
    const timer = setTimeout(() => client.close(), 12e3);
    try {
      await client.connect();
      return await task(client);
    } finally {
      clearTimeout(timer);
      client.close();
    }
  }
  async function smtpTransport(settings) {
    const target = settings.smtp;
    return smtp({
      host: await resolve(target.host),
      servername: target.host,
      port: target.port,
      secure: target.secure,
      requireTLS: !target.secure,
      tls: { servername: target.host, rejectUnauthorized: true },
      auth: { user: settings.smtpUser, pass: settings.smtpPassword },
      connectionTimeout: 5500,
      greetingTimeout: 5500,
      socketTimeout: 2e4,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false
    });
  }
  async function send(box, draft) {
    const { settings } = box;
    const attachments = (draft.attachments ?? []).map((file) => {
      const content = Buffer.from(file.data, "base64");
      const imageType = file.cid ? rasterImageType(content) : null;
      if (file.cid && !imageType) throw new WebmailError("mail_invalid", 400);
      return {
        filename: file.name,
        content,
        contentType: imageType ?? "application/octet-stream",
        ...file.cid ? { cid: file.cid, contentDisposition: "inline" } : {}
      };
    });
    let prepared;
    try {
      prepared = await compile.sendMail({
        from: draft.fromName ? { name: draft.fromName, address: box.email } : box.email,
        to: draft.to,
        ...draft.cc ? { cc: draft.cc } : {},
        subject: draft.subject,
        text: draft.text,
        html: draft.html,
        attachments,
        inReplyTo: draft.inReplyTo,
        references: draft.inReplyTo,
        disableFileAccess: true,
        disableUrlAccess: true
      });
      if (draft.bcc) prepared.envelope.to.push(...draft.bcc.split(", "));
      if (prepared.message.length > maxMessageBytes) throw new Error("Message exceeds the MIME size limit");
    } catch {
      throw new WebmailError("mail_invalid", 400);
    }
    let result;
    let transport;
    try {
      transport = await smtpTransport(settings);
      result = await transport.sendMail({ envelope: prepared.envelope, raw: prepared.message });
    } catch (error) {
      if (error instanceof WebmailError) throw error;
      throw !transport || rejected(error) ? new WebmailError("mail_send_rejected", 502) : new WebmailError("mail_send_uncertain", 502);
    }
    if (!result.accepted?.length) throw new WebmailError("mail_send_rejected", 502);
    const refused = result.rejected?.length ? { rejected: result.rejected.map(String).slice(0, 20) } : {};
    if (settings.serverSavesSent) return { sentCopy: true, ...refused };
    try {
      const copy = await withImap(settings, async (client) => {
        const sent = (await client.list()).find((folder) => folder.specialUse === "\\Sent" && !folder.flags.has("\\Noselect"));
        return sent ? client.append(sent.path, prepared.message, [seen]) : false;
      });
      return { sentCopy: Boolean(copy), ...refused };
    } catch {
      return { sentCopy: false, ...refused };
    }
  }
  return async function workspaceMail(action, box, query) {
    const { settings } = box;
    if (!pairs.has(settings.imap.host + ":" + settings.smtp.host) || requireImplicitTls && (!settings.imap.secure || !settings.smtp.secure && settings.smtp.host !== startTlsSubmission)) {
      throw new WebmailError("mail_server_invalid", 400);
    }
    if (action === "send" || action === "send-rich" || action === "send-v2") return send(box, query);
    try {
      if (action === "verify") {
        await Promise.all([withImap(settings, (client) => client.list()), smtpTransport(settings).then((transport) => transport.verify())]);
        return { verified: true };
      }
      return await withImap(settings, async (client) => {
        if (action === "list-folders") {
          const rows = await client.list();
          return { items: rows.filter((row) => !row.flags.has("\\Noselect")).slice(0, 200).map((row) => ({ path: row.path, name: row.name || row.path, specialUse: row.specialUse || null })) };
        }
        const { folder } = query;
        client.folders?.set(folder, { path: folder });
        const lock = await client.getMailboxLock(folder, { readOnly: action !== "flags" && action !== "update-messages" });
        try {
          if (action === "watchdog-scan") return await scanImap(
            client,
            client.mailbox,
            query,
            (uid, validity2) => imapText(client, uid, validity2, 8e3)
          );
          const validity = validFolder(client, query.validity);
          if (action === "list-messages") return await listMessages(client, query, validity);
          if (action === "search-messages") return await searchMessages(client, query, validity);
          if (action === "update-messages") return await updateMessages(client, query);
          return await messageContent(client, action, query);
        } finally {
          lock.release();
        }
      });
    } catch (error) {
      if (error instanceof WebmailError) throw error;
      throw authFailure(error) ? new WebmailError("mail_credentials", 422) : new WebmailError("mail_server_unavailable", 502);
    }
  };
}
