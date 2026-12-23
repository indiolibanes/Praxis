// Keep the existing ESM paths consumable by Node 22, Pages and the mail gateway
// without a TypeScript loader or a build step on the deployment host.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';

const root = new URL('../src/', import.meta.url);

export function runtimeImports(code, depth = 1) {
  // Outputs live one level above their sources, so a specifier that leaves domain/ moves up one fewer level.
  return code.replace(/^(import (?:.* from )?)"([.][.]?[/][^"]+)";$/gm, (_, prefix, specifier) => {
    const ups = specifier.match(/^(?:\.\.\/)*/)[0].length / 3;
    const moved = ups > depth ? specifier.slice(3).replace(/^(?![.][.]\/)/, './') : specifier;
    return prefix + '"' + (/\.m?js$/.test(moved) ? moved : moved + '.mjs') + '";';
  });
}

export async function runtimeFiles() {
  const domain = new URL('domain/', root);
  const files = await readdir(domain, { recursive: true });
  const outputs = new Map();
  for (const file of files.sort()) {
    if (!file.endsWith('.ts')) continue;
    const source = file.split(sep).join('/');
    const path = source.replace(/\.ts$/, '.mjs');
    const text = await readFile(new URL(source, domain), 'utf8');
    const { code } = await transform(text, { loader: 'ts', target: 'es2022', charset: 'utf8' });
    const esm = runtimeImports(code, source.split('/').length - 1);
    outputs.set(path, '// Generated from src/domain/' + source + ' by scripts/domain-runtime.mjs.\n' + esm);
  }
  return outputs;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  for (const [path, text] of await runtimeFiles()) {
    const url = new URL(path, root);
    if (process.argv[2] === '--write') await writeFile(url, text);
    else if (await readFile(url, 'utf8') !== text) throw new Error('Stale runtime module: ' + path);
  }
}
