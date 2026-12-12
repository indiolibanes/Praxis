import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

import { buildPackage } from '../shared/praxis-handoff-core.mjs';
import { cases } from './ui-opportunities-cases.mjs';

const { values } = parseArgs({ options: {
  base: { type: 'string' },
  head: { type: 'string', default: '.' },
  output: { type: 'string', default: 'dist/opportunities-scenarios' },
  verify: { type: 'boolean' },
  migrated: { type: 'boolean' },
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
    // The legacy inline width becomes a stylesheet rule in React. Compare the rendered geometry.
    const fills = node.querySelectorAll('.praxis-match__fill');
    clone.querySelectorAll('.praxis-match__fill').forEach((fill, index) => {
      fill.removeAttribute('style');
      fill.removeAttribute('data-score');
      fill.dataset.renderedWidth = getComputedStyle(fills[index]).width;
    });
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

async function record(browser, origin, name, scenario, migrated) {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Campo_Grande',
    serviceWorkers: 'block', reducedMotion: name === 'entrance-motion' ? 'no-preference' : 'reduce',
  });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(clock));
  const requests = [], errors = [], checkpoints = [], assets = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    const path = locationOf(req.url());
    if (path.startsWith('/assets/')) assets.push(path);
    if (path.startsWith('/api/')) requests.push([req.method(), path, req.postData()]);
  });
  await page.context().route('**/*', route => route.request().url().startsWith(origin + '/')
    ? route.fallback() : route.abort());
  const snapshot = async () => {
    await page.waitForLoadState('networkidle');
    // Chrome moves focus off a control that became disabled at its next rendering update. Wait two frames so the
    // recorded focus never depends on whether that update has run yet (audit finding F-07).
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const state = await page.evaluate(stateOfDocument);
    const missing = await page.locator('.praxis-feedback:not([role=status]),.praxis-count:not([role=status])').allTextContents();
    for (const line of missing) assert.equal(line, 'O descarte é uma decisão pessoal, não uma rejeição pelo empregador.');
    // The static discard note keeps the legacy markup exactly: no live region is added (S4-03, audit finding S5-02).
    assert.equal(await page.locator('.praxis-feedback[role=status]', { hasText: 'O descarte é uma decisão pessoal' }).count(), 0);
    checkpoints.push([locationOf(page.url()), state]);
  };
  try {
    await scenario({ page, origin, snapshot, requests, browser });
    await snapshot();
    assert.deepEqual(errors, []);
    if (migrated) {
      assert.equal(await page.locator('.praxis-match__fill[style]').count(), 0);
      if (name === 'handoff') {
        const field = page.getByLabel('Arquivos (opcional)');
        await field.setInputFiles({ name: 'password=SYNTHETIC_FILENAME.txt', mimeType: 'text/plain', buffer: Buffer.from('fixture') });
        await page.getByRole('button', { name: 'Copiar e abrir o Gemini' }).click();
        const copied = await page.evaluate(() => window.calls.find(call => call[0] === 'copy')?.[2]);
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar .md' }).click()]);
        const text = await readFile(await download.path(), 'utf8');
        assert.equal(copied, text);
        assert.ok(text.includes('[REDACTED]'));
        assert.ok(!text.includes('SYNTHETIC_FILENAME'));
        // Redacting file names must not re-run the core over the assembled package: a key header in one file and a
        // footer in the next would swallow the heading and text between them (audit finding S5-01).
        const request = await page.getByLabel('O que você precisa').inputValue();
        const template = await page.locator('.praxis-handoff select').inputValue();
        const pieces = [['a-key.txt', 'start\n-----BEGIN RSA PRIVATE KEY-----\n'], ['b-end.txt', 'middle\n-----END RSA PRIVATE KEY-----\nrest\n']];
        await field.setInputFiles(pieces.map(([name, content]) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })));
        await page.getByRole('button', { name: 'Copiar e abrir o Gemini' }).click();
        const split = await page.evaluate(() => window.calls.filter(call => call[0] === 'copy').at(-1)?.[2]);
        assert.equal(split, buildPackage({ request, template, files: pieces.map(([name, text]) => ({ name, text })) }).text);
      }
      for (const path of ['praxis','integration']) assert.ok(!assets.includes('/assets/' + path + '.js'), path);
      const view = name === 'card-submission' ? 'opportunities' : new URL(page.url()).searchParams.get('view');
      assert.equal(assets.includes('/assets/applications.js'), name === 'card-submission');
      for (const chunk of ['opportunities','handoff']) {
        assert.equal(assets.includes('/assets/' + chunk + '.js'), view === chunk, chunk);
      }
    }
    return { observed: normalized({ requests, checkpoints, errors }), assets };
  } finally { await page.close(); }
}

async function collect(browser, checkout, label, migrated) {
  const result = {};
  for (const [name, scenario] of scenarios) {
    console.log(label, name);
    await withPreview(checkout, async origin => {
      result[name] = await record(browser, origin, name, scenario, migrated);
    });
    await writeFile(output + '/' + label + '.json', JSON.stringify(result, null, 2));
  }
  return result;
}
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
try {
  const base = values.base ? await collect(browser, values.base, 'base', false) : null;
  const head = await collect(browser, values.head, 'head', Boolean(values.migrated));
  if (base) {
    const differences = Object.keys(base).filter(name => {
      try { assert.deepEqual(head[name].observed, base[name].observed); return false; }
      catch { return true; }
    });
    await writeFile(output + '/comparison.json', JSON.stringify({ scenarios: scenarios.length, differences }, null, 2) + '\n');
    assert.deepEqual(differences, []);
  }
  console.log(scenarios.length + ' Opportunity browser scenarios' + (base ? ' matched both checkouts' : ' passed'));
} finally {
  await browser.close();
}
