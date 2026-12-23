# Limits Lab

Open **Vagas → Laboratório de limites** or visit `/?view=limits`. Use `&lang=en` or `&lang=it` for English or Italian. The feature is off by default.

1. After a conversation with an assistant, open Limits Lab and enter the sizes of what you sent. Praxis does not contact the provider.
2. Check the provider, enter your plan and the measurements, and choose an outcome. Use pending if you intend to report the result later.
3. Save once per conversation. A new intentional submission creates a separate observation. Use **Edit** to update an existing report. **Delete** requires a second confirmation and cannot be undone.

Characters are JavaScript UTF-16 units and bytes measure UTF-8. Files count what you attached.

The plan and optional note are stored as entered after normalization. Never put secrets, filenames, requests or package text in them. Use at most 40 and 280 characters respectively. The app does not infer outcomes. A refusal may have other causes. Compare the largest accepted size with the smallest truncated or refused size within each plan and provider. Rate limits are counted separately. Sample sizes matter. These observations do not establish hard limits.

## Operations

Use only the standalone Praxis database and the existing verified Access configuration. After separate release approval, apply [0014](../migrations/0014_limits_lab.sql) after the account migrations and set PRAXIS_LIMITS_ENABLED to the exact string true. With the flag absent the route cannot save or list. Disable the flag to stop access while retaining existing rows. Do not grant the feature to Share or an MCP client.

The [contract](limits-lab/design.md) describes validation, replay and conflict handling. After a revision conflict reload the page and review the latest version before editing. If a save response is lost, retry unchanged in the same form or check history before creating a new record. A deleted id is no longer reserved.

For synthetic verification, build from a clean checkout and run `node scripts/ui-limits-check.mjs --verify` with playwright-core 1.56.1 and PRAXIS_TEST_CHROMIUM set to an absolute executable. The first reference came from clean reviewed commit 7dafe5a595937df62111e63b9640c0ce9bdb0b71568765f3b68a2c7fb4152483. R02 captured the same 60 state digests from the reviewed clean source e7840da510abd9334d403496a3564143e9fe84e8fd5c9ddd1eac4932eec0ce25 in [run 49498164043](https://github.com/indiolibanes/Praxis/actions/runs/49498164043). The S9 baseline predates this route.
