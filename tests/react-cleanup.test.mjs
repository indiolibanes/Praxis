import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';

const text = file => readFileSync(file, 'utf8');
test('the four reviewed browser references are immutable', () => {
  const hashes = {
    'tests/profile-observations.json': 'ebd4f3718dbc9f60721a701f838cce598b86391347062f5fad6c608803262906',
    'tests/radar-observations.json': 'b882d36ffd8002f7a66153f97942744e3b764ad27227789f6d6966055f2d08d9',
    'tests/watchdog-observations.json': '25d2a7583fd3a3f58bc311aeefe42d359d29fb70ac9e3d2803d9d4e69500a5c5',
    'tests/webmail-observations.json': 'c76f5bc1c155637f5ec1c85de6fce0e06b23637215dff93f85b20f6663a82705',
  };
  for (const [file, hash] of Object.entries(hashes)) {
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), hash, file);
  }
});

test('the release preserves installation identity and notification scope', () => {
  assert.equal(JSON.parse(text('web/praxis/radar.webmanifest')).id, '/personal-radar');
  assert.ok(existsSync('web/praxis/watchdog-sw.ts'));
  assert.ok(text('scripts/build-pages.mjs').includes("resolve(output, 'watchdog-sw.js')"));
});

test('current project instructions link to existing local files', () => {
  for (const file of ['README.md', 'AGENTS.md', 'CLAUDE.md', 'web/praxis/README.md']) {
    for (const [, target] of text(file).matchAll(/\]\(([^)# ]+)/g)) {
      if (/^(https?:|mailto:|\/)/.test(target)) continue;
      assert.ok(existsSync(resolve(dirname(file), target)), file + ' links to ' + target);
    }
  }
});

test('React route checks cannot opt out of the full asset checks', () => {
  for (const name of ['applications', 'opportunities', 'profile', 'radar', 'watchdog', 'webmail']) {
    const code = text('scripts/ui-' + name + '-check.mjs');
    assert.match(code, /checkBaseline\(\w+\.base\)/);
    assert.doesNotMatch(code, /writeFile\(fixture|\b(?:values|v)\.(?:migrated|reference)/);
  }
  const shell = text('scripts/ui-shell-check.mjs');
  assert.ok(shell.includes('assert.deepEqual(modules, [], name)'));
  assert.ok(text('scripts/ui-check.mjs').includes("assert.ok(!requestedBy.has('radar.js')"));
});
