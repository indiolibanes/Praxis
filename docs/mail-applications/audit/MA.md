# Phase 4 self-review

Astra implemented this change. Independent review is pending. The base and reference trees are in the [round record](../log/MA-R01.md).

## Findings and boundaries

- The existing account gate resolves the active account. The standalone write allowance is restricted to the new exact routes for writers. Link ownership is checked independently of the message digest. A composite foreign key enforces application ownership even if an API check fails.
- The event uses the existing guarded receipt batch. A simulated failure of the final link update rolls back both the event and the application revision. Duplicate confirmation and a competing revision are covered. A null status records a reply without changing the status. Closed records stay closed.
- No provider operation is involved in linking. A digest can be guessed, forged or reused. It is scoped to a mailbox and account and only annotates a message. An unavailable mailbox is identified by a short digest and an unavailable label. Removing a link leaves any confirmed event intact.
- Suggestions depend on the already opened message. They can be wrong. No candidate is preselected. Draft time slots are filled using local date and time controls and the browser zone before opening Compose. Saved entries require individual selection. The ordinary review and single-use send logic are unchanged.
- The new check covers 14 states per locale and width, including a stubbed conflict, focus, a late completion, keyboard operation, closed records and missing headers. A response wrapper models a 409 without generating a Chromium resource error. The separate API suite exercises real HTTP response statuses through the middleware. The read-only Webmail fixture supplies synthetic messages even though the actual Webmail API also gates mailbox access.
- The 25 isolated negative controls on the application candidate each produced the intended failing TAP line or browser assertion. Each restoration rebuilt identical assets and passed the targeted check. The evidence package includes the driver and logs. The final documentation unit changes no runtime files.

## Reproduction

Use a clean installation with Node 22 or later and follow the Test workflow, including the remote MCP installation. Install playwright-core 1.56.1 without saving it. Build the separate S9 worktree at e91616eb using its lockfile. Set PRAXIS_TEST_CHROMIUM to Chrome. Run the shell check in addition to CI. Run the six application, opportunity, profile, Radar, Watchdog and Webmail checks again with --base pointing to S9 and --verify, using a fresh PRAXIS_COVERAGE_DIR. Verify that directory with scripts/ui-coverage.mjs. Run scripts/ui-text-layout.mjs. Compare every decoded screenshot without tolerance. The new feature has no S9 counterpart, so verify it separately with node scripts/ui-mail-links-check.mjs --verify.

This review uses synthetic data. It does not qualify real IMAP, SMTP, Access, Cloudflare, D1, OAuth clients, physical phones, Safari, Firefox or assistive technologies. The historical paired Watchdog paint issue has no new tolerance or waiver.
