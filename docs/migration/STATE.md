# Migration state

Stage: 2 — `feat/react-foundation`
Status: ready for audit
Last good commit: 81bad3d8ac4bd335d484e29c7bb64d30222b8ecdd337482521a597aefc8563b7
Done: Stage 1 merged at 27cc0f2 (PR #32). Stage 2 adds React 19.3.1, strict TypeScript 5.9.3, the TSX LegacyMount bootstrap, shared handoff and resume logic with compatibility exports, and a CI type check. Independent audit round S2-R02 is complete: verdict READY WITH CONDITIONS in `docs/migration/audit/S2.md`; F-01 (type guarantees test), F-05 (PR text) and F-07 (Share mirror README) are fixed. The commit after the last good one changes documents only.
Next action: merge PR #33 only after the Test workflow of the newest head is green. The first stage 3 unit must then record stage 2 as merged here, settle the LegacyMount lifecycle (F-02), and use the visual protocol of `audit/S2.md` XIX. Stage 3 may not add `@types/react` or `@types/react-dom` until the owner authorizes them (F-03).
Broken or unverified: F-02 (LegacyMount cannot be unmounted and mounted again in one document), F-03 (local React declarations are too narrow for stage 3), F-04 (the capture baseline has two pixel states for 10 of 70 captures, also on main), F-06 (`dist/` is not cleaned before a build), F-08 and F-09 (recorded). Not verified: visual QA by a person, live Cloudflare, real OAuth clients, physical phones, Safari, Firefox, bfcache restore.
Tests: npm test (147 Node, 5 Python), mcp/remote (11), npm run typecheck, npm run build and scripts/ui-check.mjs pass on a clean install; results of the final head are in `docs/migration/log/S2-R02.md` and in the Test workflow.
