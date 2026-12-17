// Keep the existing Pages, scheduled Worker and gateway entry points loadable without a TS loader.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';

const root = new URL('../', import.meta.url);

async function emit(sourcePath) {
  const source = await readFile(new URL(sourcePath, root), 'utf8');
  const { code } = await transform(source, { loader: 'ts', target: 'es2022', charset: 'utf8' });
  // Domain sources and generated ESM share the same relative prefixes.
  const esm = code.replace(/^((?:import .*|}) from )"((?:\.\.\/)+src)\/domain\/([\w/-]+)";$/gm, '$1"$2/$3.mjs";');
  const banner = '// Generated from ' + sourcePath + ' by scripts/mail-runtime.mjs.\n';
  return esm.startsWith('#!') ? esm.replace(/^[^\n]*\n/, line => line + banner) : banner + esm;
}

export async function mailRuntimeFiles() {
  const outputs = new Map();
  for (const directory of ['mail', 'praxis', 'radar']) {
    const entries = await readdir(new URL('web/' + directory + '/', root));
    for (const name of entries.sort()) {
      if (!name.endsWith('.mts') || name.endsWith('.d.mts')) continue;
      const path = directory + '/' + name;
      outputs.set(path.replace(/\.mts$/, '.mjs'), await emit('web/' + path));
    }
  }
  return outputs;
}

export async function runtimeCompletionFiles() {
  const outputs = new Map([
    ['shared/praxis-handoff-core.mjs', await emit('browser/praxis-handoff-core.ts')],
    ['shared/praxis-resume-assist.mjs', await emit('browser/praxis-resume-assist.ts')],
    ['web/praxis/functions/_middleware.js', await emit('web/praxis/functions/_middleware.mts')],
  ]);
  for (const directory of ['mcp', 'mcp/remote']) {
    const entries = await readdir(new URL(directory + '/', root));
    for (const name of entries.sort()) {
      if (!name.endsWith('.mts') || name.endsWith('.d.mts')) continue;
      const path = directory + '/' + name;
      outputs.set(path.replace(/\.mts$/, '.mjs'), await emit(path));
    }
  }
  return outputs;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const outputs = new Map([...(await mailRuntimeFiles()).entries()].map(([path,text]) => ['web/' + path,text]));
  for (const [path, text] of await runtimeCompletionFiles()) outputs.set(path,text);
  for (const [path, text] of outputs) {
    const url = new URL(path, root);
    if (process.argv[2] === '--write') await writeFile(url, text);
    else if (await readFile(url, 'utf8') !== text) throw new Error('Stale runtime module: ' + path);
  }
}
