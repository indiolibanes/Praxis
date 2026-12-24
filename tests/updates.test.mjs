import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAppLink, appPage } from '../src/updates.mjs';
import { updatesApi } from '../web/praxis/updates-api.mjs';

const env = { PRAXIS_UPDATES_ENABLED: 'true' };
const who = { account: 'acct_example', role: 'member' };
const url = 'https://praxis.indiolibanes.dev/api/praxis-updates/v1/latest';
const ask = (query, settings = env, identity = who) => updatesApi(new Request(url + query), settings, identity);

test('only the known sources are accepted', () => {
  assert.deepEqual(parseAppLink('https://github.com/example/app/releases'), { source: 'github', project: 'example/app' });
  assert.deepEqual(parseAppLink('https://gitlab.com/group/sub/app/-/releases'), { source: 'gitlab', project: 'group/sub/app' });
  assert.deepEqual(parseAppLink('https://play.google.com/store/apps/details?id=org.example.app'), { source: 'play', project: 'org.example.app' });
  for (const link of ['http://github.com/a/b', 'https://evil.example/a/b', 'https://github.com/a', 'text']) {
    assert.equal(parseAppLink(link), null, link);
  }
  assert.equal(appPage('codeberg', 'a/b'), 'https://codeberg.org/a/b/releases');
});

test('the route fails closed and never asks an arbitrary address', async context => {
  const calls = [];
  context.mock.method(globalThis, 'fetch', async target => { calls.push(String(target)); return new Response('', { status: 404 }); });
  assert.equal((await ask('?app=github:a/b', {})).status, 503);
  assert.equal((await ask('?app=github:a/b', env, { account: 'acct_example', role: 'reader' })).status, 403);
  for (const query of ['', '?app=github:a/..', '?app=play:org.example.app', '?app=ftp:a/b', '?app=github:a/b&x=1',
    '?' + Array(21).fill('app=github:a/b').join('&')]) {
    assert.equal((await ask(query)).status, 400, query);
  }
  assert.deepEqual(calls, []);
});

test('a release is reduced to its version and APK files, and the token stays with GitHub', async context => {
  const seen = [];
  context.mock.method(globalThis, 'fetch', async (target, options) => {
    seen.push([String(target), options.headers.Authorization]);
    if (String(target).startsWith('https://codeberg.org/')) return new Response('', { status: 429 });
    return Response.json({ tag_name: 'v2.0', published_at: '2026-01-01T00:00:00Z', assets: [
      { name: 'app.apk', browser_download_url: 'https://github.com/a/b/releases/download/v2.0/app.apk' },
      { name: 'notes.txt', browser_download_url: 'https://github.com/a/b/releases/download/v2.0/notes.txt' },
    ] });
  });
  const response = await ask('?app=github:a/b&app=codeberg:c/d', { ...env, PRAXIS_UPDATES_GITHUB_TOKEN: 'synthetic' });
  const { results } = await response.json();
  assert.equal(results['github:a/b'].version, 'v2.0');
  assert.deepEqual(results['github:a/b'].files.map(file => file.name), ['app.apk']);
  assert.deepEqual(results['codeberg:c/d'], { error: 'source_limited' });
  assert.deepEqual(seen.map(([, token]) => token), ['Bearer synthetic', undefined]);
});
