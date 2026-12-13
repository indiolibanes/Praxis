// Checks that a successful reply from the personal API is the reply the server really sends for the request just
// made. The server answers a profile or résumé save with the canonical form of what it stored (src/personal-profile.mjs,
// src/resume.mjs), so the client rebuilds that canonical form from its own payload and requires an exact match and the
// next revision. Anything else is treated as a failure: no input changes, no revision is taken, the guard stays armed.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Record_ = Record<string, unknown>;

const isRecord = (value: unknown): value is Record_ => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: Record_, allowed: string[], required: string[]) =>
  Object.keys(value).every(key => allowed.includes(key)) && required.every(key => Object.hasOwn(value, key));

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => same(item, b[index]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

const trimmed = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const href = (value: string) => { try { return new URL(value).href; } catch { return null; } };

// ---- Profile (mirrors details() and privateDetails() in src/personal-profile.mjs) ----

const textFields = ['name', 'preferred_name', 'phone', 'city', 'region', 'country', 'profession', 'introduction', 'education', 'languages'];

export function canonicalDetails(input: Record_) {
  const result: Record_ = {};
  for (const name of textFields) { const value = trimmed(input[name]); if (value) result[name] = value; }
  const email = trimmed(input.contact_email).toLowerCase();
  if (email) result.contact_email = email;
  for (const name of ['experience_years', 'management_years']) if (input[name] != null) result[name] = input[name];
  for (const name of ['linkedin_url', 'portfolio_url']) { const value = trimmed(input[name]); if (value) result[name] = href(value); }
  if (Array.isArray(input.skills)) {
    const skills = [...new Set(input.skills.map(trimmed).filter(Boolean))];
    if (skills.length) result.skills = skills;
  }
  return result;
}

export function canonicalPrivate(input: Record_) {
  const result: Record_ = {};
  for (const name of privateFields) { const value = trimmed(input[name]); if (value) result[name] = value; }
  if (typeof result.cpf === 'string') result.cpf = result.cpf.replace(/[.-]/g, '');
  return result;
}

const privateFields = ['cpf', 'street', 'complement', 'district', 'postal_code'];
const detailTypes: Record<string, (value: unknown) => boolean> = {
  ...Object.fromEntries([...textFields, 'contact_email', 'linkedin_url', 'portfolio_url'].map(name => [name, (value: unknown) => typeof value === 'string'])),
  experience_years: value => typeof value === 'number' && Number.isFinite(value),
  management_years: value => typeof value === 'number' && Number.isFinite(value),
  skills: value => Array.isArray(value) && value.every(item => typeof item === 'string'),
};
const validDetails = (value: unknown): value is Record_ =>
  isRecord(value) && Object.entries(value).every(([key, item]) => detailTypes[key]?.(item) ?? false);
const validPrivate = (value: unknown): value is Record_ =>
  isRecord(value) && Object.entries(value).every(([key, item]) => privateFields.includes(key) && typeof item === 'string');

/**
 * A GET me/profile reply, held to the real contract (getPersonalProfile): all four keys, a boolean availability flag,
 * known detail fields with their types, and a private group that is always an object of known string fields, empty
 * when storage is unavailable. A read that breaks it is never rendered as editable data, because the next save would
 * replace the encrypted group with whatever the inputs hold.
 */
export function profileRead(reply: unknown): reply is { revision: number; details: Record_; private_available: boolean; private_details: Record_ } {
  if (!isRecord(reply) || !onlyKeys(reply, ['revision', 'details', 'private_available', 'private_details'],
    ['revision', 'details', 'private_available', 'private_details'])) return false;
  const { revision, details, private_available: available, private_details: sensitive } = reply;
  return Number.isSafeInteger(revision) && (revision as number) >= 0 && typeof available === 'boolean'
    && validDetails(details) && validPrivate(sensitive) && (available || Object.keys(sensitive).length === 0);
}

/**
 * A PUT me/profile reply for exactly this payload (savePersonalProfile). The private group is present only when it
 * was submitted; its omission is legitimate otherwise.
 */
export function profileSaved(reply: unknown, payload: { revision: number; details: Record_; private_details?: Record_ }) {
  if (!isRecord(reply) || !onlyKeys(reply, ['revision', 'details', 'private_available', 'private_details'], ['revision', 'details', 'private_available'])) return false;
  if (typeof reply.private_available !== 'boolean' || reply.revision !== payload.revision + 1) return false;
  if (!validDetails(reply.details) || !same(reply.details, canonicalDetails(payload.details))) return false;
  return payload.private_details
    ? validPrivate(reply.private_details) && same(reply.private_details, canonicalPrivate(payload.private_details))
    : !Object.hasOwn(reply, 'private_details');
}

/** GET me/photo: the stored JPEG as base64, or null. */
export function photoRead(reply: unknown): reply is { photo: string | null } {
  return isRecord(reply) && onlyKeys(reply, ['photo'], ['photo'])
    && (reply.photo === null || (typeof reply.photo === 'string' && reply.photo.length > 0));
}

/** PUT me/photo: the server echoes the photo it stored, or null after a removal. */
export const photoSaved = (reply: unknown, sent: string | null) => photoRead(reply) && reply.photo === sent;

// ---- Résumé (mirrors parseResume() in src/resume.mjs) ----

const labels = (value: unknown) => {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).map(trimmed).filter(item => {
    const key = item.toLowerCase();
    if (!item || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
const choice = (value: unknown, fallback: string | null) => value == null || value === '' ? fallback : value;
const choices = (value: unknown) => [...new Set(Array.isArray(value) ? value : [])];
const month = (value: unknown) => (value ? trimmed(value) : '') || null;
const integer = (value: unknown) => value == null || value === '' ? null : value;
const link = (value: unknown) => { const raw = trimmed(value); return raw ? href(raw) : null; };
const list = (value: unknown) => Array.isArray(value) ? value.map(item => isRecord(item) ? item : {}) : [];

export function canonicalResume(input: Record_): Json {
  const prefs = isRecord(input.preferences) ? input.preferences : {};
  const seenSkills = new Set<string>();
  return {
    headline: trimmed(input.headline), summary: trimmed(input.summary), target_roles: labels(input.target_roles),
    experiences: list(input.experiences).map((item, index) => {
      const current = Boolean(item.current);
      return {
        id: (item.id ?? 'exp-' + (index + 1)) as string, title: trimmed(item.title), organization: trimmed(item.organization),
        location: trimmed(item.location), work_mode: choice(item.work_mode, null) as string | null, kind: choice(item.kind, 'employment') as string,
        start: month(item.start), end: current ? null : month(item.end), current, description: trimmed(item.description), skills: labels(item.skills),
      };
    }),
    education: list(input.education).map((item, index) => ({
      id: (item.id ?? 'edu-' + (index + 1)) as string, degree: trimmed(item.degree), institution: trimmed(item.institution), field: trimmed(item.field),
      level: choice(item.level, 'outro') as string, status: choice(item.status, 'completed') as string, start: month(item.start), end: month(item.end),
    })),
    courses: list(input.courses).map((item, index) => ({
      id: (item.id ?? 'course-' + (index + 1)) as string, name: trimmed(item.name), provider: trimmed(item.provider),
      hours: integer(item.hours) as number | null, year: integer(item.year) as number | null, url: link(item.url),
    })),
    skills: list(input.skills).map(item => ({ name: trimmed(item.name), level: (integer(item.level) ?? 2) as number }))
      .filter(skill => { const key = skill.name.toLowerCase(); if (seenSkills.has(key)) return false; seenSkills.add(key); return true; }),
    languages: list(input.languages).map(item => ({ name: trimmed(item.name), level: choice(item.level, 'intermediate') as string })),
    preferences: {
      work_modes: choices(prefs.work_modes) as string[], schedules: choices(prefs.schedules) as string[], shifts: choices(prefs.shifts) as string[],
      states: choices(prefs.states) as string[], cities: labels(prefs.cities), remote_anywhere: (prefs.remote_anywhere ?? true) as boolean,
      relocate: (prefs.relocate ?? false) as boolean, available_from: choice(prefs.available_from, 'negotiable') as string,
    },
  };
}

const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string');

/** GET me/resume: every field the editor reads is present with its type; content is not second-guessed. */
export function resumeRead(reply: unknown): boolean {
  if (!isRecord(reply) || !Number.isSafeInteger(reply.revision) || (reply.revision as number) < 0 || !isRecord(reply.resume)) return false;
  const resume = reply.resume, prefs = resume.preferences;
  return typeof resume.headline === 'string' && typeof resume.summary === 'string' && strings(resume.target_roles)
    && ['experiences', 'education', 'courses', 'skills', 'languages'].every(key => Array.isArray(resume[key]) && (resume[key] as unknown[]).every(isRecord))
    && isRecord(prefs) && ['work_modes', 'schedules', 'shifts', 'states', 'cities'].every(key => strings(prefs[key]))
    && typeof prefs.remote_anywhere === 'boolean' && typeof prefs.relocate === 'boolean' && typeof prefs.available_from === 'string';
}

/** PUT me/resume: the next revision and the canonical form of exactly what was sent. */
export function resumeSaved(reply: unknown, revision: number, payload: Record_) {
  return isRecord(reply) && onlyKeys(reply, ['revision', 'updated_at', 'resume'], ['revision', 'resume'])
    && reply.revision === revision + 1 && same(reply.resume, canonicalResume(payload));
}
