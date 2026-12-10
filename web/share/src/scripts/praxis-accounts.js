// "Contas": who can use this Praxis. Everyone sees their own account; the owner
// invites people and pauses or restores them. Each account only ever sees its own records.
import { button, feedback, field } from './praxis-editor.js';
import { personalProfile } from './praxis-profile.js';

const api = '/api/praxis/v1/';
const roles = { owner: 'Responsável', member: 'Membro' };
const states = { active: 'Ativa', invited: 'Convite pendente', disabled: 'Pausada' };

async function call(path, method = 'GET', body) {
  const response = await fetch(api + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'manual',
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await response.json(); } catch { /* handled below */ }
  if (!response.ok) throw { code: data.error || 'operation_failed' };
  return data;
}

function add(parent, tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

const failures = {
  already_invited: 'Este e-mail já tem um convite ou uma conta.',
  invalid_input: 'Confira o e-mail digitado.',
  owner_only: 'Só a pessoa responsável pode convidar.',
  read_only: 'A gestão de contas não está habilitada neste ambiente.',
};

function row(list, account, owner, refresh) {
  const item = add(list, 'li', null, 'praxis-account');
  const who = add(item, 'div', null, 'praxis-account__who');
  add(who, 'strong', account.display_name || account.email);
  if (account.display_name) add(who, 'span', account.email, 'praxis-account__email');
  const chips = add(item, 'div', null, 'praxis-account__chips');
  add(chips, 'span', roles[account.role] || account.role, 'praxis-chip');
  add(chips, 'span', states[account.status] || account.status, 'praxis-chip praxis-chip--' + account.status);
  if (!owner || account.role === 'owner') return;
  const next = account.status === 'disabled' ? 'active' : 'disabled';
  const toggle = button(item, next === 'disabled' ? 'Pausar acesso' : 'Restaurar acesso');
  toggle.addEventListener('click', async () => {
    if (next === 'disabled' && !confirm('Pausar o acesso de ' + (account.display_name || account.email) + '? Os registros dessa pessoa ficam guardados.')) return;
    toggle.disabled = true;
    try { await call('accounts/' + encodeURIComponent(account.id), 'PATCH', { status: next }); await refresh(); }
    catch { toggle.disabled = false; toggle.textContent = 'Não foi possível alterar. Tentar de novo'; }
  });
}

export async function accounts(results) {
  add(results, 'h2', 'Minha conta', 'praxis-heading');
  const { account: me } = await call('me');
  const owner = me.role === 'owner';
  const card = add(results, 'section', null, 'praxis-account-card');
  add(card, 'p', 'E-mail de acesso', 'overline');
  add(card, 'strong', me.email, 'praxis-account-card__name');
  add(card, 'p', 'O Cloudflare Access pode usar um código por e-mail. Se você usa um provedor com senha, altere-a no próprio provedor.', 'control-hint');
  if (owner) add(card, 'a', 'Gerenciar convites', 'praxis-back').href = '#praxis-invitations';
  personalProfile(results, call);
  if (!owner) {
    add(results, 'p', 'Candidaturas, respostas, oportunidades e pacotes do “Abrir com o Gemini” são só seus. A pessoa responsável pela instalação gerencia os convites, mas não vê o seu conteúdo pela interface.');
    return;
  }
  add(results, 'h3', 'Convidar alguém', 'praxis-subheading').id = 'praxis-invitations';
  add(results, 'p', 'Use o e-mail com que a pessoa vai entrar. O acesso só funciona depois que o mesmo e-mail estiver liberado no Cloudflare Access.', 'control-hint');
  const form = add(results, 'form', null, 'praxis-form praxis-invite');
  const email = field(form, 'E-mail', 'email', '', 320);
  email.required = true;
  email.autocomplete = 'off';
  const name = field(form, 'Nome (opcional)', 'text', '', 120);
  const send = button(form, 'Enviar convite');
  send.type = 'submit';
  send.classList.add('praxis-button--primary');
  const status = feedback(form);
  const list = add(results, 'ul', null, 'praxis-accounts');
  const refresh = async () => {
    const { items } = await call('accounts');
    list.replaceChildren();
    for (const account of items) row(list, account, owner, refresh);
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!email.checkValidity()) { status.textContent = failures.invalid_input; email.focus(); return; }
    send.disabled = true;
    status.textContent = 'Criando convite…';
    try {
      const { account } = await call('accounts', 'POST', { email: email.value, ...(name.value.trim() ? { display_name: name.value } : {}) });
      status.textContent = 'Convite criado para ' + account.email + '. Avise a pessoa: o acesso começa no primeiro login.';
      form.reset();
      await refresh();
      list.querySelector('li:last-child')?.classList.add('praxis-account--new');
    } catch (error) {
      status.textContent = failures[error.code] || 'Não foi possível criar o convite agora.';
    } finally { send.disabled = false; }
  });
  await refresh();
}
