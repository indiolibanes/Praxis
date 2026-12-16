import type { Database } from '../persistence-types';

type Resume = ReturnType<typeof parseResume>;
type Contact = Partial<Record<'name' | 'preferred_name' | 'profession' | 'contact_email' | 'phone' |
  'city' | 'region' | 'country' | 'linkedin_url' | 'portfolio_url' | 'introduction', string | null>>;
type Period = { start: string | null; end: string | null; current?: boolean };

// A structured résumé for one account. Personal identifiers (name, contact, CPF,
// address, photo) stay in the personal profile; this record holds the career
// history and the job-search preferences the radar and the matcher read.
import { requireAccount } from './applications';
import { experienceMonths } from '../../shared/praxis-resume-assist.mjs';

export { experienceMonths };

export const workModes = ['remote', 'hybrid', 'onsite'];
export const schedules = ['full_time', 'part_time', 'freelance', 'internship', 'temporary'];
export const shifts = ['morning', 'afternoon', 'evening', 'night', 'flexible'];
export const startOptions = ['immediate', '15_days', '30_days', '60_days', 'negotiable'];
export const experienceKinds = ['employment', 'freelance', 'internship', 'volunteer', 'project'];
export const educationLevels = ['fundamental', 'medio', 'tecnico', 'graduacao', 'pos', 'mestrado', 'doutorado', 'outro'];
export const educationStatus = ['completed', 'in_progress', 'paused'];
export const languageLevels = ['basic', 'intermediate', 'advanced', 'fluent', 'native'];
export const brazilianStates = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR',
  'RJ','RN','RO','RR','RS','SC','SE','SP','TO'];

const limits = { experiences:30, education:15, courses:40, skills:50, languages:15, target_roles:10, item_skills:15, cities:20 };
const topLevel = ['headline', 'summary', 'target_roles', 'experiences', 'education', 'courses', 'skills', 'languages', 'preferences'];
const active = "SELECT 1 FROM praxis_accounts WHERE id=? AND status='active'";
const month = /^(19[5-9]\d|20\d\d|2100)-(0[1-9]|1[0-2])$/;
const itemId = /^[a-z0-9-]{1,40}$/;

function object(input: unknown, allowed: string[], required?: string[]): asserts input is Record<string, unknown>;
function object(input: unknown, allowed: string[], required: string[] = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some(key => !allowed.includes(key))
      || required.some(key => (input as Record<string, unknown>)[key] == null || (input as Record<string, unknown>)[key] === '')) throw new TypeError('Invalid résumé field');
  return input;
}

function text(value: unknown, limit: number, required = false) {
  if (value == null || value === '') {
    if (required) throw new TypeError('Missing résumé text');
    return '';
  }
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw new TypeError('Invalid résumé text');
  }
  const clean = value.trim();
  if (required && !clean) throw new TypeError('Missing résumé text');
  return clean;
}

function list(value: unknown, limit: number): unknown[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > limit) throw new TypeError('Invalid résumé list');
  return value;
}

function labels(value: unknown, limit: number, length: number) {
  const seen = new Set<string>();
  return list(value, limit).map(item => text(item, length)).filter(item => {
    const key = item.toLowerCase();
    if (!item || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function choice(value: unknown, options: string[], fallback: string): string;
function choice(value: unknown, options: string[]): string | null;
function choice(value: unknown, options: string[], fallback: string | null = null) {
  if (value == null || value === '') return fallback;
  if (!options.includes(value as string)) throw new TypeError('Invalid résumé option');
  return value as string;
}

function choices(value: unknown, options: string[]) {
  return [...new Set(list(value, options.length).map(item => choice(item, options)))];
}

function period(input: Record<string, unknown>) {
  const start = input.start ? text(input.start, 7) : '';
  const end = input.end ? text(input.end, 7) : '';
  if ((start && !month.test(start)) || (end && !month.test(end)) || (start && end && end < start)) {
    throw new TypeError('Invalid résumé period');
  }
  return { start: start || null, end: end || null };
}

function identifier(value: unknown, index: number, prefix: string) {
  if (value == null) return prefix + '-' + (index + 1);
  if (typeof value !== 'string' || !itemId.test(value)) throw new TypeError('Invalid résumé item');
  return value;
}

function unique<T extends {id: string}>(items: T[]) {
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new TypeError('Duplicate résumé item');
    ids.add(item.id);
  }
  return items;
}

function httpsLink(value: unknown) {
  const raw = text(value, 500);
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { throw new TypeError('Invalid résumé link'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError('Invalid résumé link');
  return url.href;
}

function integer(value: unknown, min: number, max: number) {
  if (value == null || value === '') return null;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw new TypeError('Invalid résumé number');
  return value as number;
}

/** Validate and normalize a résumé. Throws TypeError on anything unexpected. */
export function parseResume(input: unknown) {
  object(input, topLevel);
  const experiences = unique(list(input.experiences, limits.experiences).map((item, index) => {
    object(item, ['id', 'title', 'organization', 'location', 'work_mode', 'kind', 'start', 'end', 'current', 'description', 'skills'], ['title']);
    if (item.current != null && typeof item.current !== 'boolean') throw new TypeError('Invalid résumé flag');
    const dates = period(item);
    const current = Boolean(item.current);
    return {
      id: identifier(item.id, index, 'exp'), title: text(item.title, 140, true),
      organization: text(item.organization, 140), location: text(item.location, 100),
      work_mode: choice(item.work_mode, workModes), kind: choice(item.kind, experienceKinds, 'employment'),
      start: dates.start, end: current ? null : dates.end, current,
      description: text(item.description, 2000), skills: labels(item.skills, limits.item_skills, 80),
    };
  }));
  const education = unique(list(input.education, limits.education).map((item, index) => {
    object(item, ['id', 'degree', 'institution', 'field', 'level', 'status', 'start', 'end'], ['degree']);
    return {
      id: identifier(item.id, index, 'edu'), degree: text(item.degree, 140, true),
      institution: text(item.institution, 140), field: text(item.field, 140),
      level: choice(item.level, educationLevels, 'outro'), status: choice(item.status, educationStatus, 'completed'),
      ...period(item),
    };
  }));
  const courses = unique(list(input.courses, limits.courses).map((item, index) => {
    object(item, ['id', 'name', 'provider', 'hours', 'year', 'url'], ['name']);
    return {
      id: identifier(item.id, index, 'course'), name: text(item.name, 160, true), provider: text(item.provider, 140),
      hours: integer(item.hours, 0, 10000), year: integer(item.year, 1950, 2100), url: httpsLink(item.url),
    };
  }));
  const seenSkills = new Set<string>();
  const skills = list(input.skills, limits.skills).map(item => {
    object(item, ['name', 'level'], ['name']);
    return { name: text(item.name, 80, true), level: integer(item.level, 1, 4) ?? 2 };
  }).filter(skill => {
    const key = skill.name.toLowerCase();
    if (seenSkills.has(key)) return false;
    seenSkills.add(key);
    return true;
  });
  const languages = list(input.languages, limits.languages).map(item => {
    object(item, ['name', 'level'], ['name']);
    return { name: text(item.name, 60, true), level: choice(item.level, languageLevels, 'intermediate') };
  });
  const rawPreferences = input.preferences ?? {};
  object(rawPreferences, ['work_modes', 'schedules', 'shifts', 'states', 'cities', 'remote_anywhere', 'relocate', 'available_from']);
  for (const flag of ['remote_anywhere', 'relocate']) {
    if (rawPreferences[flag] != null && typeof rawPreferences[flag] !== 'boolean') throw new TypeError('Invalid résumé flag');
  }
  const preferences = {
    work_modes: choices(rawPreferences.work_modes, workModes),
    schedules: choices(rawPreferences.schedules, schedules),
    shifts: choices(rawPreferences.shifts, shifts),
    states: choices(rawPreferences.states, brazilianStates),
    cities: labels(rawPreferences.cities, limits.cities, 100),
    remote_anywhere: rawPreferences.remote_anywhere ?? true,
    relocate: rawPreferences.relocate ?? false,
    available_from: choice(rawPreferences.available_from, startOptions, 'negotiable'),
  };
  return {
    headline: text(input.headline, 140), summary: text(input.summary, 2400),
    target_roles: labels(input.target_roles, limits.target_roles, 80),
    experiences, education, courses, skills, languages, preferences,
  };
}

export const emptyResume = Object.freeze(parseResume({}));

export async function getResume(db: Database, account: string) {
  const row = await db.prepare<{content: string; revision: number; updated_at: string}>(`SELECT content, revision, updated_at FROM praxis_resumes
    WHERE account_id=? AND EXISTS (${active})`).bind(requireAccount(account), account).first();
  return row
    ? { revision: row.revision, updated_at: row.updated_at, resume: { ...emptyResume, ...JSON.parse(row.content) as Resume } }
    : { revision: 0, updated_at: null, resume: parseResume({}) };
}

export async function saveResume(db: Database, account: string, input: {revision: number; resume: unknown}, now = new Date()) {
  requireAccount(account);
  object(input, ['revision', 'resume'], ['resume']);
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw new TypeError('Invalid revision');
  const resume = parseResume(input.resume);
  const content = JSON.stringify(resume);
  const time = now.toISOString();
  const row = input.revision === 0
    ? await db.prepare<{revision: number}>(`INSERT INTO praxis_resumes(account_id, content, revision, updated_at)
        SELECT ?, ?, 1, ? WHERE EXISTS (${active}) ON CONFLICT(account_id) DO NOTHING RETURNING revision`)
      .bind(account, content, time, account).first()
    : await db.prepare<{revision: number}>(`UPDATE praxis_resumes SET content=?, revision=revision+1, updated_at=?
        WHERE account_id=? AND revision=? AND EXISTS (${active}) RETURNING revision`)
      .bind(content, time, account, input.revision, account).first();
  if (!row) return { error: 'resume_conflict' };
  return { revision: row.revision, updated_at: time, resume };
}

/**
 * The search brief an assistant uses to look for openings. It carries the career
 * signals and preferences only: no name, contact, CPF, address or photo.
 */
export function searchProfile(resume: Resume, details: Contact = {}, now = new Date()) {
  return {
    profession: details.profession || null,
    headline: resume.headline || null,
    target_roles: resume.target_roles,
    experience_titles: [...new Set(resume.experiences.map(item => item.title))].slice(0, 15),
    experience_months: experienceMonths(resume, now),
    skills: resume.skills.map(({ name, level }) => ({ name, level })),
    education: resume.education.map(({ degree, field, level, status }) => ({ degree, field, level, status })),
    courses: resume.courses.map(({ name, year }) => ({ name, year })),
    languages: resume.languages,
    preferences: resume.preferences,
    home_region: [details.city, details.region, details.country].filter(Boolean).join(', ') || null,
  };
}

const labelsPt: Record<"work_mode" | "kind" | "level" | "status" | "language" | "skill", Record<string, string>> = {
  work_mode: { remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial' },
  kind: { employment: 'Emprego', freelance: 'Freelance', internship: 'Estágio', volunteer: 'Voluntariado', project: 'Projeto' },
  level: { fundamental: 'Ensino fundamental', medio: 'Ensino médio', tecnico: 'Curso técnico', graduacao: 'Graduação',
    pos: 'Pós-graduação', mestrado: 'Mestrado', doutorado: 'Doutorado', outro: 'Formação' },
  status: { completed: 'Concluído', in_progress: 'Em andamento', paused: 'Trancado' },
  language: { basic: 'Básico', intermediate: 'Intermediário', advanced: 'Avançado', fluent: 'Fluente', native: 'Nativo' },
  skill: { 1: 'Básico', 2: 'Intermediário', 3: 'Avançado', 4: 'Referência' },
};

function monthLabel(value: string | null) {
  if (!value) return '';
  const [year, month] = value.split('-');
  return month + '/' + year;
}

function span(item: Period) {
  const start = monthLabel(item.start);
  const end = item.current ? 'atual' : monthLabel(item.end);
  return start && end ? start + ' – ' + end : start || end;
}

const escapeMd = (value: unknown) => String(value).replace(/([\\`*_[\]<>#|])/g, '\\$1');

/** Plain Markdown résumé built from the saved data, ready to keep or print. */
export function resumeMarkdown(resume: Resume, details: Contact = {}) {
  const lines = [];
  const name = details.preferred_name || details.name;
  lines.push('# ' + escapeMd(name || 'Currículo'));
  const subtitle = resume.headline || details.profession;
  if (subtitle) lines.push('', '**' + escapeMd(subtitle) + '**');
  const contact = [details.contact_email, details.phone, [details.city, details.region].filter(Boolean).join(' · '),
    details.linkedin_url, details.portfolio_url].filter(Boolean).map(escapeMd);
  if (contact.length) lines.push('', contact.join(' · '));
  const summary = resume.summary || details.introduction;
  if (summary) lines.push('', '## Resumo', '', escapeMd(summary));
  if (resume.experiences.length) {
    lines.push('', '## Experiência');
    for (const item of resume.experiences) {
      const where = [item.organization, item.location, labelsPt.work_mode[item.work_mode!]].filter(Boolean).map(escapeMd).join(' · ');
      lines.push('', '### ' + escapeMd(item.title) + (item.kind !== 'employment' ? ' (' + labelsPt.kind[item.kind] + ')' : ''));
      const meta = [where, span(item)].filter(Boolean).join(' · ');
      if (meta) lines.push('', '*' + meta + '*');
      if (item.description) lines.push('', escapeMd(item.description));
      if (item.skills.length) lines.push('', 'Competências: ' + item.skills.map(escapeMd).join(', '));
    }
  }
  if (resume.education.length) {
    lines.push('', '## Formação', '');
    for (const item of resume.education) {
      const parts = [item.degree + (item.field ? ' em ' + item.field : ''), item.institution, labelsPt.status[item.status], span(item)]
        .filter(Boolean).map(escapeMd);
      lines.push('- ' + parts.join(' · '));
    }
  }
  if (resume.courses.length) {
    lines.push('', '## Cursos complementares', '');
    for (const item of resume.courses) {
      const parts = [item.name, item.provider, item.hours ? item.hours + ' h' : '', item.year ?? ''].filter(Boolean).map(escapeMd);
      lines.push('- ' + parts.join(' · '));
    }
  }
  if (resume.skills.length) {
    lines.push('', '## Competências', '');
    for (const item of [...resume.skills].sort((a, b) => b.level - a.level)) {
      lines.push('- ' + escapeMd(item.name) + ' · ' + labelsPt.skill[item.level]);
    }
  }
  if (resume.languages.length) {
    lines.push('', '## Idiomas', '');
    for (const item of resume.languages) lines.push('- ' + escapeMd(item.name) + ' · ' + labelsPt.language[item.level]);
  }
  return lines.join('\n') + '\n';
}
