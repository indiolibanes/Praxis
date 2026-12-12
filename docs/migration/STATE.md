# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: 13de3f49a7d42a7e2fb668606228e99e3fcc8d1437e62fd3175b45503ea785ae (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy. Added equivalence tooling for 30 routes with 40 tab stops each. Hydrated the existing main, preserved native details and captured install events before commit. Migrated overview, including the original concurrent records and session sequence. Migrated History. Migrated Knowledge.
Next action: Migrate Documents and Roadmap.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 2 × 70 captures in the main state sets). 30 equivalent route dumps except removal of praxis.js on migrated routes and React input serialization: maxlength before type on search and value before name on hidden view. Exact raw equality after those two swaps. Additional synthetic Chromium probe on main and branch verified encoded query, clipboard and feedback, one versions and one references GET across open/close/reopen. standalone.js 240425/74716 raw/gzip.
