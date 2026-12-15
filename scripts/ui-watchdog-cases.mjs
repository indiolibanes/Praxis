import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const tabs = ['overview', 'subscriptions', 'timeline', 'inbox', 'refunds', 'settings'];
const batch = ['subscriptions', 'cases', 'ledger', 'alerts', 'settings', 'evidence', 'summary', 'push', 'digest'];
const panel = '[data-watch-panel][aria-busy="false"]';
const button = name => '[data-watch-action="' + name + '"]';
const tab = name => '.watch-tabs [data-watch-view="' + name + '"]';
const act = (page, name) => page.locator(button(name)).first().click();
const input = (page, name) => page.locator('dialog [name="' + name + '"]');
const modal = 'dialog[open]';
const field = 'dialog[open] form';
const writes = calls => calls.filter(([method]) => method !== 'GET');
const settle = page => page.waitForFunction(() => window.probe.pending === 0);

export function installProbe(scenario) {
  const probe = window.probe = { calls: [], csp: [], pending: 0, push: [], revoked: [] };
  document.addEventListener('securitypolicyviolation', event => probe.csp.push(event.violatedDirective));
  const fetch = window.fetch;
  window.fetch = async (path, init) => {
    const headers = new Headers(init?.headers);
    probe.calls.push([init?.method ?? 'GET', path, headers.get('content-type'), init?.body ?? null]);
    probe.pending++;
    try { return await fetch(path, init); }
    finally { probe.pending--; }
  };
  let id = 0;
  crypto.randomUUID = () => '00000000-0000-4000-8000-' + String(++id).padStart(12, '0');
  const revoke = URL.revokeObjectURL;
  URL.revokeObjectURL = url => { probe.revoked.push(url); revoke(url); };
  if (scenario === 'unsupported') {
    delete window.PushManager;
  } else if (scenario === 'push') {
    let permission = 'denied';
    let current = null;
    const subscription = {
      endpoint: 'https://push.example.test/synthetic',
      toJSON() { return { endpoint: this.endpoint, keys: { auth: 'fixture', p256dh: 'fixture' } }; },
      async unsubscribe() { probe.push.push('unsubscribe'); current = null; return true; },
    };
    const registration = { active: true, pushManager: {
      async getSubscription() { probe.push.push('read'); return current; },
      async subscribe(options) { probe.push.push(['subscribe', options.userVisibleOnly]); current = subscription; return current; },
    } };
    Object.defineProperty(window, 'PushManager', { value: class {} });
    Object.defineProperty(window, 'Notification', { value: {
      async requestPermission() {
        probe.push.push('permission');
        const result = permission;
        permission = 'granted';
        return result;
      },
    } });
    Object.defineProperty(navigator, 'serviceWorker', { value: {
      async register(path, options) { probe.push.push([path, options.scope]); return registration; },
      async getRegistration(scope) { probe.push.push(scope); return registration; },
    } });
  }
}

async function visit(ctx, key, fail = false) {
  const { page, origin, path, trace } = ctx;
  const url = new URL(path, origin);
  if (key) url.searchParams.set('tab', key);
  await page.goto(url.href);
  await page.locator(panel).waitFor();
  if (!fail && key === 'inbox') await page.locator('a[href="/webmail"].praxis-button').waitFor();
  await settle(page);
  const calls = (await trace()).map(row => row[1].split('/').at(-1));
  assert.deepEqual(calls, ['session', ...batch, ...(!fail && key === 'inbox' ? ['mail-sources'] : [])]);
  assert.equal(await page.locator('[data-praxis-watchdog]').getAttribute('aria-current'), 'page');
  assert.equal(await page.locator('[data-praxis-message]').isVisible(), false);
}
async function switchTo(page, view) {
  await page.locator(tab(view)).click();
  await page.locator(tab(view) + '[aria-current=page]').waitFor();
  if (view === 'inbox') await page.locator('a[href="/webmail"].praxis-button').waitFor();
  await settle(page);
}
async function confirm(ctx, name, accept) {
  const { page, trace, dialogs } = ctx;
  const before = writes(await trace()).length;
  page.once('dialog', async box => {
    dialogs.push([name, box.type(), box.message(), accept]);
    if (accept) await box.accept();
    else await box.dismiss();
  });
  await act(page, name);
  if (accept) await saved(page, before);
  assert.equal(writes(await trace()).length, before + Number(accept));
}
async function saved(page, before) {
  await page.waitForFunction(n => {
    const { calls, pending } = window.probe;
    return !pending && calls.filter(row => row[0] !== 'GET').length === n + 1 && calls.at(-1)[1].endsWith('/digest');
  }, before);
  await page.locator('[data-watch-status]:not(:empty)').waitFor();
}
async function submit(ctx, target, type, form = field) {
  const { page, config, record, trace } = ctx;
  const el = page.locator(form);
  const save = el.locator('.watch-primary');
  const values = () => el.evaluate(node => Array.from(new FormData(node), ([key, data]) => [key, String(data)]));
  const original = await values();
  const before = writes(await trace()).length;
  let i = 0;
  for (const status of [400, 409, 503]) {
    config.fault = { target, status };
    const reply = page.waitForResponse(response => response.status() === status);
    await save.click();
    await reply;
    await page.waitForFunction(selector => !document.querySelector(selector + ' .watch-primary').disabled, form);
    assert.deepEqual(await values(), original);
    assert.equal(writes(await trace()).length, before + ++i);
    await record(type + '-' + status);
  }
  await save.click();
  await saved(page, before + i);
  const attempts = writes(await trace()).slice(before);
  assert.equal(new Set(attempts.map(row => row[3])).size, 1);
  await record(type + '-saved');
}
async function checkLateSave(ctx, fail) {
  const { page, api } = ctx;
  await visit(ctx, 'subscriptions');
  await act(page, 'add-subscription');
  await input(page, 'name').fill('First synthetic draft');
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let captured = false;
  await page.route('**' + api + 'subscriptions', async route => {
    if (captured || route.request().method() !== 'POST') return route.fallback();
    captured = true;
    started.resolve();
    await release.promise;
    if (fail) await route.fulfill({ status: 503, json: { error: 'simulated' } });
    else await route.continue();
  });
  try {
    await page.locator(modal + ' .watch-primary').click();
    await started.promise;
    await page.keyboard.press('Escape');
    await act(page, 'add-subscription');
    await input(page, 'name').fill('Second unsaved draft');
  } finally { release.resolve(); }
  await page.locator('[data-watch-status]:not(:empty)').waitFor();
  if (fail) {
    const expected = {
      'pt-BR': 'Não foi possível salvar. Confira os campos.',
      en: 'Could not save. Check the fields.',
      it: 'Impossibile salvare. Controlla i campi.',
    };
    assert.equal(await page.locator('[data-watch-status]').textContent(), expected[ctx.locale]);
    assert.equal(await page.locator(modal + ' [data-editor-status]').textContent(), '');
    assert.equal(writes(await ctx.trace()).length, 1);
  } else {
    await saved(page, 0);
  }
  assert.ok(await page.locator(modal).isVisible(), 'late save must leave the newer editor open');
  assert.equal(await input(page, 'name').inputValue(), 'Second unsaved draft');
  return ctx.locale + (fail ? '-lateSaveFailure' : '-lateSave');
}

export const cases = {
  async dictionary(ctx) {
    // Exercise even rare copy keys via the existing case picker label lookup.
    // This is separate from checking their real call sites in the workflow cases.
    const copy = await readFile(new URL('../web/praxis/watchdog-copy.mjs', import.meta.url), 'utf8');
    const keys = [...copy.split('const language =')[0].matchAll(/(?:^|[,{])\s*(\w+):\s*\[/gm)].map(match => match[1]);
    assert.equal(new Set(keys).size, 193);
    const items = [...keys, 'syntheticUnknown'].map((name, i) => ({ name, id: 'synthetic_key_' + i }));
    ctx.config.overrides.set('GET subscriptions', { items });
    await visit(ctx, 'refunds');
    await act(ctx.page, 'add-case');
    const options = input(ctx.page, 'subscriptionId').locator('option');
    assert.equal(await options.count(), keys.length + 1);
    assert.equal(await options.last().textContent(), 'syntheticUnknown');
    await ctx.record('catalog');
  },
  async tabs(ctx) {
    const { page, record, shot } = ctx;
    await visit(ctx);
    const history = () => page.evaluate(() => window.history.length);
    const length = await history();
    for (const [i, key] of tabs.entries()) {
      await switchTo(page, key);
      assert.equal(await history(), length + i);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.watchView), key);
      await record(key);
      for (const width of [390, 1200]) {
        await page.setViewportSize({ width, height: 900 });
        const toggle = page.locator('.watch-global-toggle');
        await toggle.waitFor({ state: width === 390 ? 'visible' : 'hidden' });
        if (width === 390) {
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          await toggle.click();
        }
        await page.mouse.move(0, 0);
        await shot(key, width);
      }
    }
    await page.goBack();
    await page.locator(tab('refunds') + '[aria-current=page]').waitFor();
    await record('back');
    await page.goForward();
    await page.locator(tab('settings') + '[aria-current=page]').waitFor();
    await record('forward');
  },
  async deep(ctx) {
    for (const key of [...tabs, 'unknown']) {
      await visit(ctx, key);
      await ctx.record(key);
    }
  },
  async retry(ctx) {
    ctx.config.fault = { target: 'GET cases', status: 503 };
    await visit(ctx, 'overview', true);
    await ctx.record('error');
    await act(ctx.page, 'retry');
    await ctx.page.locator('.watch-metrics').waitFor();
    assert.deepEqual((await ctx.trace()).slice(10).map(row => row[1].split('/').at(-1)), batch);
    await ctx.record('retried');
  },
  async search(ctx) {
    const { page, record } = ctx;
    await visit(ctx, 'subscriptions');
    const search = page.locator('#watch-search');
    for (const [value, count] of [['cRiAcAo', 1], ['CLOUD   sample', 1], ['absent', 0], ['', 3]]) {
      await search.fill(value);
      assert.equal(await page.locator('.watch-card').count(), count);
      await record('match-' + value.trim().replaceAll(' ', '-'));
    }
    await act(page, 'open-subscription');
    await record('detail');
    await page.keyboard.press('Escape');
    await page.locator(modal).waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.dataset.watchAction), 'open-subscription');
    await act(page, 'open-subscription');
    await act(page, 'close-dialog');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.watchAction), 'open-subscription');
    await act(page, 'edit-subscription');
    await input(page, 'name').fill('Café synthetic');
    await submit(ctx, 'PUT subscriptions/fixture_studio', 'edit');
    await search.fill('cafe');
    assert.equal(await page.locator('.watch-card').count(), 1);
  },
  async calendar(ctx) {
    const { page, record } = ctx;
    await visit(ctx, 'timeline');
    for (let n = 0; n < 20; n++) await act(page, 'next-month');
    const day = page.locator('[data-id="2028-02-29"]');
    await day.click();
    assert.equal(await day.getAttribute('aria-pressed'), 'true');
    await record('leap');
    await act(page, 'previous-month');
    await record('january');
    await act(page, 'calendar-today');
    await record('today');
  },
  lateSave: ctx => checkLateSave(ctx, false),
  lateSaveFailure: ctx => checkLateSave(ctx, true),
  async subscription(ctx) {
    const { page, trace, record } = ctx;
    await visit(ctx, 'subscriptions');
    await act(page, 'add-subscription');
    await input(page, 'name').fill('Café fixture');
    assert.equal(writes(await trace()).length, 0);
    await submit(ctx, 'POST subscriptions', 'create');
    await page.locator('.watch-card', { hasText: 'Café fixture' }).locator(button('open-subscription')).click();
    await confirm(ctx, 'delete-subscription', false);
    await record('kept');
    await confirm(ctx, 'delete-subscription', true);
    await page.locator(modal).waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.watch-card').count(), 3);
  },
  async refund(ctx) {
    const { page, record, trace } = ctx;
    await visit(ctx, 'refunds');
    await act(page, 'add-case');
    await input(page, 'reason').fill('Synthetic');
    for (const language of ['en', 'pt-BR']) {
      await input(page, 'templateLanguage').selectOption(language);
      for (const key of await input(page, 'template').locator('option').evaluateAll(nodes => nodes.map(n => n.value))) {
        await input(page, 'template').selectOption(key);
        await page.locator('[data-dialog-action]').click();
        assert.ok(await input(page, 'request').inputValue());
        await record(language + '-' + key);
      }
    }
    assert.equal(writes(await trace()).length, 0);
    await submit(ctx, 'POST cases', 'case');
  },
  async editCase(ctx) {
    await visit(ctx, 'refunds');
    await act(ctx.page, 'edit-case');
    await input(ctx.page, 'reason').fill('Revision');
    await submit(ctx, 'PUT cases/fixture_refund', 'change');
  },
  async ledger(ctx) {
    await visit(ctx, 'subscriptions');
    await act(ctx.page, 'open-subscription');
    await act(ctx.page, 'add-ledger');
    await input(ctx.page, 'amount').fill('12,30');
    await input(ctx.page, 'occurredAt').fill('2026-06-15');
    await submit(ctx, 'POST ledger', 'ledger');
  },
  async settings(ctx) {
    const { page, record } = ctx;
    await visit(ctx, 'settings');
    await page.locator('[name=retentionDays]').fill('180');
    await submit(ctx, 'PUT settings', 'preferences', '[data-settings]');
    const reply = page.waitForResponse(r => r.url().endsWith('/data'));
    const event = page.waitForEvent('download');
    await act(page, 'export');
    const download = await event;
    assert.equal(download.suggestedFilename(), 'praxis-subscriptions.json');
    assert.deepEqual(await readFile(await download.path()), Buffer.from(JSON.stringify(await (await reply).json(), null, 2)));
    await page.waitForFunction(() => window.probe.revoked.length === 1);
    await confirm(ctx, 'erase', false);
    await confirm(ctx, 'erase', true);
    await switchTo(page, 'subscriptions');
    await record('erased');
    assert.equal(await page.locator('.watch-card').count(), 0);
  },
  async inbox(ctx) {
    const { config, page, record, trace } = ctx;
    const sources = { enabled: true, items: [{ mode: 'workspace', mailbox_id: 'fixture', protocol: 'imap',
      enabled: true, available: true, address: 'fixture@example.test' }] };
    config.overrides.set('GET mail-sources', sources);
    config.overrides.set('PUT mail-sources', sources);
    config.overrides.set('GET evidence', { items: [{ id: 'a'.repeat(64), kind: 'renewal', state: 'pending',
      senderDomain: 'example.test', candidates: ['fixture'], amounts: [{ minor: 400, currency: 'BRL' }], dates: ['2026-06-18'] }] });
    await visit(ctx, 'overview');
    await page.locator(tab('inbox')).click();
    await page.locator('.watch-mail-sources').waitFor();
    await act(page, 'evidence-draft');
    await record('staged');
    assert.equal(writes(await trace()).length, 0);
    await act(page, 'close-dialog');
    await act(page, 'source-restart');
    await saved(page, 0);
    await record('restarted');
  },
  async unsupported(ctx) {
    await visit(ctx, 'settings');
    assert.equal(await ctx.page.locator(button('push-enable')).count(), 0);
    assert.equal(await ctx.page.locator(button('push-disable')).count(), 0);
    await ctx.record('unsupported');
  },
  async push(ctx) {
    const { config, page, record, trace } = ctx;
    config.overrides.set('GET push', { enabled: true, publicKey: 'AQID' });
    config.overrides.set('PUT push', {});
    config.overrides.set('DELETE push', {});
    await visit(ctx, 'settings');
    const calls = () => page.evaluate(() => window.probe.push);
    assert.deepEqual(await calls(), []);
    await act(page, 'push-enable');
    await page.locator('[data-watch-status]:not(:empty)').waitFor();
    await record('denied');
    assert.equal(writes(await trace()).length, 0);
    await act(page, 'push-enable');
    await saved(page, 0);
    await act(page, 'push-disable');
    await saved(page, 1);
    assert.deepEqual(await calls(), ['permission', 'permission', ['/watchdog-sw.js', '/subscriptions'], 'read',
      ['subscribe', true], '/subscriptions', 'read', 'unsubscribe']);
  },
  async alerts(ctx) {
    const { page, config, record } = ctx;
    const row = { severity: 'high', kind: 'renewal', due_on: '2026-06-20', subscription_id: 'fixture_notes', offset_days: 5 };
    config.overrides.set('GET alerts', { items: [row] });
    config.overrides.set('PATCH alerts', {});
    config.overrides.set('GET digest', { latest: { created_at: '2026-06-14', upcoming: 3, open_alerts: 1 } });
    await visit(ctx);
    await record('alert');
    for (const [i, key] of ['snoozed', 'resolved', 'dismissed'].entries()) {
      await act(page, key);
      await saved(page, i);
    }
  },
  async inert(ctx) {
    const { page, record, config } = ctx;
    const text = '<img src=x onerror=alert(1)></script>\u200f' + 'x'.repeat(10000);
    config.overrides.set('GET subscriptions', { items: [{ id: 'synthetic_long', name: text, notes: text, category: text,
      plan: text, email: text, status: 'active', intent: 'keep', documents: [{ url: 'https://example.test/', label: text }] }] });
    await visit(ctx, 'subscriptions');
    assert.equal(await page.locator('.watch-card h3').textContent(), text);
    await act(page, 'open-subscription');
    assert.equal(await page.locator('.watch-notes').textContent(), text);
    await record('text');
    assert.equal(await page.locator('.watchdog img, .watchdog script').count(), 0);
  },
};
