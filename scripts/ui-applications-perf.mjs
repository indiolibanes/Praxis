import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright-core';

const [, , baseline, candidate, destination] = process.argv;
assert.ok(baseline && candidate && destination, 'Usage: node scripts/ui-applications-perf.mjs <built main> <built head> <fresh output>');
const output = resolve(destination);
await mkdir(output);
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });

async function preview(checkout) {
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent'], {
    cwd: resolve(checkout), env: { ...process.env, PRAXIS_PREVIEW_NOW: '2026-06-15T15:00:00Z' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout });
  try {
    const [origin] = await once(lines, 'line', { signal: AbortSignal.timeout(15_000) });
    const response = await fetch(origin + '/api/praxis/v1/applications');
    assert.equal(response.status, 200);
    const { items } = await response.json();
    const detail = '?view=applications&app=' + encodeURIComponent(items[0].id);
    return { origin, detail, close: () => child.kill() };
  } catch (error) {
    child.kill();
    throw error;
  } finally {
    lines.close();
  }
}

const routes = {
  applications: { path: '?view=applications', data: '.praxis-list .praxis-row' },
  detail: { path: 'detail', data: '.praxis-facts dd' },
  overview: { path: '', data: '.praxis-list .praxis-row' },
  opportunities: { path: '?view=opportunities', data: '.praxis-list article' },
};
async function load(preview, route, cpu) {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Campo_Grande',
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await cdp.send('Performance.enable');
    await page.addInitScript(dataSelector => {
      const observer = new MutationObserver(() => {
        const root = document.querySelector('[data-praxis-results]');
        if (!root) return;
        if (root.textContent.trim() && !performance.getEntriesByName('content-ready').length) {
          performance.mark('content-ready');
        }
        if (root.querySelector(dataSelector)?.textContent.trim()) {
          performance.mark('first-data');
          observer.disconnect();
        }
      });
      observer.observe(document, { subtree: true, childList: true, characterData: true });
    }, route.data);
    await page.goto(preview.origin + '/' + (route.path === 'detail' ? preview.detail : route.path), { waitUntil: 'networkidle' });
    const marks = await page.evaluate(() => Object.fromEntries(['content-ready', 'first-data']
      .map(name => [name, performance.getEntriesByName(name)[0]?.startTime])));
    assert.ok(Number.isFinite(marks['content-ready']) && Number.isFinite(marks['first-data']), route.path);
    const script = (await cdp.send('Performance.getMetrics')).metrics.find(metric => metric.name === 'ScriptDuration');
    assert.ok(script && script.value > 0);
    return { content: marks['content-ready'], firstData: marks['first-data'], script: script.value * 1000 };
  } finally {
    await context.close();
  }
}

function spread(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = q => {
    const i = (sorted.length - 1) * q;
    const lo = Math.floor(i);
    return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
  };
  return { median: at(0.5), p25: at(0.25), p75: at(0.75), min: sorted[0], max: sorted.at(-1) };
}

const raw = [];
const report = [];
const tree = {};
try {
  for (const [name, route] of Object.entries(routes)) for (const cpu of [1, 4]) {
    tree.base = await preview(baseline);
    tree.head = await preview(candidate);
    const pairs = [];
    for (let index = 0; index < 12; index++) {
      const order = index % 2 ? ['head', 'base'] : ['base', 'head'];
      const pair = { name, cpu, index, order };
      for (const label of order) pair[label] = await load(tree[label], route, cpu);
      pairs.push(pair);
      raw.push(pair);
    }
    const metrics = Object.fromEntries(['content', 'firstData', 'script'].map(key => [key, {
      base: spread(pairs.map(pair => pair.base[key])), head: spread(pairs.map(pair => pair.head[key])),
      pairedDifference: spread(pairs.map(pair => pair.head[key] - pair.base[key])),
    }]));
    report.push({ route: name, cpu, metrics });
    console.log(name, cpu + 'x', JSON.stringify(metrics));
    tree.base.close();
    tree.head.close();
    delete tree.base;
    delete tree.head;
  }
} finally {
  await writeFile(output + '/samples.json', JSON.stringify(raw, null, 2) + '\n');
  await writeFile(output + '/summary.json', JSON.stringify(report, null, 2) + '\n');
  tree.base?.close();
  tree.head?.close();
  await browser.close();
}
