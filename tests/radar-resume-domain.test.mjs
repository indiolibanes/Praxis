import assert from 'node:assert/strict';
import test from 'node:test';
import { inviteAccount, resolveAccount } from '../src/accounts.mjs';
import { getResume, saveResume, searchProfile } from '../src/resume.mjs';
import { radarStatus } from '../src/radar-catalog.mjs';
import { sendRadarDigest } from '../src/radar-mail.mjs';
import { pilotProfile, saveRadarProfile } from '../src/radar-profile.mjs';
import { collectRadarSource, radarSources } from '../src/radar-sources.mjs';
import { d1 } from './sqlite-d1.mjs';

const now = new Date('2026-12-10T13:00:00Z');
async function fixture(t) {
  const db = d1();
  t.after(() => db.sql.close());
  const owner = 'owner@example.test';
  await resolveAccount(db,owner,owner);
  const email = 'member@example.test';
  await inviteAccount(db,'acct_owner',{email});
  return {db,member:await resolveAccount(db,email,owner)};
}

test('the career brief excludes contact and narrative data and counts overlapping months once', async t => {
  const {db,member} = await fixture(t);
  const resume = {headline:'Editor',summary:'private-summary',experiences:[
    {title:'Editor',organization:'private-company',start:'2026-01',end:'2026-05'},
    {title:'Writer',description:'private-description',start:'2026-04',end:'2026-06'},
    {title:'Artist',kind:'volunteer',start:'2026-07',end:'2026-09'},
  ]};
  const saved = await saveResume(db,member.id,{revision:0,resume},now);
  assert.equal(saved.revision,1);
  assert.deepEqual(await saveResume(db,member.id,{revision:0,resume:{}},now),{error:'resume_conflict'});
  const record = await getResume(db,member.id);
  assert.deepEqual(record.resume,saved.resume);
  assert.equal((await getResume(db,'acct_owner')).revision,0);
  const brief = searchProfile(record.resume,{name:'private-name',contact_email:member.email,phone:'private-phone'},now);
  assert.equal(brief.experience_months,6);
  assert.equal(brief.headline,'Editor');
  assert.doesNotMatch(JSON.stringify(brief),/private-|member@example/);
});

test('a profile revision invalidates a pending digest even with email still enabled', async t => {
  const {db,member} = await fixture(t);
  const settings = await saveRadarProfile(db,member.id,{...pilotProfile,email:true,revision:0},now);
  const profile = {...settings,email:member.email,account_id:member.id};
  const status = await radarStatus(db,now);
  let calls = 0;
  const send = () => sendRadarDigest(db,profile,status,now,{from:'radar@example.test',key:'fixture'},async () => {
    calls++;
    return new Response(null,{status:503});
  });
  assert.equal(await send(),'retry');
  const changed = await saveRadarProfile(db,member.id,{...settings,cities:['Dourados']},now);
  assert.equal(changed.revision,2);
  assert.equal(await send(),'abandoned');
  assert.equal(calls,1);
  const row = db.sql.prepare('SELECT payload,state FROM praxis_radar_deliveries WHERE account_id=?').get(member.id);
  assert.equal(row.payload,null);
  assert.equal(row.state,'abandoned');
});

test('Gupy and PNCP preserve query serialization and keep credentials out of URLs', async () => {
  const sources = radarSources({PRAXIS_RADAR_SOURCES:JSON.stringify([{
    id:'synthetic',kind:'gupy',label:'Example',board:'synthetic',careerPage:'42',tokenBinding:'TEST_TOKEN',
  }]),TEST_TOKEN:'fixture-secret'});
  const calls = [];
  for (const source of [sources[0],sources.at(-1)]) {
    const result = await collectRadarSource(source,now,async (url,options) => {
      calls.push([String(url),options.headers.Authorization]);
      return source.kind === 'pncp' ? new Response(null,{status:204}) : Response.json({results:[]});
    });
    assert.equal(result.complete,true);
  }
  assert.deepEqual(calls,[
    ['https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=20270109&codigoModalidadeContratacao=8&uf=MS&pagina=1&tamanhoPagina=100',undefined],
    ['https://api.gupy.io/api/v1/jobs?publicationType=external&status=published&fields=id%2Cname%2Ctype%2Cstatus%2CpublicationType%2Cdescription%2Cresponsibilities%2Cprerequisites%2CaddressCity%2CaddressStateShortName%2CaddressCountryShortName%2CapplicationDeadline%2CpublishedAt&perPage=100&page=1&careerPageId=42','Bearer fixture-secret'],
  ]);
});
