# Limits Lab R02 self-review

Implementation reviewed at e455538ff9ce86dd373240ef377e2f2e5aabb67b58b6c6335fc6579f8eef6d32. Executor verdict: ready for independent review with the limitations below. No deployment or merge.

## Boundaries

The owner permitted a standalone-only exception in src/share-gate.mjs. The flag, writer role and exact paths are required for writes. Existing identity, branch, origin and rate checks still run. Share has a negative test. Every lookup and mutation uses the resolved account. The client supplies a UUIDv4 scoped to the account. Original normalized fields are hashed for replay and a conditional revision predicate protects edits and deletes. A physical delete releases the UUID. The UI does not reuse it for a new intentional submission.

The only Handoff write after an explicit successful copy contains provider, counts and a timestamp. Requests, files, names, redaction details and the generated package never feed the stored plan or note. These two fields are voluntary user input and can contain sensitive information if typed manually. A suggestion may survive a sign-out in the tab. Age is checked at read and import. The UI uses UTF-16 units and UTF-8 bytes. Rate limiting is counted separately from truncation and refusal. Neither acceptance nor a provider ceiling is inferred.

## Evidence

The approved conditional link preserves the closed menu. The frozen fixtures and S9 baseline pin are unchanged. The Handoff dump, including requests, DOM and accessibility snapshot, matched main byte for byte in the corrected run. SHA-256 b8c9c2a86a1e5b5f26df1cc48da6b449bb65d04f25b78c6bcf68cae0bf81eff4. The clean source e7840da510abd9334d403496a3564143e9fe84e8fd5c9ddd1eac4932eec0ce25 produced 60 state digests identical to the preserved branch. No frozen reference was regenerated. The route has no S9 counterpart.

Node tests increase from 185 to 192 with five API tests, one Share denial test and one inventory test. Python stays at 5 and MCP at 11. One lazy route adds one served asset (22 to 23), one route dump (30 to 31) and two viewport captures. Existing matrices remain 60 Applications, 18 Opportunities, 23 profile, Radar 58+1, Watchdog 48+6, Webmail 27+6 and 35 text cases. The Limits check compares ten states at two widths across three languages. It writes no separate coverage report. The existing reports and CI gate remain mandatory. Only the intentional HTTP 409 resource diagnostic is expected in the rejection case. The test rejects any other console error or CSP violation.

Run 49509231269 compared 171 PNG pairs by decoded RGBA. Three Webmail pairs differed at first. The 21-pair S9 control had two differences and the directed 21-pair repeat matched exactly. No tolerance was used. The [round log](../log/LL-R01.md) records earlier failures, including the font-sensitive layout probe. No claim of perfect first-pass rendering stability.

## Challenges and limits

Twenty isolated mutations were detected and restored. The harness in a3015eb829dd2ecc8cae19b3b890fb7256cb8faa4a3f05836d4a294d188e2ba7 on chore/limits-lab-r02-checks saved named red and green logs, rebuilt after restoration and reran the suite. It covers the three stored sentinel values, cross-account reads, missing role gate, preview acceptance, invalid outcome and negative count, duplicate create, stale revision, unconfirmed deletion, expired and contaminated imports, automatic copy and open, expanded connect-src, three removed labels and lost route inventory. Review marker quality and confirm the actual failures independently.

The list is account-wide with no pagination. The tab bridge is a convenience, not an authenticated receipt. Browser tests use synthetic identities, mocked clipboard and provider opening, and Chromium viewports. Real Cloudflare, Access, D1, provider behavior, Safari, Firefox, physical phones and assistive technology were not verified.

## Independent review (Opus), 15 December 2026

**Authorship:** Opus wrote the S9-R02, PM-01 and S10-R03 audit changes, and the two `audit:` commits below. Opus wrote none of the Limits Lab implementation. The two commits need an independent review.

**Verdict:** **READY WITH CONDITIONS** for `b947dc03…` (tree `d1c9d819…`). There is one low-severity product finding, L-1; it is corrected locally and not pushed. With the correction applied and reviewed, the phase is READY.

### Identity and evidence custody

- `main` is `d4a31d4b…` (tree `79a78da3…`), with parents `b673b23b…` and `bc52814c…`.
- PR #49 is open and ready, head `b947dc03…`, base `main`.
- Test runs, each attempt 1:
  - 49457156180, pull_request, `bc52814c`: success;
  - 49459852578, push, `d4a31d4b`: success;
  - 49523268484, pull_request, `b947dc03`: success;
  - serial 49518341879, push, on the harness `4d68b810`: success;
  - 49514225056 and 49504928467: failure, kept as history.
- Artifact `ll-check` (16870835207, 144,320,448 bytes): GitHub reports digest `6fa2a164…`, not expired. This session's network refused the download, so **its bytes, `pins.txt`, `phase3.patch` and the logs inside it are not verified**. Nothing is inferred from them.

### Reproduction (Node v22.23.5, Chrome for Testing 158.0.8127.107, playwright-core 1.56.1, serial and clean)

On `b947dc03`, every gate passes:
- 192 Node tests (0 fail, 0 skip), 5 Python and 11 MCP tests, typecheck and build;
- 60 Limits states in three languages at 390 and 1200 px;
- `ui-check`, `ui-shell-check` and 31 route dumps;
- 60/18/23 scenarios, Radar 58 + 1, Watchdog 48 + 6 and Webmail 27 + 6, single and paired against `e91616eb`, with `ui-coverage.mjs` on both report directories.

The working tree was clean afterwards.

Byte checks against `main`:
- The four historical observation files are identical to `main`.
- `tests/limits-observations.json` has SHA-256 `45c17385…`.
- The 30 pre-existing route dumps, including the closed Handoff dump `b8c9c2a8…`, are identical to `main`; only `limits.json` is added.
- The emitted assets differ from `main` only in `handoff.js`, `praxis.css` and `standalone.js`, plus the new `limits.js`.
- The protected paths are unchanged: Share, Watchdog, the #48 coverage files, the migration `STATE.md`, PM-01, dependencies, MCP and Workers.

`ui-text-layout` passes here with DejaVu Sans Mono (the default) and also with the isolated Liberation Mono configuration from `check.sh`, `end` case included. The historical font-sensitive failure does not reproduce in this environment.

### Independent probes

- **SQLite (migration 0014):**
  - provider and outcome are limited to their enums, and all six outcomes pass;
  - plan (1–40) and note (≤ 280) are counted in code points, so 40 emoji pass;
  - bytes are between characters and three times characters;
  - non-integer and negative metrics are refused;
  - the account foreign key is enforced;
  - (account, id) is the key, so the same id is allowed in two accounts.
- **API, through the real middleware:**
  - identical UUIDs stay isolated across accounts;
  - forged fields (`account_id`, `revision`, `request_hash`, `text`), wrong types, a `__proto__` provider and simple-request content types are refused;
  - the body limit is exact: 4096 bytes accepted, 4097 refused;
  - non-BMP limits hold, and lone surrogates and control characters are refused;
  - a normalized replay returns the current row after an edit, and a conflicting replay gives 409;
  - stale revisions are refused; deletion requires `confirm === true`; a deleted id can be reused, as documented;
  - noncanonical paths, queries and methods fail with 4xx and no write;
  - a missing table gives 503; a missing flag or `TRUE` is refused; a disabled account is refused; a foreign `Origin` is refused;
  - no sentinel string reaches storage or logs.
- **Browser:**
  - The tab store refuses and removes an extra key, a future time, bytes over three times characters and a `__proto__` provider, and offers a valid entry inside 30 minutes.
  - Malformed JSON is ignored but left in place. This is harmless, and recorded only.
  - With storage blocked, the lab and the Handoff copy still work.
  - An older copy completing after a newer one does not overwrite it, and a failed copy writes nothing.
  - With the flag off, the page shows the generic failure and no form, as documented.

### Finding L-1 (low, product, corrected locally)

A reader (a non-writer role) can open the career menu, follow “Laboratório de limites” and reach `/?view=limits`. The Shell mounted the lab only for writers, so the reader got an empty main area: no heading, no explanation and the default title. The account itself was correctly denied, and no Limits request was made. The expected behaviour follows `Resume`: show the heading and a short explanation.

- `7377958` adds an assertion-only reader check to `ui-limits-check.mjs`. It covers pt-BR, en and it, the heading, the explanation, no form, the title, and that the only request is the session. It does not change the pinned matrix. It failed for the intended reason: a timeout waiting for the heading.
- `9dffa23` adds `LimitsReadOnly`, and the Shell renders it for non-writers. It makes no API request.

On the corrected head:
- the serial gate list passes again from `npm ci`;
- the 60-state matrix still equals `45c17385…`;
- the 31 route dumps are byte-identical to `b947dc03`;
- the emitted assets differ only in `limits.js` and `standalone.js`.

A first `ui-check` on the corrected head failed on a stale `radar-*` pdf.js chunk left in `dist/` by an earlier build from a symlinked `node_modules`. After `rm -rf web/praxis/dist` and a rebuild, it passed. The log of that failure is kept.

### Mutations

The 20 mutants of `mutate.py` (`4d68b810`) ran in a disposable checkout.

`mutate.py` accepts any nonzero exit whose log contains the marker, and `node --test` prints passing test names too. So each red log was checked for `not ok` on the intended named test, or for the intended assertion in a browser check:
- the stored request, file name and secret fail “Limits never stores or logs package fields”;
- the cross-account, duplicate, stale revision and unconfirmed deletion mutants fail “Limits isolates accounts…”; the duplicate mutant also fails the validation test;
- the missing gate, preview and widened `connect-src` mutants fail “Limits gate rejects…”; the `connect-src` mutant fails on its exact CSP assertion;
- the outcome and negative metric mutants fail “Limits validates JSON…”;
- the inventory mutant fails “CI and inventories require…”;
- the browser mutants fail “expired bridge”, “metrics only”, “explicit copy and open only” (twice) and “missing provider label” for pt-BR, en and it.

Each mutant was restored, rebuilt and green again, and the checkout was clean afterwards.

### Visual evidence (exact decoded RGBA)

- `b947dc03`: 163/171 identical.
- Corrected head: 166/171 identical.

Every difference falls in the known families: the caret column at x = 345, the panel corners at y 216–233, delta-1 antialiasing, and the Gmail failure card. Controls ran base/head and base/base on the affected groups.

In all but two states, each head variant was reproduced exactly on the S9 base. The two exceptions appeared once each, in the first full run on `b947dc03`:
- `en-mobile-back`: delta 1, 3,435 px;
- `pt-BR-reader-text`: corners, 11 px.

Neither reappeared in seven later head captures, 22 S9 captures or five `main` captures. They are recorded as non-reproducible capture variance, not waived.

The paired Watchdog `en-tabs` flake did not occur in these runs.

### Limits

- The list is unpaginated. The tab bridge is a convenience, not a receipt.
- Not verified: real Cloudflare, Access, D1, providers, Safari, Firefox, phones and assistive technology.
- Owner decisions: the merge; applying these two commits; the pre-existing paired Watchdog flake.
