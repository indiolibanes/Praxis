import { button, feedback, field } from './praxis-editor.js';

const identityFields = [
  ['name', 'Nome completo', 'text', 160, 'name'],
  ['preferred_name', 'Nome de preferência', 'text', 100, 'nickname'],
  ['contact_email', 'E-mail de contato', 'email', 320, 'email'],
  ['phone', 'Telefone', 'tel', 40, 'tel'],
  ['city', 'Cidade', 'text', 100, 'address-level2'],
  ['region', 'Estado ou região', 'text', 100, 'address-level1'],
  ['country', 'País', 'text', 100, 'country-name'],
];
const careerFields = [
  ['profession', 'Profissão ou área de atuação', 'text', 140],
  ['experience_years', 'Anos de experiência profissional', 'number'],
  ['management_years', 'Anos de experiência em gestão', 'number'],
  ['introduction', 'Apresentação profissional', 'textarea', 1800],
  ['education', 'Formação e certificações', 'textarea', 500],
  ['skills', 'Competências (uma por linha)', 'textarea', 3300],
  ['languages', 'Idiomas', 'text', 300],
  ['linkedin_url', 'LinkedIn', 'url', 500],
  ['portfolio_url', 'Site ou portfólio', 'url', 500, 'url'],
];
const privateFields = [
  ['cpf', 'CPF', 'text', 14, 'off'],
  ['street', 'Rua e número', 'text', 200, 'address-line1'],
  ['complement', 'Complemento', 'text', 120, 'address-line2'],
  ['district', 'Bairro', 'text', 100, 'address-level3'],
  ['postal_code', 'CEP ou código postal', 'text', 20, 'postal-code'],
];

function append(parent, tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function group(parent, title, definitions) {
  const container = append(parent, 'fieldset', null, 'praxis-profile-fields');
  append(container, 'legend', title);
  return Object.fromEntries(definitions.map(([name, label, type, max, autocomplete]) => {
    const input = field(container, label, type, '', max);
    if (autocomplete) input.autocomplete = autocomplete;
    if (name === 'cpf') input.inputMode = 'numeric';
    if (type === 'number') Object.assign(input, { min:'0', max:'100', step:'1' });
    if (type === 'textarea') input.parentElement.classList.add('praxis-profile-wide');
    return [name, input];
  }));
}

function applyValues(controls, values) {
  for (const [name, input] of Object.entries(controls)) {
    const value = values[name];
    input.value = Array.isArray(value) ? value.join('\n') : value ?? '';
  }
}

function readValues(controls) {
  return Object.fromEntries(Object.entries(controls).map(([name, input]) => {
    const value = input.value.trim();
    if (input.type === 'number') return [name, value ? input.valueAsNumber : null];
    if (name === 'skills') return [name, value.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean)];
    return [name, value];
  }));
}

async function encodePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new TypeError('Invalid photo file');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext('2d', { alpha:false });
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 192, 192);
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
    for (const quality of [.82, .65, .45, .3]) {
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data && data.length <= 28000) return data;
    }
    throw new TypeError('Photo exceeds storage limit');
  } finally { bitmap.close(); }
}

async function photoEditor(parent, call) {
  const area = append(parent, 'div', null, 'praxis-profile-photo');
  const image = append(area, 'img', null, 'praxis-profile-avatar');
  image.alt = 'Sua foto de perfil';
  image.hidden = true;
  const actions = append(area, 'div', null, 'praxis-form');
  const picker = field(actions, 'Foto de perfil (opcional)', 'file');
  picker.accept = 'image/jpeg,image/png,image/webp';
  picker.disabled = true;
  const controls = append(actions, 'div', null, 'praxis-actions');
  const save = button(controls, 'Salvar foto');
  const remove = button(controls, 'Remover foto');
  const status = feedback(actions);
  save.disabled = true;
  remove.hidden = true;
  let current;
  const show = photo => {
    current = photo;
    image.hidden = !photo;
    remove.hidden = !photo;
    if (photo) image.src = 'data:image/jpeg;base64,' + photo;
    else image.removeAttribute('src');
  };
  try {
    show((await call('me/photo')).photo);
    picker.disabled = false;
  } catch {
    status.textContent = 'Não foi possível consultar a foto. Recarregue a página para tentar novamente.';
    return;
  }
  picker.addEventListener('change', () => { save.disabled = !picker.files.length; });
  async function update(file) {
    picker.disabled = save.disabled = remove.disabled = true;
    status.textContent = 'Salvando foto…';
    try {
      let photo = null;
      if (file) {
        try { photo = await encodePhoto(file); }
        catch { status.textContent = 'Escolha uma foto JPEG, PNG ou WebP válida de até 8 MB.'; return; }
      }
      show((await call('me/photo', 'PUT', { photo })).photo);
      picker.value = '';
      status.textContent = current ? 'Foto salva.' : 'Foto removida.';
    } catch {
      status.textContent = 'Não foi possível alterar a foto. Tente novamente.';
    } finally {
      picker.disabled = remove.disabled = false;
      save.disabled = !picker.files.length;
    }
  }
  save.addEventListener('click', () => { if (picker.files[0]) void update(picker.files[0]); });
  remove.addEventListener('click', () => { void update(null); });
}

export function personalProfile(parent, call) {
  const section = append(parent, 'section', null, 'praxis-profile');
  append(section, 'h3', 'Meu perfil', 'praxis-subheading');
  append(section, 'p', 'Os campos são opcionais e ficam na sua conta. Você pode reaproveitar os dados profissionais ao preparar uma candidatura.', 'control-hint');
  void photoEditor(section, call);
  const form = append(section, 'form', null, 'praxis-form');
  form.hidden = true;
  const identity = group(form, 'Identificação e contato', identityFields);
  const career = group(form, 'Histórico profissional', careerFields);
  const privatePanel = append(form, 'details');
  append(privatePanel, 'summary', 'CPF e endereço');
  const sensitive = group(privatePanel, 'Dados privados', privateFields);
  const privateHint = append(privatePanel, 'p', null, 'control-hint');
  const actions = append(form, 'div', null, 'praxis-actions');
  const save = button(actions, 'Salvar perfil');
  save.type = 'submit';
  save.classList.add('praxis-button--primary');
  const reload = button(actions, 'Carregar perfil salvo');
  reload.hidden = true;
  const status = feedback(section);
  const normal = { ...identity, ...career };
  let stored;
  const render = profile => {
    stored = profile;
    applyValues(normal, profile.details);
    applyValues(sensitive, profile.private_details ?? {});
    for (const input of Object.values(sensitive)) input.disabled = !profile.private_available;
    privateHint.textContent = profile.private_available
      ? 'O CPF e o endereço completo são guardados com criptografia e ficam fora das sugestões de candidatura.'
      : 'O armazenamento de CPF e endereço completo ainda está indisponível nesta instalação.';
  };
  async function load() {
    try {
      render(await call('me/profile'));
      form.hidden = false;
      reload.hidden = true;
      status.textContent = '';
    } catch {
      status.textContent = 'Não foi possível carregar os dados do seu perfil.';
      if (form.hidden) {
        const retry = button(section, 'Tentar carregar perfil');
        retry.addEventListener('click', () => { retry.remove(); void load(); });
      }
    }
  }
  reload.addEventListener('click', () => {
    if (confirm('Carregar a versão salva e descartar as alterações ainda não salvas?')) void load();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const payload = { revision:stored.revision, details:readValues(normal) };
    if (stored.private_available) payload.private_details = readValues(sensitive);
    const controls = [...Object.values(normal), ...Object.values(sensitive)];
    for (const input of controls) input.disabled = true;
    save.disabled = reload.disabled = true;
    status.textContent = 'Salvando perfil…';
    try {
      render(await call('me/profile', 'PUT', payload));
      reload.hidden = true;
      status.textContent = 'Perfil salvo.';
    } catch (error) {
      const errors = {
        invalid_input:'Confira e-mail, links HTTPS, CPF e competências. Use até 20 competências de até 160 caracteres cada.',
        profile_conflict:'Seu perfil foi atualizado em outra sessão. Seus campos continuam aqui. Carregue a versão salva para continuar.',
        private_fields_unavailable:'O armazenamento de CPF e endereço ficou indisponível. Seus campos continuam aqui.',
      };
      status.textContent = errors[error.code] || 'Não foi possível salvar seu perfil. Tente novamente.';
      reload.hidden = error.code !== 'profile_conflict';
    } finally {
      for (const input of Object.values(normal)) input.disabled = false;
      for (const input of Object.values(sensitive)) input.disabled = !stored.private_available;
      save.disabled = reload.disabled = false;
    }
  });
  void load();
}
