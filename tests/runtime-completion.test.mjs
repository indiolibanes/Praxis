import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import ts from 'typescript';
import { runtimeCompletionFiles } from '../scripts/mail-runtime.mjs';

const entries = [
  ['shared/praxis-handoff-core.mjs', 'browser/praxis-handoff-core.ts', 'ui/tsconfig.json'],
  ['shared/praxis-resume-assist.mjs', 'browser/praxis-resume-assist.ts', 'ui/tsconfig.json'],
  ['web/praxis/functions/_middleware.js', 'web/praxis/functions/_middleware.mts', 'tsconfig.domain.json'],
  ...['application-tools', 'document-tools', 'stdio', 'tools', 'watchdog-tools',
    'remote/consent-page', 'remote/curator-inbox', 'remote/daily-feed', 'remote/oauth-policy', 'remote/replay', 'remote/worker']
    .map(name => ['mcp/' + name + '.mjs', 'mcp/' + name + '.mts', 'tsconfig.mcp.json']),
];

test('the Pages and MCP entry points and shared runtimes are generated from checked TypeScript', async () => {
  const outputs = await runtimeCompletionFiles();
  assert.deepEqual([...outputs.keys()], entries.map(([path]) => path));
  const projects = new Map();
  for (const [output, source, config] of entries) {
    if (!projects.has(config)) {
      const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, ts.sys);
      projects.set(config, ts.createProgram(parsed.fileNames, parsed.options));
    }
    const project = projects.get(config);
    assert.equal(project.getCompilerOptions().strict, true, config);
    assert.ok(project.getSourceFile(resolve(source)), source);
    assert.doesNotMatch(await readFile(source, 'utf8'), /@ts-(?:ignore|nocheck|expect-error)|(?:[:<]|\bas)\s*any\b/);
    assert.equal(await readFile(output, 'utf8'), outputs.get(output), output + ' needs node scripts/mail-runtime.mjs --write');
  }
  assert.ok(outputs.get('mcp/stdio.mjs').startsWith('#!/usr/bin/env node\n'));
});

