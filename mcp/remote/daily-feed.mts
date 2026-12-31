import { prepareFreelanceDay } from '../../web/praxis/freelance-queue.mjs';
import { collectDailyFeed } from '../../src/domain/daily-feed';
import { resolveAccount } from '../../src/domain/accounts';
import type { Database } from '../../src/persistence-types';

type Environment = { PRAXIS_DAILY_FEED?: string; PRAXIS_FREELANCE_QUEUE_ENABLED?: string; PRAXIS_MCP_OWNER_EMAIL?: string; PRAXIS_APPLICATIONS_DB?: Database };

// The cron fires every five minutes; collection is attempted at 07:00, 09:00 and 11:00 in Mato Grosso do Sul.
export const dailyFeedDue = (time: number) => [11, 13, 15].includes(new Date(time).getUTCHours()) && new Date(time).getUTCMinutes() < 5;

/** Collects on request, for the signed-in owner. The daily guard still applies. */
export const collectOpenings = (db: Database, account: string, collect = collectDailyFeed) => collect(db, account);

export async function runDailyFeed(env: Environment, scheduledTime = Date.now(), collect = collectDailyFeed) {
  if (env.PRAXIS_DAILY_FEED !== 'true' || !env.PRAXIS_APPLICATIONS_DB || !env.PRAXIS_MCP_OWNER_EMAIL || !dailyFeedDue(scheduledTime)) return;
  const owner = await resolveAccount(env.PRAXIS_APPLICATIONS_DB, env.PRAXIS_MCP_OWNER_EMAIL, env.PRAXIS_MCP_OWNER_EMAIL);
  if (owner?.role !== 'owner') return;
  // A missing freelance migration must not interrupt the traditional job feed.
  if (env.PRAXIS_FREELANCE_QUEUE_ENABLED === 'true') {
    try {
      await prepareFreelanceDay(env.PRAXIS_APPLICATIONS_DB, owner.id, new Date(scheduledTime));
    } catch {
      console.warn('praxis freelance queue unavailable');
    }
  }
  const result = await collect(env.PRAXIS_APPLICATIONS_DB, owner.id, { now: new Date(scheduledTime) });
  console.log('praxis daily feed', JSON.stringify(result));
}
