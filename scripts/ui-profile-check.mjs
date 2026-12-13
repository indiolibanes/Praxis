import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

import { cases } from './ui-profile-cases.mjs';

const { values } = parseArgs({ options: {
  base: { type: 'string' },
  'base-migrated': { type: 'boolean' },
  head: { type: 'string', default: '.' },
  output: { type: 'string', default: 'dist/profile-scenarios' },
  verify: { type: 'boolean' },
  reference: { type: "boolean" },
  migrated: { type: 'boolean' },
  // Routes that --migrated treats as React-owned; résumé joins accounts when its unit lands.
  routes: { type: 'string', default: 'accounts,resume' },
  scenario: { type: 'string' },
} });
const scenarios = Object.entries(cases).filter(([name]) => !values.scenario || name === values.scenario);
assert.ok(scenarios.length, 'No matching scenario');
assert.ok(values.base || values.verify || values.reference, 'Use --verify or supply --base <built checkout>');
const clock = '2026-06-15T15:00:00Z';
const output = resolve(values.output);
await mkdir(output, { recursive: true });

async function withPreview(checkout, run, flags = []) {
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent', ...flags], {
    cwd: resolve(checkout), env: { ...process.env, PRAXIS_PREVIEW_NOW: clock }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout });
  try {
    const [origin] = await once(lines, 'line', { signal: AbortSignal.timeout(15000) });
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    await run(origin);
  } finally {
    lines.close();
    child.kill();
  }
}

import { createHash } from 'node:crypto';
const digest = value => createHash('sha256').update(value).digest('hex');
const fixture = new URL('../tests/profile-observations.json', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
const sleep = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));

async function record(origin, scenario, migrated) {
  const page = await browser.newPage({ locale: 'pt-BR', reducedMotion: 'reduce' });
  page.setDefaultTimeout(9000);
  const requests = [], assets = [], errors = [], observations = [], dialogs = [];
  let accept = false;
  page.on('dialog', async d => {
    dialogs.push([d.type(), d.message()]);
    if (accept) await d.accept(); else await d.dismiss();
  });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  page.on('request', req => {
    const path = req.url().slice(origin.length);
    if (path.startsWith('/api/')) requests.push([req.method(), path, req.postData()]);
    if (path.startsWith('/assets/') && path.endsWith('.js')) assets.push(path);
  });
  const goto = async view => {
    const start = assets.length;
    await page.goto(origin + '/?view=' + view);
    await page.waitForLoadState('networkidle');
    const route = view.split('&')[0];
    if (['accounts','resume'].includes(route)) {
      const loaded = assets.slice(start);
      const react = migrated && values.routes.split(',').includes(route);
      assert.equal(loaded.filter(p => p === '/assets/praxis.js').length, react ? 0 : 1);
      if (react && scenario !== cases.denial) assert.equal(loaded.filter(p => p === '/assets/' + route + '.js').length, 1);
    }
  };
  // dom = false records only the measured `extra` and the requests, for checks whose markup differs by design.
  const capture = async (key, extra = null, dom = true) => {
    await page.waitForLoadState('networkidle');
    await sleep(page);
    if (!dom) { observations.push({ key, checkpoint: null, extra, dialogs: dialogs.splice(0), requests: requests.splice(0) }); return; }
    const checkpoint = await page.evaluate(() => {
      const root = document.querySelector('[data-praxis-results]');
      function tree(node) {
        if (node.nodeType === 3) return node.data;
        const attributes = [...node.attributes].filter(a => !(a.name === 'value' && node.matches('input,textarea')))
          .map(a => [a.name, a.value]).sort();
        const state = node.matches('input,select,textarea') ? [node.value, !!node.checked, node.disabled] : null;
        return [node.localName, attributes, state, node.matches('textarea') ? [] : [...node.childNodes].map(tree)];
      }
      return { path: location.search + location.hash, title: document.title, text: root.innerText,
        focus: [...document.querySelectorAll('*')].indexOf(document.activeElement),
        current: [...document.querySelectorAll('[aria-current]')].map(a => [a.getAttribute('href'), a.getAttribute('aria-current')]),
        tree: tree(root) };
    });
    observations.push({ key, checkpoint, extra, dialogs: dialogs.splice(0), requests: requests.splice(0) });
  };
  try {
    await scenario({ page, goto, capture, origin, browser, migrated: migrated && values.routes.split(',').includes('resume'), routes: migrated ? values.routes.split(',') : [], requests, dialogs, confirm: value => { accept = value; } });
    assert.deepEqual(errors, []);
    const ids = new Map();
    return JSON.parse(JSON.stringify(observations).replace(/(?:exp|chips|edu|course)-[a-z0-9]{8}\b|acct_[a-z0-9_-]{10,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gi, id => {
      if (!ids.has(id)) ids.set(id, 'id' + ids.size);
      return ids.get(id);
    }));
  } finally { await page.close(); }
}

async function collect(checkout, label, migrated) {
  const summary = {};
  for (const [name, scenario] of scenarios) {
    console.log(label, name);
    await withPreview(checkout, async origin => {
      const observations = await record(origin, scenario, migrated);
      await writeFile(resolve(output, label + '-' + name + '.json'), JSON.stringify(observations, null, 2));
      summary[name] = observations.map(({key, checkpoint, extra, dialogs, requests}) =>
        ({ key, text: checkpoint ? digest(checkpoint.text) : null, dom: checkpoint ? digest(JSON.stringify(checkpoint)) : null, extra, dialogs, requests }));
    }, { member: ['--member'], noloss: ['--private-profile'], reload: ['--private-profile'], privateread: ['--private-profile'], privatedados: ['--private-profile'] }[name] ?? []);
  }
  return summary;
}

try {
  if (values.reference) {
    assert.ok(!values.scenario && !values.migrated && values.base);
    await writeFile(fixture, JSON.stringify(await collect(values.base, 'base', false), null, 2) + '\n');
  } else {
    const expected = values.base ? await collect(values.base, 'base', Boolean(values['base-migrated'])) : JSON.parse(await readFile(fixture));
    const actual = await collect(values.head, 'head', values.migrated);
    // A full run must cover every reviewed scenario, so a dropped case cannot pass silently (audit S6-R02).
    if (!values.scenario) assert.deepEqual(Object.keys(cases).sort(), Object.keys(expected).sort(), 'Scenario set differs from the reviewed observations');
    for (const [name] of scenarios) assert.deepEqual(actual[name], expected[name], name);
    console.log(scenarios.length, 'profile scenarios passed');
  }
} finally { await browser.close(); }
