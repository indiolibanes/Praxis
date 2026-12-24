import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import tls from 'node:tls';
import dns from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { createMailServer } from '../web/mail/server.mjs';
import { workerMailHost, workerSmtpTransport } from '../web/mail/worker-transport.mjs';

test('HTTP bridge streams authenticated responses and preserves gateway errors', async t => {
  const token = 'fixture-only-'.repeat(3);
  const server = createMailServer({token,accounts:new Map()});
  assert.equal(server.requestTimeout,20000);
  assert.equal(server.headersTimeout,5000);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:'+server.address().port+'/v1/mail';
  assert.equal((await fetch(url)).status,404);
  const request = key => fetch(url,{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
    body:JSON.stringify({account:'acct_fixture',action:'accounts'})});
  const denied = await request('invalid');
  assert.equal(denied.status,401);
  assert.equal(denied.headers.get('cache-control'),'private, no-store');
  const response = await request(token);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(await response.json(),{items:[],limit:5});
});

test('standalone server rejects invalid configuration without printing credentials', () => {
  const result = spawnSync(process.execPath,['web/mail/server.mjs'],{
    env:{PRAXIS_MAIL_GATEWAY_TOKEN:'fixture-invalid'},encoding:'utf8',timeout:5000});
  assert.equal(result.status,1);
  assert.equal(result.stdout,'');
  assert.equal(result.stderr,'Praxis mail gateway configuration is invalid.\n');
});

function stubBuiltin(t, module, method, replacement) {
  const mock = t.mock.method(module,method,replacement);
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
}

test('Worker validates all DNS answers but keeps the TLS hostname', async t => {
  const addresses = [{address:'8.8.8.8'}];
  stubBuiltin(t,dns,'lookup',async (host,options) => {
    assert.equal(host,'smtp.example.test');
    assert.deepEqual(options,{all:true});
    return addresses;
  });
  assert.equal(await workerMailHost('smtp.example.test'),'smtp.example.test');
  addresses.push({address:'127.0.0.1'});
  await assert.rejects(workerMailHost('smtp.example.test'),{message:'mail_server_invalid'});
});

for (const outcome of ['authorized','unverified','error','timeout']) {
  test('Worker SMTP socket handles '+outcome+' exactly once', t => {
    const socket = new EventEmitter();
    socket.authorized = outcome==='authorized';
    const destroyed = [];
    socket.destroy = error => { destroyed.push(error); if (error) socket.emit('error',error); };
    const endpoint = {host:'smtp.example.test',port:465,servername:'smtp.example.test'};
    stubBuiltin(t,tls,'connect',options => {
      assert.deepEqual(options,{...endpoint,rejectUnauthorized:true});
      return socket;
    });
    t.mock.method(nodemailer,'createTransport',options => options);
    t.mock.timers.enable({apis:['setTimeout']});
    const options = {...endpoint,connectionTimeout:5500,secure:true};
    const transport = workerSmtpTransport(options);
    const calls = [];
    transport.getSocket(options,(...args) => calls.push(args));
    t.mock.timers.tick(5499);
    assert.equal(calls.length,0);
    if (outcome==='error') socket.emit('error',new Error('fixture'));
    else if (outcome!=='timeout') socket.emit('secureConnect');
    t.mock.timers.tick(1);
    socket.emit('secureConnect');
    assert.equal(calls.length,1);
    assert.equal(socket.listenerCount('secureConnect'),0);
    assert.equal(socket.listenerCount('error'),0);
    if (socket.authorized) {
      assert.deepEqual(calls[0],[null,{connection:socket,secured:true}]);
      assert.equal(destroyed.length,0);
    } else {
      assert.ok(destroyed.length);
      assert.equal(calls[0].length,1);
      assert.equal(calls[0][0].message,({error:'fixture',unverified:'SMTP TLS peer was not verified',
        timeout:'SMTP TLS connection timed out'})[outcome]);
      if (outcome==='timeout') assert.equal(calls[0][0].code,'ETIMEDOUT');
    }
  });
}

// A synthetic submission server: plain until STARTTLS, then a second pair of streams.
function starttlsServer({ injected = '' } = {}) {
  const seen = { plain: [], secure: [], upgraded: false };
  const session = (log, greeting, answer) => {
    let controller;
    let data = false;
    const send = text => controller.enqueue(new TextEncoder().encode(text));
    return {
      readable: new ReadableStream({ start(value) { controller = value; if (greeting) send(greeting); } }),
      writable: new WritableStream({ write(chunk) {
        const text = new TextDecoder().decode(chunk);
        log.push(text);
        if (data) { if (text.endsWith('.\r\n')) { data = false; send('250 queued\r\n'); } return; }
        const response = answer(text);
        data = response.startsWith('354');
        send(response);
      } }),
      opened: Promise.resolve(),
      async close() {},
    };
  };
  const secure = () => session(seen.secure, '', line => line.startsWith('EHLO') ? '250-fixture\r\n250 AUTH PLAIN\r\n'
    : line.startsWith('AUTH') ? '235 ok\r\n' : line.startsWith('DATA') ? '354 go\r\n' : '250 ok\r\n');
  const plain = session(seen.plain, '220 fixture\r\n', line => line.startsWith('EHLO')
    ? '250-fixture\r\n250 STARTTLS\r\n' : '220 go ahead\r\n' + injected);
  plain.startTls = () => { seen.upgraded = true; return secure(); };
  return { seen, dial: async () => plain };
}
const submission = { host:'smtp.example.test', port:587, secure:false, requireTLS:true,
  auth:{user:'sender@example.test',pass:'fixture'}, connectionTimeout:2000, greetingTimeout:2000, socketTimeout:2000 };
const envelope = { from:'sender@example.test', to:['reader@example.test'] };

test('Worker SMTP upgrades with STARTTLS before authenticating and sending', async () => {
  const { seen, dial } = starttlsServer();
  const result = await workerSmtpTransport(submission,dial).sendMail({envelope,raw:'Subject: fixture\r\n\r\nBody\r\n'});
  assert.deepEqual(result.accepted,['reader@example.test']);
  assert.equal(seen.upgraded,true);
  assert.deepEqual(seen.plain,['EHLO [127.0.0.1]\r\n','STARTTLS\r\n']);
  assert.ok(seen.secure.some(line => line.startsWith('AUTH')));
});

test('Worker SMTP refuses data injected before the TLS upgrade', async () => {
  const { seen, dial } = starttlsServer({ injected:'250 injected\r\n' });
  await assert.rejects(workerSmtpTransport(submission,dial).sendMail({envelope,raw:'x'}),/STARTTLS/);
  assert.equal(seen.upgraded,false);
  assert.deepEqual(seen.secure,[]);
});
