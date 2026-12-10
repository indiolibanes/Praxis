import { getVaultSession } from './session.js';
import { messages, requestPraxis } from './http.js';
import { stateNames } from '../../src/brazilian-states.mjs';

const root = document.querySelector('[data-praxis-results]');
const status = document.querySelector('[data-praxis-message]');
const api = '/api/praxis-radar/v1/';
const types = {clt:'CLT', pj:'PJ', gig:'Bicos e serviços avulsos'};
const unavailable = 'O Radar Pessoal está indisponível no momento.';
const sourceStates = {complete:'Conferida', partial:'Consulta parcial', failed:'Falha de consulta', running:'Conferindo', pending:'Aguardando primeira consulta'};

function add(parent, tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

function anchor(parent, text, href) {
  const link = add(parent, 'a', text);
  link.href = href;
  link.rel = 'noreferrer';
  return link;
}

function input(parent, name, value, options = {}) {
  const label = add(parent, 'label', name);
  label.className = 'radar-input';
  const control = add(label, 'input');
  Object.assign(control, { type:'text', value, ...options });
  return control;
}

function choose(parent, title, options, values) {
  const group = add(parent, 'fieldset');
  add(group, 'legend', title);
  const controls = Object.entries(options).map(([value, label]) => {
    const wrapper = add(group, 'label');
    const control = add(wrapper, 'input');
    Object.assign(control, { type:'checkbox', value, checked:values.includes(value) });
    wrapper.append(' ' + label);
    return control;
  });
  return {
    get:() => controls.filter(control => control.checked).map(control => control.value),
    set:values => { for (const control of controls) control.checked = values.includes(control.value); },
  };
}

function action(parent, label, run) {
  const button = add(parent, 'button', label);
  button.type = 'button';
  button.className = 'praxis-button';
  if (run) button.addEventListener('click', run);
  return button;
}

function formatDate(value, timezone) {
  return new Intl.DateTimeFormat('pt-BR', {timeZone:timezone, dateStyle:'short', timeStyle:'short'}).format(new Date(value));
}

const split = value => value.split(',').map(item => item.trim()).filter(Boolean);
function explain(error) {
  const labels = {
    radar_file_size:'O currículo deve ter até 5 MB.',
    radar_invalid:'Confira os campos preenchidos ou o formato do arquivo.',
    radar_conflict:'O perfil mudou em outra aba. Recarregue a página antes de salvar.',
  };
  return labels[error.code] || messages[error.code] || unavailable;
}

function renderJobs(parent, data) {
  parent.replaceChildren();
  const {profile, items, total, sources, counts, marketplacePending, careersConfigured} = data;
  add(parent, 'h3', 'Oportunidades');
  const summary = !profile.revision ? 'Salve a busca para ver oportunidades.'
    : total ? total + (total === 1 ? ' oportunidade encontrada' : ' oportunidades encontradas')
    : !counts.complete ? 'A consulta de hoje ainda está pendente ou incompleta.'
    : counts.pending || counts.failed || counts.partial ? 'Nenhum resultado nos dados conferidos. A consulta de algumas fontes está incompleta.'
    : 'Nenhuma oportunidade para os filtros selecionados.';
  add(parent, 'p', summary);
  if (total > items.length) add(parent, 'p', 'Mostrando as primeiras ' + items.length + '. Ajuste os filtros para restringir a busca.');
  const details = add(parent, 'details');
  add(details, 'summary', 'Fontes e última consulta');
  add(details, 'p', 'O PNCP reúne contratações de serviços elétricos. Vagas de emprego dependem das páginas de carreira e dos parceiros configurados.');
  const sourceList = add(details, 'ul');
  for (const source of sources) {
    add(sourceList, 'li', [source.label, sourceStates[source.state],
      source.checked_at && formatDate(source.checked_at,profile.timezone)].filter(Boolean).join(' · '));
  }
  if (!careersConfigured) add(sourceList, 'li', 'Páginas de carreira · Coleta aguardando configuração');
  for (const name of marketplacePending) add(sourceList, 'li', name + ' · Integração pendente');
  anchor(details, 'Buscar no Indeed', 'https://br.indeed.com/');
  details.append(' · ');
  anchor(details, 'Buscar no InfoJobs', 'https://www.infojobs.com.br/');
  details.append(' · ');
  anchor(details, 'Abrir Contrata+Brasil', 'https://contratamaisbrasil.sistema.gov.br/oportunidades/');
  for (const item of items) {
    const card = add(parent, 'article');
    card.className = 'praxis-item radar-job';
    add(card, 'h4', item.title);
    add(card, 'p', [item.company, [item.city, item.uf].filter(Boolean).join(' / '),
      types[item.contract] || 'Vínculo a confirmar', item.source].join(' · '));
    add(card, 'p', item.description);
    if (item.compensation) add(card, 'p', item.compensation);
    if (item.eligibility) add(card, 'p', item.eligibility);
    if (item.ends_on) add(card, 'p', 'Prazo: ' + item.ends_on.split('-').reverse().join('/'));
    else if (item.ends_at) add(card, 'p', 'Prazo: ' + formatDate(item.ends_at, profile.timezone));
    add(card, 'p', 'Correspondência: ' + [item.reason, ...item.skills].join(' · '));
    if (item.published_at) add(card, 'p', 'Publicada em ' + (item.published_at.length === 10
      ? item.published_at.split('-').reverse().join('/') : formatDate(item.published_at, profile.timezone)));
    add(card, 'p', 'Conferida em ' + formatDate(item.verified_at, profile.timezone));
    anchor(card, 'Abrir anúncio original', item.url);
  }
}

function render(data, email) {
  let profile = data.profile;
  root.replaceChildren();
  root.classList.add('praxis-radar');
  add(root, 'h2', 'Radar Pessoal').className = 'praxis-heading';
  const resumeArea = add(root, 'section');
  add(resumeArea, 'h3', 'Currículo');
  const resume = input(resumeArea, 'PDF ou DOCX, até 5 MB', '', {type:'file',accept:'.pdf,.docx'});
  const fileInfo = add(resumeArea, 'div');
  const feedback = add(root, 'p');
  feedback.setAttribute('role', 'status');
  const form = add(root, 'form');
  add(form, 'h3', 'Minha busca');
  const roles = input(form, 'Cargos, separados por vírgula', profile.roles.join(', '), {required:true,maxLength:810});
  const states = choose(form, 'Onde buscar', Object.fromEntries(Object.entries(stateNames).map(([uf, name]) =>
    [uf, uf + ' · ' + name])), profile.states);
  const cities = input(form, 'Cidades, se quiser limitar a busca', profile.cities.join(', '), {maxLength:1620});
  const contracts = choose(form, 'Tipo de trabalho', types, profile.contracts);
  const skills = input(form, 'Competências para priorizar, separadas por vírgula', profile.skills.join(', '), {maxLength:1620});
  const defaults = data.resumeDefaults;
  if (defaults && Object.values(defaults).some(values => values.length)) {
    action(form, 'Usar dados do currículo', () => {
      if (defaults.roles.length) roles.value = defaults.roles.join(', ');
      if (defaults.states.length) states.set(defaults.states);
      if (defaults.states.length || defaults.cities.length) cities.value = defaults.cities.join(', ');
      if (defaults.skills.length) skills.value = defaults.skills.join(', ');
      feedback.textContent = 'Dados do currículo preenchidos. Confira os filtros e salve a busca.';
    });
  }
  const notify = input(form, 'Receber resumo diário em ' + email, '', {type:'checkbox', checked:profile.email});
  const hour = input(form, 'Hora do resumo', profile.hour, {type:'number', min:7, max:22, required:true});
  const timezoneLabel = add(form, 'label', 'Fuso horário');
  timezoneLabel.className = 'radar-input';
  const timezone = add(timezoneLabel, 'select');
  add(timezone, 'option', 'Mato Grosso do Sul').value = 'America/Campo_Grande';
  add(timezone, 'option', 'São Paulo').value = 'America/Sao_Paulo';
  add(timezone, 'option', 'Manaus').value = 'America/Manaus';
  add(timezone, 'option', 'Rio Branco').value = 'America/Rio_Branco';
  add(timezone, 'option', 'Fernando de Noronha').value = 'America/Noronha';
  timezone.value = profile.timezone;
  const save = action(form, 'Salvar busca e alertas');
  save.type = 'submit';
  const jobs = add(root, 'section');
  renderJobs(jobs, data);

  function showFile(file) {
    fileInfo.replaceChildren();
    if (!file) return;
    anchor(fileInfo, 'Baixar ' + file.name, api + 'resume');
    fileInfo.append(' ');
    action(fileInfo, 'Remover currículo', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await requestPraxis(api + 'resume', {method:'DELETE'});
        resume.value = '';
        showFile(null);
        feedback.textContent = 'Currículo removido.';
      } catch (error) { feedback.textContent = explain(error); }
      finally { button.disabled = false; }
    });
  }

  const upload = action(resumeArea, 'Salvar currículo', async () => {
    const file = resume.files[0];
    if (!file) { feedback.textContent = 'Selecione um currículo.'; return; }
    if (file.size > 5 * 1024 * 1024) { feedback.textContent = explain({code:'radar_file_size'}); return; }
    const extension = /\.(pdf|docx)$/i.exec(file.name)?.[1].toLowerCase();
    if (!extension) { feedback.textContent = 'Selecione um arquivo PDF ou DOCX.'; return; }
    const type = extension === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    upload.disabled = true;
    resume.disabled = true;
    try {
      const {resume: stored} = await requestPraxis(api + 'resume', {method:'PUT', body:file,
        headers:{'Content-Type':type, 'X-Praxis-Filename':encodeURIComponent(file.name)}});
      showFile(stored);
      feedback.textContent = 'Currículo salvo. Você pode informar as competências abaixo.';
      try {
        const {resumeSkills} = await import('./radar-resume.js');
        const suggestions = await resumeSkills(file);
        if (suggestions.length) {
          const panel = add(fileInfo, 'p', 'Encontramos no currículo: ' + suggestions.join(', ') + '. ');
          action(panel, 'Usar sugestões', event => {
            skills.value = [...new Set([...split(skills.value), ...suggestions])].slice(0, 20).join(', ');
            event.currentTarget.disabled = true;
            feedback.textContent = 'Revise as competências abaixo e salve a busca.';
          });
          feedback.textContent = 'Currículo salvo. Confira as sugestões extraídas.';
        }
      } catch { /* Scanned and protected files still support manual profile entry. */ }
    } catch (error) { feedback.textContent = explain(error); }
    finally { upload.disabled = false; resume.disabled = false; }
  });
  showFile(data.resume);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!split(roles.value).length || !states.get().length || !contracts.get().length) {
      feedback.textContent = 'Informe um cargo, um estado e um tipo de trabalho.';
      return;
    }
    save.disabled = true;
    try {
      const values = {roles:split(roles.value), states:states.get(), cities:split(cities.value), contracts:contracts.get(),
        skills:split(skills.value), email:notify.checked, hour:Number(hour.value), timezone:timezone.value, revision:profile.revision};
      ({profile} = await requestPraxis(api + 'profile', {method:'PUT', body:JSON.stringify(values),
        headers:{'Content-Type':'application/json'}}));
      feedback.textContent = profile.email ? 'Busca salva. Resumo diário ativado.' : 'Busca salva. Resumo diário pausado.';
      try { renderJobs(jobs, await requestPraxis(api + 'profile')); }
      catch { add(jobs,'p','Recarregue a página para ver os resultados com os novos filtros.'); }
    } catch (error) { feedback.textContent = explain(error); }
    finally { save.disabled = false; }
  });
}

try {
  const session = await getVaultSession();
  if (!session.personalRadar) {
    status.textContent = 'O Radar Pessoal ainda não está habilitado para sua conta.';
    anchor(root, 'Voltar para a Praxis', '/');
  } else {
    document.title = 'Radar Pessoal · Praxis';
    document.querySelector('[data-praxis-radar]').setAttribute('aria-current','page');
    render(await requestPraxis(api + 'profile'), session.account.email);
    status.textContent = '';
  }
} catch (error) {
  status.textContent = explain(error);
}
