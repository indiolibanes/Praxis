# Share mirror

These files are the Praxis interface and API routes as they run today inside the
Horologiarius Share workspace (`share.horologiarius.com/career/`, branch
`share-vault`, Pages root `vault`).

- `functions/api/` — Pages Functions for `/api/praxis/v1`, `/api/praxis-opportunities/v1` and `/api/praxis-feed/v1`. They import the core from `../../../../../../src/`.
- `src/` — the `/career/` page, its scripts and stylesheet. They rely on the Share shell (`VaultLayout`, `VaultTabs`, shared styles and the Access middleware), which is not part of this repository.

The interface design is final; only its address changes. When Praxis moves to
`praxis.indiolibanes.dev`, this folder becomes a standalone app with its own
shell, Access application and D1 database. Until then, change files here and in
Share together.
