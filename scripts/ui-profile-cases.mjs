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
