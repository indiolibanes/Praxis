import { runNotificationHub } from '../../src/domain/watchdog/notifications';
import { runWatchdogMail } from '../../src/domain/watchdog/mail-store';
import { runWatchdog } from '../../src/domain/watchdog/sentinel';
import { purgeExpiredRadar, purgeRemovedRadarSources, radarStatus, scanRadarSource } from '../../src/domain/radar-catalog';
import { radarSources } from '../../src/domain/radar-sources';
import { deliverRadar } from '../../src/domain/radar-mail';

import type { Database } from '../../src/persistence-types';

type RadarEnvironment = Parameters<typeof radarSources>[0] & {
  PRAXIS_DB?: Database;
  PRAXIS_PERSONAL_RADAR?: string;
  PRAXIS_RADAR_RESEND_KEY?: string;
  PRAXIS_RADAR_FROM?: string;
};
type WorkerEnvironment = RadarEnvironment & Parameters<typeof runWatchdog>[0]
  & Parameters<typeof runNotificationHub>[0] & Parameters<typeof runWatchdogMail>[0];
type ScheduledEvent = { readonly scheduledTime: number };
type ExecutionContext = { waitUntil(task: Promise<unknown>): void };

export async function runPersonalRadar(env: RadarEnvironment, now: Date, fetcher = fetch) {
  if (env.PRAXIS_PERSONAL_RADAR !== 'true' || !env.PRAXIS_DB) return;
  const db = env.PRAXIS_DB;
  await purgeExpiredRadar(db, now);
  if (now.getUTCHours() >= 9) {
    const sources = radarSources(env);
    await purgeRemovedRadarSources(db, sources, now);
    for (let offset = 0; offset < sources.length; offset += 4) {
      await Promise.all(sources.slice(offset, offset + 4).map(source => scanRadarSource(db, source, now, fetcher)));
    }
  }
  await deliverRadar(db, await radarStatus(db, now), now, {
    key:env.PRAXIS_RADAR_RESEND_KEY, from:env.PRAXIS_RADAR_FROM,
  }, fetcher);
}

export default {
  scheduled(event: ScheduledEvent, env: WorkerEnvironment, ctx: ExecutionContext) {
    const scheduled = new Date(event.scheduledTime);
    ctx.waitUntil(runPersonalRadar(env, scheduled));
    ctx.waitUntil(runWatchdog(env, scheduled).then(() => runNotificationHub(env)));
    ctx.waitUntil(runWatchdogMail(env));
  },
};
