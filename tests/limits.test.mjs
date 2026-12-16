import test from 'node:test';
import assert from 'node:assert/strict';
import { d1, migrations } from './sqlite-d1.mjs';
import { signedAccess } from './pages-access-fixture.mjs';
import { inviteAccount, resolveAccount } from '../src/accounts.mjs';
import { onRequest } from '../web/praxis/functions/_middleware.js';
import { limitsApi } from '../web/praxis/limits-api.mjs';
import { recordsPath } from '../src/limits-contract.mjs';
import { destinations } from '../shared/praxis-handoff-core.mjs';

const origin = 'https://praxis.indiolibanes.dev';
const owner = 'owner@example.test', member = 'member@example.test';
const issuer = 'https://example.cloudflareaccess.com', audience = 'a'.repeat(64);
const access = signedAccess({ issuer, audience });
const requestId = crypto.randomUUID();
const item = { requestId, provider:'gemini', plan:' Free  tier ', characters:8, bytes:10, files:1,
  skipped:0, redactions:2, outcome:'pending' };
const edit = { revision:1, outcome:'accepted', plan:'Pro', note:'OK' };
const path = recordsPath + '/' + requestId;

async function setup(t, migrate = true) {
  const db = d1({ schema: migrate ? [...migrations,'0014_limits_lab.sql'] : migrations });
  t.after(() => db.sql.close());
  await resolveAccount(db, owner, owner);
  await inviteAccount(db, 'acct_owner', { email:member });
  t.mock.method(globalThis, 'fetch', access.fetchCerts);
  const env = { PRAXIS_ENABLED:'true', PRAXIS_DB:db, PRAXIS_SITE_OWNER:owner,
    PRAXIS_PRODUCTION_BRANCH:'main', CF_PAGES_BRANCH:'main', ACCESS_TEAM_DOMAIN:issuer,
    PRAXIS_SITE_ACCESS_AUD:audience, PRAXIS_SESSION_NOT_BEFORE:'1', PRAXIS_LIMITS_ENABLED:'true' };
  async function call(method, body, email = owner, options = {}) {
    const target = options.path ?? (['GET','POST'].includes(method) ? recordsPath : path);
    const request = new Request((options.host ?? origin) + target, { method,
      headers:{ Origin:options.origin ?? origin, 'Cf-Access-Jwt-Assertion':access.token(email),
        'Content-Type':options.type ?? 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body) });
    const response = await onRequest({ request, env:{ ...env, ...options.env }, data:{},functionPath:target,waitUntil(){},passThroughOnException(){},next(){ throw Error("unexpected"); } });
    return { status:response.status, data:await response.json(), csp:response.headers.get('Content-Security-Policy') };
  }
  return { db, call, env };
}

test('Limits gate rejects previews, unknown identities, disabled writes and noncanonical paths', async t => {
  const { call, env } = await setup(t);
  assert.equal((await call('GET', undefined, 'unknown@example.test')).data.error, 'account_required');
  assert.equal((await call('POST', item, owner, {host:'https://preview.pages.dev'})).data.error, 'environment_denied');
  assert.equal((await call('POST', item, owner, {origin:'https://other.example.test'})).status,403);
  for (const route of [recordsPath+'/',path,recordsPath+'-other']) {
    assert.equal((await call('POST',item,owner,{path:route})).status,405);
  }
  assert.equal((await call('POST',item,owner,{env:{PRAXIS_LIMITS_ENABLED:undefined}})).status,405);
  assert.equal((await call('GET',undefined,owner,{env:{PRAXIS_DB:undefined}})).status,503);
  assert.equal((await call('GET',undefined,owner,{env:{PRAXIS_LIMITS_ENABLED:'false'}})).status,503);
  assert.match((await call('GET')).csp,/connect-src 'self';/);
  const req = new Request(origin+recordsPath);
  assert.equal((await limitsApi(req,env,{account:'acct_owner',role:'reader'})).status,403);
  assert.equal((await limitsApi(new Request('https://preview.pages.dev'+recordsPath),env,
    {account:'acct_owner',role:'owner'})).status,403);
});

test('Limits missing table fails closed', async t => {
  const { call } = await setup(t,false);
  assert.equal((await call('GET')).status,503);
  assert.equal((await call('POST',item)).status,503);
});

test('Limits isolates accounts, replays creation and guards revisions and deletion', async t => {
  const { call, db } = await setup(t);
  const created = await call('POST',item);
  assert.equal(created.status,201);
  assert.equal(created.data.plan,'Free tier');
  assert.equal('account_id' in created.data,false);
  assert.equal('request_hash' in created.data,false);
  const replay = await call('POST',item);
  assert.equal(replay.status,200);
  assert.deepEqual(replay.data,created.data);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM praxis_limits').get().n,1);
  assert.equal((await call('POST',{...item,files:2})).data.error,'idempotency_conflict');
  assert.deepEqual((await call('GET',undefined,member)).data.items,[]);
  assert.equal((await call('PUT',edit,member)).status,404);
  assert.equal((await call('DELETE',{revision:1,confirm:true},member)).status,404);
  assert.equal((await call('POST',{...item,plan:'Other'},member)).status,201);
  assert.equal((await call('PUT',edit)).data.revision,2);
  assert.equal((await call('PUT',{...edit,note:'stale'})).status,409);
  assert.equal((await call('POST',item)).data.note,'OK');
  assert.equal((await call('DELETE',{revision:1,confirm:true})).status,409);
  assert.equal((await call('DELETE',{revision:2})).status,400);
  assert.equal((await call('DELETE',{revision:2,confirm:true})).status,200);
  assert.deepEqual((await call('GET')).data.items,[]);
  assert.equal((await call('GET',undefined,member)).data.items[0].plan,'Other');
});

test('Limits validates JSON, outcomes, metrics and Unicode lengths', async t => {
  const { call, db } = await setup(t);
  for (const provider of Object.keys(destinations)) {
    assert.equal((await call('POST',{...item,provider,requestId:crypto.randomUUID(),
      plan:'é'.repeat(40),note:'🌿'.repeat(280)})).status,201);
  }
  for (const patch of [{provider:'other'},{outcome:'success'},{files:-1},{bytes:7},{redactions:0.5},
    {characters:'8'},{skipped:null},{plan:' '},{plan:'a'.repeat(41)},{note:'a'.repeat(281)},
    {requestId:'bad'},{account_id:'acct_owner'}]) {
    assert.equal((await call('POST',{...item,...patch})).status,400,JSON.stringify(patch));
  }
  assert.equal((await call('POST',item,owner,{type:'text/plain'})).status,400);
  for (const body of ['{','[]','null',' '.repeat(4096)+JSON.stringify(item)]) assert.equal((await call('POST',body)).status,400);
  for (const set of ["provider='other'","outcome='bad'",'files=-1','bytes=1.1','characters=-1']) {
    assert.throws(() => db.sql.exec('UPDATE praxis_limits SET '+set), /CHECK/);
  }
});

test('Limits never stores or logs package fields', async t => {
  const { db,call } = await setup(t);
  const logs = [];
  for (const name of ['log','info','warn','error','debug']) t.mock.method(console,name,(...args)=>logs.push(args));
  const forbidden = { request:'SYNTHETIC REQUEST PHRASE', fileName:'private-sentinel.txt',
    secret:'sk-synthetic0123456789123456789', text:'PACKAGE SENTINEL' };
  assert.equal((await call('POST',item)).status,201);
  for (const [key,value] of Object.entries(forbidden)) {
    assert.equal((await call('POST',{...item,[key]:value})).status,400);
    assert.equal((await call('PUT',{...edit,[key]:value})).status,400);
  }
  const snapshot = JSON.stringify([db.sql.prepare('SELECT * FROM praxis_limits').all(),logs]);
  for (const value of Object.values(forbidden)) assert.ok(!snapshot.includes(value));
});

test('Limits accepts exactly 4096 UTF-8 bytes and rejects oversized or malformed streams', async t => {
  const { db, env } = await setup(t);
  const identity = { account:'acct_owner', role:'owner' };
  const encoder = new TextEncoder();
  const json = JSON.stringify({...item,note:'fixture 🌿'});
  const encoded = encoder.encode(json);
  const split = encoder.encode(json.slice(0,json.indexOf('🌿'))).length + 1;
  const padding = encoder.encode(' '.repeat(4096 - encoded.length));
  const chunks = [encoded.subarray(0,split),encoded.subarray(split),padding];
  const send = parts => limitsApi(new Request(origin + recordsPath,{
    method:'POST', headers:{ Origin:origin, 'Content-Type':'application/json; charset=utf-8' },
    body:new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(part);
        controller.close();
      },
    }),
    duplex:'half',
  }),env,identity);
  const malformed = [encoded.subarray(0,split - 1),Uint8Array.of(0xc3,0x28),encoded.subarray(split + 3)];
  for (const parts of [[...chunks,encoder.encode(' ')],malformed]) {
    const result = await send(parts);
    assert.equal(result.status,400);
    assert.deepEqual(await result.json(),{error:'invalid_input'});
  }
  const result = await send(chunks);
  assert.equal(result.status,201);
  assert.equal((await result.json()).note,'fixture 🌿');
  assert.equal(db.sql.prepare('SELECT count(*) n FROM praxis_limits').get().n,1);
});

test('Limits replays a normalized request against the existing persisted hash', async t => {
  const { db, call } = await setup(t);
  const persisted = '2026-12-10T00:00:00.000Z';
  const values = ['gemini','Café Pro',8,10,1,0,2,'pending',''];
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)));
  const hash = Buffer.from(digest).toString('hex');
  db.sql.prepare(`INSERT INTO praxis_limits
    (account_id,id,provider,plan,characters,bytes,files,skipped,redactions,outcome,note,request_hash,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('acct_owner',requestId,...values,hash,persisted,persisted);
  const replay = await call('POST',{...item,plan:'  Cafe\u0301 \t Pro  '});
  assert.equal(replay.status,200);
  assert.equal(replay.data.plan,'Café Pro');
  assert.equal(replay.data.created_at,persisted);
  assert.equal(replay.data.revision,1);
  assert.equal('request_hash' in replay.data,false);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM praxis_limits').get().n,1);
});
