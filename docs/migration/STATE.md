# Migration state

Stage: 4 — `feat/react-applications`
Status: ready for audit
Last good commit: `ce90fa489df33e6fb8b420245cb8dd79250e3232a18bd15d0c8bee4ee5d472ac` (audited candidate; later commits on this branch are documentation)
Done: Stage 3 merged at 0f29547 (PR #34). The executor's stage 4 units 0 to 9 are in `docs/migration/log/S4-R01.md`. The independent audit (round S4-R02) synced `main` at 79db0e6 (PR #35, PE-01) into the branch and fixed S4-01 (runtime chunk preload) and S4-02 (live-region and stale-suggestion checks). Verdict READY WITH CONDITIONS in `docs/migration/audit/S4.md`; the owner authorized the conditional merge of PR #37.
Next action: merge PR #37 after the Test workflow passes on the newest head, then set this file to stage 4 merged on `main`. Stage 5 starts only on the owner's instruction, after rebasing PR #38 on `main`.
Broken or unverified: S4-03 (the legacy opportunity view lacks some live regions) is left to stage 5. F-04 capture flips persist, with no code cause. F-06 still requires cleaning build directories. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox and real D1 with real data remain unverified.
Tests: fresh clone of ce90fa4 passed 155 Node, 5 Python, 11 remote, typecheck, clean build, 5 ui-check runs (all captures in `main` states), 30 equivalence dumps, and 60 scenarios with 60 of 60 equal to `main`. Test workflow run 49007010700 passed.
