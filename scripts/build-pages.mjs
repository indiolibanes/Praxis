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
// Competence-map weights: an area's weight is the sum of its skill levels (1 to 4), at most 50 skills × 4 = 200.
// Served as rules so the React résumé writes a data attribute instead of a style attribute.
export const areaWeightLimit = 200;
const areaWeights = Array.from({ length: areaWeightLimit }, (_, index) =>
  `.praxis-area-bar__part[data-weight="${index + 1}"]{flex-grow:${index + 1}}`).join('\n');
const reactOptions = {
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.svg': 'dataurl' },
  outdir: resolve(output, 'assets'),
};
const routeEntries = new Map([
  ['./ApplicationRoutes', './applications.js'],
  ['./Opportunities', './opportunities.js'],
  ['./Handoff', './handoff.js'],
  ['./Accounts', './accounts.js'],
  ['./Resume', './resume.js'],
  ['./radar-extract', './radar-extract.js'],
  ['./Webmail', './webmail-view.js'],
  ['./Watchdog', './subscriptions.js'],
  ['./Radar', './personal-radar.js'],
]);
const fixedReactImports = {
  name: 'fixed-react-imports',
  setup(build) {
    build.onResolve({ filter: /^(react|react\/jsx-runtime|react-dom\/client)$/ }, () =>
      ({ path: './standalone-runtime.js', external: true }));
    build.onResolve({ filter: /^\.\/(ApplicationRoutes|Opportunities|Handoff|Accounts|Resume|Webmail|Watchdog|Radar|radar-extract)$/ }, ({ kind, path }) =>
      kind === 'dynamic-import' ? { path: routeEntries.get(path), external: true } : null);
  },
};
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
    entryPoints: {
      radar: resolve(site, 'radar.js'),
      'radar-extract': resolve(root, 'ui/radar-extract.ts'),
    },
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
    ...reactOptions,
    entryPoints: { 'standalone-runtime': resolve(root, 'ui/browser-runtime.ts') },
  }),
  build({
    ...reactOptions,
    entryPoints: {
      standalone: resolve(root, 'ui/Shell.tsx'),
      applications: resolve(root, 'ui/ApplicationRoutes.tsx'),
      opportunities: resolve(root, 'ui/Opportunities.tsx'),
      handoff: resolve(root, 'ui/Handoff.tsx'),
      accounts: resolve(root, 'ui/Accounts.tsx'),
      resume: resolve(root, 'ui/Resume.tsx'),
      'webmail-view': resolve(root, 'ui/Webmail.tsx'),
      subscriptions: resolve(root, 'ui/Watchdog.tsx'),
      'personal-radar': resolve(root, 'ui/Radar.tsx'),
    },
    plugins: [fixedReactImports],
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
    stdin: { contents: "@import './shell.css';\n@import '../share/src/styles/praxis-workspace.css';\n@import './resume.css';\n@import './mail.css';\n@import './watchdog.css';\n@import './career-menu.css';" + matchWidths + '\n' + areaWeights, loader: 'css', resolveDir: site },
    bundle: true,
    outfile: resolve(output, 'assets/praxis.css'),
  }),
]);
