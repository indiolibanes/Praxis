import { extra, finish } from './ui-coverage.mjs';
import { checkBaseline } from './ui-baseline.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { uploads, word } from './ui-radar-cases.mjs';

const { values } = parseArgs({ options: {
  head: { type: 'string', default: '.' }, base: { type: 'string' },
  verify: { type: 'boolean' },
  scenario: { type: 'string' }, output: { type: 'string', default: 'dist/radar-scenarios' },
} });
checkBaseline(values.base);
assert.ok(values.verify || values.base);
const fixture = new URL('../tests/radar-observations.json', import.meta.url);
const digest = data => createHash('sha256').update(data).digest('hex');
const api = '/api/praxis-radar/v1/';
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });

const scenarios = new Map();

async function preview(tree, member, run) {
  const child = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent', ...(member ? ['--member'] : [])],
    { cwd: resolve(tree), stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PRAXIS_PREVIEW_NOW: '2026-06-15T15:00:00Z' } });
  const lines = createInterface({ input: child.stdout });
  try {
    const [origin] = await once(lines, 'line', { signal: AbortSignal.timeout(15000) });
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    return await run(origin);
  } finally { lines.close(); child.kill(); }
}

async function record(origin, name, run, splitUnzip) {
  const page = await browser.newPage({ locale: 'pt-BR', reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  const trace = [], assets = [], errors = [], states = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', m => {
    if (m.type() === 'warning' && m.text() !== 'Warning: UnknownErrorException: Ensure that the `standardFontDataUrl` API parameter is provided.') errors.push(m.text());
  });
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', e => window.violations.push(e.violatedDirective));
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  let storedResponse = false;
  page.on('response', response => {
    if (response.url() === origin + api + 'resume' && response.request().method() === 'PUT' && response.ok()) storedResponse = true;
  });
  page.on('request', req => {
    const path = req.url().slice(origin.length);
    if (path.startsWith('/assets/')) assets.push(path.slice(8));
    if (path.startsWith('/assets/radar-') && !storedResponse) errors.push('Extraction before successful upload');
    if (!path.startsWith('/api/')) return;
    const h = req.headers();
    trace.push([req.method(), path, h.accept, h['content-type'] || '', h['x-praxis-filename'] || '',
      digest(req.postDataBuffer() ?? '')]);
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const status = page.locator('[data-praxis-results] p[role=status]');
  const ready = async () => page.locator('input[type=file]:enabled').waitFor();
  const field = page.locator('input[type=file]');
  const skills = page.getByLabel('Competências para priorizar');
  const capture = async () => {
    const dom = await page.evaluate(() => {
      function tree(node) {
        const attrs = [...node.attributes].filter(a => !['value','checked','selected'].includes(a.name))
          .map(a => [a.name, a.value]).sort();
        const value = node.matches('input,select,option') ? [node.value, Boolean(node.checked)] : null;
        return [node.localName, attrs, value, [...node.children].map(tree), node.textContent];
      }
      return [document.title, document.querySelector('[data-praxis-radar]').getAttribute('aria-current'),
        ...['message','results','mode','account','actions'].map(key => tree(document.querySelector('[data-praxis-' + key + ']')))];
    });
    states.push(digest(JSON.stringify(dom)));
  };
  const load = async () => {
    await page.goto(origin + '/?view=radar');
    await ready();
    assert.deepEqual(trace.map(r => r.slice(0, 2)), [['GET','/api/praxis/v1/session'], ['GET',api + 'profile']]);
    assert.equal(await page.title(), 'Radar Pessoal · Praxis');
    assert.equal(await page.locator('[data-praxis-radar]').getAttribute('aria-current'), 'page');
    assert.ok(!assets.some(a => /^radar-/.test(a)));
  };
  const stored = async () => {
    const result = await page.request.get(origin + api + 'resume');
    if (result.status() === 404) return null;
    assert.equal(result.status(), 200);
    return digest(await result.body());
  };
  const upload = async (name, buffer) => {
    const n = trace.length;
    await field.setInputFiles(buffer ? { name, mimeType: 'application/octet-stream', buffer } : []);
    assert.equal(trace.length, n);
    await button('Salvar currículo').click();
    await ready();
  };
  try {
    const completed = await run({ page, origin, load, button, status, ready, field, skills, capture, trace, assets, stored, upload, splitUnzip });
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.violations), []);
    assert.equal(assets.filter(a => a === 'personal-radar.js').length, 1);
    assert.equal(assets.filter(a => a === 'radar.js').length, 0);
    assert.ok(!assets.includes('praxis.js'));
    return extra('radar', name) ? { states, trace, completed } : { states, trace };
  } finally { await page.close(); }
}

for (const [id, name, make, code, message, suggested] of uploads) {
  for (const replace of [false, true]) {
    scenarios.set((replace ? 'replace-' : 'initial-') + id, async ctx => {
      const { page, origin, load, upload, stored, assets, trace, status, button, skills, capture, splitUnzip } = ctx;
      await load();
      const previous = word('NR-35');
      if (replace) await upload('prior.docx', previous);
      const before = await stored();
      assert.equal(before, replace ? digest(previous) : null);
      if (code === 503) await page.route('**/v1/resume', route =>
        route.fulfill({ status: 503, json: { error: 'service_unavailable' } }));
      const start = trace.length;
      const modules = assets.length;
      const file = make?.();
      const [response] = await Promise.all([
        code && page.waitForResponse(r => r.url() === origin + api + 'resume'),
        upload(name, file),
      ]);
      if (code) {
        assert.equal(response.status(), code);
        assert.deepEqual(trace[start], ['PUT', api + 'resume', 'application/json',
          /\.pdf$/i.test(name) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          encodeURIComponent(name), digest(file)]);
      }
      assert.equal(trace.length, start + Number(Boolean(code)));
      assert.equal(await status.innerText(), message);
      assert.equal(await stored(), code === 200 ? digest(file) : before);
      const link = page.locator('a[href="' + api + 'resume"]');
      assert.deepEqual(await link.allTextContents(), code === 200 ? ['Baixar ' + name] : replace ? ['Baixar prior.docx'] : []);
      const panel = code === 200 ? suggested : replace && 'NR-35';
      assert.deepEqual(await page.locator('.praxis-radar section div p').allTextContents(),
        panel ? ['Encontramos no currículo: ' + panel + '. Usar sugestões'] : []);
      const chunks = assets.slice(modules).filter(a => a.startsWith('radar-'));
      const pdf = code === 200 && /\.pdf$/i.test(name);
      assert.equal(chunks.includes('radar-pdf.mjs'), pdf);
      if (!replace) {
        assert.equal(chunks.includes('radar-extract.js'), code === 200);
        // Only the Stage 9 build shares a separate unzip helper.
        assert.equal(chunks.filter(name => /^radar-[A-Z0-9]+\.js$/.test(name)).length,
          code !== 200 ? 0 : Number(pdf) + Number(splitUnzip));
      }
      if (code !== 200) assert.deepEqual(chunks, []);
      await capture();
      if (suggested) {
        await skills.fill(['nr-10', 'NR-10', ...Array.from({ length: 17 }, (_, i) => 'X' + i)].join(', '));
        const old = await skills.inputValue();
        await button('Usar sugestões').click();
        assert.equal(await skills.inputValue(), id === 'catalog' ? old + ', NR-35' : old);
        assert.equal(trace.length, start + 1);
        await capture();
      }
    });
  }
}

for (const role of ['owner', 'editor', 'reader', 'unknown', 'pilot-off', 'no-bucket']) {
  scenarios.set(role, async ({ page, origin, trace, capture }) => {
    if (role !== 'owner') await page.route('**/v1/session', async route => {
      const response = await route.fetch();
      const session = await response.json();
      session.roles.praxis = role.includes('-') ? 'member' : role;
      session.personalRadar = false;
      await route.fulfill({ response, json: session });
    });
    await page.goto(origin + '/?view=radar');
    await page.getByText('Voltar para a Praxis').waitFor();
    assert.equal(await page.locator('[data-praxis-radar]').getAttribute('aria-current'), null);
    assert.equal(await page.locator('nav [aria-current]').count(), 0);
    assert.equal(await page.locator('form,input[type=file]').count(), 0);
    assert.equal(trace.length, 1);
    await capture();
  });
}

scenarios.set('search', async ({ page, load, button, capture, trace, status }) => {
  await load();
  await capture();
  const roles = page.getByLabel('Cargos, separados');
  const save = button('Salvar busca e alertas');
  await roles.fill(' , ');
  await save.click();
  assert.equal(trace.length, 2);
  assert.equal(await status.innerText(), 'Informe um cargo, um estado e um tipo de trabalho.');
  await roles.fill('  técnico, exemplo ');
  await page.getByLabel('Receber resumo').check();
  for (const turn of [1, 2]) {
    if (turn === 2) await page.route('**/v1/profile', route => route.request().method() === 'GET'
      ? route.fulfill({ status: 503, json: { error: 'service_unavailable' } }) : route.continue());
    const get = page.waitForResponse(r => r.url().endsWith('/v1/profile') && r.request().method() === 'GET');
    await save.click();
    await get;
    await page.locator('button[type=submit]:enabled').waitFor();
    assert.equal(trace.length, 2 + 2 * turn);
    assert.equal(trace.at(-2)[0], 'PUT');
    assert.equal(trace.at(-1)[0], 'GET');
    await capture();
  }
  await page.getByText('Recarregue a página para ver os resultados com os novos filtros.').waitFor();
});

scenarios.set('conflict', async ({ page, origin, load, button, status, capture, trace }) => {
  await load();
  const other = await browser.newPage();
  try {
    await other.goto(origin + '/?view=radar');
    await other.getByText('Salvar busca e alertas').click();
    await other.getByText('Busca salva. Resumo diário pausado.').waitFor();
    await button('Salvar busca e alertas').click();
    await page.getByText('O perfil mudou em outra aba. Recarregue a página antes de salvar.').waitFor();
    assert.equal(trace.length, 3);
    assert.ok(await button('Salvar busca e alertas').isEnabled());
    await capture();
  } finally { await other.close(); }
});

scenarios.set('remove', async ({ page, load, upload, stored, button, status, capture, trace }) => {
  await load();
  const file = word('SEP');
  await upload('remove.docx', file);
  assert.equal(await stored(), digest(file));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByText('Baixar remove.docx').click()]);
  assert.equal(digest(await readFile(await dl.path())), digest(file));
  await button('Remover currículo').click();
  await page.getByText('Currículo removido.').waitFor();
  assert.equal(await stored(), null);
  assert.equal(trace.at(-1)[0], 'DELETE');
  await capture();
});

// Hold the actual response after the handler commits. A second file write
// must be impossible until the first result is visible (owner decision R02).
for (const method of ['PUT', 'DELETE']) {
  scenarios.set('pending-' + method.toLowerCase(), async ctx => {
    const { page, load, field, upload, ready, button, stored, trace, capture } = ctx;
    await load();
    const prior = word('NR-10');
    const next = word('SEP');
    await upload('prior.docx', prior);
    await field.setInputFiles({ name: 'next.docx', mimeType: 'application/octet-stream', buffer: next });
    const save = button('Salvar currículo');
    const remove = button('Remover currículo');
    const replacing = method === 'PUT';
    for (const fail of [true, false]) {
      const started = Promise.withResolvers();
      const release = Promise.withResolvers();
      const count = trace.length;
      await page.route('**/v1/resume', async route => {
        const response = fail ? undefined : await route.fetch();
        started.resolve(response?.status());
        await release.promise;
        if (fail) await route.fulfill({ status: 503, json: { error: 'service_unavailable' } });
        else await route.fulfill({ response });
      }, { times: 1 });
      const done = page.waitForResponse(r => r.url().endsWith('/v1/resume') && r.request().method() === method);
      try {
        await (replacing ? save : remove).click();
        const code = await Promise.race([started.promise, done.then(() => assert.fail('Unexpected early response'))]);
        assert.equal(code, fail ? undefined : 200);
        assert.equal(await save.isDisabled(), true, 'upload during ' + method);
        assert.equal(await remove.isDisabled(), true, 'remove during ' + method);
        assert.equal(await field.isDisabled(), true, 'picker during ' + method);
        {
          await (replacing ? remove : save).evaluate(node => node.click());
          assert.ok(await button('Salvar busca e alertas').isEnabled());
        }
        assert.equal(await stored(), fail ? digest(prior) : replacing ? digest(next) : null);
        assert.equal(trace.length, count + 1);
      } finally {
        release.resolve();
        await done;
      }
      if (fail) await page.getByText('O serviço está temporariamente indisponível.').waitFor();
      else await page.getByText(replacing ? 'Baixar next.docx' : 'Currículo removido.').waitFor();
      await ready();
      assert.ok(await save.isEnabled());
      if (fail || replacing) assert.ok(await remove.isEnabled());
      assert.equal(trace.length, count + 1);
      assert.equal(await stored(), fail ? digest(prior) : replacing ? digest(next) : null);
      await capture();
    }
  });
}

scenarios.set('retired', async ({ page, load, field, button, stored, ready, trace }) => {
  await load();
  const hold = Promise.withResolvers();
  const started = Promise.withResolvers();
  await page.route('**/assets/radar-*.js', async route => {
    started.resolve();
    await hold.promise;
    await route.continue();
  });
  try {
    await field.setInputFiles({ name: 'old.docx', buffer: word('SEP'), mimeType: 'application/octet-stream' });
    await button('Salvar currículo').click();
    await Promise.race([started.promise, page.waitForTimeout(5000)]);
    assert.ok(await field.isDisabled());
    await button('Remover currículo').click();
    await page.getByText('Currículo removido.').waitFor();
  } finally { hold.resolve(); }
  await ready();
  assert.equal(await stored(), null);
  assert.equal(await button('Usar sugestões').count(), 0);
  assert.equal(await page.locator('.praxis-radar p[role=status]').innerText(), 'Currículo removido.');
});

scenarios.set('failed-removal-during-extraction', async ({ page, load, field, button, stored, ready, trace }) => {
  await load();
  const hold = Promise.withResolvers();
  const started = Promise.withResolvers();
  await page.route('**/assets/radar-*.js', async route => {
    started.resolve();
    await hold.promise;
    await route.continue();
  });
  await page.route('**/v1/resume', route => route.request().method() === 'DELETE'
    ? route.fulfill({ status: 503, json: { error: 'service_unavailable' } })
    : route.fallback());
  try {
    await field.setInputFiles({ name: 'old.docx', buffer: word('SEP'), mimeType: 'application/octet-stream' });
    await button('Salvar currículo').click();
    await started.promise;
    assert.ok(await field.isDisabled());
    await button('Remover currículo').click();
    await page.getByText('O serviço está temporariamente indisponível.').waitFor();
  } finally { hold.resolve(); }
  await ready();
  assert.equal(await stored(), digest(word('SEP')));
  await button('Usar sugestões').waitFor();
  assert.equal(await page.locator('.praxis-radar p[role=status]').innerText(), 'O serviço está temporariamente indisponível.');
  return 'failed-removal-during-extraction';
});

async function collect(tree, label) {
  const result = {};
  {
    const entry = await readFile(resolve(tree, 'web/praxis/dist/assets/personal-radar.js'));
    const pdf = await readFile(resolve(tree, 'web/praxis/dist/assets/radar-extract.js'), 'utf8');
    assert.ok(entry.length < 100_000 && !entry.includes('GlobalWorkerOptions'), 'PDF.js bundled in route');
    assert.match(pdf, /import\("\.\/radar-[A-Z0-9]+\.js"\)/);
  }
  for (const [name, run] of scenarios) {
    if (values.scenario && name !== values.scenario) continue;
    if (label === 'base' && extra('radar', name)) continue;
    console.log(label, name);
    result[name] = await preview(tree, name !== 'owner', origin => record(origin, name, run, label === 'base'));
  }
  assert.ok(Object.keys(result).length || (label === 'base' && extra('radar', values.scenario)));
  await mkdir(values.output, { recursive: true });
  await writeFile(resolve(values.output, label + '.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}
try {
  const frozen = JSON.parse(await readFile(fixture, 'utf8'));
  const selected = key => !values.scenario || key === values.scenario;
  const expected = values.base ? await collect(values.base, 'base') : frozen;
  const actual = await collect(values.head, 'head');
  const keys = Object.keys(frozen).filter(selected);
  if (values.base) assert.deepEqual(Object.keys(expected), keys, 'Stage 9 comparison coverage');
  assert.deepEqual(Object.keys(actual).filter(key => !extra('radar', key)), keys);
  for (const key of keys) assert.deepEqual(actual[key], expected[key], key);
  const completed = Object.keys(actual).map(key => extra('radar', key) ? actual[key].completed : key);
  await finish('radar', frozen, completed, selected);
} finally { await browser.close(); }
