const endpoint = '/api/praxis/v1/lifecycle';
const suggestionEndpoint = '/api/praxis/v1/draft-suggestion';
export async function lifecycle(tool, args) {
  const request = { credentials:'same-origin', headers:{Accept:'application/json'} };
  if (tool) {
    request.method = 'POST';
    request.headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify({tool:'praxis_' + tool, arguments:args});
  }
  const response = await fetch(endpoint, request);
  const data = await response.json();
  if (!response.ok && !data.error) throw new Error('Request failed');
  return data;
}

export function field(parent, label, type, value = '', maxLength = 0) {
  const item = document.createElement('label');
  item.append(label);
  const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
  if (type === 'textarea') input.rows = 3;
  else input.type = type;
  if (maxLength) input.maxLength = maxLength;
  input.value = value;
  item.append(input);
  parent.append(item);
  return input;
}

export function button(parent, label) {
  const item = document.createElement('button');
  item.textContent = label;
  item.type = 'button';
  item.className = 'praxis-button';
  parent.append(item);
  return item;
}

export function feedback(parent) {
  const item = document.createElement('p');
  item.className = 'praxis-feedback';
  item.setAttribute('role', 'status');
  parent.append(item);
  return item;
}

async function attachDraftSuggestion(parent, role, intro, skills) {
  try {
    const response = await fetch(suggestionEndpoint, {credentials:'same-origin'});
    if (!response.ok) return;
    const { enabled, ai } = await response.json();
    if (!enabled || !parent.isConnected) return;
    const suggest = button(parent, 'Sugerir com dados salvos');
    if (ai) {
      const notice = document.createElement('p');
      notice.className = 'control-hint';
      notice.textContent = 'Se o seu perfil estiver vazio, a IA da Cloudflare pode comparar o cargo com apresentações e competências de candidaturas anteriores.';
      parent.append(notice);
    }
    const message = feedback(parent);
    const preview = document.createElement('div');
    parent.append(preview);
    suggest.addEventListener('click', async () => {
      const job = role().trim();
      if (!job) { message.textContent = 'Informe o cargo para pedir uma sugestão.'; return; }
      suggest.disabled = true;
      preview.replaceChildren();
      message.textContent = 'Consultando seu perfil e histórico…';
      try {
        const result = await fetch(suggestionEndpoint, {
          method:'POST', credentials:'same-origin', headers:{ 'Content-Type':'application/json' },
          body:JSON.stringify({ role:job }),
        });
        if (!result.ok) throw new Error('Suggestion failed');
        const { suggestion, method } = await result.json();
        if (job !== role().trim()) {
          message.textContent = 'O cargo mudou. Peça uma sugestão para o cargo atual.';
          return;
        }
        if (!suggestion) {
          message.textContent = method === 'ai'
            ? 'A IA não encontrou dados salvos relevantes para esta vaga.'
            : 'Ainda não há dados profissionais para reaproveitar. Você pode preencher Meu perfil na sua conta.';
          return;
        }
        message.textContent = method === 'profile' ? 'Sugestão com os dados do seu perfil. Revise para esta vaga.'
          : method === 'ai' ? 'A IA selecionou estes dados. Confira se ainda estão atualizados.'
            : 'Encontrei dados salvos. Confira se são relevantes para esta vaga.';
        const source = document.createElement('a');
        source.href = method === 'profile' ? '?view=accounts' : '?view=applications&app=' + encodeURIComponent(suggestion.source.id);
        source.target = '_blank';
        source.rel = 'noopener';
        source.textContent = method === 'profile' ? 'Origem: meu perfil' : 'Origem: candidatura #' + suggestion.source.reference;
        preview.append(source);
        const values = [[intro, suggestion.introduction], [skills, suggestion.skills.join('\n')]];
        for (const [, value] of values.filter(([, value]) => value)) {
          const text = document.createElement('p');
          text.className = 'praxis-answer';
          text.textContent = value;
          preview.append(text);
        }
        const apply = button(preview, 'Preencher campos vazios');
        apply.addEventListener('click', () => {
          if (job !== role().trim()) {
            message.textContent = 'O cargo mudou. Peça uma sugestão para o cargo atual.';
            preview.replaceChildren();
            return;
          }
          const available = values.filter(([field, value]) => value && !field.value.trim());
          for (const [field, value] of available) field.value = value;
          message.textContent = available.length
            ? 'Revise os dados preenchidos e salve o rascunho quando estiver pronto.'
            : 'Os campos disponíveis para esta sugestão já estão preenchidos.';
          if (available.length) available[0][0].focus();
        });
      } catch {
        message.textContent = 'Não foi possível buscar uma sugestão. Você pode preencher o rascunho manualmente.';
      } finally { suggest.disabled = false; }
    });
  } catch {
    // The editor remains usable when suggestions are unavailable.
  }
}

export function submissionForm(parent, { opportunity, record, questions = [], draft = false } = {}) {
  if (parent.querySelector('[data-praxis-submission]')) return;
  const panel = document.createElement('div');
  panel.className = 'praxis-form';
  panel.dataset.praxisSubmission = '';
  parent.append(panel);
  const identity = !opportunity && !record ? {
    company:field(panel, 'Empresa', 'text', '', 300),
    role:field(panel, 'Cargo', 'text', '', 300),
    platform:field(panel, 'Plataforma (opcional)', 'text', '', 300),
    job_url:field(panel, 'Link original da vaga (opcional)', 'url', '', 4096),
  } : null;
  const date = draft ? null : field(panel, 'Data de envio (opcional)', 'date', record?.submitted_at ?? '');
  const suggestion = draft ? document.createElement('div') : null;
  if (suggestion) panel.append(suggestion);
  const intro = field(panel, 'Apresentação profissional (opcional)', 'textarea', draft ? record?.professional_intro ?? '' : '', 20000);
  const letter = field(panel, 'Carta de apresentação (opcional)', 'textarea', draft ? record?.cover_letter ?? '' : '', 20000);
  const evidence = field(panel, 'Evidência do envio (opcional)', 'text', '', 1500);
  const salary = field(panel, 'Pretensão salarial (opcional)', 'number');
  salary.min = '0'; salary.max = '1000000000'; salary.step = '0.01';
  const currency = field(panel, 'Moeda (ex.: BRL)', 'text', '', 3);
  const period = field(panel, 'Periodicidade (ex.: mensal)', 'text', '', 40);
  const savedSkills = draft && record ? JSON.parse(record.selected_skills_json || '[]') : [];
  const skills = field(panel, 'Competências (uma por linha)', 'textarea', Array.isArray(savedSkills) ? savedSkills.join('\n') : '', 3200);
  if (suggestion) void attachDraftSuggestion(suggestion, () => opportunity?.role ?? record?.role ?? identity.role.value, intro, skills);
  const answers = [];
  const pickQuestion = row => {
    const previous = row.selection.value;
    row.selection.replaceChildren(new Option('Nova pergunta',''), ...questions.map(q => new Option(q.question_text,q.id)));
    row.selection.value = previous;
    row.selection.parentElement.hidden = !questions.length;
  };
  const add = button(panel, 'Adicionar pergunta e resposta');
  add.addEventListener('click', () => {
    const group = document.createElement('div');
    panel.insertBefore(group,add);
    const label = document.createElement('label');
    label.append('Pergunta existente');
    const selection = document.createElement('select');
    label.append(selection);
    group.append(label);
    const question = field(group, 'Pergunta ' + (answers.length + 1), 'text', '', 1000);
    const content = field(group, 'Resposta', 'textarea', '', 20000);
    const exact = draft ? null : field(group, ' O texto corresponde exatamente ao enviado', 'checkbox');
    const row = { selection, question, content, exact };
    answers.push(row);
    pickQuestion(row);
    selection.addEventListener('change', () => {
      const current = questions.find(q => q.id === selection.value);
      question.parentElement.hidden = Boolean(current);
      if (exact) {
        exact.disabled = Boolean(current?.submitted_version_id);
        if (exact.disabled) exact.checked = false;
      }
    });
    add.disabled = answers.length >= 20;
    question.focus();
  });
  const confirmed = draft ? null : field(panel, ' Confirmo que já enviei esta candidatura', 'checkbox');
  const save = button(panel, draft ? 'Salvar rascunho' : 'Registrar envio');
  const cancel = button(panel, 'Cancelar');
  const message = feedback(panel);
  let existing = record ? {id:record.id,revision:record.revision} : {};
  let previous = '', key = '';
  cancel.addEventListener('click', () => panel.remove());
  save.addEventListener('click', async () => {
    if (!draft && !confirmed.checked) { message.textContent = 'Confirme que a candidatura já foi enviada.'; return; }
    if (identity && (!identity.company.value.trim() || !identity.role.value.trim() || !identity.job_url.checkValidity())) {
      message.textContent = 'Informe empresa, cargo e, se disponível, um link válido da vaga.'; return;
    }
    const rows = answers.filter(a => a.selection.value || a.question.value || a.content.value);
    if (rows.some(a => (!a.selection.value && !a.question.value.trim()) || !a.content.value.trim())) {
      message.textContent = 'Preencha a pergunta e a resposta em cada linha usada.'; return;
    }
    const payload = {...existing,answers:rows.map(a => {
      const current = questions.find(q => q.id === a.selection.value);
      return {
        ...(current ? {question_id:current.id,expected_version_id:current.current_version_id ?? null} : {question:a.question.value}),
        content:a.content.value,state:draft ? 'draft' : a.exact.checked ? 'submitted' : 'unverified',
      };
    })};
    if (opportunity) Object.assign(payload,{opportunity_id:opportunity.id,opportunity_revision:opportunity.revision});
    if (identity && !existing.id) {
      for (const [name,input] of Object.entries(identity)) if (input.value.trim()) payload[name] = input.value.trim();
    }
    if (draft && !existing.id) payload.status = 'preparing';
    if (!draft) Object.assign(payload,{confirmed:true,submitted_at:date.value || null});
    if (intro.value.trim()) payload.professional_intro = intro.value;
    else if (draft && record?.professional_intro) payload.professional_intro = null;
    if (letter.value.trim()) payload.cover_letter = letter.value;
    else if (draft && record?.cover_letter) payload.cover_letter = null;
    if (evidence.value.trim()) payload.submission_evidence = [evidence.value];
    if (salary.value) {
      if (!salary.checkValidity() || !/^[A-Za-z]{3}$/.test(currency.value.trim()) || !period.value.trim()) {
        message.textContent = 'Informe valor, moeda e periodicidade válidos.'; return;
      }
      payload.requested_salary = salary.valueAsNumber;
      payload.currency = currency.value.trim().toUpperCase();
      payload.salary_period = period.value.trim();
    }
    if (skills.value.trim()) payload.selected_skills = skills.value.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean);
    else if (savedSkills?.length) payload.selected_skills = [];
    const fingerprint = JSON.stringify(payload);
    if (fingerprint !== previous) { key = crypto.randomUUID(); previous = fingerprint; }
    save.disabled = true;
    message.textContent = 'Salvando…';
    try {
      const data = await lifecycle(draft ? 'upsert_application' : 'confirm_application', {key,...payload});
      if (data.error === 'existing_application') {
        const current = await lifecycle('get_application',{id:data.id});
        if (!current.item) { message.textContent = 'Abra a candidatura existente antes de continuar.'; return; }
        existing = { id:current.item.id, revision:current.item.revision };
        if (identity) for (const input of Object.values(identity)) input.disabled = true;
        questions = current.questions;
        for (const answer of answers) pickQuestion(answer);
        if (date && !date.value) date.value = current.item.submitted_at ?? '';
        message.textContent = 'Já existe uma candidatura para esta vaga. Revise as perguntas e salve no registro existente.';
      } else if (data.error === 'submission_date_conflict') {
        message.textContent = 'A data informada difere da registrada. Confira a data antes de salvar.';
      } else if (data.error) {
        message.textContent = draft
          ? 'Não foi possível salvar o rascunho. Recarregue a página se o registro tiver mudado.'
          : 'Não foi possível registrar o envio. Recarregue a página se o registro tiver mudado.';
      } else location.assign('?view=applications&app=' + encodeURIComponent(data.id));
    } catch { message.textContent = 'Falha na comunicação. Tente novamente.'; }
    finally { save.disabled = false; }
  });
  (identity?.company ?? date ?? add).focus();
}
