# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: in progress
Last good commit: `01018c1e88bae8370cab2eb7c3d2c98786d2f66933c450c205877931631bf540`
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400.
Next action: Implement scripts/ui-check.mjs with separate preview instances per suite to preserve the real request limit.
Broken or unverified: Full browser pass, CI, real services and phones.
Tests: npm test passed (138 Node, 5 Python). Member profile now returns 200. Initial exploratory Chromium run reached the 90-request limit on Watchdog settings.
