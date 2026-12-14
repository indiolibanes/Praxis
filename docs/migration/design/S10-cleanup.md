# Stage 10 cleanup design

Use the Stage 9 merge e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8 as the sole paired baseline. The four frozen observation files are read-only. Reproduce their provenance in separate clean historical worktrees using the original stage runner, the legacy base recorded in its audit and its original generation command. Never write fixtures from the candidate. Applications and Opportunities use scenario assertions and paired observations.

## Ownership

Delete ui/LegacyMount.tsx, ui/lifetime.ts and the observer-only test. Replace type probes with an existing React component. Normalize unknown query views to overview, preserving the previous default without loading another application. Remove only these browser sources under web/praxis:

- standalone.js, the unused dispatcher. The public asset of the same name remains the React shell.
- mail.js and mail-content.mjs, the old mail entry and its exclusive renderer.
- radar.js and radar-resume.js, the old route and its extractor.
- watchdog.js, the old subscriptions entry.

Keep http.js and session.js for Shell and data access. Keep watchdog-copy, -forms, -finance, -inbox and -notifications (.mjs) for the React panels. Keep watchdog-sw.js, radar.webmanifest, index.html, 404.html, _routes.json, indeed.svg, icons, mail-icons and all CSS as serving inputs. Keep README.md, functions, mail-accounts, mail-api, mail-workspace-api, radar-api, watchdog-api and sync (.mjs) as documentation or server code. No moves. Share is frozen.

## Build and checks

Keep routeEntries, fixedReactImports and the React extractor with splitting. Remove rollback assets praxis.js, radar.js, watchdog.js, mail.js and the private extractor chunk. With a single extractor, esbuild can inline the formerly shared unzip code. PDF must remain lazy and the worker URL fixed. Compare clean output hashes and explain every surviving change. Leave the middleware allowlist unchanged. Consider reviewing the hashed pattern separately if PDF splitting ever ends.

Make React assertions mandatory in both checkouts. Retire migration flags and generation switches, including the profile subset. Keep the scenario and output selectors, script order and workflow tests. Retain negative network checks for retired URLs. Check the pinned base before preview. Exercise the shell through equivalence. Remove the build entries and adjust their obsolete positive assertions together so there is no commit that requires nonexistent assets. Preserve security, user confirmation and all three pending owner decisions.
