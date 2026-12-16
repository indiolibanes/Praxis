// Keep the existing Pages, scheduled Worker and gateway entry points loadable without a TS loader.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';

const root = new URL('../web/', import.meta.url);

export async function mailRuntimeFiles() {
  const outputs = new Map();
  for (const directory of ['mail', 'praxis', 'radar']) {
    const entries = await readdir(new URL(directory + '/', root));
    for (const name of entries.sort()) {
      if (!name.endsWith('.mts') || name.endsWith('.d.mts')) continue;
      const path = directory + '/' + name;
      const source = await readFile(new URL(path, root), 'utf8');
      const { code } = await transform(source, { loader: 'ts', target: 'es2022', charset: 'utf8' });
      // The generated domain modules sit one level above their typed sources.
      const esm = code.replace(/^((?:import .*|}) from )"\.\.\/\.\.\/src\/domain\/([\w/-]+)";$/gm, '$1"../../src/$2.mjs";');
      outputs.set(path.replace(/\.mts$/, '.mjs'),
        '// Generated from web/' + path + ' by scripts/mail-runtime.mjs.\n' + esm);
    }
  }
  return outputs;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  for (const [path, text] of await mailRuntimeFiles()) {
    const url = new URL(path, root);
    if (process.argv[2] === '--write') await writeFile(url, text);
    else if (await readFile(url, 'utf8') !== text) throw new Error('Stale mail module: ' + path);
  }
}
