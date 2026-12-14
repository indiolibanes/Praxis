# Praxis — instructions for agents

- Everything on GitHub is in English: code, comments, commits, PR titles and descriptions, docs. The interface is Brazilian Portuguese first, with English and Italian.
- One phase per branch (`feat/…`, `fix/…`, `chore/…`). Do not start the next phase early. Never merge without the owner's authorization.
- Run `npm test` before and after a change. Say what you could not verify (visual QA, real Cloudflare, real OAuth clients).
- Never commit personal data, real identifiers (Cloudflare account, D1, KV or Access IDs), secrets or `.dev.vars`. Tests use synthetic records only.
- Fail closed: missing configuration, preview hosts and unknown identities are rejected.
- Praxis prepares and drafts; it never submits, sends or confirms on a person's behalf. Final submission is always an explicit human action.
- The browser interface uses React and strict TypeScript. Read docs/migration/STATE.md before changing browser code. Preserve the frozen browser observations, route contracts, lazy loading and CSP. Run the complete browser checks after a clean build.
- The Horologiarius Share copy of the interface is frozen. Do not mirror changes to it.
- Keep Praxis separate from RHEA, Íris and the Private vault: no shared database, storage, login or code imports.
