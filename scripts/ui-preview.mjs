// Standalone test process. Run after npm run build, optionally with --member.
// --exit-with-parent ends this process when its parent closes our stdin, so a killed runner leaves nothing behind.
import { createServer } from 'node:http';
import { randomBytes, generateKeyPairSync, sign } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { extname } from 'node:path';
import { d1 } from '../tests/sqlite-d1.mjs';
import { OWNER_ACCOUNT, inviteAccount, resolveAccount } from '../src/accounts.mjs';
import { createApplication } from '../src/applications.mjs';
import { ingestOpportunities } from '../src/opportunities.mjs';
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
await createApplication(db, OWNER_ACCOUNT, 'preview', 'preview-application', {
  company: 'Orion Test', role: 'Analista', status: 'submitted', job_url: 'https://example.test/1',
});
await ingestOpportunities(db, OWNER_ACCOUNT, { schema_version: 1, run_id: 'preview-fixtures', items: [{
  company: 'Luna Test', role: 'Eletricista', platform: 'Fixture', job_url: 'https://example.test/2',
  discovered_at: new Date().toISOString(), availability: 'open', relevance: 90,
}] });

const issuer = 'https://sample.cloudflareaccess.com';
const audience = randomBytes(32).toString('hex');
let resume;
const env = {
  ACCESS_TEAM_DOMAIN: issuer, PRAXIS_SITE_ACCESS_AUD: audience, PRAXIS_SESSION_NOT_BEFORE: '1',
  PRAXIS_SITE_OWNER: owner, PRAXIS_PRODUCTION_BRANCH: 'fixture', CF_PAGES_BRANCH: 'fixture',
  PRAXIS_ENABLED: 'true', PRAXIS_DB: db, PRAXIS_PERSONAL_RADAR: 'true', PRAXIS_RADAR_RESUMES: {
    async head() { return resume; },
    async get() { return resume; },
    async put(key, body, metadata) {
      resume = { ...metadata, body, size: body.byteLength };
      return resume;
    },
    async delete() { resume = undefined; },
  },
  PRAXIS_APPLICATIONS_OWNER_WRITE: 'true', PRAXIS_OPPORTUNITIES_OWNER_WRITE: 'true',
  PRAXIS_WATCHDOG_ENABLED: 'true', PRAXIS_WEBMAIL_ENABLED: 'true',
  PRAXIS_WEBMAIL_KEY: randomBytes(32).toString('hex'), PRAXIS_MAIL_GATEWAY_TOKEN: randomBytes(32).toString('hex'),
  PRAXIS_MAIL_GATEWAY_URL: 'https://mail.example.test/v1/mail',
};

// Exercise the installed verifier with a process-local key. Never contact providers.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
globalThis.fetch = async url => {
  if (url !== issuer + '/cdn-cgi/access/certs') throw new Error('External fetch disabled');
  return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'preview', alg: 'RS256' }] });
};
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
function token() {
  const iat = Math.floor(Date.now() / 1000);
  const data = encode({ alg: 'RS256', kid: 'preview' }) + '.' +
    encode({ iss: issuer, aud: [audience], iat, exp: iat + 120, sub: 'fixture', email });
  return data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url');
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
async function asset(path) {
  const file = path === '/' ? '/index.html' : ['/subscriptions', '/webmail'].includes(path) ? path + '.html' : path;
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
    const headers = new Headers({ 'Cf-Access-Jwt-Assertion': token() });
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
