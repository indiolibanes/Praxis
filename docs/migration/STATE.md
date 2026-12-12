# Migration state

Stage: 4 — `feat/react-applications`
Status: in progress
Last good commit: `0f2954763911981c51ef4e62d1460926a470f8f2516e666ee2a7e43bc6beb1d4` (pinned starting point)
Done: Stage 3 merged at 0f29547 (PR #34), verdict READY WITH CONDITIONS, owner accepted the legacy-route cost. Stage 4 intent and the baseline gates on the pinned merge and live main are in `docs/migration/log/S4-R01.md`. Git shows live main advanced to `79db0e6` with the separate Radar write fix (PR #35).
Next action: Unit 1, collect at least 12 complete visual reference runs on the clean pinned commit and record capture states in `docs/migration/log/S4-R01.md`.
Broken or unverified: F-04 capture variants, F-06 non-cleaning build, T-01 head versus main comparison absent, T-02 lifecycle coverage in CI uses mocks. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox and real D1 with real data unverified.
Tests: Live main preflight passed (154 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks). The pinned merge preflight passed (149 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 equivalence dumps with stage 3 checks).
