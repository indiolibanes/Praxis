import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Probe the options actually handed to the parser, including settings the installed
// PDF.js might ignore. Browser cases additionally use the real parser and worker.
test('Radar bounds extraction and releases the PDF task even on parser failure', async () => {
  const { outputFiles } = await build({
    entryPoints: ['ui/radar-extract.ts'], write: false, bundle: true, format: 'esm',
    plugins: [{ name: 'record-parser-input', setup(builder) {
      builder.onResolve({ filter: /^(fflate|pdfjs-dist)$/ }, args => ({ path: args.path, namespace: 'probe' }));
      builder.onLoad({ filter: /.*/, namespace: 'probe' }, ({ path }) => ({ contents: path === 'fflate'
        ? 'export function unzipSync(_, options) { globalThis.radarProbe.filter = options.filter; return globalThis.radarProbe.entries || {}; }'
        : 'export const GlobalWorkerOptions = globalThis.radarProbe.worker; export const getDocument = globalThis.radarProbe.open;' }));
    } }],
  });
  let released = 0;
  let fail = false;
  const calls = [];
  const probe = globalThis.radarProbe = {
    worker: {},
    open(options) {
      calls.push(options);
      return {
        promise: Promise.resolve({ numPages: 13, async getPage(n) {
          if (fail) throw new Error('parser refused');
          assert.ok(n <= 12);
          return { async getTextContent() {
            return { items: [{ str: 'x'.repeat(12000) + ' SEP' }, {}] };
          } };
        } }),
        async destroy() { released++; },
      };
    },
  };
  try {
    const { resumeSkills } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
    const pdf = new File(['abc'], 'synthetic.pdf');
    assert.deepEqual(await resumeSkills(pdf), []);
    assert.equal(probe.worker.workerSrc, '/assets/radar-pdf.mjs');
    assert.deepEqual(calls, [{ data: new Uint8Array([97,98,99]), stopAtErrors: true, useWasm: false,
      isEvalSupported: false, disableFontFace: true, enableXfa: false }]);
    fail = true;
    await assert.rejects(resumeSkills(pdf), /parser refused/);
    assert.equal(released, 2);
    await resumeSkills(new File([], 'synthetic.docx'));
    const accepted = (originalSize, name = 'word/document.xml') => probe.filter({ name, originalSize });
    assert.equal(accepted(4_000_000), true);
    assert.equal(accepted(4_000_001), false);
    assert.equal(accepted(1, 'word/other.xml'), false);
    // Even invalid declarations must be rejected before invoking an XML parser.
    for (const declaration of ['<!DOCTYPE doc>', '<!ENTITY term "SEP">']) {
      probe.entries = { 'word/document.xml': new TextEncoder().encode(declaration + '<t>SEP</t>') };
      assert.deepEqual(await resumeSkills(new File([], 'synthetic.docx')), []);
    }
  } finally { delete globalThis.radarProbe; }
});
