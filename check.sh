set -euo pipefail
set -x
d="$(realpath ../evidence)"
npm ci --no-audit --no-fund
npm install --no-save --no-audit --no-fund playwright-core@1.56.1
fc-match monospace
cat > ../runtime-fonts.conf <<'EOF'
<fontconfig>
  <include>/etc/fonts/fonts.conf</include>
  <match target="pattern"><test name="family"><string>monospace</string></test><edit name="family" mode="prepend"><string>Liberation Mono</string></edit></match>
</fontconfig>
EOF
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" fc-match monospace
FONTCONFIG_FILE="$(realpath ../runtime-fonts.conf)" node scripts/ui-text-layout.mjs "$d/layout-liberation"