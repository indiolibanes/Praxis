import assert from 'node:assert/strict';
import { test } from 'node:test';
import accessPlugin from '@cloudflare/pages-plugin-cloudflare-access';
import { guardShare } from '../src/share-gate.mjs';
import { onRequest as praxisPages } from '../web/praxis/functions/_middleware.js';
import { d1, migrations } from './sqlite-d1.mjs';

test('the installed Access plugin verifies the signature before serving Share data', async () => {
  const issuer = 'https://sample.cloudflareaccess.com';
  const audience = 'a'.repeat(64);
  const pair = await crypto.subtle.generateKey({
    name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256',
  }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  // Serve only the synthetic key to the real verifier. No credentials or network are used.
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, issuer + '/cdn-cgi/access/certs');
    return Response.json({ keys: [{ ...jwk, kid: 'fixture-key', alg: 'RS256' }] });
  };
  try {
    const now = Math.floor(Date.now() / 1000);
    const part = (object) => Buffer.from(JSON.stringify(object)).toString('base64url');
    const jwt = async (claims = {}) => {
      const data = [
        part({ alg: 'RS256', kid: 'fixture-key' }),
        part({ iss: issuer, aud: [audience], exp: now + 60, iat: now, sub: 'owner-fixture', email: 'owner@example.test', ...claims }),
      ].join('.');
      const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(data));
      return data + '.' + Buffer.from(signature).toString('base64url');
    };
    const request = (token) => guardShare({
      request: new Request('https://share.horologiarius.com/api/share/session', { headers: { 'Cf-Access-Jwt-Assertion': token } }),
      functionPath: '/api/share/session',
      data: {},
      env: {
        SHARE_RUNTIME: 'production', CF_PAGES_BRANCH: 'share-vault', ACCESS_TEAM_DOMAIN: issuer,
        SHARE_ACCESS_AUD: audience, SHARE_SESSION_NOT_BEFORE: String(now - 100),
        SHARE_COLLECTION_ACCESS: '{"praxis":{"owner@example.test":"owner"}}',
      },
      waitUntil() {},
      passThroughOnException() {},
      next: () => Response.json({ authorized: true }),
    }, accessPlugin, { collection: 'praxis' });
    const token = await jwt();
    assert.equal((await request(token)).status, 200);
    assert.equal((await request(token.replace(/\.[^.]+$/, '.invalid'))).status, 401);
    assert.equal((await request(await jwt({ aud: ['mismatch'] }))).status, 401);
    assert.equal((await request(await jwt({ exp: now - 1 }))).status, 401);
    assert.equal((await request(await jwt({ email: 'unlisted@example.test' }))).status, 403);
    const db = d1({schema:[...migrations,'0010_webmail.sql','0011_watchdog.sql','0012_watchdog_mail.sql','0013_watchdog_notifications.sql']});
    const origin = 'https://praxis.indiolibanes.dev';
    const name = 'Signed Access fixture';
    const route = async (path, options = {}, claim = token, branch = 'main') => praxisPages({
      request:new Request(origin+path,{...options,headers:{'Cf-Access-Jwt-Assertion':claim,...options.headers}}),
      functionPath:path,data:{},waitUntil() {},passThroughOnException() {},
      env:{ACCESS_TEAM_DOMAIN:issuer,PRAXIS_SITE_ACCESS_AUD:audience,PRAXIS_SESSION_NOT_BEFORE:String(now-100),
        PRAXIS_DB:db,PRAXIS_ENABLED:'true',PRAXIS_WATCHDOG_ENABLED:'true',PRAXIS_SITE_OWNER:'owner@example.test',
        CF_PAGES_BRANCH:branch,PRAXIS_PRODUCTION_BRANCH:'main'},
      next:() => new Response('asset'),
    });
    const collection = '/api/praxis-watchdog/v1/subscriptions';
    const body = JSON.stringify({id:'synthetic_signed_access',data:{name}});
    const valid = {method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json'}};
    assert.equal((await route(collection,valid,token,'preview')).status,403);
    assert.equal((await route(collection,{...valid,headers:{...valid.headers,Origin:'https://other.example.test'}})).status,403);
    assert.equal((await route(collection,valid)).status,201);
    const reread = await route(collection+'/synthetic_signed_access');
    assert.equal((await reread.json()).name,name);
    assert.equal(reread.headers.get('Cache-Control'),'private, no-store');
    assert.equal((await route('/subscriptions')).status,200);
    assert.equal((await route('/subscriptions',{},token.replace(/\.[^.]+$/, '.invalid'))).status,401);

  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
