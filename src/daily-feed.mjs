// Generated from src/domain/daily-feed.ts by scripts/domain-runtime.mjs.
import { matchOpportunity } from "../web/share/src/scripts/praxis-match.js";
import { experienceMonths } from "../shared/praxis-resume-assist.mjs";
import { getResume } from "./resume.mjs";
import { getCareerDetails } from "./personal-profile.mjs";
import { ingestOpportunities } from "./opportunities.mjs";
import { verifyJobPostings } from "./posting-availability.mjs";
const portal = "https://portal.api.gupy.io/api/v1/jobs";
const maximumTerms = 8;
const maximumItems = 30;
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
  if (!Number.isSafeInteger(id) || !role || !company || !link) return null;
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.gupy\.io$/.test(url.hostname)) return null;
  const published = stamp(row.publishedDate);
  if (published && Date.parse(discoveredAt) - Date.parse(published) > freshFor) return null;
  const city = text(row.city, 100), region = text(row.state, 100);
  return {
    company,
    role,
    platform: "Gupy",
    external_id: String(id),
    job_url: url.origin + "/jobs/" + id,
    work_mode: workModes[String(row.workplaceType)] ?? (row.isRemoteWork === true ? "remote" : null),
    location: [city, region].filter(Boolean).join(", ").slice(0, 300) || null,
    summary: text(typeof row.description === "string" ? row.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") : null, 1200),
    published_at: published,
    discovered_at: discoveredAt
  };
}
export async function collectDailyFeed(db, account, {
  now = /* @__PURE__ */ new Date(),
  fetcher = fetch,
  verify = verifyJobPostings
} = {}) {
  const runId = "auto-feed-" + new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Campo_Grande" }).format(now);
  if (await db.prepare("SELECT 1 AS ok FROM praxis_feed_sync_runs WHERE id=?").bind(runId).first()) return { state: "already_collected" };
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
      if (!response.ok) {
        await response.body?.cancel();
        continue;
      }
      const rows = (await response.json()).data;
      if (!Array.isArray(rows)) continue;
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
  const result = await ingestOpportunities(db, account, { schema_version: 1, run_id: runId, items }, false, verify);
  return { state: "collected", found: items.length, created: result.created, updated: result.updated, rejected: result.rejected };
}
