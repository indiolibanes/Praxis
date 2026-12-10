import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocked, buildPackage, looksBinary, redact } from '../web/share/src/scripts/praxis-handoff-core.js';

test('credential files never enter the package', () => {
  for (const name of ['.env', 'app/.env.production', '.dev.vars', 'server.pem', 'id_ed25519', 'credentials-prod.json']) assert.equal(blocked(name), true, name);
  for (const name of ['index.js', 'README.md', 'environment.ts']) assert.equal(blocked(name), false, name);
});

test('secrets are redacted from requests and files', () => {
  const google = 'AIza' + 'A'.repeat(35);
  const github = 'ghp_' + 'b'.repeat(36);
  const pem = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----';
  const { text, count } = redact(`key=${google}\n${github}\n${pem}\npassword: "hunter2hunter2"`);
  assert.equal(count, 4);
  for (const secret of [google, github, 'abc', 'hunter2hunter2']) assert.equal(text.includes(secret), false);
});

test('package lists files, fences them safely and reports skipped ones', () => {
  const result = buildPackage({
    request: 'Por que falha?', template: 'debug',
    files: [{ name: 'src/a.js', text: 'const s = "```";\n' }],
    skipped: [{ name: 'photo.png', reason: 'imagem' }],
  });
  assert.match(result.text, /^# Pedido/);
  assert.match(result.text, /- `src\/a\.js`/);
  assert.match(result.text, /````javascript\nconst s = "```";\n````/);
  assert.match(result.text, /photo\.png`: imagem/);
  assert.equal(result.tooLarge, false);
  assert.ok(result.tokens > 0);
});

test('binary detection looks for NUL bytes', () => {
  assert.equal(looksBinary(new Uint8Array([72, 105, 0, 1])), true);
  assert.equal(looksBinary(new TextEncoder().encode('texto comum')), false);
});
