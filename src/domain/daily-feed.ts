import type { Database } from '../persistence-types';
import { matchOpportunity } from '../../web/share/src/scripts/praxis-match.js';
import { experienceMonths } from '../../shared/praxis-resume-assist.mjs';
import { getResume } from './resume';
import { getCareerDetails } from './personal-profile';
import { ingestOpportunities } from './opportunities';
import { verifyJobPostings } from './posting-availability';

// The daily collection for one account: search Gupy's public job portal for the roles on the résumé, keep the
// openings that fit, confirm each one on its own posting page and record them in the feed. Nothing is applied to.
const portal = 'https://portal.api.gupy.io/api/v1/jobs';
const maximumTerms = 8;
const maximumItems = 30;
const minimumScore = 45;
const freshFor = 45 * 86_400_000;
const workModes: Record<string, string> = { remote: 'remote', hybrid: 'hybrid', 'on-site': 'onsite' };

type PortalRow = Record<string, unknown>;
export type DailyFeedResult =
  | { state: 'already_collected' | 'no_profile' | 'source_unavailable' }
  | { state: 'collected'; found: number; created: number; updated: number; rejected: number };

const text = (value: unknown, max = 300) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
const stamp = (value: unknown) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};

export function searchTerms(resume: { target_roles?: string[]; experiences?: { title?: string }[] }, profession?: unknown) {
  const terms = [...resume.target_roles ?? [], profession, ...(resume.experiences ?? []).map(item => item.title)]
    .map(value => text(value, 80)).filter((value): value is string => Boolean(value));
  return [...new Map(terms.map(term => [term.toLowerCase(), term])).values()].slice(0, maximumTerms);
}

// The portal links to an encoded page; the canonical posting is /jobs/<id> on the employer's own Gupy site,
// which is also the form the availability check understands.
export function portalPosting(row: PortalRow, discoveredAt: string) {
  const id = row.id;
  const role = text(row.name), company = text(row.careerPageName), link = text(row.jobUrl, 4096);
  if (!Number.isSafeInteger(id) || !role || !company || !link) return null;
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:' || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.gupy\.io$/.test(url.hostname)) return null;
  const published = stamp(row.publishedDate);
  if (published && Date.parse(discoveredAt) - Date.parse(published) > freshFor) return null;
  const city = text(row.city, 100), region = text(row.state, 100);
  return {
    company, role, platform: 'Gupy', external_id: String(id), job_url: url.origin + '/jobs/' + id,
    work_mode: workModes[String(row.workplaceType)] ?? (row.isRemoteWork === true ? 'remote' : null),
    location: [city, region].filter(Boolean).join(', ').slice(0, 300) || null,
    summary: text(typeof row.description === 'string' ? row.description.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ') : null, 1200),
    published_at: published, discovered_at: discoveredAt,
  };
}

export async function collectDailyFeed(db: Database, account: string, {
  now = new Date(), fetcher = fetch as typeof fetch, verify = verifyJobPostings,
} = {}): Promise<DailyFeedResult> {
  // One recorded run a day. A day on which the source never answered records nothing, so a later attempt retries.
  const runId = 'auto-feed-' + new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Campo_Grande' }).format(now);
  if (await db.prepare('SELECT 1 AS ok FROM praxis_feed_sync_runs WHERE id=?').bind(runId).first()) return { state: 'already_collected' };
  const { resume } = await getResume(db, account);
  const details = await getCareerDetails(db, account) as Record<string, unknown>;
  const terms = searchTerms(resume, details.profession);
  if (!terms.length) return { state: 'no_profile' };

  const discoveredAt = now.toISOString();
  const found = new Map<string, NonNullable<ReturnType<typeof portalPosting>>>();
  let answered = 0;
  for (const term of terms) {
    try {
      const url = portal + '?' + new URLSearchParams({ jobName: term, limit: '30', offset: '0' });
      const response = await fetcher(url, { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
      if (!response.ok) { await response.body?.cancel(); continue; }
      const rows = (await response.json() as { data?: unknown }).data;
      if (!Array.isArray(rows)) continue;
      answered++;
      for (const row of rows.slice(0, 30)) {
        const item = row && typeof row === 'object' ? portalPosting(row as PortalRow, discoveredAt) : null;
        if (item) found.set(item.job_url, item);
      }
    } catch {
      // One failed search does not discard what the others found.
    }
  }
  if (!answered) return { state: 'source_unavailable' };

  const months = experienceMonths(resume, now);
  const items = [...found.values()]
    .map(item => ({ item, match: matchOpportunity(item, resume, details, months) }))
    .filter(({ match }) => match && match.fit && match.score >= minimumScore)
    .sort((a, b) => b.match!.score - a.match!.score)
    .slice(0, maximumItems)
    .map(({ item, match }) => ({ ...item, relevance: match!.score,
      alignment_reason: match!.reasons.join(' · ') || null, blockers: match!.gaps.join(' · ') || null }));
  const result = await ingestOpportunities(db, account, { schema_version: 1, run_id: runId, items }, false, verify);
  return { state: 'collected', found: items.length, created: result.created, updated: result.updated, rejected: result.rejected };
}
