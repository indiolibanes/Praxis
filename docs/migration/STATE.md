# Migration state

Stage: 3 — `feat/react-shell`
Status: in progress
Last good commit: df3e44faec7937b77becfd5d864066ced75c46d3fcd7bf995e141f5089863578 (preceding verified checkpoint)
Done: Stage 2 merged at 3da3abc (PR #33). Stage 3 intent and D4 recorded. Recorded 840 main captures, 73 distinct states. Settled F-02 with a one-document guard, late completion checks and tests. Resolved F-03 with @types/react 19.3.3 and @types/react-dom 19.3.0. Removed local declarations.
Next action: Complete docs/migration/design/S3-shell.md.
Broken or unverified: F-02, F-03, F-04. Human visual QA, live Cloudflare, OAuth clients, physical phones, Safari and Firefox unverified.
Tests: Full gate passed (148 Node, 5 Python, 11 remote, 1 × 70 captures in the main state sets). All previous expected codes retained. Numbers are valid React nodes, so the TS2786 probe now returns an invalid object. Added positive JSX/StrictMode/useState and negative tabIndex TS2322. Temporary projects under node_modules hid the missing JS export behind TS7016. Keeping the probe under the repository root restored TS2305.
