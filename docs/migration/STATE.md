# Migration state

Stage: 8 — `feat/react-watchdog`

Status: Stage 8 reviewed (Astra, S8-R04: READY WITH CONDITIONS); waiting for the owner's V-2 decision and merge

Last good commit: 6ea7097 (S8-R02: each Watchdog phrase is one text node; the verifier compares text nodes unjoined)

Done: React Watchdog, three-language browser checks, isolation, visual and performance campaigns. The independent review of d358de8 was HOLD for M-1 (split text nodes changed the 390 overview under Chromium 158.0.8127.107). Opus corrected M-1 in [S8-R02](log/S8-R02.md). See [audit](audit/S8.md).

Stage 7 merged as [PR #42](https://github.com/indiolibanes/Praxis/pull/42) at 714b60b. Independent review READY. [PR Test](https://github.com/indiolibanes/Praxis/actions/runs/49152003304) and [main Test](https://github.com/indiolibanes/Praxis/actions/runs/49163831204) passed.

Next action: the owner decides V-2 and the merge. The S8-R04 supplement is not part of Stage 8; a refined version is a Stage 9 prerequisite that Astra reviews independently. No Stage 9 work before the owner's go-ahead.

Open owner decisions:

- S7 L-1. A failed removal during extraction can lose its failure message when extraction finishes. Legacy behaves the same. Outside Stage 8.
- S8 L-2. A Watchdog save that succeeds after the person closed that editor and opened another closes the second editor and discards its input. Legacy behaves the same.
- S8 V-2. Inbox and refunds captures vary at the tab bar's rounded corners on both trees (at most 46 pixels, max channel delta 2). 18 candidate states were not reproduced exactly on main. See [audit](audit/S8.md).

Tests: 172 Node, 5 Python, 11 offline MCP, 30 route dumps, 207 browser scenarios and 28 detected regressions. See [S8-R01](log/S8-R01.md). After S8-R02, the Watchdog reference was regenerated from built main with unjoined text nodes; 48 of 48 scenarios pass and the paired check matches all 36 screenshots under Chromium 158.0.8127.107. Local synthetic fixtures only. Live services, physical devices and assistive technology unverified.
