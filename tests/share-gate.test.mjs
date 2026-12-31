import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardShare } from '../src/share-gate.mjs';
import { inviteAccount, setAccountStatus } from '../src/accounts.mjs';
import { d1 } from './sqlite-d1.mjs';

const issuer = 'https://example.cloudflareaccess.com';
const aud = 'a'.repeat(64);
const prod = 'https://share.horologiarius.com';
const preview = 'https://feat-praxis-read-only-access.horologiarius-share.pages.dev';
const now = Math.floor(Date.now() / 1000);
const grant = {
  praxis: { 'owner@example.test': 'owner', 'reader@example.test': 'reader' },
  pi: { 'pi@example.test': 'reader' },
};
function fixture({ origin = prod, path = '/api/praxis/v1/applications', method = 'GET', token = true, claims = {}, bindings = {}, count = 1 } = {}) {
  const headers = { Origin: origin };
  if (token) headers['Cf-Access-Jwt-Assertion'] = 'test';
  return {
    request: new Request(origin + path, { method, headers }),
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

const standaloneOrigin = 'https://praxis.indiolibanes.dev';
const siteAud = 'b'.repeat(64);
function standalone({ db, path = '/api/praxis/v1/applications', method = 'GET', host = standaloneOrigin, browserOrigin = standaloneOrigin,
  email = 'owner@example.test', audience = siteAud, bindings = {} } = {}) {
  const context = fixture({ claims: { email, aud: audience }, bindings: {
    PRAXIS_DB: db, PRAXIS_SITE_ACCESS_AUD: siteAud, PRAXIS_SITE_OWNER: 'owner@example.test', PRAXIS_SESSION_NOT_BEFORE: String(now - 60),
    PRAXIS_RADAR_SYNC: 'true', PRAXIS_APPLICATIONS_OWNER_WRITE: 'true', PRAXIS_PRODUCTION_BRANCH: 'main', CF_PAGES_BRANCH: 'main', ...bindings,
  } });
  context.request = new Request(host + path, { method, headers: { Origin: browserOrigin, 'Cf-Access-Jwt-Assertion': 'synthetic' } });
  return context;
}
const standaloneOptions = { ...praxis, standalone: true };

async function expectDispatch(context, options, expected) {
  let calls = 0;
  context.next = () => { calls++; return Response.json({}); };
  const response = await guardShare(context, verified, options);
  assert.equal(response.status, expected, context.request.method + ' ' + context.request.url);
  assert.equal(calls, expected === 200 ? 1 : 0);
}

test('the production guard allows only the exact standalone pilot member writes', async () => {
  const db = d1();
  try {
    const email = 'member@example.test';
    await inviteAccount(db, 'acct_owner', { email });
    const bindings = { PRAXIS_PERSONAL_RADAR: 'true', PRAXIS_RADAR_RESUMES: {} };
    const routes = [
      ['PUT', '/api/praxis-radar/v1/profile'],
      ['PUT', '/api/praxis-radar/v1/resume'],
      ['DELETE', '/api/praxis-radar/v1/resume'],
    ];
    for (const [method, path] of routes) {
      const request = { db, email, method, path, bindings };
      await expectDispatch(standalone(request), standaloneOptions, 200);
      await expectDispatch(standalone({ ...request, email: 'owner@example.test' }), standaloneOptions, 405);
      for (const override of [
        { PRAXIS_PERSONAL_RADAR: undefined },
        { PRAXIS_PERSONAL_RADAR: 'false' },
        { PRAXIS_RADAR_RESUMES: undefined },
      ]) {
        await expectDispatch(standalone({ ...request, bindings: { ...bindings, ...override } }), standaloneOptions, 405);
      }
      await expectDispatch(standalone({ ...request, path: path + '/' }), standaloneOptions, 405);
      await expectDispatch(standalone({ ...request, path: path + '-other' }), standaloneOptions, 405);
      await expectDispatch(fixture({ method, path, bindings }), praxis, 405);
    }
    for (const [method, path] of [
      ['POST', '/api/praxis-radar/v1/profile'],
      ['DELETE', '/api/praxis-radar/v1/profile'],
      ['PATCH', '/api/praxis-radar/v1/resume'],
    ]) {
      await expectDispatch(standalone({ db, email, method, path, bindings }), standaloneOptions, 405);
    }
  } finally {
    db.sql.close();
  }
});

test('the structured resume write is restricted to the standalone self-service PUT', async () => {
  const db = d1();
  try {
    const path = '/api/praxis/v1/me/resume';
    const email = 'member@example.test';
    await inviteAccount(db, 'acct_owner', { email });
    for (const identity of ['owner@example.test', email]) {
      const context = standalone({ db, email: identity, method: 'PUT', path });
      await expectDispatch(context, standaloneOptions, 200);
    }
    await expectDispatch(fixture({ method: 'PUT', path }), praxis, 405);
    const request = { db, email, path, method: 'PUT' };
    for (const override of [{ method: 'DELETE' }, { path: path + '/markdown' }, { path: path + '/' }]) {
      await expectDispatch(standalone({ ...request, ...override }), standaloneOptions, 405);
    }
  } finally {
    db.sql.close();
  }
});

test('webmail writes require an active standalone account, same origin and feature flag', async t => {
  const db = d1();
  const path = '/api/praxis-mail/v2/accounts/12345678-1234-4234-8234-123456789abc/send';
  const bindings = { PRAXIS_WEBMAIL_ENABLED:'true' };
  const run = options => guardShare(standalone({ db, path, method:'POST', bindings, ...options }), verified, standaloneOptions);
  assert.equal((await run()).status,200);
  const {account} = await inviteAccount(db,'acct_owner',{email:'member@example.test'});
  assert.equal((await run({email:'member@example.test'})).status,200);
  assert.equal((await run({email:'stranger@example.test'})).status,403);
  assert.equal((await run({browserOrigin:prod})).status,403);
  assert.equal((await run({host:'https://praxis.pages.dev'})).status,403);
  assert.equal((await run({bindings:{PRAXIS_WEBMAIL_ENABLED:'false'}})).status,405);
  assert.equal((await run({path:path.replace('/v2/','/v1/')})).status,405);
  await setAccountStatus(db,account.id,{status:'disabled'});
  assert.equal((await run({email:'member@example.test'})).status,403);
  // Substitute only the identity lookup, since standalone SQL cannot create a reader.
  const prepare=db.prepare.bind(db);
  t.mock.method(db,'prepare',sql=>sql==='SELECT * FROM praxis_accounts WHERE email=?'
    ? {bind:()=>({first:async()=>({...account,role:'reader',status:'active'})})} : prepare(sql));
  assert.equal((await run({email:'member@example.test'})).status,405,'forged Webmail reader write');
});

test('manual ingestion requires the standalone host, owner, dedicated audience and same origin', async () => {
  const db = d1();
  const path = '/api/praxis-opportunities/v1/sync';
  await guardShare(standalone({ db }), verified, standaloneOptions);
  await inviteAccount(db, 'acct_owner', { email: 'member@example.test' });
  for (const [options, expected] of [
    [{}, 200],
    [{ host: 'https://praxis.pages.dev' }, 403],
    [{ browserOrigin: prod }, 403],
    [{ email: 'reader@example.test' }, 403],
    [{ email: 'member@example.test' }, 405],
    [{ audience: aud }, 403],
    [{ bindings: { PRAXIS_RADAR_SYNC: 'false' } }, 405],
  ]) assert.equal((await guardShare(standalone({ db, path, method: 'POST', ...options }), verified, standaloneOptions)).status, expected, JSON.stringify(options));
});

test('standalone accounts: the owner claims the bootstrap account, invitees activate, strangers and disabled people are refused', async () => {
  const db = d1();
  const seen = [];
  const capture = context => { seen.push(context.data.share); return Response.json({}); };
  const run = async (email, extra = {}) => {
    const context = standalone({ db, email, ...extra });
    context.next = () => capture(context);
    return (await guardShare(context, verified, standaloneOptions)).status;
  };
  assert.equal(await run('stranger@example.test'), 403);
  assert.equal(await run('owner@example.test'), 200);
  assert.deepEqual([seen.at(-1).account, seen.at(-1).role], ['acct_owner', 'owner']);
  assert.equal(db.sql.prepare("SELECT email FROM praxis_accounts WHERE id='acct_owner'").get().email, 'owner@example.test');
  // A changed owner setting cannot take over an account that is already claimed.
  assert.equal(await run('new-owner@example.test', { bindings: { PRAXIS_SITE_OWNER: 'new-owner@example.test' } }), 403);
  const { account } = await inviteAccount(db, 'acct_owner', { email: 'Friend@Example.test', display_name: 'Friend' });
  assert.equal(account.status, 'invited');
  assert.equal(await run('friend@example.test'), 200);
  assert.deepEqual([seen.at(-1).account, seen.at(-1).role], [account.id, 'member']);
  assert.equal(db.sql.prepare('SELECT status FROM praxis_accounts WHERE id=?').get(account.id).status, 'active');
  // Members write their own records but cannot manage accounts.
  assert.equal(await run('friend@example.test', { method: 'POST', path: '/api/praxis/v1/lifecycle' }), 200);
  const suggestion = { method:'POST', path:'/api/praxis/v1/draft-suggestion' };
  assert.equal(await run('friend@example.test', suggestion), 200);
  assert.equal(await run('friend@example.test', { ...suggestion, browserOrigin:prod }), 403);
  assert.equal(await run('friend@example.test', { ...suggestion, bindings:{ PRAXIS_APPLICATIONS_OWNER_WRITE:'false' } }), 405);
  for (const path of ['/api/praxis/v1/me/profile', '/api/praxis/v1/me/photo']) {
    assert.equal(await run('friend@example.test', { method:'PUT', path }), 200);
    assert.equal(await run('friend@example.test', { method:'PUT', path, browserOrigin:prod }), 403);
    assert.equal(await run('friend@example.test', { method:'POST', path }), 405);
  }
  assert.equal(await run('friend@example.test', { method: 'POST', path: '/api/praxis/v1/accounts' }), 405);
  assert.equal(await run('owner@example.test', { method: 'POST', path: '/api/praxis/v1/accounts' }), 200);
  await setAccountStatus(db, account.id, { status: 'disabled' });
  assert.equal(await run('friend@example.test'), 403);
  assert.equal(await run('friend@example.test', suggestion), 403);
  await assert.rejects(setAccountStatus(db, 'acct_owner', { status: 'disabled' }), /Invalid account/);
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

test('the standalone Limits flag never grants writes on production Share', async () => {
  const records = '/api/praxis-limits/v1/records';
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const path = method === 'POST' ? records : records + '/' + crypto.randomUUID();
    const context = fixture({ method, path, bindings: { PRAXIS_LIMITS_ENABLED: 'true' } });
    const response = await guardShare(context, verified, praxis);
    assert.equal(response.status, 405);
    assert.equal((await response.json()).error, 'read_only');
  }
});

test('freelance writes require both opt-in flags, the standalone owner and same origin', async () => {
  const db = d1();
  try {
    await inviteAccount(db, 'acct_owner', { email: 'member@example.test' });
    const bindings = { PRAXIS_FREELANCE_QUEUE_ENABLED:'true', PRAXIS_OPPORTUNITIES_OWNER_WRITE:'true' };
    for (const action of ['intake', 'day', 'decision']) {
      const path = '/api/praxis/v1/freelance/' + action;
      const request = { db, path, method:'POST', bindings };
      await expectDispatch(standalone(request), standaloneOptions, 200);
      await expectDispatch(standalone({ ...request, email:'member@example.test' }), standaloneOptions, 405);
      await expectDispatch(standalone({ ...request, browserOrigin:prod }), standaloneOptions, 403);
      await expectDispatch(standalone({ ...request, bindings:{...bindings, PRAXIS_FREELANCE_QUEUE_ENABLED:undefined} }), standaloneOptions, 405);
      await expectDispatch(standalone({ ...request, bindings:{...bindings, PRAXIS_OPPORTUNITIES_OWNER_WRITE:'false'} }), standaloneOptions, 405);
      await expectDispatch(fixture({path, method:'POST', bindings}), praxis, 405);
    }
    await expectDispatch(standalone({db, path:'/api/praxis/v1/freelance/send', method:'POST', bindings}), standaloneOptions, 405);
  } finally {
    db.sql.close();
  }
});
