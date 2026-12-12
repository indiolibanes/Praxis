import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = resolve(root, 'web/praxis');
const source = resolve(root, 'web/share/src');
const output = resolve(site, 'dist');
const adapters = {
  name: 'standalone-praxis-adapters',
  setup(build) {
    build.onResolve({ filter: /^\.\/share-http\.js$/ }, () => ({ path: resolve(site, 'http.js') }));
    build.onResolve({ filter: /^\.\/vault-collections\.js$/ }, () => ({ path: resolve(site, 'session.js') }));
    build.onResolve({ filter: /indeed\.svg\?inline$/ }, () => ({ path: resolve(site, 'indeed.svg') }));
  },
};
// The pure matcher returns integer percentages. Serve their widths in the stylesheet.
const matchWidths = Array.from({ length: 101 }, (_, score) =>
  `.praxis-match__fill[data-score="${score}"]{width:${score}%}`).join('\n');
await mkdir(resolve(output, 'assets'), { recursive: true });
await Promise.all([
  build({
    entryPoints: [resolve(source, 'scripts/praxis-career.js')],
    bundle: true,
    format: 'esm',
    outfile: resolve(output, 'assets/praxis.js'),
    plugins: [adapters],
    loader: { '.svg': 'dataurl' },
  }),
  build({
    stdin: { contents: "export { integration } from './praxis-opportunities.js';", resolveDir: resolve(source, 'scripts') },
    bundle: true,
    format: 'esm',
    minify: true,
    outfile: resolve(output, 'assets/integration.js'),
    plugins: [adapters],
    loader: { '.svg': 'dataurl' },
  }),
  build({
    entryPoints: {radar: resolve(site, 'radar.js')},
    bundle: true,
    splitting: true,
    format: 'esm',
    outdir: resolve(output, 'assets'),
    chunkNames: 'radar-[hash]',
    entryNames: '[name]',
  }),
  build({
    entryPoints: [resolve(site, 'mail.js')],
    bundle: true,
    format: 'esm',
    outfile: resolve(output, 'assets/mail.js'),
  }),
  build({
    entryPoints: [resolve(site, 'watchdog.js')],
    bundle: true,
    format: 'esm',
    outfile: resolve(output, 'assets/watchdog.js'),
  }),
  copyFile(resolve(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), resolve(output, 'assets/radar-pdf.mjs')),
  copyFile(resolve(site, 'radar.webmanifest'), resolve(output, 'assets/radar.webmanifest')),
  ...[192, 512].map(size => {
    const name = 'praxis-' + size + '.png';
    return copyFile(resolve(site, 'icons', name), resolve(output, 'assets', name));
  }),
  copyFile(resolve(site, 'watchdog-sw.js'), resolve(output, 'watchdog-sw.js')),
  build({
    entryPoints: {
      standalone: resolve(root, 'ui/Shell.tsx'),
      applications: resolve(root, 'ui/ApplicationRoutes.tsx'),
    },
    bundle: true,
    splitting: true,
    chunkNames: 'standalone-runtime',
    format: 'esm',
    target: 'es2022',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    outdir: resolve(output, 'assets'),
  }),
  copyFile(resolve(site, 'index.html'), resolve(output, 'index.html')),
  copyFile(resolve(site, 'index.html'), resolve(output, 'webmail.html')),
  copyFile(resolve(site, 'index.html'), resolve(output, 'subscriptions.html')),
  ...['gmail', 'icloud', 'outlook'].map(provider =>
    copyFile(resolve(site, 'mail-icons', provider + '.png'), resolve(output, 'assets', 'mail-' + provider + '.png'))),
  copyFile(resolve(site, '404.html'), resolve(output, '404.html')),
  copyFile(resolve(site, '_routes.json'), resolve(output, '_routes.json')),
  copyFile(resolve(root, 'docs/assets/praxis-mark.svg'), resolve(output, 'assets/mark.svg')),
  build({
    stdin: { contents: "@import './shell.css';\n@import '../share/src/styles/praxis-workspace.css';\n@import './resume.css';\n@import './mail.css';\n@import './watchdog.css';\n@import './career-menu.css';" + matchWidths, loader: 'css', resolveDir: site },
    bundle: true,
    outfile: resolve(output, 'assets/praxis.css'),
  }),
]);
