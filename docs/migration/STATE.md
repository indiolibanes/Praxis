# Migration state

Stage: 4 — `feat/react-applications`
Status: ready for audit
Last good commit: `cca85fdc7a8b6a2c9902bbb4252e7cfdc5db110a654a7421ede6ef5e3be2368e` (wired application routes, closing changes add evidence and scenarios)
Done: Stage 3 merged at 0f29547 (PR #34), verdict READY WITH CONDITIONS, owner accepted the legacy-route cost. Stage 4 intent and the baseline gates on the pinned merge and live main are in `docs/migration/log/S4-R01.md`. Git shows live main advanced to `79db0e6` with the separate Radar write fix (PR #35).
Unit 1 recorded 12 complete runs on the pinned merge (840 captures, 73 states). All six application screens and the opportunity list were stable at both widths.
Unit 2 recorded the applications contract and design in `docs/migration/design/S4-applications.md`.
Unit 3 added the 43-scenario browser verifier and the two-checkout comparison. All scenarios agree with live main on the legacy routes.
Unit 4 added the list, filters and list actions in `ui/Applications.tsx`.
Unit 5 added the submission form and draft suggestions. Its complete manifest matches pinned runs 10 and 12.
Unit 6 added detail rendering, versions and history. Its complete manifest matches pinned runs 10 and 12.
Unit 7 added the React detail editor and merge controls. The legacy behavior lab now has 56 passing scenarios.
Unit 8 activated both React application routes. The 57 real-browser scenarios agree with live main. Two complete visual runs pass the per-capture gate.
Unit 9 completed 60 matching browser scenarios, 19 caught mutations and 96 paired performance samples. The closing capture run matches the established states.
Next action: Claude audits the stage 4 pull request and records any required fixes. The owner decides and merges.
Broken or unverified: two isolated historical résumé capture states were excluded from the confirmed baseline. The exact unit 4 retry and all wired runs passed the strict capture gate. F-06 still requires cleaning build directories. Human visual QA, live Cloudflare and OAuth, physical phones, Safari, Firefox and real D1 with real data remain unverified.
Tests: Closing gate passed with 150 Node, 5 Python, 11 remote, strict typecheck, clean build, 60 two-tree browser scenarios, 30 equivalence dumps and 70 established screenshot states. The published head's Test workflow is tracked on the pull request.
