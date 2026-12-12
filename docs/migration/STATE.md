# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: fixing
Last good commit: cc856dd193e58c6e7cac6a6a0d9f456e7ec92107612cfd933c1d1b2b3cdad753 (F-05; F-06 follows and is verified by the log of this round).
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400. / 28afa8426 Playwright navigation, screenshots, CSP, console, HTTP and bundle checks. / 111ea4672 CI runs the browser suite and archives screenshots and size report.
Next action: Audit round S1-R02, fix F-07 (headings and actions asserted; generic page-health checks: overflow, h1, accessible names, alt text) and F-08 (whole CSP and the Webmail variant) in `scripts/ui-check.mjs`; then F-09 to F-11 as listed in `docs/migration/audit/S1.md`. F-01 to F-06 are fixed.
Broken or unverified: Full visual review, live Cloudflare, connected mail, OAuth and physical phones.
Tests: npm test passed (138 Node, 5 Python), npm run build passed, mcp/remote passed 11/11 with Chromium. Playwright passed 64 screenshots and CSP/console checks at 390 and 1200 px. Workflow YAML parsed. GitHub Actions run 48919238807 passed, including Chrome and ui-baseline upload.
