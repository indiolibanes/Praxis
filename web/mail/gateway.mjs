// Generated from web/mail/gateway.mts by scripts/mail-runtime.mjs.
import { timingSafeEqual } from "node:crypto";
import { maxSendRequestBytes } from "../../src/mail-attachments.mjs";
import { mailRequest, mailboxLimit } from "./config.mjs";
import { readImap, readJmap } from "./adapters.mjs";
import { createWorkspaceMail } from "./workspace.mjs";
import { folderQuery, mailboxInput, readMailJson, webmailActions, WebmailError } from "../../src/webmail-contract.mjs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const reply = (status, value) => Response.json(value, { status, headers });
function workspaceRequest(input) {
  if (!/^acct_[\w-]{1,120}$/.test(input.account || "") || !webmailActions.has(input.action)) throw new TypeError();
  const { email, provider, settings } = input.box;
  const query = input.action === "search-messages" && input.query.q === void 0 ? { ...input.query, q: input.query.search } : input.query;
  return {
    account: input.account,
    action: input.action,
    box: mailboxInput({ ...settings, email, provider, label: "" }),
    query: folderQuery(input.action, query)
  };
}
export function createMailGateway(config, adapters = { imap: readImap, jmap: readJmap }, workspace = createWorkspaceMail()) {
  const expected = Buffer.from("Bearer " + config.token);
  const running = /* @__PURE__ */ new Map();
  let total = 0;
  let richRequests = 0;
  return async function route(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/mail") return reply(404, { error: "not_found" });
    const authorization = Buffer.from(request.headers.get("Authorization") || "");
    if (authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
      return reply(401, { error: "authentication_required" });
    }
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
      return reply(415, { error: "invalid_input" });
    }
    const rich = request.headers.get("X-Praxis-Mail-Mode") === "rich";
    if (!rich) return dispatch(request, false);
    if (richRequests >= 2) return reply(429, { error: "rate_limited" });
    richRequests++;
    try {
      return await dispatch(request, true);
    } finally {
      richRequests--;
    }
  };
  async function dispatch(request, rich) {
    let query, isWorkspace;
    try {
      const input = await readMailJson(request, rich ? maxSendRequestBytes : void 0);
      if ((input?.action === "send-rich" || input?.action === "send-v2") !== rich) return reply(400, { error: "invalid_input" });
      isWorkspace = input?.mode === "workspace";
      query = isWorkspace ? workspaceRequest(input) : mailRequest(input);
    } catch {
      return reply(400, { error: "invalid_input" });
    }
    const allowed = isWorkspace ? [] : config.accounts.get(query.account) || [];
    if (query.action === "accounts") {
      return reply(200, { items: allowed.map(({ id, address, protocol }) => ({ id, address, protocol })), limit: mailboxLimit });
    }
    const box = isWorkspace ? query.box : allowed.find((item) => item.id === query.connection);
    if (!box) return reply(404, { error: "not_found" });
    const count = running.get(query.account) || 0;
    if (count >= 6 || total >= 24) return reply(429, { error: "rate_limited" });
    running.set(query.account, count + 1);
    total++;
    try {
      if (isWorkspace) {
        const result2 = await workspace(query.action, box, query.query);
        if (result2 instanceof Response) {
          const attachmentHeaders = new Headers(result2.headers);
          for (const [name, value] of Object.entries(headers)) attachmentHeaders.set(name, value);
          return new Response(result2.body, { status: result2.status, headers: attachmentHeaders });
        }
        return reply(200, result2);
      }
      const result = await adapters[box.protocol](box, query);
      if (query.action === "message" && !result.item) return reply(404, { error: "not_found" });
      return reply(200, result);
    } catch (error) {
      if (error instanceof WebmailError) return reply(error.status, { error: error.message });
      return reply(502, { error: "mail_provider_unavailable" });
    } finally {
      const remaining = running.get(query.account) - 1;
      if (remaining) running.set(query.account, remaining);
      else running.delete(query.account);
      total--;
    }
  }
}
