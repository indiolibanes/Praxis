# Migration state

Stage: 5 — `feat/react-opportunities`
Status: ready for audit
Last good commit: `12ef55d` (application tree)
Done: Stage 4 merged at 6388ffc (PR #37), verdict READY WITH CONDITIONS. Stage 5 restarts from that merge. Feed, filters, matching, detail, decisions, opportunity application forms, Integrations and local handoff are in React. The D5 archive preserves draft PR #38. Unit 9 and 11 raster states are reproduced on clean main.
Next action: audit Stage 5 against current main following docs/migration/design/S5-opportunities.md and docs/migration/log/S5-R01.md.
Broken or unverified: Main rejects legacy opportunity drafts with invalid_input. S4-03 remains a separate accessibility decision. See the round log for environment limitations.
Tests: 156 Node, 5 Python, 11 remote, typecheck, clean build, 30 route dumps, 60 Applications cases, 18 Stage 5 cases, 23 detected mutations and exact capture states.
