# Migration state

Stage: 2 — `feat/react-foundation`
Status: in progress
Last good commit: 9773f73dd8e2bacf0ee6df4822d83fc4441bcb17e4ed895451647a95b42fe1bc
Done: Stage 1 merged at 27cc0f2 (PR #32). Captured the main reference and opened S2-R01. Pinned React and React DOM 19.3.1 and TypeScript 5.9.3. Moved praxis-handoff-core byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/draft-suggestions.mjs and mcp/application-tools.mjs. Moved praxis-resume-assist byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/resume.mjs. Added a strict TSX entry. Local declarations cover only the React APIs used, respecting the package limit. Legacy JavaScript remains unchecked. Compiled LegacyMount into standalone.js for every route. Preserved the original dispatcher, view imports and Radar splitting. Added the CI type check and a test for the step, command, project settings and TSX inclusion.
Next action: Review the final diff and mark docs/migration/STATE.md ready for audit before opening the PR.
Broken or unverified: Stage 2 pending. Stage 1 PE-01, PE-02, U-01–U-07 and L-01–L-03 remain. No live Cloudflare, real OAuth clients, phones or manual visual review.
Tests: npm test (144 Node, 5 Python), mcp/remote (11), build and browser suite passed. Manifest identical (70/70), praxis.js 174231/48736 → 174203/48764, standalone.js 2054/810 → 225279/70007. npm run typecheck passed. The independent first-load probe saw only standalone.js plus the selected view script for career, Watchdog, Webmail and Radar. No eager PDF. Only two output files changed from main. The praxis.js changes are source path comments. 1 of 4 complete manifests identical. Other runs differed only at the same two knowledge pixels.
