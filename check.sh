set -euo pipefail
set -x
d="$(realpath ../evidence)"
npm ci --no-audit --no-fund
npm test
npm run typecheck
(cd mcp/remote && npm ci --no-audit --no-fund && node --test *.test.mjs)
npm install --no-save --no-audit --no-fund playwright-core@1.56.1
npm run build
test -z "$(git status --porcelain)"
node scripts/ui-limits-check.mjs --verify
git worktree add --detach ../s9 e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8
(cd ../s9 && npm ci --no-audit --no-fund && npm run build)
node scripts/ui-check.mjs
node scripts/ui-equivalence.mjs "$d/dumps" --verify
for mode in single pair; do
 export PRAXIS_COVERAGE_DIR="$d/$mode/reports"
 mkdir -p "$PRAXIS_COVERAGE_DIR"
 args=()
 if [[ $mode == pair ]];then args=(--base ../s9);fi
 for suite in applications opportunities profile radar watchdog webmail;do
   if ! node "scripts/ui-$suite-check.mjs" --verify "${args[@]}" --output "$d/$mode/$suite";then
     mv "$d/$mode/$suite" "$d/$mode/$suite-failure"
     if [[ $suite == watchdog && $mode == pair ]];then
       for tree in ../s9 .;do
         env -u PRAXIS_COVERAGE_DIR node scripts/ui-watchdog-check.mjs --verify --base ../s9 --head "$tree" --scenario en-tabs --output "$d/watch-$(basename "$tree")" || echo "Retained targeted failure"
       done
     fi
     node "scripts/ui-$suite-check.mjs" --verify "${args[@]}" --output "$d/$mode/$suite"
   fi
 done
 node scripts/ui-coverage.mjs "$PRAXIS_COVERAGE_DIR"
done
unset PRAXIS_COVERAGE_DIR
p=$(fc-match -f '%{file}' 'Liberation Mono')
echo "$p"
mkdir -p ../fonts
cp "$p" ../fonts/
cat > ../runtime-fonts.conf <<EOF
<fontconfig>
  <dir>$(realpath ../fonts)</dir>
  <cachedir>$(realpath ../fonts)/cache</cachedir>
</fontconfig>
EOF
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" fc-match monospace
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" node scripts/ui-text-layout.mjs "$d/layout-liberation"
if test -f tests/limits-observations.json; then node scripts/ui-limits-check.mjs --verify;fi
python -m pip install pillow >/dev/null
python ../compare.py "$d"
git worktree add --detach ../main d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180
(cd ../main && npm ci --no-audit --no-fund && npm install --no-save --no-audit --no-fund playwright-core@1.56.1 && npm run build && node scripts/ui-equivalence.mjs "$d/main-dumps" --verify)
cmp "$d/main-dumps/handoff.json" "$d/dumps/handoff.json"
sha256sum "$d/main-dumps/handoff.json" "$d/dumps/handoff.json"
git diff --exit-code d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 HEAD -- tests/{profile,radar,watchdog,webmail}-observations.json src/watchdog web/share scripts/ui-coverage.mjs tests/ui-coverage.test.mjs docs/migration/STATE.md
git show "$GITHUB_SHA":mutate.py > "$d/mutate.py"
python "$d/mutate.py" "$d/mutations"
git diff --exit-code
npm test
git log --format='%H %T %P %s' d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180..HEAD > "$d/commits.txt"
git diff --binary d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 HEAD > "$d/phase3.patch"
git diff --check d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 HEAD
git diff --exit-code e455538ff9ce86dd373240ef377e2f2e5aabb67b58b6c6335fc6579f8eef6d32 HEAD -- ':!docs/limits-lab'
git rev-parse HEAD HEAD^{tree} d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180 d4a31d4b7a52a883c031b0adc0c78d6b3360b427cc7b60f4ab5bada0f4ece180^{tree} > "$d/pins.txt"
sha256sum tests/*-observations.json > "$d/fixtures.sha256"
cp ../check.sh ../compare.py "$d/"
cp -r docs/limits-lab "$d/docs"
cp docs/limits-lab.md "$d/"
python - <<'PY'
import json, pathlib
d=pathlib.Path('../evidence')
assert len(json.load(open(d/'pair/rgba.json')))==171
assert len(list((d/'mutations').glob('*-red.log')))==20
assert len(list((d/'mutations').glob('*-green.log')))==20
print('Final evidence complete')
PY
cmp ../previous/identity "$d/identity"
python ../compare.py ../previous
cp ../previous/classification.json "$d/previous-classification.json"
cp ../previous/pair/rgba.json "$d/previous-rgba.json"
for f in ../previous/{ab,bb}*; do cp "$f/rgba.json" "$d/previous-$(basename "$f").json"; done
