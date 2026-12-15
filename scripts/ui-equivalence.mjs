// Build the target checkout first. Run from its root, passing a fresh output directory.
// PRAXIS_TEST_CHROMIUM=/path/to/chrome node scripts/ui-equivalence.mjs /tmp/praxis-before
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright-core';

import { observeShell, shellState, verifyData, verifyInstall, verifyRoute, verifySessionAndOrder, verifyWatchdogGate } from './ui-shell-check.mjs';

const verify = process.argv.includes('--verify');
const output = process.argv[2] || 'dist/equivalence';
const fixed = '2026-06-15T15:00:00Z';
const views = ['applications','opportunities','history','knowledge','documents','handoff','limits','integrations','accounts','resume','radar'];
const routes = {
  overview: '/', ...Object.fromEntries(views.map(name => [name, '/?view=' + name])),
  application: '/?view=applications&app=', opportunity: '/?view=opportunities&opportunity=',
  handled: '/?view=opportunities&history=1', mail: '/?view=mail', webmail: '/webmail',
  subscriptions: '/subscriptions', career: '/career/?view=history',
  ...Object.fromEntries(['subscriptions','timeline','inbox','refunds','settings'].map(tab => ['watch-' + tab, '/subscriptions?tab=' + tab])),
  ...Object.fromEntries(['dados','resumo','experiencias','formacao','cursos','competencias','preferencias'].map(section => ['resume-' + section, '/?view=resume&secao=' + section])),
};

async function preview(member, check) {
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs','--exit-with-parent', ...(member ? ['--member'] : [])],
    { stdio: ['pipe','pipe','inherit'], env: { ...process.env, PRAXIS_PREVIEW_NOW: fixed } });
  const lines = createInterface({ input: child.stdout });
  try {
    const [origin] = await Promise.race([once(lines, 'line'), once(child, 'exit').then(() => { throw new Error('Preview exited'); })]);
    await check(origin);
  } finally {
    lines.close();
    child.kill();
  }
}

const focus = () => {
  const node = document.activeElement;
  return [node.tagName, node.id, node.getAttribute('href'), node.getAttribute('name'), node.getAttribute('aria-label'),
    node === document.body ? '' : node.textContent.trim().slice(0, 70)];
};

async function keyboard(page) {
  const stops = [];
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press('Tab');
    stops.push(await page.evaluate(focus));
  }
  const menu = page.locator('[data-career-menu]');
  const summary = menu.locator('summary');
  const button = page.locator('[data-praxis-install] button');
  const install = { visible: await button.isVisible() };
  const keys = [];
  if (await summary.isVisible()) {
    await summary.focus();
    for (const key of ['Enter','Tab','Escape','Space']) {
      await page.keyboard.press(key);
      keys.push([key, await menu.evaluate(node => node.open), await page.evaluate(focus)]);
    }
    if (install.visible) await button.focus();
    else await summary.press('Escape');
    keys.push(['leave', await menu.evaluate(node => node.open)]);
  }
  if (install.visible) {
    await button.press('Enter');
    install.help = await page.locator('#praxis-install-help').innerText();
  }
  return { stops, keys, install };
}

async function record(browser, name, path) {
  await preview(name === 'radar', async origin => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, locale: 'pt-BR',
      timezoneId: 'America/Campo_Grande', reducedMotion: 'reduce' });
    try {
      page.setDefaultTimeout(10000);
      if (verify) await page.addInitScript(observeShell, 'normal');
      await page.clock.install({ time: new Date(fixed) });
      const assets = [], requests = [], errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (['error','warning'].includes(m.type())) errors.push(m.text()); });
      page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
      await page.route('**/*', route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin) { errors.push('external request'); return route.abort(); }
        const list = url.pathname.startsWith('/assets/') ? assets : requests;
        list.push(req.method() + ' ' + url.pathname + url.search);
        return route.continue();
      });
      if (path.endsWith('=')) {
        const endpoint = name === 'application' ? 'praxis/v1/applications' : 'praxis-opportunities/v1/opportunities';
        const data = await (await page.request.get(origin + '/api/' + endpoint)).json();
        path += encodeURIComponent(data.items[0].id);
      }
      await page.goto(origin + path, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      if (verify && path.startsWith('/subscriptions')) {
        assert.equal(await page.locator('.watch-tabs [aria-current="page"]').getAttribute('data-watch-view'),
          new URL(origin + path).searchParams.get('tab') ?? 'overview');
        assert.equal(await page.locator('.watch-panel').getAttribute('aria-busy'), 'false');
      }
      if (verify && ['webmail', 'mail'].includes(name)) {
        assert.equal(new URL(page.url()).pathname, '/webmail');
        assert.equal(await page.locator('.mail-empty').count(), 1);
      }
      const raw = await page.locator('html').evaluate(el => el.outerHTML);
      const aria = await page.locator('body').ariaSnapshot();
      const before = verify && await page.evaluate(shellState);
      const controls = await keyboard(page);
      if (verify) await verifyRoute(page, name, controls, assets, requests, before);
      assert.deepEqual(errors, [], name + ' errors: ' + errors.join(', '));
      const ids = new Map();
      const normalized = JSON.stringify({ raw, aria, requests, assets, controls }, null, 2)
        .replace(/chips-[a-z0-9]{8}\b|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, id => {
          if (!ids.has(id)) ids.set(id, 'uuid-' + ids.size);
          return ids.get(id);
        });
      await writeFile(output + '/' + name + '.json', normalized + '\n');
    } finally { await page.close(); }
  });
}

await mkdir(output);
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
try {
  const pending = Object.entries(routes);
  while (pending.length) await Promise.all(pending.splice(0, 2).map(([name,path]) => record(browser,name,path)));
  if (verify) await preview(true, origin => verifyInstall(browser, origin));
  if (verify) await preview(false, origin => verifyData(browser, origin));
  if (verify) await preview(false, origin => verifySessionAndOrder(browser, origin));
  if (verify) await preview(false, origin => verifyWatchdogGate(browser, origin));
  console.log(Object.keys(routes).length, 'route dumps');
} finally { await browser.close(); }
