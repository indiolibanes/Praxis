import { purgeExpiredRadar, purgeRemovedRadarSources, radarStatus, requestedRadarStates, scanRadarSource } from '../../src/radar-catalog.mjs';
import { radarSources } from '../../src/radar-sources.mjs';
import { deliverRadar } from '../../src/radar-mail.mjs';
import { pilotStates, radarDay } from '../../src/radar-profile.mjs';

export async function runPersonalRadar(env, now, fetcher = fetch) {
  if (env.PRAXIS_PERSONAL_RADAR !== 'true' || !env.PRAXIS_DB) return;
  const db = env.PRAXIS_DB;
  const allowOwner = env.PRAXIS_RADAR_OWNER_ENABLED === 'true';
  await purgeExpiredRadar(db, now);
  if (now.getUTCHours() >= 9) {
    const sources = radarSources(env, await requestedRadarStates(db, allowOwner));
    await purgeRemovedRadarSources(db, sources, now);
    const past = new Map((await radarStatus(db, now)).sources.map(source => [source.id, source]));
    const day = radarDay(now);
    const regular = sources.filter(source => source.kind !== 'pncp' || pilotStates.includes(source.uf));
    // Check at most five additional states per tick. Give unchecked regions
    // precedence over retries and rotate the oldest retry to the front.
    const extra = sources.filter(source => source.kind === 'pncp' && !pilotStates.includes(source.uf)
      && !(past.get(source.id)?.scan_day === day && past.get(source.id)?.state === 'complete'))
      .sort((a, b) => (past.get(a.id)?.checked_at ?? '').localeCompare(past.get(b.id)?.checked_at ?? ''))
      .slice(0, 5);
    const due = [...regular, ...extra];
    for (let offset = 0; offset < due.length; offset += 4) {
      await Promise.all(due.slice(offset, offset + 4).map(source => scanRadarSource(db, source, now, fetcher)));
    }
  }
  await deliverRadar(db, await radarStatus(db, now), now, {
    key:env.PRAXIS_RADAR_RESEND_KEY, from:env.PRAXIS_RADAR_FROM, allowOwner,
  }, fetcher);
}

export default {
  scheduled(event, env, ctx) {
    ctx.waitUntil(runPersonalRadar(env, new Date(event.scheduledTime)));
  },
};
