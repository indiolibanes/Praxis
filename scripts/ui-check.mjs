// npm ci && npm install --no-save playwright-core@1.56.1 && npm run build
// PRAXIS_TEST_CHROMIUM=/path/to/chrome node scripts/ui-check.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

// A failing run must end quickly and never leave processes behind.
// About 75 s on a developer machine; the margin allows for a slower runner.
const deadlineMs = 420_000;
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
// The exact captures this suite must produce at every width, with what each one must show: its headings
// (accessible heading names) and the key actions a person needs there. Adding or dropping a view is a deliberate edit here.
const resumeTab = (...headings) => ({ headings: ['Currículo', ...headings], actions: [] });
const watch = (...headings) => ({ headings: ['Controle de assinaturas', ...headings], actions: [['button', 'Nova assinatura']] });
const screens = {
  'overview': { headings: ['Candidaturas recentes'], actions: [['link', 'Ver todas as candidaturas'], ['link', 'Abrir com o Gemini']] },
  'applications': { headings: ['Candidaturas'], actions: [['button', 'Registrar candidatura enviada'], ['button', 'Criar rascunho']] },
  'applications-filtered': { headings: ['Candidaturas'], actions: [['button', 'Registrar candidatura enviada']] },
  'submission': { headings: ['Candidaturas'], actions: [] },
  'application': { headings: ['Revisor', 'Perguntas e respostas', 'Histórico'], actions: [
    ['link', 'Baixar Markdown para o Obsidian'], ['link', 'Consultar histórico'], ['link', '← Candidaturas'],
    ['button', 'Editar respostas'], ['button', 'Mesclar duplicatas']] },
  'answers': { headings: ['Revisor', 'Perguntas e respostas'], actions: [] },
  'duplicates': { headings: ['Revisor', 'Perguntas e respostas'], actions: [] },
  'opportunities': { headings: ['Oportunidades'], actions: [['button', 'Recarregar vagas'], ['link', 'Mostrar oportunidades tratadas']] },
  'opportunities-search': { headings: ['Oportunidades'], actions: [['button', 'Limpar filtros']] },
  'opportunity': { headings: ['Eletricista', 'Fontes', 'Gerenciar oportunidade', 'Histórico'], actions: [] },
  'handled': { headings: ['Oportunidades'], actions: [['link', 'Ocultar oportunidades tratadas']] },
  'history': { headings: ['Histórico de candidaturas'], actions: [] },
  'knowledge': { headings: ['Banco de respostas'], actions: [] },
  'documents': { headings: ['Documentos', 'O que vem por aí'], actions: [['link', 'Abrir candidaturas']] },
  'handoff': { headings: ['Abrir com o Gemini'], actions: [] },
  'limits': { headings: ['Laboratório de limites'], actions: [['button', 'Salvar']] },
  'integrations': { headings: ['Integrações'], actions: [['link', 'Diagnóstico da Praxis']] },
  'accounts': { headings: ['Minha conta', 'Meu perfil', 'Convidar alguém'], actions: [['button', 'Salvar foto']] },
  'praxis-tab-visao': resumeTab('Linha do tempo', 'Mapa de competências'),
  'praxis-tab-dados': resumeTab('Meu perfil'),
  'praxis-tab-resumo': resumeTab(),
  'praxis-tab-experiencias': resumeTab(),
  'praxis-tab-formacao': resumeTab(),
  'praxis-tab-cursos': resumeTab(),
  'praxis-tab-competencias': resumeTab('Competências', 'Idiomas'),
  'praxis-tab-preferencias': resumeTab(),
  'radar': { headings: ['Radar Pessoal', 'Minha busca'], actions: [] },
  'radar-resume': { headings: ['Radar Pessoal', 'Currículo'], actions: [['button', 'Usar sugestões'], ['button', 'Remover currículo']] },
  'webmail': { headings: ['Correio', 'Conecte sua primeira conta'], actions: [['button', 'Adicionar conta']] },
  'mail-account': { headings: ['Correio', 'Adicionar conta'], actions: [] },
  'watch-overview': watch('Próximos eventos', 'Cobranças previstas'),
  'watch-subscriptions': watch('Sample Cloud'),
  'watch-timeline': watch('Eventos do dia'),
  'watch-inbox': watch('Correio financeiro'),
  'watch-refunds': watch('Reembolsos'),
  'watch-settings': watch('Configurações'),
};
const expected = Object.keys(screens);
const taken = new Set();
// A one-page PDF with a single line of text, built by hand so the suite needs no file and no library.
function samplePdf(text) {
  const stream = 'BT /F1 12 Tf 72 720 Td (' + text + ') Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => { const at = pdf.length; pdf += (index + 1) + ' 0 obj\n' + body + '\nendobj\n'; return at; });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(at => String(at).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(pdf + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
}
const builtAssets = (await readdir('web/praxis/dist/assets')).sort();
assert.equal(JSON.parse(await readFile("web/praxis/dist/assets/radar.webmanifest", "utf8")).id, "/personal-radar");
for (const entry of ["praxis", "mail", "radar", "watchdog"]) assert.ok(!builtAssets.includes(entry + ".js"), "Retired entry: " + entry);
// What the built pages point to. Anything else in the report is loaded later (a lazy chunk or a worker).
const referenced = new Set();
for (const page of ['index.html', 'subscriptions.html', 'webmail.html', '404.html']) {
  const html = await readFile('web/praxis/dist/' + page, 'utf8');
  for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)/g)) referenced.add(match[1]);
}
// A module that a page's entry imports statically is requested only after the entry has arrived and been parsed: one
// more network round trip before the page can run. Every such dependency must be preloaded by the same page, so that
// splitting the build never delays a route (audit finding S4-01). Dynamic imports are lazy on purpose and are not listed.
for (const page of ['index.html', 'subscriptions.html', 'webmail.html', '404.html']) {
  const html = await readFile('web/praxis/dist/' + page, 'utf8');
  const preloaded = new Set([...html.matchAll(/<link rel="modulepreload" href="(\/assets\/[^"?#]+)"/g)].map(match => match[1]));
  const pending = [...html.matchAll(/<script type="module" src="(\/assets\/[^"?#]+)"/g)].map(match => match[1]);
  for (const seen = new Set(); pending.length;) {
    const entry = pending.pop();
    if (seen.has(entry)) continue;
    seen.add(entry);
    const code = await readFile('web/praxis/dist' + entry, 'utf8');
    for (const [, name] of code.matchAll(/(?:\bfrom|\bimport)\s*"\.\/([^"]+\.m?js)"/g)) {
      assert.ok(preloaded.has('/assets/' + name), page + ': ' + entry + ' imports /assets/' + name + ' without a modulepreload link');
      pending.push('/assets/' + name);
    }
  }
}
const sizes = {};
for (const name of builtAssets) {
  if (!/\.(m?js|css)$/.test(name)) continue;
  const file = await readFile('web/praxis/dist/assets/' + name);
  sizes[name] = { bytes: file.length, gzip: gzipSync(file).length };
}
// A build that silently loses an entry point must fail here, not in production.
for (const name of ['praxis.css', 'standalone.js', 'standalone-runtime.js', 'applications.js', 'opportunities.js', 'handoff.js', 'limits.js', 'accounts.js', 'resume.js', 'webmail-view.js', 'subscriptions.js', 'personal-radar.js', 'radar-extract.js', 'radar-pdf.mjs']) {
  assert.ok(sizes[name]?.bytes > 0, 'Missing or empty bundle: ' + name);
}
assert.ok(Object.keys(sizes).some(name => /^radar-[A-Z0-9]+\.js$/.test(name)), 'Missing hashed radar chunk');
// Which groups of the suite actually requested each built file. Filled while the browser runs.
const requestedBy = new Map();

// The browser itself must not reach out either: no component updates, sync or background traffic.
// Traffic the browser starts on its own (not by a page) cannot be seen by the page routes. In this sandbox the proxy
// logged a few attempts to accounts.google.com per run and refused them (audit limitation L-03); a refusing browser proxy
// was tried and abandoned because this Chromium build also sent loopback traffic through it.
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome',
  args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', '--no-default-browser-check'] });
// The production policy and response headers, written out in full. A deliberate change to any of them is an edit here,
// reviewed on purpose; a drift anywhere (a wider connect-src, a lost frame-ancestors, a new unsafe source) fails the suite.
const policy = "default-src 'none'; manifest-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
  "base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";
// The mail reader may show remote images in messages; everything else stays identical.
const webmailPolicy = policy.replace("img-src 'self' data:", "img-src 'self' data: https:");
const securityHeaders = { 'cache-control': 'private, no-store', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow' };
function expectSecurity(header, pathname) {
  assert.equal(header('content-security-policy'), pathname === '/webmail' ? webmailPolicy : policy, pathname + ': content-security-policy');
  for (const [name, value] of Object.entries(securityHeaders)) assert.equal(header(name), value, pathname + ': ' + name);
}
// A fresh preview (and database) per group keeps traffic below the real per-identity quota.
function startPreview(args = []) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/ui-preview.mjs',
    '--exit-with-parent', ...args],
    { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PRAXIS_PREVIEW_NOW: fixedNow } });
  children.add(child);
  const lines = createInterface({ input: child.stdout });
  // Listen before the first await: the preview can print its address before anything else is ready,
  // and a line emitted while nothing listens is lost for good.
  const listening = once(lines, 'line');
  const exited = once(child, 'exit').then(() => { throw new Error('Preview exited before listening'); });
  exited.catch(() => {});
  return { child, listening, exited };
}
function stop(child) { child.kill('SIGKILL'); children.delete(child); }

// Every built file must be reachable through the real middleware and allowlist, not only the ones a page happens to load.
async function assetCheck() {
  const { child, listening, exited } = startPreview();
  try {
    const [origin] = await timeLimit(Promise.race([listening, exited]), 15_000, 'Preview did not report its address');
    const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
      '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
    const paths = builtAssets.map(name => '/assets/' + name);
    // Files the pages point to must be among the built ones.
    for (const path of referenced) assert.ok(paths.includes(path), 'Referenced but not built: ' + path);
    for (const path of [...paths, '/watchdog-sw.js']) {
      const response = await fetch(origin + path, { redirect: 'manual' });
      const body = Buffer.from(await response.arrayBuffer());
      assert.equal(response.status, 200, path);
      const expectedType = types[path.slice(path.lastIndexOf('.'))] ?? 'text/javascript';
      assert.ok((response.headers.get('content-type') || '').startsWith(expectedType), path + ' ' + response.headers.get('content-type'));
      expectSecurity(name => response.headers.get(name), path);
      assert.ok(body.length > 0, path + ' is empty');
      const onDisk = await readFile('web/praxis/dist' + path);
      assert.ok(body.equals(onDisk), path + ' differs from the built file');
    }
    // Anything that is not an allowed built file or a known page is refused by the middleware, with the same headers.
    for (const path of ['/nothing-here', '/index.html', '/404.html', '/assets/Praxis.JS', '/assets/%2e%2e/index.html', '/api/praxis/v1/nothing']) {
      const response = await fetch(origin + path, { redirect: 'manual' });
      assert.equal(response.status, 404, path);
      expectSecurity(name => response.headers.get(name), path);
    }
    // The JSON API carries the same headers as the pages.
    const api = await fetch(origin + '/api/praxis/v1/session');
    assert.equal(api.status, 200);
    expectSecurity(name => api.headers.get(name), '/api/praxis/v1/session');
    console.log('assets', paths.length + 1, 'files served by the middleware');
  } finally { stop(child); }
}
async function suite(width, name, check) {
  const { child, listening, exited } = startPreview(name === 'member' ? ['--member'] : []);
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'pt-BR',
    timezoneId: 'America/Campo_Grande', reducedMotion: 'reduce' });
  page.setDefaultTimeout(7000);
  // The browser clock starts at the fixed instant and keeps running, and its timers can be advanced on demand.
  await page.clock.install({ time: new Date(fixedNow) });
  const errors = [];
  try {
    const [origin] = await timeLimit(Promise.race([listening, exited]), 15_000, 'Preview did not report its address');
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push('External request: ' + route.request().url());
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    // Exact messages a group may knowingly tolerate, each with its reason at the place that allows it.
    const allowed = new Set();
    const allow = message => allowed.add(message);
    page.on('console', msg => {
      if (['error', 'warning'].includes(msg.type()) && !allowed.has(msg.text())) errors.push(msg.text());
    });
    page.on('response', response => {
      if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/assets/')) requestedBy.set(path.slice(8), new Set([...(requestedBy.get(path.slice(8)) ?? []), name]));
    });
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation',
      event => console.error('CSP violation: ' + event.violatedDirective)));
    function expectPage(response) {
      assert.equal(response.status(), 200);
      expectSecurity(name => response.headers()[name], new URL(response.url()).pathname);
    }
    async function visit(path, text) {
      console.log(width, path);
      expectPage(await page.goto(origin + path));
      if (text) await page.locator('[data-praxis-results]').getByText(text).first().waitFor();
    }
    // Reach a view the way a person does: click its link in the navigation (opening the menu group when it is closed).
    async function follow(href, text, pathname) {
      console.log(width, 'click', href);
      const nav = page.locator('nav[aria-label="Navegação da Praxis"]');
      // The account pill sits in the header, outside the navigation.
      const link = (href === '/?view=accounts' ? page : nav).locator('a[href="' + href + '"]').first();
      if (!(await link.isVisible())) await nav.locator('summary').first().click();
      const [response] = await Promise.all([page.waitForNavigation(), link.click()]);
      expectPage(response);
      assert.equal(new URL(page.url()).pathname, pathname);
      await page.locator('[data-praxis-results]').getByText(text).first().waitFor();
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
    // Structural health of the page as drawn: what a screen reader, a narrow phone or a keyboard would trip over.
    async function health() {
      return page.evaluate(() => {
        const found = [];
        const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
        if (document.documentElement.scrollWidth > window.innerWidth) found.push('horizontal overflow: ' + document.documentElement.scrollWidth + ' > ' + window.innerWidth);
        if (!document.documentElement.lang) found.push('missing html lang');
        if (!document.title.trim()) found.push('empty document title');
        const headings = [...document.querySelectorAll('h1')].filter(visible).length;
        if (headings !== 1) found.push('visible h1 count: ' + headings);
        const ids = new Map();
        for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) || 0) + 1);
        for (const [id, n] of ids) if (n > 1) found.push('duplicate id: ' + id);
        for (const img of document.querySelectorAll('img')) if (visible(img) && !img.hasAttribute('alt')) found.push('image without alt: ' + (img.getAttribute('src') || '').slice(-30));
        const named = el => {
          if (el.getAttribute('aria-label')?.trim()) return true;
          const by = el.getAttribute('aria-labelledby');
          if (by && by.split(/\s+/).some(id => document.getElementById(id)?.textContent.trim())) return true;
          if (el.labels && [...el.labels].some(label => label.textContent.trim())) return true;
          if (el.title?.trim()) return true;
          if (['button', 'submit', 'reset'].includes(el.type) && el.tagName === 'INPUT' && el.value) return true;
          return !!(el.textContent.trim() || el.querySelector('img[alt]:not([alt=""])'));
        };
        for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary')) {
          if (visible(el) && !named(el)) found.push('control without a name: ' + el.tagName.toLowerCase() + (el.type ? '[' + el.type + ']' : '') + ' ' + (el.className || el.id || '').toString().slice(0, 40));
        }
        return found;
      });
    }
    async function shot(label) {
      await page.locator('[data-praxis-actions]').waitFor({ state: 'hidden' });
      await settle();
      await page.evaluate(() => document.fonts.ready);
      // Sticky bars are positioned from the scroll offset, which would make captures differ between runs.
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.deepEqual(await health(), [], label + ': page health');
      const screen = screens[label];
      assert.ok(screen, 'No expectations for capture ' + label);
      // Say what is missing, not just that a wait ran out.
      const need = async (locator, what) => {
        try { await locator.first().waitFor({ state: 'visible', timeout: 4000 }); }
        catch { assert.fail(label + ' (' + width + ' px): missing ' + what); }
      };
      for (const name of ['Praxis', ...screen.headings]) await need(page.getByRole('heading', { name, exact: true }), 'heading "' + name + '"');
      for (const [role, name] of screen.actions) await need(page.getByRole(role, { name, exact: true }), role + ' "' + name + '"');
      await page.screenshot({ path: output + '/' + width + '-' + label + '.png', fullPage: true, animations: 'disabled' });
      assert.deepEqual(errors, [], label + ': ' + errors.join('\n'));
    }
    await check(page, visit, shot, follow, allow);
    // Failures that arrive after the last assertion still count.
    // A minute of page time passes at once, so a timer, a poll or a retry that fires later is exercised too.
    await page.clock.runFor(60_000);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(250);
    assert.deepEqual(errors, [], name + ' ' + width + ' (after the last capture): ' + errors.join('\n'));
  } catch (error) {
    console.error(name, width, errors, await describe(page));
    throw error;
  } finally {
    stop(child);
    await within(page.unrouteAll({ behavior: 'ignoreErrors' }).then(() => page.close()), 5000);
  }
}

let failed = true;
try {
  await assetCheck();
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
      // Four applications in different states: the list, the status filter and the search must all narrow it.
      const found = text => page.locator('.praxis-count', { hasText: text }).waitFor();
      const list = page.locator('.praxis-list');
      await found('4 candidaturas encontradas.');
      for (const company of ['Orion Test', 'Vega Test', 'Sirius Test', 'Lira Test']) await list.getByText(company).first().waitFor();
      await page.getByLabel('Situação').selectOption('interview');
      await found('1 candidatura encontrada.');
      await list.getByText('Vega Test').first().waitFor();
      assert.equal(await list.getByText('Orion Test').count(), 0);
      await shot('applications-filtered');
      await page.getByLabel('Situação').selectOption('');
      await page.getByLabel('Buscar').fill('sirius');
      await found('1 candidatura encontrada.');
      await list.getByText('Sirius Test').first().waitFor();
      await page.getByLabel('Buscar').fill('nada disso');
      await found('Nenhuma candidatura encontrada.');
      await page.getByLabel('Buscar').fill('');
      await found('4 candidaturas encontradas.');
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
      // Five opportunities, one already handled: the default list shows four, search and platform filters narrow it.
      const listed = text => page.locator('.praxis-count', { hasText: text }).waitFor();
      const cards = page.locator('.praxis-list');
      await listed('4 oportunidades encontradas.');
      assert.equal(await cards.getByText('Rhea Test').count(), 0);
      assert.deepEqual(await page.locator('.praxis-metric').evaluateAll(items => Object.fromEntries(items.map(item =>
        [item.querySelector('dt').textContent, item.querySelector('dd').textContent]))),
      { 'Última sincronização': '15/06/2026', 'Novas': '4', 'Abertas': '2', 'Alta relevância': '1' });
      await page.getByText('Busca e filtros').click();
      await page.getByLabel('Buscar').fill('aurora');
      await listed('1 oportunidade encontrada.');
      await cards.getByText('Aurora Test').first().waitFor();
      assert.equal(await cards.getByText('Luna Test').count(), 0);
      await shot('opportunities-search');
      await page.getByText('Limpar filtros').click();
      await listed('4 oportunidades encontradas.');
      await page.getByRole('button', { name: /Plataforma Beta/ }).click();
      await listed('2 oportunidades encontradas.');
      assert.equal(await cards.getByText('Luna Test').count(), 0);
      await page.getByRole('button', { name: /Todas/ }).click();
      await listed('4 oportunidades encontradas.');
      await page.getByLabel('Ordenar por').selectOption('company');
      assert.match(await cards.locator('> *').first().innerText(), /Aurora Test/);
      // The chosen order is kept for the next visit, so put it back before opening the first opportunity.
      await page.getByLabel('Ordenar por').selectOption('relevance');
      assert.match(await cards.locator('> *').first().innerText(), /Luna Test/);
      await visit(await page.locator('a[href*="&opportunity="]').first().evaluate(a => a.pathname + a.search), 'Última verificação');
      await shot('opportunity');
      await visit('/?view=opportunities&history=1', 'Ocultar oportunidades tratadas');
      await page.locator('.praxis-count', { hasText: '5 oportunidades encontradas.' }).waitFor();
      await page.locator('.praxis-list').getByText('Rhea Test').first().waitFor();
      await shot('handled');
      for (const [view, marker] of Object.entries({
        history: '001 · Analista', knowledge: 'Nenhuma entrada encontrada', documents: 'Abrir candidaturas',
        handoff: 'Tudo acontece neste aparelho', limits: 'Novo registro', integrations: 'Diagnóstico da Praxis', accounts: 'Meu perfil',
      })) {
        await visit('/?view=' + view, marker);
        await shot(view);
      }
    });
    // Own group, own database: the many page loads would otherwise hit the per-minute session quota.
    await suite(width, 'navigation', async (page, visit, shot, follow) => {
      // Every navigation link leads to its own view; the pages that replace the career page come last.
      await visit('/?view=history', '001 · Analista');
      await follow('/', 'Orion Test', '/');
      assert.equal(await page.locator('nav[aria-label="Navegação da Praxis"] a[href="/"]').getAttribute('aria-current'), 'page');
      for (const [href, text, pathname] of [
        ['/?view=applications', 'Orion Test', '/'], ['/?view=opportunities', 'Luna Test', '/'],
        ['/?view=resume', 'Currículo completo', '/'], ['/?view=history', '001 · Analista', '/'],
        ['/?view=knowledge', 'Nenhuma entrada encontrada', '/'], ['/?view=documents', 'Abrir candidaturas', '/'],
        ['/?view=handoff', 'Tudo acontece neste aparelho', '/'], ['/?view=integrations', 'Diagnóstico da Praxis', '/'],
        ['/?view=limits', 'Novo registro', '/'],
        ['/?view=accounts', 'Meu perfil', '/'],
        ['/subscriptions', 'Equivalente mensal', '/subscriptions'], ['/webmail', 'Conecte sua primeira conta', '/webmail'],
      ]) {
        await visit('/', 'Orion Test');
        await follow(href, text, pathname);
        if (href === '/?view=limits') {
          assert.equal(await page.locator('[data-career-menu] a[href="/?view=limits"]').count(), 0);
          await page.locator('[data-career-menu] summary').click();
        }
        if (pathname === '/' && href.includes('view=') && href !== '/?view=accounts') {
          assert.equal(await page.locator('nav[aria-label="Navegação da Praxis"] a[href="' + href + '"]').first().getAttribute('aria-current'), 'page', href);
        }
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
    await suite(width, 'member', async (page, visit, shot, follow, allow) => {
      // A member reaches the Radar from the navigation, not only by its address.
      await visit('/?view=handoff', 'Tudo acontece neste aparelho');
      await follow('/?view=radar', 'Onde buscar', '/');
      assert.equal(await page.locator('nav[aria-label="Navegação da Praxis"] a[href="/?view=radar"]').getAttribute('aria-current'), 'page');
      await visit('/?view=radar', 'Onde buscar');
      await shot('radar');
      const skills = page.getByLabel('Competências para priorizar, separadas por vírgula');
      const saveSearch = async revision => {
        const [response] = await Promise.all([
          page.waitForResponse(response => new URL(response.url()).pathname === '/api/praxis-radar/v1/profile'
            && response.request().method() === 'PUT'),
          page.getByRole('button', { name: 'Salvar busca e alertas' }).click(),
        ]);
        assert.equal(response.status(), 200, 'Save Radar search');
        const { profile } = await response.json();
        assert.equal(profile.revision, revision);
        assert.deepEqual(profile.states, ['MS', 'SP']);
        await page.getByText('Busca salva. Resumo diário pausado.').waitFor();
      };
      await saveSearch(1);

      // Store the PDF through the production-mode middleware, then extract skills in the browser.
      // The sample PDF uses a standard font that is not embedded, and the PDF library then logs this warning while it still
      // extracts the text (audit finding PE-02, an existing behaviour of the Radar page, not changed in stage 1).
      allow('Warning: UnknownErrorException: Ensure that the `standardFontDataUrl` API parameter is provided.');
      const pdf = samplePdf('Manutencao industrial, NR-10 e instalacoes eletricas');
      const downloadLink = page.getByRole('link', { name: 'Baixar curriculo-teste.pdf' });
      await page.getByLabel('PDF ou DOCX, até 5 MB').setInputFiles({ name: 'curriculo-teste.pdf', mimeType: 'application/pdf',
        buffer: pdf });
      await page.getByRole('button', { name: 'Salvar currículo' }).click();
      await page.getByText('Encontramos no currículo: NR-10, Manutenção industrial, Instalações elétricas.').waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Usar sugestões' }).click();
      const suggested = 'NR-10, Manutenção industrial, Instalações elétricas';
      assert.equal(await skills.inputValue(), suggested);
      await shot('radar-resume');
      await saveSearch(2);

      await visit('/?view=radar', 'Onde buscar');
      assert.equal(await skills.inputValue(), suggested);
      const [download] = await Promise.all([page.waitForEvent('download'), downloadLink.click()]);
      assert.equal(download.suggestedFilename(), 'curriculo-teste.pdf');
      assert.deepEqual(await readFile(await download.path()), pdf);
      await page.getByRole('button', { name: 'Remover currículo' }).click();
      await page.getByText('Currículo removido.').waitFor();
      await visit('/?view=radar', 'Onde buscar');
      assert.equal(await downloadLink.count(), 0);
      assert.equal(await skills.inputValue(), suggested);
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
      const content = { overview: 'R$ 98,90', subscriptions: 'Sample Cloud', timeline: 'Example Notes',
        inbox: 'Correio financeiro', refunds: 'Aguardando resposta', settings: 'Configurações' };
      for (const tab of ['overview','subscriptions','timeline','inbox','refunds','settings']) {
        const link = page.locator('.watch-tabs [data-watch-view="' + tab + '"]');
        await link.click();
        assert.equal(await link.getAttribute('aria-current'), 'page');
        const panel = page.locator('[data-watch-panel][aria-busy="false"]');
        assert.ok((await panel.innerText()).trim());
        await panel.getByText(content[tab]).first().waitFor();
        await shot('watch-' + tab);
        if (tab === 'subscriptions') {
          // Three subscriptions: search narrows the cards and says so.
          const count = page.locator('[data-watch-count]');
          const search = page.getByLabel('Buscar assinaturas');
          assert.equal((await count.innerText()).trim(), '3 de 3 assinaturas');
          await search.fill('cloud');
          await page.locator('[data-watch-count]', { hasText: '1 de 3 assinaturas' }).waitFor();
          assert.equal(await page.locator('[data-watch-subscriptions] .watch-card').count(), 1);
          await search.fill('nada disso');
          await page.getByText('Nenhuma assinatura encontrada para esta busca.').waitFor();
          await search.fill('');
          await page.locator('[data-watch-count]', { hasText: '3 de 3 assinaturas' }).waitFor();
        }
      }
    });
  }
  // The report is comparable between builds: content hashes become a placeholder, and each entry says how it was loaded.
  const bundles = Object.entries(sizes).map(([file, size]) => ({
    file: file.replace(/-[A-Z0-9]{8}(\.m?js)$/, '-[hash]$1'),
    loading: referenced.has('/assets/' + file) ? 'html' : requestedBy.has(file) ? 'dynamic' : 'not requested by this suite',
    requestedBy: [...(requestedBy.get(file) ?? [])].sort(),
    ...size,
  })).sort((a, b) => a.file.localeCompare(b.file) || b.bytes - a.bytes);
  console.table(bundles.map(({ requestedBy: groups, ...rest }) => ({ ...rest, groups: groups.join(',') })));
  await writeFile(output + '/bundles.json', JSON.stringify(bundles, null, 2) + '\n');
  // Every expected capture exists, and nothing else is in the output directory.
  const shots = [390, 1200].flatMap(width => expected.map(label => width + '-' + label + '.png'));
  const wanted = [...shots, 'bundles.json', 'manifest.json'].sort();
  assert.ok(!requestedBy.has('mail.js'), 'Legacy Webmail loaded');
  assert.deepEqual([...requestedBy.get('webmail-view.js')].sort(), ['mail', 'navigation']);
  assert.ok(!requestedBy.has('watchdog.js'), 'Legacy Watchdog loaded');
  assert.deepEqual([...requestedBy.get('subscriptions.js')].sort(), ['navigation', 'watchdog']);
  for (const file of Object.keys(sizes).filter(name => /^radar-.*\.m?js$/.test(name))) {
    assert.deepEqual([...(requestedBy.get(file) ?? [])], ['member'], file);
  }
  assert.ok(!requestedBy.has('radar.js'), 'Legacy Radar loaded');
  assert.deepEqual([...requestedBy.get('personal-radar.js')], ['member']);
  // The manifest records where and how this evidence was produced, and a fingerprint of every capture.
  const lock = JSON.parse(await readFile('node_modules/playwright-core/package.json', 'utf8'));
  const captures = {};
  for (const name of shots) {
    const bytes = await readFile(output + '/' + name);
    captures[name] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  await writeFile(output + '/manifest.json', JSON.stringify({
    environment: { node: process.version, platform: process.platform + ' ' + process.arch, browser: browser.version(),
      playwright: lock.version, fixedTime: fixedNow, locale: 'pt-BR', timezone: 'America/Campo_Grande', widths: [390, 1200] },
    captures,
  }, null, 2) + '\n');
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
