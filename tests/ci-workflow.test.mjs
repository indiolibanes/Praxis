import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parse } from 'yaml';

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

test('CI checks the strict TSX project without emitting code before the browser build', async () => {
  const { steps } = parse(workflow).jobs.test;
  const check = steps.findIndex(step => step.run === 'npm run typecheck');
  const build = steps.findIndex(step => step.run?.includes('npm run build'));
  assert.ok(check > steps.findIndex(step => step.run === 'npm test') && check < build);
  assert.deepEqual(steps[check], { run: 'npm run typecheck' });
  const json = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const { scripts } = await json('../package.json');
  assert.equal(scripts.typecheck, 'tsc --noEmit -p ui && tsc -p tsconfig.node.json && tsc -p tsconfig.worker.json && tsc -p tsconfig.domain.json');
  const { compilerOptions, include } = await json('../ui/tsconfig.json');
  assert.equal(compilerOptions.strict, true);
  assert.equal(compilerOptions.noEmit, true);
  assert.equal(compilerOptions.jsx, 'react-jsx');
  assert.ok(include.includes('**/*.tsx'));
});

test('CI exercises shell ownership and install contracts after the baseline', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  assert.match(run, /node scripts\/ui-check\.mjs\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-equivalence\.mjs dist\/equivalence --verify/);
});

test('CI verifies application scenarios after building and preserving the shell checks', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  assert.match(run, /node scripts\/ui-equivalence\.mjs dist\/equivalence --verify[\s\S]+node scripts\/ui-applications-check\.mjs --verify/);
});

test('CI verifies opportunity and local handoff behaviour after Applications', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  assert.ok(run.includes('node scripts/ui-opportunities-check.mjs --verify'));
});

test('CI checks profile observations after Opportunities', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  assert.match(run, /node scripts\/ui-opportunities-check\.mjs --verify\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-profile-check\.mjs --verify/);
});

test('CI runs every profile scenario against the migrated Accounts route', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  const line = run.split('\n').find(text => text.includes('node scripts/ui-profile-check.mjs'));
  assert.match(line, /--verify(\s|$)/);
  assert.doesNotMatch(line, /--scenario/);
});

test('CI verifies all migrated Radar scenarios after the profile suite', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  assert.match(run.trim(), /ui-profile-check\.mjs --verify\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-radar-check\.mjs --verify\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-watchdog-check\.mjs --verify\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-webmail-check\.mjs --verify\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-limits-check\.mjs --verify\s+PRAXIS_TEST_CHROMIUM=.* node scripts\/ui-mail-links-check\.mjs --verify$/);
});

test('CI checks every Watchdog language and scenario after Radar', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  const commands = run.split('\n').filter(line => line.includes('node scripts/ui-watchdog-check.mjs'));
  assert.equal(commands.length, 1);
  assert.ok(commands[0].endsWith('node scripts/ui-watchdog-check.mjs --verify'));
});

test('CI checks the complete Webmail matrix against the frozen legacy reference', () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  const commands = run.split('\n').filter(line => line.includes('node scripts/ui-webmail-check.mjs'));
  assert.deepEqual(commands.map(line => line.trim()), [
    'PRAXIS_TEST_CHROMIUM="$(command -v google-chrome)" node scripts/ui-webmail-check.mjs --verify',
  ]);
});

test('CI and inventories require the complete Limits Lab matrix and lazy route', async () => {
  const run = parse(workflow).jobs.test.steps.find(step => step.run?.includes('node scripts/ui-check.mjs')).run;
  assert.deepEqual(run.split('\n').filter(line => line.includes('ui-limits-check')).map(line => line.trim()), [
    'PRAXIS_TEST_CHROMIUM="$(command -v google-chrome)" node scripts/ui-limits-check.mjs --verify',
  ]);
  const script = name => readFile(new URL('../scripts/' + name + '.mjs',import.meta.url),'utf8');
  assert.match(await script('ui-equivalence'), /const views = \[[^\]]*'limits'/);
  assert.match(await script('ui-check'), /'limits': \{ headings: \['Laboratório de limites'\]/);
  assert.match(await script('ui-check'), /'handoff.js', 'limits.js', 'accounts.js'/);
  assert.match(await script('ui-shell-check'), /name === 'limits' \? \['GET \/assets\/limits.js'\]/);
});

test('CI runs the full mail links inventory exactly once', () => {
  const commands = parse(workflow).jobs.test.steps.flatMap(step => (step.run || '').split('\n'))
    .filter(line => line.includes('ui-mail-links-check')).map(line => line.trim());
  assert.deepEqual(commands, [
    'PRAXIS_TEST_CHROMIUM="$(command -v google-chrome)" node scripts/ui-mail-links-check.mjs --verify',
  ]);
});

test('CI type checks the MCP against its locked dependencies before the worker tests', async () => {
  const { steps } = parse(workflow).jobs.test;
  const install = steps.findIndex(step => step.run === 'npm ci --no-audit --no-fund' && step['working-directory'] === 'mcp/remote');
  const check = steps.findIndex(step => step.run === 'npm run typecheck:mcp');
  const tests = steps.findIndex(step => step.run === 'node --test *.test.mjs' && step['working-directory'] === 'mcp/remote');
  assert.ok(install >= 0 && install < check && check < tests);
  const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts['typecheck:mcp'], 'tsc -p tsconfig.mcp.json');
});
