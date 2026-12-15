# Opus — independently audit and correct Praxis roadmap phase 3

You are the independent reviewer. Audit the exact result, reproduce it and correct concrete defects with focused tests on feat/limits-lab-r02. Keep PR #49 open and ready for review. Never merge, deploy, activate infrastructure, contact providers, use real identities or data, or change paid services. Write code, comments, docs, commits and GitHub material in English. Report the verdict to Kauê in Brazilian Portuguese. Read AGENTS.md first. Do not treat this handoff as evidence by itself.

## Verify identity before editing

Repository https://github.com/indiolibanes/Praxis uses SHA-256 Git objects and AGPL. Use a recent Git that supports SHA-256. Fetch all refs. Inspect [PR #49](https://github.com/indiolibanes/Praxis/pull/49), parents, tree, commits and the actual checkout logged by each job. Stop before changes on unexpected head movement. Isolate later main changes.

| Object | Expected value |
| --- | --- |
| main and #48 merge | d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 |
| main tree | 79a78da3570112307156794c53fbf20a29c66136858781ca605c46f08ea655da |
| #47 parent | b673b23bf0638e53b5cd34aeb69df7af985767485b70e5067126bfb595967e11 |
| #48 parent | bc52814cdfb1f9ea4a55ff5d4a464966c1557463ada2ddbf4d89ea912772b09c |
| Preserved feat/limits-lab | 8292d4c353fc50d5bab6e8d94851126ff3839f1c9724efbcd73eed35efabd633 |
| PR #49 head | b947dc03f23ee9803cd530bc5242d6d68a8a1c602990b377b6875db8548eccc7 |
| PR #49 tree | d1c9d81980f613ac7eae8893e16307b2bac327d4bf2dc640f29d73c19ec74502 |
| Last product and test correction | e455538ff9ce86dd373240ef377e2f2e5aabb67b58b6c6335fc6579f8eef6d32 |
| Separate evidence harness | 4d68b810d1c38a4d01de3b228e60a075d80918cd192341f7fc4a7cf65e02b4ab |

Verify [#48 Test 49457156180](https://github.com/indiolibanes/Praxis/actions/runs/49457156180), [main push Test 49459852578](https://github.com/indiolibanes/Praxis/actions/runs/49459852578), [#49 Test 49523268484](https://github.com/indiolibanes/Praxis/actions/runs/49523268484) and [final serial run 49518341879](https://github.com/indiolibanes/Praxis/actions/runs/49518341879). Expect success. The serial run's event SHA is the harness. Verify identity and pins.txt in the artifact against the product HEAD.

[Download ll-check.zip](https://github.com/indiolibanes/Praxis/actions/runs/49518341879/artifacts/16870835207) before 29 December 2026. Verify the downloaded ZIP before trusting it. GitHub reports 144320448 bytes and SHA-256 6fa2a16420e22e1ed9cb888e87ff3c5d17235a9fc1a46def3b6d332ed5e1e21f. Preserve the original ZIP. Inspect phase3.patch, commits.txt, docs, the two Handoff dumps, all coverage files, decoded RGBA manifests, observations, the mutation runner, red and green logs. The first final campaign [49514225056](https://github.com/indiolibanes/Praxis/actions/runs/49514225056) retains the original failures. Check both. Some early local logs became unavailable when the original executor went offline.

## Authorized scope

The owner retained the earlier nine-commit branch and chose R02 from verified main. The owner explicitly approved a minimal change in src/share-gate.mjs limited to standalone POST, PUT and DELETE with tests, and a conditional anchor inside the existing native career menu. Do not extend these exceptions. Keep Share, Workers, CSP, dependencies, MCP, accounts, Access, the migration STATE and PM-01 untouched. Do not alter RHEA, Iris or the Private vault. The paired Watchdog flake remains an owner decision.

Read docs/limits-lab/{STATE.md,design.md,log/LL-R01.md,audit/LL.md}, docs/limits-lab.md, docs/{roadmap.md,accounts.md,praxis-adr-001.md,migration/STATE.md}, scripts/ui-coverage.mjs and tests/ui-coverage.test.mjs. Review the entire diff including the Pages middleware and the Handoff core contract.

## What to challenge

1. Migration 0014 adds praxis_limits keyed by (account_id,id), only the account FK and an account/time index. Check enum and integer constraints in actual SQLite. Inspect every query for account isolation even with identical UUIDs, missing tables, missing configuration, disabled accounts, noncanonical paths, preview aliases and forged client fields. Verify the default-off PRAXIS_LIMITS_ENABLED flag, credentials, rate checks and origin restrictions. Share must refuse writes even with this flag.
2. GET and POST at /api/praxis-limits/v1/records, PUT and DELETE at /api/praxis-limits/v1/records/{id}. Maximum 4096 UTF-8 bytes, strict JSON fields. Plan and note normalized and bounded to 40 and 280 code points. Review UI length handling for non-BMP input. Provider comes from destinations. Test all six outcomes. Challenge duplicate races and retries, normalized request hashes, stale revisions, physical deletion, confirm=true and UUID reuse after deletion. Question unpaginated history and retry behavior after interrupted responses.
3. No request, package text, name, file content, secret or redaction details flow to logs or storage. Plan and note are voluntary free text, not a secret filter. Use only synthetic markers. Handoff calls copy and open only by explicit action. Test failures, out-of-order completion, unavailable storage, malformed entries and expiry at exactly 30 minutes. The one tab key praxis.limits.v1 holds provider, time and five numbers. No automatic save or outcome inference. Verify no external calls or CSP changes.
4. Confirm grouping by normalized plan and provider, UTF-16 lengths, UTF-8 byte extrema, accepted versus truncated/refused and separate rate-limit counts. Challenge all keyboard paths, rejection recovery, focus after commits, cancel, double clicks and a held create released after navigation. The initial [mutation attempt](https://github.com/indiolibanes/Praxis/actions/runs/49504928467) stopped at an unrelated focus timeout. Inspect the layout-effect fix. Check that localized text loss fails for the intended reason. Only the synthetic 409 resource diagnostic is expected.
5. A permanent link changed 26 profile focus indexes. Inspect the documented keys and compare four historical fixture hashes directly to main. The link now mounts while the menu is open. Probe pre-hydration opening, keyboard traversal, Escape, blur, outside click, localization, mobile reopening and the active route. Confirm the closed Handoff dump matches main byte for byte. Verify [clean reference source e7840da](https://github.com/indiolibanes/Praxis/actions/runs/49498164043) produced the exact original Limits reference, SHA-256 45c17385461f25bbb9509e67c1b73bd77601fba51f5101878ffdd28d54aac26d. No regeneration of frozen history. S9 cannot pair the new route. Keep the e91616eb pin and all explicit inventories. Challenge missing, duplicate and unearned completion labels. Preserve the #48 coverage step and its independent lists.

## Reproduction

Use Node 22, Python 3 with Pillow and Chrome on a clean Linux runner. Keep all output outside the checkout. Inspect the harness before running. The evidence contains check.sh, compare.py and mutate.py. The harness uses a separate review checkout, a clean S9 worktree, a main worktree, and the prior failed campaign for additional controls. Recreate in a disposable directory.

```bash
set -euo pipefail
git clone https://github.com/indiolibanes/Praxis.git head
cd head
git fetch origin
git checkout --detach b947dc03f23ee9803cd530bc5242d6d68a8a1c602990b377b6875db8548eccc7
git log -1 --format='%H %T %P'
git merge-base --is-ancestor d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 HEAD
git diff --check d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 HEAD
export PRAXIS_TEST_CHROMIUM="$(command -v google-chrome)"
npm ci --no-audit --no-fund
npm test
npm run typecheck
(cd mcp/remote && npm ci --no-audit --no-fund && node --test *.test.mjs)
npm install --no-save --no-audit --no-fund playwright-core@1.56.1
npm run build
git worktree add --detach ../s9 e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8
(cd ../s9 && npm ci --no-audit --no-fund && npm run build)
d="$(mktemp -d)"
node scripts/ui-check.mjs
node scripts/ui-equivalence.mjs "$d/dumps" --verify
for mode in single pair; do
  export PRAXIS_COVERAGE_DIR="$d/$mode/reports"
  mkdir -p "$PRAXIS_COVERAGE_DIR"
  args=()
  if [[ $mode == pair ]]; then args=(--base ../s9); fi
  for suite in applications opportunities profile radar watchdog webmail; do
    node "scripts/ui-$suite-check.mjs" --verify "${args[@]}" --output "$d/$mode/$suite"
  done
  node scripts/ui-coverage.mjs "$PRAXIS_COVERAGE_DIR"
done
unset PRAXIS_COVERAGE_DIR
node scripts/ui-limits-check.mjs --verify
git show 4d68b810d1c38a4d01de3b228e60a075d80918cd192341f7fc4a7cf65e02b4ab:compare.py > "$d/compare.py"
python "$d/compare.py" "$d"
git show 4d68b810d1c38a4d01de3b228e60a075d80918cd192341f7fc4a7cf65e02b4ab:mutate.py > "$d/mutate.py"
python "$d/mutate.py" "$d/mutations"
git status --porcelain
```

Run node scripts/ui-text-layout.mjs "$d/layout" separately. Compare the default DejaVu Sans Mono end failure with the isolated Liberation Mono configuration in check.sh. Report both. Check 192 Node (+5 API, +1 Share denial, +1 route inventory), 5 Python, 11 MCP, 31 route dumps, 60/18/23 scenarios, 58+1 Radar, 48+6 Watchdog, 27+6 Webmail, 35 text cases and 60 Limits states across three locales at 390 and 1200. Recompute decoded RGBA of every pair with zero tolerance. The final campaign reported 169/171 identical on first capture, then exact 10/10 control and repeat sets. The earlier campaign had 17 differences, with it-hostile-inert2 classified on continuation. Keep failed attempts. If en-tabs-1200-overview.png is partially painted, capture S9/S9 and paired en-tabs controls and rerun the entire paired Watchdog check. No tolerance or shot change.

## Mutation and correction protocol

Independently introduce one defect at a time, require the named assertion to fail, restore in finally, rebuild and prove green. Verify stored request, stored filename, stored synthetic secret, cross-account exposure, missing account guard, preview acceptance, bad outcome, negative metric, duplicate creation, stale overwrite, unconfirmed deletion, expired bridge, bridge content, automatic copy, automatic open, widened connect-src, missing Portuguese, English and Italian provider labels and a missing route inventory entry. Challenge superficial failures such as unrelated timeouts or matching a test name in a passing subtest.

For each genuine defect, record severity, reproduction, expected versus actual behavior and scope. Add the failing regression before the smallest correction. Run npm test before and after each change and repeat the serial gates and mutations on the newest head. Never weaken checks. Stop for owner decisions if a correction requires changing frozen references, broadening permissions or redefining the product. Leave the previous evidence intact. Return a Portuguese verdict, commits and trees, exact CI links, evidence with SHA-256, unresolved risks and owner decisions. Distinguish synthetic verification from live Cloudflare, Access, D1, Safari, Firefox, phones, assistive technology and real providers. Keep the PR unmerged.
