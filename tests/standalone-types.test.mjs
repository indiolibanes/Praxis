import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import * as referenceMatch from '../web/share/src/scripts/praxis-match.js';
import * as referenceRefresh from '../web/share/src/scripts/praxis-refresh.js';
import * as referenceFormat from '../web/share/src/scripts/praxis-format.js';

async function load(name) {
  const {outputFiles} = await build({entryPoints: ['ui/' + name + '.ts'], bundle: true, write: false, format: 'esm'});
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}

// Track actual resolved sources, including dependencies behind extensionless imports and re-exports.
const remaining = [
  'shared/praxis-handoff-core.mjs', 'shared/praxis-resume-assist.mjs',
  'src/limits-contract.mjs', 'src/mail-application-rules.mjs', 'src/mail-attachments.mjs',
  'src/mail-html.mjs', 'src/mail-link-contract.mjs', 'src/mail-providers.mjs',
  'src/watchdog/finance.mjs', 'src/watchdog/model.mjs', 'src/watchdog/templates.mjs',
  'web/praxis/watchdog-copy.mjs', 'web/praxis/watchdog-finance.mjs', 'web/praxis/watchdog-forms.mjs',
  'web/praxis/watchdog-inbox.mjs', 'web/praxis/watchdog-notifications.mjs',
];

async function browserJavaScript(extra = '') {
  const files = await readdir('ui', {recursive: true});
  const {metafile} = await build({
    entryPoints: files.filter(name => /\.[cm]?[jt]sx?$/.test(name) && !name.endsWith('.d.ts')).map(name => 'ui/' + name),
    ...(extra && {stdin: {contents: extra, resolveDir: process.cwd(), loader: 'ts'}}),
    outdir: 'out', bundle: true, write: false, metafile: true, packages: 'external', format: 'esm',
    loader: {'.svg': 'dataurl'},
  });
  return Object.keys(metafile.inputs).filter(path => /\.[cm]?jsx?$/.test(path)).sort();
}

test('standalone browser code uses only the reviewed JavaScript remainder', async () => {
  assert.deepEqual(await browserJavaScript(), remaining);
  const added = await browserJavaScript("export * from './web/share/src/scripts/praxis-match';");
  assert.deepEqual(added.filter(path => !remaining.includes(path)), ['web/share/src/scripts/praxis-match.js']);
});

test('the standalone HTTP boundary preserves redirect, cache and error handling', async t => {
  const {requestPraxis} = await load('http');
  const responses = [
    Response.json({ok: true}), {type: 'opaqueredirect'}, {redirected: true},
    ...[200,401,403,405,429,503,500].map(status => new Response('html', {status})),
    Response.json({error: 'revision_conflict'}, {status: 409}), Response.json({}, {status: 400}),
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift());
  assert.deepEqual(await requestPraxis('/test', {headers: {'X-Test': '1'}, credentials:'include', cache:'reload', redirect:'follow'}), {ok:true});
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/test', {
    headers: {Accept:'application/json', 'X-Test':'1'}, credentials:'same-origin', cache:'no-store', redirect:'manual',
  }]);
  for (const code of ['authentication_required','authentication_required','authentication_required','authentication_required',
    'collection_denied','read_only','rate_limited','service_unavailable','operation_failed','revision_conflict','operation_failed']) {
    await assert.rejects(requestPraxis('/test'), {code});
  }
  assert.equal(responses.length, 0);
});

test('lifecycle checks permission without a write and preserves explicit command arguments', async t => {
  const {lifecycle} = await load('lifecycle');
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({enabled: true}));
  assert.deepEqual(await lifecycle(), {enabled:true});
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/api/praxis/v1/lifecycle', {credentials:'same-origin',headers:{Accept:'application/json'}}]);
  await lifecycle('find_duplicates', {id:'example'});
  assert.deepEqual(fetch.mock.calls[1].arguments, ['/api/praxis/v1/lifecycle', {
    credentials:'same-origin',headers:{Accept:'application/json','Content-Type':'application/json'},
    method:'POST',body:JSON.stringify({tool:'praxis_find_duplicates',arguments:{id:'example'}}),
  }]);
});

test('standalone ranking, labels, dates and reload feedback agree with the frozen helpers', async () => {
  const match = await load('match'), format = await load('format'), refresh = await load('refresh');
  const resume = {target_roles:['QA'], experiences:[], skills:[{name:'C++',level:3}],
    preferences:{work_modes:['remote','hybrid'], cities:[], states:['MS'], schedules:['full_time']}};
  for (const work_mode of ['Presencial','Híbrido','Remote',null]) {
    for (const location of ['Campo Grande, MS','Lisboa, Portugal','Global','Mato Grosso']) {
      for (const role of ['Analista QA Sênior','Software Engineer','Estágio','Designer PJ']) {
        const item = {role, work_mode, location, summary:'C++', contract:'CLT'};
        assert.deepEqual(match.matchOpportunity(item, resume), referenceMatch.matchOpportunity(item, resume));
      }
    }
  }
  for (const currency of ['BRL','USD','invalid',null]) {
    for (const min of [0,1234.5,null]) {
      assert.equal(format.salaryRange(min,2500,currency,'mês'),referenceFormat.salaryRange(min,2500,currency,'mês'));
    }
  }
  for (const date of [null, undefined, 'bad', '2026-12-15', '2026-12-16T01:00:00Z']) {
    assert.equal(refresh.dateLabel(date),referenceRefresh.dateLabel(date));
  }
  const args = {previousIds:new Set(['old']),items:[{id:'new'}],runs:[{status:'partial'}]};
  assert.equal(refresh.describeRefresh(args),referenceRefresh.describeRefresh(args));
});

test('shared contracts are checked strictly without leaking DOM or ambient host types', async () => {
  const config = async file => JSON.parse(await readFile(file, 'utf8'));
  const shared = await config('tsconfig.shared.json');
  assert.deepEqual(shared.include, ['shared/**/*.ts']);
  for (const key of ['strict','noEmit','noUncheckedIndexedAccess','exactOptionalPropertyTypes','isolatedModules','verbatimModuleSyntax']) {
    assert.equal(shared.compilerOptions[key], true, key);
  }
  assert.deepEqual(shared.compilerOptions.types, []);
  for (const env of ['node', 'worker']) {
    const {extends: parent, compilerOptions} = await config('tsconfig.' + env + '.json');
    assert.equal(parent, './tsconfig.shared.json');
    assert.deepEqual(compilerOptions.lib, env === 'node' ? ['ES2022'] : ['ES2022','WebWorker','WebWorker.Iterable']);
  }
});
