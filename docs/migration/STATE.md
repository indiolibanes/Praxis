# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: b5aaddc6a01e8a78fc935ce40eb4e54ea88ce24b8727fa8aeac1d02350032534 (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests.
Next action: Pin the D4 packages in package.json.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 1 × 70 captures in the main state sets). Removing the document guard in a disposable copy failed the remount test. The original cleanup no longer erases the host.
