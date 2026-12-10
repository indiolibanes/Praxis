import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardShare } from '../src/share-gate.mjs';

const issuer = 'https://example.cloudflareaccess.com';
const aud = 'a'.repeat(64);
const prod = 'https://share.horologiarius.com';
const preview = 'https://feat-praxis-read-only-access.horologiarius-share.pages.dev';
const now = Math.floor(Date.now() / 1000);
const grant = {
  praxis: { 'owner@example.test': 'owner', 'reader@example.test': 'reader' },
  pi: { 'pi@example.test': 'reader' },
};
function fixture({ origin = prod, method = 'GET', token = true, claims = {}, bindings = {}, count = 1 } = {}) {
  const headers = { Origin: origin };
  if (token) headers['Cf-Access-Jwt-Assertion'] = 'test';
  return {
    request: new Request(origin + '/api/praxis/v1/applications', { method, headers }),
    env: {
      SHARE_RUNTIME: 'production', CF_PAGES_BRANCH: 'share-vault', ACCESS_TEAM_DOMAIN: issuer,
      SHARE_ACCESS_AUD: aud, SHARE_SESSION_NOT_BEFORE: String(now - 60), SHARE_COLLECTION_ACCESS: JSON.stringify(grant),
      PRAXIS_ENABLED: 'true', PRAXIS_DB: { prepare: () => ({ bind: () => ({ first: async () => ({ requests: count }) }) }) },
      ...bindings,
    },
    data: { cloudflareAccess: { JWT: { payload: { sub: 'example', email: 'owner@example.test', iss: issuer, aud: [aud], exp: now + 60, iat: now - 20, ...claims } } } },
    next: () => Response.json({ records: [] }),
  };
}
const verified = () => (context) => context.next();
const praxis = { collection: 'praxis', api: true };

test('manual ingestion requires the standalone host, owner, dedicated audience and same origin', async () => {
  const origin = 'https://praxis.indiolibanes.dev';
  const path = '/api/praxis-opportunities/v1/sync';
  const siteAud = 'b'.repeat(64);
  const options = { ...praxis, standalone: true };
  const make = ({ host = origin, browserOrigin = origin, email = 'owner@example.test', audience = siteAud, enabled = 'true' } = {}) => {
    const context = fixture({ claims: { email, aud: audience }, bindings: {
      PRAXIS_SITE_ACCESS_AUD: siteAud, PRAXIS_SITE_OWNER: 'owner@example.test', PRAXIS_SESSION_NOT_BEFORE: String(now - 60),
      PRAXIS_RADAR_SYNC: enabled, PRAXIS_PRODUCTION_BRANCH: 'main', CF_PAGES_BRANCH: 'main',
    } });
    context.request = new Request(host + path, { method: 'POST', headers: {
      Origin: browserOrigin, 'Cf-Access-Jwt-Assertion': 'synthetic',
    } });
    return context;
  };
  for (const [context, expected] of [
    [make(), 200],
    [make({ host: 'https://praxis.pages.dev' }), 403],
    [make({ browserOrigin: prod }), 403],
    [make({ email: 'reader@example.test' }), 403],
    [make({ audience: aud }), 403],
    [make({ enabled: 'false' }), 405],
  ]) assert.equal((await guardShare(context, verified, options)).status, expected);
});

test('owner and authorized reader can read, but a PI reader and an unknown identity cannot', async () => {
  for (const email of ['owner@example.test', 'reader@example.test', 'pi@example.test', 'unknown@example.test']) {
    const response = await guardShare(fixture({ claims: { email } }), verified, praxis);
    assert.equal(response.status, /^(owner|reader)@/.test(email) ? 200 : 403);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  }
});
test('production blocks writes and preview only permits owner writes on its exact host and branch', async () => {
  assert.equal((await guardShare(fixture({ method: 'PATCH' }), verified, praxis)).status, 405);
  const bindings = { SHARE_RUNTIME: 'preview', CF_PAGES_BRANCH: 'feat/praxis-read-only-access', PRAXIS_READ_ONLY: 'false' };
  assert.equal((await guardShare(fixture({ origin: preview, method: 'POST', bindings }), verified, praxis)).status, 200);
  assert.equal((await guardShare(fixture({ origin: preview, method: 'POST', bindings, claims: { email: 'reader@example.test' } }), verified, praxis)).status, 403);
  assert.equal((await guardShare(fixture({ origin: preview, bindings: { ...bindings, CF_PAGES_BRANCH: 'other' } }), verified, praxis)).status, 403);
  assert.equal((await guardShare(fixture({ origin: 'https://other.horologiarius-share.pages.dev', bindings }), verified, praxis)).status, 403);
});
test('denies missing, invalid, stale and mismatched assertions', async () => {
  assert.equal((await guardShare(fixture({ token: false }), verified, praxis)).status, 401);
  assert.equal((await guardShare(fixture(), () => () => new Response(null, { status: 403 }), praxis)).status, 401);
  for (const [claims, status] of [[{ exp: now - 1 }, 401], [{ iat: now - 61 }, 401], [{ aud: ['other'] }, 403], [{ iss: 'incorrect' }, 403], [{ email: '' }, 403]]) {
    assert.equal((await guardShare(fixture({ claims }), verified, praxis)).status, status);
  }
});
test('disabled service and rate limits produce distinct status codes', async () => {
  assert.equal((await guardShare(fixture({ bindings: { PRAXIS_ENABLED: 'false' } }), verified, praxis)).status, 503);
  assert.equal((await guardShare(fixture({ count: 91 }), verified, praxis)).status, 429);
});

test('production owner may write only the explicitly enabled opportunity endpoint', async () => {
  const options = { collection:'praxis',api:true,opportunityWrite:true };
  const make = (email, path, enabled) => {
    const context=fixture({method:'PATCH',claims:{email},bindings:{PRAXIS_OPPORTUNITIES_OWNER_WRITE:enabled}});
    context.request=new Request(prod+path,{method:'PATCH',headers:{Origin:prod,'Cf-Access-Jwt-Assertion':'test'}});
    return context;
  };
  const route='/api/praxis-opportunities/v1/opportunities/synthetic';
  assert.equal((await guardShare(make('owner@example.test',route,'true'),verified,options)).status,200);
  assert.equal((await guardShare(make('reader@example.test',route,'true'),verified,options)).status,405);
  assert.equal((await guardShare(make('owner@example.test',route,'false'),verified,options)).status,405);
  assert.equal((await guardShare(make('owner@example.test','/api/praxis/v1/applications/synthetic','true'),verified,options)).status,405);
});

test('owner confirmation route is separately restricted', async () => {
  const make = (route,email,enabled) => {
    const context=fixture({method:'POST',claims:{email},bindings:{PRAXIS_OPPORTUNITIES_OWNER_WRITE:enabled}});
    context.request=new Request(prod+route,{method:'POST',headers:{Origin:prod,'Cf-Access-Jwt-Assertion':'test'}});
    return context;
  };
  const options={collection:'praxis',api:true,opportunityWrite:true};
  for (const endpoint of ['confirm-application','decision']) {
    const route='/api/praxis-opportunities/v1/opportunities/synthetic/'+endpoint;
    assert.equal((await guardShare(make(route,'owner@example.test','true'),verified,options)).status,200);
    assert.equal((await guardShare(make(route,'reader@example.test','true'),verified,options)).status,405);
    assert.equal((await guardShare(make(route,'owner@example.test','false'),verified,options)).status,405);
  }
});

test('configured Praxis owner aliases require an existing grant and only affect Praxis', async () => {
  const bindings = {
    PRAXIS_OWNER_EMAILS: 'owner@example.test, Reader@Example.Test, pi@example.test',
    PRAXIS_OPPORTUNITIES_OWNER_WRITE: 'true',
    SHARE_COLLECTION_ACCESS: JSON.stringify({ ...grant, pi: { ...grant.pi, 'reader@example.test': 'reader' } }),
  };
  const options = { ...praxis, opportunityWrite: true };
  const make = (email, method, path, token = true) => {
    const context = fixture({ method, claims: { email }, bindings, token });
    context.request = new Request(prod + path, { method, headers: context.request.headers });
    return context;
  };
  const opportunity = '/api/praxis-opportunities/v1/opportunities/synthetic';
  for (const email of ['owner@example.test', 'reader@example.test']) {
    assert.equal((await guardShare(make(email, 'PATCH', opportunity), verified, options)).status, 200);
    assert.equal((await guardShare(make(email, 'POST', opportunity + '/confirm-application'), verified, options)).status, 200);
  }
  assert.equal((await guardShare(make('reader@example.test', 'PATCH', '/api/praxis/v1/applications/synthetic'), verified, praxis)).status, 405);
  assert.equal((await guardShare(make('reader@example.test', 'PATCH', opportunity, false), verified, options)).status, 401);
  assert.equal((await guardShare(make('pi@example.test', 'PATCH', opportunity), verified, options)).status, 403);
  const context = make('reader@example.test', 'GET', '/api/share/session');
  await guardShare(context, verified, { api: true });
  assert.deepEqual({ ...context.data.share.roles }, { pi: 'reader', praxis: 'owner' });
});

test('application lifecycle accepts only the production owner at the enabled endpoint', async () => {
  const make = (email, path, enabled) => {
    const context=fixture({method:'POST',claims:{email},bindings:{PRAXIS_APPLICATIONS_OWNER_WRITE:enabled}});
    context.request=new Request(prod+path,{method:'POST',headers:{Origin:prod,'Cf-Access-Jwt-Assertion':'test'}});
    return context;
  };
  const route='/api/praxis/v1/lifecycle';
  assert.equal((await guardShare(make('owner@example.test',route,'true'),verified,praxis)).status,200);
  assert.equal((await guardShare(make('reader@example.test',route,'true'),verified,praxis)).status,405);
  assert.equal((await guardShare(make('owner@example.test',route,'false'),verified,praxis)).status,405);
  assert.equal((await guardShare(make('owner@example.test','/api/praxis/v1/applications','true'),verified,praxis)).status,405);
});
