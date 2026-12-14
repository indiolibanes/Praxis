# Migration state

Stage: 10 — legacy cleanup and final audit, `chore/react-cleanup`, PR #45.

Status: application implementation and qualification complete, admitted by independent peer review with the audit's explicit limitations. The coordinator must check the exact final documentation head's CI and unchanged application code before performing the authorized merge. The owner authorized completion and merge on 14 December 2026. No production deployment is included. See the [S10 audit](audit/S10.md), [cleanup design](design/S10-cleanup.md) and [closure round](log/S10-R02.md).

## Exact tested code

Application candidate: `5d825a20815d53efe4b7e376e06da149e03c40f66d6ad8d497e8e14fcf3f8d9e`. Intent-only continuation: `4b8d433d55916bb2e203b38528719a3bd4026dbf8923d47170549017b4f9b696`. The closure changes documentation and evidence records only. All paired campaigns use the sole S9 baseline `e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8`.

Normal Test runs [49388428167](https://github.com/indiolibanes/Praxis/actions/runs/49388428167) and [49391003939](https://github.com/indiolibanes/Praxis/actions/runs/49391003939) passed on those respective heads: 176 Node tests, 5 Python tests, strict TypeScript, 11 MCP tests without skips, clean build and every ordinary browser check. A subsequent documentation publication must have its own exact-head CI checked before merge; these earlier runs are not attributed to a later commit.

## Qualification results

The [paired behavior campaign](https://github.com/indiolibanes/Praxis/actions/runs/49388805943) passes 60 Applications, 18 Opportunities, 23 profile, 58 Radar and 48 Watchdog scenarios, plus 27 Webmail groups in pt-BR, English and Italian, including the narrow-screen journey. The 35 rendered-text self-tests remain active. All four frozen reference files are unchanged.

The [12 full UI pairs](https://github.com/indiolibanes/Praxis/actions/runs/49388582648) contain 840 image pairs: 829 byte-exact; every candidate image state and every complete 70-capture map occurs exactly on the baseline. The original Webmail comparison has 134/135 exact pairs. Its four-pixel reader-list difference is reproduced exactly on the baseline by the [directed replay](https://github.com/indiolibanes/Praxis/actions/runs/49393599220), which has 132/132 exact pairs. Original mismatches remain preserved.

The [corrected native probe/timing campaign](https://github.com/indiolibanes/Praxis/actions/runs/49396723568) completes 1,800 observations across 30 routes and all 90 timing groups. It has 1,770/1,800 exact visual pairs; each differing candidate image is reproduced byte-for-byte on the baseline for the same route and width. No dimensions differ and no pixel tolerance is used. All 900 navigation pairs load 1,019 fewer decoded JavaScript bytes. The timing measurements do not establish a runtime speedup; the audit retains positive and negative paired differences and their limits.

The [counterexample matrix](https://github.com/indiolibanes/Praxis/actions/runs/49392029325) detects all 14 targeted mutants with passing controls/restorations. Share, services, middleware/CSP, server code, dependencies, CSS, worker and manifest remain unchanged. Clean emitted assets decrease from 33 to 27; 25 surviving assets remain byte-identical within each controlled pair.

## Explicit limitations and next action

The historical layout probe's `end` assertion still fails on both trees. Concrete geometry and pixel reproduction identify an inherited oracle limitation; this is not called a passing probe and no normalizer or fixture was changed. The original timing attempt [49388879838](https://github.com/indiolibanes/Praxis/actions/runs/49388879838) is invalid because Playwright's fake Performance API makes its measurements unavailable. It is excluded, not repaired by relabeling its result; the replacement campaign preserves native Performance and validates its instrument first.

Next action: the coordinator verifies the exact documentation head's CI and unchanged application code, then merges PR #45 under the owner's authorization. A separate same-stage documentation closure records the real integration SHA and CI after merge. No new stage or production deployment begins automatically.

Open owner decisions remain **S7 L-1** (a Radar error can be lost), **S8 L-2** (a late Watchdog save can close another draft), and **S9 P-1** (a send rejected after its review closes is not announced; the legacy behaves the same). Real Cloudflare, Access, D1/R2, mail/push providers, Safari, Firefox, physical phones and assistive technology remain outside this synthetic verification.

## Previous integrations

Stage 9 / PR #44 merged as `e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8` on 14 December 2026. Parents are `e641ca7fe033801ab664b89737116f3c7d4f10259c414219f23944567e02bc05` and final PR head `370bc125f26f4c023134065a36f20407b8380b6f8b9bb1df2f1f6beb5cd45a0f`; ancestry was verified after fetch. PR Test 49382119620 and push Test 49383679414 passed. The [S9 audit](audit/S9.md) and [round log](log/S9-R02.md) retain that stage's findings.

Stage 8 / PR #43 merged at `e641ca7fe033801ab664b89737116f3c7d4f10259c414219f23944567e02bc05`; PR Test 49341053947 and push Test 49343746949 passed. Owner acceptance of V-2 was for Stage 8 only and is not extended here.
