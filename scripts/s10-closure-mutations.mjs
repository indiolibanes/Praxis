// Synthetic counterexamples run only on the evidence branch. No mutant is committed to the candidate.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const group = process.argv[2], out = resolve(process.argv[3]);
mkdirSync(out, { recursive: true });
const rows = [];
const run = (args, name, expected = 0, signal) => {
  const p = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 480000, maxBuffer: 20 * 1024 * 1024 });
  const log = (p.stdout || '') + (p.stderr || '');
  writeFileSync(out + '/' + name + '.log', log);
  if (expected === 0) assert.equal(p.status, 0, name + ': unmutated control must pass');
  else {
    assert.ok(p.status !== null && p.status !== 0, name + ': mutant survived or did not execute');
    assert.match(log, signal, name + ': failed for a different reason');
  }
  rows.push({ name, command: ['node', ...args], exit: p.status, expected, detectedBy: signal?.source ?? 'passing control' });
  writeFileSync(out + '/mutations.json', JSON.stringify(rows, null, 2) + '\n');
};
const replace = (s, from, to) => { assert.equal(s.split(from).length, 2, 'one mutation site: ' + from); return s.replace(from, to); };
const mutate = (name, path, change, args, signal, rebuild = false) => {
  const original = readFileSync(path);
  try {
    const next = change(original.toString());
    if (next === null) rmSync(path); else writeFileSync(path, next);
    if (rebuild) run(['scripts/build-pages.mjs'], name + '-build');
    run(args, name, 1, signal);
  } finally {
    writeFileSync(path, original);
    if (rebuild) run(['scripts/build-pages.mjs'], name + '-restore');
  }
};
const cleanup = ['--test', 'tests/react-cleanup.test.mjs'];
const mail = (locale = 'pt-BR', scenario = 'success', label = 'mail') => ['scripts/ui-webmail-check.mjs', '--verify', '--locale', locale, '--scenario', scenario, '--output', out + '/' + label];
if (group === 'static') {
  run(cleanup, 'cleanup-control');
  mutate('deleted-import', 'ui/Shell.tsx', s => 'import "./LegacyMount";\n' + s,
    ['scripts/build-pages.mjs'], /Could not resolve.*LegacyMount/);
  mutate('manifest-id', 'web/praxis/radar.webmanifest', s => replace(s, '/personal-radar', '/different-install'), cleanup, /installation identity and notification scope/);
  mutate('removed-assertion', 'scripts/ui-shell-check.mjs', s => replace(s, 'assert.deepEqual(modules, [], name);', ''), cleanup, /cannot opt out of the full asset checks/);
  mutate('regenerated-reference', 'tests/webmail-observations.json', s => s + ' ', cleanup, /four reviewed browser references are immutable/);
  mutate('deleted-doc-link', 'README.md', s => s + '\n[Retired entry](web/praxis/mail.js)\n', cleanup, /current project instructions link to existing local files/);
  run(cleanup, 'cleanup-restored');
} else if (group === 'browser') {
  run(['scripts/ui-check.mjs'], 'browser-control');
  mutate('missing-service-worker', 'web/praxis/dist/watchdog-sw.js', () => null, ['scripts/ui-check.mjs'], /watchdog-sw\.js/);
  mutate('changed-csp', 'web/praxis/functions/_middleware.js', s => replace(s, "script-src 'self'", "script-src 'self' 'unsafe-inline'"), ['scripts/ui-check.mjs'], /content-security-policy/);
  mutate('removed-route-entry', 'web/praxis/dist/assets/standalone.js', s => s + '\nimport("./praxis.js");\n', ['scripts/ui-equivalence.mjs', out + '/removed-route', '--verify'], /404|Failed to fetch|console|pageerror|error/i);
  run(['scripts/ui-check.mjs'], 'browser-restored');
} else if (group === 'text') {
  for (const locale of ['pt-BR', 'en', 'it']) {
    run(mail(locale, 'accounts', 'text-control-' + locale), 'text-control-' + locale);
    mutate('missing-text-' + locale, 'ui/Webmail.tsx', s => replace(s, '{s.accountsHint}', '{""}'),
      mail(locale, 'accounts', 'missing-text-' + locale), /AssertionError|ERR_ASSERTION/, true);
  }
} else if (group === 'send') {
  run(mail(), 'send-control');
  mutate('enter-guard', 'ui/MailCompose.tsx', s => replace(s, "if (e.key === 'Enter') e.preventDefault();", ''), mail('pt-BR', 'success', 'enter-guard'), /send before confirmation/, true);
  mutate('single-use-claim', 'ui/MailCompose.tsx', s => replace(s, 'claimed.current = true;', 'claimed.current = false;'), mail('pt-BR', 'success', 'single-use-claim'), /one send per review/, true);
  mutate('stable-review-id', 'ui/MailCompose.tsx', s => replace(s, '        requestId,', '        requestId: crypto.randomUUID(),'), mail('pt-BR', 'success', 'stable-review-id'), /stable review id/, true);
  run(mail('pt-BR', 'success', 'send-restored'), 'send-restored');
} else throw Error('Unknown task ' + group);
console.log(group, rows.filter(r => r.expected === 1).length, 'mutants detected by the expected check');
