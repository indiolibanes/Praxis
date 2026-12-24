# Migration state

Stage: 10 — complete. React migration, legacy cleanup and final audit.

Status: delivered in [PR #45](https://github.com/indiolibanes/Praxis/pull/45), merged on 14 December 2026 at 21:50:08 UTC as `0951896c91007971ac3ae067ef64fd75cb93ed8a3150c0615cc74d0f566283b6`. The owner authorized completion and merge; independent review admitted the application and evidence with the audit's explicit limitations. The final PR head `38905e215622a04c16a724f956d2885d236f196b120b51c497e83cd27862cf69` passed [Test 49399747962](https://github.com/indiolibanes/Praxis/actions/runs/49399747962) before integration. The merge tree is exactly the same qualified tree, `664bfbb41e735c6a44ee7e126b6d460d1b30e5f09b9ff315f1370fa2e4111ec6`. No production deployment was performed. See the [S10 audit](audit/S10.md), [cleanup design](design/S10-cleanup.md) and [closure round](log/S10-R02.md).

The verified merge parents are S9 integration `e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8` and the final PR head above. The merge's additional integration check is [push Test 49401567801](https://github.com/indiolibanes/Praxis/actions/runs/49401567801), whose `head_sha` is the actual `0951896…` delivery commit. Live check conclusions and the final documentary publication are recorded in the release handoff. This state records the actual product delivery SHA.

## Exact tested code

Application candidate: `5d825a20815d53efe4b7e376e06da149e03c40f66d6ad8d497e8e14fcf3f8d9e`. Intent-only continuation: `4b8d433d55916bb2e203b38528719a3bd4026dbf8923d47170549017b4f9b696`. The closure changes documentation and evidence records only. All paired campaigns use the sole S9 baseline `e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8`.

Normal Test runs [49388428167](https://github.com/indiolibanes/Praxis/actions/runs/49388428167) and [49391003939](https://github.com/indiolibanes/Praxis/actions/runs/49391003939) passed on those respective heads: 176 Node tests, 5 Python tests, strict TypeScript, 11 MCP tests without skips, clean build and every ordinary browser check. The final qualification-documentation head additionally passed Test 49399747962, with every job step green. Each conclusion applies to its own exact head; earlier runs are not attributed to later commits.

## Qualification results

The [paired behavior campaign](https://github.com/indiolibanes/Praxis/actions/runs/49388805943) passes 60 Applications, 18 Opportunities, 23 profile, 58 Radar and 48 Watchdog scenarios, plus 27 Webmail groups in pt-BR, English and Italian, including the narrow-screen journey. The 35 rendered-text self-tests remain active. All four frozen reference files are unchanged.

The [12 full UI pairs](https://github.com/indiolibanes/Praxis/actions/runs/49388582648) contain 840 image pairs: 829 byte-exact; every candidate image state and every complete 70-capture map occurs exactly on the baseline. The original Webmail comparison has 134/135 exact pairs. Its four-pixel reader-list difference is reproduced exactly on the baseline by the [directed replay](https://github.com/indiolibanes/Praxis/actions/runs/49393599220), which has 132/132 exact pairs. Original mismatches remain preserved.

The [corrected native probe/timing campaign](https://github.com/indiolibanes/Praxis/actions/runs/49396723568) completes 1,800 observations across 30 routes and all 90 timing groups. It has 1,770/1,800 exact visual pairs; each differing candidate image is reproduced byte-for-byte on the baseline for the same route and width. No dimensions differ and no pixel tolerance is used. All 900 navigation pairs load 1,019 fewer decoded JavaScript bytes. The timing measurements do not establish a runtime speedup; the audit retains positive and negative paired differences and their limits.

The [counterexample matrix](https://github.com/indiolibanes/Praxis/actions/runs/49392029325) detects all 14 targeted mutants with passing controls/restorations. Share, services, middleware/CSP, server code, dependencies, CSS, worker and manifest remain unchanged. Clean emitted assets decrease from 33 to 27; 25 surviving assets remain byte-identical within each controlled pair.

## Retained limitations and continuation

The historical layout probe's `end` assertion still fails on both trees. Concrete geometry and pixel reproduction identify an inherited oracle limitation; this is not called a passing probe and no normalizer or fixture was changed. The original timing attempt [49388879838](https://github.com/indiolibanes/Praxis/actions/runs/49388879838) is invalid because Playwright's fake Performance API makes its measurements unavailable. It is excluded, not repaired by relabeling its result; the replacement campaign preserves native Performance and validates its instrument first.

Stage 10 has no remaining implementation work. This same-stage documentary closure records the completed delivery and preserves the prior executor and independent reviews. Continue from the actual latest `main` and the portable handoff after verifying their identities; any new phase, product change, owner-decision fix or production deployment needs its own scope. None starts automatically.

At the Stage 10 merge, the open owner decisions were **S7 L-1** (a Radar error can be lost), **S8 L-2** (a late Watchdog save can close another draft), and **S9 P-1** (a send rejected after its review closes is not announced; the legacy behaves the same). Real Cloudflare, Access, D1/R2, mail/push providers, Safari, Firefox, physical phones and assistive technology remain outside this synthetic verification.

## Verifier follow-up after Stage 10

[PR #47](https://github.com/indiolibanes/Praxis/pull/47) merged at `b673b23bf0638e53b5cd34aeb69df7af985767485b70e5067126bfb595967e11` and addressed S7 L-1, S8 L-2 and S9 P-1. PR Test 49431649985 and push Test 49433069579 passed. These later changes are outside the original Stage 10 audit.

[S10-R03](log/S10-R03.md) on `fix/s10-verifier-coverage` makes those additional browser regressions mandatory without changing the historical references.

The [independent audit](audit/S10.md#independent-audit-of-s10-r03-verifier-coverage-opus-15-december-2026) found and corrected one false positive (A-1): a Webmail replacement label not earned by its assertions. The audit commits need independent review.

The owner decides on the merge and on the pre-existing partial-paint flake in the paired Watchdog shot `en-tabs-1200-overview.png`. No merge or deployment is part of this work.

## Previous integrations

Stage 9 / PR #44 merged as `e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8` on 14 December 2026. Parents are `e641ca7fe033801ab664b89737116f3c7d4f10259c414219f23944567e02bc05` and final PR head `370bc125f26f4c023134065a36f20407b8380b6f8b9bb1df2f1f6beb5cd45a0f`; ancestry was verified after fetch. PR Test 49382119620 and push Test 49383679414 passed. The [S9 audit](audit/S9.md) and [round log](log/S9-R02.md) retain that stage's findings.

Stage 8 / PR #43 merged at `e641ca7fe033801ab664b89737116f3c7d4f10259c414219f23944567e02bc05`; PR Test 49341053947 and push Test 49343746949 passed. Owner acceptance of V-2 was for Stage 8 only and is not extended here.

## Profile editor refresh and hand-off removal

The “Open with Gemini” view, its résumé button, the Limits Lab package offer and the matching MCP tool were removed on purpose. The profile editor gained a completion overview, section jumps and a save bar. `tests/profile-observations.json` (and its hash in `tests/react-cleanup.test.mjs`) and `tests/limits-observations.json` were re-recorded from this tree for those changes only.

## Mobile alpha refinement follow-up

The visual refresh in PR #72 is kept. Compact navigation wraps at 360 CSS pixels or less, with larger labels, and the regression checks exercise 320 pixels in both themes. The frozen profile and limits observations are not re-recorded. The daily feed now retains partial results, records a source-search issue atomically with the batch, and allows the next scheduled attempt after incomplete searches or unavailable posting verification. Portal responses are streamed with a size bound and checked before parsing. A generic unauthenticated public portal query confirmed the replacement Gupy endpoint and the corresponding direct employer page; the old endpoint responded with 404. Real Worker ingestion, OAuth clients, device QA and live deployment remain outside synthetic qualification.

## Webmail priority follow-up

Webmail gained a one-step Purelymail connection, a default limit of ten mailboxes, a unified inbox with visible-tab refresh, a Markdown composer, links in plain-text messages and a send receipt. `tests/webmail-observations.json` (and its hash in `tests/react-cleanup.test.mjs`) was re-recorded from the current tree for these intentional changes, and `unified` was added as a live-assertion journey in all three languages. The follow-up adds Cc, Bcc, several recipients, a sender name, forwarding and an image signature, and re-records the same reference. The gateway now accepts `send-v2`, so it must be published again by the owner.

## Webmail filing follow-up

Webmail gained selection, account nicknames, a color and icon per action and folder, archive, move, trash, permanent deletion with
confirmation, spam reporting, stars, pins, search, filters, reply all, a color
per account and lists ordered by arrival time. Folders and messages are read
together, unified inboxes use more readers and fall back on a gateway limit,
and read lists and messages stay in page memory until a change or page exit.
`tests/webmail-observations.json` (and its hash in
`tests/react-cleanup.test.mjs`) was re-recorded for these intentional changes,
and `filing` was added as a live-assertion journey in all three languages. The
gateway accepts `search-messages` and `update-messages`, so the owner must
publish it again. Real provider behaviour for pins, search and special folders
was not exercised.
