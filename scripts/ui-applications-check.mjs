import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

import { cases } from './ui-applications-cases.mjs';

const { values } = parseArgs({ options: {
  base: { type: 'string' },
  head: { type: 'string', default: '.' },
  output: { type: 'string', default: 'dist/applications-scenarios' },
  verify: { type: 'boolean' },
  migrated: { type: 'boolean' },
  'base-migrated': { type: 'boolean' },
  // A base built after Stage 5 serves Opportunities from its own chunk (audit S6-R02).
  'base-opportunities': { type: 'boolean' },
  scenario: { type: 'string' },
} });
const scenarios = Object.entries(cases).filter(([name]) => !values.scenario || name === values.scenario);
assert.ok(scenarios.length, 'No matching scenario');
assert.ok(values.base || values.verify, 'Use --verify or supply --base <built checkout>');
const clock = '2026-06-15T15:00:00Z';
const output = resolve(values.output);
await mkdir(output, { recursive: true });

async function withPreview(checkout, run) {
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent'], {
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

const api = '/api/praxis/v1/';
const list = '/?view=applications';
const syntheticSession = {
  account: { email: 'writer@example.test' }, roles: { praxis: 'owner' }, readOnly: false,
};
function locationOf(url) {
  const { pathname, search, hash } = new URL(url);
  return pathname + search + hash;
}
function normalized(value) {
  const ids = new Map();
  return JSON.parse(JSON.stringify(value).replace(
    /chips-[a-z0-9]{8}\b|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi,
    id => {
      if (!ids.has(id)) ids.set(id, 'uuid-' + ids.size);
      return ids.get(id);
    },
  ));
}

function stateOfDocument() {
  const root = document.querySelector('[data-praxis-results]');
  function markup(node) {
    const clone = node.cloneNode(true);
    function sort(element) {
      const attributes = [...element.attributes].sort((a, b) => a.name.localeCompare(b.name, 'en'));
      for (const attr of attributes) element.removeAttribute(attr.name);
      for (const attr of attributes) element.setAttribute(attr.name, attr.value);
    }
    sort(clone);
    clone.querySelectorAll('*').forEach(sort);
    return clone.outerHTML;
  }
  const actions = document.querySelector('[data-praxis-actions]');
  const active = document.activeElement;
  return {
    title: document.title,
    message: document.querySelector('[data-praxis-message]').textContent,
    mode: document.querySelector('[data-praxis-mode]').textContent,
    actions: [!actions.hidden, actions.innerText],
    navigation: [...document.querySelectorAll('[data-praxis-nav] [aria-current]')]
      .map(el => [el.getAttribute('href'), el.getAttribute('aria-current')]),
    results: root.innerText,
    markup: markup(root),
    focus: [active.tagName, active.getAttribute('aria-label'), active.labels?.[0]?.textContent ?? active.textContent.slice(0, 120)],
    fields: [...root.querySelectorAll('input,select,textarea,button')].map(el => [
      el.tagName, el.type, el.value, el.disabled, el.checked, el.tagName === 'SELECT' ? el.selectedIndex : null,
    ]),
  };
}

async function record(browser, origin, name, scenario, migrated, opportunityEntry) {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Campo_Grande',
    serviceWorkers: 'block', reducedMotion: name === 'entrance-motion' ? 'no-preference' : 'reduce',
  });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(clock));
  const requests = [];
  const assets = [];
  const errors = [];
  const dialogs = [];
  const checkpoints = {};
  const responses = new Map();
  const deferred = [];
  let useRealSession = false;
  let acceptDialog = false;
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  const field = (label) => page.getByLabel(label, { exact: true });
  const waitText = (text) => page.getByText(text, { exact: true }).first().waitFor();
  const post = (tool) => requests.filter(item => item.body?.tool === 'praxis_' + tool)
    .map(item => item.body.arguments);

  page.on('request', request => {
    const path = locationOf(request.url());
    if (path.startsWith('/api/')) {
      requests.push({ method: request.method(), path, body: request.postDataJSON() });
    }
    if (path.startsWith('/assets/')) assets.push(path);
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => {
    dialogs.push([dialog.type(), dialog.message(), acceptDialog]);
    if (acceptDialog) await dialog.accept();
    else await dialog.dismiss();
  });
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (!path.startsWith(api)) return route.continue();
    const end = path.slice(api.length);
    const tool = request.postDataJSON()?.tool;
    const answer = responses.get(tool || request.method() + ' ' + end) ?? responses.get(end);
    const reply = answer ? await answer({ url, body: request.postDataJSON() })
      : end === 'session' && !useRealSession ? { json: syntheticSession } : undefined;
    if (!reply) return route.continue();
    if (reply.abort) return route.abort();
    return route.fulfill({
      status: reply.status ?? 200, contentType: reply.contentType ?? 'application/json',
      body: reply.body ?? JSON.stringify(reply.json),
    });
  });

  async function snapshot(label) {
    // On Applications routes every count and feedback line is a polite live region, as in the legacy view (audit S4-02).
    // The legacy opportunity view, migrated in stage 5, is outside this check.
    const silent = await page.evaluate(() => new URLSearchParams(location.search).get('view') !== 'applications' ? [] : [
      ...document.querySelectorAll('[data-praxis-results] .praxis-count, [data-praxis-results] .praxis-feedback')]
      .filter(element => element.getAttribute('role') !== 'status').map(element => element.className));
    assert.deepEqual(silent, [], label + ' live regions');
    const state = await page.evaluate(stateOfDocument);
    checkpoints[label] = { path: locationOf(page.url()), ...state };
  }
  try {
    await scenario({
      page, button, field, waitText, requests, dialogs, post, snapshot,
      origin, list, api,
      open: (path = list) => page.goto(origin + path),
      respond: (end, answer) => responses.set(end, typeof answer === 'function' ? answer : () => answer),
      defaults: () => { useRealSession = true; },
      confirm: (accepted) => { acceptDialog = accepted; },
      hold: () => {
        const gate = Promise.withResolvers();
        deferred.push(gate);
        return gate;
      },
    });
    await page.waitForLoadState('networkidle');
    await snapshot('final');
    assert.deepEqual(errors, [], name + ' page errors');
    const unity = assets.filter(path => path === '/assets/praxis.js');
    const apps = assets.filter(path => path === '/assets/applications.js');
    if (name === 'opportunities') {
      assert.equal(unity.length, opportunityEntry ? 0 : 2, 'The list and detail do not load the legacy entry after Stage 5');
      assert.equal(assets.filter(path => path === '/assets/opportunities.js').length, opportunityEntry ? 2 : 0);
      assert.equal(apps.length, 0);
    } else {
      const sessionCount = requests.filter(req => req.path === api + 'session').length;
      assert.equal(unity.length, migrated ? 0 : sessionCount, name + ' legacy entry');
      assert.equal(apps.length, migrated ? sessionCount : 0, name + ' application entry');
    }
  } catch (error) {
    throw new Error(name + ': ' + error.message, { cause: error });
  } finally {
    for (const gate of deferred) gate.resolve();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.close();
  }
  return { observed: normalized({ checkpoints, requests, dialogs, errors }), assets: [...new Set(assets)].sort() };
}

async function collect(browser, checkout, label, migrated, opportunityEntry) {
  const result = {};
  await withPreview(checkout, async origin => {
    for (const [name, scenario] of scenarios) {
      try {
        result[name] = await record(browser, origin, name, scenario, migrated, opportunityEntry);
      } catch (error) {
        await writeFile(output + '/' + label + '-failure.txt', error.stack + '\n' + error.cause?.stack + '\n');
        throw error;
      }
    }
  });
  await writeFile(output + '/' + label + '.json', JSON.stringify(result, null, 2) + '\n');
  return result;
}

const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
try {
  const base = values.base ? await collect(browser, values.base, 'base', Boolean(values['base-migrated']), Boolean(values['base-opportunities'])) : null;
  const head = await collect(browser, values.head, 'head', Boolean(values.migrated), true);
  if (base) {
    const differences = Object.keys(base).filter(name => {
      try { assert.deepEqual(head[name].observed, base[name].observed); return false; }
      catch { return true; }
    });
    await writeFile(output + '/comparison.json', JSON.stringify({ scenarios: scenarios.length, differences }, null, 2) + '\n');
    assert.deepEqual(differences, []);
  }
  console.log(scenarios.length + ' Applications browser scenarios' + (base ? ' matched both checkouts' : ' passed'));
} finally {
  await browser.close();
}
