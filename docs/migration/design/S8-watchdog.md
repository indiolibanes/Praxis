# Stage 8 — Subscription Watchdog

Base 714b60b. See [inventory](../log/S8-R01.md). Preserve the six views, workflows, styles and the three languages. No server changes.

## Ownership and loading

Only /subscriptions dynamically imports ./Watchdog via fixedReactImports as /assets/subscriptions.js. The entry is built without splitting and uses the preloaded standalone-runtime.js. The middleware already accepts these lowercase paths. Keep /assets/watchdog.js for rollback, never load both. Webmail remains legacy. The server redirects the trailing slash retaining search and returns 404 before hydration with the flag off.

Hydrate the original shell first. The route then sets watchdog-page, html.lang and the localized title followed by “ · Praxis” before painting its content. A static Portuguese first paint remains possible during download. Shell owns the message (hidden on Watchdog), navigation, narrow toggle immediately before nav, aria-controls=watch-global-nav, expanded state retained across 40rem transitions, and the active link. Legacy explicitly reveals this link on the route even before session. Other routes reveal it only with session.watchdog. The shell's career collection_denied guard stays on career routes. Watchdog starts its own optional session read and concurrent data requests as legacy does. A failed session alone does not block data. Real middleware gates paused and unknown identities and the API requires owner/member with an account. Unexpected reader responses cannot grant server writes. Do not add a second session request or show account or mode copy for this route.

One React tree inside Boundary owns .watchdog, header with add, six tab anchors, role=status, section.watch-panel and one native dialog with aria-labelledby=watch-dialog-title. Panel busy during the three-bar aria-hidden skeleton. Failure replaces it with loadError and retry and clears status. Tab reads tab from URL, falls back to overview, preserves every query key, pushes only changes, never replaces. Modified clicks are native. popstate reads the URL without pushing and focuses the tab like a click. No month/day URL contract exists. Month and selected day persist locally until document reload. Day toggles, today selects, arrows clear selection. Keep focus on the activated calendar button and currency select. AND search folds NFD diacritics, trims and lowercases per locale. Update only count (output aria-live=polite) and cards so the search stays focused. Calendar event list is also polite.

JSX replaces all string builders. Text nodes and attributes escape untrusted strings. Restrict image sources to the PNG/JPEG data contract with empty alt, otherwise initials. Keep HTTPS links with noopener noreferrer. No markup parser. Reuse the original label and lang exports, model calculations, money, readers, draft logic and notification APIs. Use UTC for all displayed calendar dates and the configured local day for instants. The copy inventory below is taken directly from watchdog-copy.mjs. Missing keys use their own string. Only en and it select alternate locales.

Uncontrolled fields retain browser validation, file selection, precision, offsets, disabled fields and FormData behavior. Open via showModal once per closed dialog. Detail focuses the first button. Editors focus the first input/select. Native Escape and close return focus where the opener still exists. Closing discards unsaved changes on next open. Failed saves retain fields and report conflict for revision_conflict, saveError otherwise in the editor status or page status. Preserve current editor snapshot including the legacy close path. Refresh remounts the panel, including settings. A successful subscription save clears the query and focuses subscriptions, a case focuses refunds. Ledger and settings keep the tab. No automatic save, mail or cancellation.

## Requests and controls

Prefix /api/praxis-watchdog/v1/. requestPraxis uses Accept application/json, same-origin credentials, manual redirect and no-store. Writes stringify the object with Content-Type application/json. No keys or automatic retries. Capture SHA-256 of normalized synthetic bodies, compare ordered requests by initiation, not arrival time. Generated ids are stable per editor and replaced by tokens for comparison.

- One GET /api/praxis/v1/session alongside nine parallel GETs in order subscriptions, cases, ledger, alerts, settings, evidence, summary, push, digest. Retry repeats the nine. Inbox on entry or successful initial load also reads mail-sources, falling back to disabled on failure. Successful writes repeat the nine and set saved. A failed refresh after a successful editor write can leave the editor closed as on legacy.
- add-subscription, edit-subscription, add-case, edit-case, add-ledger, open-subscription, close-dialog and draft are local. New POST subscriptions {id,data}, cases or ledger {id,data,subscriptionId}. Existing PUT subscriptions/id or cases/id {revision,data}. Settings PUT settings {revision,data}. Exact ordered nested fields and null rules are those of readSubscription, readCase, readLedger and readSettings in watchdog-forms.mjs. Generate a UUID at editor creation. fillDraft uses the selected English or Portuguese template, replaces only request and focuses it. evidence-draft matches one service by sender domain and stages a subscription without a write.
- delete-subscription confirms deleteConfirm then DELETE subscriptions/id {revision} and closes. erase confirms eraseConfirm then DELETE data {confirm:"erase_watchdog_data"}. Dismissal sends nothing. export GET data, one application/json Blob using JSON.stringify(records,null,2), download praxis-subscriptions.json, revoke after 1000 ms, no refresh.
- calendar-day, previous-month, next-month, calendar-today and currency change are local. snoozed/resolved/dismissed PATCH alerts {action,subscriptionId,kind,dueOn,offsetDays,until} with one hour from now in ISO only for snooze, otherwise null. evidence-reviewed/dismissed PATCH evidence/id {state}. source-enable/disable/restart PUT mail-sources {mode,mailboxId,enabled,restart,lookbackDays} with numeric input or 30. Update source items before refreshing.
- push-enable requires configured support. Only its click requests permission, registers /watchdog-sw.js at /subscriptions, waits for activation, reuses or subscribes and PUTs push with subscription.toJSON(). Unsubscribe only a new subscription on failure. push-disable looks up registration and subscription, DELETE push {endpoint}, then unsubscribes. Unsupported shows pushUnavailable. Denial uses saveError.
- Each pending control is disabled until finally. Independent controls may overlap. A late refresh may replace newer data. No global lock, cancellation or latest-only filter is introduced. Hold requests with explicit flags in tests. Separate interception from local persistence.

## Verification matrix

For each locale compare six deep links and clicks, fallback, modified navigation, back/forward, responsive menu, search (Café/cafe, empty), leap day, month boundaries, currency, loading failure and retry. Record labels, focus, classes, live regions, URL, requests, errors, CSP and 390/1200 captures. Exercise new and edited subscriptions/cases, ledger and settings with success and 400/409/503, open and Escape, confirm/dismiss delete and erase, export name, bytes and revocation. Check template switches and draft values, evidence, sources and alerts, unsupported/denied/enabled/disabled push through browser stubs only. Include markup, RTL, long names and non-HTTPS URLs. Check owner/member isolation and denial for reader, unknown, paused, flag off and wrong host. Compare unrelated stored tables. Require route-only loading and no HTML sinks. Generate observations from built main only. Report any unexecuted matrix rows explicitly.
## Clean reference

30 complete main probes at both widths. Chromium 158.0.8127.0, Playwright Core 1.56.1, Node 24.24.0. Bounding boxes use exclusive right and bottom. No Stage 6 exception.

|Capture|Size|SHA-256|Count|Changed pixels|Bounds|Max RGB delta|
|---|---|---|---:|---:|---|---:|
|390-watch-overview.png|390 × 2209|249ff0718133d2a57b695ffde560baa54c62eff6610f8b37c5c5a2e36d5a1b9b|30|0|—|0|
|390-watch-subscriptions.png|390 × 1317|3eecfbad81807d9bb6444be2da3045ed54af38dc63977f728fe39a5a71c93d8b|30|0|—|0|
|390-watch-timeline.png|390 × 1030|b10a71d9aaf7945e738820280956e11ec565ffa2f19147b5b7a13bf0300fba44|30|0|—|0|
|390-watch-inbox.png|390 × 900|d0028a1c513b9f8f443312793cb69fb36cafef2f3b64f96c79c912e860804f45|30|0|—|0|
|390-watch-refunds.png|390 × 900|ff69833d5c64b8ccae0f41e7d1e7d7a89057f9b40605895d3f5bd5048234c125|30|0|—|0|
|390-watch-settings.png|390 × 1264|59570aa7a308544cc4f7338aa2f947c76df45e6ca51647f243578bf9a3300991|30|0|—|0|
|1200-watch-overview.png|1200 × 1672|d83e4c7d61b63707837fcc77e6f29fd4669a5674ba47d31f4d50b6f6d1b5af21|30|0|—|0|
|1200-watch-subscriptions.png|1200 × 941|0f5b2bc89d5ef242a0a47953e8a6d38a00d61f558cdab5321f3c31710a731fcd|30|0|—|0|
|1200-watch-timeline.png|1200 × 1071|0d07c6ddc4a2d4b8a5bb441261cc2b850f0371ae32a4ae3b438cea73da4d215c|30|0|—|0|
|1200-watch-inbox.png|1200 × 900|fb7a315c8672cbe84d2722cfacf8db18aad2c74b6c7385f5606c950798681f51|30|0|—|0|
|1200-watch-refunds.png|1200 × 900|7abb54b914d20faa0893cac28dafbbc5ee7c49c07308959022608b1d237b3ab3|30|0|—|0|
|1200-watch-settings.png|1200 × 1110|32749c265a0ab760ebadf319d4801fd5ab97a2e0d3fc757800a10e0f5106c0c8|30|0|—|0|

## Copy inventory

The keys below preserve all three columns in source order (pt-BR, en, it).

~~~js
const copy = {
  title:['Controle de assinaturas','Subscription Watchdog','Controllo abbonamenti'],
  subtitle:['Acompanhe renovações, cobranças e reembolsos em um só lugar.','Track renewals, charges, and refunds in one place.','Controlla rinnovi, addebiti e rimborsi in un unico posto.'],
  praxisNav:['Menu da Praxis','Praxis menu','Menu Praxis'],
  searchSubscriptions:['Buscar assinaturas','Search subscriptions','Cerca abbonamenti'],
  searchHint:['Serviço, categoria ou plano','Service, category or plan','Servizio, categoria o piano'],
  noMatches:['Nenhuma assinatura encontrada para esta busca.','No subscriptions match this search.','Nessun abbonamento corrisponde alla ricerca.'],
  resultCount:['{n} de {total} assinaturas','{n} of {total} subscriptions','{n} di {total} abbonamenti'],
  nextEvent:['Próxima data importante','Next important date','Prossima data importante'],
  openCalendar:['Ver calendário','View calendar','Apri calendario'],
  overview:['Panorama','Overview','Panoramica'], subscriptions:['Assinaturas','Subscriptions','Abbonamenti'],
  timeline:['Calendário','Calendar','Calendario'], inbox:['Correio financeiro','Financial inbox','Posta finanziaria'],
  refunds:['Reembolsos','Refunds','Rimborsi'], settings:['Configurações','Settings','Impostazioni'],
  add:['Nova assinatura','New subscription','Nuovo abbonamento'], addCase:['Novo caso','New case','Nuovo caso'],
  edit:['Editar','Edit','Modifica'], open:['Abrir','Open','Apri'], save:['Salvar','Save','Salva'],
  close:['Voltar','Back','Indietro'], delete:['Excluir','Delete','Elimina'], details:['Mais detalhes','More details','Altri dettagli'],
  alerts:['Alertas de renovação','Renewal alerts','Avvisi di rinnovo'],
  noAlerts:['Nenhum alerta com vencimento próximo.','There are no upcoming alerts.','Nessun avviso in scadenza.'],
  noSubscriptions:['Cadastre uma assinatura ou uma despesa recorrente para começar.','Add a subscription or a recurring expense to get started.','Aggiungi un abbonamento o una spesa ricorrente per iniziare.'],
  noCases:['Os pedidos de cancelamento, as contestações e os reembolsos aparecerão aqui.','Cancellation requests, disputes, and refunds will appear here.','Le richieste di annullamento, le contestazioni e i rimborsi appariranno qui.'],
  noTimeline:['Nenhuma data registrada nesse período.','No dates recorded in this period.','Nessuna data registrata in questo periodo.'],
  today:['Hoje','Today','Oggi'], tomorrow:['Amanhã','Tomorrow','Domani'], yesterday:['Ontem','Yesterday','Ieri'], days:['Em {n} dias','In {n} days','Tra {n} giorni'],
  renewal:['Renovação','Renewal','Rinnovo'], trialEnd:['Fim do teste','Trial ends','Fine prova'],
  accessEnd:['Fim do acesso','Access ends','Fine accesso'], amount:['Valor','Amount','Importo'],
  unknown:['Indeterminado','Unknown','Indeterminato'], currency:['Moeda original','Original currency','Valuta originale'],
  brl:['Equivalente em BRL','BRL equivalent','Equivalente in BRL'], fxDate:['Data do câmbio','Exchange date','Data di cambio'], fxSource:['Fonte do câmbio','Exchange source','Fonte di cambio'],
  name:['Serviço','Service','Servizio'], logo:['Símbolo do serviço','Service symbol','Simbolo del servizio'], provider:['Provedor','Provider','Fornitore'],
  category:['Categoria','Category','Categoria'], plan:['Plano','Plan','Piano'], email:['E-mail associado','Associated email','Email associata'],
  status:['Status','Status','Stato'], autoRenew:['Renovação automática','Automatic renewal','Rinnovo automatico'],
  nextRenewal:['Próxima renovação','Next renewal','Prossimo rinnovo'], start:['Data da contratação','Start date','Data di inizio'],
  interval:['Periodicidade','Billing cycle','Periodicità'], intervalCount:['Repetir a cada','Repeat every','Ripeti ogni'],
  dayUnit:['Dias','Days','Giorni'], monthUnit:['Meses','Months','Mesi'], anchor:['Dia de referência do mês','Anchor day of month','Giorno di riferimento'],
  last4:['Últimos quatro dígitos','Last four digits','Ultime quattro cifre'], manageUrl:['Link para gerenciar','Management link','Collegamento di gestione'],
  cancelUrl:['Link para cancelar','Cancellation link','Collegamento di annullamento'], source:['Origem','Source','Fonte'],
  confidence:['Confiança (%)','Confidence (%)','Attendibilità (%)'], notes:['Observações','Notes','Note'],
  links:['Comprovantes e documentos','Receipts and documents','Ricevute e documenti'], linksHint:['Um endereço HTTPS por linha','One HTTPS address per line','Un indirizzo HTTPS per riga'],
  yes:['Sim','Yes','Sì'], no:['Não','No','No'], intent:['Minha intenção','My intention','La mia intenzione'],
  undecided:['Indeciso','Undecided','Indeciso'], keep:['Manter','Keep','Mantenere'], cancel:['Cancelar renovação','Cancel renewal','Annullare il rinnovo'],
  active:['Ativa','Active','Attivo'], trial:['Experimental','Trial','Prova'], renewal_soon:['Renovação próxima','Renewal soon','Rinnovo prossimo'],
  cancellation_requested:['Cancelamento solicitado','Cancellation requested','Annullamento richiesto'], renewal_disabled:['Renovação desativada','Auto-renewal disabled','Rinnovo disattivato'],
  cancelled:['Cancelada','Cancelled','Annullato'], expired:['Expirada','Expired','Scaduto'], unexpected_charge:['Cobrança inesperada','Unexpected charge','Addebito inatteso'],
  awaiting_confirmation:['Aguardando confirmação','Awaiting confirmation','In attesa di conferma'],
  info:['Informativo','Informational','Informativo'], attention:['Atenção','Attention','Attenzione'],
  urgent:['Urgente','Urgent','Urgente'], critical:['Crítico','Critical','Critico'],
  snooze:['Adiar 1 h','Snooze 1 h','Posticipa 1 h'], resolve:['Resolver','Resolve','Risolvi'], dismiss:['Dispensar','Dismiss','Ignora'],
  kind:['Tipo','Type','Tipo'], refund:['Reembolso','Refund','Rimborso'], cancellation:['Cancelamento','Cancellation','Annullamento'],
  dispute:['Contestação','Dispute','Contestazione'], recorded:['Registrado','Recorded','Registrato'], requested:['Solicitado','Requested','Richiesto'],
  awaiting_response:['Aguardando resposta','Awaiting response','In attesa di risposta'], approved:['Aprovado','Approved','Approvato'],
  refused:['Recusado','Refused','Rifiutato'], received:['Estorno efetivado','Refund received','Rimborso ricevuto'], closed:['Encerrado','Closed','Chiuso'],
  reason:['Motivo','Reason','Motivo'], chargedAt:['Data e hora da cobrança','Charge date and time','Data e ora di addebito'],
  notifiedOn:['Data do aviso','Notice date','Data di avviso'], contactedAt:['Solicitação enviada em','Request sent on','Richiesta inviata il'],
  deadline:['Prazo informado','Supplier deadline','Scadenza del fornitore'], references:['Protocolos','References','Riferimenti'],
  communications:['Comunicações anteriores','Previous communications','Comunicazioni precedenti'], request:['Texto da solicitação','Request text','Testo della richiesta'],
  response:['Resposta do fornecedor','Supplier response','Risposta del fornitore'], receivedAmount:['Valor efetivamente recebido','Amount received','Importo ricevuto'],
  receivedAt:['Data e hora do estorno','Refund date and time','Data e ora del rimborso'],
  timestampHint:['Com fuso, como 2026-05-20T15:00-04:00','Include a timezone, e.g. 2026-05-20T15:00-04:00','Includi il fuso, es. 2026-05-20T15:00-04:00'],
  templates:['Modelos de comunicação','Message templates','Modelli di messaggio'], draft:['Preencher rascunho','Fill draft','Compila bozza'],
  zone:['Fuso horário','Time zone','Fuso orario'], offsets:['Antecedência em dias','Lead time in days','Preavviso in giorni'],
  offsetsHint:['Separe com vírgulas. Use 0 para o dia do evento.','Separate with commas. Use 0 for the event day.','Separa con virgole. Usa 0 per il giorno dell’evento.'],
  retention:['Retenção de alertas e auditoria em dias','Alert and audit retention in days','Conservazione di avvisi e audit in giorni'],
  export:['Exportar dados','Export records','Esporta dati'], erase:['Excluir dados financeiros','Erase financial data','Elimina dati finanziari'],
  eraseConfirm:['Excluir definitivamente suas assinaturas, alertas, cobranças e casos?','Permanently erase your subscriptions, alerts, charges, and cases?','Eliminare definitivamente abbonamenti, avvisi, addebiti e casi?'],
  deleteConfirm:['Excluir esta assinatura e todo o histórico vinculado?','Delete this subscription and its linked history?','Eliminare questo abbonamento e il suo storico?'],
  load:['Carregando assinaturas…','Loading subscriptions…','Caricamento abbonamenti…'],
  loadError:['Não foi possível consultar suas assinaturas.','Could not load your subscriptions.','Impossibile caricare gli abbonamenti.'],
  saveError:['Não foi possível salvar. Confira os campos.','Could not save. Check the fields.','Impossibile salvare. Controlla i campi.'],
  conflict:['O registro mudou. Atualize a página antes de salvar.','The record changed. Refresh before saving.','Il record è cambiato. Ricarica prima di salvare.'],
  saved:['Registro salvo.','Record saved.','Record salvato.'], retry:['Tentar novamente','Try again','Riprova'],
  ledger:['Histórico financeiro','Financial history','Storico finanziario'], addLedger:['Adicionar lançamento','Add entry','Aggiungi movimento'],
  charge:['Cobrança realizada','Charge paid','Addebito effettuato'], price_change:['Alteração de preço','Price change','Variazione di prezzo'],
  avoided_charge:['Cobrança evitada e confirmada','Confirmed avoided charge','Addebito evitato e confermato'],
  occurredAt:['Data do lançamento','Entry date','Data del movimento'],
  recurring:['Assinaturas acompanhadas','Subscriptions monitored','Abbonamenti monitorati'],
  push:['Notificações do dispositivo','Device notifications','Notifiche del dispositivo'],
  pushEnable:['Ativar neste dispositivo','Enable on this device','Attiva su questo dispositivo'],
  pushDisable:['Desativar neste dispositivo','Disable on this device','Disattiva su questo dispositivo'],
  pushUnavailable:['O envio push está indisponível neste navegador ou ambiente.','Push delivery is unavailable in this browser or environment.','Le notifiche push non sono disponibili in questo browser o ambiente.'],
  digest:['Resumo de assinaturas','Subscription digest','Riepilogo degli abbonamenti'],
  off:['Desativado','Off','Disattivato'], daily:['Diário','Daily','Giornaliero'], weekly:['Semanal','Weekly','Settimanale'],
  priorityEmail:['E-mail autorizado para o resumo','Authorized email for the digest','Email autorizzata per il riepilogo'],
  priorityHint:['Use seu e-mail de acesso à Praxis ou um endereço autorizado para sua conta.','Use your Praxis sign-in email or an address approved for your account.','Usa l’email di accesso di Praxis o un indirizzo autorizzato.'],
  logoUpload:['Logotipo PNG ou JPEG (até 12 KB)','PNG or JPEG logo (up to 12 KB)','Logo PNG o JPEG (fino a 12 KB)'],
  logoRemove:['Remover logotipo','Remove logo','Rimuovi logo'],
  monthly:['Equivalente mensal','Monthly equivalent','Equivalente mensile'],
  annual:['Projeção em 12 meses','12-month forecast','Previsione a 12 mesi'],
  spendMonth:['Gasto no mês','Spending this month','Spesa del mese'],
  spend:['Gasto realizado','Actual spending','Spesa effettiva'],
  future:['Cobranças previstas','Expected charges','Addebiti previsti'],
  converted:['Total convertido','Converted total','Totale convertito'],
  incomplete:['Conversão parcial','Partial conversion','Conversione parziale'],
  unfixed:['{n} assinaturas com recorrência indeterminada','{n} subscriptions with an unknown billing cycle','{n} abbonamenti con ciclo indeterminato'],
  byCurrency:['Por moeda','By currency','Per valuta'], byCategory:['Por categoria','By category','Per categoria'],
  history:['Gastos por mês','Spending by month','Spesa mensile'], uncategorized:['Sem categoria','Uncategorized','Senza categoria'],
  pendingRefund:['Reembolso pendente','Pending refund','Rimborso in attesa'],
  settledRefund:['Reembolso recebido','Refund received','Rimborso ricevuto'],
  avoided:['Cobranças evitadas confirmadas','Confirmed avoided charges','Addebiti evitati confermati'],
  duplicateSubscriptions:['Possíveis assinaturas redundantes','Possible duplicate subscriptions','Possibili abbonamenti duplicati'],
  previousMonth:['Mês anterior','Previous month','Mese precedente'],
  nextMonth:['Próximo mês','Next month','Mese successivo'],
  calendarItems:['Eventos do dia','Events on this day','Eventi del giorno'],
  elapsed:['Há {n} dias','{n} days ago','{n} giorni fa'],
  updatedPrice:['Preço anterior','Previous price','Prezzo precedente'],
  horizon:['{n} dias','{n} days','{n} giorni'],
  upcoming:['Próximos eventos','Upcoming events','Prossimi eventi'],
  followups:['Casos em acompanhamento','Open cases','Casi aperti'],
  review:['Aguardando revisão','Awaiting review','In attesa di revisione'],
  reviewed:['Revisado','Reviewed','Revisionato'], dismissed:['Dispensado','Dismissed','Ignorato'],
  evidenceEmpty:['Os avisos identificados nas contas autorizadas aparecerão aqui.','Notices from authorized mailboxes will appear here.','Gli avvisi delle caselle autorizzate appariranno qui.'],
  sources:['Contas monitoradas','Monitored mailboxes','Caselle monitorate'],
  noSources:['Conecte uma conta no Correio para autorizar a leitura de avisos financeiros.','Connect a mailbox in Mail to enable financial notice scanning.','Collega una casella per attivare il riconoscimento finanziario.'],
  enableSource:['Monitorar','Monitor','Monitora'], disableSource:['Parar leitura','Stop scanning','Interrompi lettura'],
  restartSource:['Reimportar','Reimport','Reimporta'], lookback:['Histórico em dias','Days to import','Giorni da importare'],
  syncPending:['Aguardando leitura','Waiting for scan','In attesa di lettura'], syncFailed:['Sincronização será retomada','Sync will retry','La sincronizzazione riproverà'],
  syncCompleted:['Última leitura','Last scan','Ultima lettura'], evidenceDraft:['Preparar assinatura','Prepare subscription','Prepara abbonamento'],
  ambiguous:['Há informações alternativas. Confira o aviso antes de usar os dados.','The notice contains competing candidates. Review it before using the data.','L’avviso contiene candidati alternativi. Verificalo prima di usare i dati.'],
  trialNotice:['Período experimental','Trial notice','Avviso di prova'],
  payment_failed:['Falha de pagamento','Payment failure','Pagamento fallito'], receipt:['Recibo','Receipt','Ricevuta'],
  invoice:['Fatura','Invoice','Fattura'], signup:['Contratação','Subscription confirmation','Conferma abbonamento'],
  terms:['Mudança contratual','Contract change','Modifica contrattuale'],
  candidateDates:['Datas identificadas','Candidate dates','Date individuate'], candidateAmounts:['Valores identificados','Candidate amounts','Importi individuati'],
  openMail:['Abrir Correio','Open Mail','Apri la posta'],
  inboxPending:['A leitura automática de avisos ainda está indisponível. Continue registrando datas de renovação na assinatura.','Automatic notice scanning is currently unavailable. Track renewal dates in the subscription.','La lettura automatica degli avvisi non è disponibile. Registra le date di rinnovo nell’abbonamento.'],
};
const language = new URLSearchParams(location.search).get('lang');
export const lang = language === 'en' ? 'en' : language === 'it' ? 'it' : 'pt-BR';
const index = {'pt-BR':0,en:1,it:2}[lang];
export const label = key => copy[key]?.[index] ?? key;
~~~
