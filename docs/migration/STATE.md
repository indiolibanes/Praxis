# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: in progress
Last good commit: `28afa84264a11e31d786b463e69d12c4006a354a8df27b0e0bdf739d4e88f8ec`
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400. / 28afa8426 Playwright navigation, screenshots, CSP, console, HTTP and bundle checks.
Next action: Wire scripts/ui-check.mjs into .github/workflows/test.yml.
Broken or unverified: CI, manual visual review, connected mailboxes, real Cloudflare, OAuth and devices.
Tests: npm test passed (138 Node, 5 Python). Chromium passed 32 captures per width (390, 1200), no console or CSP errors. Nine asset sizes recorded.
