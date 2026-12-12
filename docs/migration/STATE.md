# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: fixing
Last good commit: 088277352ec3e79ad93133c8f6274b0d8cf602e2008c164aa8ab67a25464e835 (F-06; F-07 follows and is verified by the log of this round).
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400. / 28afa8426 Playwright navigation, screenshots, CSP, console, HTTP and bundle checks. / 111ea4672 CI runs the browser suite and archives screenshots and size report.
Next action: Audit round S1-R02, fix F-08 (whole CSP and the Webmail variant, response security headers) in `scripts/ui-check.mjs`; then F-09 (late errors), F-10 (workflow) and F-11 (report format) as listed in `docs/migration/audit/S1.md`. F-01 to F-07 are fixed.
Broken or unverified: Full visual review, live Cloudflare, connected mail, OAuth and physical phones.
Tests: npm test passed (138 Node, 5 Python), npm run build passed, mcp/remote passed 11/11 with Chromium. Playwright passed 64 screenshots and CSP/console checks at 390 and 1200 px. Workflow YAML parsed. GitHub Actions run 48919238807 passed, including Chrome and ui-baseline upload.
