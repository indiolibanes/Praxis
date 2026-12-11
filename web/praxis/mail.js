import { getVaultSession } from './session.js';
import { messages, requestPraxis } from './http.js';
import { attachmentName, maxMailFileBytes, maxMailFiles, maxMailFilesBytes, rasterImageType } from '../../src/mail-attachments.mjs';
import { escapeMailHtml, mailNodes, mailPlainText, maxMailHtml, serializeMail } from '../../src/mail-html.mjs';
import { renderMailContent } from './mail-content.mjs';
import { mailConnection, providerNames } from '../../src/mail-providers.mjs';

const root = document.querySelector('[data-praxis-results]');
const workspaceStatus = document.querySelector('[data-praxis-message]');
const base = '/api/praxis-mail/v2/';
const copy = {
  'pt-BR': {
    heading:'Correio', new:'Escrever', add:'Adicionar conta', manage:'Gerenciar contas', accounts:'Contas', folders:'Pastas',
    inbox:'Caixa de entrada', sent:'Enviados', drafts:'Rascunhos', junk:'Spam', trash:'Lixeira', archive:'Arquivo',
    emptyAccounts:'Conecte sua primeira conta', accountsHint:'Reúna contas de diferentes provedores.',
    offlineAccounts:'Seu correio, em um só lugar', offlineHint:'O cadastro de contas ainda está desativado neste ambiente.',
    viewProviders:'Ver provedores', availableProviders:'Provedores de e-mail', manualHint:'Purelymail, Fastmail, Atomic e outros provedores com IMAP e SMTP autorizados.',
    emptyFolder:'Nenhuma mensagem nesta pasta.', emptyReader:'Selecione uma mensagem para ler.', refresh:'Atualizar',
    back:'Voltar às mensagens', more:'Mensagens anteriores', noSubject:'Sem assunto', unknown:'Remetente desconhecido',
    loading:'Carregando…', from:'De', to:'Para', subject:'Assunto', body:'Mensagem', reply:'Responder', unread:'Marcar como não lida',
    read:'Marcar como lida', close:'Cancelar', connect:'Conectar', label:'Nome da conta (opcional)', password:'Senha de aplicativo',
    address:'Endereço de e-mail', disconnect:'Desconectar', disconnectTitle:'Desconectar esta conta?',
    disconnectHint:'A conexão e a senha salvas serão removidas da Praxis. As mensagens ficam no seu provedor.',
    compose:'Nova mensagem', review:'Revisar envio', edit:'Voltar à edição', send:'Confirmar envio',
    recipient:'Endereço do destinatário', sentStatus:'Mensagem enviada.', noCopy:'Mensagem enviada. A cópia em Enviados ficou sem confirmação.',
    sendRejected:'O servidor SMTP recusou o envio. Confira os dados antes de tentar novamente.',
    sendUncertain:'O envio ficou sem confirmação. Confira a caixa Enviados antes de tentar de novo.',
    attachments:'Anexos', oversized:'Esta mensagem excede 8 MB. Abra-a no webmail do seu provedor.',
    credentials:'O provedor recusou as credenciais. Confira os usuários de IMAP e SMTP e suas senhas.',
    unavailable:'O Correio está indisponível. Tente novamente em instantes.',
    folderChanged:'A pasta mudou no servidor. Atualize a lista.',
    invalid:'Confira os dados preenchidos.', limit:'Você atingiu o limite de contas conectadas.', duplicate:'Esta conta já está conectada.',
    loadError:'Não foi possível carregar as mensagens.', settings:'Contas conectadas', count:'contas', noAttachments:'Arquivo',
    provider:'Provedor', custom:'Outro provedor (IMAP/SMTP)',
    imapHost:'Servidor IMAP', smtpHost:'Servidor SMTP', imapPort:'Segurança IMAP', smtpPort:'Segurança SMTP',
    loginOptions:'Opções de login', imapUser:'Usuário IMAP (opcional)', smtpUser:'Usuário SMTP (opcional)',
    smtpPassword:'Senha SMTP diferente (opcional)', defaultLogin:'Por padrão, os dois servidores usam o endereço e a senha informados acima.',
    serverSavesSent:'Meu provedor salva a cópia em Enviados', gmailHint:'Requer uma conta Google que permita senhas de aplicativo.',
    icloudHint:'A conexão do iCloud Mail fica para uma próxima etapa.', outlookHint:'O login Microsoft (OAuth2) ainda está indisponível na Praxis.',
    privateServer:'Os servidores IMAP e SMTP precisam ser públicos e autorizados para a Praxis.',
    serverUnavailable:'Não foi possível localizar ou conectar ao servidor. Confira os dados do provedor.',
    partial:'Texto longo. A prévia foi abreviada.',
  },
  en: {
    heading:'Mail', new:'Compose', add:'Add account', manage:'Manage accounts', accounts:'Accounts', folders:'Folders',
    inbox:'Inbox', sent:'Sent', drafts:'Drafts', junk:'Spam', trash:'Trash', archive:'Archive',
    emptyAccounts:'Connect your first account', accountsHint:'Bring together accounts from different providers.',
    offlineAccounts:'Your mail in one place', offlineHint:'Account setup is currently disabled in this environment.',
    viewProviders:'View providers', availableProviders:'Email providers', manualHint:'Purelymail, Fastmail, Atomic and other providers with approved IMAP and SMTP servers.',
    emptyFolder:'No messages in this folder.', emptyReader:'Select a message to read it.', refresh:'Refresh',
    back:'Back to messages', more:'Older messages', noSubject:'No subject', unknown:'Unknown sender',
    loading:'Loading…', from:'From', to:'To', subject:'Subject', body:'Message', reply:'Reply', unread:'Mark unread',
    read:'Mark read', close:'Cancel', connect:'Connect', label:'Account name (optional)', password:'App password',
    address:'Email address', disconnect:'Disconnect', disconnectTitle:'Disconnect this account?',
    disconnectHint:'Praxis will remove the saved connection and password. Your messages stay with your provider.',
    compose:'New message', review:'Review send', edit:'Back to editing', send:'Confirm send',
    recipient:'Recipient address', sentStatus:'Message sent.', noCopy:'Message sent. The copy in Sent could not be confirmed.',
    sendRejected:'The SMTP server rejected the send. Review the details before trying again.',
    sendUncertain:'Delivery could not be confirmed. Check your Sent folder before trying again.',
    attachments:'Attachments', oversized:'This message exceeds 8 MB. Open it in your provider’s webmail.',
    credentials:'The provider rejected the credentials. Check the IMAP and SMTP usernames and passwords.',
    unavailable:'Mail is unavailable. Try again in a moment.', folderChanged:'The folder changed on the server. Refresh the list.',
    invalid:'Check the values you entered.', limit:'You reached the connected account limit.', duplicate:'This account is already connected.',
    loadError:'Could not load the messages.', settings:'Connected accounts', count:'accounts', noAttachments:'File',
    provider:'Provider', custom:'Other provider (IMAP/SMTP)',
    imapHost:'IMAP server', smtpHost:'SMTP server', imapPort:'IMAP security', smtpPort:'SMTP security',
    loginOptions:'Login options', imapUser:'IMAP username (optional)', smtpUser:'SMTP username (optional)',
    smtpPassword:'Separate SMTP password (optional)', defaultLogin:'Both servers use the email address and password above by default.',
    serverSavesSent:'My provider saves a copy in Sent', gmailHint:'Requires a Google Account that supports app passwords.',
    icloudHint:'iCloud Mail connection is planned for a later release.', outlookHint:'Microsoft sign-in (OAuth2) is currently unavailable in Praxis.',
    privateServer:'Use approved public IMAP and SMTP servers.',
    serverUnavailable:'Could not reach the server. Check your provider’s settings.',
    partial:'This long message preview was shortened.',
  },
  it: {
    heading:'Posta', new:'Scrivi', add:'Aggiungi account', manage:'Gestisci account', accounts:'Account', folders:'Cartelle',
    inbox:'Posta in arrivo', sent:'Inviati', drafts:'Bozze', junk:'Spam', trash:'Cestino', archive:'Archivio',
    emptyAccounts:'Collega il tuo primo account', accountsHint:'Riunisci fino a cinque account di provider diversi.',
    offlineAccounts:'Tutta la tua posta in un solo posto', offlineHint:'La configurazione degli account è disattivata in questo ambiente.',
    viewProviders:'Vedi i provider', availableProviders:'Provider di posta', manualHint:'Purelymail, Fastmail, Atomic e altri provider con server IMAP e SMTP autorizzati.',
    emptyFolder:'Nessun messaggio in questa cartella.', emptyReader:'Seleziona un messaggio da leggere.', refresh:'Aggiorna',
    back:'Torna ai messaggi', more:'Messaggi precedenti', noSubject:'Senza oggetto', unknown:'Mittente sconosciuto',
    loading:'Caricamento…', from:'Da', to:'A', subject:'Oggetto', body:'Messaggio', reply:'Rispondi',
    unread:'Segna come non letto', read:'Segna come letto', close:'Annulla', connect:'Collega',
    label:'Nome account (opzionale)', password:'Password per app', address:'Indirizzo e-mail', disconnect:'Scollega',
    disconnectTitle:'Scollegare questo account?', disconnectHint:'Praxis rimuoverà la connessione e la password salvate. I messaggi restano presso il provider.',
    compose:'Nuovo messaggio', review:'Controlla invio', edit:'Torna alla modifica', send:'Conferma invio',
    recipient:'Indirizzo del destinatario', sentStatus:'Messaggio inviato.', noCopy:'Messaggio inviato. Copia in Inviati non confermata.',
    sendRejected:'Il server SMTP ha rifiutato l’invio. Controlla i dati prima di riprovare.',
    sendUncertain:'Invio non confermato. Controlla la cartella Inviati prima di riprovare.',
    attachments:'Allegati', oversized:'Il messaggio supera 8 MB. Aprilo nella webmail del tuo provider.',
    credentials:'Il provider ha rifiutato le credenziali. Controlla utenti e password di IMAP e SMTP.',
    unavailable:'Posta non disponibile. Riprova tra poco.', folderChanged:'La cartella è cambiata. Aggiorna l’elenco.',
    invalid:'Controlla i dati inseriti.', limit:'Puoi collegare al massimo cinque account.', duplicate:'Questo account è già collegato.',
    loadError:'Impossibile caricare i messaggi.', settings:'Account collegati', count:'account', noAttachments:'File',
    provider:'Provider', custom:'Altro provider (IMAP/SMTP)',
    imapHost:'Server IMAP', smtpHost:'Server SMTP', imapPort:'Sicurezza IMAP', smtpPort:'Sicurezza SMTP',
    loginOptions:'Opzioni di accesso', imapUser:'Utente IMAP (facoltativo)', smtpUser:'Utente SMTP (facoltativo)',
    smtpPassword:'Password SMTP diversa (facoltativa)', defaultLogin:'Per impostazione predefinita entrambi i server usano indirizzo e password indicati sopra.',
    serverSavesSent:'Il provider salva una copia in Inviati', gmailHint:'Richiede un Account Google che consenta password per app.',
    icloudHint:'La connessione a iCloud Mail sarà disponibile in seguito.', outlookHint:'L’accesso Microsoft (OAuth2) non è ancora disponibile in Praxis.',
    privateServer:'Usa server IMAP e SMTP pubblici autorizzati.',
    serverUnavailable:'Impossibile contattare il server. Controlla le impostazioni del provider.',
    partial:'L’anteprima del messaggio è stata accorciata.',
  },
};

const language = new URLSearchParams(location.search).get('lang') ?? document.documentElement.lang;
const lang = ['en','it'].includes(language) ? language : 'pt-BR';
const s = copy[lang];
const providers = [
  { id:'gmail', name:providerNames.gmail, hint:s.gmailHint },
  { id:'icloud', name:providerNames.icloud, hint:s.icloudHint, unavailable:true },
  { id:'outlook', name:'Outlook', hint:s.outlookHint, unavailable:true },
  { id:'custom', name:s.custom, hint:s.manualHint },
];
const richCopy = {
  'pt-BR': {
    format:'Formato da mensagem', plain:'Texto simples', html:'HTML', bold:'Negrito', italic:'Itálico', underline:'Sublinhado',
    addFiles:'Anexar arquivos', addImage:'Inserir imagem', remove:'Remover', placeholder:'Seu texto',
    fileLimits:'Até 8 arquivos, 2 MiB por arquivo e 3 MiB no total.', invalidFile:'Confira o tipo e o tamanho dos arquivos.',
    htmlHint:'Use a barra de formatação ou edite o HTML. A revisão mostra o conteúdo que será enviado.',
    showImages:'Carregar imagens externas', externalHint:'Carregar imagens externas pode avisar ao remetente que você abriu o e-mail.',
    showText:'Texto simples', showHtml:'Ver formatado', unavailable:'O envio com formatação e anexos está temporariamente indisponível.',
  },
  en: {
    format:'Message format', plain:'Plain text', html:'HTML', bold:'Bold', italic:'Italic', underline:'Underline',
    addFiles:'Attach files', addImage:'Insert image', remove:'Remove', placeholder:'Your text',
    fileLimits:'Up to 8 files, 2 MiB each and 3 MiB total.', invalidFile:'Check the file type and size.',
    htmlHint:'Use the formatting toolbar or edit the HTML. Review shows what will be sent.',
    showImages:'Load external images', externalHint:'Loading external images can tell the sender you opened this email.',
    showText:'Plain text', showHtml:'Show formatted', unavailable:'Sending formatted messages and attachments is temporarily unavailable.',
  },
  it: {
    format:'Formato del messaggio', plain:'Testo semplice', html:'HTML', bold:'Grassetto', italic:'Corsivo', underline:'Sottolineato',
    addFiles:'Allega file', addImage:'Inserisci immagine', remove:'Rimuovi', placeholder:'Il tuo testo',
    fileLimits:'Fino a 8 file, 2 MiB ciascuno e 3 MiB in totale.', invalidFile:'Controlla il tipo e la dimensione dei file.',
    htmlHint:'Usa la barra di formattazione o modifica l’HTML. L’anteprima mostra cosa verrà inviato.',
    showImages:'Carica immagini esterne', externalHint:'Caricare immagini esterne può avvisare il mittente che hai aperto il messaggio.',
    showText:'Testo semplice', showHtml:'Mostra formattato', unavailable:'L’invio di messaggi formattati e allegati è temporaneamente non disponibile.',
  },
};
const rich = richCopy[lang] ?? richCopy['pt-BR'];

const errors = {
  mail_server_invalid:s.privateServer, mail_server_unavailable:s.serverUnavailable,
  mail_credentials:s.credentials, mail_unavailable:s.unavailable, mail_invalid:s.invalid, mail_rich_unavailable:rich.unavailable,
  mail_limit:s.limit, mail_duplicate:s.duplicate, mail_folder_changed:s.folderChanged,
  mail_send_rejected:s.sendRejected, mail_send_conflict:s.sendUncertain, mail_send_uncertain:s.sendUncertain,
};
const state = { accounts: [], limit: 5, active: null, folders: [], folder: 'INBOX', items: [], next: null, validity: '', reading: null, listError: '' };
let refreshId = 0;
let readerId = 0;
let loadingList = false;

const nav = document.querySelector('[data-praxis-nav] a[href="/webmail"]');
nav?.setAttribute('aria-current', 'page');
if (nav) nav.lastChild.textContent = s.heading;
document.title = s.heading + ' · Praxis';
document.documentElement.dataset.mailView = 'true';
root.setAttribute('lang', lang);
workspaceStatus.hidden = true;

function add(parent, tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function action(parent, label, run, className = 'mail-button') {
  const button = add(parent, 'button', label, className);
  button.type = 'button';
  if (run) button.addEventListener('click', run);
  return button;
}

function badge(parent, value, className) {
  const node = add(parent, 'span', (value.trim()[0] ?? '•').toUpperCase(), className);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function labelFor(folder) {
  if (folder?.path.toUpperCase() === 'INBOX' || !folder && state.folder === 'INBOX') return s.inbox;
  return ({ '\\Sent':s.sent, '\\Drafts':s.drafts, '\\Junk':s.junk, '\\Trash':s.trash, '\\Archive':s.archive })[folder?.specialUse] || folder?.name || state.folder;
}

const explain = error => errors[error.code] || messages[error.code] || s.loadError;
function notice(message, error = false) {
  live.textContent = message;
  live.classList.toggle('mail-error', error);
}

const shell = add(root, 'section', null, 'mail-shell');
const header = add(shell, 'header', null, 'mail-header');
const brand = add(header, 'div', null, 'mail-title');
const mark = add(brand, 'img', null, 'mail-mark');
mark.src = '/assets/mark.svg';
mark.alt = '';
const heading = add(brand, 'h2', s.heading);
heading.id = 'praxis-mail-title';
shell.setAttribute('aria-labelledby', heading.id);
const toolbar = add(header, 'div', null, 'mail-actions');
const composeButton = action(toolbar, s.new, () => compose(), 'mail-button mail-primary');
const manageButton = action(toolbar, s.accounts, () => manageAccounts());
manageButton.setAttribute('aria-label', s.manage);
const workspace = add(shell, 'div', null, 'mail-workspace');
const sidebar = add(workspace, 'aside', null, 'mail-pane mail-sidebar');
const listing = add(workspace, 'section', null, 'mail-pane mail-list');
const reader = add(workspace, 'article', null, 'mail-pane mail-reader');
const live = add(shell, 'p', '', 'mail-status');
live.setAttribute('role','status');
const dialog = add(shell, 'dialog', null, 'mail-dialog');
dialog.setAttribute('aria-labelledby','praxis-mail-dialog-title');
dialog.addEventListener('close', () => dialog.replaceChildren());

function accountUrl(route = '', query = {}) {
  return 'accounts/' + state.active.id + route + '?' + new URLSearchParams(query);
}

async function api(route, method = 'GET', data) {
  return requestPraxis(base + route, { method, referrerPolicy:'same-origin', ...(data ? {
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : {}) });
}

function renderSidebar() {
  sidebar.replaceChildren();
  const top = add(sidebar, 'div', null, 'mail-section-top');
  add(top, 'h3', s.accounts);
  add(top, 'small', state.accounts.length + ' / ' + state.limit);
  const tabs = add(sidebar, 'div', null, 'mail-account-tabs');
  state.accounts.forEach(account => {
    const button = action(tabs, null, () => chooseAccount(account), 'mail-account');
    button.setAttribute('aria-pressed', String(state.active?.id === account.id));
    badge(button, account.label, 'mail-avatar');
    const detail = add(button, 'span', null, 'mail-account-text');
    add(detail, 'strong', account.label);
    if (account.label !== account.email) add(detail, 'small', account.email);
  });
  if (state.accounts.length < state.limit) action(sidebar, '+ ' + s.add, addAccount, 'mail-button mail-add');
  if (!state.folders.length) return;
  add(sidebar, 'h3', s.folders, 'mail-folders-title');
  const folders = add(sidebar, 'div', null, 'mail-folders');
  state.folders.forEach(folder => {
    const button = action(folders, labelFor(folder), () => chooseFolder(folder.path), 'mail-folder');
    button.setAttribute('aria-pressed', String(state.folder === folder.path));
  });
}

const dateFormat = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
function formatDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dateFormat.format(date) : '';
}

function renderList() {
  listing.replaceChildren();
  composeButton.disabled = !state.active;
  manageButton.disabled = !state.accounts.length;
  if (!state.active) {
    renderWelcome(true);
    return;
  }
  const top = add(listing, 'header', null, 'mail-list-top');
  add(top, 'h3', labelFor(state.folders.find(f => f.path === state.folder)));
  const refresh = action(top, '↻', () => refreshMailbox(true), 'mail-button mail-icon');
  refresh.setAttribute('aria-label', s.refresh);
  refresh.title = s.refresh;
  refresh.disabled = loadingList;
  if (loadingList && !state.items.length) add(listing, 'p', s.loading, 'mail-placeholder');
  else if (state.listError) add(listing, 'p', state.listError, 'mail-placeholder mail-error');
  else if (!state.items.length) add(listing, 'p', s.emptyFolder, 'mail-placeholder');
  const rows = add(listing, 'div', null, 'mail-rows');
  for (const item of state.items) {
    const from = item.from[0]?.name || item.from[0]?.address || s.unknown;
    const row = action(rows, null, () => openMessage(item), 'mail-row');
    if (item.unread) row.classList.add('mail-row-unread');
    row.setAttribute('aria-pressed', String(item.uid === state.reading?.uid));
    badge(row, from, 'mail-avatar');
    const info = add(row, 'span', null, 'mail-row-text');
    add(info, 'strong', from);
    add(info, 'span', item.subject || s.noSubject);
    add(row, 'time', formatDate(item.date));
  }
  if (state.next) action(listing, s.more, () => refreshMailbox(false, true), 'mail-button mail-more').disabled = loadingList;
}

function renderWelcome(available) {
  workspace.dataset.welcome = 'true';
  const welcome = add(listing, 'div', null, 'mail-empty');
  add(welcome, 'span', '✉', 'mail-welcome-icon').setAttribute('aria-hidden', 'true');
  add(welcome, 'h3', available ? s.emptyAccounts : s.offlineAccounts);
  add(welcome, 'p', s.accountsHint);
  if (!available) add(welcome, 'p', s.offlineHint, 'mail-availability');
  action(welcome, available ? s.add : s.viewProviders, available ? addAccount : listProviders, 'mail-button mail-primary');
}

function listProviders() {
  providerCards(modal(s.availableProviders));
}

function providerCards(parent, selectable = false) {
  const container = add(parent, selectable ? 'fieldset' : 'ul', null, 'mail-provider-list');
  if (selectable) add(container, 'legend', s.provider);
  for (const { id, name, hint, unavailable } of providers) {
    const card = add(container, selectable ? 'label' : 'li', null, 'mail-provider-card');
    if (selectable) {
      const radio = Object.assign(add(card, 'input'), { type:'radio', name:'provider', value:id, required:!unavailable, disabled:!!unavailable });
      radio.setAttribute('aria-label', name);
      radio.setAttribute('aria-describedby', 'mail-provider-hint-' + id);
    }
    const badge = add(card, 'span', null, 'mail-provider-mark');
    if (id === 'custom') {
      badge.textContent = '✉︎';
      badge.setAttribute('aria-hidden', 'true');
    } else {
      Object.assign(add(badge, 'img'), { src:`/assets/mail-${id}.png`, alt:'', width:32, height:32 });
    }
    const copy = add(card, 'span', null, 'mail-provider-copy');
    add(copy, 'strong', name);
    const description = add(copy, 'small', hint);
    if (selectable) description.id = 'mail-provider-hint-' + id;
  }
  return container;
}

function renderReader() {
  reader.replaceChildren();
  if (!state.reading) {
    reader.removeAttribute('aria-busy');
    add(reader, 'p', s.emptyReader, 'mail-placeholder');
    return;
  }
  const current = state.reading;
  action(reader, '← ' + s.back, () => {
    state.reading = null;
    readerId++;
    delete workspace.dataset.reading;
    renderList(); renderReader();
    listing.querySelector('.mail-row')?.focus();
  }, 'mail-button mail-back');
  if (current.waiting) {
    reader.setAttribute('aria-busy','true');
    add(reader, 'p', s.loading);
    return;
  }
  reader.removeAttribute('aria-busy');
  if (current.error) {
    add(reader, 'p', current.error, 'mail-error');
    return;
  }
  add(reader, 'h3', current.subject || s.noSubject, 'mail-message-title').tabIndex = -1;
  const meta = add(reader, 'div', null, 'mail-meta');
  const addr = entries => entries.map(item => item.name ? item.name + ' <' + item.address + '>' : item.address).join(', ');
  add(meta, 'p', s.from + ' · ' + (addr(current.from) || s.unknown));
  add(meta, 'p', s.to + ' · ' + addr(current.to));
  add(meta, 'p', formatDate(current.date));
  const options = add(reader, 'div', null, 'mail-actions mail-message-actions');
  const reply = (current.replyTo?.[0] || current.from[0])?.address;
  if (reply) action(options, s.reply, () => compose({ to:reply, subject:/^re:/i.test(current.subject) ? current.subject : 'Re: ' + current.subject, inReplyTo:current.messageId }));
  action(options, current.unread ? s.read : s.unread, event => toggleRead(current, event.currentTarget));
  const readingBody = add(reader, 'div', null, 'mail-body-text');
  if (current.html && !current.oversized) {
    const byCid = new Map();
    const query = { folder:state.folder, validity:state.validity };
    for (const file of current.attachments) {
      if (!file.cid || !file.imageType) continue;
      byCid.set(file.cid, byCid.has(file.cid) ? null :
        base + accountUrl('/messages/' + current.uid + '/images/' + file.index, query));
    }
    const imageControls = add(reader, 'div', null, 'mail-image-controls');
    reader.insertBefore(imageControls, readingBody);
    const format = action(imageControls, rich.showText, () => { formatted = !formatted; refreshContent(); });
    const externalControls = add(imageControls, 'div', null, 'mail-external-images');
    add(externalControls, 'p', rich.externalHint);
    action(externalControls, rich.showImages, () => { external = true; refreshContent(); });
    let formatted = true;
    let external = false;
    function refreshContent() {
      readingBody.classList.toggle('mail-rich-content', formatted);
      format.textContent = formatted ? rich.showText : rich.showHtml;
      externalControls.hidden = true;
      if (formatted) {
        const display = renderMailContent(readingBody, current.html, { inline:id => byCid.get(id), external });
        externalControls.hidden = !display.blocked;
        if (display.rendered) return;
      }
      readingBody.textContent = current.text;
    }
    refreshContent();
  } else {
    readingBody.textContent = current.oversized ? s.oversized : current.text;
  }
  if (current.truncated) add(reader, 'p', s.partial, 'mail-placeholder');
  if (current.attachments.length) {
    add(reader, 'h4', s.attachments);
    const attachments = add(reader, 'div', null, 'mail-actions');
    for (const file of current.attachments) {
      const link = add(attachments, 'a', '↓ ' + (file.name || s.noAttachments), 'mail-button mail-attachment');
      link.href = base + accountUrl('/messages/' + current.uid + '/attachments/' + file.index, { folder:state.folder, validity:state.validity });
      link.download = '';
    }
  }
}

async function refreshMailbox(withFolders, older = false) {
  const operation = ++refreshId;
  loadingList = true;
  state.listError = '';
  renderList();
  try {
    if (withFolders) {
      const result = await api(accountUrl('/folders'));
      if (operation !== refreshId) return;
      state.folders = result.items;
      if (!state.folders.some(folder => folder.path === state.folder))
        state.folder = state.folders.find(folder => folder.path.toUpperCase() === 'INBOX')?.path ?? state.folders[0]?.path ?? 'INBOX';
      renderSidebar();
    }
    const query = { folder:state.folder };
    if (older) Object.assign(query, { before:state.next, validity:state.validity });
    const data = await api(accountUrl('/messages', query));
    if (operation !== refreshId) return;
    if (!older && state.validity && state.validity !== data.uidValidity) resetReader();
    state.validity = data.uidValidity;
    state.items = older ? state.items.concat(data.items.filter(item => !state.items.some(prior => prior.uid === item.uid))) : data.items;
    state.next = data.next;
    notice('');
  } catch (error) {
    if (operation === refreshId) state.listError = explain(error);
  } finally {
    if (operation === refreshId) {
      loadingList = false;
      renderList();
    }
  }
}

function resetReader() {
  readerId++;
  state.reading = null;
  delete workspace.dataset.reading;
  renderReader();
}

function chooseFolder(folder) {
  state.folder = folder;
  state.items = [];
  state.validity = '';
  state.next = null;
  resetReader();
  renderSidebar();
  return refreshMailbox(false);
}

function chooseAccount(account) {
  delete workspace.dataset.welcome;
  state.active = account;
  state.folder = 'INBOX';
  state.folders = [];
  state.items = [];
  state.validity = '';
  state.next = null;
  resetReader();
  renderSidebar();
  return refreshMailbox(true);
}

async function openMessage(item) {
  const operation = ++readerId;
  state.reading = { uid:item.uid, waiting:true };
  workspace.dataset.reading = 'true';
  renderList(); renderReader();
  try {
    const data = await api(accountUrl('/messages/' + item.uid, { folder:state.folder, validity:state.validity }));
    if (operation !== readerId) return;
    state.reading = data;
  } catch (error) {
    if (operation !== readerId) return;
    state.reading = { uid:item.uid, error:explain(error) };
  }
  renderReader();
  const mobile = matchMedia('(max-width: 38rem)').matches;
  reader.querySelector(mobile ? '.mail-back' : '.mail-message-title')?.focus();
}

async function toggleRead(current, control) {
  const operation = readerId;
  control.disabled = true;
  try {
    const { unread } = await api(accountUrl('/messages/' + current.uid, { folder:state.folder, validity:state.validity }), 'PUT', { read:current.unread });
    if (operation !== readerId) return;
    current.unread = unread;
    const row = state.items.find(item => item.uid === current.uid);
    if (row) row.unread = unread;
    renderList(); renderReader();
  } catch (error) { if (operation === readerId) notice(explain(error), true); }
  finally { control.disabled = false; }
}

function modal(title) {
  dialog.replaceChildren();
  const head = add(dialog, 'header', null, 'mail-dialog-head');
  add(head, 'h3', title).id = 'praxis-mail-dialog-title';
  const close = action(head, '×', () => dialog.close(), 'mail-button mail-icon');
  close.setAttribute('aria-label', s.close);
  if (!dialog.open) dialog.showModal();
  return add(dialog, 'div', null, 'mail-dialog-content');
}

function field(parent, title, attributes, tag = 'input') {
  const label = add(parent, 'label', title, 'mail-field');
  return Object.assign(add(label, tag), attributes);
}

function inlineStatus(parent) {
  const status = add(parent, 'p', '', 'mail-error');
  status.setAttribute('role','status');
  return status;
}

function submitButton(parent, label) {
  const button = add(parent, 'button', label, 'mail-button mail-primary');
  button.type = 'submit';
  return button;
}

function optionList(parent, title, values, attributes = {}) {
  const select = field(parent, title, attributes, 'select');
  select.setAttribute('aria-label', title);
  for (const [value, label] of values) {
    const option = add(select, 'option', label);
    option.value = value;
  }
  return select;
}

function addAccount() {
  const content = modal(s.add);
  add(content, 'p', s.accountsHint);
  const form = add(content, 'form', null, 'mail-form');
  const picker = providerCards(form, true);
  const credentials = add(form, 'fieldset', null, 'mail-form mail-credentials');
  credentials.hidden = credentials.disabled = true;
  const details = add(credentials, 'p', '', 'mail-provider-summary');
  details.hidden = true;
  const email = field(credentials, s.address, { type:'email', required:true, maxLength:254, autocomplete:'off' });
  const name = field(credentials, s.label, { maxLength:40 });
  const password = field(credentials, s.password, { type:'password', required:true, maxLength:256, autocomplete:'new-password' });

  const servers = add(credentials, 'fieldset', null, 'mail-form mail-servers');
  servers.hidden = true;
  servers.disabled = true;
  const imapHost = field(servers, s.imapHost, { required:true, maxLength:253, placeholder:'imap.example.com', autocapitalize:'none' });
  const imapPort = optionList(servers, s.imapPort, [['993','TLS · 993'], ['143','STARTTLS · 143']]);
  const smtpHost = field(servers, s.smtpHost, { required:true, maxLength:253, placeholder:'smtp.example.com', autocapitalize:'none' });
  const smtpPort = optionList(servers, s.smtpPort, [['465','TLS · 465'], ['587','STARTTLS · 587']]);
  const sentOption = add(servers, 'label', null, 'mail-check');
  const serverSavesSent = Object.assign(add(sentOption, 'input'), { type:'checkbox' });
  sentOption.append(' ' + s.serverSavesSent);

  const login = add(credentials, 'details', null, 'mail-login');
  add(login, 'summary', s.loginOptions);
  add(login, 'p', s.defaultLogin);
  const imapUser = field(login, s.imapUser, { type:'text', maxLength:256, autocomplete:'off', autocapitalize:'none' });
  const smtpUser = field(login, s.smtpUser, { type:'text', maxLength:256, autocomplete:'off', autocapitalize:'none' });
  const smtpPassword = field(login, s.smtpPassword, { type:'password', maxLength:256, autocomplete:'new-password' });

  picker.addEventListener('change', event => {
    const provider = event.target.value;
    const manual = provider === 'custom';
    credentials.hidden = credentials.disabled = false;
    servers.hidden = !manual;
    servers.disabled = !manual;
    details.hidden = manual;
    if (!manual) {
      const { imap, smtp } = mailConnection(provider);
      details.textContent = `${imap.host}:${imap.port} · ${smtp.host}:${smtp.port}`;
    }
  });

  const status = inlineStatus(credentials);
  const connect = submitButton(credentials, s.connect);
  picker.querySelector('input').focus();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const provider = picker.querySelector('input:checked:enabled')?.value;
    if (!provider || connect.disabled) return;
    connect.disabled = true;
    status.textContent = s.loading;
    const data = {
      email:email.value, label:name.value, provider, password:password.value,
      imapUser:imapUser.value.trim(), smtpUser:smtpUser.value.trim(), smtpPassword:smtpPassword.value,
      ...(provider === 'custom' ? {
        imap:{ host:imapHost.value, port:Number(imapPort.value) },
        smtp:{ host:smtpHost.value, port:Number(smtpPort.value) },
        serverSavesSent:serverSavesSent.checked,
      } : {}),
    };
    password.value = smtpPassword.value = '';
    try {
      const account = await api('accounts', 'POST', data);
      state.accounts.push(account);
      if (form.isConnected) dialog.close();
      await chooseAccount(account);
    } catch (error) { status.textContent = explain(error); }
    finally { connect.disabled = false; }
  });
}

function manageAccounts() {
  const content = modal(s.settings);
  for (const account of state.accounts) {
    const row = add(content, 'div', null, 'mail-manage-row');
    const info = add(row, 'div', null, 'mail-account-text');
    add(info, 'strong', account.email);
    add(info, 'small', providerNames[account.provider] || (account.provider === 'custom' ? s.custom : providerNames.purelymail));
    action(row, s.disconnect, () => confirmRemove(account));
  }
  if (state.accounts.length < state.limit) action(content, s.add, addAccount, 'mail-button mail-primary');
}

function confirmRemove(account) {
  const content = modal(s.disconnectTitle);
  add(content, 'strong', account.email);
  add(content, 'p', s.disconnectHint);
  const status = inlineStatus(content);
  const button = action(content, s.disconnect, async () => {
    button.disabled = true;
    try {
      await api('accounts/' + account.id, 'DELETE');
      state.accounts = state.accounts.filter(row => row.id !== account.id);
      if (button.isConnected) dialog.close();
      if (state.active?.id !== account.id) renderSidebar();
      else if (state.accounts.length) await chooseAccount(state.accounts[0]);
      else {
        refreshId++;
        loadingList = false;
        Object.assign(state, { active:null, folders:[], items:[], next:null, validity:'' });
        resetReader(); renderSidebar(); renderList();
      }
    } catch (error) { status.textContent = explain(error); }
    finally { button.disabled = false; }
  }, 'mail-button mail-primary');
}

const fileData = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1));
  reader.onerror = reader.onabort = reject;
  reader.readAsDataURL(file);
});
const fileSizeLabel = size => new Intl.NumberFormat(lang, {maximumFractionDigits:1}).format(size / 1024) + ' KiB';

function insertMarkup(field, before, after = '') {
  const start = field.selectionStart, end = field.selectionEnd;
  field.setRangeText(before + (after ? field.value.slice(start,end) || rich.placeholder : '') + after,start,end,'end');
  field.focus();
}

function compose(initial = {}, sender = state.active) {
  if (!sender) return;
  const content = modal(s.compose);
  add(content, 'p', s.from + ' · ' + sender.email);
  const form = add(content, 'form', null, 'mail-form');
  const to = field(form, s.recipient, { type:'email', required:true, maxLength:254, value:initial.to || '' });
  const subject = field(form, s.subject, { maxLength:200, value:(initial.subject || '').slice(0,200) });
  const selector = optionList(form, rich.format, [['plain', rich.plain], ['html', rich.html]]);
  selector.value = initial.html !== undefined ? 'html' : 'plain';
  const toolbar = add(form, 'div', null, 'mail-actions mail-format-tools');
  const textarea = field(form, s.body, { rows:9, value:initial.html ?? initial.text ?? '' }, 'textarea');
  let htmlMode = selector.value === 'html';
  function updateMode(next, convert = true) {
    if (next !== htmlMode && convert) {
      textarea.value = next ? escapeMailHtml(textarea.value).replace(/\n/g, '<br>\n')
        : mailPlainText(mailNodes(textarea.value)).slice(0,24000);
    }
    htmlMode = next;
    selector.value = next ? 'html' : 'plain';
    toolbar.hidden = !next;
    textarea.maxLength = next ? maxMailHtml : 24000;
  }
  selector.addEventListener('change', () => updateMode(selector.value === 'html'));
  for (const [tag, label] of [['strong',rich.bold], ['em',rich.italic], ['u',rich.underline]]) {
    action(toolbar, label, () => insertMarkup(textarea, '<' + tag + '>', '</' + tag + '>'));
  }
  add(toolbar, 'small', rich.htmlHint);
  updateMode(htmlMode, false);

  const files = [...(initial.files ?? [])];
  const uploads = add(form, 'div', null, 'mail-upload');
  const attachments = field(uploads, rich.addFiles, { type:'file', multiple:true });
  const images = field(uploads, rich.addImage, { type:'file', accept:'image/png,image/jpeg,image/gif,image/webp' });
  add(uploads, 'small', rich.fileLimits);
  const fileList = add(uploads, 'ul', null, 'mail-file-list');
  const status = inlineStatus(form);
  const review = submitButton(form, s.review);
  function renderFiles() {
    fileList.replaceChildren();
    for (const [index, file] of files.entries()) {
      const item = add(fileList, 'li');
      add(item, 'span', file.name + ' · ' + fileSizeLabel(file.size));
      action(item, rich.remove, () => { files.splice(index,1); renderFiles(); }).setAttribute('aria-label', rich.remove + ' ' + file.name);
    }
  }
  renderFiles();
  async function upload(input, inline) {
    const selected = Array.from(input.files ?? []);
    input.value = '';
    if (!selected.length || review.disabled) return;
    review.disabled = attachments.disabled = images.disabled = true;
    status.textContent = '';
    try {
      const size = [...files, ...selected].reduce((sum, file) => sum + file.size,0);
      if (size > maxMailFilesBytes || files.length + selected.length > maxMailFiles ||
          selected.some(file => !file.size || file.size > maxMailFileBytes)) throw new Error();
      const next = [];
      for (const file of selected) {
        const name = attachmentName(file.name);
        const imageType = inline ? rasterImageType(new Uint8Array(await file.slice(0,12).arrayBuffer())) : null;
        if (inline && !imageType) throw new Error();
        const cid = inline ? crypto.randomUUID() + '@praxis.invalid' : undefined;
        next.push({ name, data:await fileData(file), size:file.size, imageType, cid });
      }
      if (!form.isConnected) return;
      if (inline) {
        updateMode(true);
        const file = next[0];
        insertMarkup(textarea, '<img src="cid:' + file.cid + '" alt="' + escapeMailHtml(file.name) + '">');
      }
      files.push(...next);
      renderFiles();
    } catch {
      status.textContent = rich.invalidFile;
    } finally {
      review.disabled = attachments.disabled = images.disabled = false;
    }
  }
  attachments.addEventListener('change', () => upload(attachments,false));
  images.addEventListener('change', () => upload(images,true));
  (initial.to ? textarea : to).focus();
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (review.disabled) return;
    if (htmlMode && textarea.value.length > maxMailHtml) {
      status.textContent = s.invalid;
      return;
    }
    const nodes = htmlMode ? mailNodes(textarea.value, { outgoingCids:new Set(files.map(file => file.cid).filter(Boolean)) }) : [];
    const html = htmlMode ? serializeMail(nodes) : undefined;
    const text = htmlMode ? mailPlainText(nodes).slice(0,24000) : textarea.value;
    if ((!text.trim() && !files.length) || (html?.length ?? 0) > maxMailHtml || text.length > 24000) {
      status.textContent = s.invalid;
      return;
    }
    reviewMessage(sender, { to:to.value, subject:subject.value, text, html, files, inReplyTo:initial.inReplyTo });
  });
}

function reviewMessage(sender, draft) {
  const content = modal(s.review);
  add(content, 'p', s.from + ' · ' + sender.email);
  add(content, 'p', s.to + ' · ' + draft.to);
  add(content, 'strong', draft.subject || s.noSubject);
  const preview = add(content, 'div', draft.text, 'mail-body-text mail-review-text');
  const { files, ...payload } = draft;
  if (draft.html) {
    preview.classList.add('mail-rich-content');
    renderMailContent(preview, draft.html, { inline:id => {
      const file = files.find(file => file.cid === id);
      return file ? 'data:' + file.imageType + ';base64,' + file.data : null;
    }});
  }
  if (files.length) {
    add(content, 'h4', s.attachments);
    const list = add(content, 'ul', null, 'mail-file-list');
    for (const file of files) add(list,'li',file.name + ' · ' + fileSizeLabel(file.size));
    payload.attachments = files.map(({name,data,cid}) => ({name,data,cid}));
  }
  const options = add(content, 'div', null, 'mail-actions');
  const edit = action(options, s.edit, () => compose(draft, sender));
  const status = inlineStatus(content);
  const requestId = crypto.randomUUID();
  const send = action(options, s.send, async () => {
    send.disabled = edit.disabled = true;
    status.textContent = s.loading;
    try {
      const result = await api('accounts/' + sender.id + '/send', 'POST', { ...payload, requestId, confirmed:true });
      if (send.isConnected) dialog.close();
      notice(result.sentCopy ? s.sentStatus : s.noCopy);
    } catch (error) {
      if (['mail_invalid','mail_send_rejected','mail_rich_unavailable','rate_limited'].includes(error.code)) {
        edit.disabled = false;
        status.textContent = explain(error);
      } else {
        if (send.isConnected) status.textContent = s.sendUncertain;
        notice(s.sendUncertain, true);
      }
    }
  }, 'mail-button mail-primary');
}

async function start() {
  notice(s.loading);
  composeButton.disabled = manageButton.disabled = true;
  try {
    const result = await api('accounts');
    state.accounts = result.items;
    state.limit = result.limit;
    if (state.accounts.length) await chooseAccount(state.accounts[0]);
    else { notice(''); renderSidebar(); renderList(); renderReader(); }
  } catch (error) {
    if (['not_found', 'mail_unavailable'].includes(error.code)) {
      notice('');
      renderWelcome(false);
      return;
    }
    notice(explain(error), true);
    if (['authentication_required', 'invalid_session', 'session_expired'].includes(error.code))
      document.querySelector('[data-praxis-actions]').hidden = false;
    action(listing, s.refresh, () => { listing.replaceChildren(); start(); });
  }
}

addEventListener('pagehide', () => {
  // Exclude message content and credentials from a restored back/forward view.
  if (dialog.open) dialog.close();
  root.replaceChildren();
});
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
void getVaultSession().catch(() => {});
start();
