# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: aef2f11782bb025b287e916b70c91a99b39a453967ce9453d0887291e33d921d (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy.
Next action: Implement scripts/ui-equivalence.mjs and run it against main first.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 1 × 70 captures in the main state sets). D4 left all build files identical to unit 2. No later-stage source changes needed. The career mail placeholder is unreachable after the middleware redirect.
