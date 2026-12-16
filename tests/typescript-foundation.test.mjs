import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { promisify } from 'node:util';

// `npm run typecheck` passing only proves the code satisfies the declarations. These tests pin what makes that
// result mean something: the strictness options, the official React declarations, and the fact
// that the compiler really rejects the mistakes a React bridge is most likely to contain.
const root = fileURLToPath(new URL('..', import.meta.url));
const ui = join(root, 'ui');
const run = promisify(execFile);

test('the strict project keeps its strictness and does not silently widen', async () => {
  const { compilerOptions: options } = JSON.parse(await readFile(join(ui, 'tsconfig.json'), 'utf8'));
  for (const name of ['strict', 'noEmit', 'noUncheckedIndexedAccess', 'exactOptionalPropertyTypes', 'isolatedModules', 'verbatimModuleSyntax']) {
    assert.equal(options[name], true, name);
  }
  assert.equal(options.jsx, 'react-jsx');
  // Legacy JavaScript is read for its exports but not type-checked until its own stage; turning this on is a decision.
  assert.equal(options.checkJs, false);
  // No ambient @types packages leak in: every type the project sees is declared or imported on purpose.
  assert.deepEqual(options.types, []);
  assert.equal(options.skipLibCheck, undefined);
});

test('React uses pinned official declarations and nothing suppresses a diagnostic', async () => {
  const files = (await readdir(ui, { recursive: true })).filter(name => /\.(d\.ts|ts|tsx)$/.test(name));
  assert.ok(!files.includes('react.d.ts') && files.includes('Documents.tsx'));
  const { devDependencies } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  for (const name of ['@types/react', '@types/react-dom']) {
    assert.match(devDependencies[name], /^19\.\d+\.\d+$/);
  }
  for (const name of files) {
    const text = await readFile(join(ui, name), 'utf8');
    assert.doesNotMatch(text, /@ts-(ignore|nocheck|expect-error)/, name + ' suppresses diagnostics');
    assert.doesNotMatch(text, /declare\s+module\s+['"]react(?:-dom)?(?:\/[^'"]*)?['"]/, name);
    if (name.endsWith('.d.ts')) {
      assert.doesNotMatch(text, /declare\s+module\s+['"][^'"]+['"]\s*;/, name + ' declares a module as "any"');
      assert.doesNotMatch(text, /(?::|<|\bas)\s*any\b/, name + ' uses "any"');
    }
  }
});

test('the compiler rejects the mistakes a React bridge is most likely to contain', async () => {
  const directory = await mkdtemp(join(root, 'praxis-types-'));
  try {
    const mount = relative(directory, join(ui, 'Documents')).replaceAll('\\', '/');
    const handoff = relative(directory, join(root, 'shared/praxis-handoff-core.mjs')).replaceAll('\\', '/');
    const http = relative(directory, join(ui, 'http')).replaceAll('\\', '/');
    const lifecycle = relative(directory, join(ui, 'lifecycle')).replaceAll('\\', '/');
    const cases = {
      // Must compile: it proves a failure below comes from the planted mistake and not from the setup.
      'ok.tsx': [0, `import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Documents } from '${mount}';
export function Probe() { useLayoutEffect(() => () => undefined, []); return null; }
createRoot(document.body).render(<Documents section={document.body} />);`],
      'official.tsx': [0, `import { StrictMode, useState } from 'react';
export function Probe() { const [n] = useState(1); return <StrictMode><div>{n}</div></StrictMode>; }`],
      'bad-jsx.tsx': ['TS2322', `export const a = <div tabIndex="wrong" />;`],
      'missing-prop.tsx': ['TS2741', `import { Documents } from '${mount}';\nexport const a = <Documents />;`],
      'null-section.tsx': ['TS2322', `import { Documents } from '${mount}';\nexport const a = <Documents section={null} />;`],
      'bad-container.tsx': ['TS2345', `import { createRoot } from 'react-dom/client';\ncreateRoot('not an element');`],
      'bad-effect.tsx': ['TS2322', `import { useLayoutEffect } from 'react';\nexport function P() { useLayoutEffect(() => 5, []); return null; }`],
      'bad-component.tsx': ['TS2786', `function Bad() { return { invalid: true }; }\nexport const a = <Bad />;`],
      'untyped-reply.tsx': ['TS18046', `import { requestPraxis } from '${http}';
requestPraxis('/test').then(data => data.items);`],
      'bad-tool.tsx': ['TS2769', `import { lifecycle } from '${lifecycle}';
lifecycle('unexpected', {key: 'test'});`],
      'missing-key.tsx': ['TS2769', `import { lifecycle } from '${lifecycle}';
lifecycle('merge_duplicates', {id: 'test'});`],
      'bad-import.tsx': ['TS2305', `import { missing } from '${handoff}';\nexport const a = missing;`],
    };
    for (const [name, [, source]] of Object.entries(cases)) await writeFile(join(directory, name), source);
    await writeFile(join(directory, 'tsconfig.json'), JSON.stringify({
      extends: join(ui, 'tsconfig.json'),
      include: [join(directory, '*.tsx')],
    }));
    const tsc = join(root, 'node_modules/typescript/bin/tsc');
    const result = await run(process.execPath, [tsc, '-p', directory], { cwd: root, timeout: 120_000 }).catch(error => error);
    const found = new Map();
    for (const line of String(result.stdout).split('\n')) {
      const match = /^(.*?)\(\d+,\d+\): error (TS\d+):/.exec(line);
      if (match) found.set(basename(match[1]), [...(found.get(basename(match[1])) ?? []), match[2]]);
    }
    for (const [name, [code]] of Object.entries(cases)) {
      assert.deepEqual(found.get(name) ?? [], code ? [code] : [], name);
    }
    assert.equal(found.size, Object.values(cases).filter(([code]) => code).length, 'only the planted mistakes are reported');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
