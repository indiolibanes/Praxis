# Praxis: migration of the interface to React and TypeScript

Plan written in step 0 (audit) on 11 December 2026. Base: `main` at `93ee2a7` (merge of PR #30).
Executor: Astra 6.3. Auditor and fixer: Claude.

## 1. Baseline (measured)

- `npm test`: 138 Node tests and 5 Python tests pass.
- `mcp/remote` (`node --test *.test.mjs`): 10 pass, 1 skipped (needs the CI Chromium).
- `npm run build` passes (esbuild, no framework).
- Interface: 27 JavaScript files, about 5,400 long lines (about 300 KB), plus about 1,100 lines of CSS.
- Not verified in step 0: visual QA, real Cloudflare Access and D1, real phones.

## 2. Findings that shape the plan

1. **No UI behaviour tests.** Tests import only a few pure modules from the interface. A safety net comes before any rewrite.
2. **Core depends on the UI folder.** `src/draft-suggestions.mjs` and `src/resume.mjs` import from `web/share/src/scripts/`; so does `mcp/application-tools.mjs`.
3. **Asset allowlist.** `web/praxis/functions/_middleware.js` serves only `/assets/[a-z0-9.-]+` and `radar-[A-Z0-9]+.js`. A new code-split chunk with another name returns 404 in production.
4. **Strict CSP.** `script-src 'self'; style-src 'self'`. No CSS-in-JS runtime, no inline scripts, no CDN.
5. **E-mail HTML is rendered safely today** (`mail-content.mjs` builds nodes from the typed tree in `src/mail-html.mjs`). Keep that function and call it through a ref. Never use `dangerouslySetInnerHTML`.
6. **`watchdog.js` builds the UI with `innerHTML`** and manual escaping. JSX removes this; check each template for escaping and behaviour.
7. **Share mirror.** Changes in `web/share/` used to be copied to the Share site (Astro). A React rewrite cannot follow that rule, so the mirror is frozen (D1).
8. **SHA-256 repository.** `actions/checkout` cannot fetch it. The executor must use a Git that supports SHA-256 and confirm it can push.
9. **Stale docs.** `docs/audit-2026-12-10.md` predates Webmail and Watchdog. The README states three interface languages, but the career views are hard-coded in Portuguese. Record it; do not fix it inside the migration.
10. **Unmerged branches** from 9 and 10 December exist (`feat/mail`, `feat/radar-national-coverage`, others). Do not base work on them.

## 3. Scope

**In:** every browser file in `web/praxis/` and `web/share/src/`, rewritten in React with strict TypeScript.

**Out:** Pages Functions, Workers, D1 migrations, MCP, `src/` services (stay `.mjs`), new features, redesign, new languages. TypeScript on the server is a possible later phase.

**Must not change:** URLs and `?view=` routes, API contracts, CSS class names and look, CSP and headers, PWA manifest ID, service worker path, accessibility behaviour.

**Stack:** `react`, `react-dom`, `typescript` (`tsc --noEmit`), the existing esbuild. No router, state or UI library without owner approval.

## 4. Stages

One branch and one pull request per stage. The next stage starts only after audit and merge.

| Stage | Branch | Content | Exit criteria |
| --- | --- | --- | --- |
| 1 | `chore/ui-safety-net` | Local preview with real handlers, SQLite and synthetic data; Playwright tests for every view; screenshots at 390 and 1200 px; CSP and console check; bundle sizes | Tests green on the current UI and running in CI |
| 2 | `feat/react-foundation` | TypeScript, React, `tsc` in CI, TSX build; move shared pure logic out of `web/`; a `LegacyMount` component that hosts not-yet-migrated views | No visible change; all tests green |
| 3 | `feat/react-shell` | Shell, navigation, install prompt, overview, history, knowledge, documents, integrations | Screenshots match the baseline |
| 4 | `feat/react-applications` | List, filters, detail, editor, submission form, merge duplicates | Idempotency keys, revision guards and confirm dialogs preserved and tested |
| 5 | `feat/react-opportunities` | Feed, filters, matching, refresh, handoff ("Open with Gemini") | Secret redaction tests unchanged and green |
| 6 | `feat/react-profile-resume` | Accounts, profile, résumé, suggestions | No loss of unsaved input; Markdown export unchanged |
| 7 | `feat/react-radar` | Personal Radar and PDF résumé import | PDF chunk still lazy and served |
| 8 | `feat/react-watchdog` | Subscriptions, finance, calendar, forms, notifications | No `innerHTML` left; pt, en, it intact |
| 9 | `feat/react-webmail` | Webmail | Malicious-HTML fixtures pass; CSP unchanged |
| 10 | `chore/react-cleanup` | Delete legacy files, update README, AGENTS.md and docs | Final audit |

## 5. Log and handoff protocol

Files, on the stage branch. To find the active stage from a new account: fetch all branches and take the stage branch from section 4 that is not merged and has the newest `STATE.md`; if none exists, the next stage starts from `main`.

- `docs/migration/PLAN.md`: this document.
- `docs/migration/STATE.md`: the only source of "where we are".
- `docs/migration/log/S<stage>-R<round>.md`: one log per round.
- `docs/migration/audit/S<stage>.md`: audit findings.

Rules:

1. Credit can run out at any moment. **Never leave the log for the end.**
2. Start of a round: fetch, read `STATE.md` and the last log, check that the branch HEAD matches, run the tests.
3. Before editing: create the round log with the intent, commit and push.
4. After each small unit (one component or one file): commit, update the log and `STATE.md`, push. Never hold more than one unit locally.
5. A broken checkpoint is allowed on a stage branch only if the commit starts with `wip:` and `STATE.md` says what is broken.
6. If `STATE.md` and Git disagree, Git wins; record the difference.
7. The repository is public: no secrets, personal data, account names or real identifiers in logs. Everything in English.
8. Never merge. The owner authorizes each merge after the audit.

`STATE.md` template:

```markdown
Stage: <n> — <branch>
Status: in progress | ready for audit | fixing | merged
Last good commit: <hash>
Done: <units>
Next action: <one concrete step, with file path>
Broken or unverified: <list>
Tests: <command → result>
```

Round log template:

```markdown
# S<stage>-R<round> — <date>
Start commit: <hash>
Intent:
Changes: (append after each unit)
Decisions and reasons:
Tests run:
Not verified:
Stopped at / next:
```

## 6. Audit (Claude)

For each stage: read the full diff, run tests and build, compare screenshots, check section 3, write findings in `docs/migration/audit/`, fix them in separate commits starting with `audit:`, then report to the owner.

## 7. Owner decisions (approved 11 December 2026)

- **D1.** The Share copy of Praxis is frozen. The migration changes only this repository.
- **D2.** No new interface features until stage 10; bug fixes only. Webmail work is paused.
- **D3.** The executing accounts have push access to this repository. Confirm it in round 1.
- **D4.** On 12 December 2026 the owner authorized pinned 19.x devDependencies for `@types/react` and `@types/react-dom` only.

## 8. Prompt for the executor (first round and every handoff)

```text
Repository: github.com/indiolibanes/Praxis. You are the executor of the React migration.
Fetch all branches. Read AGENTS.md and docs/migration/PLAN.md, find the active stage as
described in section 5, then read its STATE.md and latest round log.
If the plan is not on main yet, it is on the branch docs/react-migration-plan.
Follow the log protocol (section 5) exactly: log intent first, push after every unit.
Work only on the current stage. Do not merge. When the exit criteria are met,
set Status to "ready for audit", open the pull request and stop.
```
