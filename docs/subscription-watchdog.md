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

## Mail Intelligence

Apply `0012_watchdog_mail.sql`, then set `PRAXIS_WATCHDOG_MAIL=true` on Pages and the scheduled Worker. The scheduled Worker requires the existing private `PRAXIS_MAIL_GATEWAY` binding or approved HTTPS gateway, the existing gateway token, the relevant mail enablement flags, and the existing `PRAXIS_WEBMAIL_KEY` if self-service IMAP is used. The legacy operator-managed gateway continues to supply IMAP and JMAP connections. Keep gateway credentials in its secret manager. Mail scanning is opt-in per mailbox from **Correio financeiro** and is independent of the manual registry. Disconnecting self-service IMAP also revokes its Watchdog scan.

The gateway reads the inbox in bounded pages of eight messages and analyzes at most 8,000 bytes of inline body per message part. Automatic scanning skips attachments and links. The scheduler prioritizes the live cursor from the previous 24 hours before processing an older window of up to 180 days. Each scheduled run selects at most eight due mailboxes. IMAP checkpoints use UIDVALIDITY and UID. JMAP checkpoints use receive time and a query anchor, with a replay on a removed anchor. One mailbox's failure does not roll back another mailbox's checkpoint. The Watchdog stores recognized categories, candidate dates and amounts, sender domain and confidence for manual review. It deduplicates message and content hashes across authorized mailboxes without persisting subjects, messages or provider credentials. A result can prefill an editor, but saving the subscription requires a human action. Gateway responses and notices never authorize external actions.

The new self-service IMAP limit can be set to 5–20 through `PRAXIS_WEBMAIL_MAX_ACCOUNTS` on Pages. It defaults to five. Legacy configuration continues to allow five operator-managed mailboxes per account. Raising the limit does not increase provider concurrence or the scheduled batch. Verify gateway latency and live mailbox processing before using the maximum.

| Method | Path | Purpose |
| --- | --- | --- |
| GET, PUT | `/mail-sources` | Read mailbox state and opt in, revoke or restart retrospective import. |
| GET | `/evidence` | Read recent structured notices and their review state. |
| PATCH | `/evidence/:id` | Mark an evidence item reviewed or dismissed. |

## Financial Observatory

The overview separates the monthly equivalent of confirmed recurring rules, the 12-month renewal forecast, actual charges, pending refunds, confirmed refunds and confirmed avoided charges. The 7, 30, 60 and 90-day views include today's dates. The annual view covers 365 local calendar dates. Forecasts use the saved amounts and cadence. They do not post any transactions. Possible duplicates share a normalized service and plan, cadence and currency and are only presented for inspection.

Original currencies are aggregated separately. A partial BRL total is identified as partial when any priced entry lacks a conversion. Users can record a BRL conversion for planned amounts, ledger entries and cases with the conversion source and date. The system does not request exchange rates from a provider. Document references stay in the account, and custom service logos use a bounded PNG or JPEG handled by the same private API. The calendar shows actual charges and confirmed refunds alongside projected events using their distinct labels.

`GET /summary` exposes the persisted data's financial aggregates. `GET /calendar?from=YYYY-MM-DD&to=YYYY-MM-DD` exposes an inclusive calendar range of up to 367 days in the account time zone.

## Notification channels

Apply `0013_watchdog_notifications.sql`. Account-level daily and weekly digests are configured in **Settings** and are initially off. The hourly worker persists each enabled digest after 08:00 in the account time zone. It summarizes renewals in the next seven days and currently actionable alerts. The default in-app channel needs only D1 and the schedule. The Pages request handler and the mail gateway run separately from the scheduler.

Web Push is optional. Enable `PRAXIS_WATCHDOG_PUSH=true` on Pages and the scheduled Worker and put the same `PRAXIS_WATCHDOG_PUSH_KEY` secret, a 32-byte hexadecimal encryption key, in both. Set `PRAXIS_WATCHDOG_VAPID_PUBLIC`, the raw uncompressed P-256 public key in base64url. The scheduled Worker additionally requires `PRAXIS_WATCHDOG_VAPID_PRIVATE` and a `mailto:` `PRAXIS_WATCHDOG_VAPID_SUBJECT`. Use Settings to register or revoke a browser. The service worker is scoped to the subscriptions route. Push endpoints are restricted to approved provider hosts, protected at rest and never exported. Notifications contain a generic message without financial facts. The durable delivery records limit retries and remove revoked or expired devices. Web Push delivery is best effort; the in-app persisted alert remains the authoritative record.

Email digest delivery is an optional use of the same Resend integration pattern as the Radar. First approve the provider and its budget. On the scheduled Worker, set `PRAXIS_WATCHDOG_EMAIL=true` and configure `PRAXIS_WATCHDOG_DIGEST_FROM` and the secret `PRAXIS_WATCHDOG_DIGEST_KEY`. Users enter their verified Praxis login email or an exact operator-approved alias in Settings. `PRAXIS_WATCHDOG_EMAIL_ALIASES` is an optional JSON map from Praxis account IDs to approved priority addresses. The external message contains only a generic invitation to open the private in-app digest. The original consented recipient is fenced by an opaque hash; a changed address cannot receive the old retry. Provider requests use stable idempotency keys and a bounded retry window.

`GET /digest` reads the latest in-app summary. Use `GET /push` for availability and the public VAPID key, `PUT /push` to register this browser and `DELETE /push` to revoke it. Disabling optional channels needs no migration rollback. Disable the appropriate flag and leave the persisted in-app alerts available. Use `DELETE /data` only for an explicit account data erasure.

## MCP

Set `PRAXIS_MCP_WATCHDOG=true` on the existing remote Praxis MCP only when it binds the same isolated database as `PRAXIS_APPLICATIONS_DB`. The connector offers the separate **Watchdog read** and **Watchdog write** grants, both unchecked until the account consents. Existing grants cannot read financial data. Writes require confirmation per tool call and use an account-bound record ID for recovery or the current revision for updates. Reads omit correspondence, evidence bodies, documents, credentials, payment masks, email addresses and sensitive configuration. An MCP operation records facts in Praxis; the connector provides no way to trigger a refund, initiate a dispute, send mail or cancel a service.

See [the MCP operations](../mcp/watchdog-tools.mjs) for the schemas and scope map. `npm test` covers persistence, email and push delivery logic, retries and tool validation. The remote MCP suite additionally verifies OAuth consent and denial, followed by a real token exchange and a tool read from local D1.

## Local qualification and limits

Run `npm ci`, `npm test`, `npm run build` and the tests in `mcp/remote`. Use a local D1 or a separate authorized environment with synthetic records to qualify the three migrations and scheduled Worker. Before enabling real reminders, verify the existing cron is installed and observable, then exercise each approved provider and confirm delivery from a closed browser. Enable optional channels independently.

Mail scanning uses up to eight mailboxes per scheduled invocation and up to two gateway requests per mailbox. Optional delivery performs up to twelve push attempts and eight email attempts per invocation. The scheduler shares capacity with the Radar when they run in the same Worker. Check actual database operations, CPU and request counts against the project's plan before increasing the connected mailbox limit. Email and push endpoint failures may prevent external notifications even though the in-app records remain available. JMAP uses the inbox and received date; notices posted with a timestamp earlier than the cursor may require a manual reimport. Automatic recognition uses plain text and leaves attachment extraction for a separate qualification. Attachments and receipts can be referenced by private HTTPS URLs. The inaugural real case must be entered privately after the authorized environment has been enabled.
