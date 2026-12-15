# R02 navigation decision — approved

The prior design below is a proposal, not an implementation claim. The permanent link after Handoff changes 26 of 59 checkpoints across nine of 23 profile scenarios. The clean merge passed. Both the preserved branch and a two-line link-only probe failed the existing accounts assertion. All 59 raw checkpoints agreed between probes. The sole difference from main in each affected checkpoint was focus, the document-wide element index used by scripts/ui-profile-check.mjs. The extra anchor precedes the results even when its details menu is closed. No change to visible results text, results subtree, dialog or request was observed in this comparison. This does not prove that a position alone identifies the focused element.

The owner resolved the section 2 stop on 15 December 2026. Keep all frozen hashes, fixtures and checks intact. Approved design: render the additional anchor beside Handoff only while the native career details menu is open, synchronizing with its toggle event and initial open state at hydration. Keep the closed markup unchanged. Verify early opening, keyboard traversal both ways, Escape and focus return, blur and outside click, mobile reopening, link navigation, no hydration warnings and all frozen checks. Qualification is pending. The S9 baseline has no Limits route.

## Exact changes in tests/profile-observations.json

The changed field is dom at the zero-based positions below. Each digest is SHA-256 over the serialized checkpoint. The right column is diagnostic only. Never copy it into the fixture.

| Scenario and index | Key | Focus | Frozen | Link-only |
| --- | --- | --- | --- | --- |
| accounts[0] | invalid | 130 → 131 | db1ffd3f9ceb2398d0fc3fecdb5462315a84b45df64df2858984c9a4f33b3179 | 29822a778caa7ce8b076a06eb3100b7f93cb707c05f524decf9279a00d3b1c89 |
| accounts[3] | cancel | 156 → 157 | 2c7b5e42ea9429e06b9178fb5616bef61561d9b8eca800ecaee5e6ce4ecb424f | 85e211a819b5770be6b1712410490724add284296f6326b15f0368162bbf3dcd |
| profile[1] | decline | 124 → 125 | ae387ef8670ede8c519c457feef7b915e4fe8ed557137295e60cc0f802fcfac2 | 3b40e76f2e632dfc059f2ed1c06b26cce8428cc7982a5388b7767782af0b180d |
| sections[0] | dados | 100 → 101 | 234af2c997949bdef424951ae74c64d5e21f7ed69b4839ac0054c52e084a0eb2 | f90a75933fae272777f4c6ccb819f4bf27a6d1434bc377b19d87aff47f8c1074 |
| sections[1] | resumo | 100 → 101 | 65a4b5a8a4759abacdf108955ce013780841ea337f0579a72d901e7e58183af8 | dea2a216dce11dd44dd50b9ad08ea7b68a0ef6fe47a62d00acf48696ab384058 |
| sections[2] | experiencias | 100 → 101 | 746fca897add535eb2778ad38439deeac962acde2d5cc6d77e6df4fcf2afcdb2 | a20ac506ffef650027af608aaea11896d06693788b421d749461d7a82bbe245e |
| sections[3] | formacao | 100 → 101 | 104b439a8c9692a7e52352f1f89118dbcb999e8095f911fca18c98b8df513a0d | 94bb913057c121ee3a382d306f3865f48f53951e0774b4798c3e0474f7c59578 |
| sections[4] | cursos | 100 → 101 | e03fc6a1651a3c2305402a54216a50147b1129046b4bfc6e55e33ea4f10b501e | 3595899e2450c86c1f296424f2062b15b1205f9cbd4d11b8ad77ae989ad3feec |
| sections[5] | competencias | 100 → 101 | d2af6a5dec5bcbea77f860db94cbfe92f3824991cdfb83f8c3005bf6025fa50c | 464ae91d60a66535b0ad1957917d3522f7f11fe3e31741769f241ef4f9c469ce |
| sections[6] | preferencias | 100 → 101 | 7315117da889b7d9635cf2f0387705f082bc8dd7a15c704a47f152aacbd85f08 | d5411c135b892abc85db48ad45fdc1a51b4f9e729d2bd140ba496268c0c2b819 |
| sections[7] | visao | 100 → 101 | 1b2f2d3eb2b80cfcfd90749abf54ba0d3af45428bf2db382a60d69f5682d51ce | 08b7f721b6836e37f19eadf43d8414eb500438e0618d3ee888f1d04d985f7c3c |
| sections[8] | arrow | 99 → 100 | ced32e12e9765e0a0a81ee7062750edec8213de9618d626037814d8d52fbc563 | 60c52e2b185ecc0e75352bee4d59275949ed61fc8c6e9e0703c15b09ef8253ba |
| entries[0] | cancel | 199 → 200 | 6f94c4dc39ec930a6372e2102583085d298c343141a53adf8c1128b77c87e3b6 | a99fe1e18113631786d326a1dbe354c06573cdd03f3d10e7e98020ad1a6509f8 |
| entries[1] | formacao | 138 → 139 | 83af139d27b18547597e3c34f94fd3b78201311d6e072efcc3998c646cd78985 | 5717d675c76dd89a48e18cb10c160ae5d65d8ed9f65525daa06b123f119b2b2f |
| entries[2] | cursos | 124 → 125 | 36909153df9a553850ddbc3dbd010842407f628d64d914f02f8beed86faed808 | e5c0e4a293b052a4d21ce69d1102cc25189daaf0463bc6e21bd6bf3963d70526 |
| suggestions[0] | none | 111 → 112 | 08bb7046d8e47d20836ef39e5366cb1f83635ff180e64735d43df2583fc860d3 | 8ab8ba6f4b91787970a085722008c529ef56a739fcf97a257e95e99afe5d1887 |
| suggestions[1] | fill | 111 → 112 | 20e20eb51db75de51cbe562ed3f6063c738fd7719ea196bd44fd51586d86bbed | 5abc2bac4b4ce95f4729a0ff75e71ad799aa80b99558ce8a75628f3b63f46421 |
| suggestions[2] | cancel | 111 → 112 | 3f00e1421ec6d3b5d93de7e416e09f9a24e8a9cbeb282e09323b959d457422e9 | b677c8725c3a77e61e543a3d9e2489671edb691b2e913f9435899d4eddd55f73 |
| suggestions[3] | replace | 111 → 112 | 20e20eb51db75de51cbe562ed3f6063c738fd7719ea196bd44fd51586d86bbed | 5abc2bac4b4ce95f4729a0ff75e71ad799aa80b99558ce8a75628f3b63f46421 |
| markdown[0] | blocked | 123 → 124 | 942b7fcb9e246c705ccccf7e424278f953c1b3bd1d1102c0689d122e1c7df508 | 9c366ce082d0acc464c1f286d41d9836778cb75c18034c3d37a8955d23399111 |
| markdown[1] | bytes | 123 → 124 | e8b368d2c31072263097300b3f122f776f54d96321282cf5cabf0ce7d89ab65e | e3eae117a9bea48f14f943428ebacff288b8f335f03a5bab5d8f53eb0681941b |
| markdown[2] | error | 123 → 124 | 3a70d5bbe448e1b5b6c745998a040c83365fd7bca330f58671d25fd31f8891eb | 4710ee67aa1e7118eb697e09f77007c471091fc89f4fd7c338554ea4f8954629 |
| faults[10] | late | 100 → 101 | afa67b1d0da9920523a51271c49ed5f66382381fe238c3fdf657584c4c6a6a3d | 6d33f35cf7ac059b9dfdbbaa1eaffd2eedd9cfa567c3368634dd1f07b68720c5 |
| pending[0] | latest | 106 → 107 | 3a69ba89a0ad64ba8760e998ac88fcbc89382d60f7e132075017f183ae455c41 | e6ee2393b421e8108f0165d515188dbb5d6abdfa5bdb5370a65acfdeac1c61b7 |
| pending[1] | profile | 118 → 119 | e8d98c3e5648a2da6ffd94d9c3cb2f78f2a051b718e08426e0620f51ce9c7c70 | 87d99becadc9957dfab45c3d7a3416ac476b064255da93c228ee31da2ebfa070 |
| local[0] | local | 125 → 126 | e0991d2fd4675dac63bd8b4f6259fa035ba94041e813348ca2c1e71ddd8c6a19 | d53a542dfe59783d227a04e04d7557a8a443688d706f56526973e51efd2229a4 |

## Contract for R02


One row in praxis_limits per account and UUIDv4 requestId (also the record id). The only foreign key is praxis_accounts.id. Order by creation time then id within the account. Keep UTC timestamps, revision, a digest of the normalized creation fields and the values below. No package text, file names, redaction details or account ids in responses. No request logging. Notes and plans are user input, never sourced from the package. Do not paste private information there.

## Contract

Only the standalone site with PRAXIS_LIMITS_ENABLED=true accepts writes through the existing verified account, origin and rate checks. GET /api/praxis-limits/v1/records lists the account. POST there creates (201), replays identical normalized input (200 with the current row) or conflicts (409 idempotency_conflict). PUT /api/praxis-limits/v1/records/{id} replaces plan, note and outcome together. DELETE there requires confirm=true and physically removes the row including the idempotency key. A later deliberate reuse can create again. Both mutations require the current positive integer revision in the body and an atomic match. Missing or foreign rows return 404 and stale revisions 409 revision_conflict. Use JSON objects only, 4 KiB UTF-8 maximum, no extra keys. Reject invalid input with 400, missing configuration or storage with 503.

| Field | Validation |
| --- | --- |
| provider | gemini, claude or chatgpt |
| plan | NFC, whitespace collapsed, 1–40 Unicode code points |
| note | optional, same normalization, 0–280 |
| characters, bytes | nonnegative integers up to 3,600,000 UTF-16 units and 10,800,000 UTF-8 bytes, consistent with the handoff cap |
| files, skipped, redactions | integers from 0 to 10,800,000 |
| outcome | pending, accepted, truncated, refused, rate_limited or unknown |

Group normalized plans case-insensitively within each provider. Compare UTF-8 bytes. Only truncated and refused count toward the smallest observed size limit. A rate limit describes frequency and has a separate count. Show all outcomes and sample sizes. Never infer a provider ceiling or an outcome.

## Interaction and inventory

Use the existing career menu beside Handoff, with a lazy limits.js entry for /?view=limits. Include it explicitly in build, route, dump, asset and CI inventories. Keep the four frozen files and the S9 pin. The menu link changes only the open menu. Handoff content, requests and controls must stay identical. Stop on any changed frozen observation. The S9 checkout has no Lab counterpart.

After successful user-triggered copy, store only provider, five metrics and a millisecond timestamp under praxis.limits.v1 in sessionStorage. Treat storage as untrusted, tolerate unavailable storage, reject extra keys and future or 30-minute-old entries. Recheck at prefill. No provider requests. Saving requires explicit submission. The tab may outlive a login, so prefill is optional and never contains account information.

Use labelled controls, a polite status, focus on the plan after save or deletion and restoration on cancel. Ask a second time before deleting. Supply Portuguese (Laboratório de limites), English (Limits Lab) and Italian (Laboratorio dei limiti) copy for forms, statuses and comparisons.

## Counterexamples

Independently inject stored request, file name and secret, crossed account, missing account check, preview acceptance, invalid outcome, negative count, duplicate insertion, stale update, unconfirmed deletion, expired or contaminated bridge, automatic copy and open, expanded connect-src, missing localized text per language and a dropped inventory entry. Require a named failure and clean recovery.
