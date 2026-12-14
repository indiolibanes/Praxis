import { chromium } from 'playwright-core';
import { renderedTextScript } from './ui-rendered-text.mjs';
import { hash } from './ui-mail-probe.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const out = process.argv[2] || 'dist/layout';
await mkdir(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM });
try {
  console.log(b.version());
  for (const deviceScaleFactor of [1, 2]) {
    const page = await b.newPage({ deviceScaleFactor });
    await page.evaluate(renderedTextScript.content);
    for (const kind of [
      'inline',
      'wrap',
      'indent',
      'multiline',
      'inline-block',
      'text',
      'br',
      'flex',
      'grid',
      'block',
      'hidden',
      'start',
      'end',
      'space',
      'nowrap',
    ]) {
      const result = await page.evaluate((kind) => {
        const h = document.createElement('div'),
          l = document.createElement('span'),
          r = document.createElement('span');
        h.style.cssText = 'font:20px monospace;width:2ch';
        if (['inline', 'space'].includes(kind)) h.style.width = '10ch';
        if (kind === 'nowrap') h.style.whiteSpace = 'nowrap';
        if (['flex', 'grid'].includes(kind)) h.style.display = kind;
        if (kind === 'hidden') h.hidden = true;
        if (['inline-block', 'block'].includes(kind)) l.style.display = r.style.display = kind;
        l.textContent = kind === 'space' ? 'A ' : kind === 'multiline' ? 'X A' : 'A';
        r.textContent = 'B';
        if (kind === 'br') l.append(document.createElement('br'));
        const n = document.createTextNode(kind === 'indent' ? '\n   ' : '\n');
        if (kind !== 'start') h.append(kind === 'text' ? 'A' : l);
        h.append(n);
        if (kind !== 'end') h.append(r);
        document.body.replaceChildren(h);
        const obs = new MutationObserver(() => {});
        obs.observe(n, { characterData: true });
        const raw = n.data;
        window.separator = n;
        const value = window.__praxisRenderedText(n);
        if (raw !== n.data) throw Error('restoration');
        return [value, obs.takeRecords().length];
      }, kind);
      const shot = async (tag) =>
        hash(
          await page.screenshot({
            path: out + '/' + deviceScaleFactor + '-' + kind + '-' + tag + '.png',
            clip: { x: 0, y: 0, width: 220, height: 140 },
          }),
        );
      const before = await shot('before');
      await page.evaluate(() => window.separator.remove());
      const after = await shot('after');
      console.log(deviceScaleFactor, kind, ...result, before !== after, before, after);
      assert.equal(!!result[0], before !== after, kind);
    }
    await page.close();
  }
} finally {
  await b.close();
}
