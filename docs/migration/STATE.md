# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: not started
Last good commit: `93ee2a7` (`main`)
Done: step 0 (audit, scope and plan)
Next action: create `chore/ui-safety-net` from `main`, write `docs/migration/log/S1-R01.md`, then build a local preview server that runs `web/praxis/functions/_middleware.js` handlers on SQLite with synthetic data.
Broken or unverified: nothing changed in code. Visual QA, real Cloudflare and real phones not verified.
Tests: `npm test` → 138 Node and 5 Python pass; `mcp/remote` → 10 pass, 1 skipped.
