import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const click = (p, name) => p.getByRole('button', { name, exact:true }).first().click();
const fill = (p, name, value) => p.getByLabel(name, { exact:true }).first().fill(value);
const tab = (p, name) => p.locator('#praxis-tab-' + name).click();
const wait = (p, text) => p.getByText(text, { exact:true }).first().waitFor();
const save = async p => { await click(p, 'Salvar currículo'); await wait(p, 'Currículo salvo.'); };
const writes = requests => requests.filter(([method]) => method !== 'GET');
const summary = 'Resumo profissional';
const headline = 'Título profissional';
const name = 'Nome completo';
const accounts = 'accounts';
const resume = 'resume&secao=resumo';
const conflict = async ({page:p, browser, origin, goto, capture, confirm}, profile) => {
  const view = profile ? accounts : resume;
  const field = profile ? name : headline;
  const button = profile ? 'Salvar perfil' : 'Salvar currículo';
  await goto(view);
  const other = await browser.newPage();
  try {
    await other.goto(origin + '/?view=' + view);
    await fill(other, field, 'Session A');
    await click(other, button);
    await wait(other, profile ? 'Perfil salvo.' : 'Currículo salvo.');
    await fill(p, field, 'Session B');
    await click(p, button);
    await p.getByText(/outra sessão/).waitFor();
    const stored = await (await p.request.get(origin + '/api/praxis/v1/me/' + (profile ? 'profile' : 'resume'))).json();
    assert.equal(profile ? stored.details.name : stored.resume.headline, 'Session A');
    await capture('stale');
    if (profile) {
      await click(p, 'Carregar perfil salvo');
      await capture('decline');
      confirm(true);
      await click(p, 'Carregar perfil salvo');
      await p.locator('.praxis-profile').getByRole('button', {name:'Carregar perfil salvo'}).waitFor({state:'hidden'});
      await capture('reload');
    }
  } finally { await other.close(); }
};

// Independent review of bd8ec9d (R03-B), run once per view in its own preview to stay under the request limit.
async function privateRead({page:p, goto, origin, routes, requests}, view) {
  if (!routes.includes('accounts')) return;

    const street = 'Rua e número';
    const read = async () => (await (await p.request.get(origin + '/api/praxis/v1/me/profile')).json());
    const puts = () => requests.filter(([method, url]) => method === 'PUT' && url.endsWith('/me/profile')).length;
    const open = async () => {
      await p.locator('.praxis-profile form:not([hidden])').waitFor();
      if (!await p.locator('.praxis-profile details').evaluate(node => node.open)) await p.locator('.praxis-profile summary').click();
    };
    await goto(view);
    await open();
    await fill(p,street,'Synthetic street');
    await click(p,'Salvar perfil');
    await wait(p,'Perfil salvo.');
    assert.equal((await read()).private_details.street, 'Synthetic street');
    const faults = {
      missing: data => { delete data.private_details; }, nullish: data => { data.private_details = null; },
      text: data => { data.private_details = 'x'; }, array: data => { data.private_details = []; },
      nested: data => { data.private_details = { street: 42 }; }, unknown: data => { data.private_details = { ...data.private_details, other: 'x' }; },
      flag: data => { data.private_available = 'true'; }, absent: data => { delete data.private_available; },
      hidden: data => { data.private_available = false; }, details: data => { data.details = null; }, extra: data => { data.extra = true; },
    };
    {
      for (const [fault, change] of Object.entries(faults)) {
        await p.route('**/me/profile', async r => {
          if (r.request().method() !== 'GET') return r.continue();
          const response = await r.fetch(), data = await response.json();
          change(data);
          await r.fulfill({response, json:data});
          // The résumé reads the profile twice on load: once for its read-only hero, once in the editable panel.
        }, {times: view === accounts ? 1 : 2});
        const before = puts();
        await goto(view);
        await wait(p,'Não foi possível carregar os dados do seu perfil.');
        assert.equal(await p.locator('.praxis-profile form').isHidden(), true, fault + ': nothing editable');
        assert.equal(puts(), before, fault + ': no write');
        await click(p,'Tentar carregar perfil');
        await open();
        assert.equal(await p.getByLabel(street).inputValue(), 'Synthetic street', fault + ': retry');
      }
      // No fault wrote anything (checked after each one); the stored street is intact.
      assert.equal((await read()).private_details.street, 'Synthetic street');
      // Control: an unmodified read, a public edit and an explicit save keep the street.
      await fill(p,name,'Public edit ' + view);
      await click(p,'Salvar perfil');
      await wait(p,'Perfil salvo.');
      const saved = await read();
      assert.equal(saved.details.name, 'Public edit ' + view);
      assert.equal(saved.private_details.street, 'Synthetic street');
    }
  }

export const cases = {
  async accounts({page:p, goto, capture, confirm, requests}) {
    await goto(accounts);
    const email = p.locator('.praxis-invite input[type=email]');
    await email.fill('invalid');
    await click(p, 'Enviar convite');
    assert.equal(writes(requests).length, 0);
    await capture('invalid');
    for (const issued of [true,false]) {
      await email.fill('invited@example.test');
      await fill(p, 'Nome (opcional)', 'Sample');
      await click(p, 'Enviar convite');
      await p.getByText(issued ? /Convite criado/ : /já tem um convite/).waitFor();
      await capture(issued ? 'created' : 'duplicate');
    }
    const row = p.locator('li.praxis-account').filter({hasText:'Sample'});
    await click(row, 'Pausar acesso');
    assert.equal(writes(requests).length, 0);
    await capture('cancel');
    confirm(true);
    await click(row, 'Pausar acesso');
    await wait(row, 'Restaurar acesso');
    await capture('pause');
    await click(row, 'Restaurar acesso');
    await wait(row, 'Pausar acesso');
    await capture('restore');
  },
  async member({page:p, goto, capture}) {
    await goto(accounts);
    assert.equal(await p.locator('.praxis-invite').count(),0);
    await fill(p,name,'Sample');
    await click(p,'Salvar perfil');
    await wait(p,'Perfil salvo.');
    const status = await p.evaluate(async () => {
      const send = async (path, method, body) => (await fetch('/api/praxis/v1/' + path, {method,
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})).status;
      return [await send('accounts','POST',{email:'invite@example.test'}),
        await send('me/profile','PUT',{revision:1,details:{},account_id:'acct_fixture'}),
        await send('me/resume','PUT',{revision:0,resume:{},account_id:'acct_fixture'})];
    });
    assert.deepEqual(status,[405,400,400]);
    await capture('permissions', status);
  },
  async denial({page:p, goto, capture, requests, routes}) {
    await p.route('**/session', r => r.fulfill({json:{roles:{},readOnly:true}}));
    for (const view of [accounts,resume]) {
      await goto(view);
      assert.equal(writes(requests).length,0);
      assert.equal(await p.locator('[data-praxis-results] button').count(),0);
      await capture(view);
    }

    // Owner decision (stage 6): a reader, or any role other than owner and member, gets no write control in React.
    // Legacy showed them and let the server refuse, so this runs only on migrated routes and records no capture.
    for (const role of ['reader', 'editor', 'unknown']) {
      if (!routes.length) break;
      await p.unroute('**/session');
      await p.route('**/session', r => r.fulfill({json:{roles:{praxis:role},readOnly:true,account:{email:'reader@example.test'}}}));
      for (const view of [accounts,resume]) {
        if (!routes.includes(view.split('&')[0])) continue;
        requests.splice(0);
        await p.goto(p.url().split('?')[0] + '?view=' + view);
        await p.getByRole('heading', {level:2}).first().waitFor();
        await p.waitForLoadState('networkidle');
        const results = p.locator('[data-praxis-results]');
        assert.equal(await results.locator('button, input, select, textarea, form').count(), 0, role + ' ' + view);
        assert.equal(writes(requests).length, 0);
        assert.ok(!requests.some(([, path]) => /\/me\/(resume|profile|photo)/.test(path)), role + ' ' + view + ' personal reads');
      }
    }
    requests.splice(0);
  },
  profile: context => conflict(context,true),
  conflict: context => conflict(context,false),
  async photo({page:p, goto, capture, requests}) {
    await goto(accounts);
    const picker = p.locator('input[type=file]');
    const png = Buffer.from(await p.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]),'base64');
    for (const buffer of [Buffer.from('bad'),Buffer.alloc(8388609),png]) {
      await picker.setInputFiles({ name:'test.png', mimeType:'image/png', buffer });
      assert.equal(writes(requests).length,0);
      if (buffer !== png) {
        await click(p,'Salvar foto');
        await p.getByText(/Escolha uma foto/).waitFor();
        await p.locator('.praxis-profile-photo button:enabled').first().waitFor();
        assert.equal(writes(requests).length,0);
      }
    }
    await p.route('**/me/photo', r => r.fulfill({status:413,json:{}}), {times:1});
    await click(p,'Salvar foto');
    await p.getByText(/Não foi possível alterar a foto/).waitFor();
    await click(p,'Salvar foto');
    await wait(p,'Foto salva.');
    const payloads = writes(requests).map(r => JSON.parse(r[2]).photo);
    assert.equal(payloads.length,2);
    assert.equal(payloads[0],payloads[1]);
    assert.ok(payloads[0].startsWith('/9j/') && payloads[0].length <= 28000);
    // Compare the generated JPEG by digest instead of a marker, so an encoding change is visible (audit S6-R02).
    for (const r of writes(requests)) r[2] = 'sha256:' + createHash('sha256').update(JSON.parse(r[2]).photo).digest('hex');
    await click(p,'Remover foto');
    await wait(p,'Foto removida.');
    await capture('removed');
  },
  // Audit S6-R02: a 2xx answer that is not JSON, a held save and a retry. Captures stop before the documented
  // deviation: legacy stores the empty answer as the profile and loses its revision; React keeps the stored one.
  async profilefaults({page:p, goto, capture, routes, requests}) {
    await goto(accounts);
    await p.locator('.praxis-profile form:not([hidden])').waitFor();
    await fill(p,name,'Fault sample');
    await p.route('**/me/profile', r => r.request().method() === 'PUT' ? r.fulfill({status:200, contentType:'application/json', body:'['}) : r.continue(), {times:1});
    await click(p,'Salvar perfil');
    await wait(p,'Não foi possível salvar seu perfil. Tente novamente.');
    assert.equal(await p.getByLabel(name).inputValue(),'Fault sample');
    await capture('invalid-2xx');
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await p.route('**/me/profile', async r => { if (r.request().method() === 'PUT') await gate; await r.continue(); }, {times:1});
    await click(p,'Salvar perfil');
    assert.equal(await p.getByLabel(name).isDisabled(), true);
    const sent = JSON.parse(writes(requests).at(-1)[2]);
    if (routes.includes('accounts')) assert.equal(typeof sent.revision, 'number'); else assert.equal(sent.revision, undefined);
    release();
    await p.locator('.praxis-profile button[type=submit]:enabled').waitFor();
  },
  // Independent review of bd8ec9d (R03-A): a confirmed reload never discards typing, in Accounts and in Dados pessoais.
  // The panel is read-only from the confirmation until the read settles; a declined, failed or malformed reload keeps
  // the inputs, sends nothing and leaves the reload available. React only.
  async reload({page:p, goto, origin, browser, routes, requests, confirm}) {
    if (!routes.includes('accounts')) return;
    const gets = () => requests.filter(([method, url]) => method === 'GET' && url.endsWith('/me/profile')).length;
    const puts = () => requests.filter(([method, url]) => method === 'PUT' && url.endsWith('/me/profile')).length;
    const stored = async () => (await (await p.request.get(origin + '/api/praxis/v1/me/profile')).json()).details.name;
    const reload = p.getByRole('button', {name:'Carregar perfil salvo', exact:true});
    const status = p.locator('.praxis-profile > .praxis-feedback');
    for (const view of ['accounts', ...(routes.includes('resume') ? ['resume&secao=dados'] : [])]) {
      const concurrent = 'Concurrent ' + view;
      await goto(view);
      await p.locator('.praxis-profile form:not([hidden])').waitFor();
      await fill(p,name,'Local ' + view);
      const other = await browser.newPage();
      try {
        await other.goto(origin + '/?view=accounts');
        await other.locator('.praxis-profile form:not([hidden])').waitFor();
        await fill(other,name,concurrent);
        await click(other,'Salvar perfil');
        await wait(other,'Perfil salvo.');
      } finally { await other.close(); }
      await click(p,'Salvar perfil');
      await p.getByText(/outra sessão/).waitFor();
      // Declined: nothing is read or written.
      confirm(false);
      let before = gets();
      await reload.click();
      await p.waitForTimeout(200);
      assert.equal(gets(), before, 'declined reload reads nothing');
      assert.equal(await p.getByLabel(name).inputValue(), 'Local ' + view);
      confirm(true);
      // Failed and malformed reads keep the inputs and the retry, and write nothing.
      for (const fault of ['status', 'private', 'availability']) {
        await p.route('**/me/profile', async r => {
          if (r.request().method() !== 'GET') return r.continue();
          if (fault === 'status') return r.fulfill({status:500, json:{error:'service_unavailable'}});
          const response = await r.fetch(), data = await response.json();
          if (fault === 'private') delete data.private_details; else data.private_available = 'true';
          await r.fulfill({response, json:data});
        }, {times:1});
        before = puts();
        await reload.click();
        // The message may already be on screen from the previous fault: wait for the read to settle first.
        await p.locator('.praxis-profile button[type=submit]:enabled').waitFor();
        await wait(p,'Não foi possível carregar os dados do seu perfil.');
        assert.equal(await p.getByLabel(name).inputValue(), 'Local ' + view, fault);
        assert.equal(await p.getByLabel(name).isEditable(), true, fault);
        assert.equal(await reload.isVisible(), true, fault);
        assert.equal(puts(), before, fault + ': no write');
        assert.equal(await stored(), concurrent);
      }
      // Delayed success: read-only while the confirmed read is in flight, then the stored values.
      let release, notify;
      const gate = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { notify = resolve; });
      await p.route('**/me/profile', async r => {
        if (r.request().method() !== 'GET') return r.continue();
        const response = await r.fetch(); notify(); await gate; await r.fulfill({response});
      }, {times:1});
      before = gets();
      await reload.click();
      await started;
      assert.equal(await p.getByLabel(name).isEditable(), false, 'name locked during the confirmed reload');
      assert.equal(await p.getByRole('button', {name:'Salvar perfil', exact:true}).isDisabled(), true, 'save locked');
      assert.equal(await reload.isDisabled(), true, 'reload locked');
      await reload.click({force:true}).catch(() => {});
      await p.getByLabel(name).fill('Typed after confirmation', {force:true, timeout:1000}).catch(() => {});
      release();
      await p.locator('.praxis-profile button[type=submit]:enabled').waitFor();
      assert.equal(gets(), before + 1, 'one read for one confirmation');
      assert.equal(await p.getByLabel(name).inputValue(), concurrent);
      assert.equal(await status.innerText(), '');
      assert.equal(await reload.isHidden(), true);
      // Typing after the reload is saved on the stored revision.
      await fill(p,name,'After reload ' + view);
      await click(p,'Salvar perfil');
      await wait(p,'Perfil salvo.');
      assert.equal(await stored(), 'After reload ' + view);
    }
  },
  // Independent review of bd8ec9d (R03-B): a GET that breaks the real contract never becomes editable data, so a later
  // save cannot erase the encrypted private fields. Fault injection answers from the real reply; the control does not.
  async privateread(context) { await privateRead(context, accounts); },
  async privatedados(context) { if (context.routes.includes('resume')) await privateRead(context, 'resume&secao=dados'); },
  // Independent review of 1a632b9 (P1): unsaved profile edits survive held, failed and retired reads, repeated
  // switches and an older save that completes after a newer edit. React only; legacy rebuilt the profile and lost them.
  async noloss({page:p, goto, origin, browser, routes, requests}) {
    if (!routes.includes('resume')) return;
    const street = 'Rua e número';
    const stored = async () => (await (await p.request.get(origin + '/api/praxis/v1/me/profile')).json());
    const puts = () => requests.filter(([method, path]) => method === 'PUT' && path.endsWith('/me/profile')).length;
    const open = async () => {
      await tab(p,'dados');
      await p.locator('.praxis-profile form:not([hidden])').waitFor();
      if (!await p.locator('.praxis-profile details').evaluate(node => node.open)) await p.locator('.praxis-profile summary').click();
    };
    const held = () => {
      let release, notify;
      const gate = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { notify = resolve; });
      return { gate, started, release: () => release(), notify: () => notify() };
    };
    await goto('resume&secao=dados');
    await open();
    assert.equal(await p.getByLabel(street).isEnabled(), true, 'private fields are enabled in this preview');
    await fill(p,name,'First edit');
    await fill(p,street,'Rua Sintética 1');
    // A read held past the panel's life, then released: the retired instance must neither win nor erase the snapshot.
    await tab(p,'resumo');
    const read = held();
    await p.route('**/me/profile', async r => { if (r.request().method() !== 'GET') return r.continue(); read.notify(); await read.gate; await r.continue(); }, {times:1});
    await tab(p,'dados'); await read.started;
    await tab(p,'resumo'); read.release();
    await p.waitForTimeout(300);
    await open();
    assert.equal(await p.getByLabel(name).inputValue(),'First edit','held read');
    assert.equal(await p.getByLabel(street).inputValue(),'Rua Sintética 1','held read, private field');
    // A failed read keeps the snapshot for the next visit.
    await tab(p,'resumo');
    await p.route('**/me/profile', r => r.request().method() === 'GET' ? r.fulfill({status:500, json:{error:'service_unavailable'}}) : r.continue(), {times:1});
    await tab(p,'dados');
    await wait(p,'Não foi possível carregar os dados do seu perfil.');
    await tab(p,'resumo');
    await open();
    assert.equal(await p.getByLabel(name).inputValue(),'First edit','failed read');
    // Repeated switches without waiting.
    for (let index = 0; index < 5; index++) { await tab(p,'resumo'); await tab(p,'dados'); }
    await open();
    await p.waitForLoadState('networkidle');
    assert.equal(await p.getByLabel(name).inputValue(),'First edit','repeated switches');
    assert.equal(puts(),0,'no write without a click');
    // An older save, stored by the server, answers only after a newer edit made in a rebuilt panel.
    const save = held();
    await p.route('**/me/profile', async r => {
      if (r.request().method() !== 'PUT') return r.continue();
      const response = await r.fetch();
      save.notify(); await save.gate; await r.fulfill({response});
    }, {times:1});
    await click(p,'Salvar perfil'); await save.started;
    await tab(p,'resumo'); await open();
    await fill(p,name,'Second edit');
    save.release();
    await p.waitForTimeout(300);
    await tab(p,'resumo'); await open();
    assert.equal(await p.getByLabel(name).inputValue(),'Second edit','older save completion');
    assert.equal((await stored()).details.name,'First edit');
    assert.equal(puts(),1,'no silent second write');
    // A second explicit save persists the newer edit on the revision the first save produced.
    await click(p,'Salvar perfil');
    await wait(p,'Perfil salvo.');
    const saved = await stored();
    assert.equal(saved.details.name,'Second edit');
    assert.equal(saved.private_details.street,'Rua Sintética 1');
    assert.equal(saved.revision,2);
    // A read held past its panel's life must not mark a newer panel's edits as saved when it finally answers.
    await tab(p,'resumo');
    const late = held();
    await p.route('**/me/profile', async r => { if (r.request().method() !== 'GET') return r.continue(); late.notify(); await late.gate; await r.continue(); }, {times:1});
    await tab(p,'dados'); await late.started;
    await tab(p,'resumo'); await open();
    await fill(p,name,'Fourth edit');
    late.release();
    await p.waitForTimeout(300);
    await tab(p,'resumo'); await open();
    assert.equal(await p.getByLabel(name).inputValue(),'Fourth edit','retired read after newer edits');
    // An older save answering while no profile panel is open keeps the newer snapshot.
    const away = held();
    await p.route('**/me/profile', async r => {
      if (r.request().method() !== 'PUT') return r.continue();
      const response = await r.fetch();
      away.notify(); await away.gate; await r.fulfill({response});
    }, {times:1});
    await click(p,'Salvar perfil'); await away.started;
    await tab(p,'resumo'); await open();
    await fill(p,name,'Fifth edit');
    await tab(p,'resumo');
    away.release();
    await p.waitForTimeout(300);
    await open();
    assert.equal(await p.getByLabel(name).inputValue(),'Fifth edit','older save answered while away');
    assert.equal((await stored()).details.name,'Fourth edit');
    await click(p,'Salvar perfil');
    await wait(p,'Perfil salvo.');
    assert.equal((await stored()).details.name,'Fifth edit');
    // A competing session still meets a conflict.
    const other = await browser.newPage();
    try {
      await other.goto(origin + '/?view=accounts');
      await fill(other,name,'Other session');
      await click(other,'Salvar perfil');
      await wait(other,'Perfil salvo.');
    } finally { await other.close(); }
    await fill(p,name,'Third edit');
    await click(p,'Salvar perfil');
    await p.getByText(/outra sessão/).waitFor();
    assert.equal((await stored()).details.name,'Other session');
    assert.equal(await p.getByLabel(name).inputValue(),'Third edit');
  },
  // Independent review of 1a632b9 (P1): a successful status with an unusable body never acknowledges a write.
  // React only; the routes answer locally, so the stored record is untouched until the real save.
  async replies({page:p, goto, origin, routes, requests}) {
    if (!routes.includes('accounts')) return;
    const guard = () => p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', {cancelable:true})));
    const writesTo = path => requests.filter(([method, url]) => method === 'PUT' && url.endsWith(path)).length;
    await goto(accounts);
    await p.locator('.praxis-profile form:not([hidden])').waitFor();
    await fill(p,name,'Synthetic name');
    const status = p.locator('.praxis-profile > .praxis-feedback');
    for (const body of [{revision:1, details:{}}, {revision:1, details:{name:'Other'}}, {revision:'1', details:{name:'Synthetic name'}},
      {revision:3, details:{name:'Synthetic name'}}, {revision:1, details:{name:'Synthetic name', unknown:'x'}},
      {revision:1, details:[]}, [], {revision:1, details:{name:'Synthetic name'}, private_available:'yes'}]) {
      await p.route('**/me/profile', r => r.request().method() === 'PUT' ? r.fulfill({json:body}) : r.continue(), {times:1});
      await click(p,'Salvar perfil');
      await p.locator('.praxis-profile button[type=submit]:enabled').waitFor();
      assert.equal(await status.innerText(),'Não foi possível salvar seu perfil. Tente novamente.', JSON.stringify(body));
      assert.equal(await p.getByLabel(name).inputValue(),'Synthetic name');
    }
    // A reply lost after a genuine commit: no second write, the edits stay, and an explicit retry meets the conflict.
    await p.route('**/me/profile', async r => { if (r.request().method() !== 'PUT') return r.continue(); await r.fetch(); await r.abort(); }, {times:1});
    const before = writesTo('/me/profile');
    await click(p,'Salvar perfil');
    await wait(p,'Não foi possível salvar seu perfil. Tente novamente.');
    await p.waitForTimeout(300);
    assert.equal(writesTo('/me/profile'), before + 1);
    assert.equal(await p.getByLabel(name).inputValue(),'Synthetic name');
    await click(p,'Salvar perfil');
    await p.getByText(/outra sessão/).waitFor();
    // Photo: a success without the photo just sent, or a removal answered with a photo, is a failure.
    const png = Buffer.from(await p.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]),'base64');
    await p.locator('input[type=file]').setInputFiles({ name:'test.png', mimeType:'image/png', buffer:png });
    const photoStatus = p.locator('.praxis-profile-photo .praxis-feedback');
    for (const body of [{}, {photo:42}, {photo:'AAAA'}, []]) {
      await p.route('**/me/photo', r => r.request().method() === 'PUT' ? r.fulfill({json:body}) : r.continue(), {times:1});
      await click(p,'Salvar foto');
      await p.locator('.praxis-profile-photo button:enabled').first().waitFor();
      assert.equal(await photoStatus.innerText(),'Não foi possível alterar a foto. Tente novamente.', JSON.stringify(body));
      assert.equal(await p.locator('.praxis-profile-avatar').isHidden(), true);
    }
    await click(p,'Salvar foto');
    await wait(p,'Foto salva.');
    await p.route('**/me/photo', r => r.request().method() === 'PUT' ? r.fulfill({json:{photo:'AAAA'}}) : r.continue(), {times:1});
    await click(p,'Remover foto');
    await wait(p,'Não foi possível alterar a foto. Tente novamente.');
    assert.equal(await p.locator('.praxis-profile-avatar').isVisible(), true);
    // A malformed photo read keeps the picker closed, as a failed read does.
    await p.route('**/me/photo', r => r.request().method() === 'GET' ? r.fulfill({json:{photo:42}}) : r.continue(), {times:1});
    await goto(accounts);
    await wait(p,'Não foi possível consultar a foto. Recarregue a página para tentar novamente.');
    assert.equal(await p.locator('input[type=file]').isDisabled(), true);
    if (!routes.includes('resume')) return;
    // Résumé: every partial, mistyped or mis-revisioned reply keeps the edits, the guard and the revision.
    await goto(resume);
    await fill(p,summary,'Synthetic summary');
    const canonical = (await (await p.request.get(origin + '/api/praxis/v1/me/resume')).json()).resume;
    const saveStatus = p.locator('.praxis-savebar [role=status]');
    for (const body of [{revision:1, resume:{}}, {revision:1, resume:[]}, {revision:2, resume:{...canonical, summary:'Synthetic summary'}},
      {revision:1, resume:{...canonical, summary:'Synthetic summary', experiences:undefined}},
      {revision:1, resume:{...canonical, summary:'Synthetic summary', preferences:{...canonical.preferences, cities:undefined}}},
      {revision:1, resume:{...canonical, summary:'Synthetic summary', skills:[{name:'Python'}]}},
      {revision:1, resume:{...canonical, summary:'Other'}}, {revision:1.5, resume:{...canonical, summary:'Synthetic summary'}}]) {
      await p.route('**/me/resume', r => r.request().method() === 'PUT' ? r.fulfill({json:body}) : r.continue(), {times:1});
      await click(p,'Salvar currículo');
      await p.locator('.praxis-savebar button:enabled').waitFor();
      assert.equal(await saveStatus.innerText(),'Não foi possível salvar. Suas alterações continuam na tela.', JSON.stringify(body).slice(0, 120));
      assert.equal(await p.getByLabel(summary).inputValue(),'Synthetic summary');
      assert.equal(await guard(), true, 'guard stays armed');
    }
    await p.route('**/me/resume', async r => { if (r.request().method() !== 'PUT') return r.continue(); await r.fetch(); await r.abort(); }, {times:1});
    const resumeBefore = writesTo('/me/resume');
    await click(p,'Salvar currículo');
    await wait(p,'Não foi possível salvar. Suas alterações continuam na tela.');
    await p.waitForTimeout(300);
    assert.equal(writesTo('/me/resume'), resumeBefore + 1);
    assert.equal(await guard(), true);
    await click(p,'Salvar currículo');
    await p.getByText(/outra sessão/).waitFor();
    assert.equal(await guard(), true);
  },
  // Computed sizing of the competence map, compared with main (review: no style attribute in React).
  async weights({page:p, goto, capture, routes}) {
    await goto('resume&secao=competencias');
    const skill = p.getByLabel('Nova competência',{exact:true});
    for (const name of ['Python', 'Figma', 'Markdown', 'Liderança', 'React']) { await skill.fill(name); await skill.press('Enter'); }
    await p.locator('.praxis-skill-editor > li').nth(0).getByRole('radio').nth(3).click();
    await p.locator('.praxis-skill-editor > li').nth(4).getByRole('radio').nth(2).click();
    for (const width of [1200, 390]) {
      await p.setViewportSize({ width, height: 900 });
      await tab(p,'visao');
      const parts = p.locator('.praxis-area-bar__part');
      await parts.first().waitFor();
      if (routes.includes('resume')) assert.equal(await p.locator('[data-praxis-results] [style]').count(), 0, 'no style attribute');
      const sizing = await parts.evaluateAll(nodes => nodes.map(node => [getComputedStyle(node).flexGrow, Math.round(node.getBoundingClientRect().width * 100) / 100]));
      await capture('sizing-' + width, sizing, false);
    }
  },
  async sections({page:p,goto,capture}) {
    await goto('resume&secao=unknown&keep=1');
    const length = await p.evaluate(() => history.length);
    for (const key of ['dados','resumo','experiencias','formacao','cursos','competencias','preferencias','visao']) {
      await tab(p,key);
      if (key === "dados") { await p.locator(".praxis-profile form").waitFor(); await p.locator(".praxis-profile-photo input:enabled").waitFor(); }
      assert.equal(await p.evaluate(() => history.length),length);
      await capture(key);
    }
    await p.locator('#praxis-tab-visao').press('ArrowLeft');
    await capture('arrow');
    await p.reload();
    await capture('restore');
    await goto(accounts);
    await p.goBack();
    await capture('back');
    await p.goForward();
    await capture('forward');
  },
  async dirty({page:p, goto, capture, requests, dialogs}) {
    await goto(resume);
    await fill(p,headline,'Draft <text> ç');
    await tab(p,'cursos'); await tab(p,'resumo');
    await p.route('**/me/resume', r => r.abort(), {times:1});
    await click(p,'Salvar currículo');
    await p.getByText(/Suas alterações continuam/).waitFor();
    await p.reload({timeout:2500}).catch(()=>{});
    assert.equal(dialogs[0]?.[0],'beforeunload');
    const first = writes(requests)[0][2];
    await capture('failure');
    await save(p);
    assert.equal(writes(requests)[0][2],first);
    await fill(p,headline,'Second');
    await save(p);
    assert.equal(JSON.parse(writes(requests)[1][2]).revision,1);
    await capture('retry');
  },
  async entries({page:p, goto, capture, confirm}) {
    await goto('resume&secao=experiencias');
    await click(p,'+ Adicionar experiência');
    await fill(p,'Cargo *','Analista');
    await fill(p,'Início','2020-02');
    await p.locator('.praxis-entry-card input[type=checkbox]').first().check();
    await click(p,'Inserir modelo de tópicos');
    await click(p,'+ Adicionar experiência');
    await fill(p,'Cargo *','Segundo');
    await click(p,'↓ Descer');
    await p.locator('.praxis-entry-card summary').last().click();
    await click(p,'Remover');
    await capture('cancel');
    confirm(true);
    await click(p,'Remover');
    for (const [key, action, field, required] of [['formacao','formação','Instituição','Curso *'],['cursos','curso','Instituição ou plataforma','Nome do curso *']]) {
      await tab(p,key);
      await click(p,'+ Adicionar ' + action);
      await fill(p,field,'Example');
      await click(p,'Salvar currículo');
      await capture(key);
      await fill(p,required,'Sample');
    }
    await save(p);
    await capture('entries');
  },
  async skills({page:p, goto, capture}) {
    await goto('resume&secao=competencias');
    const skill = p.getByLabel('Nova competência',{exact:true});
    await skill.fill('Python'); await skill.press('Enter');
    await p.getByRole('radio').last().click();
    await click(p,'+ Adicionar idioma');
    await fill(p,'Idioma','Italiano');
    await save(p);
    await capture('levels');
    await click(p,'Remover');
    await p.locator('.praxis-skill-editor button').last().click();
    await capture('remove');
  },
  async suggestions({page:p, goto, capture, confirm}) {
    await goto(resume);
    const draft = 'Montar rascunho com meus dados';
    await click(p,draft);
    await capture('none');
    const input = p.locator('.praxis-chip-editor input');
    await input.fill('Analista'); await input.press('Enter');
    await tab(p,'visao'); await tab(p,'resumo');
    await click(p,'Usar');
    await click(p,draft);
    await capture('fill');
    await fill(p,summary,'Keep this');
    await click(p,draft);
    await capture('cancel');
    confirm(true);
    await click(p,draft);
    await capture('replace');
  },
  async markdown({page:p, goto, capture}) {
    await goto(resume);
    await p.evaluate(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = blob => { window.mime = blob.type; return create(blob); };
    });
    await fill(p,headline,'Técnico • <exemplo>');
    const download = 'Baixar Markdown';
    await click(p,download);
    await capture('blocked');
    await save(p);
    const file = p.waitForEvent('download');
    await click(p,download);
    const item = await file;
    const bytes = await readFile(await item.path());
    assert.equal(item.suggestedFilename(),'praxis-curriculo.md');
    assert.equal(await p.evaluate(() => window.mime),'text/markdown');
    await capture('bytes',createHash('sha256').update(bytes).digest('hex'));
    await p.route('**/me/resume/markdown', r => r.abort());
    await click(p,download);
    await wait(p,'Não foi possível gerar o arquivo. Tente novamente.');
    await capture('error');
  },
  async preferences({page:p, goto, capture}) {
    await goto('opportunities');
    await p.locator('a[href="?view=resume"]').first().click();
    await p.locator('#praxis-tab-visao[aria-selected=true]').waitFor();
    await tab(p,'preferencias');
    await p.locator('.praxis-toggle input').first().check();
    await save(p);
    await goto('opportunities');
    const results = await p.locator('article').allInnerTexts();
    assert.ok(results.length && await p.locator('.praxis-match').count());
    await p.locator('a[href*="secao=preferencias"]').first().click();
    await p.locator('#praxis-tab-preferencias[aria-selected=true]').waitFor();
    await capture('match',results);
  },
  async faults({page:p, goto, capture, routes}) {
    await goto(resume);
    await fill(p,headline,'Keep');
    for (const status of [401,403,405,409,413,429,500,503,'invalid','abort']) {
      await p.route('**/me/resume', r => status === 'abort' ? r.abort() :
        r.fulfill(status === 'invalid' ? {status:500, body:'['} : {status,json:{error:'operation_failed'}}),{times:1});
      await click(p,'Salvar currículo');
      await p.locator('.praxis-savebar button:enabled').waitFor();
      await capture(status);
    }
    await p.route('**/me/profile', async r => {
      const response = await r.fetch();
      await new Promise(resolve => setTimeout(resolve,200));
      await r.fulfill({response});
    },{times:1});
    await tab(p,'dados'); await tab(p,'resumo');
    await p.waitForTimeout(500);
    await capture('late');
    // Audit S6-R02, migrated only: a 2xx save answer that is not JSON keeps the edits and the revision, so the
    // next save succeeds. Legacy took the revision from the empty answer and lost it.
    if (!routes.includes('resume')) return;
    await fill(p,headline,'After invalid answer');
    for (const body of ['[', '{}']) {
      await p.route('**/me/resume', r => r.request().method() === 'PUT' ? r.fulfill({status:200, contentType:'application/json', body}) : r.continue(), {times:1});
      await click(p,'Salvar currículo');
      await p.locator('.praxis-savebar button:enabled').waitFor();
      assert.equal(await p.locator('.praxis-savebar [role=status]').innerText(),'Não foi possível salvar. Suas alterações continuam na tela.');
      assert.equal(await p.getByLabel(headline).inputValue(),'After invalid answer');
    }
    await save(p);
  },
  async pending({page:p, goto, capture, migrated}) {
    await goto(resume);
    await fill(p,summary,'Snapshot');
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await p.route('**/me/resume',async r => {
      await gate; await r.continue();
    },{times:1});
    await click(p,'Salvar currículo');
    await fill(p,summary,'Latest');
    release();
    await p.locator('.praxis-savebar button:enabled').waitFor();
    assert.equal(await p.getByLabel(summary).inputValue(),migrated ? 'Latest' : 'Snapshot');
    await fill(p,summary,'Latest');
    await capture('latest');
    await tab(p,'dados');
    await fill(p,name,'Unsaved');
    await tab(p,'resumo'); await tab(p,'dados');
    // waitForLoadState returns at once when the page was already idle, so wait for the rebuilt form itself.
    await p.locator('.praxis-profile form:not([hidden])').waitFor();
    await p.waitForLoadState('networkidle');
    if (migrated) assert.equal(await p.getByLabel(name).inputValue(),'Unsaved');
    await fill(p,name,'Unsaved');
    await capture('profile');
  },
  async local({page:p, goto, capture}) {
    await goto(resume);
    await p.evaluate(() => {
      window.actions = [];
      window.print = () => window.actions.push(document.querySelector('.praxis-print').textContent);
      window.open = (...args) => { window.actions.push(args); return null; };
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text => {window.actions.push(text);}}});
    });
    await click(p,'Imprimir ou salvar PDF');
    await click(p,'Revisar com o Gemini');
    const actions = await p.evaluate(() => window.actions);
    assert.equal(actions.length,3);
    await capture('local',actions);
  },
};
