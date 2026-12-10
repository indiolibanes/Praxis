import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { consentPageHeaders } from './consent-page.mjs';

const chromium = process.env.PRAXIS_TEST_CHROMIUM || 'chromium';

async function waitFor(predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) return result;
    await delay(50);
  }
  throw new Error('Timed out waiting for the Chromium fixture');
}

test('native Chromium consent submits the expected Origin and follows the callback', {timeout:45000}, async t => {
  const installed = spawnSync(chromium,['--version']).status === 0;
  if (!installed && !process.env.PRAXIS_TEST_CHROMIUM) return t.skip('Chromium is not installed');
  assert.equal(installed,true);
  const profile = await mkdtemp(join(tmpdir(),'praxis-consent-chromium-'));
  const observed = new Map();
  const server = createServer((request,response) => {
    const currentOrigin = 'http://' + request.headers.host;
    const url = new URL(request.url,currentOrigin);
    const scenario = url.searchParams.get('case');
    if (url.pathname === '/callback') {
      observed.get(scenario).callback = true;
      observed.get(scenario).callbackReferrer = request.headers.referer;
      response.end('<h1>Callback received</h1>');
      return;
    }
    const callback = 'http://localhost:' + server.address().port + '/callback?case=' + scenario;
    if (request.method === 'POST') {
      observed.get(scenario).origin = request.headers.origin;
      if (request.headers.origin !== currentOrigin) {
        response.writeHead(403);
        response.end('Wrong Origin');
        return;
      }
      response.writeHead(303,{Location:callback,'Referrer-Policy':'no-referrer'});
      response.end();
      return;
    }
    observed.set(scenario,{callback:false});
    const headers = consentPageHeaders(callback);
    if (scenario === 'old-referrer') headers['Referrer-Policy'] = 'no-referrer';
    if (scenario === 'old-form-policy') headers['Content-Security-Policy'] = "default-src 'none'; form-action 'self'";
    headers['Content-Security-Policy'] += "; script-src 'nonce-test-fixture'";
    response.writeHead(200,headers);
    response.end(`<!doctype html><form method="post" action="/authorize?case=${scenario}">
      <button>Authorize</button></form>
      <script nonce="test-fixture">document.querySelector('button').click()</script>`);
  });
  server.listen(0);
  await once(server,'listening');
  const browser = spawn(chromium,[
    '--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run',
    '--disable-background-networking','--no-proxy-server','--user-data-dir=' + profile,
    '--remote-debugging-port=0','about:blank',
  ],{stdio:['ignore','ignore','pipe']});
  const exited = once(browser,'close');
  let stderr = '', socket;
  browser.stderr.setEncoding('utf8');
  browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const port = await waitFor(async () => {
      if (browser.exitCode !== null || browser.signalCode !== null) throw new Error('Chromium exited at startup: ' + stderr);
      try {
        const activePort = await readFile(join(profile,'DevToolsActivePort'),'utf8');
        return activePort.match(/^(\d+)\n\//)?.[1];
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }, 20000);
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await once(socket,'open');
    let seq = 0;
    const send = (method,params) => socket.send(JSON.stringify({id:++seq,method,params}));
    for (const scenario of ['old-referrer','old-form-policy','fixed']) {
      send('Page.navigate',{url:origin + '/authorize?case=' + scenario});
      await waitFor(() => observed.get(scenario)?.origin !== undefined);
      if (scenario === 'fixed') await waitFor(() => observed.get(scenario).callback);
      else await delay(250);
    }
    assert.deepEqual(observed.get('old-referrer'),{origin:'null',callback:false});
    assert.deepEqual(observed.get('old-form-policy'),{origin,callback:false});
    assert.deepEqual(observed.get('fixed'),{origin,callback:true,callbackReferrer:undefined});
  } finally {
    socket?.close();
    browser.kill();
    await exited;
    server.close();
    await rm(profile,{recursive:true,force:true,maxRetries:3});
  }
});
