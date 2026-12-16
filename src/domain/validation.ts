/** Pure validation utilities; no network access is performed for supplied URLs. */
export const STATUSES = Object.freeze(['discovered','evaluating','preparing','submitted','screening','interview','technical_assessment','offer','rejected','withdrawn','hired','closed_without_response','archived']);
const TRACKING = /^(utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid)$/i;
export function canonicalizeJobUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096) throw new TypeError('Invalid job URL');
  let url;
  try { url = new URL(value); } catch { throw new TypeError('Invalid job URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new TypeError('Only HTTP(S) URLs without credentials are allowed');
  if (url.hostname === 'www.trampos.co') url.hostname = 'trampos.co';
  if (url.hostname === 'trampos.co' && !url.port) {
    const posting = /^\/oportunidades\/(\d+)(?:-[^/]+)?\/?$/.exec(url.pathname);
    if (posting) url.pathname = '/oportunidades/' + posting[1];
  }
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.toString();
}
export function validateApplication(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Application must be an object');
  const input = value as Record<string, unknown>;
  const company = typeof input.company === 'string' ? input.company.trim() : '';
  const role = typeof input.role === 'string' ? input.role.trim() : '';
  if (!company || company.length > 300 || !role || role.length > 300) throw new TypeError('Company and role are required and must be at most 300 characters');
  const status = input.status ?? 'discovered';
  if (typeof status !== 'string' || !STATUSES.includes(status)) throw new TypeError('Invalid status');
  const job_url = input.job_url == null || input.job_url === '' ? null : input.job_url;
  if (job_url !== null && typeof job_url !== 'string') throw new TypeError('Invalid job URL');
  const canonical_url = job_url === null ? null : canonicalizeJobUrl(job_url);
  return {company, role, status, job_url, canonical_url};
}
