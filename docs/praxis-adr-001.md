# ADR 001: Praxis on the Share host with authenticated reading

Status: proposed, 2026-12-02. This branch is a draft; it must not be enabled in production.

## Observed architecture

`indiolibanes/horologiarius`, branch `share-vault`, is the source for Pages project `horologiarius-share` at `share.horologiarius.com`, root `vault`, static Astro output. Private and Share have distinct site identity and deployment branches. Cloudflare Access's Share application is restricted to explicitly authorized email addresses. The user has authorized users admitted by Share to read the available content. Share's existing `/api` middleware only supports the disabled Private R2 reader and rejects non-GET requests. Existing production Share has no D1 binding. The private RHEA gateway and existing R2/Obsidian storage remain unrelated.

## Decisions

Praxis targets `https://share.horologiarius.com/career/` and `/api/praxis/v1/`, with read access for verified Share identities and write access restricted to the configured owner. The Pages middleware checks exact origin, production branch, secure configuration, same-origin mutation requests, and cryptographically verifies an Access assertion using the existing Cloudflare plugin. Even after successful validation it requires exact configured issuer, audience, expiry and a non-empty subject, then requires the owner subject for mutations. Missing configuration, direct pages.dev URLs and previews fail closed. No existing Share Access policy is changed. The static page must not embed career data and should be independently protected if it contains any private data.

Use a dedicated D1 database/binding `PRAXIS_DB`, separate development, preview and production, never the RHEA database. Do not configure `PRAXIS_ENABLED=true` until a separate security review and passing tests cover all routes and hosting aliases, rate limiting, authorization, origin checks, behavior for invited Share users, and actual deployment branch values. `PRAXIS_OWNER_SUB` must come from a verified Access identity, not a guessed email; `PRAXIS_ACCESS_AUD` must identify the Access application actually protecting the API. Secrets and identifiers are not committed. Production service activation is not authorized by this code change.

The schema and service model questions, append-only answer versions, explicit confirmation, knowledge versions, search and cross-references. Suggested and recovered content cannot be marked submitted by the ordinary save operation. A submission is a distinct immutable version only after explicit human confirmation; later edits do not change it. Concurrent writes use conditional inserts and updates within one D1 batch, and return a conflict on stale versions. This is tested with an in-memory SQLite D1 adapter, not the Cloudflare runtime.

## Limitations and release gates

Phase 1 is not complete: no usable application interface, application create/edit/archive, initial private import or end-to-end workflow exists. Phase 2 remains incomplete: the knowledge interface, tags/categories management, timeline writes, complete API and real D1 integration remain outstanding. No client, UI, rate limiter, backup, export, MCP integration or production deploy is claimed. API routes must remain disabled pending missing controls and tests. Test source data is synthetic and does not include user records.

Deploy first to an independently protected test environment with an isolated D1. Prove authorized reading, rejection of unauthorized identities, owner-only mutations, direct and preview URL rejection, JWT validation, replay/concurrency behavior and browser workflow. Review costs and provisioning before activation. Rollback means returning to the previous Share deployment and disabling the Praxis binding/configuration while preserving its dedicated database and taking a verified private backup. Never alter Share data, RHEA, Relay or Remotely Save during rollback.

## References

* https://developers.cloudflare.com/pages/functions/plugins/cloudflare-access/
* https://developers.cloudflare.com/d1/worker-api/d1-database/
* https://developers.cloudflare.com/d1/reference/time-travel/
* https://developers.cloudflare.com/d1/sql-api/foreign-keys/

