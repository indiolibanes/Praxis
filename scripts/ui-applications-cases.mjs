import assert from 'node:assert/strict';
import { statusLabels } from './ui-shell-check.mjs';

const detailPath = '/?view=applications&app=case-detail';
const readError = 'A comunicação com o Praxis falhou. Tente novamente.';
const localError = 'Falha na comunicação. Tente novamente.';
const role = 'Técnica de manutenção <b>literal</b>';
const company = 'Árvore Sintética';
const switchMessage = 'Trocar de formulário e descartar os campos ainda não salvos?';
const version = { id: 'version-1', version_number: 1, content: 'Texto <b>enviado</b>', verification_status: 'submitted_confirmed' };
const question = { id: 'question-1', question_text: 'Questão sintética', question_verification: 'unknown',
  current_version_id: version.id, submitted_version_id: version.id, versions: [version] };
const record = { id: 'case-detail', role, company_name: company, platform_name: 'Épsilon', status: 'preparing',
  reference_number: 321, revision: 19, submitted_at: null, job_url: 'https://example.test/fixture',
  job_description: 'A'.repeat(1300), requested_salary: 4321.5, currency: 'BRL',
  selected_skills_json: '["Análise","Qualidade"]', submission_evidence_json: '["Registro sintético"]' };

function listAnswer(test, data = { items: [record], next: 0 }) {
  test.respond('applications', { json: data });
  test.respond('lifecycle', { json: { enabled: true } });
}
function detailAnswer(test, change = {}) {
  test.respond('applications/' + record.id, { json: {
    item: record, questions: [question], events: [{ new_status: 'evaluating', event_at: '2026-06-12' }],
    merged_records: [{ ...record, reference_number: 322 }], truncated: true, ...change,
  } });
  test.respond('lifecycle', { json: { enabled: true } });
}
function assertKeys(payloads) {
  const ids = payloads.map(item => item.key);
  for (const id of ids) assert.match(id, /^[0-9a-f-]{36}$/i);
  assert.equal(ids[0], ids[1], 'Identical retry must reuse the key');
  assert.notEqual(ids[1], ids[2], 'A changed payload needs a fresh key');
}

async function openNew(test, draft) {
  listAnswer(test);
  await test.open();
  await test.button(draft ? 'Criar rascunho' : 'Registrar candidatura enviada').click();
}

async function identity(test) {
  await test.field('Empresa').fill(company);
  await test.field('Cargo').fill(role);
  await test.field('Plataforma (opcional)').fill(' Épsilon ');
  await test.field('Link original da vaga (opcional)').fill('https://example.test/new');
}

async function writeCase(test, tool, label, message) {
  const control = test.button(label);
  await control.click();
  await test.waitText(message);
  await control.and(test.page.locator(':enabled')).waitFor();
  assert.ok(test.post(tool).length);
}

export const cases = {
  async 'list-statuses-and-combined-filters'(test) {
    const statuses = Object.keys(statusLabels);
    const items = statuses.map((status, index) => ({
      ...record,
      status,
      id: 'fixture+' + index,
      reference_number: index + 1,
      company_name: index === 0 ? company : index === 1 ? null : 'Empresa ' + index,
      platform_name: ['Épsilon', 'Ápice', 'Zeta'][index % 3],
    }));
    listAnswer(test, { items, next: 0 });
    await test.open();
    await test.waitText('14 candidaturas encontradas.');
    const platform = test.page.getByLabel('Plataforma');
    assert.deepEqual(await platform.locator('option').allTextContents(),
      ['Todas (por plataforma)', 'Todas (lista única)', 'Ápice', 'Épsilon', 'Zeta']);
    await platform.selectOption({ label: 'Todas (lista única)' });
    assert.deepEqual(await test.page.locator('.praxis-list .praxis-chip').allTextContents(), Object.values(statusLabels));
    assert.equal(await test.page.locator('.praxis-list b').count(), 0);
    assert.equal(await test.page.locator('.praxis-list a').first().getAttribute('href'), '?view=applications&app=fixture%2B0');
    await test.snapshot('all-statuses');
    await test.field('Buscar').fill('  ARVORE   ');
    await platform.selectOption({ label: 'Épsilon' });
    await test.page.getByLabel('Situação').selectOption('discovered');
    await test.waitText('1 candidatura encontrada.');
    await test.snapshot('one');
    await test.page.getByLabel('Situação').selectOption('submitted');
    await test.waitText('Nenhuma candidatura encontrada.');
  },
  async 'list-platform-groups'(test) {
    const items = [
      { ...record, id: 'group-b-first', role: 'Editor', platform_name: 'Zeta', status: 'submitted' },
      { ...record, id: 'group-a-first', role: 'Analista', platform_name: 'Ápice', status: 'submitted' },
      { ...record, id: 'group-b-second', role: 'Técnica', platform_name: 'Zeta', status: 'interview' },
      { ...record, id: 'group-unknown', role: 'Operadora', platform_name: null, status: 'submitted' },
    ];
    listAnswer(test, { items, next: 0 });
    await test.open();
    await test.waitText('4 candidaturas encontradas.');
    const platform = test.page.getByLabel('Plataforma');
    const groups = test.page.locator('.praxis-platform-group');
    const headings = test.page.locator('.praxis-platform-group__heading');
    const links = test.page.locator('.praxis-list .praxis-row');
    assert.equal(await platform.inputValue(), 'grouped');
    assert.deepEqual(await headings.allTextContents(), ['Ápice 1', 'Zeta 2', 'Plataforma não informada 1']);
    assert.deepEqual(await groups.nth(1).locator('.praxis-row__title').allTextContents(), ['Editor', 'Técnica']);
    assert.equal(await links.count(), 4);
    await test.page.getByLabel('Situação').selectOption('submitted');
    await test.waitText('3 candidaturas encontradas.');
    assert.deepEqual(await headings.allTextContents(), ['Ápice 1', 'Zeta 1', 'Plataforma não informada 1']);
    await test.field('Buscar').fill('editor');
    await test.waitText('1 candidatura encontrada.');
    assert.deepEqual(await headings.allTextContents(), ['Zeta 1']);
    await test.field('Buscar').fill('');
    await test.page.getByLabel('Situação').selectOption('');
    await platform.selectOption({ label: 'Zeta' });
    await test.waitText('2 candidaturas encontradas.');
    assert.equal(await groups.count(), 0);
    assert.deepEqual(await links.locator('.praxis-row__title').allTextContents(), ['Editor', 'Técnica']);
    await platform.selectOption({ label: 'Plataforma não informada' });
    await test.waitText('1 candidatura encontrada.');
    assert.deepEqual(await links.locator('.praxis-row__title').allTextContents(), ['Operadora']);
    await platform.selectOption({ label: 'Todas (lista única)' });
    await test.waitText('4 candidaturas encontradas.');
    assert.deepEqual(await links.locator('.praxis-row__title').allTextContents(), items.map(item => item.role));
    assert.equal(await groups.count(), 0);
    await platform.selectOption({ label: 'Todas (por plataforma)' });
    assert.deepEqual(await headings.allTextContents(), ['Ápice 1', 'Zeta 2', 'Plataforma não informada 1']);
    assert.ok(test.requests.every(request => request.method === 'GET'));
  },
  async 'list-pagination'(test) {
    listAnswer(test);
    test.respond('applications', ({ url }) => {
      const offset = Number(url.searchParams.get('offset'));
      return { json: { items: [{ ...record, id: 'paged-' + offset, role: 'Página ' + offset }],
        next: offset === 0 ? 25 : offset === 25 ? 50 : 1000 } };
    });
    await test.open('/career/?view=applications&app=&q=ignorado&view=history');
    await test.waitText('3 candidaturas encontradas.');
    assert.deepEqual(test.requests.map(req => req.path), [
      test.api + 'applications?offset=0', test.api + 'session', test.api + 'applications?offset=25',
      test.api + 'applications?offset=50', test.api + 'lifecycle',
    ]);
  },
  async 'detail-versions-links-and-literal-text'(test) {
    detailAnswer(test, { questions: [{ ...question, current_version_id: 'version-2', versions: [
      version, { ...version, id: 'version-2', version_number: 2 }, { ...version, id: 'version-3', version_number: 3 },
    ] }] });
    await test.open(detailPath);
    await test.waitText('Há versões ou eventos mais antigos disponíveis pela API.');
    assert.equal(await test.page.title(), role + ' · Praxis');
    assert.equal(await test.page.locator('[href="/?view=applications"]').getAttribute('aria-current'), 'location');
    assert.equal(await test.page.getByRole('link', { name: 'Vaga original' }).first().getAttribute('rel'), 'noreferrer');
    const markdown = test.page.getByRole('link', { name: 'Baixar Markdown para o Obsidian' });
    assert.equal(await markdown.getAttribute('href'), test.api + 'applications/case-detail/markdown');
    assert.equal(await markdown.getAttribute('download'), '');
    assert.equal(await test.page.locator('.praxis-entry details[open]').count(), 2);
    assert.equal(await test.page.locator('.praxis-answer b').count(), 0);
    assert.match(await test.page.locator('.praxis-facts').innerText(), /4\.321,50/);
    await test.page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: value => { window.copiedFixtureText = value; } },
    }));
    await test.button('Copiar resposta').first().click();
    await test.waitText('Texto copiado.');
    assert.equal(await test.page.evaluate(() => window.copiedFixtureText), version.content);
    await test.snapshot('copied');
    await test.page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {} }));
    await test.button('Copiar resposta').first().click();
    await test.waitText('Não foi possível copiar. Selecione o texto para copiá-lo.');
  },
  async 'detail-missing-optionals'(test) {
    detailAnswer(test, { item: { id: 'case-detail', reference_number: 321, revision: 19, status: 'unexpected_status',
      role: 'Sem pretensão', company_name: null, selected_skills_json: '', job_url: 'https://user:pass@example.test/fixture' },
    questions: [], events: [], merged_records: [], truncated: false });
    await test.open(detailPath);
    await test.waitText('Nenhum evento registrado.');
    assert.equal(await test.page.getByRole('link', { name: 'Vaga original' }).count(), 0);
    assert.equal(await test.page.getByText('Pretensão informada').count(), 0);
    assert.equal(await test.page.getByText('Nenhuma pergunta registrada.').count(), 1);
  },
  async 'list-empty-read-only'(test) {
    listAnswer(test, { items: [], next: 0 });
    test.respond('session', { json: { roles: { praxis: 'member' }, readOnly: true } });
    test.respond('lifecycle', { json: { enabled: false } });
    await test.open();
    await test.waitText('Nenhuma candidatura encontrada.');
    assert.equal(await test.button('Criar rascunho').count(), 0);
    assert.equal(await test.page.locator('[data-praxis-mode]').innerText(), 'Sessão autenticada · somente leitura');
  },
  async 'detail-disabled-lifecycle'(test) {
    detailAnswer(test);
    test.respond('lifecycle', { json: { enabled: false } });
    await test.open(detailPath);
    await test.waitText('Há versões ou eventos mais antigos disponíveis pela API.');
    assert.equal(await test.button('Editar respostas').count(), 0);
  },
  async 'list-denied-session'(test) {
    listAnswer(test);
    test.respond('session', { json: { roles: {}, readOnly: true } });
    await test.open();
    await test.waitText('Esta conta não tem permissão para consultar a coleção.');
    assert.equal(await test.page.locator('[data-praxis-results]').innerText(), '');
    assert.deepEqual(test.requests.map(req => req.path), [test.api + 'applications?offset=0', test.api + 'session']);
  },
  async 'detail-out-of-order'(test) {
    detailAnswer(test);
    const hold = test.hold();
    test.respond('session', async () => {
      await hold.promise;
      return { json: { roles: { praxis: 'member' }, readOnly: true } };
    });
    const sawSession = test.page.waitForRequest(request => request.url() === test.origin + test.api + 'session');
    await test.open(detailPath);
    await sawSession;
    await test.waitText('Consultando a Praxis…');
    assert.deepEqual(test.requests.map(req => req.path), [test.api + 'applications/case-detail', test.api + 'session']);
    await test.snapshot('session-pending');
    hold.resolve();
    await test.waitText('Há versões ou eventos mais antigos disponíveis pela API.');
  },
  async 'draft-keys-and-keep-fields'(test) {
    await openNew(test, true);
    assert.equal(await test.field('Empresa').evaluate(el => el === document.activeElement), true);
    await identity(test);
    await test.button('Registrar candidatura enviada').click();
    assert.deepEqual(test.dialogs, [['confirm', switchMessage, false]]);
    assert.equal(await test.field('Empresa').inputValue(), company);
    assert.equal(test.post('upsert_application').length, 0);

    test.respond('praxis_upsert_application', { status: 409, json: { error: 'revision_conflict' } });
    const draftError = 'Não foi possível salvar o rascunho. Recarregue a página se o registro tiver mudado.';
    for (let index = 0; index < 2; index++) await writeCase(test, 'upsert_application', 'Salvar rascunho', draftError);
    await test.field('Competências (uma por linha)').fill('  Análise  \n\n Controle ');
    await writeCase(test, 'upsert_application', 'Salvar rascunho', draftError);
    const requests = test.post('upsert_application');
    assertKeys(requests);
    const { key, ...body } = requests.at(-1);
    assert.deepEqual(body, { company, role, platform: 'Épsilon', job_url: 'https://example.test/new',
      status: 'preparing', answers: [], selected_skills: ['Análise', 'Controle'] });
    test.confirm(true);
    await test.button('Registrar candidatura enviada').click();
    assert.deepEqual(test.dialogs.at(-1), ['confirm', switchMessage, true]);
    assert.equal(await test.field('Empresa').inputValue(), '');
    await test.button('Criar rascunho').click();
    await identity(test);
    await test.field('Competências (uma por linha)').fill('  Análise  \n\n Controle ');
    await writeCase(test, 'upsert_application', 'Salvar rascunho', draftError);
    assert.notEqual(test.post('upsert_application')[3].key, requests[2].key, 'A reopened form owns a fresh key');
  },
  async 'submission-validation-and-collision'(test) {
    await openNew(test, false);
    const submit = test.button('Registrar envio');
    assert.equal(await test.field('Confirmo que já enviei esta candidatura').inputValue(), '');
    await submit.click();
    await test.waitText('Confirme que a candidatura já foi enviada.');
    assert.deepEqual(test.post('confirm_application'), []);
    await test.field('Confirmo que já enviei esta candidatura').check();
    await submit.click();
    await test.waitText('Informe empresa, cargo e, se disponível, um link válido da vaga.');
    await identity(test);
    await test.button('Adicionar pergunta e resposta').click();
    const questionField = test.field('Pergunta 1');
    assert.equal(await questionField.evaluate(el => el === document.activeElement), true);
    await questionField.fill('Nova questão');
    await submit.click();
    await test.waitText('Preencha a pergunta e a resposta em cada linha usada.');
    await test.field('Resposta').fill('Resposta sintética.');
    await test.field('O texto corresponde exatamente ao enviado').check();
    await test.field('Pretensão salarial (opcional)').fill('123.456');
    await submit.click();
    await test.waitText('Informe valor, moeda e periodicidade válidos.');
    assert.equal(test.post('confirm_application').length, 0);
    await test.field('Pretensão salarial (opcional)').fill('123.45');
    await test.field('Moeda (ex.: BRL)').fill('brl');
    await test.field('Periodicidade (ex.: mensal)').fill(' mensal ');
    test.respond('praxis_confirm_application', ({ body }) => ({ status: 409,
      json: body.arguments.id ? { error: 'submission_date_conflict' } : { error: 'existing_application', id: record.id } }));
    test.respond('praxis_get_application', { json: { item: { ...record, submitted_at: '2026-06-12' }, questions: [question] } });
    await writeCase(test, 'confirm_application', 'Registrar envio',
      'Já existe uma candidatura para esta vaga. Revise as perguntas e salve no registro existente.');
    assert.deepEqual(test.post('get_application'), [{ id: record.id }]);
    assert.equal(await test.field('Empresa').isDisabled(), true);
    assert.equal(await test.field('Data de envio (opcional)').inputValue(), '2026-06-12');
    const prior = test.page.getByLabel('Pergunta existente');
    await prior.selectOption(question.id);
    assert.equal(await questionField.isVisible(), false);
    assert.equal(await test.field('O texto corresponde exatamente ao enviado').isDisabled(), true);
    assert.equal(await test.field('O texto corresponde exatamente ao enviado').isChecked(), false);
    await writeCase(test, 'confirm_application', 'Registrar envio',
      'A data informada difere da registrada. Confira a data antes de salvar.');
    const [first, retry] = test.post('confirm_application');
    assert.deepEqual(first.answers, [{ question: 'Nova questão', content: 'Resposta sintética.', state: 'submitted' }]);
    assert.equal(first.confirmed, true);
    assert.equal(first.submitted_at, null);
    assert.notEqual(first.key, retry.key);
    const { key, ...body } = retry;
    assert.deepEqual(body, { id: record.id, revision: 19, confirmed: true, submitted_at: '2026-06-12',
      answers: [{ question_id: question.id, expected_version_id: version.id, content: 'Resposta sintética.', state: 'unverified' }],
      requested_salary: 123.45, currency: 'BRL', salary_period: 'mensal' });
  },
  async 'answer-version-guards'(test) {
    detailAnswer(test, { questions: [{ ...question, current_version_id: undefined, submitted_version_id: null, versions: [] }] });
    await test.open(detailPath);
    await test.button('Editar respostas').click();
    const selection = test.field('Pergunta');
    assert.equal(await selection.evaluate(el => el === document.activeElement), true);
    await selection.selectOption(question.id);
    const answer = test.field('Nova versão da resposta');
    await answer.fill('Versão sintética');
    test.respond('praxis_save_application_answers', { status: 409, json: { error: 'revision_conflict' } });
    const message = 'A operação não foi concluída. Recarregue se o registro tiver mudado.';
    for (let index = 0; index < 2; index++) await writeCase(test, 'save_application_answers', 'Salvar versão', message);
    await answer.fill('Versão revisada');
    await writeCase(test, 'save_application_answers', 'Salvar versão', message);
    const sent = test.post('save_application_answers');
    assertKeys(sent);
    const { key, ...payload } = sent.at(-1);
    assert.deepEqual(payload, { id: record.id, revision: 19, answers: [{
      question_id: question.id, expected_version_id: null, content: 'Versão revisada', state: 'draft',
    }] });
    test.respond('praxis_save_application_answers', { abort: true });
    await writeCase(test, 'save_application_answers', 'Salvar versão', localError);
    assert.equal(test.post('save_application_answers').at(-1).key, key);
  },
  async 'merge-gates-and-revisions'(test) {
    detailAnswer(test);
    test.respond('praxis_find_duplicates', { json: { items: [
      { ...record, id: 'case-source', evidence: 'job_identity', revision: 7, reference_number: 431 },
      { ...record, id: 'weak-source', evidence: 'company_and_role', revision: 8, reference_number: 432 },
    ] } });
    await test.open(detailPath);
    await test.button('Mesclar duplicatas').click();
    await test.waitText('Empresa e cargo semelhantes. Falta confirmar a identidade da vaga.');
    assert.equal(await test.button('Incorporar #432').count(), 0);
    assert.deepEqual(test.post('find_duplicates'), [{ id: record.id }]);
    await test.button('Incorporar #431').click();
    assert.deepEqual(test.dialogs, [['confirm', 'Incorporar a candidatura #431 nesta candidatura?', false]]);
    assert.deepEqual(test.post('merge_duplicates'), []);
    test.confirm(true);
    test.respond('praxis_merge_duplicates', { status: 409, json: { error: 'revision_conflict' } });
    for (let index = 0; index < 2; index++) {
      await writeCase(test, 'merge_duplicates', 'Incorporar #431',
        'A operação não foi concluída. Recarregue se o registro tiver mudado.');
    }
    const sent = test.post('merge_duplicates');
    const { key, ...values } = sent[0];
    assert.match(key, /^[0-9a-f-]{36}$/i);
    assert.deepEqual(values, { source_id: 'case-source', target_id: record.id, source_revision: 7, target_revision: 19, confirmed: true });
    assert.equal(sent[1].key, key);
  },
};

for (const [shape, payload] of Object.entries({
  'missing-items': {}, 'null-items': { items: null }, 'null-item': { items: [record, null], next: 0 },
})) {
  cases['records-' + shape] = async test => {
    listAnswer(test, payload);
    await test.open();
    await test.waitText(readError);
    assert.equal(await test.page.locator('[data-praxis-actions]').isVisible(), true);
  };
}
for (const key of ['questions', 'events', 'merged_records', 'versions']) {
  for (const value of [null, undefined]) {
    if (key === 'merged_records' && value === undefined) continue;
    const tag = value === null ? 'null' : 'missing';
    cases['detail-' + key + '-' + tag] = async test => {
      detailAnswer(test, key === 'versions' ? { questions: [{ ...question, versions: value }] } : { [key]: value });
      await test.open(detailPath);
      await test.waitText(readError);
      assert.equal(await test.page.locator('[data-praxis-nav]').isVisible(), true);
    };
  }
}
cases['detail-invalid-skills'] = async test => {
  detailAnswer(test, { item: { ...record, selected_skills_json: '[' } });
  await test.open(detailPath);
  await test.waitText(readError);
  assert.equal(test.requests.some(request => request.path === test.api + 'lifecycle'), false);
};

for (const [status, message] of [
  [401, 'Entre no Praxis para consultar esta coleção.'],
  [403, 'Esta conta não tem permissão para consultar a coleção.'],
  [405, 'A Praxis está em modo somente leitura.'],
  [429, 'Aguarde um minuto antes de tentar novamente.'],
  [500, 'O serviço encontrou um erro ao consultar os dados.'],
  [503, 'O serviço está temporariamente indisponível.'],
]) {
  for (const path of ['applications', 'applications/' + record.id]) {
    cases['read-' + path.replace('/', '-') + '-' + status] = async test => {
      test.respond(path, { status, contentType: 'text/html', body: '<p>Synthetic</p>' });
      await test.open(path === 'applications' ? test.list : detailPath);
      await test.waitText(message);
      assert.equal(await test.page.locator('[data-praxis-results]').innerText(), '');
    };
  }
}
for (const [suffix, payload] of [['abort', { abort: true }], ['invalid-json', { body: '{' }]]) {
  for (const path of ['applications', 'applications/' + record.id]) {
    cases['read-' + path.replace('/', '-') + '-' + suffix] = async test => {
      test.respond(path, payload);
      await test.open(path === 'applications' ? test.list : detailPath);
      await test.waitText(readError);
    };
  }
}

cases.opportunities = async test => {
  test.defaults();
  await test.open('/?view=opportunities');
  await test.waitText('4 oportunidades encontradas.');
  await test.snapshot('opportunity-list');
  const anchor = test.page.locator('a[href*="&opportunity="]').first();
  await test.open(await anchor.getAttribute('href').then(href => new URL(href, test.page.url()).search));
  await test.button('Preparar candidatura').first().click();
  await test.button('Salvar rascunho').waitFor();
  assert.equal(await test.field('Empresa').count(), 0);
  assert.equal(await test.field('Confirmo que já enviei esta candidatura').count(), 0);
};

cases['draft-suggestion-late-role'] = async test => {
  test.respond('draft-suggestion', { json: { enabled: true, ai: true } });
  const hold = test.hold();
  let round = 0;
  test.respond('POST draft-suggestion', async () => {
    if (++round === 1) await hold.promise;
    return { json: { method: 'profile',
      suggestion: { introduction: 'Apresentação sintética', skills: ['Elétrica', 'Gestão'] } } };
  });
  await openNew(test, true);
  const suggest = test.button('Sugerir com dados salvos');
  await test.waitText('Se o seu perfil estiver vazio, a IA da Cloudflare pode comparar o cargo com apresentações e competências de candidaturas anteriores.');
  await suggest.click();
  await test.waitText('Informe o cargo para pedir uma sugestão.');
  await identity(test);
  await suggest.click();
  await test.waitText('Consultando seu perfil e histórico…');
  assert.equal(await suggest.isDisabled(), true);
  await test.field('Cargo').fill('Outro cargo');
  hold.resolve();
  await test.waitText('O cargo mudou. Peça uma sugestão para o cargo atual.');
  await suggest.click();
  await test.waitText('Sugestão com os dados do seu perfil. Revise para esta vaga.');
  await test.field('Apresentação profissional (opcional)').fill('Preservar apresentação');
  await test.button('Preencher campos vazios').click();
  await test.waitText('Revise os dados preenchidos e salve o rascunho quando estiver pronto.');
  const skills = test.field('Competências (uma por linha)');
  assert.equal(await skills.evaluate(el => el === document.activeElement), true);
  assert.equal(await skills.inputValue(), 'Elétrica\nGestão');
  assert.equal(await test.field('Apresentação profissional (opcional)').inputValue(), 'Preservar apresentação');
  await test.button('Preencher campos vazios').click();
  await test.waitText('Os campos disponíveis para esta sugestão já estão preenchidos.');
  test.respond('POST draft-suggestion', { status: 500, json: {} });
  await suggest.click();
  await test.waitText('Não foi possível buscar uma sugestão. Você pode preencher o rascunho manualmente.');
  assert.equal(await suggest.isEnabled(), true);
  // A role changed after the answer but before applying it discards the preview and fills nothing (audit S4-02).
  test.respond('POST draft-suggestion', { json: { method: 'profile',
    suggestion: { introduction: 'Apresentação sintética', skills: ['Elétrica'] } } });
  await skills.fill('');
  await suggest.click();
  await test.waitText('Sugestão com os dados do seu perfil. Revise para esta vaga.');
  await test.field('Cargo').fill('Terceiro cargo');
  await test.button('Preencher campos vazios').click();
  await test.waitText('O cargo mudou. Peça uma sugestão para o cargo atual.');
  assert.equal(await skills.inputValue(), '');
  assert.equal(await test.button('Preencher campos vazios').count(), 0);
};

cases['submission-answer-limit'] = async test => {
  await openNew(test, false);
  const add = test.button('Adicionar pergunta e resposta');
  for (let i = 1; i <= 20; i++) {
    await add.click();
    assert.equal(await test.field('Pergunta ' + i).evaluate(el => el === document.activeElement), true);
  }
  assert.equal(await add.isDisabled(), true);
  assert.equal(test.requests.filter(request => request.method === 'POST').length, 0);
};

cases['submission-real-save'] = async test => {
  test.defaults();
  await test.open();
  await test.button('Registrar candidatura enviada').click();
  await identity(test);
  await test.field('Confirmo que já enviei esta candidatura').check();
  await test.field('Data de envio (opcional)').fill('2026-06-14');
  await test.button('Adicionar pergunta e resposta').click();
  await test.field('Pergunta 1').fill('Como é a vaga sintética?');
  await test.field('Resposta').fill('Resposta sintética para verificação.');
  await test.field('O texto corresponde exatamente ao enviado').check();
  await Promise.all([
    test.page.waitForURL('**/app?view=applications&app=*'),
    test.button('Registrar envio').click(),
  ]);
  await test.waitText('Resposta sintética para verificação.');
  assert.match(await test.page.title(), /Técnica de manutenção/);
  assert.equal(test.post('confirm_application').length, 1);
  assert.equal(test.requests.filter(req => req.path === test.api + 'session').length, 2);
};

cases['list-missing-fields'] = async test => {
  listAnswer(test, { items: [
    { id: 'one', role: 'Operadora', reference_number: 8, status: 'evaluating' },
    { id: 'two', role: 'Analista', reference_number: 9, status: 'preparing', company_name: null, platform_name: null },
  ], next: 0 });
  await test.open();
  await test.waitText('2 candidaturas encontradas.');
  assert.deepEqual(await test.page.locator('.praxis-list .praxis-row__text').allTextContents(),
    ['Empresa não informada', 'Empresa não informada']);
  assert.match(await test.page.locator('.praxis-list .praxis-row__meta').first().innerText(), /Plataforma não informada · sem data de envio · #008/);
  assert.deepEqual(await test.page.getByLabel('Plataforma').locator('option').allTextContents(),
    ['Todas (por plataforma)', 'Todas (lista única)', 'Plataforma não informada']);
};

cases['list-lifecycle-unavailable'] = async test => {
  listAnswer(test);
  test.respond('lifecycle', { abort: true });
  await test.open();
  await test.waitText('1 candidatura encontrada.');
  assert.equal(await test.button('Registrar candidatura enviada').count(), 0);
  assert.equal(await test.button('Criar rascunho').count(), 0);
};

cases['submission-error-retry'] = async test => {
  await openNew(test, false);
  await identity(test);
  await test.field('Confirmo que já enviei esta candidatura').check();
  test.respond('praxis_confirm_application', { status: 409, json: { error: 'existing_application', id: record.id } });
  test.respond('praxis_get_application', { json: {} });
  await writeCase(test, 'confirm_application', 'Registrar envio', 'Abra a candidatura existente antes de continuar.');
  test.respond('praxis_confirm_application', { status: 403, json: { error: 'write_denied' } });
  await writeCase(test, 'confirm_application', 'Registrar envio',
    'Não foi possível registrar o envio. Recarregue a página se o registro tiver mudado.');
  test.respond('praxis_confirm_application', { abort: true });
  await writeCase(test, 'confirm_application', 'Registrar envio', localError);
  test.respond('praxis_confirm_application', { json: null });
  await writeCase(test, 'confirm_application', 'Registrar envio', localError);
  assert.equal(new Set(test.post('confirm_application').map(body => body.key)).size, 1);
  assert.equal(test.post('confirm_application').length, 4);
};

cases['suggestion-disabled'] = async test => {
  test.respond('draft-suggestion', { json: { enabled: false, ai: true } });
  await openNew(test, true);
  await test.page.waitForLoadState('networkidle');
  assert.equal(await test.button('Sugerir com dados salvos').count(), 0);
  assert.equal(await test.button('Salvar rascunho').isEnabled(), true);
};

cases['detail-default-history'] = async test => {
  detailAnswer(test, { merged_records: undefined, events: [], item: { ...record, selected_skills_json: null, requested_salary: null } });
  await test.open(detailPath);
  await test.waitText('Nenhum evento registrado.');
  assert.equal(await test.page.getByText('Competências', { exact: true }).count(), 0);
  assert.equal(await test.page.getByText('Pretensão informada', { exact: true }).count(), 0);
};

for (const [name, data] of [
  ['null-question-entry', { questions: [null] }],
  ['null-version-entry', { questions: [{ ...question, versions: [version, null] }] }],
  ['null-event-entry', { events: [null] }],
  ['null-merged-entry', { merged_records: [null] }],
  ['null-detail-item', { item: null }],
]) {
  cases[name] = async test => {
    detailAnswer(test, data);
    await test.open(detailPath);
    await test.waitText(readError);
    assert.equal(await test.page.locator('.praxis-back').count(), 1);
    assert.equal(await test.page.locator('[data-praxis-actions]').isVisible(), true);
  };
}

cases['detail-switch-draft-and-submission'] = async test => {
  detailAnswer(test, { item: { ...record, professional_intro: 'Introdução guardada', cover_letter: 'Carta guardada' } });
  await test.open(detailPath);
  await test.button('Editar rascunho').click();
  const add = test.button('Adicionar pergunta e resposta');
  assert.equal(await add.evaluate(el => el === document.activeElement), true);
  assert.equal(await test.field('Apresentação profissional (opcional)').inputValue(), 'Introdução guardada');
  await test.field('Apresentação profissional (opcional)').fill('');
  await test.field('Carta de apresentação (opcional)').fill('');
  await test.field('Competências (uma por linha)').fill('');
  test.respond('praxis_upsert_application', { status: 409, json: { error: 'revision_conflict' } });
  await writeCase(test, 'upsert_application', 'Salvar rascunho',
    'Não foi possível salvar o rascunho. Recarregue a página se o registro tiver mudado.');
  const { key, ...payload } = test.post('upsert_application')[0];
  assert.match(key, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(payload, { id: record.id, revision: 19, answers: [], professional_intro: null,
    cover_letter: null, selected_skills: [] });
  await test.button('Candidatura enviada').click();
  assert.deepEqual(test.dialogs.at(-1), ['confirm', switchMessage, false]);
  assert.equal(await test.button('Salvar rascunho').count(), 1);
  test.confirm(true);
  await test.button('Candidatura enviada').click();
  assert.deepEqual(test.dialogs.at(-1), ['confirm', switchMessage, true]);
  assert.equal(await test.button('Salvar rascunho').count(), 0);
  assert.equal(await test.field('Data de envio (opcional)').evaluate(el => el === document.activeElement), true);
  assert.equal(test.requests.filter(req => req.method === 'POST').length, 1);
};

cases['duplicates-out-of-order'] = async test => {
  detailAnswer(test);
  const first = test.hold();
  let call = 0;
  test.respond('praxis_find_duplicates', async () => {
    const index = ++call;
    if (index === 1) await first.promise;
    return { json: { items: [{ ...record, id: 'duplicate-' + index, evidence: 'job_identity', reference_number: 50 + index }] } };
  });
  await test.open(detailPath);
  await test.button('Mesclar duplicatas').click();
  await test.waitText('Buscando possíveis duplicatas…');
  await test.button('Mesclar duplicatas').click();
  await test.button('Incorporar #52').waitFor();
  assert.equal(await test.button('Incorporar #51').count(), 0);
  first.resolve();
  await test.button('Incorporar #51').waitFor();
  assert.deepEqual(await test.page.getByRole('button', { name: /^Incorporar/ }).allTextContents(), ['Incorporar #52', 'Incorporar #51']);
};

cases['duplicates-failed-read'] = async test => {
  detailAnswer(test);
  await test.open(detailPath);
  const button = test.button('Mesclar duplicatas');
  test.respond('praxis_find_duplicates', { json: { items: null } });
  await button.click();
  await test.waitText('Não foi possível consultar duplicatas.');
  test.respond('praxis_find_duplicates', { json: {} });
  await button.click();
  await test.waitText('Nenhuma possível duplicata encontrada.');
  assert.equal(await button.isEnabled(), true);
};

cases['entrance-motion'] = async test => {
  listAnswer(test);
  const gate = test.hold();
  test.respond('lifecycle', async () => {
    await gate.promise;
    return { json: { enabled: true } };
  });
  await test.open();
  await test.page.getByRole('heading', { name: 'Candidaturas', exact: true }).waitFor();
  assert.equal(await test.page.locator('[data-praxis-results]').evaluate(node => node.classList.contains('praxis-enter')), true);
  assert.equal(await test.page.locator('[href="/?view=applications"]').getAttribute('aria-current'), 'page');
  gate.resolve();
  await test.waitText('1 candidatura encontrada.');
  await test.page.waitForFunction(() => !document.querySelector('[data-praxis-results]').classList.contains('praxis-enter'));
};

cases['draft-full-navigation'] = async test => {
  await openNew(test, true);
  await identity(test);
  detailAnswer(test);
  test.respond('praxis_upsert_application', { json: { id: record.id } });
  await Promise.all([
    test.page.waitForNavigation(),
    test.button('Salvar rascunho').click(),
  ]);
  await test.waitText('Há versões ou eventos mais antigos disponíveis pela API.');
  assert.equal(new URL(test.page.url()).search, '?view=applications&app=case-detail');
  assert.equal(test.requests.filter(req => req.path === test.api + 'session').length, 2);
};

cases['answer-existing-current-version'] = async test => {
  detailAnswer(test);
  await test.open(detailPath);
  await test.button('Editar respostas').click();
  await test.field('Pergunta').selectOption(question.id);
  const answer = test.field('Nova versão da resposta');
  assert.equal(await answer.inputValue(), version.content);
  await answer.fill('Versão em verificação');
  await test.field('Texto enviado sem confirmação da versão exata').check();
  test.respond('praxis_save_application_answers', { status: 409, json: { error: 'revision_conflict' } });
  await writeCase(test, 'save_application_answers', 'Salvar versão',
    'A operação não foi concluída. Recarregue se o registro tiver mudado.');
  const { key, ...payload } = test.post('save_application_answers')[0];
  assert.match(key, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(payload, { id: record.id, revision: 19, answers: [{
    question_id: question.id, expected_version_id: version.id, content: 'Versão em verificação', state: 'unverified',
  }] });
};

cases['merge-full-navigation'] = async test => {
  detailAnswer(test);
  test.respond('praxis_find_duplicates', { json: { items: [
    { ...record, id: 'case-merge', reference_number: 109, evidence: 'job_identity', revision: 4 },
  ] } });
  test.respond('praxis_merge_duplicates', { json: { id: record.id } });
  await test.open(detailPath);
  await test.button('Mesclar duplicatas').click();
  test.confirm(true);
  await Promise.all([
    test.page.waitForNavigation(),
    test.button('Incorporar #109').click(),
  ]);
  await test.button('Editar respostas').waitFor();
  assert.equal(test.requests.filter(req => req.path === test.api + 'session').length, 2);
  assert.equal(test.post('merge_duplicates').length, 1);
};
