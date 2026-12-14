"""Enable observation output in isolated copies; keep all frozen-reference assertions."""
from pathlib import Path

for root in (Path('.'), Path('../base')):
    source = (root / 'scripts/ui-webmail-check.mjs').read_text()
    markers = ('    if (v.base) {', '    if (v.base || v.reference) {')
    matches = [marker for marker in markers if source.count(marker) == 1]
    assert len(matches) == 1, (root, matches)
    marker = matches[0]
    # Single-tree verification normally omits screenshots. Change only that observer guard.
    (root / 'scripts/ui-webmail-capture-repeat.mjs').write_text(source.replace(marker, '    {'))
