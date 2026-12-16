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
scheduled alerts and delivery use the strict domain project. The Webmail
account, gateway and JSON helpers remain JavaScript with declarations for
the calls Watchdog uses. The declarations describe expected shapes only.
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
