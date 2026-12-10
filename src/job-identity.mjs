import { canonicalizeJobUrl } from './validation.mjs';

export function normalizedLabel(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function normalizedPlatform(value) {
  const label = normalizedLabel(value);
  return label === 'trampos co' ? 'trampos' : label;
}

export function jobIdentity(url, platform, externalId) {
  const canonical = url ? canonicalizeJobUrl(url) : null;
  const parsed = canonical && new URL(canonical);
  const trampos = parsed?.hostname === 'trampos.co' && !parsed.port
    && /^\/oportunidades\/(\d+)(?:-[^/]+)?\/?$/.exec(parsed.pathname);
  const gupy = parsed && /^[a-z0-9-]+\.gupy\.io$/.test(parsed.hostname) && !parsed.port
    && /^\/jobs\/(\d+)\/?$/.exec(parsed.pathname);
  if (trampos) return { canonical, key: 'trampos:' + trampos[1] };
  if (gupy) return { canonical, key: parsed.hostname + ':' + gupy[1] };
  const board = normalizedPlatform(platform);
  return { canonical, key: board && externalId ? board + ':' + externalId : null };
}

export function sameJob(left, right) {
  return Boolean((left.key && left.key === right.key)
    || (left.canonical && left.canonical === right.canonical));
}

export function applicationIdentity(row) {
  try {
    return jobIdentity(row.canonical_url || row.job_url, row.platform_name, row.external_job_id);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return jobIdentity(null, row.platform_name, row.external_job_id);
  }
}

export async function applicationCandidates(db, account) {
  if (typeof account !== 'string' || !account) throw new TypeError('Account required');
  const { results } = await db.prepare(`SELECT a.id, a.reference_number, a.role, a.job_url, a.canonical_url,
    a.external_job_id, a.merged_into_id, a.revision, a.submitted_at, a.status,
    p.name AS platform_name, c.name AS company_name
    FROM applications a JOIN companies c ON c.id=a.company_id LEFT JOIN platforms p ON p.id=a.platform_id
    WHERE a.account_id=?`).bind(account).all();
  return results;
}

// An application counts as sent once it has a submission date or any status reached only after sending it.
const sentStatuses = new Set(['submitted', 'screening', 'interview', 'technical_assessment', 'offer', 'rejected', 'withdrawn', 'hired', 'closed_without_response']);
export const applicationSent = row => Boolean(row.submitted_at) || sentStatuses.has(row.status);

export function matchingApplications(rows, identity) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const matches = new Map();
  for (const row of rows) {
    if (!sameJob(identity, applicationIdentity(row))) continue;
    let target = row;
    while (target?.merged_into_id) target = byId.get(target.merged_into_id);
    if (target) matches.set(target.id, target);
  }
  return [...matches.values()];
}
