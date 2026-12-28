import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('MCP Worker runtime accepts the redirect: "error" requests its code makes', () => {
  const config = readFileSync(new URL('../mcp/remote/wrangler.toml', import.meta.url), 'utf8');
  const date = /^compatibility_date = "([\d-]+)"/m.exec(config)[1];
  const flags = /^compatibility_flags = \[(.*)\]/m.exec(config)[1];
  assert.ok(date >= '2026-12-22' || flags.includes('"fetch_redirect_error"'));
});
