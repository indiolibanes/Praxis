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

## Independent review (Opus), 15 December 2026

**Authorship:** Opus wrote the phase brief, the S9-R02, PM-01 and S10-R03 audit changes, and the Limits Lab audit commits that are now on `main` (`7377958`, `9dffa23`, `dffe37c`). Opus also wrote the two `audit:` commits below. Astra wrote all of the phase 4 implementation. The two commits need Astra's independent review before anyone publishes them.

**Verdict:** **READY WITH CONDITIONS** for `8a9365ba…` (tree `f4eb6f8c…`). The conditions:
- the owner decides on D-1;
- the R-1 correction is reviewed and applied.

There is no data-exposure or authorization defect.

### Identity and evidence

- The PR #50 head and tree match. Its base is `ad7c0e22…` (tree `b0301648…`), with parents `d4a31d4b…` and `dffe37cc…`, and the second parent has the same tree. `main` has not moved.
- PR Test 49659385341 (pull_request, attempt 1, job `test`) and `main` push Test 49623325599 both succeeded, every step.
- `Praxis-Phase4-Evidence.zip` has SHA-256 `38e9eaf2…`, and all 130 `SHA256SUMS` entries verify.
- An external capture from a clean `448fd3a` is byte-identical to `tests/mail-links-observations.json`.

### Reproduction (Node v22.23.5, Chrome for Testing 158.0.8127.107, playwright-core 1.56.1, serial and clean)

Every gate passes:
- 205 Node, 5 Python and 11 MCP tests, typecheck and build;
- `ui-check` and `ui-shell-check`;
- 31 route dumps, byte-identical to built `ad7c0e22`;
- 60/18/23 scenarios, Radar 58 + 1, Watchdog 48 + 6 and Webmail 27 + 6, in single and paired mode, with the coverage gate passing on both;
- 60 Limits states and the three reader checks;
- `ui-text-layout`;
- 84 mail-link states.

The working tree was clean throughout.

### Independent probes

- **API, through the real middleware:**
  - the body limit is exact (4096 bytes accepted, 4097 refused);
  - duplicate keys, `source`, `account_id` and `__proto__` are refused;
  - an identical event replay returns the original result, and a conflicting reuse gives 409;
  - three simultaneous confirmations of one link give one event;
  - a foreign application, link or event across accounts gives 404, and a disabled account is refused.
- **Informational:**
  - replaying a confirmation after unlink returns 404, not the stored result;
  - a deleted `linkId` can be recreated by an identical stale request, so the rule against replaying after unlink is enforced by the client only.
- **Rules:**
  - accents, case, repeated phrases, short company names, public and recruiting domains, conflicts, negation and automatic replies behave as designed;
  - `suggest()` throws on an undefined subject, which the server contract never sends.
- **Interface:**
  - no preselection;
  - a stable request id on retry and a fresh one per action;
  - generation-scoped late results;
  - drafts that keep the reply recipient and `inReplyTo`, require both time slots with a time zone, include only checked saved answers, and keep the existing send review.
- **Templates:** the nine templates match the approved design.

### Findings

**D-1 (medium, functional, owner decision).** A message linked to an application that is later merged becomes stranded. The mapping stays, because the primary key is (account, message), but `lookup` and both listings hide it, because merged applications are excluded. The reader therefore shows “not linked”, and every new link attempt returns `409 idempotency_conflict`. The orphan's `linkId` is never shown, so it cannot be removed from the interface.

The design excludes merged records and forbids moving links silently, but it does not say how the person recovers. Options:
- (a) `lookup` returns the orphan flagged as merged, so the reader offers only unlinking. This mirrors the rule for a removed mailbox, and it is the recommendation.
- (b) Linking replaces a mapping whose application is merged.
- (c) The merge moves links to the target. The design forbids this.

No correction is applied. `D-1-pending-regression.patch` adds a `todo` test that reproduces it.

**R-1 (low, implementation of an approved rule, corrected locally).** Forwarded subjects were not suppressed when they used the Outlook Italian prefix `I:` (also after `R:`), or the Portuguese `RES:` before `ENC:`. The design requires forwarded subjects to be suppressed in the three languages. Only suggestions were affected; nothing changes without confirmation.
- `ebef93b` adds the failing regression.
- `5beadc5` changes the prefix rule to `^(?:(?:re|res|r):)*(?:fw|fwd|enc|i|inoltro):`.

On the corrected head:
- 206 Node tests pass;
- the 84-state reference, the Webmail observations and the 31 route dumps are unchanged;
- only `webmail-view.js` differs among the emitted assets.

**R-2 (observation, owner decision).** `donotreply@` and `do-not-reply@` senders are not suppressed. The approved list names only `no-reply`, `noreply` and `mailer-daemon`.

### Mutations

The supplied driver ran unchanged on a clean checkout of `8a9365b`. All 25 mutants were detected:
- the node mutants on `not ok` of the intended test;
- the browser mutants on the intended assertion.

Each was restored, rebuilt to identical assets and green again, and the tree was clean afterwards.

The five storage mutants (body, secret, filename, attachment, quote) are one mutation with five labels. Their oracle is a scan of every table and of the logs, which is strong. The real exposure paths are closed independently: extra fields are refused, and the accepted fields are UUIDs and 64-hex values.

### Visual evidence (exact decoded RGBA)

- **First full paired run:** 156/171 identical. Every difference falls in the known families (panel corners, caret, the Gmail failure card, delta-1 mobile).
- **Controls:** two head/S9 and two S9/S9 runs of each affected group. Ten head variants were reproduced exactly on S9 in this run's controls, and three more exist byte for byte in S9 captures from earlier audits in the same environment.
  - `it-compose-too-big` matches S9's `it-compose-converted`.
- **Unmatched:** two corner variants, `it-reader-read` and `pt-BR-reader-read`. Both repeated as the base hash on the head.
- **Astra's `en-hostile-inert1` variant `9d9f6828`** differs from the majority S9 image by exactly 4 px at (35–38, 216), delta 10. That is the top-left corner pattern S9 itself produces in other states. It was not reproduced here: 20 head and 34 S9 captures, on a different Chromium build. It stays unmatched.
- The paired Watchdog `en-tabs` flake did not occur.

### Limits

Not verified: real IMAP/SMTP, Cloudflare, Access, D1, OAuth, Safari, Firefox, phones and assistive technology. The decisions on D-1, R-2, the merge and the Watchdog flake remain the owner's.
