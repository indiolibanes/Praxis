import { collectRadarSource, marketplaceNames } from './radar-sources.mjs';
import { currentRadarDay, radarDay, rankRadarPostings, states, pilotStates } from './radar-profile.mjs';

const day = 86_400_000;
const columns = [
  'external_id','identity','url','title','company','uf','city','contract',
  'description','published_at','ends_at','ends_on','compensation','eligibility','verified_at',
];

export async function scanRadarSource(db, source, now, fetcher) {
  const stamp = now.toISOString();
  const scanDay = radarDay(now);
  const lease = new Date(now.getTime() - 15 * 60_000).toISOString();
  const claim = await db.prepare(`INSERT INTO praxis_radar_sources(id,label,kind,state,scan_day,checked_at)
    VALUES(?,?,?,'running',?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,
      kind=excluded.kind,state='running',scan_day=excluded.scan_day,checked_at=excluded.checked_at
    WHERE praxis_radar_sources.checked_at < excluded.checked_at
      AND (praxis_radar_sources.scan_day < excluded.scan_day OR praxis_radar_sources.state <> 'complete')
      AND (praxis_radar_sources.state <> 'running' OR praxis_radar_sources.checked_at <= ?)
    RETURNING observed_at`).bind(source.id, source.label, source.kind, scanDay, stamp, lease).all();
  if (!claim.results.length) return 'skipped';

  const ownsClaim = "EXISTS(SELECT 1 FROM praxis_radar_sources WHERE id=? AND checked_at=? AND state='running')";
  const finish = (state, observed = null) => db.prepare(`UPDATE praxis_radar_sources
    SET state=?, observed_at=COALESCE(?,observed_at) WHERE id=? AND checked_at=? AND state='running'`)
    .bind(state, observed, source.id, stamp);
  try {
    const {items, complete, checkedAt} = await collectRadarSource(source, now, fetcher);
    if (claim.results[0].observed_at && checkedAt < claim.results[0].observed_at) throw new Error('Out-of-order source snapshot');
    // Partner snapshots may lag the scheduled time. Keep their real verification day
    // so old announcements do not enter today's digest as newly verified.
    const verifiedDay = radarDay(new Date(checkedAt));
    const live = items.filter(item => item.url).map(item => ({...item, verified_at:checkedAt}));
    const closed = items.filter(item => item.closed).map(item => item.external_id);
    const inconclusive = items.filter(item => item.inconclusive).map(item => item.external_id);
    const state = complete ? 'complete' : 'partial';
    const queries = [];
    if (live.length) {
      queries.push(db.prepare(`INSERT INTO praxis_radar_postings(source_id,${columns},checked_at,scan_day)
        SELECT ?,${columns.map(name => "json_extract(value,'$." + name + "')").join(',')},?,?
        FROM json_each(?) WHERE ${ownsClaim}
        ON CONFLICT(source_id,external_id) DO UPDATE SET
          ${columns.slice(1).map(name => name + '=excluded.' + name).join(',')},
          checked_at=excluded.checked_at, scan_day=excluded.scan_day, unverified_at=NULL`)
        .bind(source.id, stamp, verifiedDay, JSON.stringify(live), source.id, stamp));
    }
    if (closed.length) {
      queries.push(db.prepare(`DELETE FROM praxis_radar_postings WHERE source_id=?
        AND external_id IN(SELECT value FROM json_each(?)) AND ${ownsClaim}`)
        .bind(source.id, JSON.stringify(closed), source.id, stamp));
    }
    if (inconclusive.length) {
      queries.push(db.prepare(`UPDATE praxis_radar_postings SET unverified_at=? WHERE source_id=?
        AND external_id IN(SELECT value FROM json_each(?)) AND ${ownsClaim}`)
        .bind(checkedAt, source.id, JSON.stringify(inconclusive), source.id, stamp));
    }
    if (complete) {
      queries.push(db.prepare(`DELETE FROM praxis_radar_postings WHERE source_id=? AND checked_at<>? AND ${ownsClaim}`)
        .bind(source.id, stamp, source.id, stamp));
    }
    const result = await db.batch([...queries, finish(state, checkedAt)]);
    return result.at(-1).meta.changes === 1 ? state : 'skipped';
  } catch {
    const result = await finish('failed').run();
    return result.meta.changes === 1 ? 'failed' : 'skipped';
  }
}

export async function purgeExpiredRadar(db, now) {
  await db.prepare('DELETE FROM praxis_radar_postings WHERE ends_at<=?').bind(now.toISOString()).run();
}

export async function radarStatus(db, now) {
  const {results} = await db.prepare(`SELECT id,label,kind,state,scan_day,checked_at FROM praxis_radar_sources ORDER BY label`).all();
  return regionalRadarStatus(results, now);
}

export function regionalRadarStatus(results, now, regions) {
  if (regions) {
    const requested = new Set(regions.map(uf => 'pncp-' + uf.toLowerCase()));
    results = results.filter(source => source.kind !== 'pncp' || requested.has(source.id));
    for (const source of results) requested.delete(source.id);
    for (const id of requested) results.push({ id, label:'PNCP · ' + id.slice(-2).toUpperCase(), kind:'pncp', state:'pending' });
  }
  const today = currentRadarDay(now);
  const counts = {complete:0, partial:0, failed:0, pending:0};
  for (const row of results) counts[row.scan_day !== today || row.state === 'running' ? 'pending' : row.state]++;
  return {
    counts, sources:results, careersConfigured:results.some(row => row.kind !== 'pncp'),
    marketplacePending:marketplaceNames.filter(name => !results.some(row => row.label.toLowerCase() === name.toLowerCase())),
  };
}

export async function requestedRadarStates(db, allowOwner) {
  const {results} = await db.prepare(`SELECT DISTINCT region.value AS uf
    FROM praxis_radar_profiles p JOIN praxis_accounts a ON a.id=p.account_id
    JOIN json_each(p.settings, '$.states') region
    WHERE a.status='active' AND (a.role='member' OR (? AND a.role='owner'))`).bind(Number(allowOwner)).all();
  return [...new Set([...pilotStates, ...results.map(row => row.uf).filter(uf => states.includes(uf))])];
}

export async function radarMatches(db, profile, now, account) {
  const forEmail = Boolean(account);
  const since = currentRadarDay(forEmail ? now : new Date(now.getTime() - day));
  const {results} = await db.prepare(`SELECT p.*, s.label AS source FROM praxis_radar_postings p
    JOIN praxis_radar_sources s ON s.id=p.source_id
    WHERE p.scan_day>=? AND p.unverified_at IS NULL AND (p.ends_at IS NULL OR p.ends_at>?)
    AND p.uf IN(SELECT value FROM json_each(?))
    AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM praxis_radar_notified n WHERE n.account_id=? AND n.identity=p.identity))
    ORDER BY p.checked_at DESC, p.source_id, p.external_id LIMIT 6000`)
    .bind(since, now.toISOString(), JSON.stringify(profile.states), account ?? null, account ?? null).all();
  return rankRadarPostings(results, profile);
}

export async function purgeRemovedRadarSources(db, sources, now) {
  const configured = JSON.stringify(sources.map(source => source.id));
  await db.prepare(`DELETE FROM praxis_radar_sources
    WHERE id NOT IN (SELECT value FROM json_each(?)) AND checked_at<?`).bind(configured, now.toISOString()).run();
}
