import test from 'node:test';
import assert from 'node:assert/strict';
import { d1, migrations } from './sqlite-d1.mjs';
import { signedAccess } from './pages-access-fixture.mjs';
import { inviteAccount, resolveAccount } from '../src/accounts.mjs';
import { onRequest } from '../web/praxis/functions/_middleware.js';
import { createApplication } from '../src/applications.mjs';
const origin = 'https://praxis.indiolibanes.dev';
const owner = 'owner@example.test', member = 'member@example.test';
const issuer = 'https://example.cloudflareaccess.com', audience = 'a'.repeat(64);
const access = signedAccess({ issuer, audience });
const requestId = crypto.randomUUID();
const recordsPath = '/api/praxis-mail-links/v1/links';
const path = recordsPath + '/' + requestId;
const mailboxId = crypto.randomUUID();
const lookup = {mailboxId,messageRef:'f'.repeat(64)};
const event = {requestId:crypto.randomUUID(),confirmed:true,applicationRevision:1,linkRevision:1,status:'interview'};
const events = {path:path+'/events'};

async function setup(t, migrate = true) {
  const db = d1({ schema: migrate ? [...migrations,'0010_webmail.sql','0015_mail_application_links.sql'] : [...migrations,"0010_webmail.sql"] });
  t.after(() => db.sql.close());
  await resolveAccount(db, owner, owner);
  await inviteAccount(db, 'acct_owner', { email:member });
  t.mock.method(globalThis, 'fetch', access.fetchCerts);
  const env = { PRAXIS_ENABLED:'true', PRAXIS_DB:db, PRAXIS_SITE_OWNER:owner,
    PRAXIS_PRODUCTION_BRANCH:'main', CF_PAGES_BRANCH:'main', ACCESS_TEAM_DOMAIN:issuer,
    PRAXIS_SITE_ACCESS_AUD:audience, PRAXIS_SESSION_NOT_BEFORE:'1', PRAXIS_WEBMAIL_ENABLED:'true',
    PRAXIS_MAIL_LINKS_ENABLED:'true',PRAXIS_WEBMAIL_KEY:'b'.repeat(64),
    PRAXIS_MAIL_GATEWAY_TOKEN:'g'.repeat(32),PRAXIS_MAIL_GATEWAY_URL:'https://mail.example.test/v1/mail' };
  async function call(method, body, email = owner, options = {}) {
    const target = options.path ?? (['GET','POST'].includes(method) ? recordsPath : path);
    const request = new Request((options.host ?? origin) + target, { method,
      headers:{ Origin:options.origin ?? origin, 'Cf-Access-Jwt-Assertion':access.token(email),
        'Content-Type':options.type ?? 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body) });
    const response = await onRequest({ request, env:{ ...env, ...options.env }, data:{},functionPath:target,waitUntil(){},passThroughOnException(){},next(){ throw Error("unexpected"); } });
    return { status:response.status, data:await response.json(), csp:response.headers.get('Content-Security-Policy') };
  }
  const other = await resolveAccount(db,member,owner);
  async function seed(account) {
    db.sql.prepare("INSERT INTO praxis_webmail_mailboxes(account_id,id,email,label,provider,credentials) VALUES(?,?,'x@example.test','Test','gmail','synthetic')").run(account,mailboxId);
    return (await createApplication(db,account,'test',crypto.randomUUID(),{company:'Example',role:'Writer',status:'submitted'})).id;
  }
  const item = {...lookup,requestId,applicationId:await seed('acct_owner')};
  return {db,call,env,item,foreign:await seed(other.id)};
}

test('mail gate rejects unknown identities and preview hosts', async t => {
  const {call,item} = await setup(t);
  assert.equal((await call('POST',item,'unknown@example.test')).data.error,'account_required');
  assert.equal((await call('POST',item,owner,{host:'https://preview.pages.dev'})).data.error,'environment_denied');
  for (const options of [{env:{PRAXIS_MAIL_LINKS_ENABLED:'TRUE'}},{env:{CF_PAGES_BRANCH:'other'}},
    {env:{PRAXIS_WEBMAIL_KEY:''}},{origin:'https://foreign.test'},{path:recordsPath+'/'},
    {path:recordsPath+'?foo=1'},{path:recordsPath+'%2F'},{type:'text/plain'}]) {
    assert.ok((await call('POST',item,owner,options)).status >= 400);
  }
});

test('missing mail links table fails closed', async t => {
  const {call,item} = await setup(t,false);
  assert.equal((await call('POST',item)).status,503);
});

test('mail input excludes message content from storage and logs', async t => {
  const {call,item,db} = await setup(t);
  const logs = [];
  for (const method of ['log','warn','error','info']) t.mock.method(console,method,(...args)=>logs.push(args));
  for (const key of ['account','source','sender','subject','body','attachment','quote','filename','secret']) {
    assert.equal((await call('POST',{...item,[key]:'SENTINEL_'+key})).status,400);
  }
  const raw = JSON.stringify(item);
  assert.equal((await call('POST','{"mailboxId":"x",'+raw.slice(1))).status,400);
  assert.equal((await call('POST',raw.padEnd(4097))).status,400);
  assert.equal((await call('POST',raw.padEnd(4096))).status,201);
  for (const {name} of db.sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
    assert.doesNotMatch(JSON.stringify(db.sql.prepare('SELECT * FROM "'+name+'"').all()),/SENTINEL/);
  }
  assert.doesNotMatch(JSON.stringify(logs),/SENTINEL/);
});

test('mail links isolate identical references and refuse foreign applications', async t => {
  const {call,item,foreign} = await setup(t);
  assert.equal((await call('POST',{...item,applicationId:foreign})).status,404);
  assert.equal((await call('POST',item)).status,201);
  assert.equal((await call('POST',lookup,member,{path:recordsPath.slice(0,-5)+'lookup'})).data.link,null);
  assert.equal((await call('POST',event,member,events)).status,404);
  assert.equal((await call('DELETE',{confirmed:true,revision:1},member)).status,404);
  assert.equal((await call('POST',{...item,applicationId:foreign},member)).status,201);
  const list = {path:recordsPath+'?applicationId='+item.applicationId};
  assert.deepEqual((await call('GET',undefined,member,list)).data.items,[]);
  assert.equal((await call('GET',undefined,owner,list)).data.items.length,1);
});

test('mail links deduplicate and require confirmation and both revisions', async t => {
  const {call,item,db} = await setup(t);
  assert.equal((await call('POST',item)).status,201);
  assert.equal((await call('POST',item)).status,200);
  assert.equal((await call('POST',{...item,requestId:crypto.randomUUID()})).status,409);
  const post = changes => call('POST',{...event,...changes},owner,events);
  assert.equal((await post({confirmed:false})).status,400);
  assert.equal((await post({status:'hired'})).status,400);
  for (const change of [{linkRevision:2},{applicationRevision:2}]) assert.equal((await post(change)).status,409);
  const state = () => db.sql.prepare('SELECT status,revision FROM applications WHERE id=?').get(item.applicationId);
  assert.equal(state().status,'submitted');
  const results = await Promise.all([post({}),post({})]);
  assert.equal(results[0].status,200);
  assert.deepEqual(results[0],results[1]);
  assert.equal((await post({status:'offer'})).status,409);
  assert.equal((await post({requestId:crypto.randomUUID(),linkRevision:2,applicationRevision:2})).status,409);
  assert.equal(state().status,'interview');
  assert.equal(state().revision,2);
  assert.equal((await call('DELETE',{revision:1,confirmed:true})).status,409);
  assert.equal((await call('DELETE',{revision:2,confirmed:false})).status,400);
  assert.equal((await call('DELETE',{revision:2,confirmed:true})).status,200);
  assert.equal((await post({})).status,404);
  assert.equal(db.sql.prepare("SELECT * FROM application_events WHERE source='mail'").all().length,1);
});

test('closed applications stay closed and missing mailboxes cannot confirm', async t => {
  const {call,item,db} = await setup(t);
  await call('POST',item);
  db.sql.exec("UPDATE applications SET status='rejected'");
  assert.equal((await call('POST',event,owner,events)).status,409);
  db.sql.exec("DELETE FROM praxis_webmail_mailboxes");
  assert.equal((await call('POST',event,owner,events)).status,404);
  assert.equal((await call('DELETE',{revision:1,confirmed:true})).status,200);
});

test('mail events roll back together and allow a confirmed reply without changing status', async t => {
  const {db,item,call} = await setup(t);
  await call('POST',item);
  db.sql.exec("CREATE TRIGGER stop_link BEFORE UPDATE ON praxis_mail_application_links BEGIN SELECT RAISE(ABORT,'synthetic fault'); END");
  const record = () => call('POST',{...event,status:null},owner,events);
  assert.equal((await record()).status,503);
  assert.equal(db.sql.prepare("SELECT revision FROM applications WHERE id=?").get(item.applicationId).revision,1);
  assert.equal(db.sql.prepare("SELECT count(*) AS n FROM application_events WHERE source='mail'").get().n,0);
  db.sql.exec('DROP TRIGGER stop_link');
  assert.equal((await record()).data.status,'submitted');
  assert.equal(db.sql.prepare("SELECT count(*) AS n FROM application_events WHERE source='mail'").get().n,1);
});

for (const recorded of [false,true]) test(`merged links require explicit removal before relinking (recorded=${recorded})`, async t => {
  const {db,call,item} = await setup(t);
  const {mergeApplications} = await import('../src/application-lifecycle.mjs');
  const twin = (await createApplication(db,'acct_owner','test',crypto.randomUUID(),
    {company:'Example',role:'Writer',status:'submitted'})).id;
  for (const [id,slug] of [[item.applicationId,'one'],[twin,'two']]) {
    const url='https://trampos.co/oportunidades/123-'+slug;
    db.sql.prepare('UPDATE applications SET canonical_url=?,job_url=? WHERE id=?').run(url,url,id);
  }
  assert.equal((await call('POST',item)).status,201);
  const revision = recorded ? 2 : 1;
  if (recorded) assert.equal((await call('POST',event,owner,events)).status,200);
  const merged = await mergeApplications(db,'acct_owner','test',{key:'synthetic-merge-001',
    source_id:item.applicationId,target_id:twin,source_revision:revision,target_revision:1,confirmed:true});
  assert.equal(merged.id,twin);
  const find = async (who=owner) => (await call('POST',lookup,who,{path:'/api/praxis-mail-links/v1/lookup'})).data.link;
  for (const id of [item.applicationId,twin]) {
    const list = await call('GET',undefined,owner,{path:recordsPath+'?applicationId='+id});
    assert.deepEqual(list.data.items,[]);
  }
  assert.equal(await find(member),null);
  assert.deepEqual(await find(),{linkId:requestId,revision,merged:true});
  assert.equal((await call('POST',event,owner,events)).status,404);
  assert.equal((await call('POST',item)).status,404);
  const next = {...lookup,requestId:crypto.randomUUID(),applicationId:twin};
  assert.equal((await call('POST',next)).status,409);
  const remove = {revision,confirmed:true};
  assert.equal((await call('DELETE',remove,member)).status,404);
  assert.equal((await call('DELETE',{...remove,revision:revision+1})).status,409);
  assert.equal((await call('DELETE',{...remove,confirmed:false})).status,400);
  assert.equal((await call('DELETE',remove)).status,200);
  assert.equal(await find(),null);
  assert.equal((await call('POST',next)).status,201);
  assert.equal((await find()).applicationId,twin);
  assert.equal(db.sql.prepare("SELECT count(*) AS n FROM application_events WHERE source='mail'").get().n,Number(recorded));
});
