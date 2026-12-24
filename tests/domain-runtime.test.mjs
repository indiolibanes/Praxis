import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import ts from 'typescript';
import { runtimeFiles, runtimeImports } from '../scripts/domain-runtime.mjs';
import { jobIdentity, matchingApplications } from '../src/job-identity.mjs';
import { validateApplication } from '../src/validation.mjs';
import { scanQuery, scanResult } from '../src/watchdog/mail-contract.mjs';

const modules = [
  'accounts', 'application-lifecycle', 'applications', 'career-boards', 'daily-feed', 'draft-suggestions', 'feed-gate', 'feed-http', 'job-identity', 'knowledge-service', 'limits-contract', 'mail-application-rules', 'mail-attachments', 'mail-html',
  'mail-link-contract', 'mail-providers', 'markdown-export', 'opportunities', 'personal-profile', 'posting-availability',
  'radar-catalog', 'radar-mail', 'radar-profile', 'radar-sources', 'resume', 'share-gate', 'updates', 'validation', 'watchdog/contract', 'watchdog/finance',
  'watchdog/mail-contract', 'watchdog/mail-store', 'watchdog/model', 'watchdog/notifications',
  'watchdog/recognition', 'watchdog/sentinel', 'watchdog/store',
  'watchdog/templates', 'webmail-contract',
];

test('domain runtime modules are complete, current and loadable by Node', async () => {
  const files = await runtimeFiles();
  const sources = await readdir(new URL('../src/', import.meta.url), { recursive: true });
  const scripts = sources.filter(path => /\.[cm]?js$/.test(path)).map(path => path.replaceAll('\\', '/'));
  assert.deepEqual(scripts.sort(), [...files.keys()].sort(), 'all src JavaScript must come from the domain generator');
  assert.deepEqual([...files.keys()].sort(), modules.map(name => name + '.mjs'));
  for (const [path, expected] of files) {
    const url = new URL('../src/' + path, import.meta.url);
    assert.equal(await readFile(url, 'utf8'), expected, path + ' needs node scripts/domain-runtime.mjs --write');
    await import(url);
  }
});

test('all domain modules compile under the strict portable configuration', async () => {
  const config = ts.getParsedCommandLineOfConfigFile('tsconfig.domain.json', {}, ts.sys);
  for (const key of ['strict', 'isolatedModules', 'noUncheckedIndexedAccess', 'exactOptionalPropertyTypes', 'noEmit']) {
    assert.equal(config.options[key], true, key);
  }
  assert.deepEqual(config.options.types, []);
  assert.ok(!config.options.allowJs && !config.options.skipLibCheck);
  for (const name of modules) {
    const path = 'src/domain/' + name + '.ts';
    assert.ok(config.fileNames.some(file => file.endsWith('/' + path)), path);
    assert.doesNotMatch(await readFile(path, 'utf8'), /@ts-(?:ignore|nocheck|expect-error)|(?:[:<]|\bas)\s*any\b/, path);
  }
});

test('job validation and identity preserve canonical matching through chained merges', () => {
  const input = {company:' Example ',role:' Editor ',job_url:'https://www.trampos.co/oportunidades/123-editor?utm_source=x#top'};
  const clean = validateApplication(input);
  assert.equal(clean.canonical_url, 'https://trampos.co/oportunidades/123');
  const identity = jobIdentity(clean.job_url);
  assert.equal(identity.key, 'trampos:123');
  const rows = ['a','b','c'].map((id, i) => ({ ...clean, id, merged_into_id: ['b','c',null][i] }));
  assert.deepEqual(matchingApplications(rows, identity), [rows[2]]);
  assert.deepEqual(matchingApplications(rows.slice(0,2), identity), []);
  for (const invalid of [{job_url:42},{status:['submitted']},{role:'  '}]) {
    assert.throws(() => validateApplication({...input,...invalid}), TypeError);
  }
});

test('scan cursors reject stalled, out-of-range and backwards positions', () => {
  const since = '2026-06-12T00:00:00.000Z';
  const cursor = {protocol:'imap',validity:'1',uid:0xffffffff};
  assert.deepEqual(scanQuery({since,cursor}), {since,before:null,cursor});
  assert.throws(() => scanQuery({since,cursor:{...cursor,uid:0x100000000}}), /invalid_scan_position/);
  assert.throws(() => scanQuery({since,before:'2026-06-11T00:00:00.000Z'}), /invalid_scan_position/);
  assert.throws(() => scanResult({more:true,entries:[],cursor}, {...cursor}), /stalled_scan/);
  const next = {protocol:'jmap',at:since,anchor:'example'};
  assert.deepEqual(scanQuery({since,cursor:next}).cursor, next);
});

// esbuild can reduce a named import to a bare import after folding a branch.
test('generated side-effect imports retain resolvable ESM paths', () => {
  assert.equal(runtimeImports('import "../accounts";'), 'import "../accounts.mjs";');
  assert.equal(runtimeImports('import "./model";'), 'import "./model.mjs";');
  assert.equal(runtimeImports('import "../../webmail-contract.mjs";'), 'import "../webmail-contract.mjs";');
  assert.equal(runtimeImports('import "external";'), 'import "external";');
});
