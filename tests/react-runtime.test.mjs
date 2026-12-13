import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Route entries import React from the shared standalone-runtime.js, which re-exports names one by one. A name it does
// not re-export passes typecheck and the build, then fails at module link time in the browser (audit finding S5-05).
const ui = new URL('../ui/', import.meta.url);
const runtime = readFileSync(new URL('browser-runtime.ts', ui), 'utf8');
const exported = new Set([...runtime.matchAll(/export\s*\{([^}]*)\}\s*from\s*['"](?:react|react\/jsx-runtime|react-dom\/client)['"]/g)]
  .flatMap(([, names]) => names.split(',').map(name => name.trim().split(/\s+as\s+/).pop()).filter(Boolean)));

export function missingRuntimeExports(source) {
  const missing = [];
  for (const [, clause] of source.matchAll(/import\s+(?!type\b)([^;]*?)\s+from\s*['"](?:react|react\/jsx-runtime|react-dom\/client)['"]/g)) {
    const named = clause.match(/\{([^}]*)\}/)?.[1] ?? '';
    if (/^\s*[A-Za-z_$][\w$]*\s*(,|$)/.test(clause) && !exported.has('default')) missing.push('default');
    for (const part of named.split(',')) {
      const name = part.trim();
      if (!name || name.startsWith('type ')) continue;
      const imported = name.split(/\s+as\s+/)[0].trim();
      if (!exported.has(imported)) missing.push(imported);
    }
  }
  return missing;
}

test('every React value imported under ui/ is re-exported by the shared runtime', () => {
  const files = readdirSync(ui, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(tsx?|mjs|js)$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name))
    .filter(path => path !== fileURLToPath(new URL('browser-runtime.ts', ui)));
  const missing = files.flatMap(name => missingRuntimeExports(readFileSync(name, 'utf8')).map(value => name + ': ' + value));
  assert.deepEqual(missing, []);
});

test('the runtime check catches a planted import', () => {
  assert.deepEqual(missingRuntimeExports("import { useMemo, useState, type ReactNode } from 'react';"), ['useMemo']);
  assert.deepEqual(missingRuntimeExports("import { flushSync } from 'react-dom/client';"), ['flushSync']);
  assert.deepEqual(missingRuntimeExports("import type { Ref } from 'react';"), []);
});
