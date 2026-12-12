# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: 8bed4d4cb9b3abf6d77d8b5560d76823ba675df7007cedfbb394e18b43909f02 (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy. Added equivalence tooling for 30 routes with 40 tab stops each. Hydrated the existing main, preserved native details and captured install events before commit.
Next action: Move overview into ui/Overview.tsx.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 2 × 70 captures in the main state sets). Chose hydration over replacement to retain static nodes. All 30 dumps byte-identical. A blocked-script and stalled-API probe confirmed equal pre-script and pending geometry at both widths, retaining the original header. Only standalone.js changed (229395 raw / 71229 gzip).
