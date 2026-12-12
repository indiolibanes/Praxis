# Migration state

Stage: 4 — `feat/react-applications`
Status: in progress
Last good commit: `7ef9cf6ebf8d79781b735fcd887427c663c713d452d1f2cd20ed327647f33c6f` (comparison checkpoint before the pending unit 4 capture)
Done: Stage 3 merged at 0f29547 (PR #34), verdict READY WITH CONDITIONS, owner accepted the legacy-route cost. Stage 4 intent and the baseline gates on the pinned merge and live main are in `docs/migration/log/S4-R01.md`. Git shows live main advanced to `79db0e6` with the separate Radar write fix (PR #35).
Unit 1 recorded 12 complete runs on the pinned merge (840 captures, 73 states). All six application screens and the opportunity list were stable at both widths.
Unit 2 recorded the applications contract and design in `docs/migration/design/S4-applications.md`.
Unit 3 added the 43-scenario browser verifier and the two-checkout comparison. All scenarios agree with live main on the legacy routes.
Unit 4 added the list, filters and list actions in `ui/Applications.tsx`.
Unit 5 added the submission form and draft suggestions. Its complete manifest matches pinned runs 10 and 12.
Unit 6 added detail rendering, versions and history. Its complete manifest matches pinned runs 10 and 12.
Unit 7 added the React detail editor and merge controls. The legacy behavior lab now has 56 passing scenarios.
Unit 8 activated both React application routes. The 57 real-browser scenarios agree with live main. Two complete visual runs pass the per-capture gate.
Next action: Unit 9, run the guard mutation matrix, paired performance and closing checks.
Broken or unverified: unit 4 visual gate pending on a novel mobile Competências state (69 of 70 captures established, no whole-manifest match). F-04 capture variants, F-06 non-cleaning build, T-02 lifecycle coverage in CI uses mocks. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox and real D1 with real data unverified.
Tests: Live main preflight passed (154 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks). The pinned merge preflight passed (149 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks).
