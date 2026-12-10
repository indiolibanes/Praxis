# Praxis — instructions for agents

- Everything on GitHub is in English: code, comments, commits, PR titles and descriptions, docs. The interface is Brazilian Portuguese first, with English and Italian.
- One phase per branch (`feat/…`, `fix/…`, `chore/…`). Do not start the next phase early. Never merge without the owner's authorization.
- Run `npm test` before and after a change. Say what you could not verify (visual QA, real Cloudflare, real OAuth clients).
- Never commit personal data, real identifiers (Cloudflare account, D1, KV or Access IDs), secrets or `.dev.vars`. Tests use synthetic records only.
- Fail closed: missing configuration, preview hosts and unknown identities are rejected.
- Praxis prepares and drafts; it never submits, sends or confirms on a person's behalf. Final submission is always an explicit human action.
- `web/share/` mirrors the interface running in the Horologiarius Share workspace. Change it here first; the same change goes to Share in a matching PR.
- Keep Praxis separate from RHEA, Íris and the Private vault: no shared database, storage, login or code imports.
