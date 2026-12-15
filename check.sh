set -euo pipefail
set -x
d="$(realpath ../evidence)"
npm ci --no-audit --no-fund
npm install --no-save --no-audit --no-fund playwright-core@1.56.1
npm run build
test -z "$(git status --porcelain)"
git worktree add --detach ../s9 e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8
(cd ../s9 && npm ci --no-audit --no-fund && npm run build)
test "$(git rev-parse HEAD)" = "$(cut -d" " -f1 "$d/identity")"
npm install --prefix ../runtime --no-save --no-audit --no-fund @sparticuz/chromium@158.0.1
(cd ../runtime && TMPDIR="$PWD" node --input-type=module -e "import c from '@sparticuz/chromium';console.log(await c.executablePath())")
PRAXIS_TEST_CHROMIUM="$(realpath ../runtime/chromium)" node scripts/ui-text-layout.mjs "$d/layout-shell"
if test -f tests/limits-observations.json; then node scripts/ui-limits-check.mjs --verify;fi
python -m pip install pillow >/dev/null
python ../compare.py "$d"
