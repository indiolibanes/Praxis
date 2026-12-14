"""Enable observation output in isolated copies; keep all frozen-reference assertions."""
from pathlib import Path

for root in (Path('.'), Path('../base')):
    source = (root / 'scripts/ui-webmail-check.mjs').read_text()
    marker = '    if (v.base) {'
    assert source.count(marker) == 1
    # Single-tree verification normally omits screenshots. Change only that observer guard.
    (root / 'scripts/ui-webmail-capture-repeat.mjs').write_text(source.replace(marker, '    {'))
