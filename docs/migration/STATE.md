# Migration state

Stage: 2 — `feat/react-foundation`
Status: in progress
Last good commit: 7e3eec09bcea7366a94062f06e59fd09944f3b22fc111b9c4c0a42e0c225513a
Done: Stage 1 merged at 27cc0f2 (PR #32). Captured the main reference and opened S2-R01. Pinned React and React DOM 19.3.1 and TypeScript 5.9.3. Moved praxis-handoff-core byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/draft-suggestions.mjs and mcp/application-tools.mjs. Moved praxis-resume-assist byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/resume.mjs. Added a strict TSX entry. Local declarations cover only the React APIs used, respecting the package limit. Legacy JavaScript remains unchecked. Compiled LegacyMount into standalone.js for every route. Preserved the original dispatcher, view imports and Radar splitting.
Next action: Enforce npm run typecheck in .github/workflows/test.yml and tests/ci-workflow.test.mjs.
Broken or unverified: Stage 2 pending. Stage 1 PE-01, PE-02, U-01–U-07 and L-01–L-03 remain. No live Cloudflare, real OAuth clients, phones or manual visual review.
Tests: npm test (143 Node, 5 Python), mcp/remote (11), build and browser suite passed. Manifest identical (70/70), praxis.js 174231/48736 → 174203/48764, standalone.js 2054/810 → 225279/70007. npm run typecheck passed. React loads in standalone.js because it owns the common bootstrap. Byte pairs compare with main. The four view imports remain dynamic and the PDF worker and chunks are still requested only by the member suite. 1 of 4 complete manifests identical. Other runs differed only at the same two knowledge pixels.
