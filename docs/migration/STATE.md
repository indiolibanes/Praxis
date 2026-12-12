# Migration state

Stage: 1 — `chore/ui-safety-net`
Status: fixing
Last good commit: a75bdb9a5139ef4106dbe1067cd36680a7b57bcf13ac25a970bda773d6e04c86 (F-10; F-11 and F-12 follow and are verified by the log of this round).
Done: de2c87c12 Local Pages preview with signed fixtures and migrated SQLite. / 01018c1e8 Added the missing resume bucket after member profile returned 400. / 28afa8426 Playwright navigation, screenshots, CSP, console, HTTP and bundle checks. / 111ea4672 CI runs the browser suite and archives screenshots and size report.
Next action: Audit round S1-R02: rerun the 20 mutations against the final suite, finish `docs/migration/audit/S1.md` (sections I, VIII, X, XII to XV and XVII to XXII, corrected tallies), wait for the CI of the final head, issue the verdict. F-01 to F-12 are fixed. PE-01 (Radar writes denied by the guard) needs an owner decision.
Broken or unverified: Full visual review, live Cloudflare, connected mail, OAuth and physical phones.
Tests: npm test passed (138 Node, 5 Python), npm run build passed, mcp/remote passed 11/11 with Chromium. Playwright passed 64 screenshots and CSP/console checks at 390 and 1200 px. Workflow YAML parsed. GitHub Actions run 48919238807 passed, including Chrome and ui-baseline upload.
