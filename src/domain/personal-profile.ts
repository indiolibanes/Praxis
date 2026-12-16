import type { Database } from '../persistence-types';

type Details = Record<string, string | number | string[] | null>;
type PrivateDetails = Record<string, string>;
type Profile = { revision: number; details: string; private_details: string | null };

import { normalizeEmail } from './accounts';
import { requireAccount } from './applications';

const textFields = {
  name:160, preferred_name:100, phone:40, city:100, region:100, country:100,
  profession:140, introduction:1800, education:500, languages:300,
};
const privateFields = { cpf:14, street:200, complement:120, district:100, postal_code:20 };
const yearsFields = ['experience_years', 'management_years'];
const links = ['linkedin_url', 'portfolio_url'];
const fields = [...Object.keys(textFields), ...yearsFields, ...links, 'contact_email', 'skills'];
const active = "SELECT 1 FROM praxis_accounts WHERE id=? AND status='active'";

function validateObject(input: unknown, allowed: string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some(key => !allowed.includes(key))) throw new TypeError('Unexpected profile field');
}

function optionalText(value: unknown, limit: number) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > limit) throw new TypeError('Invalid profile text');
  return value.trim();
}

function details(input: unknown) {
  validateObject(input, fields);
  const result: Details = {};
  for (const [name, limit] of Object.entries(textFields)) {
    const value = optionalText(input[name], limit);
    if (value) result[name] = value;
  }
  const email = optionalText(input.contact_email, 320);
  if (email) {
    result.contact_email = normalizeEmail(email);
    if (!result.contact_email) throw new TypeError('Invalid contact email');
  }
  for (const name of yearsFields) {
    const value = input[name] as number | null | undefined;
    if (value == null) continue;
    if (!Number.isInteger(value) || value < 0 || value > 100) throw new TypeError('Invalid experience');
    result[name] = value;
  }
  for (const name of links) {
    const value = optionalText(input[name], 500);
    if (!value) continue;
    let url;
    try { url = new URL(value); } catch { throw new TypeError('Invalid profile link'); }
    if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError('Invalid profile link');
    result[name] = url.href;
  }
  if (input.skills != null) {
    if (!Array.isArray(input.skills) || input.skills.length > 20) throw new TypeError('Invalid skills');
    const skills = [...new Set(input.skills.map(skill => optionalText(skill, 160)).filter(Boolean))];
    if (skills.length) result.skills = skills;
  }
  return result;
}

function validCpf(cpf: string) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  const digit = (length: number) => {
    const sum = Array.from(cpf.slice(0, length), (value, index) => Number(value) * (length + 1 - index))
      .reduce((total, value) => total + value, 0);
    return (sum * 10 % 11) % 10;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

function privateDetails(input: unknown) {
  validateObject(input, Object.keys(privateFields));
  const result: PrivateDetails = {};
  for (const [name, limit] of Object.entries(privateFields)) {
    const value = optionalText(input[name], limit);
    if (value) result[name] = value;
  }
  if (result.cpf) {
    if (!/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(result.cpf)) throw new TypeError('Invalid CPF');
    result.cpf = result.cpf.replace(/[.-]/g, '');
    if (!validCpf(result.cpf)) throw new TypeError('Invalid CPF');
  }
  return result;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hex = /^(?:[\da-f]{2})+$/i;
const fromHex = (value: string) => Uint8Array.from(value.match(/../g)!, byte => parseInt(byte, 16));
const toHex = (value: Uint8Array) => Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');

function profileKey(secret: unknown) {
  if (typeof secret !== 'string' || secret.length !== 64 || !hex.test(secret)) return null;
  return crypto.subtle.importKey('raw', fromHex(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function encryption(account: string, iv: Uint8Array<ArrayBuffer>) {
  return { name:'AES-GCM', iv, additionalData:encoder.encode('praxis-profile-v1:' + account) };
}

async function encrypt(account: string, key: CryptoKey, value: PrivateDetails) {
  if (!Object.keys(value).length) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(encryption(account, iv), key, encoder.encode(JSON.stringify(value)));
  return toHex(iv) + '.' + toHex(new Uint8Array(bytes));
}

async function decrypt(account: string, key: CryptoKey, stored: string) {
  const [iv, data] = stored.split('.');
  const plain = await crypto.subtle.decrypt(encryption(account, fromHex(iv!)), key, fromHex(data!));
  return JSON.parse(decoder.decode(plain)) as PrivateDetails;
}

export async function getPersonalProfile(db: Database, account: string, secret: unknown) {
  const row = await db.prepare<Profile>(`SELECT details, private_details, revision FROM praxis_personal_profiles
    WHERE account_id=? AND EXISTS (${active})`).bind(requireAccount(account), account).first();
  const key = await profileKey(secret);
  return {
    revision:row?.revision ?? 0,
    details:JSON.parse(row?.details ?? '{}') as Details,
    private_available:Boolean(key),
    private_details:key && row?.private_details ? await decrypt(account, key, row.private_details) : {},
  };
}

export async function getCareerDetails(db: Database, account: string) {
  const row = await db.prepare<{details: string}>(`SELECT details FROM praxis_personal_profiles
    WHERE account_id=? AND EXISTS (${active})`).bind(requireAccount(account), account).first();
  return JSON.parse(row?.details ?? '{}') as Details;
}

export async function savePersonalProfile(db: Database, account: string, input: {revision: number; details: unknown; private_details?: unknown}, secret: unknown) {
  requireAccount(account);
  validateObject(input, ['revision', 'details', 'private_details']);
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw new TypeError('Invalid revision');
  const clean = details(input.details);
  const hasPrivateFields = Object.hasOwn(input, 'private_details');
  const key = await profileKey(secret);
  if (hasPrivateFields && !key) return { error:'private_fields_unavailable' };
  const sensitive = hasPrivateFields ? privateDetails(input.private_details) : {};
  const stored = hasPrivateFields ? await encrypt(account, key!, sensitive) : null;
  const row = input.revision === 0
    ? await db.prepare<{revision: number}>(`INSERT INTO praxis_personal_profiles(account_id, details, private_details, revision)
        SELECT ?, ?, ?, 1 WHERE EXISTS (${active}) ON CONFLICT(account_id) DO NOTHING RETURNING revision`)
      .bind(account, JSON.stringify(clean), stored, account).first()
    : await db.prepare<{revision: number}>(`UPDATE praxis_personal_profiles SET details=?,
        private_details=CASE WHEN ? THEN ? ELSE private_details END, revision=revision+1
        WHERE account_id=? AND revision=? AND EXISTS (${active}) RETURNING revision`)
      .bind(JSON.stringify(clean), Number(hasPrivateFields), stored, account, input.revision, account).first();
  if (!row) return { error:'profile_conflict' };
  return {
    revision:row.revision, details:clean, private_available:Boolean(key),
    ...(hasPrivateFields ? { private_details:sensitive } : {}),
  };
}

export async function getProfilePhoto(db: Database, account: string) {
  const row = await db.prepare<{jpeg_base64: string}>(`SELECT jpeg_base64 FROM praxis_profile_photos
    WHERE account_id=? AND EXISTS (${active})`).bind(requireAccount(account), account).first();
  return { photo:row?.jpeg_base64 ?? null };
}

export async function saveProfilePhoto(db: Database, account: string, input: unknown) {
  requireAccount(account);
  validateObject(input, ['photo']);
  const { photo } = input;
  if (photo === null) {
    await db.prepare(`DELETE FROM praxis_profile_photos WHERE account_id=? AND EXISTS (${active})`)
      .bind(account, account).run();
    return { photo:null };
  }
  if (typeof photo !== 'string' || photo.length > 28000 || photo.length % 4
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) throw new TypeError('Invalid picture');
  const bytes = atob(photo);
  if (!bytes.startsWith('\xff\xd8\xff') || !bytes.endsWith('\xff\xd9')) throw new TypeError('Expected JPEG');
  const saved = await db.prepare(`INSERT INTO praxis_profile_photos(account_id, jpeg_base64)
    SELECT ?, ? WHERE EXISTS (${active})
    ON CONFLICT(account_id) DO UPDATE SET jpeg_base64=excluded.jpeg_base64 RETURNING account_id`)
    .bind(account, photo, account).first();
  return saved ? { photo } : { error:'account_required' };
}
