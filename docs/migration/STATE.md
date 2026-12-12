# Migration state

Stage: 5 — `feat/react-opportunities`
Status: in progress
Last good commit: f21f102 (previous checkpoint)
Done: Stage 4 merged at 6388ffc (PR #37), verdict READY WITH CONDITIONS. Stage 5 through unit 4. Port the feed, handled view, filters and refresh
Next action: Add the match block using the existing pure module.
Broken or unverified: Main rejects opportunity draft saves with invalid_input (S5-R01 unit 3). Preserve the contract and defer the server fix. S4-03 retained. See S5-R01 for environment limits.
Tests: Unit 3 passed 156 Node, 5 Python, 11 remote, typecheck, clean build, ui-check, 30 dumps, 60 Applications and 16 opportunity cases.
