import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { inviteAccount, OWNER_ACCOUNT } from '../src/accounts.mjs';
import { pilotProfile } from '../src/radar-profile.mjs';
import { onRequest } from '../web/praxis/functions/_middleware.js';
import { signedAccess } from './pages-access-fixture.mjs';
import { resumeBucket } from './resume-bucket.mjs';
import { d1 } from './sqlite-d1.mjs';

const site = 'https://praxis.indiolibanes.dev';
const issuer = 'https://fixture.cloudflareaccess.com';
const audience = 'a'.repeat(64);
const owner = 'owner@example.test';
const memberA = 'member-a@example.test';
const memberB = 'member-b@example.test';
const profile = '/api/praxis-radar/v1/profile';
const file = '/api/praxis-radar/v1/resume';
const resume = '/api/praxis/v1/me/resume';
const pdf = strToU8('%PDF-1.7\nSynthetic resume A');
const docx = zipSync({ 'word/document.xml': strToU8(
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:body><w:p><w:r><w:t>Synthetic resume B</w:t></w:r></w:p></w:body></w:document>',
) });

function json(body) {
  return { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } };
}

function upload(body, name = 'member-a.pdf', type = 'application/pdf') {
  return { method: 'PUT', body, headers: { 'Content-Type': type, 'X-Praxis-Filename': name } };
}

async function fixture(t) {
  const db = d1();
  t.after(() => db.sql.close());
  const bucket = resumeBucket();
  const access = signedAccess({ issuer, audience });
  t.mock.method(globalThis, 'fetch', access.fetchCerts);
  const env = {
    ACCESS_TEAM_DOMAIN: issuer, PRAXIS_SITE_ACCESS_AUD: audience, PRAXIS_SESSION_NOT_BEFORE: '1',
    PRAXIS_SITE_OWNER: owner, PRAXIS_PRODUCTION_BRANCH: 'main', CF_PAGES_BRANCH: 'main',
    PRAXIS_ENABLED: 'true', PRAXIS_DB: db, PRAXIS_PERSONAL_RADAR: 'true', PRAXIS_RADAR_RESUMES: bucket,
  };
  const { account: a } = await inviteAccount(db, OWNER_ACCOUNT, { email: memberA });
  const { account: b } = await inviteAccount(db, OWNER_ACCOUNT, { email: memberB });

  async function call(email, path, { claims, bindings, host = site, origin = site, method = 'GET', body, headers = {} } = {}) {
    const requestHeaders = new Headers({ Origin: origin, ...headers });
    if (email) requestHeaders.set('Cf-Access-Jwt-Assertion', access.token(email, claims));
    const request = new Request(host + path, { method, headers: requestHeaders, body });
    const response = await onRequest({ request, env: { ...env, ...bindings }, data: {}, functionPath: path.split('?')[0],
      waitUntil() {}, passThroughOnException() {}, next: () => assert.fail('API fell through to asset handling') });
    return { response, request };
  }
  async function expect(email, path, options, status = 200) {
    const { response } = await call(email, path, options);
    assert.equal(response.status, status, email + ' ' + (options?.method ?? 'GET') + ' ' + path +
      (response.status === status ? '' : ' ' + await response.clone().text()));
    return response;
  }
  function persisted() {
    return {
      searches: db.sql.prepare('SELECT * FROM praxis_radar_profiles ORDER BY account_id').all(),
      resumes: db.sql.prepare('SELECT * FROM praxis_resumes ORDER BY account_id').all(),
    };
  }
  return { a, b, db, bucket, call, expect, persisted };
}

test('standalone middleware persists each invited member’s Radar data and each account’s own structured resume', async (t) => {
  const { a, b, bucket, expect, persisted } = await fixture(t);
  const put = t.mock.method(bucket, 'put');
  const remove = t.mock.method(bucket, 'delete');
  const searchA = { ...pilotProfile, cities: ['Campo Grande'], skills: ['NR-10'], revision: 0 };
  const searchB = { ...pilotProfile, cities: ['São Paulo'], skills: ['NR-35'], email: true, hour: 9, revision: 0 };

  for (const [email, search] of [[memberA, searchA], [memberB, searchB]]) {
    const saved = await (await expect(email, profile, json(search))).json();
    assert.deepEqual(saved.profile, { ...search, revision: 1 });
  }
  await expect(memberB, file, upload(docx, 'member-b.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
  await expect(memberA, file + '?account_id=' + b.id, undefined, 404);
  await expect(memberA, file + '?account_id=' + b.id, upload(pdf));
  assert.deepEqual(put.mock.calls.map(call => call.arguments[0]),
    ['personal-radar/' + b.id + '/resume', 'personal-radar/' + a.id + '/resume']);

  for (const [email, headline] of [[owner, 'Owner resume'], [memberA, 'Resume A'], [memberB, 'Resume B']]) {
    const saved = await (await expect(email, resume, json({ revision: 0, resume: { headline } }))).json();
    assert.equal(saved.revision, 1);
    assert.equal(saved.resume.headline, headline);
  }

  const beforeConflict = persisted();
  assert.deepEqual(await (await expect(memberA, profile, json(searchA), 409)).json(), { error: 'radar_conflict' });
  assert.deepEqual(await (await expect(memberA, resume, json({ revision: 0, resume: {} }), 409)).json(),
    { error: 'resume_conflict' });
  assert.deepEqual(persisted(), beforeConflict);
  await expect(memberA, profile + '?account_id=' + b.id, json({ ...searchA, hour: 10, revision: 1 }));
  await expect(memberA, resume + '?account_id=' + OWNER_ACCOUNT, json({ revision: 1, resume: { headline: 'Resume A revised' } }));
  const own = await (await expect(memberA, resume)).json();
  assert.equal(own.revision, 2);
  assert.equal(own.resume.headline, 'Resume A revised');

  const rawA = await expect(memberA, file + '?account_id=' + b.id);
  assert.deepEqual(new Uint8Array(await rawA.arrayBuffer()), pdf);
  await expect(memberA, file + '?account_id=' + b.id, { method: 'DELETE' });
  assert.deepEqual(remove.mock.calls.map(call => call.arguments[0]), ['personal-radar/' + a.id + '/resume']);
  await expect(memberA, file, undefined, 404);
  const current = await (await expect(memberA, profile)).json();
  assert.equal(current.resume, null);
  assert.deepEqual(current.profile, { ...searchA, hour: 10, revision: 2 });

  await expect(owner, '/api/praxis/v1/accounts/' + a.id, {
    ...json({ status: 'disabled' }), method: 'PATCH',
  });
  const beforeDenied = persisted();
  for (const [path, options] of [[profile, json(searchA)], [file, upload(pdf)], [file, { method: 'DELETE' }],
    [resume, json({ revision: 2, resume: {} })]]) {
    await expect(memberA, path, options, 403);
  }
  await expect(memberA, file, undefined, 403);
  assert.deepEqual(persisted(), beforeDenied);
  assert.equal(put.mock.callCount(), 2);
  assert.equal(remove.mock.callCount(), 1);

  const other = await (await expect(memberB, profile)).json();
  assert.deepEqual(other.profile, { ...searchB, revision: 1 });
  assert.deepEqual(other.resume, { name: 'member-b.docx', size: docx.length });
  const rawB = await expect(memberB, file);
  assert.deepEqual(new Uint8Array(await rawB.arrayBuffer()), docx);
  for (const [email, headline] of [[owner, 'Owner resume'], [memberB, 'Resume B']]) {
    const stored = await (await expect(email, resume)).json();
    assert.equal(stored.revision, 1);
    assert.equal(stored.resume.headline, headline);
  }
});

test('standalone middleware rejects unauthorized or invalid writes without changing protected data', { timeout: 5000 }, async (t) => {
  const { bucket, call, expect, persisted } = await fixture(t);
  const put = t.mock.method(bucket, 'put');
  const remove = t.mock.method(bucket, 'delete');
  const write = json({ ...pilotProfile, revision: 0 });
  const before = persisted();
  for (const [caseName, email, options, status, error] of [
    ['owner Radar write', owner, {}, 405, 'read_only'],
    ['unknown account', 'unknown@example.test', {}, 403, 'account_required'],
    ['missing assertion', null, {}, 401, 'authentication_required'],
    ['wrong audience', memberA, { claims: { aud: ['b'.repeat(64)] } }, 401, 'invalid_session'],
    ['expired assertion', memberA, { claims: { exp: Math.floor(Date.now() / 1000) - 1 } }, 401, 'invalid_session'],
    ['external origin', memberA, { origin: 'https://external.example.test' }, 403, 'origin_denied'],
    ['unapproved host', memberA, { host: 'https://praxis.example.test' }, 403, 'environment_denied'],
    ['unapproved branch', memberA, { bindings: { CF_PAGES_BRANCH: 'preview' } }, 403, 'environment_denied'],
    ['missing pilot flag', memberA, { bindings: { PRAXIS_PERSONAL_RADAR: undefined } }, 405, 'read_only'],
    ['missing bucket', memberA, { bindings: { PRAXIS_RADAR_RESUMES: undefined } }, 405, 'read_only'],
  ]) {
    const { response, request } = await call(email, profile, { ...write, ...options });
    assert.equal(response.status, status, caseName);
    assert.deepEqual(await response.json(), { error }, caseName);
    assert.equal(request.bodyUsed, false, caseName);
    assert.deepEqual(persisted(), before, caseName);
  }
  for (const [path, options, status, error] of [
    [profile, { ...write, method: 'POST' }, 405, 'read_only'],
    [profile + '-other', write, 405, 'read_only'],
    [file, upload(strToU8('invalid PDF')), 400, 'radar_invalid'],
    [file, upload(new Uint8Array(5 * 1024 * 1024 + 1)), 413, 'radar_file_size'],
  ]) {
    assert.deepEqual(await (await expect(memberA, path, options, status)).json(), { error });
    assert.deepEqual(persisted(), before);
  }
  assert.equal(put.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);
});

test('the rate limit still blocks a would-be Radar write before the handler reads it', async (t) => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { call, expect, persisted } = await fixture(t);
  for (let i = 0; i < 90; i++) await expect(memberA, '/api/praxis/v1/session');
  const { response, request } = await call(memberA, profile, json({ ...pilotProfile, revision: 0 }));
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: 'rate_limited' });
  assert.equal(request.bodyUsed, false);
  assert.deepEqual(persisted(), { searches: [], resumes: [] });
});

// Audit S6-R02: profile and photo writes through the real guard on one shared database. Each account writes only its
// own rows, a forged account selector changes nothing elsewhere, and a paused member is refused without side effects.
test('standalone middleware keeps each account’s personal profile, photo and résumé isolated on one database', async (t) => {
  const { a, b, call, expect, persisted } = await fixture(t);
  const others = () => persisted().resumes.filter(row => row.account_id !== a.id);
  const rows = async email => ({
    profile: await (await expect(email, '/api/praxis/v1/me/profile')).json(),
    photo: (await (await expect(email, '/api/praxis/v1/me/photo')).json()).photo ?? null,
  });
  const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDAoMDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
  for (const [email, name] of [[owner, 'Owner sample'], [memberA, 'Member A sample'], [memberB, 'Member B sample']]) {
    const { revision } = await (await expect(email, '/api/praxis/v1/me/profile')).json();
    const saved = await (await expect(email, '/api/praxis/v1/me/profile', json({ revision, details: { name } }))).json();
    assert.equal(saved.details.name, name);
  }
  await expect(memberA, '/api/praxis/v1/me/photo', json({ photo: jpeg }));
  for (const [email, headline] of [[owner, 'Owner résumé'], [memberA, 'Résumé A'], [memberB, 'Résumé B']]) {
    await expect(email, resume, json({ revision: 0, resume: { headline } }));
  }
  const before = { owner: await rows(owner), b: await rows(memberB) };
  const resumes = others();
  assert.equal(resumes.length, 2);
  assert.equal(before.b.photo, null);
  const own = await rows(memberA);
  assert.equal(own.photo, jpeg);
  // A forged selector, in the query or the body, never reaches another account's rows.
  const forged = [
    [memberA, '/api/praxis/v1/me/profile?account_id=' + b.id, json({ revision: own.profile.revision, details: { name: 'Forged' } })],
    [memberA, '/api/praxis/v1/me/profile', json({ revision: own.profile.revision, details: { name: 'Forged' }, account_id: b.id })],
    [memberA, '/api/praxis/v1/me/photo?account_id=' + b.id, json({ photo: null })],
    [memberA, resume + '?account_id=' + b.id, json({ revision: 1, resume: { headline: 'Forged' } })],
    [memberA, resume, json({ revision: 1, resume: { headline: 'Forged' }, account_id: b.id })],
  ];
  for (const [email, path, options] of forged) await call(email, path, options);
  assert.deepEqual({ owner: await rows(owner), b: await rows(memberB) }, before);
  assert.deepEqual(others(), resumes);
  // A member cannot manage accounts, and a paused member cannot write.
  const { response: invite } = await call(memberA, '/api/praxis/v1/accounts', { ...json({ email: 'x@example.test' }), method: 'POST' });
  assert.ok(invite.status >= 400);
  await expect(owner, '/api/praxis/v1/accounts/' + a.id, { ...json({ status: 'disabled' }), method: 'PATCH' });
  const paused = await rows(owner);
  const stored = persisted().resumes;
  for (const [path, body] of [['/api/praxis/v1/me/profile', { revision: 99, details: { name: 'Paused' } }], ['/api/praxis/v1/me/photo', { photo: null }],
    [resume, { revision: 2, resume: { headline: 'Paused' } }]]) {
    const { response } = await call(memberA, path, json(body));
    assert.equal(response.status, 403, path);
  }
  assert.deepEqual(await rows(owner), paused);
  // PE-01 through the guard: the paused member's own stored résumé is read back unchanged, not only the others'.
  assert.deepEqual(persisted().resumes, stored);
  assert.deepEqual(await rows(memberB), before.b);
});

test('Radar preserves existing applications and other members across upload, replacement and deletion', async t => {
  const { a, b, db, bucket, expect, persisted } = await fixture(t);
  const { createApplication } = await import('../src/applications.mjs');
  for (const account of [OWNER_ACCOUNT, a.id, b.id]) {
    await createApplication(db, account, 'synthetic', 'existing-record-' + account, {
      role: 'Synthetic role', company: 'Example', status: 'submitted', job_url: 'https://example.test/job',
    });
  }
  const applications = () => ['applications', 'application_events', 'companies'].map(table =>
    db.sql.prepare('SELECT * FROM ' + table + ' ORDER BY id').all());
  const original = applications();
  assert.equal(original[0].length, 3);
  assert.equal(original[1].length, 3);
  const object = id => bucket.get('personal-radar/' + id + '/resume');
  const read = async id => structuredClone({
    file: await object(id), search: persisted().searches.find(row => row.account_id === id),
  });
  for (const [user, id, other] of [[memberA, a.id, b.id], [memberB, b.id, a.id]]) {
    const untouched = await read(other);
    const check = async () => {
      assert.deepEqual(await read(other), untouched);
      assert.deepEqual(applications(), original);
    };
    await expect(user, profile, json({ ...pilotProfile, revision: 0 }));
    await check();
    for (const revision of [1, 2]) {
      const bytes = strToU8('%PDF-1.7\\nSynthetic ' + id + ' ' + revision);
      await expect(user, file + '?account_id=' + other, upload(bytes));
      assert.deepEqual((await object(id)).body, bytes);
      assert.deepEqual(new Uint8Array(await (await expect(user, file)).arrayBuffer()), bytes);
      await check();
      await expect(user, profile, json({ ...pilotProfile, hour: 10 + revision, revision }));
      assert.equal((await read(id)).search.revision, revision + 1);
      await check();
    }
  }
  const invalid = [
    upload(pdf, 'test%0A.pdf'), upload(pdf, 'test%2Ffile.pdf'), upload(pdf, 'test%5Cfile.pdf'),
    upload(pdf, 'x'.repeat(137) + '.pdf'), upload(pdf, 'x.pdf', 'text/plain'),
    upload(new Uint8Array(5 * 1024 * 1024 + 1)),
  ];
  const both = async () => [await read(a.id), await read(b.id), applications()];
  const intact = await both();
  for (const options of invalid) {
    await expect(memberA, file, options, options.body.length > 5 * 1024 * 1024 ? 413 : 400);
    assert.deepEqual(await both(), intact);
  }
  for (const [email, bindings, status] of [
    [owner, {}, 405], ['unknown@example.test', {}, 403],
    [memberA, { PRAXIS_PERSONAL_RADAR: 'false' }, 405],
    [memberA, { PRAXIS_RADAR_RESUMES: undefined }, 405],
  ]) {
    for (const [path, options] of [[file, upload(pdf)], [file, { method: 'DELETE' }],
      [profile, json({ ...pilotProfile, revision: 3 })]]) {
      await expect(email, path, { ...options, bindings }, status);
      assert.deepEqual(await both(), intact);
    }
  }
  for (const [user, id, other] of [[memberB, b.id, a.id], [memberA, a.id, b.id]]) {
    const untouched = await read(other);
    await expect(user, file + '?account_id=' + other, { method: 'DELETE' });
    assert.equal(await object(id), undefined);
    assert.deepEqual(await read(other), untouched);
    assert.deepEqual(applications(), original);
  }
});

test('Radar rejects non-pilot role values before any storage write', async t => {
  const { db, call, bucket, persisted, a } = await fixture(t);
  const prepare = db.prepare.bind(db);
  // Standalone schema permits only owner and member. Supply other roles at
  // the identity lookup boundary, retaining the real middleware and storage.
  let role;
  t.mock.method(db, 'prepare', sql => {
    if (sql !== 'SELECT * FROM praxis_accounts WHERE email=?') return prepare(sql);
    return { bind: () => ({ first: async () => ({ ...a, role, status: 'active' }) }) };
  });
  const key = 'personal-radar/' + a.id + '/resume';
  await bucket.put(key, pdf, { customMetadata: { name: 'prior.pdf' } });
  const before = persisted();
  for (role of ['reader', 'editor', 'unrecognized']) {
    for (const [path, options] of [[file, upload(docx)], [file, { method: 'DELETE' }],
      [profile, json({ ...pilotProfile, revision: 0 })]]) {
      const { response } = await call(memberA, path, options);
      assert.equal(response.status, 405);
      assert.deepEqual((await bucket.get(key)).body, pdf);
      assert.deepEqual(persisted(), before);
    }
  }
});

test('Watchdog isolates records through the real gate and preserves career data', async t => {
  const { db, call, expect, a } = await fixture(t);
  const { readFileSync } = await import('node:fs');
  for (const migration of ['0010_webmail', '0011_watchdog', '0012_watchdog_mail', '0013_watchdog_notifications']) {
    db.sql.exec(readFileSync(new URL('../migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  const { createApplication } = await import('../src/applications.mjs');
  const prefix = '/api/praxis-watchdog/v1/';
  const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const subscriber = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const encode = buffer => Buffer.from(buffer).toString('base64url');
  const bindings = {
    PRAXIS_WATCHDOG_ENABLED: 'true', PRAXIS_WATCHDOG_PUSH: 'true',
    PRAXIS_WATCHDOG_PUSH_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),
    PRAXIS_WATCHDOG_VAPID_PUBLIC: encode(await crypto.subtle.exportKey('raw', vapid.publicKey)),
    PRAXIS_WATCHDOG_VAPID_PRIVATE: (await crypto.subtle.exportKey('jwk', vapid.privateKey)).d,
    PRAXIS_WATCHDOG_VAPID_SUBJECT: 'mailto:fixture@example.test',
  };
  const device = { endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-local-only', expirationTime: null,
    keys: { p256dh: encode(await crypto.subtle.exportKey('raw', subscriber.publicKey)), auth: encode(new Uint8Array(16)) } };
  const people = [[owner, OWNER_ACCOUNT], [memberA, a.id]];
  const evidence = 'a'.repeat(64);
  for (const [email, id] of people) {
    await createApplication(db, id, 'synthetic', 'existing-' + id, {
      role: 'Example', company: 'Example', status: 'submitted', job_url: 'https://example.test/job',
    });
    await expect(email, resume, json({ revision: 0, resume: { headline: 'Synthetic' } }));
    if (email === memberA) await expect(email, profile, json({ ...pilotProfile, revision: 0 }));
    db.sql.prepare('INSERT INTO praxis_watchdog_evidence(account_id,id,content_key,data,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(id, evidence, evidence, JSON.stringify({ kind: 'renewal' }), '2026-06-15', '2026-06-15');
  }
  const career = () => JSON.stringify(['applications', 'companies', 'application_events', 'praxis_accounts',
    'praxis_resumes', 'praxis_radar_profiles'].map(name => db.sql.prepare('SELECT * FROM ' + name).all()));
  const protectedRows = career();
  const tables = db.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'praxis_watchdog_%'").all()
    .map(row => row.name).filter(name => db.sql.prepare('PRAGMA table_info(' + name + ')').all().some(row => row.name === 'account_id'));
  const snapshot = id => JSON.stringify(tables.map(name => db.sql.prepare('SELECT * FROM ' + name + ' WHERE account_id=?').all(id)));
  const id = 'shared_fixture_id';
  async function operation(email, path, method = 'GET', body, status = 200) {
    const [, other] = people.find(([user]) => user !== email);
    const before = snapshot(other);
    const response = await expect(email, prefix + path, { bindings, ...(body && json(body)), method }, status);
    assert.equal(snapshot(other), before);
    assert.equal(career(), protectedRows);
    return response.json();
  }
  const amount = { currency: 'BRL', minor: 1200 };
  for (const [email, account] of people) {
    await operation(email, 'subscriptions', 'POST', { id, data: { name: account, status: 'active', amount } }, 201);
    await operation(email, 'cases', 'POST', { id, subscriptionId: id, data: { kind: 'refund', status: 'recorded' } }, 201);
    await operation(email, 'ledger', 'POST', { id, subscriptionId: id, data: { kind: 'charge', occurredAt: '2026-06-01', amount } }, 201);
    const { revision, timeZone, offsets, retentionDays, digest } = await operation(email, 'settings');
    await operation(email, 'settings', 'PUT', { revision, data: { timeZone, offsets, retentionDays, digest } });
    await operation(email, 'evidence/' + evidence, 'PATCH', { state: 'reviewed' });
    await operation(email, 'push', 'PUT', device);
    const records = await operation(email, 'data');
    assert.deepEqual(records.subscriptions.map(item => item.name), [account]);
    for (const table of ['cases', 'ledger', 'settings', 'evidence', 'push_devices']) assert.equal(records[table].length, 1, table);
  }
  const erase = { ...json({ confirm: 'erase_watchdog_data' }), method: 'DELETE', bindings };
  async function denied(email, options, expected) {
    const before = people.map(([, key]) => snapshot(key));
    const { response } = await call(email, prefix + 'data', options);
    if (expected) assert.equal(response.status, expected);
    assert.ok([401, 403, 404, 405, 503].includes(response.status), String(response.status));
    assert.deepEqual(people.map(([, key]) => snapshot(key)), before);
  }
  await denied(memberA, { ...erase, bindings: { PRAXIS_WATCHDOG_ENABLED: 'false' } });
  await denied(memberA, { ...erase, host: 'https://preview.example.test' });
  await denied('unknown@example.test', erase);
  for (const [email] of people) {
    await operation(email, 'push', 'DELETE', { endpoint: device.endpoint });
    await operation(email, 'data', 'DELETE', { confirm: 'erase_watchdog_data' });
    assert.equal((await operation(email, 'data')).subscriptions.length, 0);
  }
  await operation(memberA, 'subscriptions', 'POST', { id, data: { name: 'Keep', status: 'active' } }, 201);
  await expect(owner, '/api/praxis/v1/accounts/' + a.id, { ...json({ status: 'disabled' }), method: 'PATCH' });
  await denied(memberA, erase);
  const prepare = db.prepare.bind(db);
  // Reader is not representable in standalone SQL. Substitute only the identity lookup.
  t.mock.method(db, 'prepare', sql => sql === 'SELECT * FROM praxis_accounts WHERE email=?'
    ? { bind: () => ({ first: async () => ({ ...a, role: 'reader', status: 'active' }) }) } : prepare(sql));
  await denied(memberA, erase, 405);
});

test('Radar accepts exactly 5 MiB and preserves that file after an oversized replacement', async t => {
  const {expect,bucket} = await fixture(t);
  const put = t.mock.method(bucket,'put');
  const limit = 5*1024*1024;
  const bytes = new Uint8Array(limit);
  bytes.set(pdf);
  bytes[limit-1] = 42;
  const saved = await expect(memberA,file,upload(bytes,'limit.PDF'));
  assert.deepEqual(await saved.json(),{resume:{name:'limit.PDF',size:limit}});
  const tooLarge = new Uint8Array(limit+1);
  tooLarge.set(pdf);
  const rejected = await expect(memberA,file,upload(tooLarge),413);
  assert.deepEqual(await rejected.json(),{error:'radar_file_size'});
  assert.equal(put.mock.callCount(),1);
  assert.deepEqual(new Uint8Array(await (await expect(memberA,file)).arrayBuffer()),bytes);
});

test('Radar checks the DOCX document size and path before replacing an existing resume', async t => {
  const {expect,bucket} = await fixture(t);
  const put = t.mock.method(bucket,'put');
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const archive = (size,path='word/document.xml') => zipSync({[path]:new Uint8Array(size)});
  const exact = archive(4_000_000);
  await expect(memberA,file,upload(exact,'valid.DOCX',type));
  for (const bytes of [archive(4_000_001),archive(50,'word/other.xml'),pdf]) {
    const rejected = await expect(memberA,file,upload(bytes,'replacement.docx',type),400);
    assert.deepEqual(await rejected.json(),{error:'radar_invalid'});
  }
  assert.equal(put.mock.callCount(),1);
  assert.deepEqual(new Uint8Array(await (await expect(memberA,file)).arrayBuffer()),exact);
});

test('Radar downloads encode filenames and expose no bytes in profile metadata', async t => {
  const {expect} = await fixture(t);
  const name = "Currículo (A)'*.pdf";
  await expect(memberA,file,upload(pdf,encodeURIComponent(name)));
  const response = await expect(memberA,file);
  assert.equal(response.headers.get('content-disposition'),
    "attachment; filename*=UTF-8''Curr%C3%ADculo%20%28A%29%27%2a.pdf");
  assert.equal(response.headers.get('content-type'),'application/pdf');
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  const own = await (await expect(memberA,profile)).json();
  assert.deepEqual(own.resume,{name,size:pdf.byteLength});
  assert.doesNotMatch(JSON.stringify(own),/Synthetic resume|%PDF-/);
  assert.equal((await (await expect(memberB,profile)).json()).resume,null);
});

test('Radar denies non-pilot reads before consulting storage', async t => {
  const {expect,bucket} = await fixture(t);
  const reads = ['get','head'].map(key=>t.mock.method(bucket,key));
  for (const path of [profile,file]) {
    await expect(owner,path,{},404);
    await expect(memberA,path,{bindings:{PRAXIS_PERSONAL_RADAR:'false'}},404);
    await expect(memberA,path,{bindings:{PRAXIS_RADAR_RESUMES:undefined}},404);
  }
  for (const read of reads) assert.equal(read.mock.callCount(),0);
});

test('Radar maps storage outages to a private error without exposing the key or provider message', async t => {
  const {expect,bucket} = await fixture(t);
  for (const [method,path,options] of [['head',profile,{}],['get',file,{}],['put',file,upload(pdf)],['delete',file,{method:'DELETE'}]]) {
    const failure = t.mock.method(bucket,method,async key=>{throw new Error('provider fixture '+key);});
    const response = await expect(memberA,path,options,503);
    assert.deepEqual(await response.json(),{error:'service_unavailable'});
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(failure.mock.callCount(),1);
  }
});

test('Radar rejects profile account overrides and keeps the previous revision and opt-in', async t => {
  const {expect,persisted,b} = await fixture(t);
  await expect(memberA,profile,json({...pilotProfile,revision:0}));
  const before = persisted();
  for (const changes of [{account_id:b.id},{account:b.id},{email:'true'},{revision:-1}]) {
    const rejected = await expect(memberA,profile,json({...pilotProfile,revision:1,email:true,...changes}),400);
    assert.deepEqual(await rejected.json(),{error:'radar_invalid'});
  }
  assert.deepEqual(persisted(),before);
});
