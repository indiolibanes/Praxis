import { lifecycle, field, button, feedback, submissionForm } from './praxis-editor.js';
import { messages, requestShare } from './share-http.js';
import { getVaultSession } from './vault-collections.js';
import { countUp, enter, settle } from './praxis-motion.js';
import { facts, money, row } from './praxis-format.js';
import { feed as opportunityFeed, integration as feedIntegration } from './praxis-opportunities.js';
import { handoff } from './praxis-handoff.js';
import { accounts } from './praxis-accounts.js';
import { resumeView } from './praxis-resume.js';

const results = document.querySelector('[data-praxis-results]');
const message = document.querySelector('[data-praxis-message]');
const mode = document.querySelector('[data-praxis-mode]');
const actions = document.querySelector('[data-praxis-actions]');
const api = '/api/praxis/v1/';
const params = new URLSearchParams(location.search);
const view = params.get('view') || 'overview';
const selected = params.get('app');
const labels = {
  discovered: 'Encontrada', evaluating: 'Em avaliação', preparing: 'Em preparação', submitted: 'Enviada',
  screening: 'Triagem', interview: 'Entrevista', technical_assessment: 'Avaliação técnica', offer: 'Proposta',
  rejected: 'Não aprovada', withdrawn: 'Retirada', hired: 'Contratação', closed_without_response: 'Encerrada sem resposta', archived: 'Arquivada',
};
const verification = {
  draft: 'Rascunho', reviewed: 'Última versão revisada', submitted_confirmed: 'Texto enviado confirmado',
  submitted_exact_text_unverified: 'Envio registrado, texto sem confirmação',
  recovered_summary: 'Síntese recuperada', unknown: 'Informação não confirmada',
};

function add(parent, tag, value, className) {
  const element = document.createElement(tag);
  if (value != null) element.textContent = value;
  if (className) element.className = className;
  parent.append(element);
  return element;
}
function link(parent, text, url) {
  const a = add(parent, 'a', text);
  a.href = url;
  return a;
}
function date(value) {
  return /^\d{4}-\d{2}-\d{2}/.test(value || '') ? value.slice(0, 10).split('-').reverse().join('/') : 'Data não informada';
}
function label(item) {
  return String(item.reference_number).padStart(3, '0') + ' · ' + item.role;
}
function original(parent, url) {
  try {
    const parsed = new URL(url);
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) {
      link(parent, 'Vaga original', parsed.href).rel = 'noreferrer';
    }
  } catch { /* Missing or invalid job link. */ }
}
function renderApplication(parent, item) {
  row(add(parent, 'article', null, 'praxis-item'), {
    href: '?view=applications&app=' + encodeURIComponent(item.id),
    company: item.company_name,
    title: item.role,
    text: item.company_name || 'Empresa não informada',
    meta: [[item.platform_name || 'Plataforma não informada', item.submitted_at ? 'enviada em ' + date(item.submitted_at) : 'sem data de envio', '#' + String(item.reference_number).padStart(3, '0')].join(' · ')],
    chip: labels[item.status] || 'Não informada',
    highlight: ['interview', 'offer', 'hired'].includes(item.status),
  });
}

async function detail(data) {
  const { item, questions, events, truncated, merged_records = [] } = data;
  link(results, '← Candidaturas', '?view=applications').className = 'praxis-back';
  add(results, 'h2', item.role, 'praxis-heading');
  document.title = item.role + ' · Praxis';
  facts(results, [
    ['Referência', '#' + String(item.reference_number).padStart(3, '0')],
    ['Empresa', item.company_name],
    ['Plataforma', item.platform_name],
    ['Situação', labels[item.status]],
    ['Enviada em', date(item.submitted_at)],
    ...(item.requested_salary != null ? [['Pretensão informada', money(item.requested_salary, item.currency)]] : []),
  ]);
  const bar = add(results, 'div', null, 'praxis-actions');
  original(bar, item.job_url);
  const exportLink = link(bar, 'Baixar Markdown para o Obsidian', api + 'applications/' + encodeURIComponent(item.id) + '/markdown');
  exportLink.setAttribute('download', '');
  link(bar, 'Consultar histórico', '#praxis-application-history');
  for (const action of bar.children) action.classList.add('praxis-button');
  for (const [title, value] of [['Descrição', item.job_description], ['Observações', item.notes], ['Apresentação profissional', item.professional_intro], ['Carta de apresentação', item.cover_letter], ['Competências', JSON.parse(item.selected_skills_json || '[]').join(' · ')], ['Evidências de envio', JSON.parse(item.submission_evidence_json || '[]').join(' · ')]]) {
    if (!value) continue;
    add(results, 'h3', title, 'praxis-subheading');
    add(results, 'p', value, 'praxis-answer');
  }
  add(results, 'h3', 'Perguntas e respostas', 'praxis-subheading');
  const editor = add(results, 'div');
  lifecycle().then(({enabled}) => { if (enabled) applicationEditor(editor, item, questions); }).catch(() => {});
  if (!questions.length) add(results, 'p', 'Nenhuma pergunta registrada.');
  for (const question of questions) {
    const row = add(results, 'article', null, 'praxis-entry');
    add(row, 'h4', question.question_text);
    add(row, 'p', verification[question.question_verification] || 'Redação original sem confirmação', 'control-hint');
    for (const version of question.versions) {
      const entry = add(row, 'details');
      if (version.id === question.submitted_version_id || version.id === question.current_version_id) entry.open = true;
      add(entry, 'summary', 'Versão ' + version.version_number + ' · ' + (verification[version.verification_status] || 'Informação não confirmada'));
      add(entry, 'p', version.content, 'praxis-answer');
      copyButton(entry, version.content, 'Copiar resposta');
    }
    if (!question.versions.length) add(row, 'p', 'Nenhuma resposta registrada.');
  }
  add(results, 'h3', 'Histórico', 'praxis-subheading').id = 'praxis-application-history';
  for (const record of merged_records) {
    const source = add(results, 'details');
    add(source, 'summary', 'Registro incorporado #' + String(record.reference_number).padStart(3,'0'));
    add(source, 'p', [record.company_name, record.role, date(record.submitted_at), record.notes].filter(Boolean).join(' · '));
    original(source, record.job_url);
  }
  if (events.length) {
    const timeline = add(results, 'ol', null, 'praxis-timeline');
    for (const event of events) add(timeline, 'li', date(event.event_at) + ' · ' + (labels[event.new_status] || 'Atualização'));
  } else add(results, 'p', 'Nenhum evento registrado.');
  if (truncated) add(results, 'p', 'Há versões ou eventos mais antigos disponíveis pela API.', 'control-hint');
}
function applicationEditor(parent, item, questions) {
  const record = button(parent, item.submitted_at || item.status === 'submitted' ? 'Completar registro de envio' : 'Candidatura enviada');
  const submission = add(parent, 'div');
  const open = draft => {
    if (submission.childElementCount && !confirm('Trocar de formulário e descartar os campos ainda não salvos?')) return;
    submission.replaceChildren();
    submissionForm(submission,{record:item,questions,draft});
  };
  record.addEventListener('click', () => open(false));
  if (item.status === 'preparing') button(parent, 'Editar rascunho').addEventListener('click', () => open(true));
  const edit = button(parent, 'Editar respostas');
  const merge = button(parent, 'Mesclar duplicatas');
  const panel = add(parent, 'div', null, 'praxis-form');
  const message = feedback(parent);
  function submit(label, tool, args, done = data => location.assign('?view=applications&app=' + encodeURIComponent(data.id))) {
    const control = button(panel, label);
    let previous, key;
    control.addEventListener('click', async () => {
      const values = args();
      if (!values) return;
      const fingerprint = JSON.stringify(values);
      if (fingerprint !== previous) { previous = fingerprint; key = crypto.randomUUID(); }
      control.disabled = true;
      try {
        const data = await lifecycle(tool, { key, ...values });
        if (data.error) message.textContent = 'A operação não foi concluída. Recarregue se o registro tiver mudado.';
        else done(data);
      } catch { message.textContent = 'Falha na comunicação. Tente novamente.'; }
      finally { control.disabled = false; }
    });
  }
  edit.addEventListener('click', () => {
    panel.replaceChildren();
    message.textContent = '';
    const selection = add(panel, 'select');
    selection.setAttribute('aria-label', 'Pergunta');
    add(selection, 'option', 'Nova pergunta').value = '';
    for (const q of questions) add(selection, 'option', q.question_text).value = q.id;
    const question = field(panel, 'Nova pergunta', 'text', '', 1000);
    const answer = field(panel, 'Nova versão da resposta', 'textarea', '', 20000);
    const unverified = field(panel, ' Texto enviado sem confirmação da versão exata', 'checkbox');
    selection.addEventListener('change', () => {
      const q = questions.find(value => value.id === selection.value);
      question.parentElement.hidden = Boolean(q);
      answer.value = q?.versions.find(v => v.id === q.current_version_id)?.content || '';
    });
    submit('Salvar versão', 'save_application_answers', () => {
      if (!answer.value.trim() || (!selection.value && !question.value.trim())) {
        message.textContent = 'Preencha a pergunta e a resposta.'; return null;
      }
      const q = questions.find(value => value.id === selection.value);
      return { id:item.id, revision:item.revision, answers:[{
        ...(q ? {question_id:q.id,expected_version_id:q.current_version_id ?? null} : {question:question.value}),
        content:answer.value, state:unverified.checked ? 'unverified' : 'draft',
      }] };
    });
    selection.focus();
  });
  merge.addEventListener('click', async () => {
    panel.replaceChildren();
    message.textContent = 'Buscando possíveis duplicatas…';
    try {
      const { items = [] } = await lifecycle('find_duplicates', {id:item.id});
      message.textContent = items.length ? 'Esta candidatura será mantida. Confira a vaga e a data antes de incorporar outro registro.' : 'Nenhuma possível duplicata encontrada.';
      for (const match of items) {
        add(panel, 'p', '#' + match.reference_number + ' · ' + match.company_name + ' · ' + match.role + ' · ' + date(match.submitted_at));
        original(panel, match.job_url);
        if (match.evidence !== 'job_identity') {
          add(panel, 'p', 'Empresa e cargo semelhantes. Falta confirmar a identidade da vaga.');
          continue;
        }
        submit('Incorporar #' + match.reference_number, 'merge_duplicates', () =>
          confirm('Incorporar a candidatura #' + match.reference_number + ' nesta candidatura?')
            ? {source_id:match.id,target_id:item.id,source_revision:match.revision,target_revision:item.revision,confirmed:true} : null);
      }
    } catch { message.textContent = 'Não foi possível consultar duplicatas.'; }
  });
}
// The feedback sits beside the button: the page message may be far off screen on a phone.
function copyButton(parent, content, label = 'Copiar texto') {
  const line = add(parent, 'div', null, 'praxis-actions');
  const copy = add(line, 'button', label, 'praxis-button');
  copy.type = 'button';
  const feedback = add(line, 'span', '', 'praxis-feedback');
  feedback.setAttribute('role', 'status');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(content); feedback.textContent = 'Texto copiado.'; }
    catch { feedback.textContent = 'Não foi possível copiar. Selecione o texto para copiá-lo.'; }
  });
}

async function records() {
  const items = [];
  let offset = 0;
  do {
    const page = await requestShare(api + 'applications?offset=' + offset);
    items.push(...page.items);
    offset = page.next;
  } while (offset && offset < 1000);
  return items;
}
function filterControls(items) {
  const controls = add(results, 'div', null, 'praxis-filters');
  const searchLabel = add(controls, 'label', 'Buscar');
  const search = add(searchLabel, 'input');
  search.type = 'search'; search.placeholder = 'Cargo ou empresa';
  const platformLabel = add(controls, 'label', 'Plataforma');
  const platform = add(platformLabel, 'select');
  add(platform, 'option', 'Todas').value = '';
  const names = [...new Set(items.map(item => item.platform_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const name of names) add(platform, 'option', name).value = name;
  const statusLabel = add(controls, 'label', 'Situação');
  const status = add(statusLabel, 'select');
  add(status, 'option', 'Todas').value = '';
  for (const [key, text] of Object.entries(labels)) add(status, 'option', text).value = key;
  const count = add(results, 'p', '', 'praxis-count');
  count.setAttribute('role', 'status');
  const content = add(results, 'div', null, 'praxis-list');
  const fold = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const render = () => {
    const query = fold(search.value.trim());
    content.replaceChildren();
    const matches = items.filter(item => (!status.value || item.status === status.value)
      && (!platform.value || item.platform_name === platform.value)
      && fold([item.role, item.company_name, item.platform_name].join(' ')).includes(query));
    for (const item of matches) renderApplication(content, item);
    count.textContent = matches.length ? matches.length + (matches.length === 1 ? ' candidatura encontrada.' : ' candidaturas encontradas.') : 'Nenhuma candidatura encontrada.';
  };
  search.addEventListener('input', render);
  platform.addEventListener('change', render);
  status.addEventListener('change', render);
  render();
}
async function listApplications(items) {
  add(results, 'h2', 'Candidaturas', 'praxis-heading');
  const {enabled} = await lifecycle().catch(() => ({enabled:false}));
  if (enabled) {
    const controls = add(results,'div',null,'praxis-actions');
    const submitted = button(controls,'Registrar candidatura enviada');
    const draft = button(controls,'Criar rascunho');
    const editor = add(results,'div');
    const open = mode => {
      if (editor.childElementCount && !confirm('Trocar de formulário e descartar os campos ainda não salvos?')) return;
      editor.replaceChildren();
      submissionForm(editor,{draft:mode});
    };
    submitted.addEventListener('click',() => open(false));
    draft.addEventListener('click',() => open(true));
  }
  filterControls(items);
}
function overview(items) {
  const active = new Set(['submitted','screening','interview','technical_assessment','offer']);
  const headline = link(results, '', '?view=applications');
  headline.className = 'praxis-balance';
  add(headline, 'span', 'Processos ativos', 'praxis-balance__title');
  add(headline, 'strong', items.filter(a => active.has(a.status)).length, 'praxis-balance__value');
  add(headline, 'span', 'de ' + items.length + (items.length === 1 ? ' candidatura registrada' : ' candidaturas registradas'), 'praxis-balance__hint');
  const metrics = add(results, 'dl', null, 'praxis-metrics praxis-metrics--three');
  for (const [term, value] of [
    ['Entrevistas', items.filter(a => a.status === 'interview').length],
    ['Propostas', items.filter(a => a.status === 'offer').length],
    ['Plataformas', new Set(items.map(a => a.platform_name).filter(Boolean)).size],
  ]) {
    const metric = add(metrics, 'div', null, 'praxis-metric');
    add(metric, 'dt', term);
    add(metric, 'dd', value);
  }
  add(results, 'h2', 'Candidaturas recentes', 'praxis-subheading');
  const list = add(results, 'div', null, 'praxis-list');
  for (const item of items.slice(0, 6)) renderApplication(list, item);
  if (!items.length) add(results, 'p', 'Nenhuma candidatura disponível.');
  const more = add(results, 'div', null, 'praxis-actions');
  link(more, 'Ver todas as candidaturas', '?view=applications').className = 'praxis-button praxis-button--primary';
  link(more, 'Histórico de candidaturas', '?view=history').className = 'praxis-button';
  link(more, 'Abrir com o Gemini', '?view=handoff').className = 'praxis-button';
}

async function knowledge() {
  add(results, 'h2', 'Banco de respostas', 'praxis-heading');
  const form = add(results, 'form', null, 'praxis-search');
  const query = add(add(form, 'label', 'Buscar no banco de respostas '), 'input');
  query.type = 'search'; query.maxLength = 200; query.name = 'q'; query.value = params.get('q') || '';
  const hiddenView = add(form, 'input');
  hiddenView.type = 'hidden'; hiddenView.name = 'view'; hiddenView.value = 'knowledge';
  add(form, 'button', 'Buscar', 'praxis-button praxis-button--primary').type = 'submit';
  const { items } = await requestShare(api + 'knowledge?q=' + encodeURIComponent(query.value));
  if (!items.length) add(results, 'p', 'Nenhuma entrada encontrada.');
  for (const item of items) {
    const row = add(results, 'article', null, 'praxis-entry');
    add(row, 'h3', item.title);
    add(row, 'p', item.content, 'praxis-answer');
    copyButton(row, item.content);
    const history = add(row, 'details');
    add(history, 'summary', 'Versões e referências');
    history.addEventListener('toggle', async () => {
      if (!history.open || history.dataset.loaded) return;
      history.dataset.loaded = 'true';
      try {
        const base = api + 'knowledge/' + encodeURIComponent(item.id);
        const [versions, refs] = await Promise.all([requestShare(base + '/versions'), requestShare(base + '/references')]);
        for (const tag of [...refs.tags, ...refs.categories]) add(history, 'p', tag.name);
        for (const answer of refs.answers) link(add(history, 'p'), 'Candidatura relacionada', '?view=applications&app=' + encodeURIComponent(answer.application_id));
        for (const version of versions.items) add(history, 'p', 'Versão ' + version.version_number + ' · ' + version.content, 'praxis-answer');
      } catch (error) { add(history, 'p', messages[error.code] || messages.network); }
    });
  }
}
async function history() {
  add(results, 'h2', 'Histórico de candidaturas', 'praxis-heading');
  const items = await records();
  const histories = await Promise.all(items.slice(0, 10).map(async item => ({
    item, events: (await requestShare(api + 'applications/' + encodeURIComponent(item.id) + '/events')).items,
  })));
  const events = histories.flatMap(({item, events}) => events.map(event => ({item, event})))
    .sort((a, b) => b.event.event_at.localeCompare(a.event.event_at));
  if (items.length > 10) add(results, 'p', 'Atividade das 10 candidaturas com numeração mais recente.', 'control-hint');
  if (!events.length) return add(results, 'p', 'Nenhuma atividade registrada.');
  const timeline = add(results, 'ol', null, 'praxis-timeline');
  for (const {item, event} of events) {
    const row = add(timeline, 'li');
    add(row, 'span', date(event.event_at) + ' · ' + (labels[event.new_status] || 'Atualização'));
    link(row, label(item), '?view=applications&app=' + encodeURIComponent(item.id));
  }
}
function roadmap() {
  add(results, 'h3', 'O que vem por aí', 'praxis-subheading');
  const list = add(results, 'ul', null, 'praxis-roadmap');
  for (const [title, text] of [
    ['Abrir com o Gemini', 'Disponível: pacote único com arquivos e pedido, sem segredos.'],
    ['Correio', 'Leitura do histórico completo, respostas ligadas às candidaturas e rascunhos.'],
    ['Perfil e currículos', 'Um perfil-mestre que gera currículos e cartas por trilha, em português, inglês e italiano.'],
    ['Radar de vagas', 'Vagas criativas de software, design, animação, QA, escrita e roteiro, com nota de aderência.'],
    ['Burocracia', 'Documentos, prazos, conversões de arquivo e cadastros preenchidos.'],
    ['Recreio', 'Conquistas, pequenas animações e microjogos para desestressar, com modo sério para desligar.'],
  ]) {
    const item = add(list, 'li');
    add(item, 'strong', title);
    item.append(text);
  }
}
async function load() {
  enter(results);
  for (const element of document.querySelectorAll('[data-praxis-nav] a')) {
    const target = new URL(element.href).searchParams.get('view') || 'overview';
    // History has no tab of its own; it belongs to the applications.
    if (target === view) element.setAttribute('aria-current', selected ? 'location' : 'page');
    else if (view === 'history' && target === 'applications') element.setAttribute('aria-current', 'location');
    else continue;
    if (view !== 'overview') document.title = element.textContent.trim() + ' · Praxis';
  }
  const needsRecords = view === 'overview' || (view === 'applications' && !selected);
  const dataRequest = needsRecords ? records() : view === 'applications' && selected
    ? requestShare(api + 'applications/' + encodeURIComponent(selected)) : Promise.resolve(null);
  const [session, data] = await Promise.all([getVaultSession(), dataRequest]);
  if (!session.roles.praxis) throw { code: 'collection_denied' };
  mode.textContent = session.readOnly ? 'Sessão autenticada · somente leitura' : 'Sessão autenticada · ambiente de teste';
  // Standalone shell only: show who is signed in, linking to the account page.
  const pill = document.querySelector('[data-praxis-account]');
  if (pill && session.account?.email) {
    pill.querySelector('[data-praxis-account-initial]').textContent = session.account.email.slice(0, 1).toUpperCase();
    pill.querySelector('[data-praxis-account-label]').textContent = 'Minha conta';
    pill.title = session.account.email;
    if (view === 'accounts') pill.setAttribute('aria-current', 'page');
    pill.hidden = false;
  }
  message.textContent = '';
  if (view === 'applications' && selected) return detail(data);
  if (view === 'applications') return listApplications(data);
  if (view === 'opportunities') return opportunityFeed(results,message);
  if (view === 'knowledge') return knowledge();
  if (view === 'history') return history();
  if (view === 'handoff') return handoff(results);
  if (view === 'resume') return resumeView(results);
  if (view === 'accounts') { document.title = 'Minha conta · Praxis'; return accounts(results); }
  if (view === 'mail') {
    add(results, 'h2', 'Correio', 'praxis-heading');
    add(results, 'p', 'A Praxis vai ler as caixas de e-mail profissionais, ligar respostas de recrutadores às candidaturas e preparar rascunhos de resposta e de follow-up.');
    add(results, 'p', 'Nada será enviado sem a sua aprovação. A leitura ainda está em preparação.', 'control-hint');
    roadmap();
    return;
  }
  if (view === 'documents') {
    add(results, 'h2', 'Documentos', 'praxis-heading');
    add(results, 'p', 'Espaço previsto para currículos por trilha, cartas, certidões e prazos de renovação, com lembretes antes de vencer.');
    add(results, 'p', 'O envio e a consulta de arquivos ainda estão em preparação.', 'control-hint');
    link(add(results, 'div', null, 'praxis-actions'), 'Abrir candidaturas', '?view=applications').className = 'praxis-button';
    roadmap();
    return;
  }
  if (view === 'integrations') {
    add(results, 'h2', 'Integrações', 'praxis-heading');
    add(results, 'p', 'Área prevista para conectar assistentes e levar seus registros ao Obsidian.');
    add(results, 'p', 'Abra uma candidatura e escolha “Baixar Markdown para o Obsidian”. Use o plugin Praxis em um chat com a conexão autorizada para consultar ou gravar no mesmo banco.', 'control-hint');
    const shortcuts = add(results, 'div', null, 'praxis-actions');
    link(shortcuts, 'Banco de respostas', '?view=knowledge').className = 'praxis-button';
    link(shortcuts, 'Histórico de candidaturas', '?view=history').className = 'praxis-button';
    await feedIntegration(results);
    if (session.roles.praxis === 'owner') link(add(results, 'div', null, 'praxis-actions'), 'Diagnóstico da Praxis', api + 'diagnostics').className = 'praxis-button';
    return;
  }
  return overview(data);
}
load().then(() => { countUp(results); settle(results); }).catch((error) => {
  results.classList.remove('praxis-enter');
  message.textContent = messages[error.code] || messages.network;
  actions.hidden = false;
});
