# Domain modules

Edit the TypeScript sources here. Standalone React imports the portable modules
directly. Node, Pages, MCP and the mail gateway can still use their existing
ESM paths under src/ without installing a TypeScript loader. The committed
.mjs files with generated headers are build outputs.

Run `node scripts/domain-runtime.mjs --write` after an edit, then
`npm run typecheck`, `npm test` and `npm run build`. The generator without
arguments checks for drift. Tests independently enumerate runtime paths,
check the strict project and import every output. Use simple sibling imports
for local dependencies. External packages remain external.

Stage 13 covers job identity, application validation, Limits, mail rules,
links, providers, attachment and HTML handling, and Watchdog routes, mail
scanning contracts and templates. Request handlers
remain separate. The WebWorker type environment checks portable Web APIs
without exposing window or document. Validate untrusted input at runtime.

Stage 14 adds accounts, applications, knowledge and answer history, personal
profiles and Markdown snapshots. The [database types](../persistence-types.ts)
describe the subset of D1 used here. Query row types describe expected
projections and batch order. They cannot validate SQL or authorize a user.
Run `node --test tests/persistence.test.mjs` for cross-account checks over
synthetic SQLite databases. Use distinct authenticated principals for
application idempotency, as the request handler does.

Stage 15 covers application lifecycle transactions, opportunity ingestion
and decisions, and posting availability. The generated modules keep the
existing ESM entry points. Run `node --test tests/lifecycle-domain.test.mjs`
for synthetic checks of alternate URLs, account isolation, explicit
confirmation, stale revisions, idempotency and cancelled posting checks.
These checks inject responses and do not contact providers.

Stage 16 covers Radar profiles, collection adapters, catalog reconciliation,
digest delivery and structured résumés. The résumé module imports the
existing experience calculator from shared/. The generator adjusts the
relative import for the emitted file. Run
`node --test tests/radar-resume-domain.test.mjs` to check the career brief,
queued digest invalidation and exact synthetic provider requests.

Stage 17 covers the remaining Watchdog modules. Subscription validation,
calendar projections, financial summaries, evidence recognition, storage,
scheduled alerts and delivery use the strict domain project. At this stage the Webmail
account, gateway and JSON helpers still used JavaScript declarations.
The runtime still validates evidence and checks account and revision guards.
Run `node --test tests/watchdog-domain.test.mjs` for synthetic tests of FX,
local dates, ambiguous mail, stale writes and repeated alerts.

Stage 18 completes the TypeScript sources for the 36 runtime modules in
src/. The Webmail contract now provides the JSON reader type directly to
Watchdog. The Access callbacks, feed HTTP helpers and draft selector use
the same strict domain project. The runtime inventory also checks for
JavaScript files under src/ without a matching generated output.

Run `node --test tests/webmail-boundaries.test.mjs` to exercise confirmation,
message and attachment bounds, streaming byte limits, malformed UTF-8 and
the requirement for verified Access callbacks. The checks use synthetic
inputs. Pages handlers, gateway adapters and deployment branches are
separate from this inventory.

Stage 19 extends the strict domain project to the four Pages mail modules
under web/praxis/ and the gateway configuration in web/mail/config.mts.
Edit their .mts sources and run `node scripts/mail-runtime.mjs --write`.
The generator rewrites typed domain imports to the existing public ESM
paths. Watchdog now resolves the mailbox and gateway implementations
directly, replacing two temporary declarations. Callers still load .mjs
without a TypeScript loader.

Run `node scripts/mail-runtime.mjs`, `npm run typecheck` and `npm test`.
The delivery tests use SQLite and an injected service binding. They cover
credential binding, authorization, confirmation, pending and uncertain
sends, and rejection of rich messages by an older gateway. They do not
contact mail providers. Gateway dispatch, network transports and the
production deployment branch are outside this change.

Stages 20–23 added the gateway, transports, read-only adapters and Webmail
workspace to the same strict project. Stage 24 adds the Watchdog Pages API.
Edit web/praxis/watchdog-api.mts and regenerate it with
`node scripts/mail-runtime.mjs --write`. The generator covers both web/mail
and web/praxis. The runtime test enumerates the expected modules, checks
their generated text and imports each public ESM path. Use
`node scripts/domain-runtime.mjs` to check the separate domain inventory.

Stage 25 includes web/praxis/radar-api.mts in the same Pages inventory.
The standalone guard resolves the active account. The Radar handler checks
pilot access before reading the account's resume metadata or file. Exercise
the real middleware and the streamed upload boundary with
`node --test tests/standalone-write.test.mjs tests/personal-radar.test.mjs`.
These tests use synthetic data, SQLite and an in-memory object store.

Stage 26 includes the scheduled entry point web/radar/worker.mts.
Regenerate it with `node scripts/mail-runtime.mjs --write`. Wrangler still
loads web/radar/worker.mjs. Run `node --test tests/radar-worker.test.mjs`
for synthetic scheduling, batching, retry, consent and cleanup checks.
The batch test serializes transactions on its single SQLite connection
while allowing concurrent fetches. No remote D1 or delivery service is used.
