# Praxis remote MCP

**Praxis — Personal Career Observatory** · Private application records, answer history and opportunity curation.

| Item | Value |
| --- | --- |
| Transport | Streamable HTTP |
| MCP URL and OAuth audience | `https://praxis-mcp.horologiarius.com/mcp` |
| Issuer | `https://praxis-mcp.horologiarius.com` |
| Authorization server metadata | `https://praxis-mcp.horologiarius.com/.well-known/oauth-authorization-server` |
| Protected resource metadata | `https://praxis-mcp.horologiarius.com/.well-known/oauth-protected-resource/mcp` |
| Client registration | Published OAuth identities (CIMD) and dynamic registration (DCR) for Claude, ChatGPT and Antigravity |
| Authorization | Code + PKCE S256, browser identity from Cloudflare Access, account consent |
| Revocation | RFC 7009 at the metadata's `revocation_endpoint` (/token) |

ChatGPT's published CIMD and the OpenAI authentication guide confirm the exact callback
`https://chatgpt.com/connector_platform_oauth_redirect`. The authorization server
returns `iss` on successful callbacks and on errors where a redirect is safe.
Invalid or unregistered redirects fail locally. Praxis pairs each supported
published identity with its provider's exact callback. ChatGPT's published
identity and Claude's confidential identity require a signed client assertion.

For Claude's hosted connector, add the MCP URL above under **Customize → Connectors → Add custom connector**.
Select **OAuth → Use Claude's published identity** or **Automatic registration (DCR)**.
Both use the exact callback `https://claude.ai/api/mcp/auth_callback`. Cloudflare
Access sign-in and per-account consent control data access for either method.
The initial challenge offers opportunity ingestion and application read and write
scopes. Claude does not request more scopes later, so they are offered up front.
Select only the permissions you want to grant on the Praxis consent screen;
ingestion is shown to the owner only and stays unchecked by default.

In ChatGPT, add the URL under **Plugins → Add custom MCP server**, or refresh
the existing Praxis plugin. Workspace policies govern installation and access
to write tools.

For Antigravity (app, CLI and IDE), add the server to
`~/.gemini/config/mcp_config.json` and approve the Praxis consent screen:

```json
{ "mcpServers": { "praxis": { "serverUrl": "https://praxis-mcp.horologiarius.com/mcp" } } }
```

Local surfaces identify themselves with
`https://antigravity.google/oauth/client-metadata.json`, or register dynamically;
both use the exact callback `https://antigravity.google/oauth-callback`. Remote
Agents register with `https://antigravity.google.com/oauth/callback`. See the
[Antigravity documentation](https://antigravity.google/docs/build-mcp-servers/).
This replaces the local stdio bridge for daily use: no computer has to stay on.
ChatGPT apps that use a per-app callback under
`https://chatgpt.com/connector/oauth/` are accepted as registered clients.

For independent testing in an isolated environment, set
`PRAXIS_MCP_LOOPBACK_CLIENT=true`. Register a public client using
`token_endpoint_auth_method=none` and the exact callback
`http://127.0.0.1:8765/callback`. Bind the listener on the user's client
machine before opening consent and check `state` and issuer on return.
Send the MCP URL as `resource` to both the authorization and token endpoints.
The same owner authentication, explicit consent, code replay protection and
PKCE S256 apply. Leave the optional callback disabled on production unless
an independent live test is needed.

OAuth grants live in the dedicated OAUTH_KV namespace. The Worker checks the
cryptographically verified Access issuer, audience, expiry and owner's email
at consent time. OAuth access tokens are opaque, are issued for this Worker
only, and have a 10-minute lifetime. Refresh tokens rotate with 30 days of
inactivity allowed by the provider. The OAuth `offline_access` scope only
signals renewal and authorizes no data access. A per-grant Durable Object
prevents two simultaneous exchanges of the same valid code; a separate
consent marker prevents two approvals of the same authenticated form.
The provider's revocation and refresh retry behavior still applies.

| Tool | Scope |
| --- | --- |
| `praxis_connection_status` | Opportunity read or application read |
| `praxis_list_opportunities` | `praxis:opportunities:read` |
| `praxis_get_feed_status` | `praxis:opportunities:read` |
| `praxis_upsert_opportunities` | `praxis:opportunities:write` |
| `praxis_decide_opportunity` | `praxis:opportunities:manage` (owner consent) |
| `praxis_list_applications` (optional `query`), `praxis_get_application` | `praxis:applications:read` |
| `praxis_get_application_history`, `praxis_get_answer_history`, `praxis_find_duplicates` | `praxis:applications:read` |
| `praxis_upsert_application`, `praxis_save_application_answers`, `praxis_confirm_application`, `praxis_update_application_status` | `praxis:applications:write` |
| `praxis_preview_merge`, `praxis_merge_duplicates` | `praxis:applications:merge` |

Read is the minimal discovery scope. Write needs both a request for write
and explicit owner approval on the consent form; read-only calls cannot
gain write access. If ChatGPT does not prompt after an insufficient-scope
response, check the app in the intended workspace and refresh discovery on
the existing connection. Retry the affected tool in a new conversation with
the app selected. If the tool reports insufficient scope again, authorize
the corresponding checkbox. The scope challenge includes the existing Praxis
scopes to preserve them during additional consent.

## Client smoke test

1. Connect using Streamable HTTP. Expect an MCP `initialize` response
   advertising tools, then send `notifications/initialized`.
2. Call `tools/list` and check for application tools and
   `praxis_connection_status`. Tool discovery stays authenticated. The
   transport is stateless and does not issue an MCP session ID. Keep the
   negotiated `MCP-Protocol-Version` on subsequent requests.
3. Call `praxis_connection_status`, then read a known application by its
   stable ID or numeric `reference_number` and read an answer history page.
   Initial consent defaults to opportunity read. If an application call
   requests additional consent, grant only the application read checkbox
   and retry the original call with the new token.
4. In isolation, confirm a synthetic submission with an explicit date and
   exact answer. Replay the same key, then append a draft. Reconnect and
   check the receipt, revision and original submitted answer pointer.
5. Call `praxis_preview_merge` before proposing consolidation. Its output
   lists selected metadata conflicts and performs no writes. The merge keeps
   a tombstone and a ledger. Restoring associations individually after a merge
   is a reviewed recovery operation, and there is no client undo command.

The automated test uses the Worker OAuth provider, an isolated D1 database
and the independent MCP SDK client. Testing the installed ChatGPT app still
requires that workspace's active connection and owner session.

## Browser consent and callback

Start the authorization from **Connect** on the existing ChatGPT plugin.
ChatGPT supplies the OAuth state, PKCE challenge and callback metadata.
The consent page sends only the referrer origin and still requires an exact
same-origin POST. Its form policy allows the registered callback origin so
Chromium can follow the authorization response. Opening the callback
manually cannot complete an exchange because the authorization code and state
come from that response.

When a consent attempt expires or is blocked, Praxis shows an error reference.
Use that reference to investigate without sharing the address bar from an
active OAuth transaction. To run the browser regression test in isolation,
set `PRAXIS_TEST_CHROMIUM` to the installed Chromium binary and run
`node --test consent-browser.test.mjs oauth.test.mjs`.

## Record past submissions and prepare future applications

- In Share, open **Candidaturas** and select **Registrar candidatura enviada**
  to import a completed application, or **Criar rascunho** to prepare one.
  Open an existing record to add verified or unverified historical answers.
- In ChatGPT, select the installed Praxis app. Use
  `praxis_upsert_application` to save a draft with questions and answers.
  Upon explicit confirmation that the owner sent the application, use
  `praxis_confirm_application` with the actual date if available and the
  answer batch. A feed listing and a previously registered application are
  both optional. An unambiguous job identity links the matching opportunity
  when present. A reported conflict requires owner review.
- Use `praxis_decide_opportunity` only for an explicit decision on a feed
  opportunity. Selection does not record a submission. Discard records the
  owner's reason and can be restored. An opportunity already linked to a
  submitted application keeps that relationship and lifecycle intact.
- Share and MCP write one D1 record and the same version history; there is no
  separate chat database to synchronize. Return the persisted receipt and
  reread the record before reporting success. The owner can authorize the
  new opportunity management scope on demand. Curator scopes cannot use it.

## Deploy and verify

Run `npm ci`, `node --test oauth.test.mjs ../../tests/mcp-bridge.test.mjs`,
and `npx wrangler deploy --dry-run`. Preserve the existing Access application
for `/authorize` and the exact Worker custom domain. The DO migration creates
only the Praxis replay store. Avoid uploading the test harness.

Accounts: the Access identity is mapped to a Praxis account at consent time and only the
account ID is stored in the grant. Every call re-checks that the account is active; pausing an
account revokes its connector. `PRAXIS_MCP_OWNER_EMAIL` now only identifies the owner who may
claim the owner account and use the curator tools. See `docs/accounts.md`.

Tools added in 2.0: `praxis_search_knowledge`, `praxis_get_knowledge_history`,
`praxis_save_knowledge`, `praxis_export_application_markdown` and
`praxis_get_search_profile`. Version 2.1 adds Antigravity sign-in and the daily
collection, and removes the hand-off package tool.
Version 2.2 adds `praxis_collect_openings`, which runs the openings collection on
request under the ingestion scope, and turns the twelve Subscription Watchdog
tools on through `PRAXIS_MCP_WATCHDOG`. This Worker does not deploy when a pull
request is merged: deploy it, then refresh or reconnect each client so it reads
the new tool list and offers the new consent boxes.

Required Worker bindings: `ACCESS_TEAM_DOMAIN`, `PRAXIS_MCP_OWNER_AUD`,
`PRAXIS_MCP_OWNER_EMAIL`, `PRAXIS_MCP_ENVIRONMENT`,
`PRAXIS_CF_ACCESS_CLIENT_ID` and `PRAXIS_CF_ACCESS_CLIENT_SECRET`.
Preserve deployed secrets during upload. If using an OAuth cutoff secret,
set `PRAXIS_OAUTH_GRANT_EPOCH` securely on this Worker only; rotating it
invalidates all older Praxis grants immediately after deployment completes.

Keep the two Access applications separate. The Share feed audience and token
ID are set on Pages as `PRAXIS_FEED_ACCESS_AUD` and
`PRAXIS_FEED_SERVICE_TOKEN_ID`. ChatGPT never receives the service-token
headers. Keep `PRAXIS_FEED_ENABLED=false` while testing live consent,
token renewal and tools discovery. After migration, deployment and policy
checks, enable the feed, call status and list, then dry-run a synthetic item.
Check recent runs and the actual batch's immutable `run_id` before importing
the inaugural JSON. If it was already recorded, do not submit it again.

## Revoke and roll back

* Disconnect the custom app in ChatGPT and revoke its refresh token using the
  RFC 7009 endpoint, authenticated as that client. Do not paste credentials
  or tokens into a chat or terminal arguments. Separate from the connection
  removal, the owner can rotate `PRAXIS_OAUTH_GRANT_EPOCH` to cut off all
  grants without affecting RHEA or Cloudflare browser sessions.
* Turn the feed off with `PRAXIS_FEED_ENABLED=false` for incident containment.
  Revoke the dedicated Feed service token only if retiring the integration or
  protecting against suspected exposure.
* Roll back only to a compatible Praxis Worker version. If Cloudflare rejects
  the old version because it predates the DO migration, redeploy the previous
  Worker logic with the retained DO class/binding/migration and keep the feed
  off. Never delete OAuth KV or the Share D1 database as a rollback step.

## Independence and daily curation

Praxis owns only the applications workspace and opportunity feed. Its remote MCP is a direct optional transport for ChatGPT; no RHEA, Relay, Drive, shared OAuth grant, inter-Worker RPC, or cross-project service binding is required. The dedicated Feed API remains the sole persistence boundary for curator updates. Do not activate unrelated collection writes.

Connect the existing Praxis endpoint directly as a custom MCP connection only if using this transport. Verify an authenticated status call and a dry-run before enabling or attempting production ingestion. The owner must explicitly connect the custom app in ChatGPT. Verify the existing scheduled curation task can invoke the write tool under its real permissions; do not claim unattended sync until a scheduled run is confirmed in the Feed API and D1. If approvals or tool availability prevent unattended execution, report that limitation instead of introducing another project's credentials or gateway. Retain daily curation in ChatGPT until a supported delivery channel is validated.

## Daily collection

With `PRAXIS_DAILY_FEED=true` (set in `wrangler.toml`), the Worker’s schedule
collects openings for the owner account at 07:00 in Mato Grosso do Sul, retrying
at 09:00 and 11:00 after unavailable or incomplete searches or unverified postings.
Successful searches stop the remaining attempts; definitively closed postings
are rejected without triggering a retry. Partial results are retained and marked
partial in the feed status. It searches Gupy’s public portal for the résumé’s
target roles, profession and experience titles, excludes openings with a known
publication date older than 45 days, scores them against the résumé and checks
each candidate on the employer’s page. Each attempt has a distinct
`auto-feed-YYYY-MM-DD-HHMM` run ID (local collection date, UTC attempt time), so retries
do not overwrite the audit trail. It needs `PRAXIS_APPLICATIONS_DB`,
`PRAXIS_MCP_OWNER_EMAIL` and a saved résumé. On 23 December 2026 a generic public
browser query confirmed the JSON envelope at `https://portal.gupy.io/api/job-search/jobs`
and a canonical employer posting with an active application link. The previous
`portal.api.gupy.io/api/v1/jobs` route returned 404. This is the public portal,
not the authenticated employer API; its format may change. The deployed Worker
and its posting verifier still need live qualification: check the first run with
`praxis_get_feed_status` and the Worker logs.

## Daily curation without a new ChatGPT app

Send direct Gupy, Lever or Greenhouse posting URLs. The feed checks the live
provider during dry-run and again before a write. A submitted availability flag
or timestamp does not substitute for that check. Closed or missing postings
return `inactive_posting`. Unsupported sources and inconclusive checks return
`unverified_posting`. In a mixed batch, only confirmed openings are eligible
to be saved. For an aggregator listing, use the original posting on a supported
provider as the job URL.

The existing Cloudflare connector can enqueue JSON v1 batches in the dedicated private Workers KV namespace `praxis-curator-inbox` (ID `REPLACE_WITH_CURATOR_INBOX_KV_ID`). The independent OAuth MCP remains optional and its routes are unchanged. Never use the OAuth KV namespace for curation. The automation must not write directly to D1 or change Access policies.

- Input key: `batch:<run_id>`. Value: the immutable JSON object `{schema_version:1,run_id,items}` using the existing Feed API contract. Use unique stable IDs, at most 50 items and at most 128 KiB in UTF-8; retain for 30 days. Do not overwrite an existing run ID with changed data. Use Cloudflare KV bulk PUT with a single entry; the individual value PUT returned 404 in the initial connector probe, while bulk PUT and key listing succeeded.
- Receipt key: `receipt:<run_id>`. The Worker writes a private receipt after checking status, performing a dry-run, and then committing through the existing service-authenticated Feed API. Receipt states: pending, complete, partial, rejected, needs_review. Only complete confirms success; a queued key is not persistence. Pending batches are retried using the same immutable run ID. Failed runs require review, never automatic issuance of a different run ID. No job data is served publicly.
- The existing Worker has a scheduled handler every five minutes, gated by `PRAXIS_INBOX_ENABLED=true`. Do not enable it until the Feed API, service-token identity, and namespace binding are verified. Preview must use separate storage and credentials; the checked-in namespace is for production. Keep public MCP routes and OAuth bindings unchanged.
- Run the inbox unit tests, all existing OAuth/bridge tests, and a Wrangler dry-run. Deploy preserving secrets. Validate the existing production D1 migration and Access policy before enabling `PRAXIS_FEED_ENABLED` and the inbox flag. Use an empty synthetic batch for a no-op production smoke test; then import the real inaugural batch if available and still verified. Confirm the actual D1 run and UI. A scheduled ChatGPT run must actually enqueue a batch to establish unattended end-to-end delivery; an interactive connector probe alone is insufficient.
- Rollback: disable `PRAXIS_INBOX_ENABLED` and retain queued batches and receipts. No RHEA, Drive, new custom ChatGPT app or new OAuth grant is needed. No destructive database changes.


### Private document archive (version 2.3)

`praxis_archive_document` requires separate owner consent (`praxis:documents:write`) and is hidden and denied until `PRAXIS_MCP_DOCUMENTS=true`, `PRAXIS_DOCUMENTS_BACKEND=drive` and the dedicated Praxis Google Drive configuration are present on this Worker. Google and Praxis consent are independent. The tool passes exact checksum-verified file bytes through the same private Documents API used by Pages, with a maximum of 5 MiB. It neither submits applications nor fetches remote URLs or Library references. See [private document archive](../../docs/documents.md) for setup and verification. Do not enable this flag before the synthetic production test and private folder verification. Reconnect clients to grant the new scope; preserve all previously deployed bindings and secrets.

The upload additionally requires explicit owner confirmation (`confirmed: true`) and enforces ten valid attempts per account per minute. See the [dedicated Google authorization setup](../../docs/documents.md#dedicated-google-authorization-setup).
