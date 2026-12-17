// Generated from mcp/remote/curator-inbox.mts by scripts/mail-runtime.mjs.
import { createPraxisTools } from "../tools.mjs";
import { onlyAvailabilityRejections } from "../../src/posting-availability.mjs";
const prefix = "batch:";
const runPattern = /^[a-zA-Z0-9_-]{16,100}$/;
const countKeys = ["received", "created", "updated", "duplicates", "rejected"];
const counts = (result) => Object.fromEntries(countKeys.filter((k) => Number.isSafeInteger(result?.[k]) && result[k] >= 0).map((k) => [k, result[k]]));
const terminal = /* @__PURE__ */ new Set(["complete", "partial", "rejected", "needs_review"]);
const maxBytes = 128 * 1024;
export async function consumeInbox(env, makeTools = createPraxisTools) {
  if (env.PRAXIS_INBOX_ENABLED !== "true" || !env.PRAXIS_CURATOR_INBOX) return;
  const kv = env.PRAXIS_CURATOR_INBOX;
  const tools = makeTools(env);
  let cursor;
  let handled = 0;
  for (let page = 0; page < 5; page++) {
    const list = await kv.list({ prefix, limit: 100, ...cursor ? { cursor } : {} });
    for (const key of list.keys) {
      if (handled >= 5) return;
      const id = key.name.slice(prefix.length);
      if (!runPattern.test(id)) continue;
      const receiptKey = "receipt:" + id;
      const prior = await kv.get(receiptKey, "json");
      if (terminal.has(prior?.state)) continue;
      handled++;
      const receipt = async (state, result = {}) => kv.put(receiptKey, JSON.stringify({
        run_id: id,
        state,
        checked_at: (/* @__PURE__ */ new Date()).toISOString(),
        ...counts(result)
      }), { expirationTtl: 90 * 86400 });
      let payload;
      try {
        const raw = await kv.get(key.name);
        if (typeof raw !== "string" || new TextEncoder().encode(raw).length > maxBytes) throw Error();
        payload = JSON.parse(raw);
        if (!payload || Array.isArray(payload) || typeof payload !== "object" || Object.keys(payload).some((k) => !["schema_version", "run_id", "items"].includes(k)) || payload.schema_version !== 1 || payload.run_id !== id || !Array.isArray(payload.items) || payload.items.length > 50) throw Error();
      } catch {
        await receipt("rejected");
        continue;
      }
      const args = { run_id: id, items: payload.items, dry_run: true };
      try {
        const status = await tools.call("praxis_get_feed_status", {});
        if (status.isError) {
          await receipt("pending");
          continue;
        }
        const known = status.structuredContent?.items?.find((run) => run.id === id);
        if (known?.status === "failed") {
          await receipt("needs_review", known);
          continue;
        }
        if (known?.status === "running") {
          await receipt("pending", known);
          continue;
        }
        const dry = await tools.call("praxis_upsert_opportunities", args);
        const prediction = dry.structuredContent;
        const canCommitVerified = onlyAvailabilityRejections(prediction) && prediction.created + prediction.updated > 0;
        if (dry.isError && !canCommitVerified) {
          if (prediction?.partial || prediction?.error === "invalid_arguments") {
            await receipt(prediction?.replayed ? "partial" : "rejected", prediction);
          } else if (prediction?.error === "invalid_input") {
            await receipt("needs_review", prediction);
          } else await receipt("pending");
          continue;
        }
        if (prediction?.replayed) {
          await receipt(prediction.rejected ? "partial" : "complete", prediction);
          continue;
        }
        const live = await tools.call("praxis_upsert_opportunities", { ...args, dry_run: false });
        const result = live.structuredContent;
        if (!live.isError) await receipt("complete", result);
        else if (result?.partial) await receipt("partial", result);
        else if (result?.error === "invalid_input") await receipt("needs_review");
        else await receipt("pending");
      } catch {
        await receipt("pending");
      }
    }
    if (list.list_complete || !list.cursor) return;
    cursor = list.cursor;
  }
}
