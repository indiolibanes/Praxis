# Migration state

Stage: 4 — `feat/react-applications`
Status: in progress
Last good commit: `a03a749460fb71d2d12671b0030cb01844dc05fcac2fb4de7bd7b3603cf20bad` (unit 1 visual baseline checkpoint)
Done: Stage 3 merged at 0f29547 (PR #34), verdict READY WITH CONDITIONS, owner accepted the legacy-route cost. Stage 4 intent and the baseline gates on the pinned merge and live main are in `docs/migration/log/S4-R01.md`. Git shows live main advanced to `79db0e6` with the separate Radar write fix (PR #35).
Unit 1 recorded 12 complete runs on the pinned merge (840 captures, 73 states). All six application screens and the opportunity list were stable at both widths.
Unit 2 recorded the applications contract and design in `docs/migration/design/S4-applications.md`.
Unit 3 added the 43-scenario browser verifier and the two-checkout comparison. All scenarios agree with live main on the legacy routes.
Unit 4 added the list, filters and list actions in `ui/Applications.tsx`.
Next action: reproduce the unit 4 mobile Competências capture on the clean pinned reference before advancing the visual gate.
Broken or unverified: unit 4 visual gate pending on a novel mobile Competências state (69 of 70 captures established, no whole-manifest match). F-04 capture variants, F-06 non-cleaning build, T-01 comparison present and awaiting the migrated implementation, T-02 lifecycle coverage in CI uses mocks. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox and real D1 with real data unverified.
Tests: Live main preflight passed (154 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks). The pinned merge preflight passed (149 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks).
