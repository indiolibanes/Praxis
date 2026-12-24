import { finish } from './ui-coverage.mjs';
import { checkBaseline } from './ui-baseline.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { preview, hash } from './ui-mail-probe.mjs';
import { renderedTextScript, selfTest } from './ui-rendered-text.mjs';
const { values: v } = parseArgs({
  options: {
    base: { type: 'string' },
    head: { type: 'string', default: '.' },
    verify: { type: 'boolean' },
    output: { type: 'string', default: 'dist/webmail' },
    scenario: { type: 'string' },
    locale: { type: 'string' },
  },
});
checkBaseline(v.base);
assert.ok(v.verify);
const fixture = new URL('../tests/webmail-observations.json', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const account = { id: 'one', email: 'one@example.test', label: 'Studio', provider: 'gmail' };
const other = { ...account, id: 'two', label: 'Office', email: 'two@example.test', provider: 'custom' };
const item = (uid) => ({
  uid,
  subject: 'Letter ' + uid,
  from: [{ name: 'Sender', address: 'sender@example.test' }],
  date: '2026-01-01T15:00:00Z',
  unread: true,
  to: [{ address: account.email }],
  text: 'A\n\n  B\tC\u00a0D',
  messageId: '<test@example.test>',
  attachments: [],
});
const attack = [
  '<script>window.bad=1</script><img src="https://fixture.example.org/track" onerror="window.bad=1" alt="Blocked"><a href="javascript:alert(1)">bad</a><a href="data:text/html,bad">bad2</a>',
  '<svg><script>window.bad=1</script></svg><iframe src="https://fixture.example.org/"></iframe><object data="https://fixture.example.org"></object><form><input></form><meta http-equiv="refresh" content="0;url=https://fixture.example.org"><base href="https://fixture.example.org">',
  '<p style="position:fixed;background:url(https://fixture.example.org);color:red;width:expression(alert(1));text-align:right">Styled</p>',
  '<div>'.repeat(80) + 'deep' + '</div>'.repeat(80),
  'a'.repeat(65537),
  '&bad; &#xZZ; &#0; \u202eRTL <a href="https://example.org/">раypal</a><img src="cid:../secret"><img src="https://fixture.example.org/pixel" width="1" height="1">',
];
const groups = ['accounts', 'reader', 'hostile', 'compose', 'success', 'rejected', 'uncertain', 'limited', 'mobile', 'late-rejected', 'account-recovery', 'unified', 'filing'];
async function exercise(origin, tree, locale, group, replaceDraft = false) {
  const key = [tree, locale, group].join('-') + (replaceDraft ? '-replacement' : '');
  const page = await browser.newPage({
    serviceWorkers: 'block',
    // The mobile journey runs at the narrow layout, where the list and the reader replace each other (S9-R02).
    viewport: { width: ['mobile','account-recovery'].includes(group) ? 390 : 1200, height: 900 },
    timezoneId: 'America/Campo_Grande',
    locale: 'pt-BR',
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(6000);
  // The send receipt shows a time of day.
  await page.clock.setFixedTime(new Date('2026-01-01T16:00:00Z'));
  const calls = [],
    errors = [],
    assets = [],
    states = {},
    sends = [];
  let completed, variant = '';
  let scenario = {},
    hold,
    external = false,
    invalid = false;
  const L = (x) => page.locator(x),
    click = (x) => L(x).click(),
    wait = (x) => L(x).first().waitFor(),
    close = async () => {
      await page.keyboard.press('Escape');
      await L('dialog[open]').waitFor({ state: 'detached' });
      await L('.mail-dialog-content').waitFor({ state: 'detached' });
    };
  function pause(match) {
    const seen = Promise.withResolvers(),
      release = Promise.withResolvers(),
      done = Promise.withResolvers();
    hold = { match, seen, release, done };
    return {
      seen: seen.promise,
      async resume() {
        release.resolve();
        await done.promise;
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))),
        );
      },
    };
  }
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', async (d) => {
    errors.push(d.message());
    await d.dismiss();
  });
  await page.addInitScript(renderedTextScript);
  await page.addInitScript((compose) => {
    const uuid = crypto.randomUUID.bind(crypto);
    window.reviewIds = [];
    crypto.randomUUID = () => {
      const value = compose
        ? '00000000-0000-4000-8000-' + String(window.reviewIds.length + 1).padStart(12, '0')
        : uuid();
      window.reviewIds.push(value);
      return value;
    };
  }, group === 'compose');
  await page.addInitScript(() => {
    // Count send requests when they start, so "no send" does not depend on a fixed wait (S9-R02).
    window.sendStarts = 0;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if ((init?.method || 'GET') === 'POST' && String(input.url || input).endsWith('/send')) window.sendStarts++;
      return fetch(input, init);
    };
  });
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.violations.push(e.violatedDirective));
  });
  // Messages already filed by the filing journey, and a clock that orders them by arrival.
  const filed = new Set(),
    favorites = new Set();
  const dated = (uid, extra = {}) => ({ ...item(uid), date: '2026-01-01T15:0' + uid + ':00Z', ...extra });
  await page.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      method = req.method();
    if (u.origin !== origin) {
      // The hostile fixtures' two plain images load like any other; nothing else from there may.
      if (req.resourceType() === 'image' && /^https:\/\/fixture\.example\.org\/(track|pixel)$/.test(u.href) && !req.headers().referer)
        return route.fulfill({ body: pixel, contentType: 'image/png' });
      if (external && u.href === 'https://images.example.org/a.png' && !req.headers().referer)
        return route.fulfill({ body: pixel, contentType: 'image/png' });
      errors.push(u.href);
      return route.abort();
    }
    if (u.pathname.startsWith('/assets/')) assets.push(u.pathname);
    if (!u.pathname.startsWith('/api/praxis-mail/v2/')) {
      if (method !== 'GET') errors.push(method + u.pathname);
      return route.continue();
    }
    const path = u.pathname.split('/v2/')[1],
      body = req.postDataJSON();
    if (path.includes('/attachments/')) return route.fulfill({ body: 'synthetic', contentType: 'application/octet-stream' });
    if (path.includes('/images/')) return route.fulfill({ body: pixel, contentType: 'image/png' });
    const call = [method, path + u.search, req.headers()['content-type'] || '', body];
    calls.push(call);
    const held = hold?.match(path, u) ? hold : null;
    if (held) {
      hold = null;
      held.seen.resolve();
      await held.release.promise;
    }
    let json = {},
      status = 200;
    if (group === 'filing' && method === 'PUT' && path === 'accounts/one') {
      json = { ...account, label: body.label };
    } else if (group === 'filing' && path !== 'accounts') {
      const box = path.split('/')[1];
      if (path.endsWith('/folders'))
        json = { items: [{ path: 'INBOX' }, { path: 'Archive', specialUse: '\\Archive' }, { path: 'Junk', specialUse: '\\Junk' }, { path: 'Trash', specialUse: '\\Trash' }] };
      else if (method === 'PUT' && path.endsWith('/messages')) {
        if (body.operation === 'pin') {
          status = 422;
          json = { error: 'mail_pin_unsupported' };
        } else {
          if (body.operation === 'star') for (const uid of body.uids) favorites.add([box, u.searchParams.get('folder'), uid].join(':'));
          if (['archive', 'spam', 'trash', 'move', 'delete', 'inbox'].includes(body.operation))
            for (const uid of body.uids) filed.add([box, u.searchParams.get('folder'), uid].join(':'));
          json = { done: true };
        }
      } else if (path.endsWith('/messages')) {
        const folder = u.searchParams.get('folder');
        const uids = u.searchParams.has('q') ? [3] : [1, 2];
        const left = (uid) => !filed.has([box, folder, uid].join(':'));
        json = {
          items: uids.filter(left).map((uid) => dated(uid, favorites.has([box, folder, uid].join(':')) ? { starred: true } : {})),
          pinned: folder === 'INBOX' && !u.searchParams.has('q') && left(9)
            ? [dated(9, { date: '2025-12-01T15:00:00Z', pinned: true })] : [],
          next: null,
          uidValidity: '42',
        };
      } else if (/messages\/\d+$/.test(path))
        json = dated(Number(path.split('/').pop()), {
          cc: [{ address: 'third@example.test' }],
          ...(u.searchParams.get('folder') === 'Junk' ? { html: '<p>Prize</p><img src="https://images.example.org/a.png">' } : {}),
        });
      else errors.push(path);
    } else if (group === 'account-recovery' && path === 'accounts' && method === 'GET') {
      status = [503,404,200][calls.length - 1] ?? 500;
      json = status === 200 ? {items:[],limit:10} : {error:status === 503 ? 'mail_unavailable' : 'not_found'};
    } else if (group === 'unified' && path === 'accounts' && method === 'POST') {
      json = { id: 'three', email: body.email, label: body.email, provider: body.provider };
    } else if (path === 'accounts' && method === 'GET')
      json = { items: group === 'accounts' ? [] : [account, other], limit: 10 };
    else if (path === 'accounts' && method === 'POST') {
      if (invalid) {
        status = 400;
        json = { error: 'mail_credentials' };
      } else json = body.provider === 'gmail' ? account : other;
    } else if (method === 'DELETE') json = { ok: true };
    else if (path.endsWith('/folders'))
      json = { items: [{ path: 'INBOX' }, { path: 'Sent', specialUse: '\\Sent' }] };
    else if (path.endsWith('/messages')) {
      const older = u.searchParams.has('before');
      json = {
        items: (held ? [9] : older ? [2, 3] : [1, 2]).map(item),
        next: older ? null : 2,
        uidValidity: '42',
      };
    } else if (method === 'PUT') json = { unread: !body.read };
    else if (path.endsWith('/send')) {
      sends.push(body);
      status = { limited: 429, rejected: 400, 'late-rejected': 400, uncertain: 503 }[group] || 200;
      json =
        status === 200
          ? { sentCopy: true }
          : {
              error: { limited: 'rate_limited', rejected: 'mail_send_rejected', 'late-rejected': 'mail_send_rejected', uncertain: 'mail_send_uncertain' }[
                group
              ],
            };
    } else if (/messages\/\d+$/.test(path)) json = { ...item(Number(path.split('/').pop())), ...scenario };
    else errors.push(path);
    await route.fulfill({ json, status });
    held?.done.resolve();
  });
  async function record(name) {
    await page.mouse.move(0, 0);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((i) => i.closest('.mail-shell') && i.getBoundingClientRect().top < innerHeight + 400)
          .map((i) => i.decode().catch(() => {})),
      );
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    if (name === 'plain' && group === 'reader') assert.equal(await L('.mail-message-title:focus').count(), 1);
    if (name === 'folder' || name === 'other') assert.equal(await L('.mail-sidebar :focus').count(), 0);
    if (name === 'inline') {
      assert.equal(await L('textarea:focus').count(), 1);
      assert.match(await L('textarea').inputValue(), /cid:[a-f0-9-]{36}@praxis.invalid/);
    }
    const snapshot = await page.evaluate(() => {
      const visit = (n) => {
        if (n.nodeType === 3) return window.__praxisRenderedText(n);
        if (n.nodeType !== 1) return null;
        const attrs = Array.from(n.attributes, (a) => [a.name, a.value])
          .filter(([k]) => !['value', 'selected'].includes(k) || n.matches('input[type=radio],option'))
          .sort();
        const value = n.matches('input,select,textarea') ? [n.value, n.checked, n.disabled] : null;
        return [
          n.tagName,
          attrs,
          value,
          n.matches('textarea') ? [] : [...n.childNodes].map(visit).filter((v) => v !== null && v !== ''),
        ];
      };
      return [
        document.title,
        document.querySelector('[data-praxis-results]').lang,
        document.querySelector('[data-praxis-message]').hidden,
        visit(document.querySelector('a[href="/webmail"]')),
        visit(document.querySelector('.mail-shell')),
      ];
    });
    const raw = JSON.stringify(snapshot).replace(/[\da-f-]{36}@praxis.invalid/g, 'cid@praxis.invalid');
    states[name] = hash(raw);
    if (v.base) {
      await writeFile(v.output + '/' + key + '-' + name + '.json', raw);
      await page.screenshot({
        path: v.output + '/' + key + '-' + name + '.png',
        // Keep Playwright from writing empty style attributes to form controls.
        caret: 'initial',
        animations: 'disabled',
        fullPage: true,
      });
    }
  }
  try {
    await page.goto(origin + '/webmail?lang=' + locale);
    if (group === 'account-recovery') {
      for (const count of [1,2]) {
        await wait('.mail-availability');
        assert.equal(calls.length,count);
        assert.equal(await L('.mail-empty .mail-primary').innerText(),{'pt-BR':'Atualizar',en:'Refresh',it:'Aggiorna'}[locale], 'offer a retry when setup is unavailable');
        await click('.mail-empty .mail-primary');
      }
      await wait('.mail-empty:not(:has(.mail-availability))');
      await click('.mail-empty .mail-primary');
      await wait('.mail-provider-list input[value=gmail]:enabled');
      await click('input[value=custom]');
      await L('.mail-server-preset').selectOption('manual');
      await wait('.mail-servers input[type=checkbox]');
      assert.deepEqual(calls.map(([method,path]) => [method,path]),Array(3).fill(['GET','accounts']));
      assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => window.violations), []);
      return locale + '-account-recovery';
    }
    if (group === 'filing') {
      const subjects = () => L('.mail-row-text>span').allTextContents();
      const writes = () => calls.filter((c) => c[0] === 'PUT').map((c) => [c[1], c[3].operation, c[3].uids, c[3].destination ?? '']);
      const shows = async (expected) => {
        await page.waitForFunction(
          (count) => document.querySelectorAll('.mail-row').length === count && !document.querySelector('.mail-list-top button').disabled,
          expected.length,
        );
        assert.deepEqual((await subjects()).map((text) => text.replace('📌 ', '')), expected.map((uid) => 'Letter ' + uid));
      };
      const shot = async (name) => {
        if (process.env.PRAXIS_SHOTS && locale === 'pt-BR') await page.screenshot({ path: process.env.PRAXIS_SHOTS + '/' + name + '.png' });
      };
      // Pinned first, then by arrival, whatever order the server answers in.
      await shows([9, 2, 1]);
      const times = await L('.mail-row time').allTextContents();
      assert.ok(times[1] !== times[2] && /\d[:.]\d\d/.test(times[1]), 'the list shows arrival times');
      assert.ok(times[0].length > times[1].length, 'an older message also shows its day');
      assert.deepEqual(await L('.mail-account[data-tone]').evaluateAll((nodes) => nodes.map((n) => n.dataset.tone)), ['0', '1']);
      await shot('list');
      await L('.mail-row').nth(1).click();
      await wait('.mail-message-title');
      await shot('reader');
      await click('.mail-reply-all');
      assert.equal(await L('dialog input[type=email]').first().inputValue(), 'sender@example.test');
      assert.equal(await L('dialog details input').first().inputValue(), 'one@example.test'.replace('one', 'third'));
      await close();
      await click('.mail-filing .mail-do-star');
      await wait('.mail-star[aria-pressed=true]');
      await click('.mail-filing .mail-do-pin');
      await wait('.mail-status.mail-error');
      await shows([9, 2, 1]);
      await L('.mail-select').nth(1).check();
      await shot('selected');
      await click('.mail-bulk .mail-do-archive');
      await shows([9, 1]);
      await L('.mail-select-all').check();
      assert.equal(await L('.mail-item-selected').count(), 2);
      await click('.mail-bulk .mail-do-unread');
      await shows([9, 1]);
      await L('.mail-select').nth(1).check();
      await L('.mail-bulk .mail-do-move').selectOption('Junk');
      await shows([9]);
      await L('.mail-filter').selectOption('starred');
      await page.waitForFunction(() => !document.querySelector('.mail-row'));
      await L('.mail-filter').selectOption('all');
      await L('.mail-search input').fill('  invoice ');
      await click('.mail-search button[type=submit]');
      await shows([3]);
      assert.ok(calls.some((c) => c[1] === 'accounts/one/messages?folder=INBOX&q=invoice'));
      await L('.mail-row').first().click();
      await wait('.mail-message-title');
      await click('.mail-filing .mail-do-spam');
      await page.waitForFunction(() => !document.querySelector('.mail-message-title'));
      await click('.mail-search-clear');
      await shows([9]);
      assert.equal(await L('.mail-search input').inputValue(), '');
      // Junk keeps remote images until the person asks, so spam cannot confirm the address.
      await click('.mail-folder[data-kind=spam]');
      await shows([2, 1]);
      await L('.mail-row').first().click();
      await wait('.mail-external-images button');
      assert.equal(await L('.mail-body-text img').count(), 0);
      await click('.mail-folder:has-text("' + { 'pt-BR': 'Lixeira', en: 'Trash', it: 'Cestino' }[locale] + '")');
      await shows([2, 1]);
      await L('.mail-row').first().click();
      await wait('.mail-message-title');
      await click('.mail-filing .mail-do-erase');
      assert.equal(writes().filter((w) => w[1] === 'delete').length, 0, 'permanent deletion asks first');
      await click('.mail-filing .mail-do-delete');
      await shows([1]);
      await click('.mail-star');
      await wait('.mail-star[aria-pressed=true]');
      // The nickname is the person's to change.
      await click('.mail-manage');
      await L('.mail-rename input').first().fill('Trabalho');
      await L('.mail-rename-save').first().click();
      await page.waitForFunction(() => document.querySelector('.mail-account[data-tone="0"] strong').textContent === 'Trabalho');
      await shot('manage');
      await close();
      assert.ok(calls.some((c) => c[0] === 'PUT' && c[1] === 'accounts/one' && c[3].label === 'Trabalho'));
      assert.equal(await L('.mail-folder[data-kind=trash]').count(), 1);
      // Several inboxes at once: each account files its own messages.
      await click('.mail-all');
      await page.waitForFunction(() => new Set([...document.querySelectorAll('.mail-row small')].map((n) => n.textContent)).size === 2);
      assert.equal(await L('.mail-list-pane .mail-do-move').count(), 0);
      await shot('unified');
      await L('.mail-select-all').check();
      const before = writes().length;
      await click('.mail-bulk .mail-do-read');
      await page.waitForFunction((done) => document.querySelector('.mail-status').textContent === done, { 'pt-BR': 'Feito.', en: 'Done.', it: 'Fatto.' }[locale]);
      const reads = writes().slice(before);
      assert.deepEqual(reads.map((w) => w[0].split('/')[1]).sort(), ['one', 'two']);
      await page.setViewportSize({ width: 390, height: 800 });
      await shot('mobile');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      assert.deepEqual(writes().slice(0, 4), [
        ['accounts/one/messages?folder=INBOX&validity=42', 'star', [2], ''],
        ['accounts/one/messages?folder=INBOX&validity=42', 'pin', [2], ''],
        ['accounts/one/messages?folder=INBOX&validity=42', 'archive', [2], ''],
        ['accounts/one/messages?folder=INBOX&validity=42', 'unread', [9, 1], ''],
      ]);
      assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => window.violations), []);
      return locale + '-filing';
    }
    if (group === 'unified') {
      await wait('.mail-row');
      await click('.mail-all');
      await wait('.mail-item:nth-child(4)');
      assert.deepEqual((await L('.mail-row small').allTextContents()).sort(), [account.email, account.email, other.email, other.email]);
      assert.equal(await L('.mail-badge').count(), 2);
      // The choice is remembered, and both inboxes are read again.
      await page.reload();
      await wait('.mail-item:nth-child(4)');
      assert.equal(await L('.mail-all[aria-pressed=true]').count(), 1);
      const inboxReads = () => calls.filter(([method, path]) => method === 'GET' && path.includes('/messages?')).length;
      const before = inboxReads();
      await page.clock.setFixedTime(new Date('2026-01-01T16:05:00Z'));
      const refreshed = page.waitForResponse((response) => response.url().includes('accounts/two/messages'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await refreshed;
      await page.waitForFunction(() => !document.querySelector('.mail-list-top button').disabled);
      assert.equal(inboxReads(), before + 2, 'returning to the tab reads every inbox once');
      scenario = { text: 'Read https://example.org/a?b=1.' };
      await L('.mail-row').first().click();
      await wait('.mail-body-text a');
      assert.equal(await L('.mail-body-text a').getAttribute('href'), 'https://example.org/a?b=1');
      assert.equal(await L('.mail-body-text a').getAttribute('rel'), 'noopener noreferrer');
      await click('.mail-header .mail-primary');
      await L('dialog input[type=email]').first().fill('to@example.test');
      await L('dialog select').first().selectOption('two');
      await L('dialog select').nth(1).selectOption('markdown');
      await L('textarea').fill('**Hello** https://example.org');
      await L('dialog details summary').first().click();
      await L('dialog details input').nth(0).fill('cc@example.test');
      await L('dialog details input').nth(1).fill('hidden@example.test, other@example.test');
      await L('dialog details summary').last().click();
      await L('dialog details input[maxlength="80"]').fill('Sender Name');
      await L('input[data-signature]').setInputFiles({ name: 'sign.png', mimeType: 'image/png', buffer: pixel });
      await wait('.mail-signature img');
      await click('dialog [type=submit]');
      await wait('.mail-review-text strong');
      assert.equal(await L('.mail-review-text a').getAttribute('href'), 'https://example.org/');
      // Going back keeps the Markdown source.
      assert.equal(await L('.mail-review-text img').count(), 1, 'the signature is part of the reviewed message');
      await click('dialog .mail-actions button:first-child');
      assert.equal(await L('textarea').inputValue(), '**Hello** https://example.org');
      await click('dialog [type=submit]');
      assert.equal(await L('.mail-review-text img').count(), 1, 'the signature is added once');
      await click('dialog .mail-primary');
      await wait('.mail-receipt');
      assert.match(await L('.mail-receipt').textContent(), /two@example\.test → to@example\.test/);
      assert.equal(sends.length, 1);
      assert.match(sends[0].html, /<strong>Hello<\/strong>/);
      assert.ok(!('markdown' in sends[0]) && !('signature' in sends[0]), 'the source stays in the browser');
      assert.deepEqual([sends[0].cc, sends[0].bcc.replaceAll(' ', ''), sends[0].fromName],
        ['cc@example.test', 'hidden@example.test,other@example.test', 'Sender Name']);
      assert.equal(sends[0].attachments.length, 1);
      assert.match(sends[0].html, /<img src="cid:[a-f0-9-]+@praxis\.invalid"/);
      scenario = { text: 'Original words', attachments: [{ index: 0, name: 'a.txt' }] };
      // Another message: one already read is shown again from memory.
      await L('.mail-row').nth(1).click();
      await wait('.mail-forward');
      await click('.mail-forward');
      await wait('dialog .mail-file-list li');
      assert.match(await L('textarea').inputValue(), /Original words$/);
      assert.match(await L('dialog input[maxlength="200"]').inputValue(), /^Fwd: /);
      await page.keyboard.press('Escape');
      await L('dialog[open]').waitFor({ state: 'detached' });
      await click('.mail-receipt button:first-child');
      await wait('.mail-folder[aria-pressed=true]:nth-child(2)');
      await click('.mail-add');
      await click('input[value=custom]');
      await L('.mail-credentials input[type=email]').fill('three@example.test');
      await L('.mail-credentials input[type=password]').first().fill('fixture');
      await click('.mail-add-another');
      await wait('dialog .mail-success');
      assert.equal(await L('.mail-credentials input[type=email]').inputValue(), '');
      assert.equal(await L('.mail-credentials input[type=password]').first().inputValue(), '');
      const added = calls.find(([method, path]) => method === 'POST' && path === 'accounts')[3];
      assert.deepEqual([added.provider, added.imap, added.smtp, added.serverSavesSent], [
        'custom', { host: 'imap.purelymail.com', port: 993 }, { host: 'smtp.purelymail.com', port: 465 }, false,
      ]);
      assert.deepEqual(errors, []);
      assert.deepEqual(await page.evaluate(() => window.violations), []);
      return locale + '-unified';
    }
    if (group === 'accounts') {
      await wait('.mail-empty');
      await record('empty');
      for (const provider of ['gmail', 'custom']) {
        await click(provider === 'gmail' ? '.mail-empty button' : '.mail-add');
        await wait('.mail-provider-list');
        assert.equal(await L('.mail-provider-list input:disabled').count(), 1);
        assert.equal(await L('.mail-provider-list input:focus').getAttribute('value'), 'gmail');
        await record(provider + '-picker');
        if (provider === 'gmail') {
          await click('input[value=icloud]');
          assert.match(await L('.mail-provider-summary').textContent(), /imap\.mail\.me\.com:993.*smtp\.mail\.me\.com:587/);
          assert.match(await L('.mail-login p').textContent(), /@icloud\.com/);
        }
        await click('input[value=' + provider + ']');
        await L('.mail-credentials input[type=email]').fill(provider === 'gmail' ? account.email : other.email);
        const secret = L('.mail-credentials input[type=password]').first();
        await secret.fill('fixture');
        if (provider === 'custom') {
          assert.equal(await L('.mail-server-preset').inputValue(), 'purelymail');
          await L('.mail-server-preset').selectOption('manual');
          await L('.mail-servers input').nth(0).fill('imap.example.test');
          await L('.mail-servers input').nth(1).fill('smtp.example.test');
        }
        invalid = true;
        await click('dialog button[type=submit]');
        await wait('dialog .mail-error:not(:empty)');
        await L('dialog button[type=submit]:enabled').waitFor();
        assert.equal(await secret.inputValue(), '');
        await record(provider + '-failure');
        invalid = false;
        await secret.fill('fixture');
        await click('dialog button[type=submit]');
        await wait('.mail-row');
        await wait(
          '.mail-account[aria-pressed=true]:has-text("' + (provider === 'gmail' ? 'Studio' : 'Office') + '")',
        );
      }
      await click('.mail-header button:last-child');
      await record('manage');
      await click('.mail-manage-row:last-of-type .mail-disconnect');
      await record('remove');
      await close();
      assert.equal(calls.filter((c) => c[0] === 'DELETE').length, 0);
      await click('.mail-header button:last-child');
      await click('.mail-manage-row:last-of-type .mail-disconnect');
      await click('dialog .mail-primary');
      await L('.mail-account').nth(1).waitFor({ state: 'detached' });
      await wait('.mail-row');
      await L('.mail-dialog-content').waitFor({state:'detached'});
      await record('remaining');
    } else {
      await wait('.mail-row');
      const open = async (i = 0) => {
        await L('.mail-row').nth(i).click();
        await wait('.mail-message-title');
      };
      if (group === 'reader') {
        await record('list');
        await click('.mail-more');
        await wait('.mail-item:nth-child(3)');
        await record('older');
        const list = pause((p) => p.endsWith('/messages'));
        await click('.mail-list-top button');
        await list.seen;
        await click('.mail-folder:last-child');
        await wait('.mail-row');
        await list.resume();
        assert.equal(await L('.mail-row').count(), 2);
        await record('folder');
        const reader = pause((p) => p.endsWith('/messages/1'));
        await L('.mail-row').first().click();
        await reader.seen;
        await open(1);
        await reader.resume();
        assert.equal(await L('.mail-message-title').textContent(), 'Letter 2');
        await record('plain');
        await click('.mail-message-actions button:last-child');
        await wait('.mail-row:not(.mail-row-unread)');
        await record('read');
        await click('.mail-message-actions button:first-child');
        await record('reply');
        await close();
        scenario = {
          html:
            '<b>Hello</b> <a href="https://example.org">Link</a><img src="https://images.example.org/a.png" alt="remote">' +
            '<img src="cid:x">'.repeat(20),
          attachments: [{ name: 'x.png', cid: 'x', imageType: 'image/png', index: 0 }],
        };
        external = true;
        await open();
        // Remote images load with the message, still without a referrer.
        await wait('.mail-body-text img:nth-of-type(17)');
        assert.equal(await L('.mail-body-text img').count(), 17);
        assert.equal(
          await L('.mail-body-text img[referrerpolicy=no-referrer][loading=lazy][decoding=async]').count(),
          17,
        );
        assert.equal(await L('.mail-body-text a').getAttribute('rel'), 'noopener noreferrer');
        await record('allowed');
        // The sender's own colors stay one click away.
        await click('.mail-image-controls>button[aria-pressed=false]');
        assert.equal(await L('.mail-body-text.mail-original').count(), 1);
        await click('.mail-image-controls>button[aria-pressed=true]');
        await click('.mail-image-controls>button:first-child');
        await record('text');
        scenario = { oversized: true };
        await open(1);
        await record('oversized');
        await L('.mail-account').last().click();
        await wait('.mail-row');
        await record('other');
      } else if (group === 'mobile') {
        await record('list');
        await L('.mail-row').first().click();
        await wait('.mail-message-title');
        assert.equal(await L('.mail-back:focus').count(), 1, 'focus moves to Back when a message opens');
        await record('reader');
        await click('.mail-back');
        await wait('.mail-row');
        assert.equal(await L('.mail-row:focus').count(), 1, 'focus returns to the list after Back');
        await record('back');
        await click('.mail-header .mail-primary');
        await L('dialog input[type=email]:focus').waitFor();
        await record('compose');
        await close();
        assert.equal(await L('.mail-header .mail-primary:focus').count(), 1, 'focus returns to Compose after closing');
        await record('closed');
      } else if (group === 'hostile') {
        for (const [i, html] of attack.entries()) {
          scenario = { html };
          await open(i % 2);
          assert.equal(
            await L(
              '.mail-body-text :is(script,iframe,object,form,meta,base,svg,[onerror],[style*=fixed],[style*=url])',
            ).count(),
            0,
          );
          assert.equal(await page.evaluate(() => !!window.bad), false);
          await record('inert' + i);
        }
      } else {
        const compose = async () => {
          await click('.mail-header .mail-primary');
          await L('dialog input[type=email]').first().fill('to@example.test');
          await L('textarea').fill('A & B\nC');
        };
        await compose();
        if (group === 'compose') {
          await record('plain');
          await L('dialog select[aria-label="' + ({ 'pt-BR': 'Formato da mensagem', en: 'Message format', it: 'Formato del messaggio' })[locale] + '"]').selectOption('html');
          assert.equal(await L('textarea').inputValue(), 'A &amp; B<br>\nC');
          await L('textarea').evaluate((el) => el.setSelectionRange(0, 1));
          await click('.mail-format-tools button:first-child');
          assert.equal(await L('textarea').evaluate((el) => el.selectionStart), 18);
          await record('html');
          await L('dialog select[aria-label="' + ({ 'pt-BR': 'Formato da mensagem', en: 'Message format', it: 'Formato del messaggio' })[locale] + '"]').selectOption('plain');
          await record('converted');
          const files = L('input[type=file][multiple]'),
            file = (size) => ({ name: 'data.txt', mimeType: 'text/plain', buffer: Buffer.alloc(size, 65) });
          await files.setInputFiles(file(2097153));
          await wait('dialog .mail-error:not(:empty)');
          await record('too-big');
          await files.setInputFiles(file(2097152));
          await wait('.mail-file-list li');
          await record('limit');
          await click('.mail-file-list button');
          await L('input[accept]:not([data-signature])').setInputFiles({ name: 'inline.png', mimeType: 'image/png', buffer: pixel });
          await wait('.mail-file-list li');
          await record('inline');
          await click('dialog [type=submit]');
          await record('review');
          assert.equal(await L('.mail-review-text img').count(), 1);
          await click('dialog .mail-actions button:first-child');
          await wait('textarea');
          await close();
          await compose();
          await page.reload();
          await wait('.mail-row');
          assert.equal(await L('dialog[open]').count(), 0);
          assert.equal(sends.length, 0);
        } else {
          await click('dialog [type=submit]');
          await wait('.mail-review-text');
          await record('review');
          const confirm = L('dialog .mail-primary');
          const id = await page.evaluate(() => window.reviewIds.at(-1));
          assert.ok(id, 'review must allocate requestId');
          {
            // Both checkouts require explicit confirmation.
            await confirm.press('Enter');
          }
          assert.equal(await page.evaluate(() => window.sendStarts), 0, 'send before confirmation');
          assert.equal(sends.length, 0, 'send before confirmation');
          const pending = group === 'late-rejected' ? pause(path => path.endsWith('/send')) : null;
          assert.equal(
            await confirm.evaluate((button) => {
              button.click();
              button.click();
              return window.sendStarts;
            }),
            1,
            'one send per review',
          );
          if (group === 'late-rejected') {
            try {
              await pending.seen;
              await close();
              if (replaceDraft) {
                await compose();
                await L('textarea').fill('Replacement draft');
              }
            } finally { await pending.resume(); }
            await wait('.mail-status.mail-error:not(:empty)');
            const expected = {
              'pt-BR': 'O servidor SMTP recusou o envio. Confira os dados antes de tentar novamente.',
              en: 'The SMTP server rejected the send. Review the details before trying again.',
              it: 'Il server SMTP ha rifiutato l’invio. Controlla i dati prima di riprovare.',
            };
            assert.equal(await L('.mail-status.mail-error').textContent(), expected[locale]);
            if (replaceDraft) {
              assert.ok(await L('dialog[open] textarea').isVisible());
              assert.equal(await L('textarea').inputValue(), 'Replacement draft');
              assert.equal(await L('dialog .mail-error').textContent(), '');
              variant = '-replacement';
            }
          } else {
            if (group === 'success') await wait('.mail-status:not(:empty)');
            else await wait('dialog .mail-error:not(:empty)');
            await page.waitForTimeout(100);
          }
          assert.equal(sends.length, 1);
          assert.equal(sends[0].requestId, id, 'stable review id');
          assert.ok(sends[0].confirmed === true);
          assert.match(sends[0].requestId, /^[a-f0-9-]{36}$/);
          if (group === 'late-rejected') {
            completed = locale + '-late-rejected' + variant;
          } else {
            if (group !== 'success') {
              assert.ok(await confirm.isDisabled());
              assert.equal(await L('dialog .mail-actions button').first().isDisabled(), group === 'uncertain');
            }
            if(group==='success')await L('.mail-dialog-content').waitFor({state:'detached'});
            await record('result');
          }
        }
      }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.violations), []);
    assert.ok(assets.includes('/assets/webmail-view.js'));
    assert.ok(!assets.includes('/assets/mail.js'));
    states.requests = hash(JSON.stringify(calls, (k, v) => (k === 'requestId' ? 'uuid' : v)));
    console.log(key, Object.keys(states).length - 1);
    return group === 'late-rejected' ? completed : states;
  } catch (e) {
    console.error(
      key,
      errors,
      calls.map((c) => c[1]),
    );
    throw e;
  } finally {
    await page.close();
  }
}
try {
  await mkdir(v.output, { recursive: true });
  await selfTest(browser);
  const frozen = JSON.parse(await readFile(fixture, 'utf8'));
  const completed = [];
  const baseline = v.base ? {} : frozen;
  for (const lang of v.locale ? [v.locale] : ['pt-BR', 'en', 'it'])
    for (const group of v.scenario ? [v.scenario] : groups) {
      const key = lang + '-' + group;
      if (group === 'account-recovery' || group === 'unified' || group === 'filing') {
        completed.push(await preview(v.head, (o) => exercise(o, 'head', lang, group)));
        continue;
      }
      if (group === 'late-rejected') {
        completed.push(await preview(v.head, (o) => exercise(o, 'head', lang, group)));
        completed.push(await preview(v.head, (o) => exercise(o, 'head', lang, group, true)));
        continue;
      }
      if (v.base) baseline[key] = await preview(v.base, (o) => exercise(o, 'base', lang, group));
      assert.deepEqual(await preview(v.head, (o) => exercise(o, 'head', lang, group)), baseline[key], key);
      completed.push(key);
    }
  await finish('webmail', frozen, completed, key => {
    const group = key.replace(/^(pt-BR|en|it)-/, '').replace(/-replacement$/, '');
    return (!v.locale || key.startsWith(v.locale + '-')) && (!v.scenario || group === v.scenario);
  });
} finally {
  await browser.close();
}
