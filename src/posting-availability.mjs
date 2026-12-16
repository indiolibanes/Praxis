// Generated from src/domain/posting-availability.ts by scripts/domain-runtime.mjs.
const unavailable = "unverified_posting";
const inactive = "inactive_posting";
const maxBytes = 384 * 1024;
const brazilDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
const gupyHost = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.gupy\.io$/;
const leverHosts = /* @__PURE__ */ new Map([
  ["jobs.lever.co", "api.lever.co"],
  ["jobs.eu.lever.co", "api.eu.lever.co"]
]);
function gupyStatus(html, url, id, now) {
  const script = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  const page = script && JSON.parse(script[1])?.props?.pageProps;
  const job = page?.job;
  if (String(job?.id) !== id || page.canonicalUrl !== url.href) return unavailable;
  if (["closed", "canceled", "cancelled", "unpublished", "archived"].includes(job.status)) return inactive;
  if (job.status !== "published") return unavailable;
  const today = brazilDate.format(now);
  const dates = [job.registerEndDate, job.expiresAt].filter((value) => value != null);
  if (dates.some((date) => typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) return unavailable;
  if (dates.some((date) => date < today)) return inactive;
  const applyPath = "/candidates/jobs/" + id + "/apply";
  const links = html.matchAll(/<a\s[^>]*>/gi);
  for (const [tag] of links) {
    if (!/\sdata-testid=["'](?:job-cta-link|apply-link)["']/i.test(tag)) continue;
    const path = tag.match(/\shref=["']([^"']+)["']/i)?.[1].split("?")[0];
    if (path === applyPath) return "open";
  }
  return unavailable;
}
function postingProbe(value, now) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const lever = leverHosts.get(url.hostname);
  if (lever) {
    const match = url.pathname.match(/^\/([a-z0-9_-]{1,100})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i);
    if (!match) return null;
    const [, tenant, id] = match;
    const hosted = url.origin + "/" + tenant + "/" + id;
    return {
      url: "https://" + lever + "/v0/postings/" + tenant + "/" + id + "?mode=json",
      type: "application/json",
      check: (text) => {
        const job = JSON.parse(text);
        return job?.id === id && job.hostedUrl === hosted && job.applyUrl === hosted + "/apply" ? "open" : unavailable;
      }
    };
  }
  if (["boards.greenhouse.io", "job-boards.greenhouse.io"].includes(url.hostname)) {
    const match = url.pathname.match(/^\/([a-z0-9_-]{1,100})\/jobs\/(\d{1,20})\/?$/);
    if (!match) return null;
    const [, board, id] = match;
    return {
      url: "https://boards-api.greenhouse.io/v1/boards/" + board + "/jobs/" + id,
      type: "application/json",
      check: (text) => {
        const job = JSON.parse(text);
        return String(job?.id) === id && typeof job.title === "string" && job.title.trim() ? "open" : unavailable;
      }
    };
  }
  if (gupyHost.test(url.hostname)) {
    const id = url.pathname.match(/^\/jobs\/(\d{1,20})\/?$/)?.[1];
    if (!id) return null;
    const direct = new URL("/jobs/" + id, url.origin);
    return { url: direct.href, type: "text/html", check: (text) => gupyStatus(text, direct, id, now) };
  }
  return null;
}
async function readPosting(response) {
  if (!response.body || Number(response.headers.get("Content-Length")) > maxBytes) {
    await response.body?.cancel();
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return "";
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
export async function verifyJobPostings(urls, { fetcher = fetch, now = Date.now(), signal = AbortSignal.timeout(8e3) } = {}) {
  const unique = [...new Set(urls)];
  const results = /* @__PURE__ */ new Map();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, unique.length) }, async () => {
    for (let index = next++; index < unique.length; index = next++) {
      const value = unique[index];
      let result = unavailable;
      try {
        const probe = postingProbe(value, now);
        if (probe && !signal.aborted) {
          const response = await fetcher(probe.url, {
            headers: { Accept: probe.type, "Cache-Control": "no-cache" },
            redirect: "manual",
            cache: "no-store",
            signal
          });
          const type = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
          if (response.status === 200 && type === probe.type) {
            result = probe.check(await readPosting(response));
          } else {
            await response.body?.cancel();
            if ([404, 410].includes(response.status)) result = inactive;
          }
        }
      } catch {
      }
      results.set(value, result);
    }
  }));
  return results;
}
export function onlyAvailabilityRejections(result) {
  return result?.rejected > 0 && result.errors?.length === result.rejected && result.errors.every((error) => error.code === inactive || error.code === unavailable);
}
