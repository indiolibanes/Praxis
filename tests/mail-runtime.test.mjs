import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { mailRuntimeFiles } from '../scripts/mail-runtime.mjs';

const modules = ['mail/adapters', 'mail/config', 'mail/gateway', 'mail/server', 'mail/watchdog-scan', 'mail/worker-transport', 'mail/worker', 'mail/workspace', 'praxis/limits-api', 'praxis/mail-accounts', 'praxis/mail-api', 'praxis/mail-links-api', 'praxis/mail-workspace-api', 'praxis/radar-api', 'praxis/sync', 'praxis/updates-api', 'praxis/watchdog-api', 'radar/worker'];

test('the Limits Lab, Webmail, Radar and Watchdog runtime matches the strict sources and loads without a TypeScript loader', async () => {
  const config = ts.getParsedCommandLineOfConfigFile('tsconfig.domain.json', {}, ts.sys);
  const files = await mailRuntimeFiles();
  assert.deepEqual([...files.keys()], modules.map(name => name + '.mjs'));
  for (const name of modules) {
    const source = 'web/' + name + '.mts';
    assert.ok(config.fileNames.some(path => path.endsWith('/' + source)),source);
    assert.doesNotMatch(await readFile(source,'utf8'), /@ts-(?:ignore|nocheck|expect-error)|(?:[:<]|\bas)\s*any\b/);
    const path = name + '.mjs';
    const url = new URL('../web/' + path, import.meta.url);
    assert.equal(await readFile(url,'utf8'),files.get(path),path + ' needs node scripts/mail-runtime.mjs --write');
    await import(url);
  }
});
