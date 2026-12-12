# Stage 4 Applications

## Route and interaction requests

All endpoints below are under `/api/praxis/v1/`. Retain the standalone HTTP adapter for reads and the unchanged `lifecycle()` transport for lifecycle calls. The latter parses JSON even on an unsuccessful HTTP status and returns it if it carries `error`. A POST body has exactly `tool: 'praxis_' + name` and `arguments`. JSON property order is immaterial to the server. Keep the legacy construction order within each browser fingerprint.

| Route or action | Method and endpoint | Frequency, order and arguments |
| --- | --- | --- |
| Open the list, including absent or empty `app` | GET `applications?offset=0`, GET `session` | Start records first and session immediately afterward in the same turn. Follow the returned `next` sequentially while truthy and below 1000. Stop rendering on either failure. |
| List authorized and records resolved | GET `lifecycle` | Once, with no body. Paint the heading first. Show write actions iff the answer has truthy `enabled`. A rejected probe acts as disabled. Then render filters, count and rows. |
| Change a filter, open or cancel either list form | None | No refetch. Accepted switches replace the form instance, including a switch to the same type. A draft starts its own suggestion probe. |
| Open a detail | GET `applications/<encoded app>`, GET `session` | Start detail first and session immediately afterward. If both resolve and the session permits Praxis, show the detail. |
| Detail reaches the editor slot | GET `lifecycle` | Once without a body. Only an enabled response adds the editor. Launch this after rendering the questions heading, before processing question versions, even if a later detail field is malformed. |
| Activate original, download, history, back, or an application row | Browser link | Original is permitted when HTTP(S) and without URL credentials. Download GET `applications/<encoded id>/markdown`, same native download attribute. History is a fragment. Back and record links are full document navigations. |
| Copy a version | Clipboard | One `writeText` call on click, with feedback beside the same version. |
| Open a draft form | GET `draft-suggestion` | Once per form, with same-origin credentials. No probe for a submitted form. Show controls only on an OK response with truthy `enabled` while the form is present. |
| Ask for a suggestion | POST `draft-suggestion` | One for a nonblank trimmed role, as `{ role }`. Disable only the suggestion button until completion. Recheck the current role before displaying and before applying. Applying fills only blank fields and makes no request. |
| Save a draft | POST `lifecycle`, `upsert_application` | One per valid explicit click. Send `key`, `answers`, new identity and `status: 'preparing'` for new records, or `id` and `revision` for existing records. Include optional evidence, salary, skills, introduction and letter per the rules below. |
| Record or complete submission | POST `lifecycle`, `confirm_application` | One per valid explicit click with the same shared fields and `confirmed: true`, `submitted_at: date.value || null`. Identity only on a new record. |
| Handle `existing_application` from either form | POST `lifecycle`, `get_application` | One immediately afterward, with `{ id: data.id }` and no key. Replace the active identity guard and question options if a record is returned. No second write until another explicit click. |
| Open answer editor, switch question | None | Apply local data and focus changes. |
| Save a version | POST `lifecycle`, `save_application_answers` | One per valid explicit click, with `key`, `id`, `revision` and a single-element `answers` list. |
| Find duplicates | POST `lifecycle`, `find_duplicates` | One per click, with `{ id }` and no key. Clear the shared editor panel immediately. Repeated clicks may overlap and append results in completion order. |
| Incorporate a matching record | POST `lifecycle`, `merge_duplicates` | One per accepted native confirmation, with `key`, `source_id`, `target_id`, `source_revision`, `target_revision`, `confirmed: true`. Only a match with `evidence === 'job_identity'` has this control. |
| Successful save or merge | Full document load | `location.assign('?view=applications&app=' + encodeURIComponent(data.id))`. The new document makes its normal detail requests. |

An answer row uses either `question_id` and `expected_version_id: current_version_id ?? null` or `question`. Keep its untrimmed `content`. Form answers are `draft`, `submitted` for an explicitly marked exact text, or `unverified`. Version edits are `draft` or `unverified`. The exact-text checkbox is disabled and cleared for an existing submitted version. The submission checkbox is a separate, required human action.

On a new application, include nonblank trimmed `company`, `role`, `platform` and `job_url` only. Include nonblank `professional_intro` and `cover_letter` untrimmed, or send `null` when clearing nonempty saved draft fields. Include evidence as `submission_evidence: [evidence]` when nonblank. Include valid salary as numeric `requested_salary`, uppercase trimmed `currency` and trimmed `salary_period` only when the amount has a value. Include `selected_skills` when the text is nonblank, split on line endings, trim each entry and omit blank entries. Send an empty array when clearing a previously nonempty draft skills list.

## Ownership, focus and navigation

| Region | Owner and behavior |
| --- | --- |
| Static document, shell hooks, nav, mode, account pill, actions, results container, install | Keep the stage 3 shell and session adapter. Set the Applications nav link to `page` on the list and `location` for a truthy `app`, before requests finish. Initially use the Applications title. A detail reaching its heading sets `<role> · Praxis`. Keep the heading, nav, message and retry actions on failures. The middleware already redirects `/career` aliases with their query. |
| List results | React owns heading, optional action strip and editor slot, filters, count and row markup. Use the shared status labels, date formatter and records loader. Sort distinct truthy platform names with `localeCompare('pt-BR')`. Combine search, platform and status by intersection. Fold search accents and case across role, company and platform. Keep the count live and preserve empty and singular wording. |
| Detail results | React owns the back link, heading, facts, actions, text sections and editor slot, question/version disclosures, copy feedback, merged records, timeline and truncation hint. Process data in the legacy order in a guarded callback. Preserve partial content produced before a malformed field and send the shell failure through `fail`. Keep native disclosures and their user's open state. Keep the Boundary for unexpected React failures. |
| Submission panel | React owns the original div, labels, inputs, buttons, answer rows and live feedback. Focus company, date, or the Add button in that precedence when opening. After adding a row focus its new question input, including row 20. A selected question hides the new-question label. The cancel button removes the form. |
| Answer and duplicate panel | React owns the shared editor and feedback, separate from the submission slot. Edit answers focuses the question select. A selection preloads its current version and hides the new-question label. Duplicate searches and version saves keep their existing focus behavior. |
| Other routes | The existing entry and LegacyMount retain ownership. Opportunities imports the unchanged `lifecycle` and `submissionForm`, including its existing opportunity argument. The existing helper exports remain available to Accounts, Profile, Résumé and Handoff. |

Use uncontrolled native inputs for the form fields and suggestion fills. Assign initial values to DOM properties and read through refs to preserve native `value`, `valueAsNumber`, `checkValidity()`, selection, input limits and focus. React state describes which fields or options are present, which controls are enabled and which feedback is rendered. Retain native button types and labels. The list can hold filter values as state while keeping its native search and select controls. Separate the application entry from the shared shell with a route-triggered import and share the React runtime through the existing build.

The application form accepts a draft flag, optional existing record and its question catalog, and a cancel callback. Stage 5 would also need an opportunity input with `id`, `revision` and `role`, together with the existing linked record and questions when present. Its branch would hide manual identity fields, source the suggestion role from the opportunity and add `opportunity_id` and `opportunity_revision`. This stage implements the application-list and application-detail routes only.

## Write controls and revision state

| Event | Key state | Revision state |
| --- | --- | --- |
| Form or write button mounts | No previous fingerprint or key. Each form save, answer-version button and individual merge button owns its own state. | Existing form and detail controls start from the fetched record. A new form has neither `id` nor `revision`. |
| Button click fails validation or confirm is dismissed | Preserve the stored fingerprint and key. Send no request. | Preserve record and question guards. |
| Valid click with changed fingerprint | Generate one `crypto.randomUUID()`. Store it and the JSON string immediately before the request. | Compute fields from the record guard and selected question snapshot. |
| Valid click with the identical previous fingerprint | Reuse the key, including after HTTP failures, malformed replies and thrown requests. | Reuse unchanged guard values. |
| Existing record comes back after the collision lookup | Keep the key until the next valid click. Its evolved fingerprint triggers a new key. | Switch to the returned item id and revision, disable manual identity fields, replace question options and prefill only an empty submission date. Restore each select's previous value using the native select setter. |
| Form closes or panel is replaced | Discard that control's state. A new control starts empty. | New controls use the detail's original record and question snapshot. |
| Write succeeds | Full load discards the document's control state. | The destination requests its current data. |

The list and detail submission switches show native confirm with `Trocar de formulário e descartar os campos ainda não salvos?` whenever the target slot already has a form. Rejecting preserves fields and sends no request. Each merge attempt shows native confirm with `Incorporar a candidatura #N nesta candidatura?`. Rejecting leaves key state unchanged and sends no write. A merge requires both revision fields and explicit confirmation.

## Feedback and control state

| Condition | Exact feedback | Control outcome |
| --- | --- | --- |
| Submission checkbox unchecked | Confirme que a candidatura já foi enviada. | Save remains enabled, no request |
| Missing company or role, or invalid URL | Informe empresa, cargo e, se disponível, um link válido da vaga. | Save remains enabled, no request |
| Incomplete used row | Preencha a pergunta e a resposta em cada linha usada. | Save remains enabled, no request |
| Invalid salary, currency or period | Informe valor, moeda e periodicidade válidos. | Save remains enabled, no request |
| Valid submission or draft request starts | Salvando… | Disable save during the request chain |
| Collision lookup has no item | Abra a candidatura existente antes de continuar. | Re-enable save |
| Collision lookup returns item and questions | Já existe uma candidatura para esta vaga. Revise as perguntas e salve no registro existente. | Re-enable save, manual identity disabled |
| Submission date conflict | A data informada difere da registrada. Confira a data antes de salvar. | Re-enable save |
| Other draft error | Não foi possível salvar o rascunho. Recarregue a página se o registro tiver mudado. | Re-enable save |
| Other submission error | Não foi possível registrar o envio. Recarregue a página se o registro tiver mudado. | Re-enable save |
| Thrown or malformed lifecycle write response | Falha na comunicação. Tente novamente. | Re-enable the initiating write button |
| Incomplete version fields | Preencha a pergunta e a resposta. | Keep save enabled, no request |
| Version or merge response has an error | A operação não foi concluída. Recarregue se o registro tiver mudado. | Re-enable initiating control |
| Duplicate search pending | Buscando possíveis duplicatas… | Search remains usable |
| Duplicate search empty | Nenhuma possível duplicata encontrada. | Search remains usable |
| Duplicate search nonempty | Esta candidatura será mantida. Confira a vaga e a data antes de incorporar outro registro. | Offer the merge action only for job identity evidence |
| Duplicate search weak match | Empresa e cargo semelhantes. Falta confirmar a identidade da vaga. | Render the evidence note |
| Duplicate search throws or its items cannot be read | Não foi possível consultar duplicatas. | Search remains usable |
| Suggestion requested without a role | Informe o cargo para pedir uma sugestão. | Keep suggestion button enabled |
| Suggestion pending | Consultando seu perfil e histórico… | Disable suggestion button until completion |
| Role changed before result or apply | O cargo mudou. Peça uma sugestão para o cargo atual. | Enable suggestion, discard stale preview on apply |
| No AI suggestion | A IA não encontrou dados salvos relevantes para esta vaga. | Enable suggestion |
| No saved profile suggestion | Ainda não há dados profissionais para reaproveitar. Você pode preencher Meu perfil na sua conta. | Enable suggestion |
| Profile / AI / other suggestion | Sugestão com os dados do seu perfil. Revise para esta vaga. / A IA selecionou estes dados. Confira se ainda estão atualizados. / Encontrei dados salvos. Confira se são relevantes para esta vaga. | Enable suggestion, show same source and preview |
| Suggestion request thrown, malformed or unsuccessful | Não foi possível buscar uma sugestão. Você pode preencher o rascunho manualmente. | Enable suggestion |
| Apply suggestion | Revise os dados preenchidos e salve o rascunho quando estiver pronto. / Os campos disponíveis para esta sugestão já estão preenchidos. | Focus first filled field when one exists |
| Detail or records read fails | Existing `web/praxis/http.js` shell failure by code, falling back to the network message | Retain navigation, title state and retry links |

The draft AI notice is `Se o seu perfil estiver vazio, a IA da Cloudflare pode comparar o cargo com apresentações e competências de candidaturas anteriores.` Version copy reports `Texto copiado.` or `Não foi possível copiar. Selecione o texto para copiá-lo.` Read API values in the callback where error handling lives. Stage 3's existing authorization, data and lifecycle assertions remain in place.

## Scenario inventory

Use an isolated real preview with a synthetic database. Inject extra data through Playwright response interception. Use real handlers for ordinary reads, the opportunity coexistence flow and a synthetic save followed by a reload that reads the stored record. Each family compares visible shell and local messages, action presence, result markup and text, control values, focus, navigation, page errors, dialog text and ordered API methods, paths and decoded JSON bodies. Normalize random IDs and keys in first-appearance order after asserting key identity on the raw requests. Keep recognized asset differences separate.

| Family | Cases |
| --- | --- |
| List | All 13 status labels and an unknown status; accented and mixed-case filtering with a whitespace-trimmed query, platform and status; zero, one and multiple results; Portuguese sorting and repeated platform; Unicode and HTML-looking fields; missing and null optional fields; empty list; three sequential pages; null and missing items; null record entry; empty app parameter; repeated query keys and the legacy career alias. |
| Detail | With and without salary and original URL; unsafe URL scheme and credentials; Markdown download attributes and a real synthetic download; missing and null optionals; long and HTML-looking text; empty, missing, null, invalid and array skills JSON; array evidence; absent, null and empty questions, versions, events and merged records; null child entries; submitted/current/other disclosures; copy success and failure; merged record links, event order and truncation. |
| Session and reads | Owner, member, read-only with disabled lifecycle, missing and null roles, authenticated account lacking the Praxis role, lifecycle disabled, malformed lifecycle status and network abort. For list and detail exercise HTTP 401, 403, 405, 429, 500 and 503, malformed JSON, aborted reads, a held session with an early record reply and a held record reply with an early session. Check requests, feedback and absence of write controls under denial. |
| Submission | Empty checkbox; missing identity; invalid URL; different field limits and selections; optional date as null or value; empty and incomplete answer rows; 20-row limit; fresh and existing questions; exact checkbox and already-submitted versions; salary step/currency/period; skills split and clearing; draft and confirmed payloads; switching and cancel with focus; existing record lookup present and missing; date conflict; other errors; non-OK code-bearing JSON and aborted/malformed replies; unchanged, changed and re-created control key behavior; full navigation on successful draft and submission. |
| Draft suggestion | Disabled, rejected or malformed probe; AI notice; blank role; profile, AI and other result methods; no suggestion with and without AI; invalid and aborted replies; apply to empty vs filled fields; changed role during the request and after the response; switch while request is pending. |
| Detail editor | Submitted and preparing actions; edit existing draft; complete existing submission; answer editor focus and prefill; new and existing version writes, null and non-null expected version, exact revision, local validation, unchanged and changed payloads and re-created control; all error and re-enable paths. |
| Duplicate workflow | Empty and mixed evidence; missing and null items; failed request; delayed and out-of-order searches; dismissed and accepted native gate; distinct revisions, per-button key reuse and new instance; failure and success navigation. |
| Coexistence | Opportunities legacy entry requested once, list and opportunity detail, opening its distinct legacy submission form with a synthetic opportunity. Apps entry absent there. Applications routes request the application chunk and no career legacy dispatcher. Check reduced motion and an ordinary entrance-motion pass. |

Plant mutations in disposable copies for key reuse, key regeneration, every revision guard, each native gate, the explicit submission checkbox and write feedback. Record the assertion and failure for each. For visual comparison, keep the stage 4 six groups and opportunity route at both widths plus all existing suite captures. Report exact manifest equality, matches to a reference capture state, reproduced variations and unexplained differences independently.

The two-checkout command after building both trees is `PRAXIS_TEST_CHROMIUM=/absolute/path/to/chromium node scripts/ui-applications-check.mjs --base /path/to/main --head /path/to/head --output /fresh/output`. Use `--migrated` when the head has the React route wiring. For a single tree use `--verify`. The output stores `base.json` and `head.json` on a comparison, and `comparison.json` lists differing cases. Run a case alone with `--scenario <name>`.

## Bundle and browser measurements

The base is live main `79db0e6`. The candidate build is unit 8 at `cca85fd`. The bundle measurements use the same local Chromium and clean builds as the visual suite. The JS entries below are the files involved in the route split. All other built JS and CSS byte counts agree, including the Radar and PDF chunks.

| Bundle | Main bytes | Stage 4 bytes | Main gzip bytes | Stage 4 gzip bytes |
| --- | ---: | ---: | ---: | ---: |
| `standalone.js` | 243763 | 228968 | 75817 | 71377 |
| `standalone-runtime.js` | absent | 15476 | absent | 5817 |
| `applications.js` | absent | 24187 | absent | 7982 |
| `praxis.js` | 174203 | 174203 | 48764 | 48764 |
| `integration.js` | 2145 | 2145 | 1142 | 1142 |

The static page preloads `standalone-runtime.js` with `<link rel="modulepreload">`, because `standalone.js` imports it statically and the browser would otherwise request it one round trip later on every route (audit finding S4-01). `ui-check` fails if a page's entry gains a static import that the same page does not preload. With 150 ms emulated latency, Applications and detail reach first content about 170 ms earlier than `main`; the other routes are unchanged (see `docs/migration/audit/S4.md`, section X).

Applications and application detail use 268,631 raw bytes and 85,176 gzip bytes across the three React entries. The former shared shell and career entry used 417,966 raw bytes and 124,581 gzip bytes together. That saves 149,335 raw bytes and 39,405 gzip bytes for either Applications route. The shared shell and its statically imported runtime together add 681 raw bytes and 1,377 gzip bytes to the other routes.

Local Chromium 158.0.8127.0, uncompressed loopback, 1200 × 900, reduced motion, and a fresh browser context per load. Each route and CPU setting has 12 interleaved main/head pairs with the starting tree alternating. There are 96 pairs and 192 page loads. Each cell reports median and interquartile range in milliseconds. The script metric is CDP ScriptDuration sampled at network idle.

Content ready is the first nonempty text in the results section. It first sees the list heading on Applications. The separate first-data selector observes the first result row there, the first fact on detail, the first recent application row on Overview, and the first listing article on Opportunities. Data is synthetic and served by the preview handlers.

| Route | CPU | Content ready main → head | First data main → head | Script main → head |
| --- | --- | --- | --- | --- |
| Applications | 1× | 64.4 [59.6, 76.6] → 53.5 [51.3, 61.3] | 69.7 [63.9, 79.7] → 57.8 [56.1, 65.1] | 27.3 [26.0, 33.7] → 19.4 [17.7, 24.9] |
| Applications | 4× | 192.4 [180.8, 197.9] → 165.0 [159.1, 183.7] | 201.1 [188.9, 214.5] → 192.7 [179.6, 206.0] | 103.3 [99.2, 107.8] → 78.3 [73.1, 83.4] |
| Application detail | 1× | 61.8 [59.0, 64.9] → 52.7 [51.1, 54.9] | 61.8 [59.1, 64.9] → 52.7 [51.1, 55.0] | 25.8 [24.7, 27.2] → 16.7 [15.6, 20.4] |
| Application detail | 4× | 196.8 [184.4, 207.3] → 165.5 [157.0, 170.8] | 197.1 [184.5, 207.3] → 165.9 [157.0, 171.1] | 102.6 [99.9, 109.9] → 74.8 [72.7, 80.3] |
| Overview | 1× | 48.7 [46.1, 52.5] → 52.6 [50.4, 55.0] | 48.7 [46.1, 52.6] → 52.7 [50.5, 55.0] | 19.4 [18.9, 21.9] → 16.4 [14.9, 19.1] |
| Overview | 4× | 151.0 [145.1, 156.8] → 167.6 [160.0, 182.5] | 151.1 [145.7, 157.1] → 168.0 [160.4, 182.6] | 71.5 [67.1, 74.5] → 72.3 [71.0, 79.5] |
| Opportunities | 1× | 72.4 [70.4, 74.7] → 73.4 [72.1, 74.8] | 72.5 [70.4, 74.7] → 73.4 [72.1, 74.8] | 26.8 [26.0, 30.9] → 23.0 [22.3, 25.4] |
| Opportunities | 4× | 222.1 [212.3, 230.3] → 226.6 [208.2, 242.4] | 222.1 [213.0, 230.3] → 226.8 [208.2, 242.4] | 106.3 [98.1, 108.9] → 96.4 [94.1, 102.7] |

| Route | CPU | Paired content delta | Paired first-data delta | Paired script delta |
| --- | --- | --- | --- | --- |
| Applications | 1× | -11.5 [-17.7, -7.7] | -10.6 [-18.6, -4.8] | -8.3 [-10.1, -7.8] |
| Applications | 4× | -18.5 [-36.9, -9.2] | -9.5 [-31.6, 15.0] | -25.6 [-33.7, -17.8] |
| Application detail | 1× | -6.2 [-10.7, -4.3] | -6.3 [-10.7, -4.4] | -8.9 [-10.6, -7.9] |
| Application detail | 4× | -27.9 [-39.0, -21.4] | -28.2 [-38.9, -21.2] | -25.8 [-30.3, -23.4] |
| Overview | 1× | 3.5 [0.8, 5.6] | 3.6 [0.8, 5.6] | -2.8 [-5.1, 0.0] |
| Overview | 4× | 11.2 [9.5, 23.1] | 11.8 [8.9, 22.9] | -0.2 [-2.1, 5.1] |
| Opportunities | 1× | 1.9 [-1.8, 3.7] | 1.9 [-1.8, 3.6] | -4.2 [-4.8, -3.0] |
| Opportunities | 4× | -4.6 [-8.9, 28.0] | -4.5 [-9.0, 27.4] | -7.2 [-14.4, 3.2] |

Applications and detail improve in both settings. Overview's 4× paired first-data median increases by 11.8 ms. Opportunities' median paired script time decreases by 7.2 ms at 4×, and its paired first-data spread spans both signs. The figures describe this environment with synthetic records and local preview. No production network, browser cache, deployment, physical device, or service latency was measured.

Reproduce from the candidate tree with `PRAXIS_TEST_CHROMIUM=/absolute/path/to/chromium node scripts/ui-applications-perf.mjs /path/to/built-main /path/to/built-head /fresh/output`. Keep `samples.json` to inspect the pairs and `summary.json` for the median, quartiles and range.
