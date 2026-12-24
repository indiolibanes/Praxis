import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const localized = names => ['pt-BR', 'en', 'it'].flatMap(lang => names.map(name => lang + '-' + name));
// Independent of the runner registries. Each extra case has a live assertion, not a legacy snapshot.
const additional = {
  radar: ['failed-removal-during-extraction'],
  watchdog: localized(['lateSave', 'lateSaveFailure']),
  webmail: localized(['late-rejected', 'late-rejected-replacement', 'account-recovery', 'unified', 'filing']),
};

export function extra(suite, key) {
  return additional[suite].includes(key);
}

export function verifyCoverage(suite, frozen, completed, select = () => true) {
  const compared = Object.keys(frozen).filter(select);
  const regressions = additional[suite].filter(select);
  const expected = [...compared, ...regressions];
  assert.ok(expected.length, suite + ': no matching cases');
  assert.deepEqual([...completed].sort(), expected.sort(), suite + ': incomplete or duplicate case coverage');
  return { suite, compared, regressions };
}

export async function finish(suite, frozen, completed, select) {
  const report = verifyCoverage(suite, frozen, completed, select);
  console.log(suite, report.compared.length, 'comparisons and', report.regressions.length, 'additional regressions passed');
  if (process.env.PRAXIS_COVERAGE_DIR) {
    await writeFile(resolve(process.env.PRAXIS_COVERAGE_DIR, suite + '.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const suite of Object.keys(additional)) {
    const frozen = JSON.parse(await readFile(new URL('../tests/' + suite + '-observations.json', import.meta.url)));
    const report = JSON.parse(await readFile(resolve(process.argv[2], suite + '.json')));
    const expected = verifyCoverage(suite, frozen, [...report.compared, ...report.regressions]);
    assert.deepEqual(report, expected);
    console.log(suite, 'full matrix verified');
  }
}
