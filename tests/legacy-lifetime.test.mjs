import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['ui/lifetime.ts'], write: false, format: 'esm' });
const { mountOnce } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const tick = () => new Promise(resolve => setImmediate(resolve));

test('effect replay starts once, a real remount reports and late work cannot paint silently', async t => {
  const errors = [];
  let mutation;
  const previous = { reportError: globalThis.reportError, MutationObserver: globalThis.MutationObserver };
  t.after(() => Object.assign(globalThis, previous));
  globalThis.reportError = error => errors.push(error.message);
  globalThis.MutationObserver = class {
    constructor(callback) { mutation = callback; }
    observe() {}
    disconnect() {}
  };
  const host = { ownerDocument: {}, hidden: false };
  let starts = 0;
  let finish;
  const start = () => { starts++; return new Promise(resolve => { finish = resolve; }); };
  mountOnce(host, start)();
  const stop = mountOnce(host, start);
  await tick();
  assert.equal(starts, 1);
  stop();
  mountOnce({ ...host }, start);
  await tick();
  assert.equal(starts, 1);
  assert.match(errors.shift(), /already mounted/);
  finish();
  await tick();
  assert.match(errors.shift(), /after unmount/);
  assert.equal(host.hidden, true);
  const other = { ownerDocument: {} };
  const cleanup = mountOnce(other, async () => {});
  await tick();
  cleanup();
  mutation();
  assert.match(errors.shift(), /after unmount/);
  assert.equal(other.hidden, true);
  assert.equal(errors.length, 0);
});
