import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inviteAccount, listAccounts, resolveAccount, setAccountStatus } from '../src/accounts.mjs';
import { suggestDraft } from '../src/draft-suggestions.mjs';
import { d1 } from './sqlite-d1.mjs';
import { onRequest } from '../web/share/functions/api/praxis/v1/[[path]].js';

const owner = 'acct_owner';
const secret = '0c'.repeat(32);

async function fixture() {
  const db = d1();
  await resolveAccount(db, 'owner@example.test', 'owner@example.test');
  const { account } = await inviteAccount(db, owner, { email:'member@example.test' });
  await resolveAccount(db, 'member@example.test', 'owner@example.test');
  const call = (id, route, input, key = secret) => onRequest({
    request:new Request('https://example.test/api/praxis/v1/me/' + route, input === undefined ? {} : {
      method:'PUT', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(input),
    }),
    env:{ PRAXIS_DB:db, PRAXIS_PROFILE_PRIVATE_KEY:key },
    data:{ share:{ account:id, role:id === owner ? 'owner' : 'member' } },
    params:{ path:['me', route] },
  }, { standalone:true });
  return { db, member:account.id, call };
}

test('profile is optional, editable, isolated and revision-guarded with encrypted private fields', async () => {
  const { db, member, call } = await fixture();
  const profile = await call(member, 'profile');
  assert.match(profile.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await profile.json(), { revision:0, details:{}, private_details:{}, private_available:true });
  const input = {
    revision:0, details:{ name:'Pessoa Exemplo', contact_email:'contact@example.test', experience_years:0 },
    private_details:{ street:'Rua Sintética, 100', cpf:'000.000.001-91' },
  };
  const saved = await call(member, 'profile', input);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).private_details.cpf, '00000000191');
  const raw = db.sql.prepare('SELECT details, private_details FROM praxis_personal_profiles').get();
  assert.doesNotMatch(raw.details + raw.private_details, /Rua Sintética|00000000191/);
  assert.equal((await (await call(owner, 'profile')).json()).revision, 0);
  assert.equal((await listAccounts(db)).find(row => row.id === member).email, 'member@example.test');
  assert.equal((await listAccounts(db)).find(row => row.id === member).display_name, null);
  assert.equal((await call(member, 'profile', input)).status, 409);
  assert.equal((await call(member, 'profile', { ...input, account_id:owner })).status, 400);
  assert.equal((await call(member, 'profile', { ...input, details:{ password:'example' } })).status, 400);
  assert.equal((await call(member, 'profile', { ...input, private_details:{ cpf:'111.111.111-11' } })).status, 400);
  assert.equal((await call(member, 'profile', { revision:1, details:{}, private_details:{} }, null)).status, 503);
  assert.equal((await call(member, 'profile', { revision:1, details:{ name:'Mudança' } }, null)).status, 200);
  assert.equal((await (await call(member, 'profile')).json()).private_details.street, 'Rua Sintética, 100');
  assert.equal((await call(member, 'profile', { revision:2, details:{}, private_details:{} })).status, 200);
  assert.deepEqual((await (await call(member, 'profile')).json()).private_details, {});
});

test('draft suggestions use the same account’s professional facts without sharing its profile with inference', async () => {
  const { db, member, call } = await fixture();
  await call(member, 'profile', {
    revision:0,
    details:{ profession:'farmácia clínica', experience_years:15, management_years:8,
      education:'Farmácia', skills:['Gestão'], contact_email:'contact@example.test', name:'Pessoa Exemplo' },
    private_details:{ street:'Rua Sintética, 100' },
  });
  let inferences = 0;
  const ai = { run:async () => { inferences++; } };
  const role = { role:'Responsável técnica' };
  assert.deepEqual(await suggestDraft(db, member, role, ai), {
    method:'profile', suggestion:{ source:{ type:'profile' },
      introduction:'Minha área de atuação é farmácia clínica. Tenho 15 anos de experiência profissional. Tenho 8 anos de experiência em gestão. Minha formação inclui Farmácia.',
      skills:['Gestão'] },
  });
  assert.equal(inferences, 0);
  assert.deepEqual(await suggestDraft(db, owner, role, ai), { suggestion:null, method:'saved' });
  await setAccountStatus(db, member, { status:'disabled' });
  assert.equal((await call(member, 'profile', { revision:1, details:{ name:'Alteração' } })).status, 409);
  assert.deepEqual(await suggestDraft(db, member, role, ai), { suggestion:null, method:'saved' });
});

test('photo route accepts only bounded JPEG payloads and supports account-scoped removal', async () => {
  const { member, call } = await fixture();
  const photo = btoa('\xff\xd8\xff\xe0\x00\x10JFIF\x00\xff\xd9');
  assert.equal((await call(member, 'photo', { photo:btoa('<svg />') })).status, 400);
  assert.equal((await call(member, 'photo', { photo:'A'.repeat(28004) })).status, 400);
  assert.equal((await call(member, 'photo', { photo })).status, 200);
  assert.equal((await (await call(member, 'photo')).json()).photo, photo);
  assert.equal((await (await call(owner, 'photo')).json()).photo, null);
  assert.equal((await call(member, 'photo', { photo:null })).status, 200);
  assert.equal((await (await call(member, 'photo')).json()).photo, null);
});
