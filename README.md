<p align="center">
  <img src="docs/assets/praxis-banner.svg" alt="Praxis. Open-source professional automation. The tedious part is on me. The decisions stay yours." width="100%">
</p>

<p align="center">
  <b><a href="#the-idea">The idea</a></b> &nbsp;·&nbsp;
  <b><a href="#whats-inside">What’s inside</a></b> &nbsp;·&nbsp;
  <b><a href="#open-with-gemini">Open with Gemini</a></b> &nbsp;·&nbsp;
  <b><a href="#how-it-fits-together">Architecture</a></b> &nbsp;·&nbsp;
  <b><a href="#principles">Principles</a></b> &nbsp;·&nbsp;
  <b><a href="#try-it">Try it</a></b> &nbsp;·&nbsp;
  <b><a href="docs/roadmap.md">Roadmap</a></b>
</p>

<p align="center">
  <sub>GNU AGPL-3.0 &nbsp;·&nbsp; Node.js 22+ &nbsp;·&nbsp; Cloudflare Pages, Workers &amp; D1 &nbsp;·&nbsp; interface in Português (Brasil), English and Italiano</sub>
</p>

<br>

> *A creative, clever lazy person is far more dangerous than an average hard worker.*
>
> — the project’s motto

<br>

## The idea

**praxis** *(n.)* — from Greek πρᾶξις, “action, practice”. The step where an idea stops being an idea and gets done.

Most of a working life is not the work. It is the application form that asks for your
résumé *and* the same résumé typed into fourteen boxes, the inbox nobody has triaged in
a month, the document that must be converted, renamed and re-sent, the deadline you
only remember because of a calendar. None of it is hard. All of it is draining.

**Praxis takes the tedious part and leaves you the decisions.** It prepares, drafts,
sorts and remembers. It never submits, sends or confirms anything on your behalf:
the last click is always a person’s.

<br>

## What’s inside

<sub>● built &nbsp;&nbsp; ○ planned</sub>

| | Module | What it does |
| :-: | :-- | :-- |
| ● | **Open with Gemini** | Turns files, a folder or a plain request into one clean package for Gemini, Claude or ChatGPT. Secrets are stripped on your device first. |
| ● | [**Limits Lab**](docs/limits-lab.md) | Compare observed package sizes and reported outcomes by provider and plan. Off by default. |
| ● | **Applications** | One record per application, an immutable copy of what was really submitted, a full event history, Markdown export. |
| ● | **Opportunities** | A curated feed of openings with relevance, platform tabs, filters and a one-tap decision. A missing listing is never assumed closed. |
| ● | **Answers & knowledge** | Versioned answers to the questions every form asks, searchable and reusable. |
| ● | **Personal Radar pilot** | Invited members save a search and a private résumé, browse verified listings, and opt in to a daily digest. See [pilot setup](docs/personal-radar.md). |
| ● | **Accounts** | One installation, several people. Each account sees only its own records; the owner invites and pauses. See [accounts](docs/accounts.md). |
| ● | **MCP server** | The same operations for AI clients — applications, the answer bank, Markdown export and Open with Gemini packages — with separate read and write scopes, per account. |
| ● | [**Mail and applications**](docs/mail-applications.md) | Link replies, record confirmed changes and prepare editable drafts. Links are off by default. Sending requires review. |
| ○ | **Profile master** | One canonical profile that produces tailored CVs in pt-BR, English and Italian. It never invents experience. |
| ○ | **Job radar** | Public job feeds scored for engineering, design, animation, QA, writing, screenwriting and other creative roles. |
| ○ | **Assisted apply** | Builds the package and fills the form, then stops at the submit button. |
| ○ | **Paperwork** | A document vault, renewal reminders, deadline tracking, conversion and automation recipes. |
| ○ | **Recreio** | A small playground: XP without punishment, short mini-games, guided breaks. A **Serious mode** switch removes all of it. |

The order, and the reasoning behind it, lives in the [roadmap](docs/roadmap.md): one phase per branch,
one reviewed pull request per phase.

<br>

## Open with Gemini

The anchor feature: **one tap from “I need a second pair of eyes” to a conversation that already has everything it needs.**

```text
 request ──┐
 files   ──┼──▶  strip secrets  ──▶  one Markdown package  ──▶  copy + open
 folder  ──┘     (on your device)     (size and tokens shown)     Gemini · Claude · ChatGPT
```

- **Nothing is uploaded and no provider API is called.** Everything happens in the browser; the result goes to your clipboard and a new tab opens on the assistant you already use.
- **Credential files never enter the package**, whatever their content: `.env*`, `.dev.vars`, private keys, `.npmrc`, `credentials*.json` and friends. Binary files are skipped, and the package says what was left out and why.
- **Secret-shaped strings are redacted** in everything that does go in: API keys, access tokens, JWTs, `password=…` lines.
- **Honest sizes.** Each file is capped at 2 MB; the package shows an estimated token count and warns when it is too large for a single conversation.
- **Request templates** for the common asks: review, explain, debug, translate, summarize, generate tests, or free text. They are written in Portuguese today.

A package is plain Markdown you can read before you send it:

````markdown
# Pedido

Revise o material abaixo. Aponte problemas concretos com arquivo, trecho e gravidade…

# Arquivos (2)

- `src/session.mjs`
- `notes/bug.md`

## src/session.mjs

```mjs
const token = "[REDACTED]";
…
```
````

<br>

## How it fits together

```text
 you ───────▶ interface ───▶ Pages Functions ──┐
                              (identity gate)   │
                                                ▼
                                                D1 · its own database, never shared
                                                ▲
 AI client ─▶ MCP Worker ───▶ machine API ──────┘
              (OAuth, scoped)  (service token)
```

- **`src/`** holds the core: applications, opportunities, knowledge, validation and the gates that decide who may do what. It has no framework and no network code, so it is tested against an in-memory SQLite adapter.
- **`mcp/`** exposes that core as MCP tools, over stdio or as a remote Worker with OAuth and per-tool scopes.
- **`web/share/`** holds the interface and its API routes.
- **`web/praxis/`** wraps them as a standalone Pages site with its own identity gate. This is how Praxis runs in production today.

<br>

## Principles

1. **The person decides.** Praxis prepares, fills in and drafts. Submitting, sending and merging are explicit human actions, every time.
2. **Fail closed.** Missing configuration, preview hosts and unknown identities are refused, not tolerated.
3. **Data stays separate.** Every account sees only its own records, and every deployment has its own database and access policy. Praxis shares no storage, login or code with any other project.
4. **Synthetic data only.** The repository contains no personal data, no real identifiers and no secrets. Tests use invented records.
5. **Calm by default.** Motion respects `prefers-reduced-motion`, and Serious mode removes the playful layer entirely.
6. **Say what was not verified.** Every change states what could not be checked: visual QA, a real Cloudflare account, a real phone.

<br>

## Try it

You need Node.js 22 or newer. No Cloudflare account and no credentials are required to run the tests.

```sh
git clone https://github.com/indiolibanes/Praxis.git
cd Praxis
npm install
npm test
```

The remote Worker has its own dependencies and test suite:

```sh
cd mcp/remote
npm ci
node --test *.test.mjs
```

To deploy your own copy you will need a Cloudflare account, a D1 database and an Access application. The configuration files ship with `REPLACE_WITH_…` placeholders where your own identifiers go; commit none of them.

<details>
<summary><b>Repository map</b></summary>

<br>

```text
src/          core services: lifecycle, applications, opportunities, knowledge, gates
migrations/   D1 schema migrations
mcp/          MCP tools, stdio entry point, and the remote Worker (mcp/remote)
web/share/    interface and API routes (Pages Functions)
web/praxis/   standalone Pages site: shell, identity gate, radar sync
tests/        unit tests on synthetic records, in-memory SQLite
docs/         decisions, lifecycle, roadmap, brand assets
scripts/      maintenance scripts, including the Gemini pull-request reviewer
```

</details>

<br>

## Roadmap

Ten phases, in order, each one reviewed before the next begins. [Limits Lab](docs/limits-lab.md) is implemented for review. The full plan, with the reasoning, is in [`docs/roadmap.md`](docs/roadmap.md).

<br>

## Contributing

The [React shell](docs/migration/design/S3-shell.md) hydrates the existing page and renders overview, history, knowledge, documents, integrations, [Applications](docs/migration/design/S4-applications.md), [Opportunities and assistant handoff](docs/migration/design/S5-opportunities.md), [Accounts, personal profile and structured résumé](docs/migration/design/S6-profile-resume.md), [Personal Radar](docs/migration/design/S7-radar.md), [Subscription Watchdog](docs/migration/design/S8-watchdog.md) and [Webmail](docs/migration/design/S9-webmail.md). All routes now use React. The React migration and rollback cleanup were completed in [Stage 10](docs/migration/audit/S10.md). See the [cleanup design](docs/migration/design/S10-cleanup.md) for asset ownership and historical references. The Watchdog route at `/subscriptions` uses Brazilian Portuguese by default, English with `?lang=en` and Italian with `?lang=it`. Run `node scripts/ui-watchdog-check.mjs --verify` after a clean build with Playwright Core 1.56.1 and PRAXIS_TEST_CHROMIUM set to an absolute browser path. Navigation still loads a new document. See the [migration state](docs/migration/STATE.md) for the current handoff and run `npm run typecheck` alongside `npm test` before changing the interface.

After a clean build, run `node scripts/ui-radar-check.mjs --verify` with Playwright Core 1.56.1 and an absolute Chromium path in `PRAXIS_TEST_CHROMIUM`. The verifier uses generated files and the local preview. A successful upload stores the file before local suggestions are extracted. DOCX does not load PDF.js. A file that cannot be read locally stays available for download or removal.

Forks are welcome under the AGPL, and so are issues describing a task you would like Praxis to take off your hands. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; vulnerabilities go through [SECURITY.md](SECURITY.md), not a public issue. Everything on GitHub — code, comments, commits, pull requests, docs — is written in English.

<br>

<p align="center">
  <sub>Released under the <a href="LICENSE">GNU Affero General Public License v3.0</a>.</sub><br>
  <sub>Set in <a href="https://brailleinstitute.org/freefont">Atkinson Hyperlegible</a>, designed for legibility. Banner lettering is converted to outlines so it renders the same everywhere.</sub>
</p>

The standalone runtime and MCP have checked TypeScript sources. The checked-in
JavaScript entry points keep the existing Pages, Worker and Node paths. Run
`node scripts/mail-runtime.mjs --write` after editing their sources. Install the
MCP lockfile dependencies with `npm ci --prefix mcp/remote` before running
`npm run typecheck:mcp`. The Share copy and historical JavaScript references
retain their existing validation.
