# Migration state

Stage: 2 — `feat/react-foundation`
Status: in progress
Last good commit: 0ad650cfae32dc15fe481ed9c7987b4f4407806ea7f6548700d71dae5f0055d3
Done: Stage 1 merged at 27cc0f2 (PR #32). Captured the main reference and opened S2-R01. Pinned React and React DOM 19.3.1 and TypeScript 5.9.3.
Next action: Extract the pure handoff module to shared/praxis-handoff-core.mjs.
Broken or unverified: Stage 2 pending. Stage 1 PE-01, PE-02, U-01–U-07 and L-01–L-03 remain. No live Cloudflare, real OAuth clients, phones or manual visual review.
Tests: npm test (143 Node, 5 Python), mcp/remote (11), build and browser suite passed. Manifest identical (70/70), all nine bundle entries unchanged. Clean npm ci passed. Intent run and two dependency runs varied by two pixels in 1200-knowledge.png only. Full reruns matched the original main manifest without changing the tests. First 1 attempt(s) showed the same two-pixel knowledge variation, followed by a full exact rerun.
