# Migration state

Stage: 5 — `feat/react-opportunities`
Status: ready for audit
Last good commit: `fc42af748a4b` (audited candidate; later commits on this branch are documentation)
Done: Stage 4 merged at 6388ffc (PR #37). The executor's stage 5 units 0 to 12 are in `docs/migration/log/S5-R01.md`. The independent audit (round S5-R02) fixed S5-01 (handoff over-redaction), S5-02 (verifier gaps), S5-05 (runtime re-export guard) and F-07 (focus timing). Verdict READY WITH CONDITIONS in `docs/migration/audit/S5.md`.
Next action: the owner decides S5-03 (measured timing costs on Applications, Integrations and the 4× feed) and S5-04 (separate server patch for drafts from an opportunity), then authorizes or withholds the merge of PR #40. Stage 6 starts only after a verified merge.
Broken or unverified: S5-04 draft saves from an opportunity fail with 400 on main and on this branch until the server patch is applied. T-05: text and markup regressions are caught only by a two-tree run that CI does not perform. S4-03 stays as on main. F-04 capture flips persist. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox, real data and real AI destinations remain unverified.
Tests: fresh clone of fc42af7 passed 158 Node, 5 Python and 11 remote tests, typecheck, clean build, 30 equivalence dumps, 60 of 60 Applications and 18 of 18 Opportunities scenarios equal to main, and 3 ui-check runs that matched whole manifests. Test workflow run 49038666180 passed.
