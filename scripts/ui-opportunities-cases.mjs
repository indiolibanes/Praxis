import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPackage, destinations, MAX_FILE_BYTES, templates } from '../shared/praxis-handoff-core.mjs';

const O = '/api/praxis-opportunities/v1/';
const list = O + 'opportunities';
const view = '/?view=opportunities';
const button = (p, name) => p.getByRole('button', { name, exact: true }).first();
const click = (p, name) => button(p, name).click();
const see = (p, text) => p.getByText(text).first().waitFor();
const visit = (p, url) => p.goto(url, { waitUntil: 'networkidle' });
const writes = requests => requests.filter(([method]) => method !== 'GET').map(([, , body]) => JSON.parse(body));
const change = async (route, update) => {
  const response = await route.fetch();
  const data = await response.json();
  update(data);
  await route.fulfill({ response, json: data });
};
async function detail(page, origin, company = 'Luna Test') {
  const { items } = await (await page.request.get(origin + list + '?history=1')).json();
  const item = items.find(i => i.company === company);
  await visit(page, origin + view + '&opportunity=' + item.id);
  return item;
}
const state = p => p.getByLabel('Situação');
const notes = p => p.getByLabel('Notas pessoais');
const reason = p => p.getByLabel('Justificativa do descarte').first();
const save = p => click(p, 'Salvar');
const reload = (p, action) => Promise.all([p.waitForEvent('load'), action()]);
const failed = 'Não foi possível atualizar a vaga. Tente novamente.';
const conflict = 'A vaga foi atualizada em outra sessão. Recarregue a página para continuar.';

export const cases = {
  async feed({ page: p, origin, snapshot, requests }) {
    await visit(p, origin + view);
    assert.deepEqual(requests.slice(1, 5).map(r => r[1]), [list, O + 'status', '/api/praxis/v1/me/resume', '/api/praxis/v1/me/profile']);
    // The handled-view toggle keeps its legacy target (audit finding S5-02).
    assert.equal(await p.getByRole('link', { name: 'Mostrar oportunidades tratadas', exact: true }).getAttribute('href'), '?view=opportunities&history=1');
    await p.getByText('Busca e filtros').click();
    await p.getByRole('button', { name: /Plataforma Beta/ }).click();
    await p.getByLabel('Buscar').fill('ÁURORA');
    await p.getByLabel('Ordenar por').selectOption('company');
    await p.getByLabel('Descobertas a partir de').fill('2026-01-01');
    await p.getByLabel(/^Relevância/).selectOption('low');
    await see(p, '1 oportunidade encontrada.');
    await snapshot();
    await click(p, 'Recarregar vagas');
    await see(p, 'Nenhuma vaga nova desde o último carregamento.');
    assert.equal(await p.getByLabel('Buscar').inputValue(), 'ÁURORA');
    assert.equal(await p.getByLabel('Ordenar por').inputValue(), 'company');
    assert.equal(await p.locator('.opportunity-platform[aria-pressed=true]').innerText().then(s => s.includes('Beta')), true);
    await snapshot();
    // A reload returns focus to its button only when focus stayed there or fell to the body. Focus moved elsewhere
    // while the reload was pending is not taken back (audit finding S5-02).
    assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Recarregar vagas');
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await p.route('**/v1/opportunities', async route => { await held; await route.fallback(); }, { times: 1 });
    await click(p, 'Recarregar vagas');
    await p.getByLabel('Buscar').focus();
    release();
    await p.waitForFunction(() => !document.querySelector('[data-praxis-results] .praxis-actions button')?.disabled);
    assert.equal(await p.evaluate(() => document.activeElement === document.body), true);
    await click(p, 'Limpar filtros');
    await see(p, '2 oportunidades encontradas.');
  },
  async 'lost-filter-options'({ page: p, origin, snapshot }) {
    let resumed = false;
    let listed = false;
    await p.route('**/me/resume', r => {
      if (resumed) return r.abort();
      resumed = true;
      return change(r, data => { data.resume.target_roles = ['Eletricista']; });
    });
    await p.route('**/v1/opportunities', r => change(r, data => {
      data.items.forEach((item, index) => { item.discovered_at = '2026-06-0' + (index + 1); });
      if (!listed) data.items[0].seniority = 'Synthetic seniority';
      listed = true;
    }));
    await visit(p, origin + view);
    await p.getByText('Busca e filtros').click();
    const sort = p.getByLabel('Ordenar por');
    const category = p.getByLabel(/^Senioridade/);
    assert.equal(await sort.inputValue(), 'match');
    await category.selectOption('Synthetic seniority');
    await snapshot();
    await click(p, 'Recarregar vagas');
    await see(p, 'Nenhuma vaga nova');
    assert.equal(await sort.evaluate(node => node.selectedIndex), -1);
    assert.equal(await category.evaluate(node => node.selectedIndex), -1);
    // The unavailable category stops filtering and the unavailable sort falls back to discovery order (audit S5-02).
    const items = await p.evaluate(async () => (await (await fetch('/api/praxis-opportunities/v1/opportunities')).json()).items);
    const expected = [...items].sort((a, b) => b.discovered_at.localeCompare(a.discovered_at)).map(item => item.role);
    assert.deepEqual(await p.locator('.opportunity-card .praxis-row__title').allTextContents(), expected);
  },
  async handled({ page: p, origin, requests }) {
    const started = Promise.withResolvers();
    await p.route('**/me/profile', r => { started.resolve(); return r.continue(); });
    await p.route('**/me/resume', r => change(r, data => { data.resume.target_roles = ['Eletricista']; }));
    await p.route('**/opportunities?history=1', async r => {
      await started.promise;
      await change(r, data => { data.items[0].seniority = '<test>'; data.next = 5; });
    });
    await visit(p, origin + view + '&history=1');
    assert.equal(requests.at(-1)[1], list + '?offset=5&history=1');
    await p.locator('.praxis-match').first().waitFor();
    await p.getByText('Busca e filtros').click();
    await p.getByLabel(/Só vagas/).check();
  },
  async 'no-profile'({ page: p, origin }) {
    await p.route('**/me/resume', r => r.abort());
    await p.route('**/status', r => change(r, s => { s.ownerWrite = false; }));
    await visit(p, origin + view);
    await see(p, 'Luna Test');
    assert.equal(await p.locator('.praxis-match,.opportunity-actions').count(), 0);
  },
  async sync({ page: p, origin, snapshot, requests }) {
    await p.route('**/status', r => change(r, s => { s.manualSync = true; }));
    let calls = 0;
    await p.route('**/sync', r => r.fulfill({ status: ++calls === 1 ? 503 : 200, json: {} }));
    await visit(p, origin + view);
    await click(p, 'Atualizar banco de dados');
    await see(p, 'O serviço está temporariamente indisponível.');
    await snapshot();
    await click(p, 'Atualizar banco de dados');
    await see(p, 'Nenhum lote recente aguardava gravação.');
    assert.deepEqual(requests.filter(([method]) => method !== 'GET'), [
      ['POST', O + 'sync', null], ['POST', O + 'sync', null],
    ]);
  },
  async denial({ page: p, origin, requests }) {
    await p.route('**/session', r => r.fulfill({ json: { roles: {} } }));
    await visit(p, origin + view);
    assert.equal(requests.length, 1);
    await see(p, 'Esta conta não tem permissão');
  },
  async detail({ page: p, origin, requests }) {
    await p.route('**/opportunities/*', r => r.request().method() === 'GET' ? change(r, d => {
      d.sources.push({ platform: 'Unsafe', original_url: 'https://bad@example.test/' });
      d.item.application_id = 'linked';
      d.events.push({ actor: 'curator' });
    }) : r.fulfill({ status: 500 }));
    await detail(p, origin, 'Rhea Test');
    await see(p, 'Justificativa do descarte: Synthetic fixture');
    assert.equal(await p.getByText('Unsafe').count(), 0);
    assert.ok(await state(p).isDisabled());
    await notes(p).fill('Test');
    await save(p);
    await see(p, 'Não foi possível salvar.');
    assert.deepEqual(Object.keys(writes(requests)[0]), ['revision', 'personal_notes']);
  },
  async decision({ page: p, origin, requests }) {
    await visit(p, origin + view);
    const id = new URL(await p.locator('a[href*="&opportunity="]').first().getAttribute('href'), origin).searchParams.get('opportunity');
    const read = async () => (await p.request.get(origin + list + '/' + id)).json();
    const before = await read();
    await click(p, 'Descartar oportunidade');
    await click(p, 'Cancelar');
    await click(p, 'Descartar oportunidade');
    const confirm = () => click(p, 'Confirmar descarte');
    await confirm();
    await see(p, 'Informe o motivo do descarte.');
    assert.equal(writes(requests).length, 0);
    await reason(p).fill('  Synthetic decision  ');
    await p.route('**/decision', async r => {
      assert.ok((await r.fetch()).ok());
      await r.abort('connectionreset');
    }, { times: 1 });
    await confirm();
    await see(p, failed);
    const committed = await read();
    assert.equal(committed.item.revision, before.item.revision + 1);
    assert.equal(committed.item.manual_state, 'discarded');
    await reload(p, confirm);
    const [first, second] = writes(requests);
    assert.ok(first.key);
    assert.deepEqual(first, { key: first.key, revision: before.item.revision, confirmed: true, decision: 'discard', reason: 'Synthetic decision' });
    assert.deepEqual(first, second);
    assert.deepEqual(await read(), committed);
  },
  async keys({ page: p, origin, requests }) {
    const matrix = [
      ['opportunity_already_applied', 'Esta vaga já tem candidatura.'],
      ['revision_conflict', conflict], ['invalid_transition', 'A situação atual da vaga não permite essa ação.'], ['other', failed],
    ];
    let index = 0;
    await p.route('**/decision', r => r.fulfill({ status: 409, json: { error: matrix[index++][0] } }));
    await detail(p, origin);
    await state(p).selectOption('discarded');
    await save(p);
    await see(p, 'Informe o motivo do descarte.');
    for (const [i, value] of ['A','A','B','A'].entries()) {
      await reason(p).fill(value);
      await save(p);
      await see(p, matrix[i][1]);
      assert.ok(await button(p, 'Salvar').isEnabled());
    }
    const keys = writes(requests).map(w => w.key);
    assert.equal(keys[0], keys[1]);
    assert.equal(new Set(keys).size, 3);
  },
  async conflict({ page: p, origin, browser, requests }) {
    const item = await detail(p, origin);
    const a = await browser.newPage();
    try {
      await visit(a, p.url());
      const sent = a.waitForRequest(r => r.method() === 'PATCH');
      await notes(a).fill('First writer');
      await reload(a, () => save(a));
      assert.deepEqual((await sent).postDataJSON(), { revision: item.revision, state: 'new', personal_notes: 'First writer' });
      await state(p).selectOption('selected');
      await save(p);
      await see(p, conflict);
      assert.equal(writes(requests)[0].revision, item.revision);
      const stored = (await (await p.request.get(origin + list + '/' + item.id)).json()).item;
      assert.equal(stored.personal_notes, 'First writer');
      assert.equal(stored.manual_state, 'new');
    } finally { await a.close(); }
  },
  async transitions({ page: p, origin, requests }) {
    await detail(p, origin, 'Rhea Test');
    await state(p).selectOption('evaluating');
    await reload(p, () => save(p));
    await state(p).selectOption('selected');
    await reload(p, () => save(p));
    assert.deepEqual(writes(requests).map(w => w.decision), ['restore','select']);
    // Detail decisions carry the notes field in the legacy construction order (audit finding S5-02).
    for (const write of writes(requests)) assert.deepEqual(Object.keys(write), ['key','revision','confirmed','decision','personal_notes']);
  },
  async 'disabled-lifecycle'({ page: p, origin, requests }) {
    await p.route('**/lifecycle', r => r.fulfill({ json: { enabled: false } }));
    await detail(p, origin);
    await click(p, 'Preparar candidatura');
    await see(p, 'O rascunho de candidatura está indisponível nesta sessão.');
    await state(p).selectOption('submitted');
    await save(p);
    await see(p, 'O registro de candidaturas está indisponível nesta sessão.');
    assert.equal(await p.locator('[data-praxis-submission]').count(), 0);
    assert.equal(writes(requests).length, 0);
  },
  async draft({ page: p, origin, requests, snapshot }) {
    await p.route('**/draft-suggestion', r => r.fulfill({ json: { enabled: true } }));
    const item = await detail(p, origin);
    await click(p, 'Preparar candidatura');
    await see(p, 'Salvar rascunho');
    assert.equal(await p.locator('[data-praxis-submission]').getByLabel('Empresa').count(), 0);
    await snapshot();
    await click(p, 'Preparar candidatura');
    await see(p, 'Conclua ou cancele o formulário aberto para esta vaga.');
    await click(p, 'Sugerir com dados salvos');
    await see(p, 'Ainda não há dados');
    assert.deepEqual(writes(requests)[0], { role: item.role });
    await p.getByLabel(/Apresentação profissional/).fill('Synthetic introduction');
    const response = p.waitForResponse(r => r.url().endsWith('/lifecycle'));
    await click(p, 'Salvar rascunho');
    // The current upsert schema rejects opportunity fields. Keep this visible until the server contract changes.
    assert.deepEqual(await (await response).json(), { error: 'invalid_input' });
    await see(p, 'Não foi possível salvar o rascunho.');
    const args = writes(requests)[1].arguments;
    assert.deepEqual(Object.keys(args), ['key','answers','opportunity_id','opportunity_revision','status','professional_intro']);
    assert.equal(args.opportunity_id, item.id);
    assert.equal(args.opportunity_revision, item.revision);
    assert.equal(args.status, 'preparing');
  },
  async 'card-submission'({ page: p, origin, requests }) {
    await visit(p, origin + view);
    await click(p, 'Candidatura enviada');
    await p.getByLabel(/Confirmo que/).check();
    await click(p, 'Registrar envio');
    await p.waitForURL('**/?view=applications&app=*');
    const [write] = writes(requests);
    assert.equal(write.tool, 'praxis_confirm_application');
    assert.equal(write.arguments.confirmed, true);
    assert.ok(write.arguments.opportunity_id && write.arguments.opportunity_revision);
  },
  async submitted({ page: p, origin, requests, snapshot }) {
    let attempt = 0;
    await p.route('**/lifecycle', r => {
      if (r.request().method() === 'GET') return r.continue();
      const replies = [{ error: 'existing_application', id: 'test' }, { item: { id: 'test', revision: 7 }, questions: [] },
        { error: 'submission_date_conflict' }];
      return r.fulfill({ json: replies[attempt++] });
    });
    await detail(p, origin);
    await state(p).selectOption('submitted');
    await save(p);
    await see(p, 'Use o formulário de envio.');
    const submit = () => click(p, 'Registrar envio');
    await submit();
    await see(p, 'Confirme que a candidatura já foi enviada.');
    assert.equal(writes(requests).length, 0);
    await snapshot();
    await p.getByLabel(/Confirmo que/).check();
    await submit();
    await see(p, 'Já existe uma candidatura');
    await submit();
    await see(p, 'A data informada difere');
    const [a, lookup, b] = writes(requests);
    assert.equal(lookup.tool, 'praxis_get_application');
    assert.notEqual(a.arguments.key, b.arguments.key);
    assert.equal(b.arguments.revision, 7);
    assert.equal(b.arguments.confirmed, true);
    assert.deepEqual(Object.keys(b.arguments), ['key','id','revision','answers','opportunity_id','opportunity_revision','confirmed','submitted_at']);
  },
  async integrations({ page: p, origin, snapshot }) {
    await visit(p, origin + '/?view=integrations');
    await see(p, 'Diagnóstico da Praxis');
    await snapshot();
    await p.route('**/status', r => r.fulfill({ json: { items: [] } }));
    await p.reload();
    await see(p, 'Nenhuma sincronização registrada.');
  },
  async handoff({ page: p, origin }) {
    const network = await localOnly(p, origin);
    const request = 'RequestCanary secret=SYNTHETIC_REQUEST';
    const text = 'FileCanary password=SYNTHETIC_FILE';
    await p.getByLabel('O que você precisa').fill(request);
    for (const value of Object.keys(templates)) await p.getByLabel('Tipo de pedido').selectOption(value);
    await p.getByLabel('Arquivos (opcional)').setInputFiles([
      file('ok.txt', text), file('.env', text), file('big.txt', Buffer.alloc(MAX_FILE_BYTES + 1)), file('binary.bin', Buffer.alloc(64)),
    ]);
    await see(p, '2 segredos removidos · 3 fora do pacote');
    const expected = buildPackage({ request, template: 'free', files: [{ name: 'ok.txt', text }], skipped: [
      { name: '.env', reason: 'arquivo de credenciais, nunca incluído' },
      { name: 'big.txt', reason: 'maior que 2 MB; anexe direto no chat' },
      { name: 'binary.bin', reason: 'imagem ou binário; anexe direto no chat' },
    ] });
    assert.equal(expected.redactions, 2);
    for (const { label, url } of Object.values(destinations)) {
      await click(p, 'Copiar e abrir o ' + label);
      assert.deepEqual(await p.evaluate(() => window.calls.splice(0)), [
        ['copy', true, expected.text], ['open', true, url, '_blank', 'noopener'],
      ]);
    }
    const [download] = await Promise.all([p.waitForEvent('download'), click(p, 'Baixar .md')]);
    assert.deepEqual(await readFile(await download.path()), Buffer.from(expected.text));
    await p.waitForLoadState('networkidle');
    assert.deepEqual(network, []);
  },
  async limits({ page: p, origin }) {
    const network = await localOnly(p, origin);
    const send = () => click(p, 'Copiar e abrir o Gemini');
    await send();
    await see(p, 'Escreva o pedido');
    await p.evaluate(() => { window.rejectCopy = true; });
    await p.getByLabel('O que você precisa').fill('Synthetic request');
    await send();
    await see(p, 'Não foi possível copiar');
    assert.equal(await p.evaluate(() => window.calls.splice(0).length), 2);
    // A copied package with a blocked pop-up tells the person to open the destination (audit finding S5-02).
    await p.evaluate(() => { window.rejectCopy = false; });
    await send();
    await see(p, 'Pacote copiado: cole no Gemini. Abra o Gemini manualmente.');
    assert.equal(await p.evaluate(() => window.calls.splice(0).length), 2);
    await p.getByLabel('Arquivos (opcional)').setInputFiles(['a','b'].map(name => file(name, 'a'.repeat(MAX_FILE_BYTES))));
    await see(p, 'Grande demais');
    await send();
    assert.deepEqual(await p.evaluate(() => window.calls), []);
    assert.deepEqual(network, []);
  },
};

function file(name, content) {
  return { name, mimeType: 'text/plain', buffer: Buffer.from(content) };
}

async function localOnly(page, origin) {
  await page.addInitScript(() => {
    window.calls = [];
    let clicking = false;
    window.addEventListener('click', () => { clicking = true; }, true);
    window.addEventListener('click', () => { clicking = false; });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText(text) {
      window.calls.push(['copy', clicking, text]);
      return window.rejectCopy ? Promise.reject(new Error('Synthetic denial')) : Promise.resolve();
    } } });
    window.open = (...args) => { window.calls.push(['open', clicking, ...args]); return null; };
  });
  await visit(page, origin + '/?view=handoff');
  const network = [];
  page.context().on('request', r => network.push(r.method()));
  await page.route('**/*', r => r.abort());
  return network;
}
