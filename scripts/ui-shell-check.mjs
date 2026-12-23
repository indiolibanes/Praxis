import assert from 'node:assert/strict';

// Keep the expected error copy independent of the application bundle.
const messages = {
  collection_denied: 'Esta conta não tem permissão para consultar a coleção.',
  network: 'A comunicação com o Praxis falhou. Tente novamente.',
};

// Installed before any application module. Keep this independent of the React implementation.
export function observeShell(mode) {
  const probe = window.shellProbe = { listeners: {}, prompts: 0, violations: [] };
  document.addEventListener('securitypolicyviolation', event => probe.violations.push(event.violatedDirective));
  if (mode === 'standalone') {
    const media = window.matchMedia.bind(window);
    window.matchMedia = query => media(query === '(display-mode: standalone)' ? 'all' : query);
  }
  probe.offer = () => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = async () => { probe.prompts++; };
    return !window.dispatchEvent(event);
  };
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function(type, ...args) {
    add.call(this, type, ...args);
    if ((this === document && ['click', 'keydown'].includes(type)) ||
        (this === window && ['beforeinstallprompt', 'appinstalled'].includes(type))) {
      probe.listeners[type] = (probe.listeners[type] || 0) + 1;
      if (mode === 'early' && type === 'beforeinstallprompt') probe.prevented = probe.offer();
    }
  };
}

export function shellState() {
  return ['nav', 'mode', 'account', 'message', 'actions'].map(hook =>
    document.querySelector('[data-praxis-' + hook + ']').outerHTML);
}

export async function verifyRoute(page, name, controls, assets, requests, before) {
  if (name === 'integrations') {
    assert.equal(await page.locator('a[href="/api/praxis/v1/diagnostics"]').count(), 1);
  }
  const hooks = ['mode', 'account', 'account-initial', 'account-label', 'nav', 'radar', 'watchdog',
    'message', 'actions', 'results', 'install'];
  for (const hook of [...hooks.map(key => 'data-praxis-' + key), 'data-career-menu']) {
    assert.equal(await page.locator('[' + hook + ']').count(), 1, name + ' ' + hook);
  }
  assert.deepEqual(assets.filter(path => path === 'GET /assets/limits.js'),
    name === 'limits' ? ['GET /assets/limits.js'] : [], name + ' limits chunk');
  const application = ['applications', 'application'].includes(name);
  const resume = name === 'resume' || name.startsWith('resume-');
  const radar = name === 'radar';
  assert.deepEqual(assets.filter(path => path === 'GET /assets/personal-radar.js'),
    radar ? ['GET /assets/personal-radar.js'] : [], name + ' Radar route');
  assert.deepEqual(assets.filter(path => path.startsWith('GET /assets/radar-')), [], name + ' premature extraction');
  const watchdog = name === 'subscriptions' || name.startsWith('watch-');
  assert.deepEqual(assets.filter(path => path === 'GET /assets/subscriptions.js'),
    watchdog ? ['GET /assets/subscriptions.js'] : [], name + ' Watchdog route');
  const mail = ['mail','webmail'].includes(name);
  assert.deepEqual(assets.filter(path => path === 'GET /assets/webmail-view.js'),
    mail ? ['GET /assets/webmail-view.js'] : [], name + ' Webmail route');
  assert.deepEqual(assets.filter(path => path === 'GET /assets/applications.js'),
    application ? ['GET /assets/applications.js'] : [], name + ' application chunk');
  assert.deepEqual(assets.filter(path => path === 'GET /assets/opportunities.js'),
    ['opportunities', 'opportunity', 'handled'].includes(name) ? ['GET /assets/opportunities.js'] : [], name + ' opportunity chunk');
  assert.deepEqual(assets.filter(path => path === 'GET /assets/accounts.js'),
    name === 'accounts' ? ['GET /assets/accounts.js'] : [], name + ' accounts chunk');
  assert.deepEqual(assets.filter(path => path === 'GET /assets/resume.js'),
    resume ? ['GET /assets/resume.js'] : [], name + ' résumé chunk');
  const modules = assets.filter(path => /^GET \/assets\/(praxis|watchdog|mail|radar|integration)\.js$/.test(path));
  assert.deepEqual(modules, [], name);
  assert.equal(requests.filter(path => path === 'GET /api/praxis/v1/session').length, 1, name);
  assert.deepEqual(controls.keys.map(([key, open, focus]) => [key, open, focus?.[0]]), [
    ['Enter', true, 'SUMMARY'], ['Tab', true, 'A'], ['Escape', false, 'SUMMARY'],
    ['Space', true, 'SUMMARY'], ['leave', false, undefined],
  ], name);
  assert.ok(controls.install.visible && controls.install.help.includes('Instalar app'), name);
  const menu = page.locator('[data-career-menu]');
  await menu.locator('summary').click();
  assert.ok(await menu.evaluate(el => el.open));
  await page.locator('h1').click();
  assert.equal(await menu.evaluate(el => el.open), false);
  assert.equal(await page.evaluate(() => window.shellProbe.offer()), true);
  await page.locator('#praxis-install-help').waitFor({ state: 'hidden' });
  await page.locator('[data-praxis-install] button').click();
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await page.locator('[data-praxis-install]').waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(shellState), before, name + ' after install renders');
  const probe = await page.evaluate(() => window.shellProbe);
  assert.equal(probe.prompts, 1);
  assert.deepEqual(probe.violations, []);
  assert.deepEqual(probe.listeners, { click: 1, keydown: 1, beforeinstallprompt: 1, appinstalled: 1 });
}

export async function verifyInstall(browser, origin) {
  for (const mode of ['early', 'standalone']) {
    const page = await browser.newPage();
    try {
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      await page.addInitScript(observeShell, mode);
      await page.goto(origin + '/?view=integrations', { waitUntil: 'networkidle' });
      assert.equal(await page.locator('a[href="/api/praxis/v1/diagnostics"]').count(), 0);
      const button = page.locator('[data-praxis-install] button');
      assert.equal(await button.isVisible(), mode === 'early');
      if (mode === 'early') {
        await button.click();
        assert.ok(await page.evaluate(() => window.shellProbe.prevented && window.shellProbe.prompts === 1));
        await button.click();
        await page.locator('#praxis-install-help').waitFor();
      }
      assert.deepEqual(await page.evaluate(() => window.shellProbe.violations), []);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
  await verifyCompactNavigation(browser, origin);
}

// Exercise the compact navigation in both themes without changing the frozen captures.
export async function verifyCompactNavigation(browser, origin) {
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport: { width: 320, height: 700 }, reducedMotion: 'reduce' });
    try {
      await page.goto(origin + '/?view=integrations', { waitUntil: 'networkidle' });
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      const nav = page.locator('[data-praxis-nav]');
      const bounds = await nav.locator(':scope > a:visible, :scope > details > summary:visible').evaluateAll(elements =>
        elements.map(element => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width,
            height: rect.height, font: parseFloat(getComputedStyle(element).fontSize) };
        }));
      assert.ok(bounds.length >= 4);
      for (const [i, rect] of bounds.entries()) {
        assert.ok(rect.width >= 44 && rect.height >= 44 && rect.font >= 12, theme + ' compact target size');
        assert.ok(rect.x >= 0 && rect.right <= 320, theme + ' compact target in viewport');
        for (const other of bounds.slice(i + 1)) {
          assert.ok(rect.right <= other.x || other.right <= rect.x || rect.bottom <= other.y || other.bottom <= rect.y,
            theme + ' navigation targets overlap');
        }
      }
      await nav.locator('summary').click();
      const menu = await nav.locator('.praxis-career-links').boundingBox();
      assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= 320, theme + ' compact menu in viewport');
      assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
      await page.keyboard.press('Escape');
      assert.equal(await nav.locator('details').evaluate(element => element.open), false);
    } finally { await page.close(); }
  }
}

// Behaviour of the migrated views for data the preview fixtures never contain. Each case must match what the
// pre-migration implementation did for the same server answer (audit round S3-R02).
const record = (n, status) => ({ id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'), role: 'Role ' + n,
  reference_number: n, status, company_name: 'Synthetic company', platform_name: null, submitted_at: null });

async function openWith(browser, origin, path, answer) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/praxis/v1/**', route => {
    const body = answer(new URL(route.request().url()).pathname);
    return body === undefined ? route.continue() :
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(origin + path, { waitUntil: 'networkidle' });
  return { page, errors };
}

export const statusLabels = {
  discovered: 'Encontrada', evaluating: 'Em avaliação', preparing: 'Em preparação', submitted: 'Enviada',
  screening: 'Triagem', interview: 'Entrevista', technical_assessment: 'Avaliação técnica', offer: 'Proposta',
  rejected: 'Não aprovada', withdrawn: 'Retirada', hired: 'Contratação', closed_without_response: 'Encerrada sem resposta',
  archived: 'Arquivada', unexpected_status: 'Não informada',
};

export async function verifyData(browser, origin) {
  const statuses = Object.keys(statusLabels);
  for (let from = 0; from < statuses.length; from += 6) {
    const chunk = statuses.slice(from, from + 6);
    const { page, errors } = await openWith(browser, origin, '/', path =>
      path === '/api/praxis/v1/applications' ? { items: chunk.map((status, index) => record(index + 1, status)), next: 0 } : undefined);
    try {
      assert.deepEqual(await page.locator('.praxis-chip').allInnerTexts(), chunk.map(status => statusLabels[status]), 'overview status labels');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
  // A malformed answer must end as a failed request does: the failure message and its actions, the navigation intact.
  const { page, errors } = await openWith(browser, origin, '/', path =>
    path === '/api/praxis/v1/applications' ? { items: [record(1, 'submitted'), null], next: 0 } : undefined);
  try {
    assert.equal(await page.locator('[data-praxis-message]').innerText(), messages.network, 'null item: message');
    assert.ok(await page.locator('[data-praxis-actions]').isVisible(), 'null item: actions');
    assert.ok(await page.locator('[data-praxis-nav]').isVisible(), 'null item: navigation survives');
    assert.deepEqual(errors, [], 'null item: no uncaught error');
  } finally { await page.close(); }
  // Knowledge: an answer without a list fails like a failed request; malformed details fail inside their own block.
  {
    const { page, errors } = await openWith(browser, origin, '/?view=knowledge', path =>
      path === '/api/praxis/v1/knowledge' ? {} : undefined);
    try {
      assert.equal(await page.locator('[data-praxis-message]').innerText(), messages.network, 'knowledge without items: message');
      assert.ok(await page.locator('[data-praxis-actions]').isVisible(), 'knowledge without items: actions');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
  {
    const entry = { id: '00000000-0000-4000-8000-0000000000aa', title: 'Synthetic title', content: 'Synthetic content' };
    const { page, errors } = await openWith(browser, origin, '/?view=knowledge', path =>
      path === '/api/praxis/v1/knowledge' ? { items: [entry] } : path.endsWith('/versions') ? { items: [] } :
      path.endsWith('/references') ? {} : undefined);
    try {
      await page.locator('summary', { hasText: 'Versões e referências' }).click();
      await page.locator('details p', { hasText: messages.network }).waitFor();
      assert.equal(await page.locator('h2', { hasText: 'Banco de respostas' }).count(), 1, 'details failure keeps the view');
      assert.equal(await page.locator('[data-praxis-message]').innerText(), '', 'details failure stays inside the details');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
}

// Behaviour that the first version of verifyData left unprotected: found by mutation checks (audit round S3-R02).
async function openWithSession(browser, origin, path, edit, { hold, answer = () => undefined } = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const requests = [];
  await page.route('**/api/praxis/v1/**', async route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname + url.search);
    if (url.pathname === '/api/praxis/v1/session') {
      if (hold) await hold;
      const response = await route.fetch();
      const body = await response.json();
      edit(body);
      return route.fulfill({ response, json: body });
    }
    const body = answer(url.pathname);
    return body === undefined ? route.continue() :
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(origin + path, { waitUntil: 'commit' });
  return { page, errors, requests };
}

export async function verifySessionAndOrder(browser, origin) {
  // A session without a Praxis role shows the denial and none of the collection, on every migrated view.
  for (const path of ['/', '/?view=history', '/?view=knowledge', '/?view=documents', '/?view=integrations']) {
    const { page, errors, requests } = await openWithSession(browser, origin, path, body => { body.roles = {}; });
    try {
      await page.locator('[data-praxis-message]', { hasText: messages.collection_denied }).waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal((await page.locator('[data-praxis-results]').innerText()).trim(), '', path + ': nothing is shown on denial');
      assert.ok(await page.locator('[data-praxis-actions]').isVisible(), path + ': actions');
      assert.deepEqual(requests.filter(request => !request.endsWith('/session')), path === '/' ? ['/api/praxis/v1/applications?offset=0'] : [],
        path + ': requests on denial');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
  // Optional links stay hidden until the session answers, then appear and stay.
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const gated = await openWithSession(browser, origin, '/?view=documents', body => { body.personalRadar = true; body.watchdog = true; }, { hold });
  try {
    await gated.page.locator('[data-praxis-nav]').waitFor();
    assert.deepEqual(await gated.page.evaluate(() => ['radar', 'watchdog'].map(name => document.querySelector('[data-praxis-' + name + ']').hidden)), [true, true], 'hidden before the session');
    release();
    // The Radar link sits in the closed career menu, so it is shown but not visible: check the attribute.
    await gated.page.locator('[data-praxis-radar]:not([hidden])').waitFor({ state: 'attached' });
    await gated.page.locator('[data-praxis-watchdog]:not([hidden])').waitFor({ state: 'attached' });
  } finally { release(); await gated.page.close(); }
  // History shows the newest activity first, whatever order the server answers in.
  const id = '00000000-0000-4000-8000-000000000001';
  const history = await openWith(browser, origin, '/?view=history', path =>
    path === '/api/praxis/v1/applications' ? { items: [record(1, 'submitted')], next: 0 } :
    path === '/api/praxis/v1/applications/' + id + '/events' ? { items: [
      { event_at: '2026-01-05T10:00:00Z', new_status: 'submitted' }, { event_at: '2026-03-09T10:00:00Z', new_status: 'interview' },
      { event_at: '2026-02-07T10:00:00Z', new_status: 'screening' }] } : undefined);
  try {
    await history.page.locator('.praxis-timeline li').first().waitFor();
    assert.deepEqual((await history.page.locator('.praxis-timeline li span').allInnerTexts()),
      ['09/03/2026 · Entrevista', '07/02/2026 · Triagem', '05/01/2026 · Enviada']);
    assert.deepEqual(history.errors, []);
  } finally { await history.page.close(); }
  // Knowledge prefills the search box from the address and sends the same query.
  const sent = [];
  const knowledge = await openWith(browser, origin, '/?view=knowledge&q=a%C3%A7%C3%A3o%20%26%20b', path => {
    sent.push(path); return path === '/api/praxis/v1/knowledge' ? { items: [] } : undefined; });
  try {
    assert.equal(await knowledge.page.locator('input[name=q]').inputValue(), 'ação & b');
    assert.equal(await knowledge.page.locator('p', { hasText: 'Nenhuma entrada encontrada.' }).count(), 1);
  } finally { await knowledge.page.close(); }
}


// Check after the session settles. An SSR hidden attribute alone cannot prove the gate.
export async function verifyWatchdogGate(browser, origin) {
  const { page, errors } = await openWithSession(browser, origin, '/?view=documents', body => {
    delete body.watchdog;
  });
  try {
    await page.locator('[data-praxis-results] > *').first().waitFor();
    assert.equal(await page.locator('[data-praxis-watchdog]').evaluate(link => link.hidden), true,
      'Watchdog must remain hidden without the session flag');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}
