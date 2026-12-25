import { providerNames } from '../src/domain/mail-providers';
import { messages, requestPraxis } from './http';
export const base = '/api/praxis-mail/v2/';
const copy = {
  'pt-BR': {
    cc:'Cc', bcc:'Cco', copies:'Cc e Cco', recipientsHint:'Separe vários endereços com vírgula (até 20 no total).', senderName:'Seu nome como remetente (opcional)',
    signature:'Assinatura por imagem', signatureAdd:'Escolher imagem', signatureUse:'Incluir nesta mensagem', signatureHint:'Fica salva neste navegador, para esta conta. PNG, JPEG, GIF ou WebP.', signatureBad:'Use uma imagem menor (até 200 KB depois de reduzida; GIF até 2 MiB).', signatureUnsaved:'Não foi possível salvar a assinatura neste navegador. Ela vale só enquanto esta janela estiver aberta.',
    forward:'Encaminhar', forwarded:'Mensagem encaminhada', date:'Data', skipped:'Anexos não incluídos no encaminhamento (limite de tamanho):', refused:'Recusados pelo servidor:',
    all:'Todas as caixas de entrada', unreadRecent:'não lidas entre as recentes', stale:'Não foi possível atualizar agora. A lista é das', partialAll:'Não foi possível atualizar:', expired:'Sua sessão expirou. Entre novamente para atualizar o correio.', signInAgain:'Entrar novamente',
    sentReceipt:'O servidor de envio aceitou a mensagem', copySaved:'Cópia em Enviados confirmada.', copyMissing:'Cópia em Enviados não confirmada.', openSent:'Abrir Enviados', dismiss:'Dispensar',
    addAnother:'Conectar e adicionar outra', server:'Servidor', otherServer:'Outro servidor', added:'Conta conectada:', purelymailHint:'Servidores já preenchidos. Informe o endereço e a senha (senha de aplicativo, se usar verificação em duas etapas).',
    heading:'Correio', new:'Escrever', add:'Adicionar conta', manage:'Gerenciar contas', accounts:'Contas', folders:'Pastas',
    inbox:'Caixa de entrada', sent:'Enviados', drafts:'Rascunhos', junk:'Spam', trash:'Lixeira', archive:'Arquivo',
    emptyAccounts:'Conecte sua primeira conta', accountsHint:'Reúna contas de diferentes provedores.',
    offlineAccounts:'Seu correio, em um só lugar', offlineHint:'Não foi possível consultar suas contas. Clique em Atualizar para tentar novamente. A lista de provedores é apenas para consulta.',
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
    smtpPassword:'Senha SMTP diferente (opcional)', defaultLogin:'Por padrão, os dois servidores usam o endereço e a senha informados acima.', icloudLogin:'Por padrão, use o endereço e a senha acima. No iCloud, o IMAP usa o nome antes de @icloud.com, @me.com ou @mac.com; se necessário, informe o endereço completo. SMTP usa o endereço completo.',
    serverSavesSent:'Meu provedor salva a cópia em Enviados', gmailHint:'Requer uma conta Google que permita senhas de aplicativo.',
    icloudHint:'Requer uma senha específica de app, criada na sua conta Apple.', outlookHint:'O login Microsoft (OAuth2) ainda está indisponível na Praxis.',
    privateServer:'Os servidores IMAP e SMTP precisam ser públicos e autorizados para a Praxis.',
    serverUnavailable:'Não foi possível localizar ou conectar ao servidor. Confira os dados do provedor.',
    partial:'Texto longo. A prévia foi abreviada.',
  },
  en: {
    cc:'Cc', bcc:'Bcc', copies:'Cc and Bcc', recipientsHint:'Separate several addresses with commas (up to 20 in total).', senderName:'Your sender name (optional)',
    signature:'Image signature', signatureAdd:'Choose image', signatureUse:'Include in this message', signatureHint:'Saved in this browser for this account. PNG, JPEG, GIF or WebP.', signatureBad:'Use a smaller image (up to 200 KB after resizing; GIF up to 2 MiB).', signatureUnsaved:'The signature could not be saved in this browser. It applies only while this window is open.',
    forward:'Forward', forwarded:'Forwarded message', date:'Date', skipped:'Attachments left out of the forward (size limit):', refused:'Refused by the server:',
    all:'All inboxes', unreadRecent:'unread among recent messages', stale:'Could not refresh just now. This list is from', partialAll:'Could not refresh:', expired:'Your session expired. Sign in again to refresh your mail.', signInAgain:'Sign in again',
    sentReceipt:'The mail server accepted the message', copySaved:'Copy in Sent confirmed.', copyMissing:'Copy in Sent not confirmed.', openSent:'Open Sent', dismiss:'Dismiss',
    addAnother:'Connect and add another', server:'Server', otherServer:'Other server', added:'Account connected:', purelymailHint:'Servers are prefilled. Enter the address and password (an app password if you use two-step verification).',
    heading:'Mail', new:'Compose', add:'Add account', manage:'Manage accounts', accounts:'Accounts', folders:'Folders',
    inbox:'Inbox', sent:'Sent', drafts:'Drafts', junk:'Spam', trash:'Trash', archive:'Archive',
    emptyAccounts:'Connect your first account', accountsHint:'Bring together accounts from different providers.',
    offlineAccounts:'Your mail in one place', offlineHint:'Your accounts could not be loaded. Select Refresh to try again. The provider list is for reference only.',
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
    smtpPassword:'Separate SMTP password (optional)', defaultLogin:'Both servers use the email address and password above by default.', icloudLogin:'Both servers normally use the address and password above. For iCloud, IMAP uses the part before @icloud.com, @me.com or @mac.com; enter the full address if needed. SMTP uses the full address.',
    serverSavesSent:'My provider saves a copy in Sent', gmailHint:'Requires a Google Account that supports app passwords.',
    icloudHint:'Requires an app-specific password created in your Apple Account.', outlookHint:'Microsoft sign-in (OAuth2) is currently unavailable in Praxis.',
    privateServer:'Use approved public IMAP and SMTP servers.',
    serverUnavailable:'Could not reach the server. Check your provider’s settings.',
    partial:'This long message preview was shortened.',
  },
  it: {
    cc:'Cc', bcc:'Ccn', copies:'Cc e Ccn', recipientsHint:'Separa più indirizzi con virgole (fino a 20 in totale).', senderName:'Il tuo nome come mittente (facoltativo)',
    signature:'Firma con immagine', signatureAdd:'Scegli immagine', signatureUse:'Includi in questo messaggio', signatureHint:'Salvata in questo browser per questo account. PNG, JPEG, GIF o WebP.', signatureBad:'Usa un’immagine più piccola (fino a 200 KB dopo il ridimensionamento; GIF fino a 2 MiB).', signatureUnsaved:'Non è stato possibile salvare la firma in questo browser. Vale solo finché questa finestra è aperta.',
    forward:'Inoltra', forwarded:'Messaggio inoltrato', date:'Data', skipped:'Allegati esclusi dall’inoltro (limite di dimensione):', refused:'Rifiutati dal server:',
    all:'Tutte le caselle in arrivo', unreadRecent:'non letti tra i recenti', stale:'Impossibile aggiornare ora. L’elenco è delle', partialAll:'Impossibile aggiornare:', expired:'La sessione è scaduta. Accedi di nuovo per aggiornare la posta.', signInAgain:'Accedi di nuovo',
    sentReceipt:'Il server di invio ha accettato il messaggio', copySaved:'Copia in Inviati confermata.', copyMissing:'Copia in Inviati non confermata.', openSent:'Apri Inviati', dismiss:'Chiudi',
    addAnother:'Collega e aggiungine un altro', server:'Server', otherServer:'Altro server', added:'Account collegato:', purelymailHint:'Server già compilati. Inserisci indirizzo e password (password per app se usi la verifica in due passaggi).',
    heading:'Posta', new:'Scrivi', add:'Aggiungi account', manage:'Gestisci account', accounts:'Account', folders:'Cartelle',
    inbox:'Posta in arrivo', sent:'Inviati', drafts:'Bozze', junk:'Spam', trash:'Cestino', archive:'Archivio',
    emptyAccounts:'Collega il tuo primo account', accountsHint:'Riunisci account di provider diversi.',
    offlineAccounts:'Tutta la tua posta in un solo posto', offlineHint:'Impossibile caricare gli account. Seleziona Aggiorna per riprovare. L’elenco dei provider è solo informativo.',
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
    invalid:'Controlla i dati inseriti.', limit:'Hai raggiunto il limite di account collegati.', duplicate:'Questo account è già collegato.',
    loadError:'Impossibile caricare i messaggi.', settings:'Account collegati', count:'account', noAttachments:'File',
    provider:'Provider', custom:'Altro provider (IMAP/SMTP)',
    imapHost:'Server IMAP', smtpHost:'Server SMTP', imapPort:'Sicurezza IMAP', smtpPort:'Sicurezza SMTP',
    loginOptions:'Opzioni di accesso', imapUser:'Utente IMAP (facoltativo)', smtpUser:'Utente SMTP (facoltativo)',
    smtpPassword:'Password SMTP diversa (facoltativa)', defaultLogin:'Per impostazione predefinita entrambi i server usano indirizzo e password indicati sopra.', icloudLogin:'Di norma entrambi i server usano indirizzo e password sopra. Per iCloud, IMAP usa la parte prima di @icloud.com, @me.com o @mac.com; se necessario, inserisci l’indirizzo completo. SMTP usa l’indirizzo completo.',
    serverSavesSent:'Il provider salva una copia in Inviati', gmailHint:'Richiede un Account Google che consenta password per app.',
    icloudHint:'Richiede una password specifica per le app, creata nel tuo Account Apple.', outlookHint:'L’accesso Microsoft (OAuth2) non è ancora disponibile in Praxis.',
    privateServer:'Usa server IMAP e SMTP pubblici autorizzati.',
    serverUnavailable:'Impossibile contattare il server. Controlla le impostazioni del provider.',
    partial:'L’anteprima del messaggio è stata accorciata.',
  },
};

const language = new URLSearchParams(location.search).get('lang') ?? document.documentElement.lang;
export const lang = language==='en'||language==='it' ? language : 'pt-BR';
export const s = copy[lang];
export const providers = [
  { id:'gmail', name:providerNames.gmail, hint:s.gmailHint },
  { id:'icloud', name:providerNames.icloud, hint:s.icloudHint },
  { id:'outlook', name:'Outlook', hint:s.outlookHint, unavailable:true },
  { id:'custom', name:s.custom, hint:s.manualHint },
];
const richCopy = {
  'pt-BR': {
    format:'Formato da mensagem', markdown:'Markdown', markdownHint:'Use **negrito**, *itálico*, # títulos, listas e [links](https://…). A revisão mostra o resultado.', plain:'Texto simples', html:'HTML', bold:'Negrito', italic:'Itálico', underline:'Sublinhado',
    addFiles:'Anexar arquivos', addImage:'Inserir imagem', remove:'Remover', placeholder:'Seu texto',
    fileLimits:'Até 8 arquivos, 2 MiB por arquivo e 3 MiB no total.', invalidFile:'Confira o tipo e o tamanho dos arquivos.',
    htmlHint:'Use a barra de formatação ou edite o HTML. A revisão mostra o conteúdo que será enviado.',
    showImages:'Carregar imagens externas', externalHint:'Carregar imagens externas pode avisar ao remetente que você abriu o e-mail.',
    showText:'Texto simples', showHtml:'Ver formatado', originalColors:'Cores originais', themeColors:'Cores do tema', unavailable:'O envio com formatação e anexos está temporariamente indisponível.',
  },
  en: {
    format:'Message format', markdown:'Markdown', markdownHint:'Use **bold**, *italic*, # headings, lists and [links](https://…). Review shows the result.', plain:'Plain text', html:'HTML', bold:'Bold', italic:'Italic', underline:'Underline',
    addFiles:'Attach files', addImage:'Insert image', remove:'Remove', placeholder:'Your text',
    fileLimits:'Up to 8 files, 2 MiB each and 3 MiB total.', invalidFile:'Check the file type and size.',
    htmlHint:'Use the formatting toolbar or edit the HTML. Review shows what will be sent.',
    showImages:'Load external images', externalHint:'Loading external images can tell the sender you opened this email.',
    showText:'Plain text', showHtml:'Show formatted', originalColors:'Original colors', themeColors:'Theme colors', unavailable:'Sending formatted messages and attachments is temporarily unavailable.',
  },
  it: {
    format:'Formato del messaggio', markdown:'Markdown', markdownHint:'Usa **grassetto**, *corsivo*, # titoli, elenchi e [link](https://…). L’anteprima mostra il risultato.', plain:'Testo semplice', html:'HTML', bold:'Grassetto', italic:'Corsivo', underline:'Sottolineato',
    addFiles:'Allega file', addImage:'Inserisci immagine', remove:'Rimuovi', placeholder:'Il tuo testo',
    fileLimits:'Fino a 8 file, 2 MiB ciascuno e 3 MiB in totale.', invalidFile:'Controlla il tipo e la dimensione dei file.',
    htmlHint:'Usa la barra di formattazione o modifica l’HTML. L’anteprima mostra cosa verrà inviato.',
    showImages:'Carica immagini esterne', externalHint:'Caricare immagini esterne può avvisare il mittente che hai aperto il messaggio.',
    showText:'Testo semplice', showHtml:'Mostra formattato', originalColors:'Colori originali', themeColors:'Colori del tema', unavailable:'L’invio di messaggi formattati e allegati è temporaneamente non disponibile.',
  },
};
export const rich = richCopy[lang] ?? richCopy['pt-BR'];

const actionErrors = {
  'pt-BR':{ failed:'O servidor não concluiu a ação. Atualize a lista e confira.', pin:'Este provedor não permite fixar mensagens. Use o favorito.',
    erase:'Este provedor não permite excluir apenas as mensagens escolhidas. Esvazie a pasta no webmail dele.',
    update:'Esta ação precisa do gateway de e-mail atualizado. Publique-o novamente.' },
  en:{ failed:'The server did not complete the action. Refresh the list and check.', pin:'This provider does not allow pinning. Use the star instead.',
    erase:'This provider cannot delete only the chosen messages. Empty the folder in its webmail.',
    update:'This action needs the updated mail gateway. Publish it again.' },
  it:{ failed:'Il server non ha completato l’azione. Aggiorna l’elenco e controlla.', pin:'Questo provider non permette di fissare i messaggi. Usa i preferiti.',
    erase:'Questo provider non può eliminare solo i messaggi scelti. Svuota la cartella nella sua webmail.',
    update:'Questa azione richiede il gateway di posta aggiornato. Pubblicalo di nuovo.' },
}[lang];
const errors = {
  mail_server_invalid:s.privateServer, mail_server_unavailable:s.serverUnavailable,
  mail_credentials:s.credentials, mail_unavailable:s.unavailable, mail_invalid:s.invalid, mail_rich_unavailable:rich.unavailable,
  mail_action_failed:actionErrors.failed, mail_pin_unsupported:actionErrors.pin, mail_delete_unsupported:actionErrors.erase, mail_update_required:actionErrors.update,
  mail_limit:s.limit, mail_duplicate:s.duplicate, mail_folder_changed:s.folderChanged,
  mail_send_rejected:s.sendRejected, mail_send_conflict:s.sendUncertain, mail_send_uncertain:s.sendUncertain,
};
export const code=(error:unknown)=>String((error as {code?:string})?.code);
const descriptions:Record<string,string>={...messages,...errors};
export const signedOut=(error:unknown)=>['authentication_required','invalid_session','session_expired'].includes(code(error));
export const explain=(error:unknown)=>descriptions[code(error)]||s.loadError;
// A mail server now and then refuses one read and answers the next. Only reads are repeated:
// a write that failed may still have happened.
const transient=['operation_failed','mail_server_unavailable','service_unavailable'];
export async function api<T = unknown>(route:string,method='GET',data?:object){
 const send=()=>requestPraxis<T>(base+route,{method,referrerPolicy:'same-origin',...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
 try{return await send();}
 catch(error){
  if(method!=='GET'||!transient.includes(code(error)))throw error;
  await new Promise(resolve=>setTimeout(resolve,700));
  return send();
 }
}
export type Account={id:string;email:string;label:string;provider:string};
export type Folder={path:string;specialUse?:string;name:string};
type Addresses={name:string;address:string}[];
export type Row={uid:number;from:Addresses;date:string;subject:string;unread:boolean;starred?:boolean;pinned?:boolean};
export type Message=Row & {to:Addresses;cc?:Addresses;replyTo?:Addresses;messageId:string;html:string;text:string;oversized:boolean;truncated:boolean;attachments:{cid:string;imageType:string;index:number;name:string}[]};
export type FilePart={name:string;data:string;size:number;imageType:string|null;cid:string|undefined;width?:number};
export type Draft={to:string;subject:string;inReplyTo?:string|undefined;text?:string;html?:string|undefined;markdown?:string|undefined;cc?:string;bcc?:string;fromName?:string;signature?:FilePart|undefined;files?:FilePart[]};
