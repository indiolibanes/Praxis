import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHash } from 'node:crypto';

test('React components never interpret strings as HTML', () => {
  for (const file of readdirSync('ui', { recursive: true })) {
    if (/\.[cm]?[jt]sx?$/.test(file)) {
      if (/mail|^Shell\.tsx$/i.test(file)) {
        assert.doesNotMatch(readFileSync(join('ui', file), 'utf8'),
          /\b(?:DOMParser|srcdoc|iframe|contenteditable)\b/i, file);
      }
      assert.doesNotMatch(readFileSync(join('ui', file), 'utf8'),
        /\b(?:innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML)\b/, file);
    }
  }
});

test('Watchdog preserves the reviewed trilingual dictionary and UTC display format', () => {
  const copy = readFileSync('web/praxis/watchdog-copy.mjs');
  assert.equal(createHash('sha256').update(copy).digest('hex'), 'e93aa93bf4019c7b9625a6b45c2f3f3c545d4535cd5aedfa4d355e22a9a015e7');
  const panels = readFileSync('ui/WatchPanels.tsx', 'utf8');
  assert.match(panels, /Intl\.DateTimeFormat\(lang, \{ \.\.\.options, timeZone: 'UTC' \}\)/);
  assert.match(panels, /image && .*png\|jpeg.*test\(image\)/);
});
