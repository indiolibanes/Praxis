// Observe the existing raster/semantic discrepancy without changing the normaliser or treating it as a pass.
import { chromium } from 'playwright-core';
import { renderedTextScript } from './ui-rendered-text.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM });
const rows = [];
try {
  for (const deviceScaleFactor of [1, 2]) {
    const page = await browser.newPage({ deviceScaleFactor });
    await page.evaluate(renderedTextScript.content);
    for (const kind of ['inline', 'wrap', 'indent', 'multiline', 'inline-block', 'text', 'br', 'flex', 'grid', 'block', 'hidden', 'start', 'end', 'space', 'nowrap']) {
      const result = await page.evaluate(kind => {
        const h = document.createElement('div'), l = document.createElement('span'), r = document.createElement('span');
        h.style.cssText = 'font:20px monospace;width:2ch';
        if (['inline','space'].includes(kind)) h.style.width='10ch';
        if (kind==='nowrap') h.style.whiteSpace='nowrap';
        if (['flex','grid'].includes(kind)) h.style.display=kind;
        if (kind==='hidden') h.hidden=true;
        if (['inline-block','block'].includes(kind)) l.style.display=r.style.display=kind;
        l.textContent=kind==='space'?'A ':kind==='multiline'?'X A':'A';r.textContent='B';
        if(kind==='br')l.append(document.createElement('br'));
        const n=document.createTextNode(kind==='indent'?'\n   ':'\n');
        if(kind!=='start')h.append(kind==='text'?'A':l);
        h.append(n);if(kind!=='end')h.append(r);
        document.body.replaceChildren(h);
        window.separator=n;
        const rects=node=>{const range=document.createRange();range.selectNodeContents(node);return [...range.getClientRects()].map(x=>({x:x.x,y:x.y,width:x.width,height:x.height}));};
        window.boxes=()=>({parent:h.getBoundingClientRect().toJSON(),children:[...h.childNodes].map(x=>({text:x.textContent,type:x.nodeType,rects:rects(x)}))});
        const before=window.boxes();const raw=n.data;const normalized=window.__praxisRenderedText(n);
        if(raw!==n.data)throw Error('normaliser changed its input');
        return {raw,normalized,before,afterNormalising:window.boxes()};
      },kind);
      const hash=x=>createHash('sha256').update(x).digest('hex');
      const shot=tag=>page.screenshot({path:out+'/'+deviceScaleFactor+'-'+kind+'-'+tag+'.png',clip:{x:0,y:0,width:220,height:140}});
      const before=await shot('before');
      const afterBox=await page.evaluate(()=>{window.separator.remove();return window.boxes();});
      const after=await shot('after');
      rows.push({deviceScaleFactor,kind,...result,afterRemoving:afterBox,beforeHash:hash(before),afterHash:hash(after),rasterChanged:hash(before)!==hash(after)});
    }
    await page.close();
  }
  assert.equal(rows.length,30);
  writeFileSync(out+'/observations.json',JSON.stringify({browser:browser.version(),rows},null,2)+'\n');
  console.log('Recorded',rows.length,'diagnostic cases; raster mismatch is an observation, not a passing text assertion');
} finally { await browser.close(); }
