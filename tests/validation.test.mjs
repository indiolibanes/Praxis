import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeJobUrl, validateApplication } from '../src/validation.mjs';
test('URL normalization removes tracking only and retains job-identifying parameters', () => {
  assert.equal(canonicalizeJobUrl('https://example.test/job?utm_source=feed&id=4&fbclid=x#details'), 'https://example.test/job?id=4');
  assert.equal(canonicalizeJobUrl('https://example.test/job?b=2&a=1'), canonicalizeJobUrl('https://example.test/job?a=1&b=2'));
});
test('rejects unsafe schemes, credentials and malformed URLs', () => {
  for (const value of ['javascript:alert(1)', 'https://u:p@example.test/', 'nope']) assert.throws(() => canonicalizeJobUrl(value));
});
test('validates required fields and never infers salary or employment attributes', () => {
  assert.deepEqual(validateApplication({company:' Example ',role:' Role '}), {company:'Example',role:'Role',status:'discovered',job_url:null,canonical_url:null});
  assert.throws(() => validateApplication({company:'',role:'Role'}));
  assert.throws(() => validateApplication({company:'X',role:'Role',status:'invented'}));
});
