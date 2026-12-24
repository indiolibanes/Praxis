# Standalone Praxis

Set the Cloudflare Pages root to `web/praxis`, the build command to
`cd ../.. && npm ci --no-audit --no-fund && npm run build`, and the output
directory to `dist` relative to the project root. Use Node 22 or newer.

Configure a dedicated Cloudflare Access application for
`praxis.indiolibanes.dev` that admits the owner and the people you invite
(see `docs/accounts.md`); Praxis itself refuses anyone without an active account. Set `ACCESS_TEAM_DOMAIN`, `PRAXIS_SITE_ACCESS_AUD`,
`PRAXIS_SESSION_NOT_BEFORE`, `PRAXIS_SITE_OWNER` and `PRAXIS_PRODUCTION_BRANCH`
in production. Bind `PRAXIS_DB` to the existing Praxis D1 database and
enable it with `PRAXIS_ENABLED=true`. The application enforces the canonical
origin, branch, verified audience and owner identity. Preview and Pages aliases
are denied. Configure Pages to fail closed.
Allow HTTP certificate validation at `/.well-known/acme-challenge/*` only.
The routing exclusion serves no application data or assets on that path.

For manual ingestion, bind the existing curator KV namespace as
`PRAXIS_CURATOR_INBOX` and set `PRAXIS_RADAR_SYNC=true`. The action drains
available daily batches for today and yesterday in America/Campo_Grande.
It uses the same run IDs and D1 ingestion contract as the curator Worker.
The daily automation still conducts the search. The standalone project
does not expose the machine feed API.

Apply `migrations/0007_personal_profiles.sql` before deploying the editable
self-service profile. Set `PRAXIS_PROFILE_PRIVATE_KEY` as a Pages secret
with 32 cryptographically random bytes encoded as 64 hex characters to
enable CPF and detailed address fields. Retain the key securely with
database recovery material. If the secret is absent, the rest of the profile
works and existing encrypted data is preserved. The contact email stays
separate from the verified Cloudflare Access identity.

Apply `migrations/0008_resumes.sql` before deploying the résumé (`?view=resume`).
Each account keeps one structured résumé: experiences, education, courses,
skills with levels, languages and job-search preferences (work mode, schedule,
shifts, start date, states and cities). Writes are revision-guarded. The
suggestions in the editor run in the browser on what the person typed; the
“Revisar com o Gemini” button copies the résumé without name, contact or
address and opens Gemini, and sends nothing itself. `GET /api/praxis/v1/me/resume/markdown`
downloads the saved résumé as Markdown. The routes exist only on the
standalone site, like the profile.

Draft suggestions use the signed-in person's saved professional profile
first. The profile stays in Praxis. For people with no usable career
details, suggestions can reuse introductions and skills from their own
prior applications. To enable job-specific
selection, bind Workers AI as `PRAXIS_DRAFT_AI` and set
`PRAXIS_DRAFT_AI_ENABLED=true`. An explicit suggestion request sends the
job title and bounded professional excerpts to the model. The response can
select an existing excerpt by index. It cannot introduce new text into the
draft. Without Workers AI, the editor offers eligible saved text for manual
review. The user applies suggestions to blank fields and saves the draft
through the existing application flow.

Verify the custom domain and authenticated browser routes before redirecting
portfolio traffic. To roll back, restore the previous portfolio rule. Keep
the database and curator inbox intact.

Owners and members can install the standalone site from **Instalar a
Praxis** or their browser's install menu. Keep the existing manifest URL
and ID so browsers can recognize earlier Personal Radar installs. The
installed app opens the signed-in workspace online and does not use an
offline cache for private data.

Set `PRAXIS_UPDATES_ENABLED=true` to show the update watch (`?view=updates`).
It asks GitHub, GitLab and Codeberg for the latest stable release of the apps
a person lists, and links to Play Store apps without checking them. The list
stays in that browser. GitHub limits anonymous requests by server address, so
set the optional Pages secret `PRAXIS_UPDATES_GITHUB_TOKEN` (a token with no
repository permissions) if checks report that limit.

## Public welcome page

The bare root serves a welcome page with no account data. The tools live at
`/app`, `/webmail`, `/subscriptions` and `/api`; old `/?view=…` links redirect
to `/app`. In the existing Access application, add two public path overrides on
the hostname, `/` and `/home/*` (Destinations → Manage public paths). Keep every
other path protected. The middleware still rejects unauthenticated requests to
anything but the welcome page and its two files.
