// Generated from web/radar/worker.mts by scripts/mail-runtime.mjs.
import { runNotificationHub } from "../../src/watchdog/notifications.mjs";
import { runWatchdogMail } from "../../src/watchdog/mail-store.mjs";
import { runWatchdog } from "../../src/watchdog/sentinel.mjs";
import { purgeExpiredRadar, purgeRemovedRadarSources, radarStatus, scanRadarSource } from "../../src/radar-catalog.mjs";
import { radarSources } from "../../src/radar-sources.mjs";
import { deliverRadar } from "../../src/radar-mail.mjs";
export async function runPersonalRadar(env, now, fetcher = fetch) {
  if (env.PRAXIS_PERSONAL_RADAR !== "true" || !env.PRAXIS_DB) return;
  const db = env.PRAXIS_DB;
  await purgeExpiredRadar(db, now);
  if (now.getUTCHours() >= 9) {
    const sources = radarSources(env);
    await purgeRemovedRadarSources(db, sources, now);
    for (let offset = 0; offset < sources.length; offset += 4) {
      await Promise.all(sources.slice(offset, offset + 4).map((source) => scanRadarSource(db, source, now, fetcher)));
    }
  }
  await deliverRadar(db, await radarStatus(db, now), now, {
    key: env.PRAXIS_RADAR_RESEND_KEY,
    from: env.PRAXIS_RADAR_FROM
  }, fetcher);
}
export default {
  scheduled(event, env, ctx) {
    const scheduled = new Date(event.scheduledTime);
    ctx.waitUntil(runPersonalRadar(env, scheduled));
    ctx.waitUntil(runWatchdog(env, scheduled).then(() => runNotificationHub(env)));
    ctx.waitUntil(runWatchdogMail(env));
  }
};
