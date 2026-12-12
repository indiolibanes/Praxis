# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: fixing
Last good commit: `111ea4672d1bde874cc0568a5cf5eb8b9757dcff06a377499f790323d44020f3`
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400. / 28afa8426 Playwright navigation, screenshots, CSP, console, HTTP and bundle checks. / 111ea4672 CI runs the browser suite and archives screenshots and size report.
Next action: Audit round S1-R02 in progress (see `docs/migration/log/S1-R02.md`). Run `scripts/ui-check.mjs` independently, inspect the screenshots and record findings in `docs/migration/audit/S1.md`.
Broken or unverified: Full visual review, live Cloudflare, connected mail, OAuth and physical phones.
Tests: npm test passed (138 Node, 5 Python), npm run build passed, mcp/remote passed 11/11 with Chromium. Playwright passed 64 screenshots and CSP/console checks at 390 and 1200 px. Workflow YAML parsed. GitHub Actions run 48919238807 passed, including Chrome and ui-baseline upload.
