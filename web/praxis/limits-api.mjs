// Generated from web/praxis/limits-api.mts by scripts/mail-runtime.mjs.
import { feedJson } from "../../src/feed-http.mjs";
import { validAccountId } from "../../src/accounts.mjs";
import { recordsPath, validId, limitsWrite, metrics, outcomes, validMetrics } from "../../src/limits-contract.mjs";
import { destinations } from "../../shared/praxis-handoff-core.mjs";
const columns = "id, provider, plan, characters, bytes, files, skipped, redactions, outcome, note, revision, created_at, updated_at";
const error = (status, code) => feedJson({ error: code }, status);
const missing = () => error(404, "not_found");
const unavailable = () => error(503, "service_unavailable");
const editable = ["plan", "note", "outcome"];
class Invalid extends Error {
}
function requireInput(ok) {
  if (!ok) throw new Invalid();
}
function clean(value, max) {
  requireInput(typeof value === "string" && value.isWellFormed() && !/[\p{Cc}]/u.test(value.replace(/[\n\r\t]/g, "")));
  const text = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  requireInput([...text].length <= max);
  return text;
}
function cleanOutcome(value, plan) {
  requireInput(plan && typeof value === "string" && outcomes.includes(value));
  return value;
}
async function read(request, allowed) {
  requireInput(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type") || ""));
  const reader = request.body?.getReader();
  requireInput(reader);
  const buffer = new Uint8Array(4096);
  let length = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > buffer.length) {
      void reader.cancel().catch(() => {
      });
      throw new Invalid();
    }
    buffer.set(value, length);
    length += value.length;
  }
  let input;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length)));
  } catch {
    throw new Invalid();
  }
  requireInput(input && typeof input === "object" && !Array.isArray(input) && Object.keys(input).every((k) => allowed.includes(k)));
  return input;
}
export async function limitsApi(request, env, identity) {
  const db = env.PRAXIS_DB;
  if (!db || env.PRAXIS_LIMITS_ENABLED !== "true") return unavailable();
  const account = identity?.account;
  if (typeof account !== "string" || !validAccountId(account) || !["owner", "member"].includes(identity?.role ?? "")) {
    return error(403, "account_required");
  }
  const { method } = request;
  const { origin, pathname, search } = new URL(request.url);
  if (origin !== "https://praxis.indiolibanes.dev") return error(403, "environment_denied");
  if (search) return missing();
  try {
    if (method === "GET") {
      if (pathname !== recordsPath) return missing();
      const { results } = await db.prepare(`SELECT ${columns} FROM praxis_limits WHERE account_id=?
        ORDER BY created_at DESC,id DESC`).bind(account).all();
      return feedJson({ items: results });
    }
    if (!limitsWrite(method, pathname) || request.headers.get("Origin") !== origin) return error(403, "write_denied");
    const create = method === "POST";
    const remove = method === "DELETE";
    const input = await read(request, create ? ["requestId", "provider", ...metrics, ...editable] : remove ? ["revision", "confirm"] : ["revision", ...editable]);
    const id = create ? input.requestId : pathname.slice(recordsPath.length + 1);
    requireInput(typeof id === "string" && validId(id));
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const { provider, revision } = input;
    const plan = remove ? "" : clean(input.plan, 40);
    const note = remove || input.note === void 0 ? "" : clean(input.note, 280);
    const outcome = remove ? "" : cleanOutcome(input.outcome, plan);
    if (create) {
      const metricInput = input;
      requireInput(typeof provider === "string" && Object.hasOwn(destinations, provider) && validMetrics(metricInput));
      const values = [provider, plan, ...metrics.map((key) => metricInput[key]), outcome, note];
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(values)));
      const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
      const row = await db.prepare(`INSERT INTO praxis_limits
        (account_id,id,provider,plan,characters,bytes,files,skipped,redactions,outcome,note,request_hash,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_id,id) DO NOTHING RETURNING ${columns}`).bind(account, id, ...values, hash, now, now).first();
      if (row) return feedJson(row, 201);
      const saved = await db.prepare(`SELECT ${columns} FROM praxis_limits WHERE account_id=? AND id=? AND request_hash=?`).bind(account, id, hash).first();
      return saved ? feedJson(saved) : error(409, "idempotency_conflict");
    }
    requireInput(typeof revision === "number" && Number.isSafeInteger(revision) && revision > 0 && revision < Number.MAX_SAFE_INTEGER);
    if (remove) requireInput(input.confirm === true);
    const result = remove ? await db.prepare("DELETE FROM praxis_limits WHERE account_id=? AND id=? AND revision=? RETURNING id").bind(account, id, revision).first() : await db.prepare(`UPDATE praxis_limits SET plan=?,note=?,outcome=?,revision=revision+1,updated_at=?
        WHERE account_id=? AND id=? AND revision=? RETURNING ${columns}`).bind(plan, note, outcome, now, account, id, revision).first();
    if (result) return feedJson(remove ? { deleted: true } : result);
    const exists = await db.prepare("SELECT id FROM praxis_limits WHERE account_id=? AND id=?").bind(account, id).first();
    return exists ? error(409, "revision_conflict") : missing();
  } catch (cause) {
    return cause instanceof Invalid ? error(400, "invalid_input") : unavailable();
  }
}
