set -euo pipefail
set -x
d="$(realpath ../evidence)"
npm ci --no-audit --no-fund
npm install --no-save --no-audit --no-fund playwright-core@1.56.1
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
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" node scripts/ui-text-layout.mjs "$d/layout-liberation" || {
python -m pip install pillow
python - <<'PY'
from PIL import Image, ImageChops
a,b=[Image.open('../evidence/layout-liberation/1-end-'+t+'.png').convert('RGB') for t in ['before','after']]
print('diff bounds',ImageChops.difference(a,b).getbbox())
PY
exit 1
}