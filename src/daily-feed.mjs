// Generated from src/domain/daily-feed.ts by scripts/domain-runtime.mjs.
import { matchOpportunity } from "../web/share/src/scripts/praxis-match.js";
import { experienceMonths } from "../shared/praxis-resume-assist.mjs";
import { getResume } from "./resume.mjs";
import { getCareerDetails } from "./personal-profile.mjs";
import { ingestOpportunities } from "./opportunities.mjs";
import { verifyJobPostings } from "./posting-availability.mjs";
const portal = "https://portal.gupy.io/api/job-search/jobs";
const maximumTerms = 8;
const maximumItems = 30;
const maximumPortalBytes = 2 * 1024 * 1024;
const minimumScore = 45;
const freshFor = 45 * 864e5;
const workModes = { remote: "remote", hybrid: "hybrid", "on-site": "onsite" };
const text = (value, max = 300) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
const stamp = (value) => {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};
export function searchTerms(resume, profession) {
  const terms = [...resume.target_roles ?? [], profession, ...(resume.experiences ?? []).map((item) => item.title)].map((value) => text(value, 80)).filter((value) => Boolean(value));
  return [...new Map(terms.map((term) => [term.toLowerCase(), term])).values()].slice(0, maximumTerms);
}
export function portalPosting(row, discoveredAt) {
  const id = row.id;
  const role = text(row.name), company = text(row.careerPageName), link = text(row.jobUrl, 4096);
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || !role || !company || !link) return null;
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.gupy\.io$/.test(url.hostname)) return null;
  const published = stamp(row.publishedDate);
  if (published && Date.parse(discoveredAt) - Date.parse(published) > freshFor) return null;
  const city = text(row.city, 100), region = text(row.state, 100);
  return {
    company,
    role,
    platform: "Gupy",
    external_id: String(id),
    job_url: url.origin + "/jobs/" + id,
    employment_type: row.type === "vacancy_type_effective" ? "Efetivo" : null,
    work_mode: workModes[String(row.workplaceType)] ?? (row.isRemoteWork === true ? "remote" : null),
    location: [city, region].filter(Boolean).join(", ").slice(0, 300) || null,
    summary: text(typeof row.description === "string" ? row.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") : null, 1200),
    published_at: published,
    discovered_at: discoveredAt
  };
}
async function portalRows(response) {
  const type = response.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (!response.ok || type !== "application/json" || !response.body || Number(response.headers.get("Content-Length")) > maximumPortalBytes) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, body = "";
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumPortalBytes) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(body + decoder.decode())?.data;
    return Array.isArray(data) ? data : null;
  } finally {
    reader.releaseLock();
  }
}
export async function collectDailyFeed(db, account, {
  now = /* @__PURE__ */ new Date(),
  fetcher = fetch,
  verify = verifyJobPostings
} = {}) {
  const day = "auto-feed-" + new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Campo_Grande" }).format(now);
  const runId = day + "-" + now.toISOString().slice(11, 16).replace(":", "");
  if (await db.prepare(`SELECT 1 AS ok FROM praxis_feed_sync_runs WHERE account_id=? AND (id=? OR id LIKE ?)
    AND status IN ('complete','partial') AND NOT EXISTS (SELECT 1 FROM json_each(errors_json)
      WHERE json_extract(value,'$.code') IN ('source_search_incomplete','unverified_posting'))`).bind(account, day, day + "-%").first()) return { state: "already_collected" };
  if (await db.prepare("SELECT 1 AS ok FROM praxis_feed_sync_runs WHERE account_id=? AND id=?").bind(account, runId).first()) return { state: "already_attempted" };
  const { resume } = await getResume(db, account);
  const details = await getCareerDetails(db, account);
  const terms = searchTerms(resume, details.profession);
  if (!terms.length) return { state: "no_profile" };
  const discoveredAt = now.toISOString();
  const found = /* @__PURE__ */ new Map();
  let answered = 0;
  for (const term of terms) {
    try {
      const url = portal + "?" + new URLSearchParams({ jobName: term, limit: "30", offset: "0" });
      const response = await fetcher(url, { headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(8e3) });
      const rows = await portalRows(response);
      if (!rows) continue;
      answered++;
      for (const row of rows.slice(0, 30)) {
        const item = row && typeof row === "object" ? portalPosting(row, discoveredAt) : null;
        if (item) found.set(item.job_url, item);
      }
    } catch {
    }
  }
  if (!answered) return { state: "source_unavailable" };
  const months = experienceMonths(resume, now);
  const items = [...found.values()].map((item) => ({ item, match: matchOpportunity(item, resume, details, months) })).filter(({ match }) => match && match.fit && match.score >= minimumScore).sort((a, b) => b.match.score - a.match.score).slice(0, maximumItems).map(({ item, match }) => ({
    ...item,
    relevance: match.score,
    alignment_reason: match.reasons.join(" · ") || null,
    blockers: match.gaps.join(" · ") || null
  }));
  const issues = answered < terms.length ? [{ index: -1, code: "source_search_incomplete", message: "Some portal searches could not be completed." }] : [];
  const result = await ingestOpportunities(db, account, { schema_version: 1, run_id: runId, items }, false, verify, issues);
  const partial = issues.length > 0 || result.errors.some((issue) => issue.code === "unverified_posting");
  return { state: partial ? "partial" : "collected", searched: terms.length, answered, found: items.length, created: result.created, updated: result.updated, rejected: result.rejected };
}
