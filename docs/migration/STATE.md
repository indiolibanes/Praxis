# Migration state

Stage: 4 — `feat/react-applications`
Status: in progress
Last good commit: `a03a749460fb71d2d12671b0030cb01844dc05fcac2fb4de7bd7b3603cf20bad` (unit 1 visual baseline checkpoint)
Done: Stage 3 merged at 0f29547 (PR #34), verdict READY WITH CONDITIONS, owner accepted the legacy-route cost. Stage 4 intent and the baseline gates on the pinned merge and live main are in `docs/migration/log/S4-R01.md`. Git shows live main advanced to `79db0e6` with the separate Radar write fix (PR #35).
Unit 1 recorded 12 complete runs on the pinned merge (840 captures, 73 states). All six application screens and the opportunity list were stable at both widths.
Unit 2 recorded the applications contract and design in `docs/migration/design/S4-applications.md`.
Next action: Unit 3, add the two-checkout scenario comparison and standalone CI gate in `scripts/`.
Broken or unverified: F-04 capture variants, F-06 non-cleaning build, T-01 head versus main comparison absent, T-02 lifecycle coverage in CI uses mocks. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox and real D1 with real data unverified.
Tests: Live main preflight passed (154 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks). The pinned merge preflight passed (149 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks).
