# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: 551abba0d6b7aa2612738f1cc5184570628c6260f981a11616b4b98d23386eb2 (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations. Documented hook inventory, DOM ownership and first paint strategy. Added equivalence tooling for 30 routes with 40 tab stops each. Hydrated the existing main, preserved native details and captured install events before commit. Migrated overview, including the original concurrent records and session sequence. Migrated History.
Next action: Migrate knowledge.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 2 × 70 captures in the main state sets). 30 equivalent route dumps except expected JS changes for overview history career. First gate history 69 and 70 known. Mobile Cursos d6a1fa1ef53d42b87859d836d47bf7d50c940c83ff189c2cd67f489959612d1c differed on 12 pixels x140–161 y274–275 only, both exact header crops present on main Competências. No reference change: 60 clean Cursos probes returned 59 original, one other (96728206228bf6fd41035d2c71dd0542e47cc27d11ec06e13ebf6dc2708c0344), none the divergent hash. All runs retained, repeated complete checks independently on unchanged code. Timeline preserves ten-record cut and descending timestamps. Changed bundles (raw/gzip): history2 [('standalone.js', 237909, 74027)]
