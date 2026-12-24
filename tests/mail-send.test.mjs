import test from 'node:test';
import assert from 'node:assert/strict';
import { sendAction, sendInput } from '../src/webmail-contract.mjs';
import { createWorkspaceMail } from '../web/mail/workspace.mjs';

const base = { to: 'a@example.test', subject: 's', text: 'hello', confirmed: true, requestId: '00000000-0000-4000-8000-000000000001' };

test('new send features use an action that older gateways reject', () => {
  assert.equal(sendAction(base), 'send');
  assert.equal(sendAction({ ...base, html: '<p>x</p>' }), 'send-rich');
  for (const extra of [{ cc: 'b@example.test' }, { bcc: 'b@example.test' }, { fromName: 'Name' }, { to: 'a@example.test,b@example.test' }]) {
    assert.equal(sendAction({ ...base, ...extra }), 'send-v2');
    assert.throws(() => sendInput({ ...base, ...extra }));
  }
});

test('recipients are validated one by one and limited', () => {
  const result = sendInput({ ...base, to: 'a@example.test; b@example.test', bcc: 'c@example.test', fromName: ' Name ' }, true);
  assert.equal(result.to, 'a@example.test, b@example.test');
  assert.equal(result.bcc, 'c@example.test');
  assert.equal(result.fromName, 'Name');
  for (const extra of [{ to: '' }, { cc: 'not-an-address' }, { bcc: 'a@example.test\r\nX: y' }, { fromName: 'a\nb' },
    { to: Array.from({ length: 21 }, (_, i) => 'r' + i + '@example.test').join(',') }]) {
    assert.throws(() => sendInput({ ...base, ...extra }, true));
  }
});

test('hidden recipients are delivered but not written into the message, and refusals are reported', async () => {
  let sent;
  const workspace = createWorkspaceMail({
    resolve: async () => '8.8.8.8',
    smtp: () => ({ sendMail: async (message) => { sent = message; return { accepted: ['a@example.test'], rejected: ['b@example.test'] }; } }),
  });
  const box = { email: 'me@example.test', settings: { imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true }, serverSavesSent: true, smtpUser: 'me', smtpPassword: 'synthetic' } };
  const draft = sendInput({ ...base, cc: 'b@example.test', bcc: 'hidden@example.test', fromName: 'Sender Name' }, true);
  const result = await workspace('send-v2', box, draft);
  assert.deepEqual(result, { sentCopy: true, rejected: ['b@example.test'] });
  const raw = sent.raw.toString();
  assert.match(raw, /^From: Sender Name <me@example\.test>/m);
  assert.match(raw, /^Cc: b@example\.test/m);
  assert.doesNotMatch(raw, /hidden@example\.test/);
  assert.ok(sent.envelope.to.includes('hidden@example.test'));
});
