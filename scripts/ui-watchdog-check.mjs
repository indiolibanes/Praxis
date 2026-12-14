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

// Text of one DOM text node as CSS renders it (S8-R02 to S8-R04). Runs in the page, so it uses no outer bindings.
// Only spaces, tabs and line breaks collapse (CSS Text); form feed, NBSP and other Unicode spaces are content.
// Preserved modes return the raw text; pre-line keeps line breaks. In collapsing modes a horizontal edge run is
// kept as written, and an edge run that is only line breaks and indentation counts as one space exactly when
// layout gives it width (a gap between inline elements), and as nothing otherwise (indentation between blocks).
function renderedText(node) {
  const text = node.data;
  const style = getComputedStyle(node.parentElement);
  const collapse = style.whiteSpaceCollapse || { pre: 'preserve', 'pre-wrap': 'preserve', 'break-spaces': 'break-spaces',
    'pre-line': 'preserve-breaks' }[style.whiteSpace] || 'collapse';
  if (collapse === 'preserve-breaks') return text.replace(/\r\n?/gu, '\n').replace(/[\t ]*\n[\t ]*/gu, '\n').replace(/[\t ]+/gu, ' ');
  if (collapse !== 'collapse') return text;
  const edge = (run, start) => {
    const horizontal = run.split(/[\n\r]/u)[0];
    if (horizontal || !run) return horizontal;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + run.length);
    return [...range.getClientRects()].some(rect => rect.width > 0) ? ' ' : '';
  };
  const lead = text.match(/^[\t\n\r ]*/u)[0];
  if (lead.length === text.length) return edge(text, 0);
  const tail = text.match(/[\t\n\r ]*$/u)[0];
  const end = text.length - tail.length;
  return edge(lead, 0) + text.slice(lead.length, end).replace(/[\t\n\r ]+/gu, ' ') + edge(tail, end);
}
const renderedTextScript = { content: 'window.__praxisRenderedText = ' + renderedText + ';' };

// Fixed DOM cases for renderedText, run before any scenario so CI exercises the normaliser itself.
async function selfTest() {
  const page = await browser.newPage();
  try {
    await page.setContent('<!doctype html><body></body>');
    await page.evaluate(renderedTextScript.content);
    const results = await page.evaluate(cases => cases.map(([input, mode, layout]) => {
      const holder = document.createElement(layout === 'block' ? 'div' : 'p');
      holder.style.whiteSpace = mode;
      if (layout === 'hidden') holder.hidden = true;
      const tag = layout === 'block' ? 'div' : 'span';
      const before = document.createElement(tag), after = document.createElement(tag);
      before.textContent = 'A'; after.textContent = 'B';
      const node = document.createTextNode(input);
      holder.append(before, node, after);
      document.body.replaceChildren(holder);
      return window.__praxisRenderedText(node);
    }), textCases.map(([input, mode, layout]) => [input, mode, layout]));
    const failures = textCases.map(([input, mode, layout, expected], i) => ({ input, mode, layout, expected, got: results[i] }))
      .filter(result => result.got !== result.expected);
    assert.deepEqual(failures, [], 'renderedText self-test');
    console.log(textCases.length, 'text normalisation cases passed');
  } finally { await page.close(); }
}
const textCases = [
  // input, white-space, layout (inline | block | hidden), expected
  ['a b', 'normal', 'inline', 'a b'], ['a  b', 'normal', 'inline', 'a b'], ['a\t\n b', 'normal', 'inline', 'a b'],
  ['a\fb', 'normal', 'inline', 'a\fb'], ['a\u00a0b', 'normal', 'inline', 'a\u00a0b'], ['\u202f', 'normal', 'inline', '\u202f'],
  ['\u2009', 'normal', 'inline', '\u2009'], ['\u3000', 'normal', 'inline', '\u3000'],
  ['\n', 'normal', 'inline', ' '], ['\r', 'normal', 'inline', ' '], ['\n    ', 'normal', 'inline', ' '],
  ['\n    ', 'normal', 'block', ''], ['\n    ', 'normal', 'hidden', ''],
  [' a', 'normal', 'inline', ' a'], ['a ', 'normal', 'inline', 'a '], ['a\t', 'normal', 'inline', 'a\t'],
  ['a\n    ', 'normal', 'inline', 'a '], ['a\n    ', 'normal', 'block', 'a'], ['  a b  ', 'nowrap', 'inline', '  a b  '],
  ['a\nb', 'pre-wrap', 'inline', 'a\nb'], ['a  b', 'pre-wrap', 'inline', 'a  b'], ['a\tb', 'pre', 'inline', 'a\tb'],
  ['a  b', 'break-spaces', 'inline', 'a  b'],
  ['a  \n  b', 'pre-line', 'inline', 'a\nb'], ['a\t b', 'pre-line', 'inline', 'a b'], ['a\nb', 'pre-line', 'inline', 'a\nb'],
];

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
  await page.addInitScript(renderedTextScript);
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
      const norm = window.__praxisRenderedText;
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
          [...el.childNodes].filter(n => n.nodeType === 3).map(norm).filter(Boolean)]),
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
  await selfTest();
  const expected = values.base ? await collect(values.base, 'base', false) : JSON.parse(await readFile(fixture, 'utf8'));
  if (values.reference) await writeFile(fixture, JSON.stringify(expected, null, 2) + '\n');
  else {
    const actual = await collect(values.head, 'head', !!values.migrated);
    if (!values.scenario) assert.deepEqual(Object.keys(actual), Object.keys(expected));
    for (const [key, observation] of Object.entries(actual)) assert.deepEqual(observation, expected[key], key);
    console.log(Object.keys(actual).length, 'Watchdog scenarios passed');
  }
} finally { await browser.close(); }
