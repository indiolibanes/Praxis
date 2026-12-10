# Share mirror

These files are the Praxis interface and API routes as they run today inside the
Horologiarius Share workspace (`share.horologiarius.com/career/`, branch
`share-vault`, Pages root `vault`).

- `functions/api/` — Pages Functions for `/api/praxis/v1`, `/api/praxis-opportunities/v1` and `/api/praxis-feed/v1`. They import the core from `../../../../../../src/`.
- `src/` — the `/career/` page, its scripts and stylesheet. They rely on the Share shell (`VaultLayout`, `VaultTabs`, shared styles and the Access middleware), which is not part of this repository.

The standalone Pages project builds the shared Praxis UI from this directory.
Its shell and access boundary are in `web/praxis/`. The standalone project's
D1 binding points to the existing Praxis database so applications and
opportunities are available as soon as the new site is activated.
