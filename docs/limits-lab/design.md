# Limits Lab design

One row in praxis_limits per account and UUIDv4 requestId (also the record id). The only foreign key is praxis_accounts.id. Order by creation time then id within the account. Keep UTC timestamps, revision, a digest of the normalized creation fields and the values below. No package text, file names, redaction details or account ids in responses. No request logging. Notes and plans are user input, never sourced from the package. Do not paste private information there.

## Contract

Only the standalone site with PRAXIS_LIMITS_ENABLED=true accepts writes through the existing verified account, origin and rate checks. GET /api/praxis-limits/v1/records lists the account. POST there creates (201), replays identical normalized input (200 with the current row) or conflicts (409 idempotency_conflict). PUT /api/praxis-limits/v1/records/{id} replaces plan, note and outcome together. DELETE there requires confirm=true and physically removes the row including the idempotency key. A later deliberate reuse can create again. Both mutations require the current positive integer revision in the body and an atomic match. Missing or foreign rows return 404 and stale revisions 409 revision_conflict. Use JSON objects only, 4 KiB UTF-8 maximum, no extra keys. Reject invalid input with 400, missing configuration or storage with 503.

| Field | Validation |
| --- | --- |
| provider | gemini, claude or chatgpt |
| plan | NFC, whitespace collapsed, 1–40 Unicode code points |
| note | optional, same normalization, 0–280 |
| characters, bytes | nonnegative integers up to 3,600,000 UTF-16 units and 10,800,000 UTF-8 bytes, consistent with the handoff cap |
| files, skipped, redactions | integers from 0 to 10,800,000 |
| outcome | pending, accepted, truncated, refused, rate_limited or unknown |

Group normalized plans case-insensitively within each provider. Compare UTF-8 bytes. Only truncated and refused count toward the smallest observed size limit. A rate limit describes frequency and has a separate count. Show all outcomes and sample sizes. Never infer a provider ceiling or an outcome.

## Interaction and inventory

Use the existing career menu beside Handoff, with a lazy limits.js entry for /?view=limits. Include it explicitly in build, route, dump, asset and CI inventories. Keep the four frozen files and the S9 pin. The menu link changes shell HTML. Handoff content, requests and controls must stay identical. Stop on any changed frozen observation. The S9 checkout has no Lab counterpart.

After successful user-triggered copy, store only provider, five metrics and a millisecond timestamp under praxis.limits.v1 in sessionStorage. Treat storage as untrusted, tolerate unavailable storage, reject extra keys and future or 30-minute-old entries. Recheck at prefill. No provider requests. Saving requires explicit submission. The tab may outlive a login, so prefill is optional and never contains account information.

Use labelled controls, a polite status, focus on the plan after save or deletion and restoration on cancel. Ask a second time before deleting. Supply Portuguese (Laboratório de limites), English (Limits Lab) and Italian (Laboratorio dei limiti) copy for forms, statuses and comparisons.

## Counterexamples

Independently inject stored request, file name and secret, crossed account, missing account check, preview acceptance, invalid outcome, negative count, duplicate insertion, stale update, unconfirmed deletion, expired or contaminated bridge, automatic copy and open, expanded connect-src, missing localized text per language and a dropped inventory entry. Require a named failure and clean recovery.
