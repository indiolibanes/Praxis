// Generated from src/domain/career-boards.ts by scripts/domain-runtime.mjs.
import { readJson } from "./radar-sources.mjs";
import { canonicalizeJobUrl } from "./validation.mjs";
const boards = [
  { company: "Welo Global", platform: "Lever", slug: "weloglobal", url: "https://api.lever.co/v0/postings/weloglobal?mode=json&location=Brazil&limit=50" },
  { company: "RWS", platform: "Lever", slug: "rws", url: "https://api.lever.co/v0/postings/rws?mode=json" },
  { company: "Sezzle", platform: "Greenhouse", slug: "sezzle", url: "https://boards-api.greenhouse.io/v1/boards/sezzle/jobs" }
];
const brazil = /\b(?:brazil|brasil|brazilian portuguese|portuguese \(br\))\b/i;
const senior = /\b(?:senior|s[eê]nior|sr|staff|principal|director|lead|manager)\b/i;
const writing = /linguist|literatur|translat|\b(?:writer|editor|copywriting|storyteller|roteirista|redator)\b/i;
const technical = /automat|\b(?:rpa|qa|junior software|junior developer)\b/i;
const annotation = /annotat|labeling|ai (?:train|evaluat)|data rater|quality (?:rater|coordinator)|search quality/i;
const exclude = /talent (?:pool|community|network)|\bnetwork\b.*\bportuguese\b|subject matter expert/i;
const outsideProfile = /\b(?:german|italian|spanish|french|japanese|chinese|korean|patent|accounting experience)\b/i;
function opportunity(board, row, discoveredAt) {
  const lever = board.platform === "Lever";
  const title = lever ? row.text : row.title;
  const rawLocation = lever ? row.categories?.location : row.location?.name;
  const all = row.categories?.allLocations;
  const locations = [rawLocation, ...Array.isArray(all) ? all : []].filter((value) => typeof value === "string");
  const location = [...new Set(locations)].join(" / ");
  if (typeof title !== "string" || !title.trim() || title.length > 300 || senior.test(title) || outsideProfile.test(title)) return null;
  if (exclude.test(title) && !writing.test(title)) return null;
  if (!brazil.test(title + " " + location) || !(lever ? row.workplaceType === "remote" : /\bremote\b/i.test(location))) return null;
  const area = writing.test(title) ? "Escrita e linguagem" : technical.test(title) ? "Software e automação" : annotation.test(title) ? "Dados e IA" : null;
  if (!area) return null;
  const id = String(row.id);
  const prefix = lever ? "https://jobs.lever.co/" + board.slug + "/" : "https://job-boards.greenhouse.io/" + board.slug + "/jobs/";
  if (!(lever ? /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i : /^\d+$/).test(id)) return null;
  const jobUrl = prefix + id;
  if (canonicalizeJobUrl(lever ? row.hostedUrl : row.absolute_url) !== jobUrl) return null;
  return {
    company: board.company,
    role: title,
    platform: board.platform,
    external_id: id,
    job_url: jobUrl,
    work_mode: "remote",
    location: location.slice(0, 300),
    professional_area: area,
    discovered_at: discoveredAt
  };
}
export async function discoverCareerOpportunities(fetcher = fetch, now = /* @__PURE__ */ new Date()) {
  const discoveredAt = now.toISOString();
  const signal = AbortSignal.timeout(8e3);
  const results = await Promise.allSettled(boards.map(async (board) => {
    const body = await readJson(await fetcher(board.url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal
    }));
    const rows = board.platform === "Lever" ? body : body?.jobs;
    if (!Array.isArray(rows) || rows.length > 500) throw new Error("Invalid board response");
    const items = [];
    for (const row of rows) {
      try {
        const item = opportunity(board, row, discoveredAt);
        if (item) items.push(item);
      } catch {
      }
    }
    return items.slice(0, 8);
  }));
  const found = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const failed = results.filter((result) => result.status === "rejected").length;
  return { items: [...new Map(found.map((item) => [item.job_url, item])).values()], checkedSources: boards.length - failed, failedSources: failed };
}
