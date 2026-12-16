# Recruiter replies in Praxis

Proposal for owner review. The [starting point](log/MA-R01.md) already has a reader, reply composer, application history and a guarded lifecycle. No new mail retrieval, automated decisions or sending service is proposed.

## Four decisions before implementation

1. Retain identifiers and a scoped digest only. Omit sender, subject and receipt time. The tradeoff is that history shows a mailbox and a short reference instead of a searchable message summary. The recorded event time is confirmation time, never a guessed receipt date.
2. Use the exact conservative rules below in the open reader only. The inbox gets no new labels or message fetches. Ambiguity always leaves manual choice available.
3. Allow a link to a closed application for reference. Never reopen it or change its status from mail. Reopening, if available, stays a separate application action.
4. Approve the nine editable starting texts below. No automatic signature, unverified availability, quoted message or automatic knowledge selection.

## Data and identity

Proposed migration 0015_mail_application_links.sql. Add a UNIQUE index on applications(account_id,id) so SQLite can enforce a composite parent key. The current global id primary key alone cannot enforce account equality. One praxis_mail_application_links table:

- account_id from the verified session, mailbox_id for the owned active Webmail account, application_id for a non-merged application, message_ref as exactly 64 lowercase hex characters. All required. Primary key (account_id,message_ref). Foreign keys only to praxis_accounts(id) and applications(account_id,id), with restricted deletion. Index (account_id,application_id,message_ref).
- link_id is a fresh UUIDv4 from the explicit linking action. UNIQUE(account_id,link_id). A positive integer revision starts at 1. A nullable confirmed_event_id records one completed event per live link. No stored message timestamp, text, classification, sender, subject, attachment, raw header, URL, quote or draft. No free-text description for this event. Logs and error payloads omit message identifiers and user inputs.
- Hash the UTF-8 JSON array ["praxis-mail-link-v1",mailboxId,trimmedMessageId] in the reader. Preserve case and angle brackets. Require a single syntactically valid bracketed identifier with no internal whitespace or control characters and at most 998 bytes. The server scopes every lookup by the resolved account and mailbox. Never expose the Praxis account id to construct a hash. A digest is pseudonymous and can be forged. Treat it as a user annotation, never evidence of delivery, identity or permission. Missing or ambiguous identifiers disable linking and offer manual application history instead. Never substitute mutable folder or UID alone.
- Check ownership of the mailbox and application on every request, including replay. Exclude merged records. For a merged application, message lookup in the owned mailbox returns only linkId, revision and merged=true. Offer explicit unlink only. Preserve history and require a new manual link. After mailbox removal hide inaccessible references and allow the application owner to remove the orphan by link id without exposing mailbox data. Never transfer links to a replacement mailbox. Unlink deletes the mapping, preserves confirmed history and invalidates stale actions. Re-linking starts a new identity. Warn that an earlier event remains. Do not silently move a link.

## Additive standalone API

Use /api/praxis-mail-links/v1 with exact canonical paths. Gate on the standalone production origin and branch, verified active owner or member, existing Webmail configuration, database and PRAXIS_MAIL_LINKS_ENABLED exactly true. Default off. Preserve Access, rate and same-origin checks. A separate standalone write allowlist will be necessary in src/share-gate.mjs. The previous Limits permission covers only Limits. Do not borrow it or change Share behavior. Require review of the new exact method/path rules before implementation.

Use same-origin private no-store responses. Mutations require application/json, valid UTF-8, at most 4096 bytes read incrementally, exact keys, canonical UUIDv4 request ids, existing bounded id validators and positive safe integer revisions. Reject duplicate or unexpected fields, queries on mutations, trailing slashes and alternate methods. Never accept account, source, sender, subject, message content or arbitrary event text.

- GET /links?applicationId=… lists up to 50 references in link_id order with optional exclusive cursor. No cross-account totals. POST /lookup accepts mailboxId and messageRef for a single opened message to keep the digest out of URLs. It is read-only and returns a minimal link or null.
- POST /links accepts requestId (link_id), mailboxId, messageRef, applicationId. Conditional insert against owned parents. Return 201, or 200 for identical replay. Different target or reused id with different data returns 409. Never overwrite another association. Deduplication lasts for the live link. Never replay an old request automatically after unlink or uncertain results.
- DELETE /links/{linkId} requires revision and confirmed=true. Remove only the matching account, id and revision. Missing/foreign is 404, stale is 409. Refresh on conflict.
- POST /links/{linkId}/events requires requestId, linkRevision, applicationRevision, confirmed=true and status (null records a reply without transition). Show the old and proposed status, application number, company and role before asking. No application write during linking, scoring, preview, drafting or sending.
- Reuse application-lifecycle.mjs internally. Its existing status command rejects extra fields and its event source is hardcoded. Add a dedicated internal mail operation with a server-selected source of mail, keeping existing callers and their schemas intact. One guarded batch must check the same live link, mailbox, active account, non-merged application and both revisions, append the event, advance application and link revisions and mark the link confirmed. Use the existing account-scoped idempotency mechanism with a separate operation namespace and canonical payload. Identical retry returns the original result without another event. Conflicting key, second confirmation, concurrent edits or unlink must leave no partial event. Never use a second independent write to retag history.
- Reuse lifecycle submission checks. Never infer submitted_at. For a submitted or active application intersect current permitted transitions with screening, interview, technical_assessment, offer, rejected and closed_without_response. Never infer closure without response from a received message. Keep it manual only where the lifecycle permits. Reject status changes from rejected, withdrawn, hired, archived, closed_without_response or merged records, including crafted requests. Never move backwards automatically.
- Preserve existing error conventions for malformed input (400), authentication (401), origin/account (403), foreign or missing resources (404), denied methods (405), conflicts (409), rate limiting (429) and missing configuration or storage (503). No fallback to another account.

## Deterministic matching and classification

Use only already available sender domain and subject in memory plus the authenticated person's applications. Normalize comparison strings with Unicode NFKD, remove combining marks, lowercase and split punctuation into spaces. Match whole words and contiguous phrases. No fuzzy matching, remote lookup or body analysis.

Award 3 points for the exact normalized company name in the subject (at least four letters), 2 for the complete role (at least two meaningful words), 2 for a non-public sender domain label exactly matching the compact company name (at least four letters). Ignore shared mail and recruiting domains including gmail, outlook, yahoo, icloud, linkedin, indeed, greenhouse and lever. Never use a job board URL as the employer domain. Require at least 3 points. Show at most three suggestions ordered by score then application number, with reasons. Never preselect a match. A tie requires selection. Offer manual search across all owned applications even with no score.

Display “Ligado a candidatura” / “Linked to application” / “Collegato alla candidatura” for a verified link. Otherwise show “Possível retorno de candidatura” / “Possible application reply” / “Possibile risposta alla candidatura” only for a qualifying match and a single unambiguous signal. Otherwise show no label. Never persist labels.

| Suggested status | pt-BR | English | Italiano |
| --- | --- | --- | --- |
| screening | em triagem, análise do seu perfil | application under review, screening call | candidatura in valutazione, colloquio conoscitivo |
| interview | convite para entrevista, agendar entrevista | interview invitation, schedule an interview | invito al colloquio, fissare un colloquio |
| technical_assessment | teste técnico, desafio técnico | technical assessment, coding challenge | test tecnico, prova tecnica |
| offer | proposta de contratação, oferta de emprego | job offer, offer of employment | proposta di assunzione, offerta di lavoro |
| rejected | não seguiremos com sua candidatura, candidatura não selecionada | application unsuccessful, not moving forward with your application | candidatura non selezionata, non daremo seguito alla candidatura |

Suppress all suggestions for no-reply, noreply, donotreply, do-not-reply or mailer-daemon senders, newsletter, unsubscribe, cancelar inscrição, annulla iscrizione, resposta automática, automatic reply, out of office, risposta automatica, candidatura recebida, application received or candidatura ricevuta. Suppress conflicting signals, forwarded subjects and negated invitations. A specific rejection phrase takes precedence over generic negation only within that phrase. Never equate silence, a rejection or a polite decline with another status. A linked reader may display one suggestion only after lifecycle filtering.

## User controls and accessibility

Reader actions: “Vincular à candidatura” / “Link to application” / “Collega alla candidatura”, “Registrar retorno” / “Record reply” / “Registra risposta”, “Desvincular” / “Unlink” / “Scollega”, “Preparar resposta” / “Draft reply” / “Prepara risposta”. Application detail lists linked references and confirmed history separately. Readers get an explanation and no controls or link requests. An unavailable mailbox must not trigger a provider lookup.

Use labelled search and radio controls with a visible reason, explicit confirmation and keyboard cancellation. Focus the dialog heading on entry, keep status and errors inside the active dialog, return focus to the invoking control or surviving section heading and retain choices on rejection. Disable only the pending action and guard double activation synchronously. Scope late results to the original account, view, message and dialog generation. Refresh from the server on return. Never replace a newer draft. Test at 390 and 1200 px in each language.

## Proposed reply text

Choose the language explicitly. Resolve the existing reply recipient and thread using MailReader, then open the existing Composer. Insert only individually selected saved answers after preview. Require replacement of both bracketed time slots with dates, times and time zones before review. No automatic calendar access. The existing review remains mandatory with one stable requestId, a single-use claim, no send on Enter and no automatic retry on uncertainty.

| Purpose | pt-BR | English | Italiano |
| --- | --- | --- | --- |
| Acknowledge | Olá! Agradeço o retorno. Recebi a mensagem e fico à disposição para os próximos passos. | Hello! Thank you for getting back to me. I received your message and am available for the next steps. | Buongiorno, grazie per la risposta. Ho ricevuto il messaggio e resto a disposizione per i prossimi passi. |
| Propose times | Olá! Agradeço o convite. Tenho disponibilidade em [opção 1] ou [opção 2]. Algum desses horários funciona para vocês? | Hello! Thank you for the invitation. I am available at [option 1] or [option 2]. Would either time work for you? | Buongiorno, grazie per l’invito. Sono disponibile [opzione 1] oppure [opzione 2]. Uno di questi orari può andare bene? |
| Decline | Olá! Agradeço o convite e o tempo dedicado à minha candidatura. Decidi não prosseguir neste processo seletivo. Desejo sucesso à equipe. | Hello! Thank you for the invitation and for considering my application. I have decided to withdraw from this selection process. I wish the team every success. | Buongiorno, grazie per l’invito e per il tempo dedicato alla mia candidatura. Ho deciso di ritirarmi dalla selezione. Auguro buon lavoro al team. |

## Verification plan

Keep all five existing observations, the e91616eb baseline and the complete coverage gate intact. With the feature disabled, require identical DOM, text, requests and route assets. Use an explicitly enabled synthetic fixture for new controls and a new reviewed reference. Earn each coverage marker after its assertions. Test omission, duplication and missing completion. No change to CSP, dependencies, Workers, Share, MCP or other products.

In disposable checkouts introduce each defect separately, require its intended assertion to fail, restore in finally, rebuild and prove green. Include stored body, attachment, quote, filename or secret, cross-account link or event, missing account gate, preview acceptance, disabled flag, duplicate link, stale overwrite, automatic transition, closed application change, automatic reply classification, unreviewed send, Enter send, changed retry id, missing localized text in each language, lost route or inventory entry and widened connect-src. Check SQLite foreign keys, races, exact byte bounds, mobile focus and late navigation. Compare paired RGBA without tolerance and retain controls for the historical Watchdog paint issue.

Stop here. No implementation until the owner answers all four decisions.
