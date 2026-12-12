# Migration state

Stage: 2 — `feat/react-foundation`
Status: in progress
Last good commit: c944893ac4cb2aaf1be7f82eb3bedf208a4dddf1463220cc7535a1c9d86f7a0a
Done: Stage 1 merged at 27cc0f2 (PR #32). Captured the main reference and opened S2-R01. Pinned React and React DOM 19.3.1 and TypeScript 5.9.3. Moved praxis-handoff-core byte-for-byte into shared/ with a compatibility re-export. Updated only import paths for src/draft-suggestions.mjs and mcp/application-tools.mjs.
Next action: Extract shared/praxis-resume-assist.mjs.
Broken or unverified: Stage 2 pending. Stage 1 PE-01, PE-02, U-01–U-07 and L-01–L-03 remain. No live Cloudflare, real OAuth clients, phones or manual visual review.
Tests: npm test (143 Node, 5 Python), mcp/remote (11), build and browser suite passed. Manifest identical (70/70), praxis.js 174231/48736 → 174217/48761. All re-exported bindings match by identity. 3 of 4 complete manifests identical. Other runs differed only at the same two knowledge pixels.
