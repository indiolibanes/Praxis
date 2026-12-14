// Stage 10 evidence collector only. No product, fixture or assertion is changed.
// Each route keeps the original 12x CPU 1, 12x CPU 4, 6x latency 150 protocol.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { writeFileSync, appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const [baselineArg, candidateArg, outputArg, mode, shardArg] = process.argv.slice(2);
assert.ok(baselineArg && candidateArg && outputArg);
assert.ok(mode === '--smoke' || mode === '--shard');
const smoke = mode === '--smoke';
const shard = smoke ? null : Number(shardArg);
assert.ok(smoke || Number.isInteger(shard) && shard >= 0 && shard < 6);
const trees = { base: resolve(baselineArg), head: resolve(candidateArg) };
const pins = {
  base: 'e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8',
  head: '5d825a20815d53efe4b7e376e06da149e03c40f66d6ad8d497e8e14fcf3f8d9e',
};
for (const tree of ['base', 'head']) {
  const git = (...args) => execFileSync('git', args, { cwd: trees[tree], encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), pins[tree]);
  assert.equal(git('status', '--porcelain'), '', tree + ' must be clean');
}
const output = resolve(outputArg);
assert.ok(!existsSync(output), 'Use a fresh output directory');
mkdirSync(output + '/frames', { recursive: true });
const fixed = '2026-06-15T15:00:00Z';
const spec = readFileSync(resolve(trees.head, 'scripts/ui-equivalence.mjs'), 'utf8');
const allRoutes = Function(spec.slice(spec.indexOf('const views ='), spec.indexOf('async function preview')) + 'return routes')();
assert.equal(Object.keys(allRoutes).length, 30);
const sortedNames = Object.keys(allRoutes).sort();
const names = smoke ? ['overview', 'webmail', 'watch-settings'] : sortedNames.slice(shard * 5, shard * 5 + 5);
assert.equal(names.length, smoke ? 3 : 5);
const rounds = smoke ? [0, 12, 24] : Array.from({ length: 30 }, (_, index) => index);
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM });
writeFileSync(output + '/environment.json', JSON.stringify({
  pins, evidenceHead: process.env.GITHUB_SHA ?? null, node: process.version,
  browser: browser.version(), playwright: '1.56.1', platform: process.platform,
  arch: process.arch, fixed, locale: 'pt-BR', timezone: 'America/Campo_Grande',
  widths: [1200, 390], smoke, shard, names, rounds,
  clock: 'Only Date constructor/call/now are fixed; native performance and timers are retained',
  collectorSha256: createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'),
}, null, 2) + '\n');

async function measure(tree, name, routePath, i) {
  const cpu = i >= 12 && i < 24 ? 4 : 1;
  const latency = i >= 24 ? 150 : 0;
  const proc = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent', ...(name === 'radar' ? ['--member'] : [])], {
    cwd: trees[tree], stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, PRAXIS_PREVIEW_NOW: fixed },
  });
  const lines = createInterface({ input: proc.stdout });
  let page;
  const errors = [], assets = [];
  try {
    const [origin] = await once(lines, 'line', { signal: AbortSignal.timeout(20000) });
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    let path = routePath;
    if (path.endsWith('=')) {
      const endpoint = name === 'application' ? 'praxis/v1/applications' : 'praxis-opportunities/v1/opportunities';
      const data = await (await fetch(origin + '/api/' + endpoint)).json();
      path += encodeURIComponent(data.items[0].id);
    }
    page = await browser.newPage({ locale: 'pt-BR', timezoneId: 'America/Campo_Grande',
      viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname); });
    await page.route('**/*', request => {
      const url = new URL(request.request().url());
      if (url.origin !== origin) { errors.push('external'); return request.abort(); }
      if (url.pathname.startsWith('/assets/')) assets.push(url.pathname);
      return request.continue();
    });
    // Playwright's clock installs fakePerformance, whose getEntries* always return [].
    // Pin only wall-clock Date; the original observer, mark and predicate stay native.
    await page.addInitScript(epoch => {
      const NativeDate = Date;
      const FixedDate = new Proxy(NativeDate, {
        construct(target, args, newTarget) {
          return Reflect.construct(target, args.length ? args : [epoch], newTarget === FixedDate ? target : newTarget);
        },
        apply() { return new NativeDate(epoch).toString(); },
        get(target, property, receiver) {
          return property === 'now' ? () => epoch : Reflect.get(target, property, receiver);
        },
      });
      globalThis.Date = FixedDate;
      window.csp = [];
      document.addEventListener('securitypolicyviolation', event => window.csp.push(event.effectiveDirective));
      performance.mark('s10-native-performance-control');
      const observer = new MutationObserver(() => {
        const root = document.querySelector('[data-praxis-results]');
        if (root?.textContent.trim()) { performance.mark('first-content'); observer.disconnect(); }
      });
      observer.observe(document, { subtree: true, childList: true, characterData: true });
    }, Date.parse(fixed));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    if (latency) {
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: -1, uploadThroughput: -1 });
    }
    await page.goto(origin + path, { waitUntil: 'networkidle' });
    assert.deepEqual(errors, [], 'No browser/network errors before collecting timing');
    const control = await page.evaluate(() => ({ now: Date.now(), date: +new Date(),
      marks: performance.getEntriesByName('s10-native-performance-control').length }));
    assert.deepEqual(control, { now: Date.parse(fixed), date: Date.parse(fixed), marks: 1 });
    await page.waitForFunction(() => performance.getEntriesByName('first-content').length > 0, null, { timeout: 10000 });
    await page.evaluate(() => document.fonts.ready);
    const metrics = await page.evaluate(() => ({
      first: performance.getEntriesByName('first-content')[0].startTime,
      js: performance.getEntriesByType('resource').filter(entry => /\.m?js$/.test(entry.name)).reduce((sum, entry) => sum + entry.decodedBodySize, 0),
      csp: window.csp,
    }));
    metrics.script = (await cdp.send('Performance.getMetrics')).metrics.find(metric => metric.name === 'ScriptDuration').value * 1000;
    assert.ok(Number.isFinite(metrics.first) && metrics.first > 0);
    assert.ok(Number.isFinite(metrics.script) && metrics.script > 0);
    assert.deepEqual(metrics.csp, []);
    assert.ok(assets.length > 0 && metrics.js > 0);
    assert.ok(assets.every(path => existsSync(resolve(trees[tree], 'web/praxis/dist' + path))));
    let timerControl = null;
    if (smoke) {
      timerControl = await page.evaluate(() => new Promise(resolve => {
        const start = performance.now();
        setTimeout(() => requestAnimationFrame(() => resolve({ elapsed: performance.now() - start,
          now: Date.now(), date: +new Date() })), 1);
      }));
      assert.ok(timerControl.elapsed > 0 && Number.isFinite(timerControl.elapsed));
      assert.equal(timerControl.now, Date.parse(fixed));
      assert.equal(timerControl.date, Date.parse(fixed));
    }
    const frames = {};
    for (const width of [1200, 390]) {
      if (width === 390) await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const bytes = await page.screenshot({ animations: 'disabled', fullPage: true });
      const hash = createHash('sha256').update(bytes).digest('hex');
      frames[width] = hash;
      if (!existsSync(output + '/frames/' + hash + '.png')) writeFileSync(output + '/frames/' + hash + '.png', bytes);
    }
    assert.deepEqual(errors, []);
    appendFileSync(output + '/probes.jsonl', JSON.stringify({ tree, name, i, cpu, latency, metrics, assets, frames, control, timerControl }) + '\n');
    console.log(JSON.stringify({ tree, name, i, cpu, latency, first: metrics.first, js: metrics.js, script: metrics.script }));
  } catch (error) {
    const diagnostic = page && await page.evaluate(() => ({ url: location.pathname + location.search,
      resultText: document.querySelector('[data-praxis-results]')?.textContent?.slice(0, 300),
      marks: performance.getEntriesByName('first-content').map(mark => mark.startTime),
      resources: performance.getEntriesByType('resource').length, now: Date.now() })).catch(() => null);
    appendFileSync(output + '/errors.jsonl', JSON.stringify({ name, i, tree, message: error.message, errors, diagnostic }) + '\n');
    throw error;
  } finally {
    await page?.close();
    lines.close();
    proc.kill();
  }
}

try {
  for (const i of rounds) {
    console.log('Round', i, 'routes', names.join(','));
    for (const name of names) for (const tree of i % 2 ? ['head', 'base'] : ['base', 'head']) {
      await measure(tree, name, allRoutes[name], i);
    }
  }
} finally {
  await browser.close();
}
const records = readFileSync(output + '/probes.jsonl', 'utf8').trim().split('\n');
assert.equal(records.length, names.length * rounds.length * 2);
assert.ok(!existsSync(output + '/errors.jsonl'));
