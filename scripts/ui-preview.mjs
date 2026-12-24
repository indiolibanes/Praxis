// Standalone test process. Run after npm run build, optionally with --member and --private-profile.
// --exit-with-parent ends this process when its parent closes our stdin, so a killed runner leaves nothing behind.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { extname } from 'node:path';
import { d1 } from '../tests/sqlite-d1.mjs';
import { signedAccess } from '../tests/pages-access-fixture.mjs';
import { resumeBucket } from '../tests/resume-bucket.mjs';
import { OWNER_ACCOUNT, inviteAccount, resolveAccount } from '../src/accounts.mjs';
import { createApplication } from '../src/applications.mjs';
import { ingestOpportunities, listOpportunities, updateOpportunity } from '../src/opportunities.mjs';
import { watchdogApi } from '../web/praxis/watchdog-api.mjs';
import { onRequest } from '../web/praxis/functions/_middleware.js';

if (process.argv.includes('--exit-with-parent')) {
  process.stdin.on('close', () => process.exit(0));
  process.stdin.resume();
}
// PRAXIS_PREVIEW_NOW starts the process clock at a fixed instant (the clock keeps running), so the
// dates drawn in the captures do not depend on the day the suite runs.
const pinned = Date.parse(process.env.PRAXIS_PREVIEW_NOW ?? '');
if (Number.isFinite(pinned)) {
  const offset = pinned - Date.now();
  globalThis.Date = new Proxy(Date, {
    construct: (target, args) => args.length ? new target(...args) : new target(target.now() + offset),
    apply: target => new target(target.now() + offset).toString(),
    get(target, key) {
      if (key === 'now') return () => target.now() + offset;
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
const member = process.argv.includes('--member');
const owner = 'owner@example.test';
const email = member ? 'member@example.test' : owner;
const db = d1({ schema: (await readdir(new URL('../migrations/', import.meta.url)))
  .filter(file => file.endsWith('.sql')).sort() });
await resolveAccount(db, owner, owner);
await inviteAccount(db, OWNER_ACCOUNT, { email: 'member@example.test' });
// Synthetic records only. Several of each kind, in different states, so lists, filters and sorting have something to work on.
const applications = [
  ['Orion Test', 'Analista', 'submitted'], ['Vega Test', 'Técnico de campo', 'interview'],
  ['Sirius Test', 'Redator', 'rejected'], ['Lira Test', 'Revisor', 'preparing'],
];
for (const [index, [company, role, status]] of applications.entries()) {
  await createApplication(db, OWNER_ACCOUNT, 'preview', 'preview-application-' + (index + 1), {
    company, role, status, job_url: 'https://example.test/' + (index + 1),
  });
}
// Equal match scores fall back to discovery time. Use one instant for this synthetic batch
// so crossing a millisecond boundary cannot reorder the profile fixture.
const discoveredAt = new Date().toISOString();
const discovered = [
  ['Luna Test', 'Eletricista', 'Fixture', 90, 'open'], ['Aurora Test', 'Técnico de manutenção', 'Plataforma Beta', 45, 'open'],
  ['Vesta Test', 'Redator', 'Fixture', undefined, 'unknown'], ['Nox Test', 'Operador', 'Plataforma Beta', 72, 'closed'],
  ['Rhea Test', 'Auxiliar', 'Fixture', 30, 'open'],
];
await ingestOpportunities(db, OWNER_ACCOUNT, { schema_version: 1, run_id: 'preview-fixtures', items: discovered.map(
  ([company, role, platform, relevance, availability], index) => ({ company, role, platform,
    job_url: 'https://example.test/opportunity-' + (index + 1), discovered_at: discoveredAt, availability,
    ...(relevance === undefined ? {} : { relevance }) })) });
// One opportunity is already handled, so the "handled" view and the default view differ.
const rhea = (await listOpportunities(db, OWNER_ACCOUNT, 0, true)).items.find(item => item.company === 'Rhea Test');
await updateOpportunity(db, OWNER_ACCOUNT, rhea.id, { state: 'discarded', discard_reason: 'Synthetic fixture', revision: rhea.revision });

// Subscriptions through the real Watchdog handler: an active monthly, an annual one, one with renewal disabled,
// a charge and a refund case.
const watchEnv = { PRAXIS_DB: db, PRAXIS_WATCHDOG_ENABLED: 'true' };
// Records are listed newest first. Each one is stamped a few seconds apart so two of them can never share a
// timestamp, which would leave their order to the tie-breaker and change between runs.
let stamp = Date.now() - 600_000;
async function watchdog(path, body) {
  stamp += 10_000;
  const site = 'https://praxis.example.test';
  const response = await watchdogApi(new Request(site + '/api/praxis-watchdog/v1/' + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: site }, body: JSON.stringify(body) }),
  watchEnv, { account: OWNER_ACCOUNT, role: 'owner' }, path, new Date(stamp));
  if (response.status !== 201 && response.status !== 200) throw new Error('Watchdog fixture ' + path + ' failed: ' + response.status);
}
const base = { status: 'active', autoRenew: true, intervalUnit: 'months', intervalCount: 1, email: 'fixture@example.test' };
await watchdog('subscriptions', { id: 'fixture_notes', data: { ...base, name: 'Example Notes', nextRenewalOn: '2026-06-20',
  anchorDay: 20, amount: { minor: 4900, currency: 'BRL' }, category: 'Produtividade' } });
await watchdog('subscriptions', { id: 'fixture_cloud', data: { ...base, name: 'Sample Cloud', nextRenewalOn: '2026-09-01',
  anchorDay: 1, intervalCount: 12, amount: { minor: 59880, currency: 'BRL' }, category: 'Armazenamento' } });
await watchdog('subscriptions', { id: 'fixture_studio', data: { ...base, name: 'Trial Studio', status: 'renewal_disabled',
  autoRenew: false, nextRenewalOn: '2026-07-05', anchorDay: 5, amount: { minor: 1990, currency: 'BRL' }, category: 'Criação' } });
await watchdog('ledger', { id: 'fixture_charge', subscriptionId: 'fixture_notes', data: { kind: 'charge',
  amount: { minor: 4900, currency: 'BRL' }, occurredAt: '2026-05-20' } });
await watchdog('cases', { id: 'fixture_refund', subscriptionId: 'fixture_notes', data: { kind: 'refund',
  status: 'awaiting_response', amount: { minor: 4900, currency: 'BRL' }, chargedAt: '2026-05-20T15:58-04:00',
  notifiedOn: '2026-06-10' } });

const issuer = 'https://sample.cloudflareaccess.com';
const audience = randomBytes(32).toString('hex');
const env = {
  ACCESS_TEAM_DOMAIN: issuer, PRAXIS_SITE_ACCESS_AUD: audience, PRAXIS_SESSION_NOT_BEFORE: '1',
  PRAXIS_SITE_OWNER: owner, PRAXIS_PRODUCTION_BRANCH: 'fixture', CF_PAGES_BRANCH: 'fixture',
  PRAXIS_ENABLED: 'true', PRAXIS_DB: db, PRAXIS_PERSONAL_RADAR: 'true', PRAXIS_RADAR_RESUMES: resumeBucket(),
  PRAXIS_APPLICATIONS_OWNER_WRITE: 'true', PRAXIS_OPPORTUNITIES_OWNER_WRITE: 'true',
  PRAXIS_LIMITS_ENABLED: 'true', PRAXIS_WATCHDOG_ENABLED: 'true', PRAXIS_WEBMAIL_ENABLED: 'true',
  // --private-profile binds a random, synthetic key so the encrypted CPF and address fields are available.
  ...(process.argv.includes('--private-profile') && { PRAXIS_PROFILE_PRIVATE_KEY: randomBytes(32).toString('hex') }),
  PRAXIS_WEBMAIL_KEY: randomBytes(32).toString('hex'), PRAXIS_MAIL_GATEWAY_TOKEN: randomBytes(32).toString('hex'),
  PRAXIS_MAIL_GATEWAY_URL: 'https://mail.example.test/v1/mail',
};

// Exercise the installed verifier with a process-local key. Never contact providers.
const access = signedAccess({ issuer, audience });
globalThis.fetch = access.fetchCerts;

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain' };
async function asset(path) {
  const file = path === '/' ? '/index.html' : ['/app', '/subscriptions', '/webmail'].includes(path) ? path + '.html' : path;
  try {
    const body = await readFile(new URL('../web/praxis/dist' + file, import.meta.url));
    return new Response(body, { headers: { 'Content-Type': types[extname(file)] } });
  } catch { return new Response(null, { status: 404 }); }
}

// The guard checks the canonical URL. This is only a Request object, never a network destination.
const canonical = 'https://praxis.indiolibanes.dev';
const server = createServer(async (req, res) => {
  try {
    const host = '127.0.0.1:' + server.address().port;
    const origin = 'http://' + host;
    const url = new URL(req.url, origin);
    if (req.headers.host !== host || url.origin !== origin ||
        (req.headers.origin && req.headers.origin !== origin) ||
        !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) {
      return res.writeHead(403).end();
    }
    const headers = new Headers({ 'Cf-Access-Jwt-Assertion': access.token(email) });
    for (const name of ['content-type', 'sec-fetch-site', 'idempotency-key', 'x-praxis-filename']) {
      if (req.headers[name]) headers.set(name, req.headers[name]);
    }
    if (req.headers.origin) headers.set('Origin', canonical);
    const request = new Request(canonical + url.pathname + url.search, {
      method: req.method, headers, duplex: 'half', body: ['GET','HEAD'].includes(req.method) ? undefined : req,
    });
    const response = await onRequest({ request, env, data: {}, functionPath: url.pathname,
      waitUntil() {}, passThroughOnException() {}, next: () => asset(url.pathname) });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port));
