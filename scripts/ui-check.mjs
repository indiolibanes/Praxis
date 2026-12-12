// npm ci && npm install --no-save playwright-core@1.56.1 && npm run build
// PRAXIS_TEST_CHROMIUM=/path/to/chrome node scripts/ui-check.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const output = 'dist/ui-baseline';
await mkdir(output, { recursive: true });
const sizes = {};
for (const name of (await readdir('web/praxis/dist/assets')).sort()) {
  if (!/\.(m?js|css)$/.test(name)) continue;
  const file = await readFile('web/praxis/dist/assets/' + name);
  sizes[name] = { bytes: file.length, gzip: gzipSync(file).length };
}
console.table(sizes);
await writeFile(output + '/bundles.json', JSON.stringify(sizes, null, 2));

const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
async function suite(width, name, check) {
  // A fresh database per group keeps traffic below the real per-identity quota.
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs', ...(name === 'member' ? ['--member'] : [])],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'pt-BR',
    timezoneId: 'America/Campo_Grande', reducedMotion: 'reduce' });
  page.setDefaultTimeout(7000);
  const errors = [];
  try {
    const [origin] = await Promise.race([once(lines, 'line'), once(child, 'exit').then(() => {
      throw new Error('Preview exited before listening');
    })]);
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
    async function shot(label) {
      await page.locator('[data-praxis-actions]').waitFor({ state: 'hidden' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: output + '/' + width + '-' + label + '.png', fullPage: true, animations: 'disabled' });
      assert.deepEqual(errors, [], label + ': ' + errors.join('\n'));
    }
    await check(page, visit, shot);
  } catch (error) {
    console.error(name, width, errors, (await page.locator('body').innerText()).slice(-500));
    throw error;
  } finally {
    child.kill();
    await page.close();
  }
}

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
} finally {
  await browser.close();
}
