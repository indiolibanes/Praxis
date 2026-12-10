import { normalizeEmail } from './accounts.mjs';
import { radarMatches, regionalRadarStatus } from './radar-catalog.mjs';
import { currentRadarDay, localSchedule } from './radar-profile.mjs';

export const radarOrigin = 'https://praxis.indiolibanes.dev';
const hour = 3_600_000;
const typeLabels = {clt:'CLT', pj:'PJ', gig:'Serviço avulso'};

async function queueDigest(db, profile, status, now, day, mail) {
  status = regionalRadarStatus(status.sources, now, profile.states);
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
      [item.city, item.uf, typeLabels[item.contract] || 'Vínculo a confirmar', item.source].filter(Boolean).join(' · '));
    if (item.ends_on) lines.push('Prazo: ' + item.ends_on.split('-').reverse().join('/'));
    else if (item.ends_at) lines.push('Prazo: ' + new Intl.DateTimeFormat('pt-BR', {
      timeZone:profile.timezone, dateStyle:'short', timeStyle:'short',
    }).format(new Date(item.ends_at)));
    if (item.compensation) lines.push(item.compensation);
    if (item.eligibility) lines.push(item.eligibility);
    lines.push(item.url, '');
  }
  lines.push('Abrir o Radar Pessoal ou pausar estes e-mails: ' + radarOrigin + '/?view=radar');
  const body = {from:mail.from, to:[profile.email], subject:'Seu Radar Pessoal da Praxis', text:lines.join('\n')};
  const payload = JSON.stringify({body, identities:items.map(item => item.identity)});
  await db.prepare(`INSERT INTO praxis_radar_deliveries(account_id,day,revision,state,payload,created_at)
    SELECT p.account_id,?,p.revision,'queued',?,? FROM praxis_radar_profiles p
    JOIN praxis_accounts a ON a.id=p.account_id
    WHERE p.account_id=? AND p.revision=? AND p.email_enabled=1
      AND (a.role='member' OR (? AND a.role='owner')) AND a.status='active'
    ON CONFLICT(account_id,day) DO NOTHING`)
    .bind(day, payload, now.toISOString(), profile.account_id, profile.revision, Number(Boolean(mail.allowOwner))).run();
}

export async function sendRadarDigest(db, profile, status, now, mail, fetcher = fetch) {
  const {day, hour:localHour} = localSchedule(now, profile.timezone);
  if (localHour < profile.hour || !normalizeEmail(profile.email)) return 'skipped';
  const current = () => db.prepare(`SELECT d.*, a.email, a.status, a.role, p.email_enabled, p.revision AS current_revision
    FROM praxis_radar_deliveries d
    JOIN praxis_radar_profiles p ON p.account_id=d.account_id
    JOIN praxis_accounts a ON a.id=d.account_id WHERE d.account_id=? AND d.day=?`)
    .bind(profile.account_id, day).first();
  let delivery = await current();
  if (!delivery) {
    await queueDigest(db, profile, status, now, day, mail);
    delivery = await current();
  }
  if (delivery?.state !== 'queued') return 'skipped';
  const {body, identities} = JSON.parse(delivery.payload);
  // Keep the provider request identical on retries. Cancel a stale draft if
  // consent, the recipient, or the validity of a listed opportunity changed.
  const active = await db.prepare(`SELECT COUNT(DISTINCT identity) AS total FROM praxis_radar_postings
    WHERE scan_day>=? AND unverified_at IS NULL AND (ends_at IS NULL OR ends_at>?)
    AND identity IN (SELECT value FROM json_each(?))`)
    .bind(currentRadarDay(now), now.toISOString(), JSON.stringify(identities)).first();
  delivery = await current();
  if (delivery?.state !== 'queued') return 'skipped';
  if (delivery.status !== 'active' || (delivery.role !== 'member' && !(mail.allowOwner && delivery.role === 'owner')) || !delivery.email_enabled ||
      delivery.current_revision !== delivery.revision || body.to[0] !== delivery.email ||
      active.total !== identities.length || now.getTime() - Date.parse(delivery.created_at) > 12 * hour) {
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

export async function deliverRadar(db, status, now, mail, fetcher) {
  await db.prepare(`UPDATE praxis_radar_deliveries SET state='abandoned',payload=NULL,finished_at=?
    WHERE state='queued' AND created_at<=?`).bind(now.toISOString(), new Date(now.getTime() - 12 * hour).toISOString()).run();
  if (!mail.key || !mail.from) return;
  const {results} = await db.prepare(`SELECT p.account_id,p.settings,p.revision,a.email FROM praxis_radar_profiles p
    JOIN praxis_accounts a ON a.id=p.account_id
    WHERE p.email_enabled=1 AND (a.role='member' OR (? AND a.role='owner')) AND a.status='active' ORDER BY p.account_id`)
    .bind(Number(Boolean(mail.allowOwner))).all();
  for (const row of results) {
    try {
      await sendRadarDigest(db, { ...JSON.parse(row.settings), ...row }, status, now, mail, fetcher);
    } catch {
      console.warn('Praxis radar digest could not complete; retrying on the next scheduled run.');
    }
  }
}
