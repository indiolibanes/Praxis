# Migration state

Stage: 2 — `feat/react-foundation`
Status: in progress
Last good commit: 0a4d9b45291c7af0b28910c6e6f5ac7a973614ee873ed9eecd52816f698c8c26
Done: Stage 1 merged at 27cc0f2 (PR #32). Captured the main reference and opened S2-R01. Pinned React and React DOM 19.3.1 and TypeScript 5.9.3. Moved praxis-handoff-core byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/draft-suggestions.mjs and mcp/application-tools.mjs. Moved praxis-resume-assist byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/resume.mjs. Added a strict TSX entry. Local declarations cover only the React APIs used, respecting the package limit. Legacy JavaScript remains unchecked.
Next action: Wire the new entry into scripts/build-pages.mjs.
Broken or unverified: Stage 2 pending. Stage 1 PE-01, PE-02, U-01–U-07 and L-01–L-03 remain. No live Cloudflare, real OAuth clients, phones or manual visual review.
Tests: npm test (143 Node, 5 Python), mcp/remote (11), build and browser suite passed. Manifest identical (70/70), praxis.js 174231/48736 → 174203/48764. npm run typecheck passed. Null host mutation failed with TS2322. Moved config into ui/ because a root config changed mail.js from 363089/75173 to 363135/75186. Reverted that size change. The initial experiment also showed a two-pixel knowledge variation at 390 px. Default entry not yet switched. The first four scoped runs varied on knowledge only. An isolated clean main probe also reproduced the two-pixel 390 px variation. 4 of 4 complete manifests identical.
