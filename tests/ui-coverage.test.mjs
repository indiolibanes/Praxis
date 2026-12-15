import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import { verifyCoverage } from '../scripts/ui-coverage.mjs';

const languages = ['pt-BR', 'en', 'it'];
const cases = {
  radar: ['failed-removal-during-extraction'],
  watchdog: languages.flatMap(lang => [lang + '-lateSave', lang + '-lateSaveFailure']),
  webmail: languages.flatMap(lang => [lang + '-late-rejected', lang + '-late-rejected-replacement']),
};

for (const [suite, extras] of Object.entries(cases)) {
  const frozen = JSON.parse(readFileSync('tests/' + suite + '-observations.json'));
  const keys = Object.keys(frozen);
  const complete = [...keys, ...extras];
  test(suite + ' requires every reference and every post-migration case exactly once', () => {
    const check = names => verifyCoverage(suite, frozen, names);
    assert.deepEqual(check(complete), { suite, compared: keys, regressions: extras });
    for (const name of complete) {
      assert.throws(() => check(complete.filter(x => x !== name)), /incomplete/, name);
      assert.throws(() => check([...complete, name]), /duplicate/, name);
    }
    assert.throws(() => check([...keys, 'unknown']), /incomplete/);
  });
  test(suite + ' focused checks require the selected case and cannot substitute for full coverage', () => {
    const name = extras[0];
    const filter = key => key === name;
    assert.deepEqual(verifyCoverage(suite, frozen, [name], filter).regressions, [name]);
    assert.throws(() => verifyCoverage(suite, frozen, [], filter), /incomplete/);
    assert.throws(() => verifyCoverage(suite, frozen, [name]), /incomplete/);
    assert.throws(() => verifyCoverage(suite, frozen, [], () => false), /no matching/);
  });
}

test('CI checks the full matrix after the browser runs and retains the reports', () => {
  const steps = parse(readFileSync('.github/workflows/test.yml', 'utf8')).jobs.test.steps;
  const index = steps.findIndex(step => step.run?.includes('node scripts/ui-webmail-check.mjs'));
  assert.equal(steps[index].env.PRAXIS_COVERAGE_DIR, 'dist/ui-coverage');
  assert.deepEqual(steps[index + 1], {
    name: 'Require all browser regression reports',
    run: 'node scripts/ui-coverage.mjs dist/ui-coverage',
  });
  const upload = steps.find(step => step.with?.name === 'ui-coverage');
  assert.equal(upload.with.path, 'dist/ui-coverage/');
  assert.equal(upload.with['if-no-files-found'], 'error');
});

test('a registered case without a completion result cannot satisfy the regression matrix', () => {
  for (const [suite, ids] of Object.entries(cases)) {
    const frozen = JSON.parse(readFileSync('tests/' + suite + '-observations.json'));
    for (const id of ids) {
      for (const missing of [null, undefined, '']) {
        const completed = [...Object.keys(frozen), ...ids.map(key => key === id ? missing : key)];
        assert.throws(() => verifyCoverage(suite, frozen, completed), /incomplete/, id);
      }
    }
  }
});
