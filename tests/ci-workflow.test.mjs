import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// The workflow is the only thing that produces the evidence a reviewer reads, so its guarantees are pinned here.
const workflow = await readFile(new URL('../.github/workflows/test.yml', import.meta.url), 'utf8');

test('the checkout is compared with the commit of the event', () => {
  assert.match(workflow, /EXPECTED: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/);
  assert.match(workflow, /ACTUAL="\$\(git rev-parse HEAD\)"/);
  assert.match(workflow, /test "\$ACTUAL" = "\$EXPECTED"/);
});

test('only main triggers push runs and pull requests always run', () => {
  assert.match(workflow, /on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]\n/);
});

test('dependencies are installed from the lockfile', () => {
  assert.doesNotMatch(workflow, /npm install --no-audit/);
  assert.match(workflow, /- run: npm ci --no-audit --no-fund\n {6}- run: npm test/);
});

test('the browser suite runs and its evidence is always kept for 90 days', () => {
  assert.match(workflow, /node scripts\/ui-check\.mjs/);
  const upload = workflow.slice(workflow.indexOf('actions/upload-artifact'));
  assert.match(upload, /if: always\(\)/);
  assert.match(upload, /name: ui-baseline/);
  assert.match(upload, /path: dist\/ui-baseline\//);
  assert.match(upload, /if-no-files-found: error/);
  assert.match(upload, /retention-days: 90/);
});

test('the workflow is read-only and uses no secrets', () => {
  assert.match(workflow, /permissions:\n {2}contents: read\n/);
  assert.doesNotMatch(workflow, /secrets\./);
});
