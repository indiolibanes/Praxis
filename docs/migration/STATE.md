# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: 694e5a662902317725f60fda0bd2c46937c07c18b99f97ecbcbc16b2e0c9d4f7 (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy. Added equivalence tooling for 30 routes with 40 tab stops each. Hydrated the existing main, preserved native details and captured install events before commit. Migrated overview, including the original concurrent records and session sequence. Migrated History. Migrated Knowledge. Migrated Documents. Migrated Integrations. Added CI shell checks on the existing 30 routes and two member install cases.
Next action: Measure performance and close stage 3.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (149 Node, 5 Python, 11 remote, 2 × 70 captures in the main state sets). Verified singleton hooks and listeners, entry requests, one session, late install renders preserving shell attributes, native details focus, click-away, early and late offers, standalone hiding, owner/member diagnostics, no browser or CSP errors. All route comparisons pass with the recorded asset and input attribute changes. Bundles unchanged from integrations2.
