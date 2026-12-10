import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import { inviteAccount, resolveAccount, setAccountStatus } from '../src/accounts.mjs';
import { radarMatches, radarStatus, regionalRadarStatus, scanRadarSource } from '../src/radar-catalog.mjs';
import { saveResume } from '../src/resume.mjs';
import { sendRadarDigest } from '../src/radar-mail.mjs';
import { currentRadarDay, localSchedule, pilotProfile, readRadarProfile, saveRadarProfile } from '../src/radar-profile.mjs';
import { collectRadarSource, radarSources } from '../src/radar-sources.mjs';
import { radarApi } from '../web/praxis/radar-api.mjs';
import { runPersonalRadar } from '../web/radar/worker.mjs';
import { d1, migrations } from './sqlite-d1.mjs';

const now = new Date('2026-12-10T12:15:00Z');
const tomorrow = new Date('2026-12-11T12:15:00Z');
const owner = 'owner@example.test';
const config = {
  id:'indeed-br', label:'Indeed', kind:'partner', endpoint:'https://feeds.example.com/indeed',
  tokenBinding:'INDEED_FEED_SECRET', hosts:['br.indeed.com'],
};
const partner = radarSources({PRAXIS_RADAR_SOURCES:JSON.stringify([config]), INDEED_FEED_SECRET:'fixture-token'}).at(-1);
const posting = (id, extra = {}) => ({
  id, status:'open', uf:'MS', city:'Campo Grande', company:'Office example', title:'Eletricista de manutenção',
  url:'https://br.indeed.com/viewjob?jk=' + id + '&utm_source=sample', contract:'CLT',
  description:'<p>Instalações elétricas e NR-10</p>', ...extra,
});
const feed = (items, date = now, complete = true) => async () => Response.json({
  version:1, observed_at:date.toISOString(), complete, items,
});
async function member(db, email) {
  await inviteAccount(db, 'acct_owner', {email});
  return resolveAccount(db, email, owner);
}

test('invited profile isolation, explicit opt-in, and unchanged owner data', async () => {
  const db = d1();
  await resolveAccount(db, owner, owner);
  const first = await member(db,'first@example.test');
  const second = await member(db,'second@example.test');
  await db.prepare(`INSERT INTO praxis_opportunities(id,account_id,canonical_url,company,role,availability,discovered_at,created_at,updated_at)
    VALUES('owner-job','acct_owner','https://example.com/job','Company','Role','open',?,?,?)`)
    .bind(now.toISOString(),now.toISOString(),now.toISOString()).run();
  const data = { ...pilotProfile, revision:0, cities:['Campo Grande'], email:true };
  assert.equal((await saveRadarProfile(db, first.id, data, now)).revision, 1);
  assert.equal(await saveRadarProfile(db, first.id, data, now), null);
  assert.equal(await saveRadarProfile(db, second.id, {...data, revision:1}, now), null);
  assert.equal((await readRadarProfile(db, second.id)).email, false);
  assert.equal(await saveRadarProfile(db,'acct_owner',data,now), null);
  assert.equal(await saveRadarProfile(db,'acct_unknown',data,now), null);
  await assert.rejects(saveRadarProfile(db, first.id, {...data, email:'false'}, now), TypeError);
  await scanRadarSource(db, partner, now, feed([posting('first')]));
  await scanRadarSource(db, partner, tomorrow, feed([posting('first', {status:'closed'})], tomorrow));
  assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM praxis_radar_postings').get().n, 0);
  assert.equal(db.sql.prepare("SELECT availability FROM praxis_opportunities WHERE account_id='acct_owner'").get().availability, 'open');
});

test('reconciliation removes confirmed closure, expiration and authoritative absence, while preserving unknown and failed fetches', async () => {
  const db = d1();
  await scanRadarSource(db, partner, now, feed([posting('next'), posting('removed'), posting('explicit'),
    posting('deadline', { ends_at:'2026-12-10T17:30:00-04:00' })]));
  assert.deepEqual((await radarMatches(db, {...pilotProfile, skills:['NR-10']}, now)).map(item => item.skills), Array(4).fill(['NR-10']));
  assert.equal((await radarMatches(db, {...pilotProfile, cities:['Dourados']}, now)).length, 0);
  assert.equal((await radarMatches(db, {...pilotProfile, contracts:['pj']}, now)).length, 0);
  const failure = await scanRadarSource(db, partner, tomorrow, async () => new Response('challenge', {status:403}));
  assert.equal(failure, 'failed');
  assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM praxis_radar_postings').get().n, 4);
  const retry = new Date('2026-12-11T13:15:00Z');
  assert.equal(await scanRadarSource(db, partner, retry,
    feed([posting('explicit', {status:'closed'}), posting('next', {status:'unknown'})], retry, false)), 'partial');
  assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM praxis_radar_postings').get().n, 3);
  assert.equal((await radarMatches(db, pilotProfile, retry)).some(item => item.external_id === 'next'), false);
  const later = new Date('2026-12-11T14:15:00Z');
  assert.equal(await scanRadarSource(db, partner, later, feed([posting('next')], later)), 'complete');
  assert.deepEqual(db.sql.prepare('SELECT external_id FROM praxis_radar_postings').all().map(row => row.external_id), ['next']);
  assert.equal((await radarMatches(db, pilotProfile, later))[0].url,'https://br.indeed.com/viewjob?jk=next');
});

test('expired, unsupported location, ambiguous employment and missing data are handled without fabricated metadata', async () => {
  const data = await collectRadarSource(partner, now, feed([
    posting('alternate', {uf:'SP', city:'São Paulo', contract:'Full time', compensation:null, published_at:'2026-02-31'}),
    posting('unresolved', {uf:'XX'}), posting('expired',{ends_at:'2026-12-09'}),
    posting('uncertain', {status:'unknown'}),
  ]));
  assert.deepEqual(data.items.slice(1), [
    {external_id:'unresolved', unknown:true}, {external_id:'expired', closed:true}, {external_id:'uncertain', unknown:true, inconclusive:true},
  ]);
  assert.equal(data.complete,false);
  assert.equal(data.items[0].compensation,null);
  assert.equal(data.items[0].published_at,null);
  assert.equal(data.items[0].contract,null);
  await assert.rejects(collectRadarSource(partner, now, feed([posting('bad', {url:'https://unrelated.example.com/jobs'})])), /domain/);
  await assert.rejects(collectRadarSource(partner, now, feed([], new Date('2026-12-08T12:15:00Z'))), /stale/);
  assert.throws(() => radarSources({PRAXIS_RADAR_SOURCES:JSON.stringify([config])}), /unconfigured/);
});

test('PNCP uses the open proposal API, preserves marked deadlines and skips supply-only offers', async () => {
  const p = {
    numeroControlePNCP:'00000000000000-1-000001/2026', situacaoCompraId:1, anoCompra:2026,
    sequencialCompra:1, orgaoEntidade:{cnpj:'00000000000000',razaosocial:'Synthetic buyer'},
    unidadeOrgao:{ufSigla:'MS',municipioNome:'Dourados'}, objetoCompra:'Serviço de manutenção elétrica apenas MEI',
    dataAberturaProposta:'2026-12-01T09:00:00', dataEncerramentoProposta:'2026-12-15T17:00:00',
    dataPublicacaoPncp:'2026-12-01', valorTotalEstimado:1500,
  };
  const source = radarSources({})[0];
  const data = await collectRadarSource(source, now, async input => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://pncp.gov.br');
    assert.equal(url.searchParams.get('uf'), 'MS');
    assert.equal(url.searchParams.get('codigoModalidadeContratacao'), '8');
    return Response.json({totalPaginas:1, data:[p,{...p, numeroControlePNCP:'outro',objetoCompra:'Aquisição de material elétrico'}]});
  });
  assert.equal(data.complete,true);
  assert.equal(data.items[0].ends_at,'2026-12-15T20:00:00.000Z');
  assert.equal(data.items[0].city,'Dourados');
  assert.equal(data.items[0].contract,'gig');
  assert.match(data.items[0].eligibility,/MEI/);
  assert.match(data.items[0].compensation,/estimado/);
  assert.equal(data.items[1].unknown,true);
});

test('career boards infer neither CLT from full-time nor a UF from an unqualified city', async () => {
  const source = {kind:'lever', id:'careers', label:'Synthetic employer', board:'example', hosts:['jobs.lever.co']};
  const result = await collectRadarSource(source, now, async url => {
    assert.equal(url,'https://api.lever.co/v0/postings/example?mode=json');
    return Response.json([
      {id:'one', text:'Eletricista', hostedUrl:'https://jobs.lever.co/example/one', categories:{location:'Campinas, SP',commitment:'Full-time'}},
      {id:'two', text:'Eletricista', hostedUrl:'https://jobs.lever.co/example/two', categories:{location:'Campinas'}},
      {id:'three', text:'Analista', hostedUrl:'https://jobs.lever.co/example/three', categories:{location:'Porto Alegre, Rio Grande do Sul, Brasil'}},
    ]);
  });
  assert.equal(result.items[0].uf,'SP');
  assert.equal(result.items[0].city,'Campinas');
  assert.equal(result.items[0].contract,null);
  assert.equal(result.items[1].unknown,true);
  assert.equal(result.items[2].uf,'RS');
  assert.equal(result.items[2].city,'Porto Alegre');
});

test('a stale collector cannot overwrite a replacement run after losing its lease', async () => {
  const db = d1();
  let release;
  let started;
  const pending = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  const stale = scanRadarSource(db, partner, now, async () => { started(); return pending; });
  await entered;
  const replacement = new Date('2026-12-10T13:15:00Z');
  await scanRadarSource(db, partner, replacement, feed([posting('current')], replacement));
  release(await feed([posting('stale')])());
  assert.equal(await stale,'skipped');
  assert.equal(db.sql.prepare('SELECT external_id FROM praxis_radar_postings').get().external_id, 'current');
});

test('digests retry identical requests, honor local hours, avoid repeats and stop for paused accounts', async () => {
  const db = d1();
  const account = await member(db, 'first@example.test');
  const settings = await saveRadarProfile(db, account.id, {...pilotProfile, revision:0, email:true}, now);
  const profile = {...settings, email:account.email, account_id:account.id};
  const mail = {from:'Radar <radar@example.test>',key:'fixture-token'};
  await scanRadarSource(db, partner, now, feed([posting('once')]));
  const calls = [];
  const send = async (url, options) => {
    assert.equal(url,'https://api.resend.com/emails');
    calls.push([options.headers['Idempotency-Key'], options.body]);
    return new Response(null,{status:calls.length === 1 ? 503 : 200});
  };
  const status = await radarStatus(db, now);
  assert.equal(await sendRadarDigest(db, profile, status, new Date('2026-12-10T11:15:00Z'), mail, send), 'skipped');
  assert.equal(await sendRadarDigest(db, profile, status, now, mail, send), 'retry');
  assert.equal(await sendRadarDigest(db, profile, status, now, mail, send), 'sent');
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(JSON.parse(calls[0][1]).to[0], account.email);
  assert.match(JSON.parse(calls[0][1]).text,/Eletricista de manutenção/);
  assert.equal(await sendRadarDigest(db, profile, status, now, mail, send), 'skipped');
  await scanRadarSource(db, partner, tomorrow, feed([posting('once')], tomorrow));
  assert.equal(await sendRadarDigest(db, profile, status, tomorrow, mail, send), 'sent');
  assert.doesNotMatch(JSON.parse(calls[2][1]).text,/Eletricista de manutenção/);
  await setAccountStatus(db, account.id,{status:'disabled'});
  assert.equal(await sendRadarDigest(db, profile, status, new Date('2026-12-12T12:15:00Z'), mail, send), 'skipped');
  assert.equal(calls.length,3);
  const late = new Date('2026-12-11T02:15:00Z');
  assert.deepEqual(localSchedule(late,'America/Campo_Grande'),{day:'2026-12-10',hour:22});
  assert.equal(currentRadarDay(late),'2026-12-10');
});

test('a withdrawn job is dropped from a retry, with the stale email body cleared', async () => {
  const db = d1();
  const {id, email} = await member(db,'first@example.test');
  const settings = await saveRadarProfile(db,id,{...pilotProfile,revision:0,email:true},now);
  const profile = {...settings, account_id:id, email};
  await scanRadarSource(db, partner, now, feed([posting('quick', {ends_at:'2026-12-10T12:30:00Z'})]));
  const status = await radarStatus(db, now);
  const mail = {from:'Radar <radar@example.test>',key:'fixture-token'};
  assert.equal(await sendRadarDigest(db,profile,status,now,mail,async () => new Response(null,{status:503})),'retry');
  assert.equal(await sendRadarDigest(db,profile,status,new Date('2026-12-10T13:15:00Z'),mail,
    async () => assert.fail('stale email')),'abandoned');
  assert.equal(db.sql.prepare('SELECT payload FROM praxis_radar_deliveries').get().payload,null);
});

test('the scheduled entry point collects for both states, sends via verified invitation and is feature-gated', async () => {
  const db = d1();
  const {id} = await member(db, 'first@example.test');
  await saveRadarProfile(db,id,{...pilotProfile,revision:0,email:true},now);
  const env = {PRAXIS_DB:db,PRAXIS_PERSONAL_RADAR:'true',PRAXIS_RADAR_FROM:'Radar <radar@example.test>',PRAXIS_RADAR_RESEND_KEY:'fixture'};
  const observed = [];
  const fetcher = async address => {
    observed.push(new URL(address));
    return address === 'https://api.resend.com/emails'
      ? new Response(null,{status:200}) : new Response(null,{status:204});
  };
  await runPersonalRadar({...env,PRAXIS_PERSONAL_RADAR:'false'},now,fetcher);
  assert.deepEqual(observed,[]);
  await runPersonalRadar(env,now,fetcher);
  assert.deepEqual(observed.slice(0,2).map(url => url.searchParams.get('uf')).sort(),['MS','SP']);
  assert.equal(observed.at(-1).hostname,'api.resend.com');
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM praxis_radar_deliveries WHERE state='sent'").get().n,1);
});

test('resume upload, private download, replacement and deletion are scoped to the authenticated member', async () => {
  const db = d1();
  const files = new Map();
  const bucket = {
    async put(key, bytes, metadata) {
      const file = {...metadata, body:bytes, size:bytes.length};
      files.set(key,file);
      return file;
    },
    async get(key) { return files.get(key); },
    async head(key) { return files.get(key); },
    async delete(key) { files.delete(key); },
  };
  const env = {PRAXIS_DB:db, PRAXIS_RADAR_RESUMES:bucket, PRAXIS_PERSONAL_RADAR:'true'};
  const account = await member(db,'first@example.test');
  const second = await member(db,'second@example.test');
  const identity = {role:'member',account:account.id};
  const request = (method='GET', body, filename='currículo.docx', type='application/vnd.openxmlformats-officedocument.wordprocessingml.document') =>
    new Request('https://praxis.indiolibanes.dev/api/praxis-radar/v1/resume', {method,body,headers:{
      'Content-Type':type,'X-Praxis-Filename':encodeURIComponent(filename),
    }});
  const docx = zipSync({'word/document.xml':new TextEncoder().encode('<document>NR-10</document>')});
  assert.equal((await radarApi(request('PUT',docx),env,identity,'resume')).status,200);
  const raw = await radarApi(request(),env,identity,'resume');
  assert.match(raw.headers.get('Content-Disposition'),/^attachment/);
  assert.deepEqual(new Uint8Array(await raw.arrayBuffer()),docx);
  assert.equal((await radarApi(request(),env,{role:'member',account:second.id},'resume')).status,404);
  assert.equal((await radarApi(request(),env,{role:'owner',account:'acct_owner'},'resume')).status,404);
  assert.equal((await radarApi(request('PUT',new Uint8Array([1,2,3])),env,identity,'resume')).status,400);
  assert.equal((await radarApi(request('PUT','%PDF-1.7\n', 'resume.pdf', 'application/pdf'),env,identity,'resume')).status,200);
  assert.equal((await radarApi(request('DELETE'),env,identity,'resume')).status,200);
  assert.equal((await radarApi(request(),env,identity,'resume')).status,404);
});

test('new jurisdictions are scanned in bounded batches and visible only as regional coverage', async () => {
  const db = d1();
  const {id} = await member(db, 'national@example.test');
  const regions = ['AC','AM','BA','DF','MG','PE','RS'];
  await saveRadarProfile(db, id, { ...pilotProfile, states:regions, revision:0 }, now);
  const env = {PRAXIS_DB:db, PRAXIS_PERSONAL_RADAR:'true'};
  const calls = [];
  const fetcher = async url => {
    calls.push(new URL(url).searchParams.get('uf'));
    return new Response(null, {status:204});
  };
  await runPersonalRadar(env, now, fetcher);
  assert.equal(calls.length, 7);
  let status = regionalRadarStatus((await radarStatus(db,now)).sources, now, regions);
  assert.equal(status.counts.pending, 2);
  assert.equal(status.counts.complete, 5);
  assert.equal(status.sources.some(item => item.id === 'pncp-sp'), false);
  const later = new Date(now.getTime() + 3_600_000);
  await runPersonalRadar(env, later, fetcher);
  status = regionalRadarStatus((await radarStatus(db,later)).sources, later, regions);
  assert.equal(status.counts.complete, 7);
  assert.deepEqual([...new Set(calls)].sort(), [...regions,'MS','SP'].sort());
  const outside = {...posting('southern', {uf:'RS', city:'Porto Alegre'}), title:'Eletricista'};
  await scanRadarSource(db, partner, later, feed([outside], later));
  assert.equal((await radarMatches(db, {...pilotProfile,states:['RS']}, later))[0].uf, 'RS');
});

test('national migration preserves an existing catalog and its relationships', async () => {
  const db = d1(migrations.slice(0, -1));
  await scanRadarSource(db, partner, now, feed([posting('existing')]));
  db.sql.exec(readFileSync(new URL('../migrations/0009_radar_regions.sql', import.meta.url), 'utf8'));
  assert.equal((await radarMatches(db, pilotProfile, now))[0].external_id,'existing');
  assert.deepEqual(db.sql.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.sql.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'praxis_radar_postings_%'").get().n,3);
});

test('owner radar is explicitly enabled and imports only eligible résumé fields', async () => {
  const db = d1();
  await resolveAccount(db, owner, owner);
  await saveResume(db,'acct_owner',{revision:0,resume:{
    target_roles:['Farmacêutico'], summary:'Private personal narrative',
    preferences:{states:['BA'], cities:['Salvador']},
  }});
  const identity = {role:'owner', account:'acct_owner'};
  const env = {PRAXIS_DB:db, PRAXIS_PERSONAL_RADAR:'true', PRAXIS_RADAR_RESUMES:{head:async () => null}};
  const get = new Request('https://praxis.example.test/');
  assert.equal((await radarApi(get,env,identity,'profile',now)).status,404);
  env.PRAXIS_RADAR_OWNER_ENABLED = 'true';
  const result = await (await radarApi(get,env,identity,'profile',now)).json();
  assert.deepEqual(result.resumeDefaults,{roles:['Farmacêutico'], skills:[], states:['BA'], cities:['Salvador']});
  assert.equal(result.profile.email,false);
  assert.equal(JSON.stringify(result).includes('Private personal narrative'),false);
  const put = new Request(get,{method:'PUT',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...pilotProfile, revision:0, states:['BA']})});
  assert.equal((await radarApi(put,env,identity,'profile',now)).status,200);
});

test('Gupy selects external published jobs, preserves application deadlines and excludes talent pools', async () => {
  const config = {id:'employer-br',label:'Synthetic company',kind:'gupy',board:'synthetic',
    tokenBinding:'GUPY_JOB_SECRET',careerPage:'789'};
  const source = radarSources({PRAXIS_RADAR_SOURCES:JSON.stringify([config]),GUPY_JOB_SECRET:'fixture'}).at(-1);
  const row = {id:1, name:'Eletricista', status:'published', publicationType:'external', type:'vacancy_legal_entity',
    addressStateShortName:'SP', addressCity:'São Paulo', addressCountryShortName:'BR',
    applicationDeadline:'2026-12-12', publishedAt:'2026-12-01T10:00:00Z', prerequisites:'NR-10'};
  const result = await collectRadarSource(source, now, async (address, request) => {
    const url = new URL(address);
    assert.equal(url.origin,'https://api.gupy.io');
    assert.equal(url.searchParams.get('publicationType'),'external');
    assert.equal(url.searchParams.get('status'),'published');
    assert.equal(url.searchParams.get('careerPageId'),'789');
    assert.ok(!url.searchParams.get('fields').includes('salary'));
    assert.equal(request.headers.Authorization,'Bearer fixture');
    return Response.json({results:[row,
      {...row, id:2, type:'vacancy_type_talent_pool'}, {...row, id:3, status:'frozen'}]});
  });
  assert.equal(result.items[0].contract,'pj');
  assert.equal(result.items[0].ends_at,'2026-12-13T02:59:59.999Z');
  assert.equal(result.items[0].url,'https://synthetic.gupy.io/jobs/1');
  assert.equal(result.items[1].unknown,true);
  assert.equal(result.items[2].closed,true);
});

test('InfoJobs checks the original listing ID and preserves calendar-only deadlines', async () => {
  const source = {...partner,id:'infojobs-br',label:'InfoJobs',hosts:['www.infojobs.com.br']};
  const url = 'https://www.infojobs.com.br/vaga-de-eletricista__1234.aspx';
  const data = await collectRadarSource(source, now, feed([
    posting('1234',{url,ends_at:'2026-12-11'}),
    posting('5678',{url:'https://www.infojobs.com.br/vaga-eletricista__5678.aspx',status:'closed'}),
  ]));
  assert.equal(data.items[0].ends_on,'2026-12-11');
  assert.equal(data.items[0].ends_at,'2026-12-12T03:59:59.999Z');
  assert.equal(data.items[1].closed,true);
  await assert.rejects(collectRadarSource(source,now,feed([
    posting('absent',{url:'https://www.infojobs.com.br/vagas-de-emprego-eletricista.aspx'}),
  ])), /identify a listing/);
});
