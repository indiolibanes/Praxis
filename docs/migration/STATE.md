# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: fixing
Last good commit: 7958d6d679df564befd7d87fe8c19107c3c32c8766d1703f9cfefd32c059f5d8 (F-04; F-05 follows and is verified by the log of this round).
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400. / 28afa8426 Playwright navigation, screenshots, CSP, console, HTTP and bundle checks. / 111ea4672 CI runs the browser suite and archives screenshots and size report.
Next action: Audit round S1-R02, fix F-06 (richer fixtures: several applications, opportunities, subscriptions, ledger entries and a refund case; filter and search assertions) in `scripts/ui-preview.mjs` and `scripts/ui-check.mjs`; then F-07 to F-11 as listed in `docs/migration/audit/S1.md`. F-01 to F-05 are fixed.
Broken or unverified: Full visual review, live Cloudflare, connected mail, OAuth and physical phones.
Tests: npm test passed (138 Node, 5 Python), npm run build passed, mcp/remote passed 11/11 with Chromium. Playwright passed 64 screenshots and CSP/console checks at 390 and 1200 px. Workflow YAML parsed. GitHub Actions run 48919238807 passed, including Chrome and ui-baseline upload.
