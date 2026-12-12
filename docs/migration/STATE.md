# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: 5be6279ba7338aade81a9658a265148baf72d71b1f14a2306427bc9f0bfdc1c3 (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy. Added equivalence tooling for 30 routes with 40 tab stops each.
Next action: Mount the shell in ui/Shell.tsx.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 1 × 70 captures in the main state sets). Ran first on main. UUID-only normalization exposed random chip IDs on two resume tabs. Included those IDs and reran main first. The first local screenshot run hit a 404 when the next build cleared its assets. Kept that partial run. Clean isolated rerun passed and all 30 JSON dumps matched byte for byte.
