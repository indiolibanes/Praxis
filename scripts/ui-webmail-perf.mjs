import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright-core';

const [, , baseline, candidate, destination, only] = process.argv;
assert.ok(baseline && candidate && destination, 'Usage: node scripts/ui-webmail-perf.mjs <built main> <built head> <fresh output>');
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
    assert.ok(items.length);
    const opportunities = await fetch(origin + '/api/praxis-opportunities/v1/opportunities');
    assert.equal(opportunities.status, 200);
    const { items: feed } = await opportunities.json();
    const detail = '?view=opportunities&opportunity=' + encodeURIComponent(feed[0].id);
    return { origin, detail, close: () => child.kill() };
  } catch (error) {
    child.kill();
    throw error;
  } finally {
    lines.close();
  }
}

// Three mail states and the five migration controls.
const routes = {
  empty: { path:'webmail', data:'.mail-empty' },
  list: { path:'webmail', data:'.mail-row', seeded:true },
  reader: { path:'webmail', data:'.mail-message-title', seeded:true, open:true },
  resume: { path: '?view=resume', data: '.praxis-resume-hero .praxis-resume-name' },
  accounts: { path: '?view=accounts', data: '.praxis-account-card__name' },
  opportunities: { path: '?view=opportunities', data: '.praxis-list article' },
  applications: { path: '?view=applications', data: '.praxis-list .praxis-row' },
  // The owner preview is outside the Radar pilot, so legacy Radar renders its notice and the link back.
  radar: { path: '?view=radar', data: 'a[href="/"]' },
};
async function load(preview, route, cpu, latency) {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Campo_Grande',
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await cdp.send('Performance.enable');
    if (latency) {
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false, latency, downloadThroughput: -1, uploadThroughput: -1,
      });
    }
    const requests = [];
    const rateLimit = Promise.withResolvers();
    let limited = false;
    page.on('request', req => requests.push(new URL(req.url()).pathname));
    page.on('response', response => {
      if (response.status() === 429) {
        limited = true;
        rateLimit.resolve();
      }
    });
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
    if (route.seeded) {
      const item={uid:1,subject:'Letter',from:[{name:'Fixture',address:'a@example.test'}],to:[],attachments:[],text:'Body'};
      await page.route('**/api/praxis-mail/v2/**', r=>{
        const path=new URL(r.request().url()).pathname;
        const json=path.endsWith('/accounts')?{items:[{id:'a',label:'A',email:'a@example.test'}],limit:5}:
          path.endsWith('/folders')?{items:[{path:'INBOX'}]}:path.endsWith('/messages')?{items:[item],uidValidity:'1'}:item;
        return r.fulfill({json});
      });
    }
    await page.goto(preview.origin + '/' + (route.path === 'detail' ? preview.detail : route.path), { waitUntil: 'load' });
    if (route.open) await page.locator('.mail-row').click();
    if (!limited) await Promise.race([
      rateLimit.promise,
      page.waitForFunction(() => performance.getEntriesByName('first-data').length > 0, null, { polling: 50, timeout: 20000 }),
    ]);
    if (limited) return null;
    await page.waitForLoadState('networkidle');
    const assets = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter(entry => /\.m?js$/.test(new URL(entry.name).pathname))
      .map(entry => [new URL(entry.name).pathname, entry.decodedBodySize]));
    const marks = await page.evaluate(() => Object.fromEntries(['content-ready', 'first-data']
      .map(name => [name, performance.getEntriesByName(name)[0]?.startTime])));
    assert.ok(Number.isFinite(marks['content-ready']) && Number.isFinite(marks['first-data']), route.path);
    const script = (await cdp.send('Performance.getMetrics')).metrics.find(metric => metric.name === 'ScriptDuration');
    assert.ok(script && script.value > 0);
    return { content: marks['content-ready'], firstData: marks['first-data'], script: script.value * 1000, assets, requests };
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
const retries = [];
try {
  for (const [name, route] of Object.entries(routes).filter(([name]) => !only || only.split(',').includes(name))) for (const { cpu, latency, count } of [{ cpu: 1, latency: 0, count: 12 }, { cpu: 4, latency: 0, count: 12 }, { cpu: 1, latency: 150, count: 6 }]) {
    tree.base = await preview(baseline);
    tree.head = await preview(candidate);
    const pairs = [];
    for (let index = 0; index < count; index++) {
      const order = index % 2 ? ['head', 'base'] : ['base', 'head'];
      const pair = { name, cpu, latency, index, order };
      for (const label of order) {
        for (let retry = 0; retry < 3; retry++) {
          pair[label] = await load(tree[label], route, cpu, latency);
          if (pair[label]) break;
          retries.push({ name, cpu, latency, index, label });
          tree[label].close();
          tree[label] = await preview(label === 'base' ? baseline : candidate);
        }
        assert.ok(pair[label], 'Repeated preview rate limit');
      }
      pairs.push(pair);
      raw.push(pair);
    }
    const metrics = Object.fromEntries(['content', 'firstData', 'script'].map(key => [key, {
      base: spread(pairs.map(pair => pair.base[key])), head: spread(pairs.map(pair => pair.head[key])),
      pairedDifference: spread(pairs.map(pair => pair.head[key] - pair.base[key])),
    }]));
    const network = Object.fromEntries(['base','head'].map(label => [label, {
      requests: spread(pairs.map(p => p[label].requests.length)),
      bytes: spread(pairs.map(p => p[label].assets.reduce((total, [, bytes]) => total + bytes, 0))),
      assets: pairs[0][label].assets,
    }]));
    report.push({ route: name, cpu, latency, metrics, network });
    console.log(name, cpu + 'x', JSON.stringify(metrics));
    tree.base.close();
    tree.head.close();
    delete tree.base;
    delete tree.head;
  }
} finally {
  await writeFile(output + '/retries.json', JSON.stringify(retries, null, 2));
  await writeFile(output + '/samples.json', JSON.stringify(raw, null, 2) + '\n');
  await writeFile(output + '/summary.json', JSON.stringify(report, null, 2) + '\n');
  tree.base?.close();
  tree.head?.close();
  await browser.close();
}
