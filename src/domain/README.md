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

This stage covers job identity, application validation, Limits, mail rules,
links, providers, attachment and HTML handling, and Watchdog routes, mail
scanning contracts and templates. Storage services and request handlers
remain separate. The WebWorker type environment checks portable Web APIs
without exposing window or document. Validate untrusted input at runtime.
