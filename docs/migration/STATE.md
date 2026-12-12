# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: a651c88f56f7d8180cfd4878752cef4b9592620544e1a5b62f53147f97a54d7e (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy. Added equivalence tooling for 30 routes with 40 tab stops each. Hydrated the existing main, preserved native details and captured install events before commit. Migrated overview, including the original concurrent records and session sequence. Migrated History. Migrated Knowledge. Migrated Documents.
Next action: Migrate Integrations.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 2 × 70 captures in the main state sets). 30 equivalent route dumps except expected JS changes for overview history career knowledge documents. Roadmap preserved. The two known Knowledge attribute order differences are checked explicitly in this and subsequent comparisons. Changed bundles (raw/gzip): documents [('standalone.js', 242086, 75287)]
