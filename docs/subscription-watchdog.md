# Subscription Watchdog

The standalone Praxis site exposes `/subscriptions` and `/api/praxis-watchdog/v1` behind the same signed Cloudflare Access assertion, exact production host/branch, active account resolution, rate limit and same-origin write policy as the rest of the workspace. The subsystem stores its own data in the existing Praxis D1 and never performs an external cancellation, refund or payment.

## Architecture and configuration

- Apply `migrations/0011_watchdog.sql` after the existing Praxis migrations on the target database. Qualify the change against an isolated database before production.
- Set `PRAXIS_WATCHDOG_ENABLED=true` on the authorized standalone Pages environment and on the Worker built from `web/radar`. Both must bind the same dedicated Praxis DB as `PRAXIS_DB`. The default is disabled.
- The Watchdog uses the existing hourly Cron Trigger definition at minute 15. It runs independently of the Personal Radar feature flag and of browser sessions. The checked-in Radar Worker configuration does not establish that this Worker is installed in an account. Verify the Worker and its cron before relying on unattended delivery. The in-app channel is a durable notification queue in D1.
- Default reminder days are 30, 15, 7, 3, 1 and 0 in `America/Campo_Grande`. Dates are calendar dates. The one-day milestone is the previous local day; a renewal time cannot be inferred from a day alone. The scheduler writes the nearest applicable milestone after delayed discovery, then advances at subsequent milestones. The first valid milestone is also written when a subscription is saved.
- A confirmed recurring rule can project beyond the entered renewal date while keeping that confirmed date intact. Unknown renewal settings permit an alert for the explicit date. Further cycles require an explicit cadence and automatic renewal. The optional anchor date field preserves renewals on day 31 across shorter months. Ending access, disabling renewal, recording the user's intent and receiving a refund are separate operations.
- Alert and audit retention is configurable. Account export includes subscriptions, cases, ledger, preferences, notifications and audit events. Account erasure removes Watchdog rows and their linked history. Existing D1 backup retention depends on the account's infrastructure settings.
- The application stores document references and never fetches them. Keep referenced receipts in access-controlled storage. Payment metadata is limited to the last four digits. Case templates generate editable drafts in Portuguese and English without handing them to a mail provider.
- The hourly sweep uses keyset batches of 40 records, at most two milestones per record, and deduplicates writes by account, subscription, event, date and offset. A failed execution gets one immediate retry; subsequent hourly runs recalculate from the current date. Run metadata is kept for 30 days. There are no added subscriptions, AI providers or credentials. At 100 subscriptions allow for about 2,400 examined subscription rows per day, plus joins, consumer queries and writes. Qualify the CPU and billed rows against the account's actual workload and Cloudflare plan.

## API

| Method | Path relative to `/api/praxis-watchdog/v1` | Purpose |
| --- | --- | --- |
| GET, POST | `/subscriptions` | List and create records. |
| GET, PUT, DELETE | `/subscriptions/:id` | Read, revision-guarded replacement and explicit erasure with linked history. |
| GET, POST | `/cases` | List and register a refund, cancellation or dispute. |
| GET, PUT | `/cases/:id` | Read and update case facts. Confirmed receipt data is preserved. |
| GET, POST | `/ledger` | List and append recorded charges, price changes or confirmed avoided charges. |
| GET | `/ledger/:id` | Read a recorded change or charge. |
| GET, PUT | `/settings` | Read and save time zone, reminder and retention preferences. |
| GET, PATCH | `/alerts` | List currently actionable alerts and postpone, resolve or dismiss a milestone. |
| GET, DELETE | `/data` | Export account data or erase it with explicit confirmation. |

A create uses a client-generated ID and an immutable hash of its normalized input. Repeating the same ID and payload returns the current persisted record. A conflicting payload returns 409. Replacement requires the last-read revision and returns the independently read persisted record. Monetary quantities use ISO currency codes and integer minor units. BRL conversions carry the original currency, source and conversion date. Confirming a refund requires an actual receipt amount and timestamp.

## Verification

`npm test` exercises file-backed SQLite persistence across connections, migration and foreign keys, revision and account fencing, payment masks, date arithmetic, deduplication and scheduler recovery. `npm run build` generates the Pages entry point and all UI assets. Production deployment and the import of a privately supplied case require a verified, authorized target. No real case is included with this code.
