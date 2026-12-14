// Reference generation is deliberately separate from single-tree verification.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { cases, installProbe } from './ui-watchdog-cases.mjs';

const { values } = parseArgs({ options: {
  head: { type: 'string', default: '.' }, base: { type: 'string' },
  verify: { type: 'boolean' }, migrated: { type: 'boolean' }, reference: { type: 'boolean' },
  scenario: { type: 'string' }, output: { type: 'string', default: 'dist/watchdog-scenarios' },
} });
assert.ok(values.verify || values.base);
if (values.reference) assert.ok(values.base && !values.scenario && !values.migrated);
const fixture = new URL('../tests/watchdog-observations.json', import.meta.url);
const digest = data => createHash('sha256').update(data).digest('hex');
const api = '/api/praxis-watchdog/v1/';
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
const output = resolve(values.output);
const clock = '2026-06-15T15:00:00Z';
const pictures = new Map();

async function preview(tree, run) {
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent'],
    { cwd: resolve(tree), stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PRAXIS_PREVIEW_NOW: clock } });
  const lines = createInterface({ input: child.stdout });
  try {
    const [origin] = await once(lines, 'line', { signal: AbortSignal.timeout(15000) });
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    return await run(origin);
  } finally { lines.close(); child.kill(); }
}

async function observe(origin, tree, scenario, locale, migrated) {
  const page = await browser.newPage({ locale: 'pt-BR', timezoneId: 'America/Campo_Grande',
    serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1200, height: 900 } });
  const path = '/subscriptions' + (locale === 'pt-BR' ? '' : '?lang=' + locale);
  const errors = [], assets = [], states = [], dialogs = [];
  const config = { fault: null, overrides: new Map() };
  const key = locale + '-' + scenario;
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date(clock));
  await page.addInitScript(installProbe, scenario);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('Failed to load resource')) errors.push(message.text());
  });
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) { errors.push('external ' + url.protocol); return route.abort(); }
    const file = url.pathname;
    if (file.startsWith('/assets/')) assets.push(file.split('/').at(-1));
    if (file === '/x') { errors.push('active markup'); return route.abort(); }
    if (file.startsWith(api)) {
      const target = req.method() + ' ' + file.slice(api.length);
      if (config.fault?.target === target) {
        const { status } = config.fault;
        config.fault = null;
        return route.fulfill({ status, json: { error: status === 409 ? 'revision_conflict' : 'simulated' } });
      }
      if (config.overrides.has(target)) return route.fulfill({ json: config.overrides.get(target) });
    }
    await route.continue();
  });
  const trace = () => page.evaluate(() => window.probe.calls);
  async function record(name) {
    const state = await page.evaluate(() => {
      // HTML collapses only ASCII whitespace, so NBSP and other Unicode spaces stay content (no \s, no trim()).
      // A run that contains a line break is template indentation; its horizontal part before the first line
      // break is deliberate. That applies at both ends, and to a node that is only whitespace.
      const ascii = /[\t\n\f\r ]+/gu;
      const edge = run => run.split(/[\n\f\r]/u)[0];
      const norm = text => {
        const lead = text.match(/^[\t\n\f\r ]*/u)[0];
        if (lead.length === text.length) return edge(text);
        const tail = text.match(/[\t\n\f\r ]*$/u)[0];
        return edge(lead) + text.slice(lead.length, text.length - tail.length).replace(ascii, ' ') + edge(tail);
      };
      const active = document.activeElement;
      const root = document.querySelector('.watchdog');
      const nodes = [...root.querySelectorAll('*')].filter(el => !el.closest('dialog:not([open])'));
      return {
        language: document.documentElement.lang, title: document.title, url: location.search,
        focus: [active.tagName, active.id, active.getAttribute('name'), active.dataset.watchView ?? null, active.dataset.watchAction ?? null],
        message: root.querySelector('[role=status]').textContent,
        nodes: nodes.map(el => [el.tagName, el.className, el.id, el.getAttribute('role'), el.getAttribute('aria-current'),
          el.getAttribute('aria-pressed'), el.getAttribute('aria-label'), el.getAttribute('aria-busy'), el.getAttribute('aria-live'),
          el.getAttribute('href'), el.getAttribute('name'), el.getAttribute('type'), el.disabled ?? null,
          el.matches('input,textarea,select') ? el.value : null,
          // Each text node separately: Chromium shapes a phrase split across nodes differently (S8-R02).
          [...el.childNodes].filter(n => n.nodeType === 3).map(n => norm(n.data)).filter(Boolean)]),
      };
    });
    assert.equal(state.language, locale);
    const { nodes, ...rest } = state;
    states.push({ name, ...rest, dom: digest(JSON.stringify(nodes)) });
    await writeFile(output + '/' + tree + '/' + key + '-' + name + '.json', JSON.stringify(state, null, 2));
  }
  async function shot(tab, width) {
    await page.evaluate(() => document.fonts.ready);
    const bytes = await page.screenshot({ fullPage: true, animations: 'disabled' });
    const name = key + '-' + width + '-' + tab + '.png';
    await writeFile(output + '/' + tree + '/' + name, bytes);
    if (tree === 'base') pictures.set(name, digest(bytes));
    else if (pictures.has(name)) assert.equal(digest(bytes), pictures.get(name), name);
  }
  try {
    const result = await cases[scenario]({ page, origin, api, path, config, record, shot, dialogs, trace, locale });
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.probe.csp), []);
    const calls = await trace();
    const loads = assets.filter(name => name === (migrated ? 'subscriptions.js' : 'watchdog.js'));
    assert.ok(loads.length);
    assert.ok(!assets.includes(migrated ? 'watchdog.js' : 'subscriptions.js'));
    assert.ok(!assets.includes('praxis.js'));
    const bodies = calls.map(([method, url, type, body]) => [method, url, type, body && digest(body)]);
    await writeFile(output + '/' + tree + '/' + key + '-trace.json', JSON.stringify({ calls, assets }, null, 2));
    return { states, dialogs, requests: digest(JSON.stringify(bodies)), result: result ?? null };
  } finally { await page.close(); }
}

async function collect(checkout, tree, migrated) {
  await mkdir(output + '/' + tree, { recursive: true });
  const observations = {};
  for (const locale of ['pt-BR', 'en', 'it']) for (const name of Object.keys(cases)) {
    const id = locale + '-' + name;
    if (values.scenario && values.scenario !== id) continue;
    console.log(tree, id);
    observations[id] = await preview(checkout, origin => observe(origin, tree, name, locale, migrated));
  }
  assert.ok(Object.keys(observations).length);
  await writeFile(output + '/' + tree + '.json', JSON.stringify(observations, null, 2) + '\n');
  return observations;
}
try {
  const expected = values.base ? await collect(values.base, 'base', false) : JSON.parse(await readFile(fixture, 'utf8'));
  if (values.reference) await writeFile(fixture, JSON.stringify(expected, null, 2) + '\n');
  else {
    const actual = await collect(values.head, 'head', !!values.migrated);
    if (!values.scenario) assert.deepEqual(Object.keys(actual), Object.keys(expected));
    for (const [key, observation] of Object.entries(actual)) assert.deepEqual(observation, expected[key], key);
    console.log(Object.keys(actual).length, 'Watchdog scenarios passed');
  }
} finally { await browser.close(); }
