const endpoint = '/api/praxis/v1/lifecycle';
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
  const intro = field(panel, 'Apresentação profissional (opcional)', 'textarea', '', 20000);
  const letter = field(panel, 'Carta de apresentação (opcional)', 'textarea', '', 20000);
  const evidence = field(panel, 'Evidência do envio (opcional)', 'text', '', 1500);
  const salary = field(panel, 'Pretensão salarial (opcional)', 'number');
  salary.min = '0'; salary.max = '1000000000'; salary.step = '0.01';
  const currency = field(panel, 'Moeda (ex.: BRL)', 'text', '', 3);
  const period = field(panel, 'Periodicidade (ex.: mensal)', 'text', '', 40);
  const skills = field(panel, 'Competências (uma por linha)', 'textarea', '', 3200);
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
    if (letter.value.trim()) payload.cover_letter = letter.value;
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
        message.textContent = 'Não foi possível registrar o envio. Recarregue a página se o registro tiver mudado.';
      } else location.assign('?view=applications&app=' + encodeURIComponent(data.id));
    } catch { message.textContent = 'Falha na comunicação. Tente novamente.'; }
    finally { save.disabled = false; }
  });
  (identity?.company ?? date ?? add).focus();
}
