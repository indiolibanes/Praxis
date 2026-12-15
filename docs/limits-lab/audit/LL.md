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
