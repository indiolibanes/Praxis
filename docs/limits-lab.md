# Limits Lab

Open **Vagas → Laboratório de limites** or visit `/?view=limits`. Use `&lang=en` or `&lang=it` for English or Italian. The feature is off by default.

1. In Open with Gemini, choose the files and request, then explicitly copy and open the destination. You decide whether to paste or submit the package there. Praxis does not contact the provider.
2. In the same Praxis tab, choose **Use last package** within 30 minutes. Check the provider and measurements, enter your plan and choose an outcome. You can also enter the numbers manually. Use pending if you intend to report the result later.
3. Save once per handoff. The local suggestion is reusable until expiry. A new intentional submission creates a separate observation. Use **Edit** to update an existing report. **Delete** requires a second confirmation and cannot be undone.

Sizes describe the final Markdown package, including formatting. Characters are JavaScript UTF-16 units. Bytes measure UTF-8. Files exclude skipped items. Redactions count replacements, including names. The latest successful copy can leave those numbers, the provider and a timestamp in tab storage. The app checks age before offering and importing the suggestion. Storage may survive sign-out in the same tab. Close shared tabs. No suggestion is saved to the server automatically. If storage is blocked, enter measurements manually.

The plan and optional note are stored as entered after normalization. Never put secrets, filenames, requests or package text in them. Use at most 40 and 280 characters respectively. The app does not infer outcomes. A refusal may have other causes. Compare the largest accepted size with the smallest truncated or refused size within each plan and provider. Rate limits are counted separately. Sample sizes matter. These observations do not establish hard limits.

## Operations

Use only the standalone Praxis database and the existing verified Access configuration. After separate release approval, apply [0014](../migrations/0014_limits_lab.sql) after the account migrations and set PRAXIS_LIMITS_ENABLED to the exact string true. With the flag absent the route cannot save or list. Disable the flag to stop access while retaining existing rows. Do not grant the feature to Share or an MCP client.

The [contract](limits-lab/design.md) describes validation, replay and conflict handling. After a revision conflict reload the page and review the latest version before editing. If a save response is lost, retry unchanged in the same form or check history before creating a new record. A deleted id is no longer reserved.

For synthetic verification, build from a clean checkout and run `node scripts/ui-limits-check.mjs --verify` with playwright-core 1.56.1 and PRAXIS_TEST_CHROMIUM set to an absolute executable. The first reference came from clean reviewed commit 7dafe5a595937df62111e63b9640c0ce9bdb0b71568765f3b68a2c7fb4152483. R02 captured the same 60 state digests from the reviewed clean source e7840da510abd9334d403496a3564143e9fe84e8fd5c9ddd1eac4932eec0ce25 in [run 49498164043](https://github.com/indiolibanes/Praxis/actions/runs/49498164043). The S9 baseline predates this route.
