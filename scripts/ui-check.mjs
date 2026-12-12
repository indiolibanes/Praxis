// npm ci && npm install --no-save playwright-core@1.56.1 && npm run build
// PRAXIS_TEST_CHROMIUM=/path/to/chrome node scripts/ui-check.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

// A failing run must end quickly and never leave processes behind.
const deadlineMs = 240_000;
const deadline = setTimeout(() => {
  console.error('ui-check exceeded its ' + deadlineMs / 1000 + ' s deadline');
  process.exit(1);
}, deadlineMs);
const children = new Set();
process.on('exit', () => { for (const child of children) child.kill('SIGKILL'); });
const within = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))]).catch(() => {});
const timeLimit = (promise, ms, message) => Promise.race([promise,
  new Promise((resolve, reject) => setTimeout(() => reject(new Error(message)), ms))]);
async function describe(page) {
  try { return (await page.locator('body').innerText({ timeout: 2000 })).slice(-500); }
  catch (error) { return '(page text unavailable: ' + String(error.message).split('\n')[0] + ')'; }
}

// Every capture is taken at this instant, in this time zone and language, whatever machine runs the suite.
const fixedNow = '2026-06-15T15:00:00.000Z';
const output = 'dist/ui-baseline';
// Start from an empty directory so a stale file from an earlier run can never pass for a fresh capture.
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
// The exact captures this suite must produce at every width. Adding or dropping a view is a deliberate edit here.
const expected = [
  'overview', 'applications', 'submission', 'application', 'answers', 'duplicates', 'opportunities', 'opportunity',
  'handled', 'history', 'knowledge', 'documents', 'handoff', 'integrations', 'accounts',
  'praxis-tab-visao', 'praxis-tab-dados', 'praxis-tab-resumo', 'praxis-tab-experiencias', 'praxis-tab-formacao',
  'praxis-tab-cursos', 'praxis-tab-competencias', 'praxis-tab-preferencias',
  'radar', 'webmail', 'mail-account',
  'watch-overview', 'watch-subscriptions', 'watch-timeline', 'watch-inbox', 'watch-refunds', 'watch-settings',
];
const taken = new Set();
const sizes = {};
for (const name of (await readdir('web/praxis/dist/assets')).sort()) {
  if (!/\.(m?js|css)$/.test(name)) continue;
  const file = await readFile('web/praxis/dist/assets/' + name);
  sizes[name] = { bytes: file.length, gzip: gzipSync(file).length };
}
// A build that silently loses an entry point must fail here, not in production.
for (const name of ['praxis.js', 'praxis.css', 'standalone.js', 'mail.js', 'watchdog.js', 'radar.js', 'radar-pdf.mjs']) {
  assert.ok(sizes[name]?.bytes > 0, 'Missing or empty bundle: ' + name);
}
assert.ok(Object.keys(sizes).some(name => /^radar-[A-Z0-9]+\.js$/.test(name)), 'Missing hashed radar chunk');
console.table(sizes);
await writeFile(output + '/bundles.json', JSON.stringify(sizes, null, 2));

// The browser itself must not reach out either: no component updates, sync or background traffic.
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome',
  args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', '--no-default-browser-check'] });
async function suite(width, name, check) {
  // A fresh database per group keeps traffic below the real per-identity quota.
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/ui-preview.mjs',
    '--exit-with-parent', ...(name === 'member' ? ['--member'] : [])],
    { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PRAXIS_PREVIEW_NOW: fixedNow } });
  children.add(child);
  const lines = createInterface({ input: child.stdout });
  // Listen before the first await: the preview can print its address before the page exists,
  // and a line emitted while nothing listens is lost for good.
  const listening = once(lines, 'line');
  const exited = once(child, 'exit').then(() => { throw new Error('Preview exited before listening'); });
  exited.catch(() => {});
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'pt-BR',
    timezoneId: 'America/Campo_Grande', reducedMotion: 'reduce' });
  page.setDefaultTimeout(7000);
  await page.clock.setFixedTime(new Date(fixedNow));
  const errors = [];
  try {
    const [origin] = await timeLimit(Promise.race([listening, exited]), 15_000, 'Preview did not report its address');
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push('External request: ' + route.request().url());
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => {
      if (['error', 'warning'].includes(msg.type())) errors.push(msg.text());
    });
    page.on('response', response => {
      if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
    });
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation',
      event => console.error('CSP violation: ' + event.violatedDirective)));
    async function visit(path, text) {
      console.log(width, path);
      const response = await page.goto(origin + path);
      assert.equal(response.status(), 200);
      const policy = response.headers()['content-security-policy'] || '';
      for (const rule of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "object-src 'none'"]) {
        assert.ok(policy.split(';').map(value => value.trim()).includes(rule), policy);
      }
      if (text) await page.locator('[data-praxis-results]').getByText(text).first().waitFor();
    }
    // A capture must show a finished page: no requests in flight and a page height that stopped changing.
    async function settle() {
      await page.waitForLoadState('networkidle');
      let previous = -1;
      let steady = 0;
      for (let attempt = 0; attempt < 50 && steady < 3; attempt++) {
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        steady = height === previous ? steady + 1 : 0;
        previous = height;
        await page.waitForTimeout(100);
      }
      assert.ok(steady >= 3, 'the page height kept changing');
    }
    async function shot(label) {
      await page.locator('[data-praxis-actions]').waitFor({ state: 'hidden' });
      await settle();
      await page.evaluate(() => document.fonts.ready);
      // Sticky bars are positioned from the scroll offset, which would make captures differ between runs.
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.ok(expected.includes(label), 'Unexpected capture name: ' + label);
      assert.ok(!taken.has(width + '-' + label), 'Capture taken twice: ' + label);
      taken.add(width + '-' + label);
      await page.screenshot({ path: output + '/' + width + '-' + label + '.png', fullPage: true, animations: 'disabled' });
      assert.deepEqual(errors, [], label + ': ' + errors.join('\n'));
    }
    await check(page, visit, shot);
    // Failures that arrive after the last assertion still count.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(250);
    assert.deepEqual(errors, [], name + ' ' + width + ' (after the last capture): ' + errors.join('\n'));
  } catch (error) {
    console.error(name, width, errors, await describe(page));
    throw error;
  } finally {
    child.kill('SIGKILL');
    children.delete(child);
    await within(page.unrouteAll({ behavior: 'ignoreErrors' }).then(() => page.close()), 5000);
  }
}

let failed = true;
try {
  for (const width of [390, 1200]) {
    await suite(width, 'career', async (page, visit, shot) => {
      await visit('/', 'Orion Test');
      await shot('overview');
      const menu = page.locator('[data-career-menu] summary');
      await menu.click();
      await page.keyboard.press('Escape');
      assert.equal(await menu.evaluate(el => !el.parentElement.open && document.activeElement === el), true);
      await visit('/?view=applications', 'Orion Test');
      await shot('applications');
      await page.getByText('Registrar candidatura enviada').click();
      await page.locator('[data-praxis-submission]').waitFor();
      await shot('submission');
      await visit(await page.locator('a[href*="&app="]').first().evaluate(a => a.pathname + a.search), 'Editar respostas');
      await shot('application');
      await page.getByText('Editar respostas').click();
      await page.getByLabel('Pergunta', { exact: true }).waitFor();
      await shot('answers');
      await page.getByText('Mesclar duplicatas').click();
      await page.getByText('Nenhuma possível duplicata encontrada.').waitFor();
      await shot('duplicates');
      await visit('/?view=opportunities', 'Luna Test');
      await shot('opportunities');
      await visit(await page.locator('a[href*="&opportunity="]').first().evaluate(a => a.pathname + a.search), 'Última verificação');
      await shot('opportunity');
      await visit('/?view=opportunities&history=1', 'Ocultar oportunidades tratadas');
      await shot('handled');
      for (const [view, marker] of Object.entries({
        history: '001 · Analista', knowledge: 'Nenhuma entrada encontrada', documents: 'Abrir candidaturas',
        handoff: 'Tudo acontece neste aparelho', integrations: 'Diagnóstico da Praxis', accounts: 'Meu perfil',
      })) {
        await visit('/?view=' + view, marker);
        await shot(view);
      }
    });
    await suite(width, 'resume', async (page, visit, shot) => {
      await visit('/?view=resume', 'Currículo completo');
      const tabs = page.getByRole('tab');
      assert.equal(await tabs.count(), 8);
      for (const tab of await tabs.all()) {
        await tab.click();
        assert.equal(await tab.getAttribute('aria-selected'), 'true');
        assert.ok((await page.getByRole('tabpanel').innerText()).trim());
        await shot(await tab.getAttribute('id'));
      }
    });
    await suite(width, 'member', async (page, visit, shot) => {
      await visit('/?view=radar', 'Onde buscar');
      await shot('radar');
    });
    await suite(width, 'mail', async (page, visit, shot) => {
      await visit('/?view=mail', 'Conecte sua primeira conta');
      assert.equal(new URL(page.url()).pathname, '/webmail');
      await shot('webmail');
      await page.getByText('Adicionar conta', { exact: true }).click();
      await page.getByRole('dialog').waitFor();
      await shot('mail-account');
    });
    await suite(width, 'watchdog', async (page, visit, shot) => {
      await visit('/subscriptions', 'Equivalente mensal');
      for (const tab of ['overview','subscriptions','timeline','inbox','refunds','settings']) {
        const link = page.locator('.watch-tabs [data-watch-view="' + tab + '"]');
        await link.click();
        assert.equal(await link.getAttribute('aria-current'), 'page');
        const panel = page.locator('[data-watch-panel][aria-busy="false"]');
        assert.ok((await panel.innerText()).trim());
        await shot('watch-' + tab);
      }
    });
  }
  // Every expected capture exists, and nothing else is in the output directory.
  const wanted = [...[390, 1200].flatMap(width => expected.map(label => width + '-' + label + '.png')), 'bundles.json'].sort();
  assert.deepEqual((await readdir(output)).sort(), wanted, 'The output directory does not match the expected captures');
  failed = false;
} catch (error) {
  console.error(error);
} finally {
  clearTimeout(deadline);
  await within(browser.close(), 10_000);
}
// Leave explicitly: a browser that is slow to close must not keep a failed run alive.
process.exit(failed ? 1 : 0);
