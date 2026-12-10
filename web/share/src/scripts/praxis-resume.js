// "Currículo": the person's career data as something to look at, not a form to
// dread. An overview with progress, a timeline and a competence map, then one tab
// per section. Praxis suggests text from what is already saved; the person decides.
import { button, feedback, field } from './praxis-editor.js';
import { personalProfile } from './praxis-profile.js';
import { buildPackage, destinations } from './praxis-handoff-core.js';
import {
  actionVerbs, completeness, experienceMonths, periodLabel, resumeOutline, reviewText, skillAreas, skillCatalog,
  suggestDescription, suggestHeadline, suggestSkills, suggestSummary, suggestTargetRoles, yearsLabel,
} from './praxis-resume-assist.js';

const api = '/api/praxis/v1/';
const svgNS = 'http://www.w3.org/2000/svg';

const options = {
  work_mode: [['', 'Não informar'], ['remote', 'Remoto'], ['hybrid', 'Híbrido'], ['onsite', 'Presencial']],
  kind: [['employment', 'Emprego'], ['freelance', 'Freelance'], ['internship', 'Estágio'], ['project', 'Projeto'], ['volunteer', 'Voluntariado']],
  level: [['fundamental', 'Ensino fundamental'], ['medio', 'Ensino médio'], ['tecnico', 'Curso técnico'], ['graduacao', 'Graduação'],
    ['pos', 'Pós-graduação'], ['mestrado', 'Mestrado'], ['doutorado', 'Doutorado'], ['outro', 'Outro']],
  status: [['completed', 'Concluído'], ['in_progress', 'Em andamento'], ['paused', 'Trancado']],
  language: [['basic', 'Básico'], ['intermediate', 'Intermediário'], ['advanced', 'Avançado'], ['fluent', 'Fluente'], ['native', 'Nativo']],
  work_modes: [['remote', 'Remoto'], ['hybrid', 'Híbrido'], ['onsite', 'Presencial']],
  schedules: [['full_time', 'Tempo integral'], ['part_time', 'Meio período'], ['freelance', 'Freelance ou PJ'], ['internship', 'Estágio'], ['temporary', 'Temporário']],
  shifts: [['morning', 'Manhã'], ['afternoon', 'Tarde'], ['evening', 'Noite'], ['night', 'Madrugada'], ['flexible', 'Flexível']],
  available_from: [['immediate', 'Imediata'], ['15_days', 'Em 15 dias'], ['30_days', 'Em 30 dias'], ['60_days', 'Em 60 dias'], ['negotiable', 'A combinar']],
};
const states = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO'];
const skillLevels = ['Básico', 'Intermediário', 'Avançado', 'Referência'];
const tabs = [
  ['visao', 'Visão geral'], ['dados', 'Dados pessoais'], ['resumo', 'Resumo'], ['experiencias', 'Experiências'],
  ['formacao', 'Formação'], ['cursos', 'Cursos'], ['competencias', 'Competências'], ['preferencias', 'Vagas que busco'],
];
const failures = {
  invalid_input: 'Confira os campos: datas no formato AAAA-MM, término depois do início, links começando com https:// e níveis válidos.',
  resume_conflict: 'O currículo foi alterado em outra sessão. Suas mudanças continuam na tela; recarregue a página para ver a versão salva.',
  account_required: 'Sua conta não está ativa para editar o currículo.',
  not_found: 'O currículo está disponível no endereço próprio da Praxis.',
};

async function call(path, method = 'GET', body) {
  const response = await fetch(api + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'manual',
    headers: { Accept: method === 'GET' && path.endsWith('markdown') ? 'text/markdown' : 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (path.endsWith('markdown')) {
    if (!response.ok) throw { code: 'operation_failed' };
    return response.text();
  }
  let data = {};
  try { data = await response.json(); } catch { /* handled below */ }
  if (!response.ok) throw { code: data.error || (response.status === 404 ? 'not_found' : 'operation_failed') };
  return data;
}

function add(parent, tag, text, className) {
  const element = document.createElement(tag);
  if (text != null && text !== '') element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function svg(parent, tag, attributes) {
  const element = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  parent.append(element);
  return element;
}

function select(parent, label, choices, value) {
  const wrap = add(parent, 'label');
  wrap.append(label);
  const input = add(wrap, 'select');
  for (const [key, text] of choices) {
    const option = add(input, 'option', text);
    option.value = key;
  }
  input.value = value ?? choices[0][0];
  return input;
}

function monthField(parent, label, value) {
  const input = field(parent, label, 'month', value ?? '');
  input.placeholder = 'AAAA-MM';
  input.pattern = '\\d{4}-\\d{2}';
  return input;
}

const newId = prefix => prefix + '-' + Math.random().toString(36).slice(2, 10);
const clone = value => JSON.parse(JSON.stringify(value));

function ring(parent, percent, label) {
  const box = add(parent, 'div', null, 'praxis-ring');
  const graphic = svg(box, 'svg', { viewBox: '0 0 120 120', width: '120', height: '120', 'aria-hidden': 'true' });
  svg(graphic, 'circle', { cx: '60', cy: '60', r: '52', class: 'praxis-ring__track' });
  const circumference = 2 * Math.PI * 52;
  svg(graphic, 'circle', {
    cx: '60', cy: '60', r: '52', class: 'praxis-ring__value',
    'stroke-dasharray': `${(circumference * percent / 100).toFixed(1)} ${circumference.toFixed(1)}`, transform: 'rotate(-90 60 60)',
  });
  const value = add(box, 'p', null, 'praxis-ring__label');
  add(value, 'strong', percent + '%');
  add(value, 'span', label);
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', label + ': ' + percent + '%');
  return box;
}

/** Text chips with an input to add more; returns nothing, edits `values` in place. */
function chipEditor(parent, label, values, { placeholder = '', max = 20, length = 80, suggestions = [], onChange = () => {} } = {}) {
  const wrap = add(parent, 'div', null, 'praxis-chip-editor');
  const title = add(wrap, 'p', label, 'praxis-chip-editor__label');
  const list = add(wrap, 'ul', null, 'praxis-chip-list');
  list.setAttribute('aria-label', label);
  const row = add(wrap, 'div', null, 'praxis-chip-editor__add');
  const input = add(row, 'input');
  input.type = 'text';
  input.maxLength = length;
  input.placeholder = placeholder;
  input.setAttribute('aria-label', 'Adicionar a ' + label.toLowerCase());
  const plus = button(row, 'Adicionar');
  const hints = add(wrap, 'div', null, 'praxis-chip-suggestions');
  title.id = newId('chips');
  const draw = () => {
    list.replaceChildren();
    values.forEach((value, index) => {
      const item = add(list, 'li', null, 'praxis-chip praxis-chip--removable');
      add(item, 'span', value);
      const remove = add(item, 'button', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remover ' + value);
      remove.addEventListener('click', () => { values.splice(index, 1); draw(); onChange(); });
    });
    hints.replaceChildren();
    const open = suggestions.filter(value => !values.some(item => item.toLowerCase() === value.toLowerCase()));
    if (open.length) add(hints, 'span', 'Sugestões:', 'control-hint');
    for (const value of open) {
      const chip = add(hints, 'button', '+ ' + value, 'praxis-chip praxis-chip--suggestion');
      chip.type = 'button';
      chip.addEventListener('click', () => { if (values.length < max) { values.push(value); draw(); onChange(); } });
    }
    plus.disabled = values.length >= max;
  };
  const commit = () => {
    const value = input.value.trim();
    if (!value || values.length >= max || values.some(item => item.toLowerCase() === value.toLowerCase())) return;
    values.push(value);
    input.value = '';
    draw();
    onChange();
  };
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } });
  plus.addEventListener('click', commit);
  draw();
}

function toggleGroup(parent, legend, choices, values, onChange, className = '') {
  const set = add(parent, 'fieldset', null, 'praxis-toggle-group ' + className);
  add(set, 'legend', legend);
  for (const [key, label] of choices) {
    const item = add(set, 'label', null, 'praxis-toggle');
    const input = add(item, 'input');
    input.type = 'checkbox';
    input.checked = values.includes(key);
    add(item, 'span', label);
    input.addEventListener('change', () => {
      const index = values.indexOf(key);
      if (input.checked && index < 0) values.push(key);
      if (!input.checked && index >= 0) values.splice(index, 1);
      onChange();
    });
  }
  return set;
}

function tips(parent, list) {
  const box = add(parent, 'ul', null, 'praxis-tips');
  box.setAttribute('aria-live', 'polite');
  const draw = items => {
    box.replaceChildren();
    for (const item of items) add(box, 'li', item);
    box.hidden = !items.length;
  };
  draw(list);
  return draw;
}

function itemControls(parent, list, index, redraw, markDirty) {
  const controls = add(parent, 'div', null, 'praxis-actions praxis-item-controls');
  const up = button(controls, '↑ Subir');
  const down = button(controls, '↓ Descer');
  const remove = button(controls, 'Remover');
  up.disabled = index === 0;
  down.disabled = index === list.length - 1;
  up.addEventListener('click', () => { [list[index - 1], list[index]] = [list[index], list[index - 1]]; markDirty(); redraw(); });
  down.addEventListener('click', () => { [list[index + 1], list[index]] = [list[index], list[index + 1]]; markDirty(); redraw(); });
  remove.addEventListener('click', () => {
    if (!confirm('Remover este item do currículo? Ele só some de vez quando você salvar.')) return;
    list.splice(index, 1); markDirty(); redraw();
  });
}

function bind(input, target, key, markDirty, transform = value => value) {
  input.addEventListener('input', () => { target[key] = transform(input.value); markDirty(); });
  input.addEventListener('change', () => { target[key] = transform(input.value); markDirty(); });
}

const number = value => value === '' ? null : Number(value);

export async function resumeView(results) {
  add(results, 'h2', 'Currículo', 'praxis-heading');
  const status = add(results, 'p', 'Carregando seu currículo…', 'control-hint');
  let loaded, details = {}, hasPhoto = false;
  try {
    [loaded] = await Promise.all([
      call('me/resume'),
      call('me/profile').then(profile => { details = profile.details ?? {}; }).catch(() => {}),
      call('me/photo').then(photo => { hasPhoto = Boolean(photo.photo); }).catch(() => {}),
    ]);
  } catch (error) {
    status.textContent = failures[error.code] || 'Não foi possível carregar o currículo. Recarregue a página para tentar de novo.';
    return;
  }
  status.remove();
  let revision = loaded.revision;
  const draft = clone(loaded.resume);
  let dirty = false;
  let photo = '';
  try { photo = hasPhoto ? (await call('me/photo')).photo : ''; } catch { /* the initial is enough */ }

  const summary = add(results, 'section', null, 'praxis-resume-hero');
  const tabBar = add(results, 'div', null, 'praxis-tabs');
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', 'Seções do currículo');
  const panel = add(results, 'section', null, 'praxis-resume-panel');
  panel.setAttribute('role', 'tabpanel');
  panel.tabIndex = -1;
  const bar = add(results, 'div', null, 'praxis-savebar');
  const save = button(bar, 'Salvar currículo');
  save.classList.add('praxis-button--primary');
  const saveStatus = feedback(bar);
  const extras = add(results, 'div', null, 'praxis-savebar__extras');
  const download = button(extras, 'Baixar Markdown');
  const print = button(extras, 'Imprimir ou salvar PDF');
  const gemini = button(extras, 'Revisar com o Gemini');
  const printArea = add(document.body, 'article', null, 'praxis-print');
  printArea.setAttribute('aria-hidden', 'true');

  const markDirty = () => {
    dirty = true;
    saveStatus.textContent = 'Alterações ainda não salvas.';
    drawSummary();
  };
  window.addEventListener('beforeunload', event => { if (dirty) event.preventDefault(); });

  let current = new URLSearchParams(location.search).get('secao');
  if (!tabs.some(([key]) => key === current)) current = 'visao';
  const tabButtons = new Map();
  for (const [key, label] of tabs) {
    const tab = add(tabBar, 'button', label, 'praxis-tab');
    tab.type = 'button';
    tab.id = 'praxis-tab-' + key;
    tab.setAttribute('role', 'tab');
    tab.addEventListener('click', () => open(key, true));
    tab.addEventListener('keydown', event => {
      const keys = tabs.map(([name]) => name);
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = keys[(keys.indexOf(key) + step + keys.length) % keys.length];
      open(next, true);
      tabButtons.get(next).focus();
    });
    tabButtons.set(key, tab);
  }

  async function refreshProfile() {
    try { details = (await call('me/profile')).details ?? {}; } catch { /* keep the last copy */ }
    try { photo = (await call('me/photo')).photo ?? ''; hasPhoto = Boolean(photo); } catch { /* keep */ }
    drawSummary();
  }

  function open(key, user = false) {
    const leaving = current;
    current = key;
    for (const [name, tab] of tabButtons) {
      tab.setAttribute('aria-selected', String(name === key));
      tab.tabIndex = name === key ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', 'praxis-tab-' + key);
    const url = new URL(location.href);
    url.searchParams.set('secao', key);
    history.replaceState(null, '', url);
    panel.replaceChildren();
    ({ visao: drawOverview, dados: drawPersonal, resumo: drawSummaryTab, experiencias: drawExperiences, formacao: drawEducation,
      cursos: drawCourses, competencias: drawSkills, preferencias: drawPreferences })[key]();
    if (leaving === 'dados' && key !== 'dados') void refreshProfile();
    if (user) panel.focus({ preventScroll: true });
  }

  function drawSummary() {
    summary.replaceChildren();
    const months = experienceMonths(draft);
    const person = add(summary, 'div', null, 'praxis-resume-person');
    if (photo) {
      const image = add(person, 'img', null, 'praxis-profile-avatar');
      image.src = 'data:image/jpeg;base64,' + photo;
      image.alt = '';
    } else {
      add(person, 'span', (details.preferred_name || details.name || '?').slice(0, 1).toUpperCase(), 'praxis-resume-initial').setAttribute('aria-hidden', 'true');
    }
    const who = add(person, 'div');
    add(who, 'p', details.preferred_name || details.name || 'Seu nome aparece aqui', 'praxis-resume-name');
    add(who, 'p', draft.headline || details.profession || 'Escreva um título profissional na aba Resumo', 'praxis-resume-headline');
    const place = [details.city, details.region].filter(Boolean).join(' · ');
    if (place) add(who, 'p', place, 'control-hint');
    const progress = completeness(draft, details, hasPhoto);
    const meter = add(summary, 'div', null, 'praxis-resume-progress');
    ring(meter, progress.percent, 'Currículo completo');
    const next = add(meter, 'div', null, 'praxis-resume-next');
    if (progress.missing.length) {
      add(next, 'p', 'Próximos passos', 'praxis-resume-next__title');
      const list = add(next, 'ul');
      for (const step of progress.missing.slice(0, 4)) {
        const item = add(list, 'li');
        const go = add(item, 'button', step.label, 'praxis-link-button');
        go.type = 'button';
        go.addEventListener('click', () => open(step.tab, true));
      }
    } else {
      add(next, 'p', 'Tudo preenchido. A Praxis já tem o que precisa para procurar vagas para você.', 'praxis-resume-next__title');
    }
    const metrics = add(summary, 'dl', null, 'praxis-resume-metrics');
    for (const [label, value] of [
      ['Experiência', yearsLabel(months) || '—'],
      ['Competências', String(draft.skills.length)],
      ['Cursos', draft.courses.length ? draft.courses.length + (draft.courses.some(item => item.hours) ? ' · ' + draft.courses.reduce((sum, item) => sum + (item.hours || 0), 0) + ' h' : '') : '0'],
      ['Idiomas', String(draft.languages.length)],
    ]) {
      const box = add(metrics, 'div');
      add(box, 'dt', label);
      add(box, 'dd', value);
    }
  }

  function suggestionCard(parent) {
    const found = suggestSkills(draft, details);
    const roles = suggestTargetRoles(draft, details);
    if (!found.length && !roles.length) return;
    const card = add(parent, 'aside', null, 'praxis-suggest');
    add(card, 'h3', 'A Praxis encontrou nos seus textos', 'praxis-suggest__title');
    if (found.length) {
      add(card, 'p', 'Competências que você citou e ainda não estão na lista:', 'control-hint');
      const list = add(card, 'div', null, 'praxis-chip-suggestions');
      for (const skill of found.slice(0, 8)) {
        const chip = add(list, 'button', '+ ' + skill.name, 'praxis-chip praxis-chip--suggestion');
        chip.type = 'button';
        chip.title = 'Aparece em: ' + skill.sources.join('; ');
        chip.addEventListener('click', () => {
          if (draft.skills.length >= 50) return;
          draft.skills.push({ name: skill.name, level: 2 });
          markDirty();
          open(current);
        });
      }
    }
    if (roles.length) {
      add(card, 'p', 'Cargos que combinam com o seu histórico:', 'control-hint');
      const list = add(card, 'div', null, 'praxis-chip-suggestions');
      for (const role of roles) {
        const chip = add(list, 'button', '+ ' + role, 'praxis-chip praxis-chip--suggestion');
        chip.type = 'button';
        chip.addEventListener('click', () => {
          if (draft.target_roles.length >= 10) return;
          draft.target_roles.push(role);
          markDirty();
          open(current);
        });
      }
    }
  }

  function drawOverview() {
    suggestionCard(panel);
    const grid = add(panel, 'div', null, 'praxis-resume-grid');
    const line = add(grid, 'section', null, 'praxis-resume-card');
    add(line, 'h3', 'Linha do tempo', 'praxis-subheading');
    const events = [
      ...draft.experiences.map(item => ({ ...item, type: 'Experiência', name: item.title, place: item.organization })),
      ...draft.education.map(item => ({ ...item, type: 'Formação', name: item.degree, place: item.institution, current: item.status === 'in_progress' })),
    ].sort((a, b) => Number(b.current) - Number(a.current) || (b.start ?? '').localeCompare(a.start ?? ''));
    if (!events.length) add(line, 'p', 'Adicione experiências e formação para ver sua trajetória aqui.', 'control-hint');
    const list = add(line, 'ol', null, 'praxis-journey');
    for (const event of events.slice(0, 12)) {
      const item = add(list, 'li', null, 'praxis-journey__item' + (event.current ? ' is-current' : '') + (event.type === 'Formação' ? ' is-study' : ''));
      add(item, 'span', event.type + (event.current ? ' · atual' : ''), 'praxis-journey__type');
      add(item, 'strong', event.name);
      const meta = [event.place, event.start || event.end ? periodLabel(event) : ''].filter(Boolean).join(' · ');
      if (meta) add(item, 'span', meta, 'praxis-journey__meta');
    }
    const map = add(grid, 'section', null, 'praxis-resume-card');
    add(map, 'h3', 'Mapa de competências', 'praxis-subheading');
    const areas = skillAreas(draft);
    if (!areas.length) add(map, 'p', 'Cadastre competências para ver em que áreas você é mais forte.', 'control-hint');
    else {
      const stack = add(map, 'div', null, 'praxis-area-bar');
      stack.setAttribute('role', 'img');
      stack.setAttribute('aria-label', areas.map(area => area.label + ' ' + Math.round(area.share * 100) + '%').join(', '));
      areas.forEach((area, index) => {
        const part = add(stack, 'span', null, 'praxis-area-bar__part praxis-area-' + (index % 6));
        part.style.flexGrow = String(area.weight);
      });
      const legend = add(map, 'ul', null, 'praxis-area-legend');
      areas.forEach((area, index) => {
        const item = add(legend, 'li');
        add(item, 'span', null, 'praxis-area-dot praxis-area-' + (index % 6));
        item.append(area.label + ' · ' + Math.round(area.share * 100) + '%');
      });
      const top = add(map, 'ul', null, 'praxis-skill-bars');
      for (const skill of [...draft.skills].sort((a, b) => b.level - a.level).slice(0, 8)) {
        const item = add(top, 'li');
        add(item, 'span', skill.name);
        const meter = add(item, 'span', null, 'praxis-skill-meter');
        meter.setAttribute('role', 'img');
        meter.setAttribute('aria-label', skillLevels[skill.level - 1]);
        for (let step = 1; step <= 4; step++) add(meter, 'span', null, step <= skill.level ? 'is-on' : '');
      }
    }
    const wish = add(grid, 'section', null, 'praxis-resume-card praxis-resume-card--wide');
    add(wish, 'h3', 'O que a Praxis vai procurar', 'praxis-subheading');
    add(wish, 'p', searchSentence());
    const edit = button(wish, 'Ajustar preferências');
    edit.addEventListener('click', () => open('preferencias', true));
  }

  function searchSentence() {
    const prefs = draft.preferences;
    const pick = (list, key) => list.map(value => options[key].find(([name]) => name === value)?.[1].toLowerCase()).filter(Boolean);
    const roles = draft.target_roles.length ? draft.target_roles.join(', ') : 'cargos ligados às suas experiências';
    const modes = pick(prefs.work_modes, 'work_modes');
    const where = [...prefs.cities, ...prefs.states];
    const parts = ['Vagas de ' + roles];
    if (modes.length) parts.push('em regime ' + modes.join(' ou '));
    if (where.length) parts.push((modes.length === 1 && modes[0] === 'remoto' ? 'com preferência por ' : 'em ') + where.join(', '));
    if (prefs.work_modes.includes('remote') && prefs.remote_anywhere) parts.push('e remotas de qualquer lugar');
    const schedule = pick(prefs.schedules, 'schedules');
    if (schedule.length) parts.push('· ' + schedule.join(', '));
    const shifts = pick(prefs.shifts, 'shifts');
    if (shifts.length) parts.push('· turnos: ' + shifts.join(', '));
    parts.push('· início: ' + options.available_from.find(([key]) => key === prefs.available_from)[1].toLowerCase());
    return parts.join(' ') + '.';
  }

  function drawPersonal() {
    add(panel, 'p', 'Estes dados ficam na sua conta. O e-mail de contato pode ser diferente do e-mail com que você entra na Praxis.', 'control-hint');
    personalProfile(panel, call);
  }

  function drawSummaryTab() {
    const form = add(panel, 'div', null, 'praxis-form');
    const headline = field(form, 'Título profissional', 'text', draft.headline, 140);
    const headlineHint = add(form, 'div', null, 'praxis-inline-suggest');
    const drawHeadlineHint = () => {
      headlineHint.replaceChildren();
      const suggestion = suggestHeadline(draft, details);
      if (!suggestion || suggestion === draft.headline) return;
      add(headlineHint, 'span', 'Sugestão: ' + suggestion, 'control-hint');
      const use = button(headlineHint, 'Usar');
      use.addEventListener('click', () => { headline.value = draft.headline = suggestion; markDirty(); drawHeadlineHint(); });
    };
    bind(headline, draft, 'headline', () => { markDirty(); drawHeadlineHint(); });
    drawHeadlineHint();
    const text = field(form, 'Resumo profissional', 'textarea', draft.summary, 2400);
    text.rows = 6;
    const counter = add(form, 'p', null, 'control-hint');
    const drawTips = tips(form, reviewText(draft.summary, 'summary'));
    const count = () => { counter.textContent = (draft.summary.trim() ? draft.summary.trim().split(/\s+/).length : 0) + ' palavras · ideal entre 40 e 80'; };
    count();
    text.addEventListener('input', () => { draft.summary = text.value; markDirty(); count(); drawTips(reviewText(draft.summary, 'summary')); });
    const actions = add(form, 'div', null, 'praxis-actions');
    const draftButton = button(actions, 'Montar rascunho com meus dados');
    draftButton.addEventListener('click', () => {
      const suggestion = suggestSummary(draft, details, experienceMonths(draft));
      if (!suggestion) { drawTips(['Preencha cargos desejados, experiências ou competências para a Praxis montar um rascunho.']); return; }
      if (draft.summary.trim() && !confirm('Substituir o resumo atual pelo rascunho? Você pode editar depois.')) return;
      text.value = draft.summary = suggestion;
      markDirty(); count(); drawTips(reviewText(draft.summary, 'summary'));
    });
    chipEditor(panel, 'Cargos que você procura', draft.target_roles, {
      placeholder: 'Ex.: Redator técnico', max: 10, suggestions: suggestTargetRoles(draft, details), onChange: markDirty,
    });
  }

  function drawExperiences() {
    add(panel, 'p', 'Comece pela mais recente. Use tópicos com verbos de ação e números: a Praxis avisa o que pode melhorar.', 'control-hint');
    const list = add(panel, 'div', null, 'praxis-entries');
    draft.experiences.forEach((item, index) => {
      const card = add(list, 'details', null, 'praxis-entry-card');
      card.open = !item.title || draft.experiences.length === 1;
      const head = add(card, 'summary');
      add(head, 'strong', item.title || 'Nova experiência');
      add(head, 'span', [item.organization, periodLabel(item)].filter(Boolean).join(' · '), 'control-hint');
      const form = add(card, 'div', null, 'praxis-entry-grid');
      bind(field(form, 'Cargo *', 'text', item.title, 140), item, 'title', markDirty);
      bind(field(form, 'Empresa ou cliente', 'text', item.organization, 140), item, 'organization', markDirty);
      bind(field(form, 'Local', 'text', item.location, 100), item, 'location', markDirty);
      bind(select(form, 'Modalidade', options.work_mode, item.work_mode ?? ''), item, 'work_mode', markDirty, value => value || null);
      bind(select(form, 'Tipo', options.kind, item.kind), item, 'kind', markDirty);
      bind(monthField(form, 'Início', item.start), item, 'start', markDirty, value => value || null);
      const end = monthField(form, 'Término', item.end);
      end.disabled = item.current;
      bind(end, item, 'end', markDirty, value => value || null);
      const nowLabel = add(form, 'label', null, 'praxis-check');
      const now = add(nowLabel, 'input');
      now.type = 'checkbox';
      now.checked = item.current;
      nowLabel.append('Trabalho aqui atualmente');
      now.addEventListener('change', () => { item.current = now.checked; end.disabled = now.checked; if (now.checked) { item.end = null; end.value = ''; } markDirty(); });
      const description = field(form, 'O que você fez e conquistou', 'textarea', item.description, 2000);
      description.rows = 5;
      description.parentElement.classList.add('praxis-profile-wide');
      const drawTips = tips(form, item.description ? reviewText(item.description) : []);
      form.lastElementChild.classList.add('praxis-profile-wide');
      description.addEventListener('input', () => { item.description = description.value; markDirty(); drawTips(reviewText(item.description)); });
      const helper = add(form, 'div', null, 'praxis-actions praxis-profile-wide');
      const scaffold = button(helper, 'Inserir modelo de tópicos');
      scaffold.addEventListener('click', () => {
        const text = suggestDescription(item);
        description.value = item.description = item.description ? item.description.replace(/\s*$/, '\n') + text : text;
        markDirty(); drawTips(reviewText(item.description));
        description.focus();
      });
      add(form, 'p', 'Verbos que funcionam bem: ' + actionVerbs.join(', ') + '.', 'control-hint praxis-profile-wide');
      const skills = add(form, 'div', null, 'praxis-profile-wide');
      chipEditor(skills, 'Competências usadas', item.skills, {
        placeholder: 'Ex.: Markdown', max: 15, onChange: markDirty,
        suggestions: suggestSkills({ ...draft, experiences: [item], education: [], courses: [], target_roles: [], summary: '', skills: [] }, {})
          .map(skill => skill.name).filter(name => !item.skills.includes(name)).slice(0, 6),
      });
      itemControls(card, draft.experiences, index, () => open('experiencias'), markDirty);
    });
    const addOne = button(panel, '+ Adicionar experiência');
    addOne.classList.add('praxis-button--primary');
    addOne.disabled = draft.experiences.length >= 30;
    addOne.addEventListener('click', () => {
      draft.experiences.unshift({ id: newId('exp'), title: '', organization: '', location: '', work_mode: null, kind: 'employment',
        start: null, end: null, current: false, description: '', skills: [] });
      markDirty();
      open('experiencias');
      panel.querySelector('.praxis-entry-card input')?.focus();
    });
  }

  function drawEducation() {
    const list = add(panel, 'div', null, 'praxis-entries');
    draft.education.forEach((item, index) => {
      const card = add(list, 'details', null, 'praxis-entry-card');
      card.open = !item.degree;
      const head = add(card, 'summary');
      add(head, 'strong', item.degree || 'Nova formação');
      add(head, 'span', [item.institution, options.status.find(([key]) => key === item.status)?.[1]].filter(Boolean).join(' · '), 'control-hint');
      const form = add(card, 'div', null, 'praxis-entry-grid');
      bind(field(form, 'Curso *', 'text', item.degree, 140), item, 'degree', markDirty);
      bind(field(form, 'Instituição', 'text', item.institution, 140), item, 'institution', markDirty);
      bind(field(form, 'Área', 'text', item.field, 140), item, 'field', markDirty);
      bind(select(form, 'Nível', options.level, item.level), item, 'level', markDirty);
      bind(select(form, 'Situação', options.status, item.status), item, 'status', markDirty);
      bind(monthField(form, 'Início', item.start), item, 'start', markDirty, value => value || null);
      bind(monthField(form, 'Conclusão (ou previsão)', item.end), item, 'end', markDirty, value => value || null);
      itemControls(card, draft.education, index, () => open('formacao'), markDirty);
    });
    const addOne = button(panel, '+ Adicionar formação');
    addOne.classList.add('praxis-button--primary');
    addOne.disabled = draft.education.length >= 15;
    addOne.addEventListener('click', () => {
      draft.education.unshift({ id: newId('edu'), degree: '', institution: '', field: '', level: 'graduacao', status: 'completed', start: null, end: null });
      markDirty();
      open('formacao');
      panel.querySelector('.praxis-entry-card input')?.focus();
    });
  }

  function drawCourses() {
    add(panel, 'p', 'Cursos livres, certificações e bootcamps. A carga horária soma no seu painel.', 'control-hint');
    const list = add(panel, 'div', null, 'praxis-entries');
    draft.courses.forEach((item, index) => {
      const card = add(list, 'details', null, 'praxis-entry-card');
      card.open = !item.name;
      const head = add(card, 'summary');
      add(head, 'strong', item.name || 'Novo curso');
      add(head, 'span', [item.provider, item.hours ? item.hours + ' h' : '', item.year ?? ''].filter(Boolean).join(' · '), 'control-hint');
      const form = add(card, 'div', null, 'praxis-entry-grid');
      bind(field(form, 'Nome do curso *', 'text', item.name, 160), item, 'name', markDirty);
      bind(field(form, 'Instituição ou plataforma', 'text', item.provider, 140), item, 'provider', markDirty);
      const hours = field(form, 'Carga horária (horas)', 'number', item.hours ?? '');
      Object.assign(hours, { min: '0', max: '10000', step: '1' });
      bind(hours, item, 'hours', markDirty, number);
      const year = field(form, 'Ano de conclusão', 'number', item.year ?? '');
      Object.assign(year, { min: '1950', max: '2100', step: '1' });
      bind(year, item, 'year', markDirty, number);
      const url = field(form, 'Link do certificado (https://)', 'url', item.url ?? '', 500);
      bind(url, item, 'url', markDirty, value => value.trim() || null);
      itemControls(card, draft.courses, index, () => open('cursos'), markDirty);
    });
    const addOne = button(panel, '+ Adicionar curso');
    addOne.classList.add('praxis-button--primary');
    addOne.disabled = draft.courses.length >= 40;
    addOne.addEventListener('click', () => {
      draft.courses.unshift({ id: newId('course'), name: '', provider: '', hours: null, year: null, url: null });
      markDirty();
      open('cursos');
      panel.querySelector('.praxis-entry-card input')?.focus();
    });
  }

  function drawSkills() {
    suggestionCard(panel);
    add(panel, 'h3', 'Competências', 'praxis-subheading');
    add(panel, 'p', 'Marque o nível com honestidade: Básico, Intermediário, Avançado ou Referência (você ensina outras pessoas).', 'control-hint');
    const list = add(panel, 'ul', null, 'praxis-skill-editor');
    draft.skills.forEach((skill, index) => {
      const item = add(list, 'li');
      add(item, 'span', skill.name, 'praxis-skill-editor__name');
      const levels = add(item, 'div', null, 'praxis-level');
      levels.setAttribute('role', 'radiogroup');
      levels.setAttribute('aria-label', 'Nível em ' + skill.name);
      skillLevels.forEach((label, step) => {
        const option = add(levels, 'button', null, 'praxis-level__step' + (step < skill.level ? ' is-on' : ''));
        option.type = 'button';
        option.setAttribute('role', 'radio');
        option.setAttribute('aria-checked', String(step + 1 === skill.level));
        option.setAttribute('aria-label', label);
        option.title = label;
        option.addEventListener('click', () => {
          skill.level = step + 1;
          markDirty();
          open('competencias');
          panel.querySelectorAll('.praxis-skill-editor > li')[index]?.querySelectorAll('.praxis-level__step')[step]?.focus();
        });
      });
      add(item, 'span', skillLevels[skill.level - 1], 'praxis-level__label');
      const remove = button(item, '×');
      remove.setAttribute('aria-label', 'Remover ' + skill.name);
      remove.addEventListener('click', () => { draft.skills.splice(index, 1); markDirty(); open('competencias'); });
    });
    const row = add(panel, 'div', null, 'praxis-chip-editor__add');
    const input = add(row, 'input');
    input.type = 'text';
    input.maxLength = 80;
    input.placeholder = 'Nova competência, ex.: Figma';
    input.setAttribute('aria-label', 'Nova competência');
    input.setAttribute('list', 'praxis-skill-catalog');
    const catalog = add(row, 'datalist');
    catalog.id = 'praxis-skill-catalog';
    for (const name of [...new Set(skillCatalog.map(([, label]) => label))]) add(catalog, 'option').value = name;
    const plus = button(row, 'Adicionar');
    const commit = () => {
      const name = input.value.trim();
      if (!name || draft.skills.length >= 50 || draft.skills.some(skill => skill.name.toLowerCase() === name.toLowerCase())) return;
      draft.skills.push({ name, level: 2 });
      markDirty();
      open('competencias');
      panel.querySelector('.praxis-chip-editor__add input')?.focus();
    };
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } });
    plus.addEventListener('click', commit);

    add(panel, 'h3', 'Idiomas', 'praxis-subheading');
    const languages = add(panel, 'div', null, 'praxis-entries');
    draft.languages.forEach((language, index) => {
      const item = add(languages, 'div', null, 'praxis-language');
      bind(field(item, 'Idioma', 'text', language.name, 60), language, 'name', markDirty);
      bind(select(item, 'Nível', options.language, language.level), language, 'level', markDirty);
      const remove = button(item, 'Remover');
      remove.addEventListener('click', () => { draft.languages.splice(index, 1); markDirty(); open('competencias'); });
    });
    const addLanguage = button(panel, '+ Adicionar idioma');
    addLanguage.disabled = draft.languages.length >= 15;
    addLanguage.addEventListener('click', () => { draft.languages.push({ name: '', level: 'intermediate' }); markDirty(); open('competencias'); });
  }

  function drawPreferences() {
    const prefs = draft.preferences;
    const sentence = add(panel, 'p', searchSentence(), 'praxis-search-sentence');
    sentence.setAttribute('aria-live', 'polite');
    const update = () => { markDirty(); sentence.textContent = searchSentence(); };
    toggleGroup(panel, 'Modalidade', options.work_modes, prefs.work_modes, update, 'praxis-toggle-group--big');
    toggleGroup(panel, 'Horário e contrato', options.schedules, prefs.schedules, update);
    toggleGroup(panel, 'Turnos disponíveis', options.shifts, prefs.shifts, update);
    const when = select(panel, 'Disponibilidade para começar', options.available_from, prefs.available_from);
    when.addEventListener('change', () => { prefs.available_from = when.value; update(); });
    toggleGroup(panel, 'Estados (para vagas presenciais e híbridas)', states.map(uf => [uf, uf]), prefs.states, update, 'praxis-toggle-group--states');
    chipEditor(panel, 'Cidades', prefs.cities, {
      placeholder: 'Ex.: Campo Grande', max: 20, length: 100, onChange: update,
      suggestions: details.city ? [details.city] : [],
    });
    for (const [key, label] of [['remote_anywhere', 'Aceito vagas remotas de qualquer lugar do Brasil ou do exterior'], ['relocate', 'Aceito mudar de cidade']]) {
      const wrap = add(panel, 'label', null, 'praxis-check');
      const input = add(wrap, 'input');
      input.type = 'checkbox';
      input.checked = prefs[key];
      wrap.append(label);
      input.addEventListener('change', () => { prefs[key] = input.checked; update(); });
    }
    add(panel, 'p', 'A Praxis usa estas preferências para ordenar as oportunidades pelo que combina com você. Nada é enviado a empresas.', 'control-hint');
  }

  function cleanDraft() {
    const copy = clone(draft);
    copy.languages = copy.languages.filter(item => item.name.trim());
    copy.experiences = copy.experiences.filter(item => item.title.trim() || item.organization.trim() || item.description.trim());
    copy.education = copy.education.filter(item => item.degree.trim() || item.institution.trim());
    copy.courses = copy.courses.filter(item => item.name.trim() || item.provider.trim());
    return copy;
  }

  save.addEventListener('click', async () => {
    const payload = cleanDraft();
    const missing = payload.experiences.find(item => !item.title.trim()) ? 'Toda experiência precisa de um cargo.'
      : payload.education.find(item => !item.degree.trim()) ? 'Toda formação precisa do nome do curso.'
      : payload.courses.find(item => !item.name.trim()) ? 'Todo curso precisa de um nome.' : '';
    if (missing) { saveStatus.textContent = missing; return; }
    save.disabled = true;
    saveStatus.textContent = 'Salvando…';
    try {
      const saved = await call('me/resume', 'PUT', { revision, resume: payload });
      revision = saved.revision;
      Object.assign(draft, clone(saved.resume));
      dirty = false;
      saveStatus.textContent = 'Currículo salvo.';
      drawSummary();
      open(current);
    } catch (error) {
      saveStatus.textContent = failures[error.code] || 'Não foi possível salvar. Suas alterações continuam na tela.';
    } finally {
      save.disabled = false;
    }
  });

  download.addEventListener('click', async () => {
    if (dirty) { saveStatus.textContent = 'Salve antes de baixar, para o arquivo sair com as últimas alterações.'; return; }
    try {
      const text = await call('me/resume/markdown');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
      link.download = 'praxis-curriculo.md';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch { saveStatus.textContent = 'Não foi possível gerar o arquivo. Tente novamente.'; }
  });

  print.addEventListener('click', () => {
    printArea.replaceChildren();
    const name = details.preferred_name || details.name;
    if (name) add(printArea, 'h1', name);
    const headline = draft.headline || details.profession;
    if (headline) add(printArea, 'p', headline, 'praxis-print__headline');
    const contact = [details.contact_email, details.phone, [details.city, details.region].filter(Boolean).join(' · '), details.linkedin_url, details.portfolio_url].filter(Boolean);
    if (contact.length) add(printArea, 'p', contact.join(' · '), 'praxis-print__contact');
    const section = title => add(printArea, 'h2', title);
    const summaryText = draft.summary || details.introduction;
    if (summaryText) { section('Resumo'); add(printArea, 'p', summaryText); }
    if (draft.experiences.length) {
      section('Experiência');
      for (const item of draft.experiences) {
        add(printArea, 'h3', item.title);
        const meta = [item.organization, item.location, periodLabel(item)].filter(Boolean).join(' · ');
        if (meta) add(printArea, 'p', meta, 'praxis-print__meta');
        if (item.description) add(printArea, 'p', item.description, 'praxis-print__text');
      }
    }
    if (draft.education.length) {
      section('Formação');
      const list = add(printArea, 'ul');
      for (const item of draft.education) add(list, 'li', [item.degree + (item.field ? ' em ' + item.field : ''), item.institution, periodLabel(item)].filter(Boolean).join(' · '));
    }
    if (draft.courses.length) {
      section('Cursos complementares');
      const list = add(printArea, 'ul');
      for (const item of draft.courses) add(list, 'li', [item.name, item.provider, item.hours ? item.hours + ' h' : '', item.year ?? ''].filter(Boolean).join(' · '));
    }
    if (draft.skills.length) { section('Competências'); add(printArea, 'p', [...draft.skills].sort((a, b) => b.level - a.level).map(skill => skill.name).join(' · ')); }
    if (draft.languages.length) {
      section('Idiomas');
      add(printArea, 'p', draft.languages.map(item => item.name + ' (' + options.language.find(([key]) => key === item.level)[1].toLowerCase() + ')').join(' · '));
    }
    window.print();
  });

  gemini.addEventListener('click', () => {
    // Synchronous on click: the clipboard write and the new tab both need the gesture.
    const { text } = buildPackage({
      request: 'Revise o meu currículo abaixo em português do Brasil. Para cada experiência, sugira tópicos mais claros começando por verbos de ação e com resultados mensuráveis, sem inventar fatos. Aponte competências que faltam para os cargos desejados e diga o que eu deveria cortar. Não reescreva dados pessoais.',
      files: [{ name: 'curriculo.md', text: resumeOutline(cleanDraft()) }],
    });
    const copying = navigator.clipboard.writeText(text);
    const tab = window.open(destinations.gemini.url, '_blank', 'noopener');
    copying.then(
      () => { saveStatus.textContent = 'Currículo copiado sem nome, contatos nem endereço. Cole no Gemini' + (tab ? ', na aba que abriu.' : '.'); },
      () => { saveStatus.textContent = 'Não foi possível copiar. Use “Abrir com o Gemini” no menu para levar o currículo baixado.'; },
    );
  });

  drawSummary();
  open(current);
}
