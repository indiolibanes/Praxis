import { getVaultSession } from './session.js';
import { messages, requestPraxis } from './http.js';

const root = document.querySelector('[data-praxis-results]');
const pageStatus = document.querySelector('[data-praxis-message]');
const endpoint = '/api/praxis-mail/v1/';
const formatter = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'});
const folderNames = {inbox:'Caixa de entrada', sent:'Enviados', drafts:'Rascunhos', trash:'Lixeira', junk:'Spam', archive:'Arquivo'};

function add(parent, tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function action(parent, label, callback, className = 'mail-button') {
  const button = add(parent,'button',label,className);
  button.type = 'button';
  button.addEventListener('click',callback);
  return button;
}

function api(path, params = {}, signal) {
  const query = new URLSearchParams(params);
  return requestPraxis(endpoint + path + (query.size ? '?' + query : ''),{signal});
}

function explain(error) {
  return {
    mail_unconfigured:'O Correio ainda aguarda configuração nesta instalação.',
    mail_provider_unavailable:'Não foi possível consultar o provedor de e-mail.',
    not_found:'A pasta ou mensagem já não está disponível. Atualize a caixa.',
    rate_limited:'Há consultas demais em andamento. Aguarde um momento.',
  }[error.code] || messages[error.code] || messages.network;
}

function date(value) {
  const parsed = new Date(value);
  return value && Number.isFinite(parsed.getTime()) ? formatter.format(parsed) : '';
}

function sender(message) {
  const from = message.from?.[0];
  return from?.name || from?.address || 'Remetente desconhecido';
}

function addressLine(people = []) {
  return people.map(({ name, address }) => name ? name + ' <' + address + '>' : address).join(', ');
}

function inbox(accounts, limit) {
  const workspace = add(root,'div',null,'mail-workspace');
  const side = add(workspace,'aside',null,'mail-sidebar');
  add(side,'h3','Contas','mail-label');
  add(side,'p',accounts.length + ' de ' + limit + ' contas conectadas','mail-muted');
  const connectionLabel = add(side,'label','Conta de e-mail','mail-select-label');
  const select = add(connectionLabel,'select',null,'mail-select');
  for (const box of accounts) add(select,'option',box.address).value = box.id;
  const folders = add(side,'nav',null,'mail-folders');
  folders.setAttribute('aria-label','Pastas de e-mail');
  const folderStatus = add(side,'p',null,'mail-muted');
  folderStatus.setAttribute('role','status');

  const listing = add(workspace,'section',null,'mail-list');
  listing.setAttribute('aria-label','Lista de mensagens');
  const toolbar = add(listing,'div',null,'mail-toolbar');
  const title = add(toolbar,'h3','Mensagens');
  const refresh = action(toolbar,'Atualizar',() => { if (currentFolder) void loadMessages(currentFolder,0); });
  const labels = add(listing,'div',null,'mail-tools');
  const filterLabel = add(labels,'label','Filtrar nesta página','mail-select-label');
  const filter = add(filterLabel,'input',null,'mail-select');
  filter.type = 'search';
  filter.maxLength = 100;
  const listStatus = add(listing,'p',null,'mail-muted mail-list-status');
  listStatus.setAttribute('role','status');
  const rows = add(listing,'ul',null,'mail-rows');
  const pagination = add(listing,'div',null,'mail-pagination');
  const previous = action(pagination,'Anterior',() => {
    if (offsets.length > 1) {
      const old = offsets.at(-2);
      void loadMessages(currentFolder,old,offsets.slice(0,-1));
    }
  });
  const next = action(pagination,'Próxima',() => {
    if (nextOffset != null) void loadMessages(currentFolder,nextOffset,[...offsets,nextOffset]);
  });

  const viewer = add(workspace,'section',null,'mail-viewer');
  viewer.setAttribute('aria-label','Leitura da mensagem');
  const body = add(viewer,'div',null,'mail-body');
  const bodyStatus = add(viewer,'p',null,'mail-muted');
  bodyStatus.setAttribute('role','status');

  let currentFolder, nextOffset, currentMessage, accountRequest, listRequest, readingRequest;
  let page = [], offsets = [0];

  function resetReader() {
    readingRequest?.abort();
    currentMessage = null;
    body.replaceChildren();
    bodyStatus.textContent = 'Selecione uma mensagem para ler.';
    workspace.removeAttribute('data-reading');
  }

  function renderRows() {
    rows.replaceChildren();
    const query = filter.value.trim().toLocaleLowerCase('pt-BR');
    const visible = page.filter(item => [sender(item),item.subject,item.preview].join(' ').toLocaleLowerCase('pt-BR').includes(query));
    for (const item of visible) {
      const li = add(rows,'li');
      const button = action(li,null,() => { void openMessage(item); },'mail-row');
      button.dataset.id = item.id;
      button.setAttribute('aria-pressed',String(item.id === currentMessage));
      if (item.unread) {
        button.classList.add('mail-unread');
        const dot = add(button,'span',null,'mail-dot');
        dot.setAttribute('aria-label','Não lida');
      }
      const heading = add(button,'span',null,'mail-row-heading');
      add(heading,'strong',sender(item));
      const stamp = add(heading,'time',date(item.date));
      if (item.date) stamp.dateTime = item.date;
      add(button,'span',item.subject || '(Sem assunto)','mail-subject');
      if (item.preview) add(button,'span',item.preview,'mail-preview');
    }
    if (page.length) listStatus.textContent = visible.length ? '' : 'Nenhuma mensagem corresponde ao filtro.';
  }

  async function openMessage(message) {
    readingRequest?.abort();
    const controller = new AbortController();
    readingRequest = controller;
    currentMessage = message.id;
    for (const row of rows.querySelectorAll('button')) row.setAttribute('aria-pressed',String(row.dataset.id === currentMessage));
    body.replaceChildren();
    workspace.dataset.reading = '';
    bodyStatus.textContent = 'Abrindo mensagem…';
    const close = action(body,'Voltar às mensagens',() => {
      resetReader();
      renderRows();
      [...rows.querySelectorAll('button')].find(row => row.dataset.id === message.id)?.focus();
    },'mail-button mail-back');
    close.focus();
    try {
      const {item} = await api('message',{connection:select.value,folder:currentFolder.id,id:message.id},controller.signal);
      if (controller.signal.aborted) return;
      bodyStatus.textContent = '';
      add(body,'h3',item.subject || '(Sem assunto)');
      add(body,'p',addressLine(item.from) || sender(item),'mail-meta');
      if (item.to?.length) add(body,'p','Para ' + addressLine(item.to),'mail-meta');
      add(body,'p',date(item.date),'mail-meta');
      add(body,'div',item.text || 'Esta mensagem não contém um corpo de texto disponível.','mail-content');
      if (item.truncated) add(body,'p','A mensagem foi exibida parcialmente por limite de tamanho.','mail-muted');
      if (item.attachments) add(body,'p','A mensagem tem anexos. Consulte-os no provedor de e-mail.','mail-muted');
    } catch (error) {
      if (!controller.signal.aborted) bodyStatus.textContent = explain(error);
    }
  }

  async function loadMessages(folder, offset = 0, history = [offset]) {
    listRequest?.abort();
    const controller = new AbortController();
    listRequest = controller;
    currentFolder = folder;
    nextOffset = null;
    offsets = history;
    resetReader();
    for (const button of folders.querySelectorAll('button')) {
      if (button.dataset.id === folder.id) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    }
    title.textContent = folderNames[folder.role] || folder.name;
    page = [];
    filter.value = '';
    rows.replaceChildren();
    next.disabled = previous.disabled = refresh.disabled = true;
    listStatus.textContent = 'Carregando mensagens…';
    try {
      const response = await api('messages',{connection:select.value,folder:folder.id,offset},controller.signal);
      if (controller.signal.aborted) return;
      nextOffset = response.next;
      page = response.items;
      listStatus.textContent = page.length ? '' : 'Esta pasta está vazia.';
      renderRows();
    } catch (error) {
      if (!controller.signal.aborted) listStatus.textContent = explain(error);
    } finally {
      if (!controller.signal.aborted) {
        refresh.disabled = false;
        previous.disabled = offsets.length <= 1;
        next.disabled = nextOffset == null;
      }
    }
  }

  async function loadFolders() {
    accountRequest?.abort();
    listRequest?.abort();
    const controller = new AbortController();
    accountRequest = controller;
    currentFolder = null;
    nextOffset = null;
    offsets = [0];
    page = [];
    title.textContent = 'Mensagens';
    resetReader();
    rows.replaceChildren();
    folders.replaceChildren();
    next.disabled = previous.disabled = refresh.disabled = true;
    listStatus.textContent = '';
    folderStatus.textContent = 'Carregando pastas…';
    try {
      const {items} = await api('folders',{connection:select.value},controller.signal);
      if (controller.signal.aborted) return;
      folderStatus.textContent = items.length ? '' : 'Nenhuma pasta disponível.';
      const initial = items.find(item => item.role === 'inbox') || items[0];
      if (initial) {
        for (const folder of [initial,...items.filter(item => item.id !== initial.id)]) {
          const button = action(folders,folderNames[folder.role] || folder.name,() => { void loadMessages(folder); },'mail-folder');
          button.dataset.id = folder.id;
          if (folder.unread > 0) add(button,'span',folder.unread,'mail-count');
        }
        await loadMessages(initial);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        folderStatus.textContent = explain(error) + ' ';
        action(folderStatus,'Tentar novamente',() => { void loadFolders(); });
      }
    }
  }

  filter.addEventListener('input',renderRows);
  select.addEventListener('change',loadFolders);
  void loadFolders();
}

async function load() {
  root.replaceChildren();
  add(root,'h2','Correio','praxis-heading');
  pageStatus.textContent = 'Consultando contas de e-mail…';
  try {
    const {items,limit} = await api('accounts');
    pageStatus.textContent = '';
    if (!items.length) {
      const empty = add(root,'section',null,'mail-empty');
      add(empty,'h3','Nenhuma conta de e-mail conectada');
      add(empty,'p','Peça à pessoa responsável para liberar uma conta IMAP ou JMAP. Até ' + limit + ' contas podem ser liberadas para o seu acesso.');
      return;
    }
    inbox(items,limit);
  } catch (error) {
    pageStatus.textContent = explain(error);
    action(root,'Tentar novamente',load);
  }
}

document.title = 'Correio · Praxis';
document.querySelector('[data-praxis-nav] a[href="?view=mail"]').setAttribute('aria-current','page');
try {
  const {account} = await getVaultSession();
  const pill = document.querySelector('[data-praxis-account]');
  pill.querySelector('[data-praxis-account-initial]').textContent = account.email.slice(0,1).toUpperCase();
  pill.querySelector('[data-praxis-account-label]').textContent = 'Minha conta';
  pill.hidden = false;
  await load();
} catch (error) { pageStatus.textContent = explain(error); }
