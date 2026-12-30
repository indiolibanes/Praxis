import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { onRequest } from '../web/praxis/functions/_middleware.js';

const env = { PRAXIS_PRODUCTION_BRANCH: 'main', CF_PAGES_BRANCH: 'main' };
const call = (path, { method = 'GET', host = 'https://praxis.indiolibanes.dev', overrides = {} } = {}) => {
  const served = [];
  return onRequest({ request: new Request(host + path, { method }), env: { ...env, ...overrides }, data: {},
    next: async (request) => { served.push(request ? new URL(request.url).pathname : path); return new Response('page'); },
  }).then((response) => ({ response, served }));
};

test('only the bare root, its styles, script, mark and fonts are public', async () => {
  for (const [path, file] of [['/', '/home/'], ['/privacy', '/home/privacy'], ['/terms', '/home/terms'], ['/home/home.css', '/home/home.css'], ['/home/home.js', '/home/home.js'], ['/home/mark.svg', '/home/mark.svg'],
    ['/home/fonts.css', '/home/fonts.css'], ['/assets/font-atkinson-regular.woff', '/assets/font-atkinson-regular.woff']]) {
    const { response, served } = await call(path);
    assert.equal(response.status, 200);
    assert.deepEqual(served, [file]);
    assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  }
  for (const path of ['/app', '/webmail', '/assets/standalone.js', '/api/praxis/v1/session', '/home/other.js']) {
    const { response, served } = await call(path);
    assert.ok(response.status >= 400, path);
    assert.deepEqual(served, []);
  }
});

test('the welcome page fails closed off the production site and for writes', async () => {
  for (const options of [{ host: 'https://preview.praxis.pages.dev' }, { overrides: { CF_PAGES_BRANCH: 'other' } }, { method: 'POST' }]) {
    const { response, served } = await call('/', options);
    assert.ok(response.status >= 400);
    assert.deepEqual(served, []);
  }
});

test('saved root links move to the signed-in address', async () => {
  assert.equal((await call('/?view=radar&lang=en')).response.headers.get('location'), '/app?view=radar&lang=en');
  assert.equal((await call('/?view=mail')).response.headers.get('location'), '/webmail');
});

test('every welcome page string is translated to English and Italian', async () => {
  const [html, script] = await Promise.all(['index.html', 'home.js'].map(name =>
    readFile(new URL('../web/praxis/home/' + name, import.meta.url), 'utf8')));
  const keys = [...new Set([...html.matchAll(/data-i18n="(\w+)"/g)].map(match => match[1]))].sort();
  for (const lang of ['en', 'it']) {
    const block = new RegExp('^  ' + lang + ': \\{\\n([\\s\\S]*?)^  \\},', 'm').exec(script)[1];
    assert.deepEqual([...block.matchAll(/(\w+): '/g)].map(match => match[1]).sort(), keys, lang);
  }
});
