# Stage 5 Opportunities and assistant handoff

Reference 6388ffc. Keep native links, queries and full loads. The Shell owns session, account, mode, navigation, title, errors and actions. Keep Boundary. The active anchor supplies the initial title and uses page unless app is truthy (location). Even an opportunity detail without app uses page. Detail overrides title with role + “ · Praxis”. LegacyMount owns only the remaining routes. No island in Integrations.

## Reads and ownership

P denotes /api/praxis/v1/ and O denotes /api/praxis-opportunities/v1/. Each document starts one GET P/session. Denial stops there. No request body on GET.

- Feed, handled and detail all start GET O/opportunities (append ?history=1 only for history=1), O/status, P/me/resume and P/me/profile once in this order in parallel after authorization. A rejected profile supplies empty details. Résumé failure disables matching. ownerWrite changes the shell mode. After the group, follow each next sequentially via O/opportunities?offset=N with &history=1 when applicable. The exact legacy guard is next !== null and next < 100000. Show the cap hint for a non-null remainder. Detail then reads O/opportunities/{encoded id} once.
- React renders heading, refresh and history toggle, live feedback, configuration hint, metrics with countUp, permission hint, platform nav with pressed state, native details, preference hint, live count and list. Cards contain the linked row, match, summary, ownerWrite actions, feedback, discard panel and optional submission. Filter input replaces card lifetimes. Fold accents and case without trimming. Intersect platform, seven categorical selects, relevance bands, radarDay minimum and fit. Sort by match, relevance, publication, discovery, company or salary, with discovery tie break. Clear leaves platform and sort alone. No filter fetch.
- Compute experienceMonths and canMatch from the saved résumé and details. Only when ready call matchOpportunity once per loaded item or once on the detail object. Show score and fit, up to three reasons and two gaps, then full nonempty lists on detail. Keep the bar width without injecting a style attribute.
- Refresh disables itself. For manualSync first POST O/sync once with no body or key and manual redirects. Then captureView copies query, selected platform, selects, relevance, date, sort, panel open and fit. Keep idsOf all old items. Repeat the read group and pagination without another session. Replace controls, restore available values, describeSync and describeRefresh using old IDs, new items, runs, configured and radarTime. Restore refresh focus only from that control or body. A failure keeps old results and enables retry.
- Detail owns back, heading, facts, match, text blocks, sources (only HTTP(S) without credentials, noreferrer), management and editor sibling, then timeline. Show discard reasons only for owner manual updates with discarded state and nonblank reason. Linked records disable state and expose the application URL.
- Integrations renders the original shortcuts and Curator heading, GET O/status once, configuration, run summary and timeline, then owner diagnostics only on success. Handoff has no data requests after session.
- S4-03 exceptions without role=status are the static .praxis-feedback “O descarte é uma decisão pessoal, não uma rejeição pelo empregador.” inside each card panel and the same paragraph inside the detail reason panel. Keep both unchanged. Require status on the feed count, reload feedback, card and management feedback, submission and suggestion feedback and handoff summary. Metrics and hints are static.

## Human actions and requests

One request per accepted action unless specified. Discard expands and focuses the required 1000-character reason. Cancel clears it, collapses and restores focus. Detail select toggles its panel. Blank required reasons refocus without writing.

| Action | Body in construction order |
| --- | --- |
| POST O/opportunities/{id}/decision | key, revision, confirmed true, decision, then personal_notes only on detail, then trimmed reason only for discard. Card confirms discard. Detail changes to selected or discarded send select or discard. Discarded to evaluating sends restore. |
| PATCH O/opportunities/{id} | No key by legacy design. revision, state, personal_notes and optional discard_reason for a discarded record with a new reason. Linked or already submitted with submitted selected sends only revision and personal_notes. Other non-decision transitions use PATCH. |
| Prepare, applied card or save new submitted state | GET P/lifecycle once. Enabled opens a draft or submitted form. Prepare refuses an existing open form after the probe. No prepare on linked, discarded, submitted, closed, archived or unavailable closed items. No implicit save of notes. |
| Draft suggestion | GET P/draft-suggestion once on draft mount. Enabled explicit request POSTs role from opportunity, no key. Apply fills blanks only. |
| Form save | POST P/lifecycle with tool praxis_upsert_application or praxis_confirm_application and arguments key followed by the fingerprint fields below. Collision triggers one praxis_get_application with arguments id only. |

Decision controls start with empty key state. Fingerprint JSON.stringify of the decision values alone. Generate crypto.randomUUID on first valid click or change from the immediately previous values. Keep across errors, validation and identical retries. A → B → A generates three keys. Recreating the card or document resets it. Disable card applied, discard, save, cancel and reason during discard, or detail save while writing. Restore previous availability on error. Success calls location.reload().

SubmissionForm receives opportunity id, revision and role. Hide manual identity. Focus date or Add, then the new question when adding. Fingerprint order is existing id and revision if present, answers, opportunity_id, opportunity_revision, status preparing for new draft or confirmed true and submitted_at (date or null) for submission, optional professional_intro, cover_letter, submission_evidence, requested_salary, currency, salary_period, selected_skills. Keep question_id and expected_version_id or question and all Stage 4 validation, checkbox, existing record, options and previous-fingerprint rules. Only an explicit retry after lookup sends the new guard. Success uses location.assign to the application detail.

## Failure feedback

| Condition | Message and control |
| --- | --- |
| Blank reason | Informe o motivo do descarte. No write. |
| opportunity_already_applied | Esta vaga já tem candidatura. Abra a candidatura para revisar o processo. Retry enabled. |
| revision_conflict | A vaga foi atualizada em outra sessão. Recarregue a página para continuar. Retry enabled. |
| invalid_transition | A situação atual da vaga não permite essa ação. Retry enabled. |
| Other decision failure | Não foi possível atualizar a vaga. Tente novamente. Retry enabled. |
| PATCH failure | Não foi possível salvar. Recarregue e tente novamente. Retry enabled. |
| Draft blocked or unavailable | Conclua ou cancele o formulário aberto para esta vaga. / O rascunho de candidatura está indisponível nesta sessão. / Não foi possível abrir o rascunho. Keep control. |
| Submission probe | O registro de candidaturas está indisponível nesta sessão. / Não foi possível abrir o formulário. Keep control. |
| Detail form opens | Use o formulário de envio. Para salvar notas da oportunidade, faça isso antes de registrar a candidatura. |
| Session or reads | Use web/praxis/http.js messages by JSON error or non-JSON 401 authentication_required, 403 collection_denied, 405 read_only, 429 rate_limited, 503 service_unavailable, otherwise operation_failed. Shell retry for initial errors. Sync maps redirect or 401 to authentication_required, 503 to service_unavailable and other failures to operation_failed. Network fallback and any successful sync prefix on refresh. |
| Submission and suggestions | Inherit the full S4-applications feedback table including unchecked, existing_application and submission_date_conflict. |
| Handoff | Lendo arquivos… disables actions. Não foi possível ler os arquivos escolhidos. restores them. Empty send shows Escreva o pedido ou escolha ao menos um arquivo. Too large shows Grande demais para um envio; divida em partes. Copy rejection recommends download. Blocked popup after copy recommends manual opening. |

## Local handoff and assets

React owns template, request, file and folder inputs, summary, disclosure with 6000-character preview, destination buttons and download. Use the existing core constants and functions. Check blocked relative name, MAX_FILE_BYTES then looksBinary before decoding. Preserve skipped reasons and sort included files. buildPackage calls redact on request and decoded file text before token estimate, preview, clipboard and Markdown Blob. The handoff also runs the complete Markdown through the same redactor so source and skipped filenames are covered. Consecutive file selections keep the latest request. Compare against MAX_PACKAGE_CHARS. Only a click with content and within limit initiates clipboard and window.open(destination, '_blank', 'noopener') synchronously, before waiting on either. Download waits for reading and uses the same package even when too large for clipboard. Revoke the object URL. No upload. Tests intercept destinations locally.

Use fixed lowercase route imports, a single preloaded standalone-runtime.js and existing allowlist. Remove the integration build entry. Keep duplicate route-local modules bundled locally if sharing would create a second unnamed runtime chunk. Keep legacy sources and lazy Radar and PDF intact.

## Two-tree scenarios

Run the unchanged 60 Applications cases plus these named browser cases. Capture ordered requests, control state, DOM, focus, title, messages and navigation. Use fresh previews with real handlers and synthetic SQLite. Inject only special data, capability states and failures.

1. feed — real filters, platform, sort, date, clear, refresh persistence and wording.
2. handled — history pagination, held parallel reads, unknown fields, matching and fit.
3. no-profile — rejected résumé, no match, read only.
4. sync — manual refresh success and failure.
5. denial — missing role and no opportunity reads.
6. detail — safe sources, owner and curator history, linked notes.
7. decision — cancel, blank, lost committed response, retry and persisted single effect.
8. keys — decision errors, changed reason, previous fingerprint and disabled state.
9. conflict — two contexts, stale decision after a real PATCH.
10. transitions — select, restore, PATCH and failures.
11. draft — identity, suggestion role, guard, payload and real invalid_input response.
12. submitted — state entry, unchecked gate, collision, retry and property order.
13. integrations — status, diagnostics and empty history.
14. handoff — templates, files, redactions, skipped entries, synchronous destinations, byte-exact download and no network.
15. limits — empty request, oversized package, clipboard failure and download.
16. card-submission — real checked save and application navigation.

17. disabled-lifecycle — both entry points refuse disabled capability and send no write.

18. lost-filter-options — refresh drops a saved category and the profile match sort. Preserve the native no-selection state and discovery tie break.
