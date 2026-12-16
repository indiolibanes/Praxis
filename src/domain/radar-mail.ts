import type { Database } from '../persistence-types';
import type { radarStatus } from './radar-catalog';
import type { Profile } from './radar-profile';

type Status = Awaited<ReturnType<typeof radarStatus>>;
type Recipient = Omit<Profile, 'email'> & { account_id: string; revision: number; email: string };
type Mail = { from: string; key: string };
type Delivery = {
  state: string; status: string; role: string; email_enabled: number; revision: number;
  current_revision: number; email: string; created_at: string; payload: string;
};
type Payload = { body: { from: string; to: string[]; subject: string; text: string }; identities: string[] };

import { normalizeEmail } from './accounts';
import { radarMatches } from './radar-catalog';
import { currentRadarDay, localSchedule } from './radar-profile';

export const radarOrigin = 'https://praxis.indiolibanes.dev';
const hour = 3_600_000;
const typeLabels: Record<string, string> = {clt:'CLT', pj:'PJ', gig:'Serviço avulso'};

async function queueDigest(db: Database, profile: Recipient, status: Status, now: Date, day: string, from: string) {
  const items = (await radarMatches(db, profile, now, profile.account_id)).slice(0, 10);
  const lines = [
    items.length ? 'Novas oportunidades para a sua busca' : 'Nenhuma oportunidade nova verificada para a sua busca.',
    '',
  ];
  if (status.counts.failed || status.counts.partial || status.counts.pending || !status.counts.complete) {
    lines.push('A consulta de hoje está incompleta. Confira as fontes na Praxis.', '');
  }
  if (!status.careersConfigured) lines.push('A coleta de vagas em páginas de carreira aguarda configuração.', '');
  if (status.marketplacePending.length) {
    lines.push('Integração pendente: ' + status.marketplacePending.join(', ') + '.', '');
  }
  for (const item of items) {
    lines.push(item.title + ' — ' + item.company,
      [item.city, item.uf, typeLabels[item.contract!] || 'Vínculo a confirmar', item.source].filter(Boolean).join(' · '));
    if (item.ends_on) lines.push('Prazo: ' + item.ends_on.split('-').reverse().join('/'));
    else if (item.ends_at) lines.push('Prazo: ' + new Intl.DateTimeFormat('pt-BR', {
      timeZone:profile.timezone, dateStyle:'short', timeStyle:'short',
    }).format(new Date(item.ends_at)));
    if (item.compensation) lines.push(item.compensation);
    if (item.eligibility) lines.push(item.eligibility);
    lines.push(item.url, '');
  }
  lines.push('Abrir o Radar Pessoal ou pausar estes e-mails: ' + radarOrigin + '/?view=radar');
  const body = {from, to:[profile.email], subject:'Seu Radar Pessoal da Praxis', text:lines.join('\n')};
  const payload = JSON.stringify({body, identities:items.map(item => item.identity)});
  await db.prepare(`INSERT INTO praxis_radar_deliveries(account_id,day,revision,state,payload,created_at)
    SELECT p.account_id,?,p.revision,'queued',?,? FROM praxis_radar_profiles p
    JOIN praxis_accounts a ON a.id=p.account_id
    WHERE p.account_id=? AND p.revision=? AND p.email_enabled=1 AND a.role='member' AND a.status='active'
    ON CONFLICT(account_id,day) DO NOTHING`)
    .bind(day, payload, now.toISOString(), profile.account_id, profile.revision).run();
}

export async function sendRadarDigest(db: Database, profile: Recipient, status: Status, now: Date, mail: Mail, fetcher = fetch) {
  const {day, hour:localHour} = localSchedule(now, profile.timezone);
  if (localHour < profile.hour || !normalizeEmail(profile.email)) return 'skipped';
  const current = () => db.prepare<Delivery>(`SELECT d.*, a.email, a.status, a.role, p.email_enabled, p.revision AS current_revision
    FROM praxis_radar_deliveries d
    JOIN praxis_radar_profiles p ON p.account_id=d.account_id
    JOIN praxis_accounts a ON a.id=d.account_id WHERE d.account_id=? AND d.day=?`)
    .bind(profile.account_id, day).first();
  let delivery = await current();
  if (!delivery) {
    await queueDigest(db, profile, status, now, day, mail.from);
    delivery = await current();
  }
  if (delivery?.state !== 'queued') return 'skipped';
  const {body, identities} = JSON.parse(delivery.payload) as Payload;
  // Keep the provider request identical on retries. Cancel a stale draft if
  // consent, the recipient, or the validity of a listed opportunity changed.
  const active = await db.prepare<{total: number}>(`SELECT COUNT(DISTINCT identity) AS total FROM praxis_radar_postings
    WHERE scan_day>=? AND unverified_at IS NULL AND (ends_at IS NULL OR ends_at>?)
    AND identity IN (SELECT value FROM json_each(?))`)
    .bind(currentRadarDay(now), now.toISOString(), JSON.stringify(identities)).first();
  delivery = await current();
  if (delivery?.state !== 'queued') return 'skipped';
  if (delivery.status !== 'active' || delivery.role !== 'member' || !delivery.email_enabled ||
      delivery.current_revision !== delivery.revision || body.to[0] !== delivery.email ||
      active!.total !== identities.length || now.getTime() - Date.parse(delivery.created_at) > 12 * hour) {
    await db.prepare(`UPDATE praxis_radar_deliveries SET state='abandoned',payload=NULL,finished_at=?
      WHERE account_id=? AND day=? AND state='queued'`).bind(now.toISOString(), profile.account_id, day).run();
    return 'abandoned';
  }
  const response = await fetcher('https://api.resend.com/emails', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(10_000),
    headers:{Authorization:'Bearer ' + mail.key, 'Content-Type':'application/json',
      'Idempotency-Key':'praxis-radar/' + profile.account_id + '/' + day},
    body:JSON.stringify(body),
  });
  await response.body?.cancel();
  if (!response.ok) return 'retry';
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO praxis_radar_notified(account_id,identity,notified_at)
      SELECT ?,value,? FROM json_each(?)`).bind(profile.account_id, now.toISOString(), JSON.stringify(identities)),
    db.prepare(`UPDATE praxis_radar_deliveries SET state='sent',payload=NULL,finished_at=?
      WHERE account_id=? AND day=? AND state='queued'`).bind(now.toISOString(), profile.account_id, day),
  ]);
  return 'sent';
}

export async function deliverRadar(db: Database, status: Status, now: Date, mail: { [K in keyof Mail]: Mail[K] | undefined }, fetcher?: typeof fetch) {
  await db.prepare(`UPDATE praxis_radar_deliveries SET state='abandoned',payload=NULL,finished_at=?
    WHERE state='queued' AND created_at<=?`).bind(now.toISOString(), new Date(now.getTime() - 12 * hour).toISOString()).run();
  if (!mail.key || !mail.from) return;
  const {results} = await db.prepare<{account_id: string; email: string; revision: number; settings: string}>(`SELECT p.account_id,p.settings,p.revision,a.email FROM praxis_radar_profiles p
    JOIN praxis_accounts a ON a.id=p.account_id
    WHERE p.email_enabled=1 AND a.role='member' AND a.status='active' ORDER BY p.account_id`).all();
  for (const row of results) {
    try {
      await sendRadarDigest(db, { ...JSON.parse(row.settings) as Omit<Profile, "email">, ...row }, status, now, mail as Mail, fetcher);
    } catch {
      console.warn('Praxis radar digest could not complete; retrying on the next scheduled run.');
    }
  }
}
