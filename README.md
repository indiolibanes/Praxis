# Praxis

> *A creative, clever lazy person is far more dangerous than an average hard worker.*

Praxis takes over the tedious, draining work of everyday life — job applications,
forms, paperwork, file conversions, professional email — and leaves only the
decisions to you.

It is open source under the [GNU AGPL v3](LICENSE). Code is public; personal data
never enters this repository.

## Status

Praxis is moving out of the Horologiarius Share workspace into this repository.

| Part | Where it runs today | State |
| --- | --- | --- |
| Career core (applications, opportunities, answers, knowledge) | `share.horologiarius.com/career/` | In production behind Cloudflare Access |
| Remote MCP server | `praxis-mcp.horologiarius.com` | In production, OAuth with separate read/write scopes |
| Interface | Mirrored inside Share ([`web/share/`](web/share/README.md)) | Final design; moves to `praxis.indiolibanes.dev` later |
| Open with Gemini | Share, `/career/?view=handoff` | Packs files and a request in the browser; nothing is uploaded |
| Mail, paperwork, playground | — | Planned, see [roadmap](docs/roadmap.md) |

Until the move to `praxis.indiolibanes.dev`, the Share deployment is the running
copy and this repository is the canonical public source. Changes land here first
and are mirrored into Share.

## What Praxis does

- **Open with Gemini** — turns a file, a repository, a pull request or a plain
  request into one package that Gemini (or Claude, or ChatGPT) reads without
  friction. Secrets are stripped before anything leaves the device.
- **Applications** — one record per application, with an immutable copy of what
  was actually submitted, an event history and Markdown export.
- **Opportunities** — a curated feed of openings; the final "submit" on a
  third-party site is always one tap by the person, never automatic.
- **Answers and knowledge** — versioned answers to recurring application
  questions, searchable and reusable.
- **MCP** — the same operations exposed to AI clients through a hardened remote
  MCP server, with per-tool scopes.

Planned: professional mail triage over IMAP, paperwork and deadline tracking,
file conversion recipes, an AI quota lab, and a small playground with
lightweight gamification that a "serious mode" switch turns off.

## Repository layout

```
src/            core services (D1 access, validation, lifecycle, gates)
migrations/     D1 schema migrations
mcp/            MCP tools, stdio entry point and the remote Worker (mcp/remote)
web/share/      interface and Pages Functions mirrored from the Share workspace
tests/          unit tests against synthetic data and an in-memory SQLite adapter
docs/           architecture decisions, lifecycle, roadmap
scripts/        maintenance scripts (Gemini PR review)
```

## Running the tests

Requires Node.js 22 or later.

```sh
npm install
npm test
```

`npm test` runs the core and MCP tests. The remote Worker has its own
dependencies: `cd mcp/remote && npm ci && node --test *.test.mjs`.

All tests use synthetic records. No test touches Cloudflare or real data.

## Principles

- **The person decides.** Praxis prepares, fills in and drafts; it never submits,
  sends or merges on someone's behalf without an explicit confirmation.
- **Fail closed.** Missing configuration, preview hosts and unknown identities are
  rejected, not tolerated.
- **Data stays separate.** Each deployment uses its own D1 database and Access
  application. Praxis never reads other projects' storage.
- **Calm by default.** Motion respects `prefers-reduced-motion`; serious mode
  removes the playful layer entirely.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
Forks are welcome under the terms of the AGPL.
