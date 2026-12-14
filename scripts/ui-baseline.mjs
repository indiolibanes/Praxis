import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Paired runs use the last pre-cleanup React tree. Fixture generation belongs to historical checkouts only.
export function checkBaseline(cwd) {
  if (cwd === undefined) return;
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), 'e91616eb09a4d9f30cdcb4e1e65b10109d7c922219316442a0c6b300537af0d8');
  assert.equal(git('status', '--porcelain'), '', 'Build a clean Stage 9 checkout');
}
