# Migration state

Stage: 8 — `feat/react-watchdog`

Status: in progress (S8-R01)

Last good commit: d978ef9 (parent of this checkpoint)

Done: Stage 7 merged as [PR #42](https://github.com/indiolibanes/Praxis/pull/42) at 714b60b. Independent review READY. [PR Test](https://github.com/indiolibanes/Praxis/actions/runs/49152003304) and [main Test](https://github.com/indiolibanes/Praxis/actions/runs/49163831204) passed.

Next action: complete the mutation matrix and paired campaigns in docs/migration/audit/S8.md.

Open owner decision: S7 L-1. A failed removal during extraction can lose its failure message when extraction finishes. Legacy behaves the same. Outside Stage 8.

Tests: Wiring and verification. See [S8-R01](log/S8-R01.md). Local synthetic fixtures only. Live services, physical devices and assistive technology unverified.
