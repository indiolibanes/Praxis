// Generated from mcp/remote/daily-feed.mts by scripts/mail-runtime.mjs.
import { prepareFreelanceDay } from "../../web/praxis/freelance-queue.mjs";
import { collectDailyFeed } from "../../src/daily-feed.mjs";
import { resolveAccount } from "../../src/accounts.mjs";
export const dailyFeedDue = (time) => [11, 13, 15].includes(new Date(time).getUTCHours()) && new Date(time).getUTCMinutes() < 5;
export const collectOpenings = (db, account, collect = collectDailyFeed) => collect(db, account);
export async function runDailyFeed(env, scheduledTime = Date.now(), collect = collectDailyFeed) {
  if (env.PRAXIS_DAILY_FEED !== "true" || !env.PRAXIS_APPLICATIONS_DB || !env.PRAXIS_MCP_OWNER_EMAIL || !dailyFeedDue(scheduledTime)) return;
  const owner = await resolveAccount(env.PRAXIS_APPLICATIONS_DB, env.PRAXIS_MCP_OWNER_EMAIL, env.PRAXIS_MCP_OWNER_EMAIL);
  if (owner?.role !== "owner") return;
  if (env.PRAXIS_FREELANCE_QUEUE_ENABLED === "true") {
    try {
      await prepareFreelanceDay(env.PRAXIS_APPLICATIONS_DB, owner.id, new Date(scheduledTime));
    } catch {
      console.warn("praxis freelance queue unavailable");
    }
  }
  const result = await collect(env.PRAXIS_APPLICATIONS_DB, owner.id, { now: new Date(scheduledTime) });
  console.log("praxis daily feed", JSON.stringify(result));
}
