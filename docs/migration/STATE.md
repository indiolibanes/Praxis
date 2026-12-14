# Migration state

Stage: 10 — `chore/react-cleanup`

Status: in progress. Stage 9 merged. PR #44 merged as e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8 on 14 December 2026. Parents e641ca7fe033801ab664b89737116f3c7d4f10259c414219f23944567e02bc05 and 370bc125f26f4c023134065a36f20407b8380b6f8b9bb1df2f1f6beb5cd45a0f (final PR head). git merge-base --is-ancestor passed after fetch. PR Test 49382119620 and push Test 49383679414 (head_sha e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8) passed.

Last tested code: S9-R02 head. See [round log](log/S9-R02.md) and [audit](audit/S9.md).

Stage 8 merged in PR #43 at e641ca7fe033801ab664b89737116f3c7d4f10259c414219f23944567e02bc05. PR Test 49341053947 and push Test 49343746949 passed. Owner accepted V-2 for Stage 8 only. No later tolerance. S7 L-1 (lost Radar error) and S8 L-2 (late Watchdog save closes another draft) remain open.

Next action: inventory the browser dependencies and document the cleanup design. Open owner decisions: S7 L-1, S8 L-2 and S9 P-1 (a send rejected after the review was closed is not announced; legacy behaves the same).

Stage 9 tests: 173 Node, 5 Python, strict TypeScript, 11 MCP tests, build and every browser check. Webmail: 27 scenario groups (9 × pt-BR, en, it), including the narrow-screen journey. Pixel differences are explained in audit/S9.md.
