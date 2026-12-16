// Generated from web/mail/adapters.mts by scripts/mail-runtime.mjs.
import { ImapFlow } from "imapflow";
import { convert } from "html-to-text";
import { scanPageSize } from "../../src/watchdog/mail-contract.mjs";
import { mailEvidence } from "../../src/watchdog/recognition.mjs";
import { scanImap } from "./watchdog-scan.mjs";
import { bodyLimit, pageSize } from "./config.mjs";
const core = "urn:ietf:params:jmap:core";
const mail = "urn:ietf:params:jmap:mail";
const fields = ["id", "from", "to", "subject", "receivedAt", "keywords", "hasAttachment", "preview"];
const clip = (value, length = 300) => typeof value === "string" ? value.slice(0, length) : "";
const stamp = (value) => typeof value === "string" || value instanceof Date ? clip(new Date(value).toJSON(), 32) : "";
const addresses = (list) => (list || []).slice(0, 12).map(({ name, address, email }) => ({
  name: clip(name, 160),
  address: clip(address ?? email, 254)
}));
const plainHtml = (input) => convert(input, {
  wordwrap: false,
  limits: { maxInputLength: bodyLimit },
  selectors: [{ selector: "img", format: "skip" }, { selector: "a", options: { ignoreHref: true } }, { selector: "style", format: "skip" }]
}).slice(0, bodyLimit);
function jmapSummary(row) {
  return {
    id: row.id,
    from: addresses(row.from),
    to: addresses(row.to),
    subject: clip(row.subject),
    date: stamp(row.receivedAt),
    unread: !row.keywords?.$seen,
    attachments: Boolean(row.hasAttachment),
    preview: clip(row.preview, 300)
  };
}
async function boundedJson(response, maximum = 2 * 1024 * 1024) {
  if (!response.ok || !response.body) throw new Error("Mail provider request failed");
  const parts = [];
  let size = 0;
  for await (const bytes of response.body) {
    size += bytes.byteLength;
    if (size > maximum) throw new Error("Mail provider response too large");
    parts.push(bytes);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}
const messageFields = [...fields, "messageId", "mailboxIds", "textBody", "htmlBody", "bodyValues"];
function jmapText(row, limit) {
  const parts = [row.textBody, row.htmlBody].flatMap((parts2) => parts2 || []).slice(0, 12).map((part) => ({
    type: part.type,
    ...row.bodyValues?.[part.partId]
  }));
  const textParts = parts.filter((part) => part.type === "text/plain" && part.value);
  const chosen = textParts.length ? textParts : parts.filter((part) => part.type === "text/html" && part.value).slice(0, 1);
  const text = chosen.map((part) => part.type === "text/html" ? plainHtml(part.value) : clip(part.value, limit)).join("\n\n");
  return {
    ...jmapSummary(row),
    messageId: row.messageId?.[0],
    text: clip(text, limit),
    truncated: text.length > limit || chosen.some((part) => part.isTruncated)
  };
}
export async function readJmap(box, request, fetcher = fetch) {
  const headers = { Authorization: "Bearer " + box.secret, Accept: "application/json" };
  const options = { headers, redirect: "error", signal: AbortSignal.timeout(12e3) };
  const session = await boundedJson(await fetcher(box.sessionUrl, options));
  const accountId = session.primaryAccounts?.[mail];
  const api = new URL(session.apiUrl);
  if (api.origin !== (box.apiOrigin ?? new URL(box.sessionUrl).origin) || api.username || api.password || !accountId || !session.accounts?.[accountId]?.accountCapabilities?.[mail]) throw new Error("Invalid JMAP session");
  async function methods(methodCalls) {
    const response = await boundedJson(await fetcher(api.href, {
      ...options,
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ using: [core, mail], methodCalls })
    }));
    if (!Array.isArray(response.methodResponses)) throw new Error("Invalid JMAP response");
    return response.methodResponses;
  }
  function reply(responses2, name, callId) {
    const result = responses2.find((item) => item[0] === name && item[2] === callId)?.[1];
    if (!result || result.accountId !== accountId) throw new Error("JMAP method failed");
    return result;
  }
  if (request.action === "watchdog-scan") {
    const mailbox = reply(await methods([["Mailbox/get", { accountId, properties: ["id", "role"] }, "f"]]), "Mailbox/get", "f").list.find((row2) => row2.role === "inbox");
    if (!mailbox) throw new Error("No JMAP inbox");
    const prior = request.cursor?.protocol === "jmap" ? request.cursor : null;
    const from = prior ? new Date(Date.parse(prior.at) - 1e3).toISOString() : request.since;
    async function page(anchor) {
      const query = {
        accountId,
        filter: { inMailbox: mailbox.id, after: from, ...request.before ? { before: request.before } : {} },
        sort: [{ property: "receivedAt", isAscending: true }],
        limit: scanPageSize,
        ...anchor ? { anchor, anchorOffset: 1 } : {}
      };
      return methods([
        ["Email/query", query, "q"],
        ["Email/get", {
          accountId,
          "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
          properties: messageFields,
          bodyProperties: ["partId", "type"],
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
          maxBodyValueBytes: 8e3
        }, "m"]
      ]);
    }
    let response = await page(prior?.anchor);
    if (response.some((item) => item[0] === "error" && item[2] === "q" && item[1]?.type === "anchorNotFound")) response = await page();
    const { ids } = reply(response, "Email/query", "q");
    const items = new Map(reply(response, "Email/get", "m").list.map((item) => [item.id, item]));
    const entries = [];
    let cursor = prior;
    for (const id of ids) {
      const row2 = items.get(id);
      const message = row2 && jmapText(row2, 8e3);
      if (!message?.date || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) continue;
      cursor = { protocol: "jmap", at: message.date, anchor: id };
      const evidence = await mailEvidence(message);
      if (evidence) entries.push(evidence);
    }
    if (ids.length && (!cursor || cursor.anchor === prior?.anchor)) throw new Error("JMAP scan did not advance");
    return { entries, cursor, more: ids.length >= scanPageSize };
  }
  if (request.action === "folders") {
    const rows = reply(await methods([["Mailbox/get", { accountId, properties: ["id", "name", "role", "unreadEmails"] }, "f"]]), "Mailbox/get", "f").list;
    return { items: rows.slice(0, 200).map((row2) => ({ id: row2.id, name: clip(row2.name), role: clip(row2.role, 30), unread: row2.unreadEmails })) };
  }
  if (request.action === "messages") {
    const responses2 = await methods([
      ["Email/query", {
        accountId,
        filter: { inMailbox: request.folder },
        sort: [{ property: "receivedAt", isAscending: false }],
        position: request.offset,
        limit: pageSize,
        calculateTotal: true
      }, "q"],
      ["Email/get", { accountId, "#ids": { resultOf: "q", name: "Email/query", path: "/ids" }, properties: fields }, "m"]
    ]);
    const result = reply(responses2, "Email/query", "q");
    const byId = new Map(reply(responses2, "Email/get", "m").list.map((row2) => [row2.id, row2]));
    const items = result.ids.map((id) => byId.get(id)).filter(Boolean).slice(0, pageSize).map(jmapSummary);
    return { items, next: result.ids.length && result.position + result.ids.length < result.total ? result.position + result.ids.length : null };
  }
  const responses = await methods([["Email/get", {
    accountId,
    ids: [request.id],
    properties: messageFields,
    bodyProperties: ["partId", "type"],
    fetchTextBodyValues: true,
    fetchHTMLBodyValues: true,
    maxBodyValueBytes: bodyLimit
  }, "m"]]);
  const row = reply(responses, "Email/get", "m").list.find((item) => item.id === request.id);
  if (!row || !Object.hasOwn(row.mailboxIds || {}, request.folder) || row.mailboxIds[request.folder] !== true) return { item: null };
  return { item: jmapText(row, bodyLimit) };
}
function imapSummary(row, validity) {
  return {
    id: validity + "." + row.uid,
    from: addresses(row.envelope?.from),
    to: addresses(row.envelope?.to),
    subject: clip(row.envelope?.subject),
    date: stamp(row.internalDate || row.envelope?.date),
    unread: !row.flags?.has("\\Seen")
  };
}
function partsOf(part) {
  if (!part || part.disposition?.toLowerCase() === "attachment") return [];
  if (part.childNodes?.length) return part.childNodes.flatMap(partsOf);
  return ["text/plain", "text/html"].includes(part.type) ? [part] : [];
}
export async function imapText(client, uid, validity, limit) {
  const row = await client.fetchOne(uid, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true }, { uid: true });
  if (!row) return null;
  const parts = partsOf(row.bodyStructure);
  const part = parts.find((node) => node.type === "text/plain") ?? parts[0];
  let text = "";
  let truncated = false;
  if (part) {
    const { meta, content } = await client.download(uid, part.part || "1", { uid: true, maxBytes: limit + 1 });
    if (content) {
      const chunks = [];
      for await (const chunk of content) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      truncated = bytes.length > limit;
      const decoded = bytes.subarray(0, limit).toString("utf8");
      text = (meta?.contentType || part.type).toLowerCase().startsWith("text/html") ? plainHtml(decoded) : decoded;
    }
  }
  return { ...imapSummary(row, validity), messageId: row.envelope?.messageId, text, truncated };
}
export async function readImap(box, request, createClient = (options) => new ImapFlow(options)) {
  const client = createClient({
    host: box.host,
    port: 993,
    secure: true,
    tls: { rejectUnauthorized: true },
    auth: { user: box.user, [box.oauth ? "accessToken" : "pass"]: box.secret },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 8e3,
    greetingTimeout: 8e3,
    socketTimeout: 12e3
  });
  client.on("error", () => {
  });
  const timeout = setTimeout(() => client.close(), 13e3);
  try {
    await client.connect();
    if (request.action === "folders") {
      const rows = await client.list();
      return { items: rows.filter((row) => !row.flags.has("\\Noselect")).slice(0, 200).map((row) => ({
        id: row.path,
        name: clip(row.path),
        role: row.path.toUpperCase() === "INBOX" ? "inbox" : clip(row.specialUse?.slice(1).toLowerCase(), 30)
      })) };
    }
    const folder = await client.mailboxOpen(request.action === "watchdog-scan" ? "INBOX" : request.folder, { readOnly: true });
    if (request.action === "watchdog-scan") return await scanImap(
      client,
      folder,
      request,
      (uid2, validity2) => imapText(client, uid2, validity2, 8e3)
    );
    const validity = String(folder.uidValidity);
    const summary = { uid: true, envelope: true, flags: true, internalDate: true };
    if (request.action === "messages") {
      const last = folder.exists - request.offset;
      if (last < 1) return { items: [], next: null };
      const first = Math.max(1, last - pageSize + 1);
      const rows = await client.fetchAll(first + ":" + last, summary);
      return { items: rows.reverse().map((row) => imapSummary(row, validity)), next: first > 1 ? request.offset + pageSize : null };
    }
    const possible = /^(\d+)\.(\d{1,10})$/.exec(request.id);
    if (!possible || possible[1] !== validity || Number(possible[2]) < 1 || Number(possible[2]) > 4294967295) return { item: null };
    const uid = Number(possible[2]);
    return { item: await imapText(client, uid, validity, bodyLimit) };
  } finally {
    clearTimeout(timeout);
    client.close();
  }
}
