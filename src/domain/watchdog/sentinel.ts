import type { Database } from '../../persistence-types';
import type { Subscription, Preferences } from './model';

type Schedule = Pick<Preferences, 'timeZone' | 'offsets'>;
type Snapshot = { id: string; revision: number; data: string; requestHash?: string; updatedAt?: string };
type ScanRow = Snapshot & { account_id: string; preferences: string | null };

import { purgeDigests } from './notifications';
import { purgeMailEvidence } from './mail-store';
import { addDays, canRenew, daysBetween, defaultSettings, localDay, nextCycle, renewalAt } from './model';

export function dueAlerts(subscription: Subscription, settings: Schedule, now: Date) {
  const today = localDay(now,settings.timeZone);
  const offsets = subscription.offsets ?? settings.offsets;
  const cycle = canRenew(subscription) ? nextCycle(subscription,today) : null;
  const renewal = cycle == null ? null : renewalAt(subscription,cycle);
  const events = [
    ['renewal',renewal],
    ['trial',subscription.status === 'trial' ? subscription.trialEndOn : null],
  ] as const;
  return events.flatMap(([kind,on]) => {
    if (!on || on < today || (kind === 'renewal' && subscription.accessEndsOn && on >= subscription.accessEndsOn)) return [];
    const days = daysBetween(today,on);
    const offsetDays = offsets.filter(offset => days <= offset).at(-1);
    if (offsetDays == null) return [];
    return [{kind,on,offsetDays,severity:days <= 1 ? 'critical' : days <= 3 ? 'urgent' : days <= 7 ? 'attention' : 'info'}];
  });
}

export function insertAlerts(db: Database, account: string, record: Snapshot, settings: Schedule, now: Date) {
  return dueAlerts(JSON.parse(record.data),settings,now).map(alert => {
    const at = now.toISOString();
    // Check the scanned revision again so a concurrent edit cannot resurrect an old date.
    const condition = record.requestHash ? ' AND request_hash=?' : record.updatedAt ? ' AND updated_at=? AND data=?' : '';
    const args = record.requestHash ? [record.requestHash] : record.updatedAt ? [record.updatedAt,record.data] : [];
    return db.prepare(`INSERT INTO praxis_watchdog_alerts(
      account_id,subscription_id,kind,due_on,offset_days,severity,created_at,updated_at)
      SELECT account_id,id,?,?,?,?,?,? FROM praxis_watchdog_subscriptions
      WHERE account_id=? AND id=? AND revision=?${condition}
      AND EXISTS (SELECT 1 FROM praxis_accounts WHERE id=? AND status='active')
      ON CONFLICT(account_id,subscription_id,kind,due_on,offset_days) DO NOTHING`)
      .bind(alert.kind,alert.on,alert.offsetDays,alert.severity,at,at,account,record.id,record.revision,...args,account);
  });
}

async function sweep(db: Database, now: Date) {
  let afterAccount = '';
  let afterId = '';
  for (;;) {
    const { results } = await db.prepare<ScanRow>(`SELECT sub.account_id,sub.id,sub.revision,sub.data,settings.data AS preferences
      FROM praxis_watchdog_subscriptions sub JOIN praxis_accounts account ON account.id=sub.account_id
      LEFT JOIN praxis_watchdog_settings settings ON settings.account_id=sub.account_id
      WHERE (sub.account_id,sub.id)>(?,?) AND account.status='active'
      ORDER BY sub.account_id,sub.id LIMIT 40`).bind(afterAccount,afterId).all();
    if (!results.length) break;
    const writes = results.flatMap(row => insertAlerts(db,row.account_id,row,row.preferences ? JSON.parse(row.preferences) : defaultSettings,now));
    if (writes.length) await db.batch(writes);
    ({account_id:afterAccount,id:afterId} = results.at(-1)!);
    if (results.length < 40) break;
  }
}

async function purge(db: Database, now: Date) {
  const at = now.toISOString();
  const defaultCutoff = addDays(at.slice(0,10),-defaultSettings.retentionDays);
  for (const [table, timeColumn] of [['praxis_watchdog_alerts','updated_at'],['praxis_watchdog_audit','at']]) {
    const historical = table === 'praxis_watchdog_alerts' ? ' AND due_on<?' : '';
    await db.prepare(`DELETE FROM ${table} AS record
      WHERE ${timeColumn}<COALESCE((
        SELECT date(?, '-' || json_extract(data,'$.retentionDays') || ' days')
        FROM praxis_watchdog_settings WHERE account_id=record.account_id),?)${historical}`)
      .bind(at,defaultCutoff,...(historical ? [addDays(at.slice(0,10),-1)] : [])).run();
  }
  await purgeMailEvidence(db,now);
  await purgeDigests(db,now);
  await db.prepare('DELETE FROM praxis_watchdog_runs WHERE scheduled_at<?').bind(addDays(at.slice(0,10),-30)).run();
}

export async function runWatchdog(env: { PRAXIS_WATCHDOG_ENABLED?: string; PRAXIS_DB?: Database }, scheduled: Date, now = new Date()) {
  if (env.PRAXIS_WATCHDOG_ENABLED !== 'true' || !env.PRAXIS_DB) return;
  const db = env.PRAXIS_DB;
  const scheduledAt = scheduled.toISOString();
  const stale = new Date(+now - 30*60_000).toISOString();
  for (let attempt = 0; attempt < 2; attempt++) {
    const at = now.toISOString();
    const claim = await db.prepare<{ attempts: number }>(`INSERT INTO praxis_watchdog_runs VALUES(?,'running',1,?)
      ON CONFLICT(scheduled_at) DO UPDATE SET status='running',attempts=attempts+1,updated_at=excluded.updated_at
      WHERE attempts<3 AND (status='failed' OR (status='running' AND updated_at<?))
      RETURNING attempts`).bind(scheduledAt,at,stale).first();
    if (!claim) return;
    try {
      await sweep(db,now);
      if (now.getUTCHours() === 6) await purge(db,now);
      await db.prepare(`UPDATE praxis_watchdog_runs SET status='completed',updated_at=?
        WHERE scheduled_at=? AND attempts=?`).bind(at,scheduledAt,claim.attempts).run();
      return;
    } catch {
      await db.prepare(`UPDATE praxis_watchdog_runs SET status='failed',updated_at=?
        WHERE scheduled_at=? AND attempts=?`).bind(at,scheduledAt,claim.attempts).run();
    }
  }
  throw new Error('watchdog_run_failed');
}
