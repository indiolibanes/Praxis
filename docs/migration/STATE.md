# Migration state

Stage: 6 — `feat/react-profile-resume`
Status: in progress
Last good commit: `abf6746` (Accounts, profile and photo migrated; résumé still legacy)
Done: Stage 5 merged at e3202eb (PR #40), verdict READY WITH CONDITIONS. Git supersedes the pending decision in the previous state. Unit 0 records the role-based write decision in docs/migration/log/S6-R01.md. Unit 1 established 86 states in docs/migration/log/S6-visual.md. Unit 2 documented contracts in design/S6-profile-resume.md. Unit 3 covers nested runtime imports. Unit 4 added reviewed browser observations.
Next action: round S6-R02 (Claude) implements the résumé (units 6 to 10); see docs/migration/log/S6-R02.md.
Broken or unverified: S5-04 remains separate. T-05 and S5-06 require verification in this stage. Human visual QA, production services, OAuth, physical phones, Safari and Firefox unverified.
Tests: main passed 158 Node, 5 Python, 11 remote, typecheck, clean build, 70 captures, 30 route dumps, 60 Applications and 18 Opportunities (one timeout before a full retry).
