// Generated from web/praxis/sync.mts by scripts/mail-runtime.mjs.
import { ingestOpportunities, ingestVerifiedOpportunities } from "../../src/opportunities.mjs";
import { discoverCareerOpportunities } from "../../src/career-boards.mjs";
import { onlyAvailabilityRejections, verifyJobPostings } from "../../src/posting-availability.mjs";
import { OWNER_ACCOUNT } from "../../src/accounts.mjs";
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Campo_Grande" });
const maxBatchBytes = 128 * 1024;
const terminal = /* @__PURE__ */ new Set(["complete", "partial", "rejected", "needs_review"]);
function runStatus(db, id) {
  return db.prepare("SELECT status FROM praxis_feed_sync_runs WHERE id=?").bind(id).first();
}
function parseBatch(raw, id) {
  if (new TextEncoder().encode(raw).length > maxBatchBytes) throw new TypeError("Batch too large");
  const { schema_version, run_id, items, ...extra } = JSON.parse(raw) ?? {};
  if (schema_version !== 1 || run_id !== id || !Array.isArray(items) || !items.length || items.length > 50 || Object.keys(extra).length) throw new TypeError("Invalid batch");
  return { schema_version, run_id, items };
}
export async function syncRecentBatches(db, inbox, now = Date.now()) {
  const report = { created: 0, updated: 0, applied: 0, pending: 0, rejected: 0 };
  const days = [dayFormat.format(now - 864e5), dayFormat.format(now)];
  for (const day of days) {
    const id = "praxis-radar-" + day;
    const recovery = id + "-recovery-1";
    const [originalRun, recoveryRun] = await Promise.all([runStatus(db, id), runStatus(db, recovery)]);
    if ([originalRun, recoveryRun].some((run) => run?.status === "complete")) continue;
    if ([originalRun, recoveryRun].some((run) => run?.status === "running")) {
      report.pending++;
      continue;
    }
    const receipt = await inbox.get("receipt:" + id, "json");
    const recoverable = receipt?.state === "rejected";
    const target = recoverable ? recovery : id;
    const targetReceipt = recoverable ? await inbox.get("receipt:" + recovery, "json") : receipt;
    if (terminal.has(targetReceipt?.state) || (recoverable ? recoveryRun : originalRun)) {
      if (targetReceipt?.state !== "complete") report.rejected++;
      continue;
    }
    const raw = await inbox.get("batch:" + target);
    if (raw == null) {
      if (recoverable) report.rejected++;
      continue;
    }
    let payload;
    try {
      payload = parseBatch(raw, target);
      const preview = await ingestVerifiedOpportunities(db, OWNER_ACCOUNT, payload, true);
      if ((preview.rejected || preview.errors.length) && !(onlyAvailabilityRejections(preview) && preview.created + preview.updated > 0)) {
        report.rejected++;
        continue;
      }
      const result = await ingestVerifiedOpportunities(db, OWNER_ACCOUNT, payload);
      if (result.rejected || result.errors.length) report.rejected++;
      if (!result.replayed && (result.created + result.updated > 0 || !(result.rejected || result.errors.length))) {
        report.applied++;
        report.created += result.created;
        report.updated += result.updated;
      }
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof SyntaxError)) throw error;
      const authoritative = await runStatus(db, target);
      if (authoritative?.status === "running") report.pending++;
      else if (authoritative?.status !== "complete") report.rejected++;
    }
  }
  return report;
}
export async function syncOpportunityFeed(db, inbox, now = /* @__PURE__ */ new Date(), fetcher = fetch) {
  const report = await syncRecentBatches(db, inbox, now.getTime());
  if (report.applied || report.pending) return report;
  const { items, checkedSources, failedSources } = await discoverCareerOpportunities(fetcher, now);
  Object.assign(report, { checkedSources, failedSources });
  if (!items.length) return report;
  const placeholders = items.map(() => "?").join(",");
  const { results } = await db.prepare(`SELECT canonical_url FROM praxis_opportunities
    WHERE account_id=? AND canonical_url IN (${placeholders})`).bind(OWNER_ACCOUNT, ...items.map((item) => item.job_url)).all();
  const existing = new Set(results.map((row) => row.canonical_url));
  const fresh = items.filter((item) => !existing.has(item.job_url));
  if (!fresh.length) return report;
  const payload = { schema_version: 1, run_id: "praxis-live-" + dayFormat.format(now) + "-" + crypto.randomUUID(), items: fresh };
  const result = await ingestOpportunities(
    db,
    OWNER_ACCOUNT,
    payload,
    false,
    (urls) => verifyJobPostings(urls, { fetcher, now: now.getTime() })
  );
  report.created += result.created;
  report.updated += result.updated;
  if (result.created || result.updated) report.applied++;
  if (result.rejected || result.errors.length) report.rejected++;
  return report;
}
