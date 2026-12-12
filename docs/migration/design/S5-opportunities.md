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

React owns template, request, file and folder inputs, summary, disclosure with 6000-character preview, destination buttons and download. Use the existing core constants and functions. Check blocked relative name, MAX_FILE_BYTES then looksBinary before decoding. Preserve skipped reasons and sort included files. buildPackage calls redact on request and decoded file text before token estimate, preview, clipboard and Markdown Blob. Included and skipped file names are redacted with the same `redact` before `buildPackage` receives them, and their counts are added to the summary. The complete Markdown is not redacted a second time: that let a pattern match across parts and drop a file section (audit finding S5-01). Consecutive file selections keep the latest request. Compare against MAX_PACKAGE_CHARS. Only a click with content and within limit initiates clipboard and window.open(destination, '_blank', 'noopener') synchronously, before waiting on either. Download waits for reading and uses the same package even when too large for clipboard. Revoke the object URL. No upload. Tests intercept destinations locally.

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
## Bundles and browser performance

Chromium 158.0.8127.0, fresh contexts at 1200 px, reduced motion, uncompressed loopback and synthetic records. Each route and setting has 12 alternating pairs at 1× and 4× CPU on loopback and 6 at 1× with CDP 150 ms emulated latency. The observer records the first nonempty results text, typically a heading. The data selector records the first card, detail fact, handoff template option, integration run, application row or résumé tab. Handoff measures local controls because it has no data request. Script is CDP ScriptDuration at network idle. This is not production.

180 pairs, 360 complete loads, 0 rate-limited retries. A fresh preview for each route and setting serves real handlers with synthetic in-memory SQLite.

### First content in milliseconds

| Route | CPU | Latency | Main median [IQR] | Head median [IQR] | Paired Δ [IQR] |
| --- | ---: | ---: | ---: | ---: | ---: |
| applications | 1× | 0 ms | 412.7 [294.1, 701.5] | 366.4 [267.3, 479.2] | -0.5 [-164.0, 80.7] |
| applications | 4× | 0 ms | 741.7 [644.6, 1071.8] | 850.9 [770.9, 1046.2] | -3.0 [-173.6, 388.3] |
| applications | 1× | 150 ms | 742.5 [714.1, 763.7] | 706.7 [697.9, 765.7] | -14.2 [-67.7, 14.1] |
| detail | 1× | 0 ms | 537.1 [440.5, 625.5] | 503.5 [448.3, 622.6] | -38.8 [-115.6, 90.0] |
| detail | 4× | 0 ms | 991.4 [812.3, 1252.8] | 1058.0 [841.6, 1285.5] | 135.4 [-211.4, 275.1] |
| detail | 1× | 150 ms | 1240.3 [1221.1, 1290.5] | 1207.8 [1111.9, 1405.3] | -86.3 [-199.7, 20.2] |
| handoff | 1× | 0 ms | 487.6 [347.0, 565.9] | 597.3 [479.6, 730.1] | 142.1 [22.6, 245.3] |
| handoff | 4× | 0 ms | 909.5 [788.3, 1467.0] | 1074.2 [803.2, 1451.4] | -47.4 [-201.7, 182.9] |
| handoff | 1× | 150 ms | 1188.1 [977.6, 1323.7] | 846.1 [767.5, 1000.4] | -291.5 [-505.6, -174.1] |
| integrations | 1× | 0 ms | 398.8 [316.8, 453.8] | 487.2 [368.9, 594.0] | 106.7 [59.9, 158.2] |
| integrations | 4× | 0 ms | 771.8 [584.5, 901.1] | 934.6 [774.1, 1191.4] | 155.6 [8.7, 371.9] |
| integrations | 1× | 150 ms | 877.9 [726.4, 1071.5] | 806.5 [773.9, 930.8] | -50.9 [-336.2, 184.6] |
| resume | 1× | 0 ms | 452.8 [381.7, 593.2] | 500.0 [427.5, 679.0] | 87.5 [-129.4, 261.6] |
| resume | 4× | 0 ms | 926.3 [847.3, 986.0] | 1027.0 [720.1, 1201.4] | 49.8 [-209.1, 324.8] |
| resume | 1× | 150 ms | 959.9 [950.9, 1018.3] | 1109.5 [985.3, 1203.7] | 151.3 [-40.1, 278.2] |
| opportunities | 1× | 0 ms | 549.8 [323.9, 677.9] | 506.6 [398.9, 684.4] | -49.2 [-222.0, 291.3] |
| opportunities | 4× | 0 ms | 1013.2 [798.0, 1226.3] | 1343.6 [1163.6, 1647.0] | 190.7 [77.6, 672.7] |
| opportunities | 1× | 150 ms | 1145.9 [1085.1, 1215.1] | 1118.4 [952.7, 1369.4] | -49.6 [-151.2, 168.8] |

### First data or local control in milliseconds

| Route | CPU | Latency | Main median [IQR] | Head median [IQR] | Paired Δ [IQR] |
| --- | ---: | ---: | ---: | ---: | ---: |
| applications | 1× | 0 ms | 453.5 [318.2, 736.4] | 395.4 [288.7, 509.6] | 0.1 [-168.4, 70.7] |
| applications | 4× | 0 ms | 796.9 [689.6, 1153.5] | 942.6 [821.5, 1118.6] | -2.7 [-173.5, 330.9] |
| applications | 1× | 150 ms | 907.8 [885.3, 926.3] | 876.3 [861.6, 932.4] | -21.3 [-68.7, 15.4] |
| detail | 1× | 0 ms | 537.2 [440.6, 625.6] | 503.6 [448.4, 622.7] | -38.8 [-115.5, 90.0] |
| detail | 4× | 0 ms | 991.5 [813.6, 1252.9] | 1058.0 [842.4, 1285.9] | 135.8 [-211.5, 273.9] |
| detail | 1× | 150 ms | 1240.4 [1222.2, 1290.5] | 1207.9 [1111.9, 1405.4] | -87.0 [-199.1, 20.2] |
| handoff | 1× | 0 ms | 487.8 [347.1, 566.2] | 598.0 [479.6, 731.4] | 141.6 [22.4, 246.6] |
| handoff | 4× | 0 ms | 909.5 [788.8, 1467.1] | 1075.2 [804.2, 1451.8] | -46.3 [-201.6, 184.0] |
| handoff | 1× | 150 ms | 1188.2 [977.7, 1323.8] | 846.5 [767.7, 1000.5] | -291.5 [-505.5, -173.6] |
| integrations | 1× | 0 ms | 490.7 [381.1, 618.4] | 511.2 [404.1, 629.9] | 40.5 [-33.6, 98.6] |
| integrations | 4× | 0 ms | 894.1 [758.4, 1050.2] | 981.3 [845.5, 1237.2] | 9.9 [-59.1, 309.0] |
| integrations | 1× | 150 ms | 1230.9 [1100.1, 1422.1] | 970.2 [942.0, 1091.7] | -227.6 [-524.8, -16.5] |
| resume | 1× | 0 ms | 497.0 [423.9, 649.8] | 583.8 [472.7, 759.4] | 117.8 [-160.0, 301.6] |
| resume | 4× | 0 ms | 1052.1 [944.0, 1124.8] | 1226.7 [795.5, 1300.2] | 39.7 [-262.5, 360.6] |
| resume | 1× | 150 ms | 1137.8 [1125.2, 1198.5] | 1288.2 [1169.1, 1385.3] | 161.2 [-40.3, 286.8] |
| opportunities | 1× | 0 ms | 549.8 [323.9, 677.9] | 507.1 [399.0, 686.2] | -49.2 [-222.4, 292.0] |
| opportunities | 4× | 0 ms | 1013.5 [798.2, 1226.6] | 1344.2 [1163.7, 1647.2] | 190.5 [77.0, 672.6] |
| opportunities | 1× | 150 ms | 1146.0 [1085.3, 1215.2] | 1118.5 [952.8, 1369.5] | -49.6 [-150.0, 168.8] |

### Script in milliseconds

| Route | CPU | Latency | Main median [IQR] | Head median [IQR] | Paired Δ [IQR] |
| --- | ---: | ---: | ---: | ---: | ---: |
| applications | 1× | 0 ms | 126.0 [68.0, 246.0] | 113.4 [76.4, 157.3] | 11.8 [-35.9, 21.0] |
| applications | 4× | 0 ms | 392.4 [246.5, 448.2] | 401.8 [339.0, 523.5] | 40.7 [-40.0, 260.1] |
| applications | 1× | 150 ms | 104.1 [93.5, 117.3] | 120.6 [96.1, 151.5] | 9.6 [-8.8, 41.1] |
| detail | 1× | 0 ms | 157.6 [109.7, 199.1] | 134.1 [101.1, 147.6] | -45.8 [-102.2, 34.4] |
| detail | 4× | 0 ms | 433.7 [298.0, 454.9] | 419.1 [253.6, 568.0] | 48.9 [-121.6, 264.8] |
| detail | 1× | 150 ms | 131.1 [105.5, 188.8] | 137.7 [130.1, 188.9] | 22.5 [-86.8, 98.4] |
| handoff | 1× | 0 ms | 122.8 [96.8, 190.0] | 141.2 [120.4, 283.3] | 26.7 [-42.1, 141.8] |
| handoff | 4× | 0 ms | 360.0 [331.6, 394.4] | 397.4 [297.1, 500.8] | -2.6 [-125.1, 209.2] |
| handoff | 1× | 150 ms | 165.1 [98.7, 449.2] | 144.6 [138.3, 153.7] | -25.5 [-292.7, 25.4] |
| integrations | 1× | 0 ms | 162.0 [118.5, 247.7] | 176.7 [90.4, 238.5] | 9.5 [-82.8, 63.6] |
| integrations | 4× | 0 ms | 430.4 [276.4, 459.8] | 481.6 [404.0, 557.4] | 50.9 [-12.9, 237.3] |
| integrations | 1× | 150 ms | 137.0 [128.6, 218.9] | 249.3 [155.3, 274.2] | 55.5 [1.0, 137.7] |
| resume | 1× | 0 ms | 124.2 [82.3, 214.7] | 186.2 [129.7, 243.4] | 24.3 [-3.4, 84.3] |
| resume | 4× | 0 ms | 361.8 [286.6, 441.8] | 396.4 [343.9, 488.1] | 64.4 [-43.5, 95.0] |
| resume | 1× | 150 ms | 112.1 [105.7, 138.3] | 317.0 [151.4, 395.4] | 186.0 [39.4, 276.1] |
| opportunities | 1× | 0 ms | 131.2 [94.0, 154.5] | 179.7 [119.4, 234.1] | 38.6 [-37.5, 91.6] |
| opportunities | 4× | 0 ms | 323.9 [255.7, 517.6] | 540.4 [370.1, 616.6] | 122.2 [6.8, 256.1] |
| opportunities | 1× | 150 ms | 148.6 [128.7, 186.5] | 171.7 [151.2, 205.8] | 12.2 [-19.7, 35.4] |

### Requested resources

Byte sums use bundles.json for the JavaScript files observed by CDP. Request counts are medians of successful 1× loopback navigations.

| Route | Main raw/gzip JS bytes | Head raw/gzip JS bytes | Main requests | Head requests |
| --- | ---: | ---: | ---: | ---: |
| applications | 268631/85176 | 270044/85482 | 9 | 9 |
| detail | 418647/125958 | 288650/93107 | 12 | 12 |
| handoff | 418647/125958 | 254164/80844 | 7 | 7 |
| integrations | 246589/78336 | 246011/77051 | 8 | 7 |
| resume | 418647/125958 | 420214/125815 | 10 | 10 |
| opportunities | 418647/125958 | 288650/93107 | 11 | 11 |

| Changed JS or CSS | Main raw/gzip bytes | Head raw/gzip bytes |
| --- | ---: | ---: |
| `applications.js` | 24187/7982 | 24033/8431 |
| `handoff.js` | Absent | 8153/3793 |
| `integration.js` | 2145/1142 | Absent |
| `opportunities.js` | Absent | 42639/16056 |
| `praxis.css` | 91678/15999 | 97215/16646 |
| `standalone-runtime.js` | 15476/5817 | 224179/69358 |
| `standalone.js` | 228968/71377 | 21832/7693 |

## Repeat the comparison

Build both trees from clean output directories and install Playwright 1.56.1 as in Test. Use an absolute PRAXIS_TEST_CHROMIUM path with the following commands.

- `node scripts/ui-opportunities-check.mjs --base /path/to/main --head . --migrated --output /fresh/path`
- `node scripts/ui-applications-check.mjs --base /path/to/main --head . --base-migrated --migrated --output /fresh/path`
- `node scripts/ui-opportunities-perf.mjs /path/to/main . /fresh/path`

The opportunity submission writes and concurrency tests use real handlers on synthetic in-memory SQLite. Injected failures and manual sync answers come from browser interception. The main draft upsert still returns invalid_input because the request schema excludes the legacy opportunity fields. The migration preserves that response and does not change the server contract.

## Timing items for audit

The largest increases with a positive paired first-data or control interquartile range were Opportunities at 4× loopback (+190.5 ms [77.0, 672.6]) and Handoff at 1× loopback (+141.6 ms [22.4, 246.6]). Their 150 ms paired medians were −49.6 and −291.5 ms respectively. The legacy résumé route at 150 ms had first-control median +161.2 ms [−40.3, 286.8] and script median +186.0 ms [39.4, 276.1]. Its script and total request counts were unchanged, and the HTML still preloads the only static shared module. Check whether the measured cost reproduces and whether it comes from module evaluation, rendering or scheduling. Report these rows for the merge decision. The local results do not attribute a cause.
