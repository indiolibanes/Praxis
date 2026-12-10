# Praxis curator MCP — local transport

This directory provides three MCP tools over stdio for an explicitly configured host. The bridge calls only the existing `/api/praxis-feed/v1/` service API and authenticates its outbound requests with a dedicated Cloudflare Access service token. It does not implement OAuth or an HTTPS MCP listener. It is **not a deployable ChatGPT integration** and does not establish availability in scheduled tasks.

## Tools

- `praxis_upsert_opportunities` accepts `run_id`, `items` and an explicit `dry_run` boolean. It uses schema version 1 and delegates persistence, deduplication and audit to the feed service.
- `praxis_list_opportunities` accepts an optional offset.
- `praxis_get_feed_status` takes an empty object.

All tool inputs are bounded. Only the exact configured production or preview hostname can be used. HTTP redirects are refused. Service credentials are supplied by the host's protected environment and are neither accepted as tool parameters nor logged. Job contents are untrusted data.

## Local use

Use Node 22 or newer. Provide `PRAXIS_MCP_ENVIRONMENT` as `preview` or `production`, and supply `PRAXIS_CF_ACCESS_CLIENT_ID` and `PRAXIS_CF_ACCESS_CLIENT_SECRET` through the host's secret mechanism. Run `node praxis/mcp/stdio.mjs` from the Vault directory. Do not save tokens in repository files, task prompts, shell history, browser code or logs.

The separate feed Access application, token policy, service-token identity and Pages bindings must be configured before this bridge can reach the service. Refer to `docs/praxis-opportunities.md` for the existing feed contract and activation procedure.

## Remaining integration work

ChatGPT's remote MCP integration needs an OAuth-protected HTTPS MCP server. Its client cannot present arbitrary Cloudflare service-token headers or a custom API key. A production gateway must authenticate the ChatGPT grant with a scope limited to opportunities and hold the separate Access service token server-side. The existing RHEA OAuth gateway's Drive grants cannot be silently reused as Praxis-only permissions. The bridge here supplies reusable tool logic but does not supply the OAuth gateway, provision credentials, install a ChatGPT plugin or enable scheduled execution.

The existing automatic task was not visible to this account when checked. Scheduled availability and write approvals must be tested against that actual task once the gateway and app are connected.

## Tests

`node --test praxis/tests/mcp-bridge.test.mjs` uses synthetic data and mocked upstream HTTP. It tests the stdio handshake, the tool list, fixed destination, input rejection, service headers and credential redaction. It does not test a real Access token, a deployed MCP client or scheduled execution.
