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

if test -f tests/limits-observations.json; then node scripts/ui-limits-check.mjs --verify;fi
python -m pip install pillow >/dev/null
python ../compare.py "$d"
fc-match monospace
cat > ../runtime-fonts.conf <<'EOF'
<fontconfig>
  <include>/etc/fonts/fonts.conf</include>
  <match target="pattern"><test name="family"><string>monospace</string></test><edit name="family" mode="prepend"><string>DejaVu Sans Mono</string></edit></match>
</fontconfig>
EOF
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" fc-match monospace
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" node scripts/ui-text-layout.mjs "$d/layout-dejavu"
