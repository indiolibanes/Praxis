// The intake is deliberately offline: no Upwork fetch, scraping, submission or spending.
export const freelanceDailyLimit = 5;
export const freelanceDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Campo_Grande', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(now);

export function upworkPosting(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new TypeError('Invalid posting URL');
  const url = new URL(value);
  if (url.protocol !== 'https:' || !['www.upwork.com', 'upwork.com'].includes(url.hostname) ||
      url.port || url.username || url.password) throw new TypeError('Invalid posting URL');
  const match = /^\/(?:jobs\/|freelance-jobs\/apply\/)(?:[^/]*_)?(~[A-Za-z0-9]{8,64})\/?$/.exec(url.pathname);
  if (!match) throw new TypeError('Invalid posting URL');
  url.hostname = 'www.upwork.com';
  url.search = ''; url.hash = '';
  return { url: url.href, externalId: match[1] };
}

export function bounded(value, max, min = 0) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || value.includes('\0')) throw new TypeError('Invalid field');
  return value.trim();
}

export function classifyFreelance(text) {
  const normalized = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const areas = [
    /\b(ux writing|ux writer|copywriting|copywriter|content writing|creative writing|academic writing|redacao|escrita|roteiro|scriptwriting|proofreading|revisao)\b/,
    /\b(information architecture|content strategy|content structure|taxonomy|sitemap|content audit|arquitetura da informacao|taxonomia)\b/,
    /\b(visual design|web design|ui design|interface design|editorial design|art direction|design visual|design editorial|estetica|typography|tipografia)\b/
  ];
  return areas.filter(pattern => pattern.test(normalized)).length;
}

export async function importFreelance(db, account, input, now = new Date()) {
  if (!input || typeof input !== 'object' || input.platform !== 'upwork') throw new TypeError('Invalid platform');
  const posting = upworkPosting(input.url);
  const title = bounded(input.title, 200, 3);
  const brief = bounded(input.brief, 12000, 15);
  const budget = bounded(input.budget ?? '', 100);
  const connects = input.connects === null || input.connects === undefined ? null : input.connects;
  if (connects !== null && (!Number.isSafeInteger(connects) || connects < 0 || connects > 1000)) throw new TypeError('Invalid Connects');
  if (!['manual', 'official_alert'].includes(input.source)) throw new TypeError('Invalid source');
  const timestamp = now.toISOString();
  const result = await db.prepare('INSERT OR IGNORE INTO praxis_freelance_queue (id,account_id,platform,external_id,url,title,brief,budget,connects,source,priority,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), account, 'upwork', posting.externalId, posting.url, title, brief, budget, connects, input.source, classifyFreelance(title + ' ' + brief), timestamp, timestamp).run();
  return { created: result.meta.changes === 1 };
}

// A single SQL statement serializes competing scheduled/manual preparations.
// Prior unreviewed items roll over; reviewed items consume today's slots.
export async function prepareFreelanceDay(db, account, now = new Date()) {
  const day = freelanceDay(now);
  await db.prepare('UPDATE praxis_freelance_queue SET review_day=? WHERE account_id=? AND id IN (SELECT id FROM praxis_freelance_queue WHERE account_id=? AND state IN (\'pending\',\'prepared\') AND (review_day IS NULL OR review_day<?) ORDER BY CASE WHEN review_day IS NULL THEN 1 ELSE 0 END, priority DESC, created_at, id LIMIT (SELECT MAX(0,?-COUNT(*)) FROM praxis_freelance_queue WHERE account_id=? AND review_day=?))')
    .bind(day, account, account, day, freelanceDailyLimit, account, day).run();
  return day;
}

export async function listFreelance(db, account, now = new Date()) {
  const day = freelanceDay(now);
  const items = await db.prepare('SELECT id,platform,url,title,brief,budget,connects,source,priority,state,review_day,proposal,resume_id,resume_name,revision,created_at,updated_at FROM praxis_freelance_queue WHERE account_id=? AND review_day=? ORDER BY priority DESC,created_at,id').bind(account, day).all();
  const pending = await db.prepare('SELECT COUNT(*) AS count FROM praxis_freelance_queue WHERE account_id=? AND state IN (\'pending\',\'prepared\') AND (review_day IS NULL OR review_day<>?)').bind(account, day).first();
  const history = await db.prepare('SELECT id,platform,url,title,brief,budget,connects,source,priority,state,review_day,proposal,resume_id,resume_name,revision,created_at,updated_at FROM praxis_freelance_queue WHERE account_id=? AND state IN (\'approved\',\'submitted\',\'discarded\') AND (review_day IS NULL OR review_day<>?) ORDER BY updated_at DESC,id LIMIT 50').bind(account, day).all();
  return { day, limit: freelanceDailyLimit, queued: Number(pending?.count ?? 0), items: items.results, history: history.results };
}

export async function changeFreelance(db, account, input, resume, now = new Date()) {
  if (!input || typeof input !== 'object' || typeof input.id !== 'string' || !/^[a-f0-9-]{36}$/.test(input.id) ||
      !Number.isSafeInteger(input.revision) || input.revision < 1) throw new TypeError('Invalid revision');
  let result;
  const timestamp = now.toISOString();
  if (input.action === 'prepare') {
    if (!resume || !resume.id || !resume.name) throw new TypeError('Select a Drive document');
    const proposal = bounded(input.proposal, 12000, 20);
    result = await db.prepare("UPDATE praxis_freelance_queue SET state='prepared',proposal=?,resume_id=?,resume_name=?,revision=revision+1,updated_at=? WHERE account_id=? AND id=? AND revision=? AND state IN ('pending','prepared','approved')")
      .bind(proposal, resume.id, resume.name, timestamp, account, input.id, input.revision).run();
  } else if (input.action === 'approve') {
    if (input.confirm !== true) throw new TypeError('Human confirmation required');
    result = await db.prepare("UPDATE praxis_freelance_queue SET state='approved',revision=revision+1,updated_at=? WHERE account_id=? AND id=? AND revision=? AND state='prepared' AND proposal IS NOT NULL AND resume_id IS NOT NULL")
      .bind(timestamp, account, input.id, input.revision).run();
  } else if (input.action === 'discard') {
    result = await db.prepare("UPDATE praxis_freelance_queue SET state='discarded',revision=revision+1,updated_at=? WHERE account_id=? AND id=? AND revision=? AND state IN ('pending','prepared','approved')")
      .bind(timestamp, account, input.id, input.revision).run();
  } else if (input.action === 'record-submission') {
    if (input.confirm !== true) throw new TypeError('Human confirmation required');
    result = await db.prepare("UPDATE praxis_freelance_queue SET state='submitted',revision=revision+1,updated_at=? WHERE account_id=? AND id=? AND revision=? AND state='approved'")
      .bind(timestamp, account, input.id, input.revision).run();
  } else throw new TypeError('Invalid action');
  return result.meta.changes === 1;
}
