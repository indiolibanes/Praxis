import type { Database } from '../persistence-types';

export type Profile = {
  roles: string[]; states: string[]; cities: string[]; contracts: string[];
  skills: string[]; timezone: string; hour: number; email: boolean;
};
export type Search = Pick<Profile, 'roles' | 'states' | 'cities' | 'contracts' | 'skills'>;
export type Posting = {
  identity: string; uf: string; city: string | null; contract: string | null;
  title: string; description: string | null; published_at: string | null;
};

import { normalizedLabel } from './job-identity';

const pilotRoles = ['eletricista', 'técnico em eletrotécnica', 'eletrotécnico'];
export const states = ['MS', 'SP'];
export const contracts = ['clt', 'pj', 'gig'];
export const timezones = ['America/Campo_Grande', 'America/Sao_Paulo'];

export const pilotProfile: Profile = {
  roles: pilotRoles, states, cities: [], contracts, skills: [],
  timezone: 'America/Campo_Grande', hour: 8, email: false,
};

export function personalRadarEnabled(env: {PRAXIS_PERSONAL_RADAR?: string; PRAXIS_RADAR_RESUMES?: unknown}, identity?: {role: string | undefined} | null) {
  return env.PRAXIS_PERSONAL_RADAR === 'true' && Boolean(env.PRAXIS_RADAR_RESUMES) && identity?.role === 'member';
}

function labels(input: unknown, limit: number, length: number, required = false) {
  if (!Array.isArray(input) || input.length > limit || (required && !input.length) ||
      input.some(value => typeof value !== 'string' || !normalizedLabel(value) ||
        value.length > length || /[\u0000-\u001f\u007f]/.test(value))) {
    throw new TypeError('Invalid radar labels');
  }
  return [...new Set<string>(input.map(value => value.trim()))];
}

function selection(input: unknown, options: string[]) {
  if (!Array.isArray(input) || !input.length || input.length > options.length ||
      input.some(item => !options.includes(item))) throw new TypeError('Invalid radar selection');
  return [...new Set<string>(input)];
}

export function parseProfile(input: Profile & {revision: number}) {
  if (!input || typeof input !== 'object' ||
      Object.keys(input).some(key => !Object.hasOwn(pilotProfile, key) && key !== 'revision') ||
      !Number.isSafeInteger(input.revision) || input.revision < 0 ||
      !timezones.includes(input.timezone) || !Number.isInteger(input.hour) ||
      input.hour < 7 || input.hour > 22 || typeof input.email !== 'boolean') {
    throw new TypeError('Invalid radar profile');
  }
  return {
    roles: labels(input.roles, 10, 80, true),
    cities: labels(input.cities, 20, 80),
    states: selection(input.states, states),
    contracts: selection(input.contracts, contracts),
    skills: labels(input.skills, 20, 80),
    timezone: input.timezone, hour: input.hour, email: input.email,
  };
}

export async function readRadarProfile(db: Database, account: string) {
  const row = await db.prepare<{settings: string; email_enabled: number; revision: number}>('SELECT settings, email_enabled, revision FROM praxis_radar_profiles WHERE account_id=?')
    .bind(account).first();
  return row ? { ...JSON.parse(row.settings) as Omit<Profile, "email">, email: Boolean(row.email_enabled), revision: row.revision }
    : { ...pilotProfile, revision: 0 };
}

export async function saveRadarProfile(db: Database, account: string, input: Profile & {revision: number}, now = new Date()) {
  const { email, ...settings } = parseProfile(input);
  const result = await db.prepare<{revision: number}>(`INSERT INTO praxis_radar_profiles(account_id,settings,email_enabled,updated_at)
    SELECT id,?,?,? FROM praxis_accounts WHERE id=? AND role='member' AND status='active'
      AND (?=0 OR EXISTS (SELECT 1 FROM praxis_radar_profiles WHERE account_id=?))
    ON CONFLICT(account_id) DO UPDATE SET settings=excluded.settings, email_enabled=excluded.email_enabled,
      revision=praxis_radar_profiles.revision+1, updated_at=excluded.updated_at
    WHERE praxis_radar_profiles.revision=? RETURNING revision`)
    .bind(JSON.stringify(settings), Number(email), now.toISOString(), account, input.revision, account, input.revision).all();
  return result.results[0] ? { ...settings, email, revision: result.results[0].revision } : null;
}

export function radarDay(now: Date) { return now.toISOString().slice(0, 10); }
export function currentRadarDay(now: Date) { return radarDay(new Date(now.getTime() - 9 * 3_600_000)); }

export function localSchedule(now: Date, timezone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({type, value}) => [type, value]));
  return { day: [parts.year, parts.month, parts.day].join('-'), hour: Number(parts.hour) };
}

function rankLabel(value: unknown) {
  return normalizedLabel(value).replace(/\bnr\s*(\d+)\b/g,'nr $1');
}

function includesLabel(text: string, label: string) {
  return (' ' + text + ' ').includes(' ' + rankLabel(label) + ' ');
}

export function rankRadarPostings<T extends Posting>(rows: T[], profile: Search) {
  const ranked = [];
  for (const row of rows) {
    if (!profile.states.includes(row.uf) || (row.contract && !profile.contracts.includes(row.contract))) continue;
    if (profile.cities.length && !profile.cities.some(city => normalizedLabel(city) === normalizedLabel(row.city))) continue;
    const title = rankLabel(row.title);
    const description = rankLabel(row.description);
    const role = profile.roles.find(label => includesLabel(title, label));
    const electrical = profile.roles.some(label => pilotRoles.some(value => normalizedLabel(value) === normalizedLabel(label)));
    const related = electrical && /\b(eletricistas?|eletrotecnic[oa]s?|manutencao eletrica|instalacoes eletricas|servico de eletrica|tecnic[oa] eletric[oa])\b/.test(title);
    if (!role && !related) continue;
    const skills = profile.skills.filter(label => includesLabel(description + ' ' + title, label));
    ranked.push({ ...row, reason: role || 'Área elétrica', skills, score: (role ? 10 : 5) + skills.length });
  }
  ranked.sort((a, b) => b.score - a.score || Number(Boolean(b.contract)) - Number(Boolean(a.contract)) ||
    (b.published_at || '').localeCompare(a.published_at || '') || a.identity.localeCompare(b.identity));
  const seen = new Set<string>();
  return ranked.filter(row => {
    if (seen.has(row.identity)) return false;
    seen.add(row.identity);
    return true;
  });
}
