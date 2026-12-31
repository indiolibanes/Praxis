import { build } from 'esbuild';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = resolve(root, 'web/praxis');
const output = resolve(site, 'dist');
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
  ['./FreelanceQueue', './freelance.js'],
  ['./LimitsLab', './limits.js'],
  ['./Accounts', './accounts.js'],
  ['./Resume', './resume.js'],
  ['./radar-extract', './radar-extract.js'],
  ['./Webmail', './webmail-view.js'],
  ['./Watchdog', './subscriptions.js'],
  ['./Radar', './personal-radar.js'],
  ['./Updates', './updates.js'],
]);
const fixedReactImports = {
  name: 'fixed-react-imports',
  setup(build) {
    build.onResolve({ filter: /^(react|react\/jsx-runtime|react-dom\/client)$/ }, () =>
      ({ path: './standalone-runtime.js', external: true }));
    build.onResolve({ filter: /^\.\/(ApplicationRoutes|Opportunities|FreelanceQueue|Handoff|LimitsLab|Accounts|Resume|Webmail|Watchdog|Radar|Updates|radar-extract)$/ }, ({ kind, path }) =>
      kind === 'dynamic-import' ? { path: routeEntries.get(path), external: true } : null);
  },
};
await mkdir(resolve(output, 'assets'), { recursive: true });
await mkdir(resolve(output, 'home'), { recursive: true });
await Promise.all([
  build({
    entryPoints: {
      'radar-extract': resolve(root, 'ui/radar-extract.ts'),
    },
    bundle: true,
    splitting: true,
    format: 'esm',
    outdir: resolve(output, 'assets'),
    chunkNames: 'radar-[hash]',
    entryNames: '[name]',
  }),
  copyFile(resolve(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), resolve(output, 'assets/radar-pdf.mjs')),
  copyFile(resolve(site, 'radar.webmanifest'), resolve(output, 'assets/radar.webmanifest')),
  ...[192, 512].map(size => {
    const name = 'praxis-' + size + '.png';
    return copyFile(resolve(site, 'icons', name), resolve(output, 'assets', name));
  }),
  build({ entryPoints: [resolve(site, 'watchdog-sw.ts')], target: 'es2022', outfile: resolve(output, 'watchdog-sw.js') }),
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
      freelance: resolve(root, 'ui/FreelanceQueue.tsx'),
      limits: resolve(root, 'ui/LimitsLab.tsx'),
      accounts: resolve(root, 'ui/Accounts.tsx'),
      resume: resolve(root, 'ui/Resume.tsx'),
      'webmail-view': resolve(root, 'ui/Webmail.tsx'),
      subscriptions: resolve(root, 'ui/Watchdog.tsx'),
      'personal-radar': resolve(root, 'ui/Radar.tsx'),
      updates: resolve(root, 'ui/Updates.tsx'),
    },
    plugins: [fixedReactImports],
  }),
  copyFile(resolve(site, 'index.html'), resolve(output, 'index.html')),
  copyFile(resolve(site, 'index.html'), resolve(output, 'app.html')),
  copyFile(resolve(site, 'index.html'), resolve(output, 'webmail.html')),
  ...['index.html', 'privacy.html', 'terms.html', 'home.css', 'home.js'].map(name => copyFile(resolve(site, 'home', name), resolve(output, 'home', name))),
  copyFile(resolve(root, 'docs/assets/praxis-mark.svg'), resolve(output, 'home/mark.svg')),
  copyFile(resolve(site, 'index.html'), resolve(output, 'subscriptions.html')),
  ...['gmail', 'icloud', 'outlook'].map(provider =>
    copyFile(resolve(site, 'mail-icons', provider + '.png'), resolve(output, 'assets', 'mail-' + provider + '.png'))),
  ...(await readdir(resolve(site, 'fonts'))).map(name => copyFile(resolve(site, 'fonts', name), resolve(output, 'assets', name))),
  copyFile(resolve(site, 'fonts.css'), resolve(output, 'home/fonts.css')),
  copyFile(resolve(site, '404.html'), resolve(output, '404.html')),
  copyFile(resolve(site, '_routes.json'), resolve(output, '_routes.json')),
  copyFile(resolve(root, 'docs/assets/praxis-mark.svg'), resolve(output, 'assets/mark.svg')),
  // One drawing per menu section: the menu masks it, the browser tab gets it on the brand disc.
  ...(await readdir(resolve(site, 'nav-icons'))).flatMap(name => [
    copyFile(resolve(site, 'nav-icons', name), resolve(output, 'assets', 'nav-' + name)),
    readFile(resolve(site, 'nav-icons', name), 'utf8').then(svg => writeFile(resolve(output, 'assets', 'tab-' + name), svg
      .replace('stroke="#000"', 'stroke="#fff"')
      .replace(/viewBox="0 0 24 24"([^>]*)>/, 'viewBox="-5 -5 34 34"$1><circle cx="12" cy="12" r="16.5" fill="#7a12c4" stroke="#e9c75b" stroke-width="1"/>'))),
  ]),
  build({
    stdin: { contents: "@import './fonts.css';\n@import './shell.css';\n@import '../share/src/styles/praxis-workspace.css';\n@import './resume.css';\n@import './mail.css';\n@import './watchdog.css';\n@import './career-menu.css';\n@import './documents.css';\n@import './identity.css';" + matchWidths + '\n' + areaWeights, loader: 'css', resolveDir: site },
    bundle: true,
    external: ['/assets/*'],
    outfile: resolve(output, 'assets/praxis.css'),
  }),
]);
