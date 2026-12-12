# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: 13c18f3617e43a871c4e750155170fb76aeb78d04ed70732bda0326fc1b59c3b (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states.
Next action: Guard the document lifetime in ui/LegacyMount.tsx.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (147 Node, 5 Python, 11 remote, 1 × 70 captures in the main state sets). Main 3da3abc, Chromium 141.0.7390.0, Playwright 1.56.1, Node 24.24.0. Two states each for knowledge (both widths) and mobile Competências. No other variants in these twelve runs. Unit 0 also passed.
