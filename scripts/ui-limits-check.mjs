// The first reference is written to an external file from a reviewed clean checkout.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { preview, hash } from './ui-mail-probe.mjs';
import { recordsPath } from '../src/limits-contract.mjs';

const [, , mode, output] = process.argv;
assert.ok(mode === '--verify' || (mode === '--capture' && output));
if (mode === '--capture') {
  assert.equal(execFileSync('git', ['status','--porcelain'], {encoding:'utf8'}), '');
  console.log('source', execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim());
}
const browser = await chromium.launch({ executablePath:process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
const key = 'praxis.limits.v1';
const matrix = {};
const titles = { 'pt-BR':'Laboratório de limites', en:'Limits Lab', it:'Laboratorio dei limiti' };
async function navigation(origin, lang, width) {
  const page = await browser.newPage({ locale:lang, viewport:{width,height:850}, reducedMotion:'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (['warning','error'].includes(m.type())) errors.push(m.text()); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', e => console.error(e.violatedDirective));
  });
  const release = Promise.withResolvers();
  let held = false;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { errors.push('external request'); return route.abort(); }
    if (!held && url.pathname === '/assets/standalone.js') {
      held = true;
      await release.promise;
    }
    await route.continue();
  });
  try {
    const menu = page.locator('[data-career-menu]');
    const summary = menu.locator('summary');
    const link = menu.locator('a[href="/?view=limits"]');
    const handoff = menu.locator('a[href="/?view=handoff"]');
    await page.goto(origin+'/?view=handoff&lang='+lang, {waitUntil:'commit'});
    await summary.press('Enter');
    assert.equal(await menu.evaluate(el => el.open),true);
    assert.equal(await link.count(),0);
    release.resolve();
    await link.waitFor();
    assert.ok(held);
    assert.equal(await link.innerText(),titles[lang]);
    await handoff.focus();
    await page.keyboard.press('Tab');
    assert.ok(await link.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Shift+Tab');
    assert.ok(await handoff.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    await link.waitFor({state:'detached'});
    assert.ok(await summary.evaluate(el => el === document.activeElement));
    await summary.press('Space');
    await link.waitFor();
    await page.locator('h1').click();
    await link.waitFor({state:'detached'});
    await summary.press('Enter');
    await link.press('Tab');
    await link.waitFor({state:'detached'});
    await summary.press('Enter');
    await link.press('Enter');
    await page.locator('.limits-lab form').waitFor();
    assert.equal(new URL(page.url()).search,'?view=limits');
    assert.equal(await link.count(),0);
    await summary.press('Enter');
    assert.equal(await link.getAttribute('aria-current'),'page');
    assert.deepEqual(errors,[]);
    console.log('early menu, traversal, close, reopen and navigation passed',lang,width);
  } finally { release.resolve(); await page.close(); }
}
// A reader reaches the route from the open menu: explain why nothing can be recorded and make no Limits request.
const readOnly = { 'pt-BR':'Sua conta não está ativa para registrar envios.', en:'Your account is not active for recording handoffs.',
  it:"Il tuo account non è attivo per registrare gli invii." };
async function reader(origin, lang) {
  const page = await browser.newPage({ locale:lang, viewport:{width:1200,height:850}, reducedMotion:'reduce', serviceWorkers:'block' });
  page.setDefaultTimeout(6000);
  const errors = [], calls = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (['warning','error'].includes(m.type())) errors.push(m.text()); });
  await page.route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) { errors.push('external request'); return route.abort(); }
    if (target.pathname.startsWith('/api/')) calls.push(target.pathname);
    if (target.pathname !== '/api/praxis/v1/session') return route.continue();
    const response = await route.fetch();
    const session = await response.json();
    session.roles.praxis = 'reader';
    await route.fulfill({ response, json:session });
  });
  try {
    await page.goto(origin + '/?view=limits&lang=' + lang);
    const lab = page.locator('.limits-lab');
    await lab.locator('h2').waitFor();
    assert.equal(await lab.locator('h2').textContent(), titles[lang], 'reader heading ' + lang);
    assert.equal(await lab.locator('.control-hint').textContent(), readOnly[lang], 'reader explanation ' + lang);
    assert.equal(await lab.locator('form').count(), 0);
    assert.equal(await page.title(), titles[lang] + ' · Praxis');
    assert.deepEqual(calls, ['/api/praxis/v1/session'], 'a reader makes no Limits request');
    assert.deepEqual(errors, []);
    console.log('reader explanation passed', lang);
  } finally { await page.close(); }
}
async function exercise(origin, lang, width) {
  const page = await browser.newPage({ locale:lang, viewport:{width,height:850}, reducedMotion:'reduce', serviceWorkers:'block' });
  page.setDefaultTimeout(6000);
  const results = matrix[lang + '-' + width] = {};
  const errors = [], posts = [], calls = [];
  const url = origin + '/?view=limits&lang=' + lang;
  const lab = page.locator('.limits-lab');
  const field = name => lab.locator('[name="'+name+'"]');
  const row = lab.locator('[data-record]');
  const submit = lab.locator('[type=submit]');
  const status = lab.locator('[role=status]');
  const enter = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
  const focus = async selector => page.waitForFunction(s => document.activeElement.matches(s), selector);
  async function record(name) {
    const state = await lab.evaluate(root => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const text = [];
      while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('time')) text.push(walker.currentNode.data);
      return { text, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    assert.equal(state.overflow,false,name+' overflow');
    results[name] = hash(JSON.stringify(state.text));
  }
  page.on('pageerror',err => errors.push(err.message));
  const diagnostics = [];
  page.on('console',msg => {
    if (/SENTINEL|private-sentinel|SYNTHETICSECRET/.test(msg.text())) errors.push('package content logged');
    if (msg.type() !== 'error') return;
    if (msg.location().url === origin + recordsPath && msg.text() === 'Failed to load resource: the server responded with a status of 409 (Conflict)') {
      diagnostics.push(msg.text());
    } else errors.push(msg.text());
  });
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', e => window.violations.push(e.violatedDirective));
    window.actions = [];
    Object.defineProperty(navigator,'clipboard',{value:{ writeText:async text => {
      window.actions.push(['copy',text.length,new TextEncoder().encode(text).length]);
    } }});
    window.open = () => { window.actions.push(['open']); return null; };
  });
  let reject = false, hold = false, captured = false;
  const seen = Promise.withResolvers(), release = Promise.withResolvers(), resumed = Promise.withResolvers();
  await page.route('**/*', async route => {
    const req = route.request(), target = new URL(req.url());
    if (target.origin !== origin) { errors.push('external request'); return route.abort(); }
    if (target.pathname.startsWith('/api/')) calls.push([req.method(),target.pathname,req.postData()]);
    if (target.pathname === recordsPath && req.method() === 'POST') {
      posts.push(req.postDataJSON());
      if (reject) return route.fulfill({status:409,json:{error:'revision_conflict'}});
      if (hold && !captured) {
        captured = true;
        const response = await route.fetch();
        assert.equal(response.status(),201);
        seen.resolve();
        await release.promise;
        try { await route.fulfill({response}); } finally { resumed.resolve(); }
        return;
      }
    }
    await route.continue();
  });
  try {
    await page.goto(origin+'/?view=handoff');
    const handoff = page.locator('.praxis-handoff');
    await handoff.locator('textarea').fill('SENTINEL PHRASE — café ☕ password=SYNTHETICSECRET');
    await handoff.locator('input[type=file]').first().setInputFiles([
      {name:'private-sentinel.txt',mimeType:'text/plain',buffer:Buffer.from('PACKAGE SENTINEL')},
      {name:'.env',mimeType:'text/plain',buffer:Buffer.from('hidden')},
    ]);
    const copy = handoff.locator('button').nth(1);
    await page.waitForFunction(() => !document.querySelector('.praxis-handoff button').disabled &&
      document.querySelector('.praxis-handoff [role=status]').textContent.includes('fora do pacote'));
    assert.deepEqual(await page.evaluate(() => window.actions),[], 'explicit copy and open only');
    const read = () => page.evaluate(k => JSON.parse(sessionStorage.getItem(k)),key);
    assert.equal(await read(),null);
    await enter(copy);
    const [[action,characters,bytes], open] = await page.evaluate(() => window.actions);
    assert.equal(action,'copy');
    assert.deepEqual(open,['open']);
    assert.equal((await page.evaluate(() => window.actions)).length,2);
    const bridge = await read();
    assert.deepEqual(bridge,{at:bridge.at,provider:'claude',characters,bytes,files:1,skipped:1,redactions:1},'metrics only');
    assert.deepEqual(calls.map(c => c.slice(0,2)),[['GET','/api/praxis/v1/session']]);
    assert.deepEqual(await page.evaluate(() => window.violations),[]);
    await page.goto(url);
    const offer = lab.locator('fieldset > button');
    await offer.waitFor();
    assert.equal(await lab.locator('h2').textContent(),titles[lang]);
    const providerLabel = { 'pt-BR':'Provedor', en:'Provider', it:'Fornitore' };
    assert.equal(await field('provider').evaluate(el => el.labels[0].firstChild.textContent),
      providerLabel[lang], 'missing provider label ' + lang);
    await record('offer');
    await page.evaluate(k => { const d=JSON.parse(sessionStorage.getItem(k)); d.at=Date.now()-1800000; sessionStorage.setItem(k,JSON.stringify(d)); },key);
    await enter(offer);
    assert.equal(await field('characters').inputValue(),'','expired bridge');
    await offer.waitFor({state:'detached'});
    assert.equal(await read(),null);
    await record('expired');
    await page.evaluate(([k,d]) => sessionStorage.setItem(k,JSON.stringify(d)),[key,bridge]);
    assert.deepEqual(await page.evaluate(() => window.violations),[]);
    await page.reload();
    await enter(offer);
    assert.equal(await field('provider').inputValue(),'claude');
    for (const name of ['characters','bytes','files','redactions','skipped']) assert.equal(await field(name).inputValue(),String(bridge[name]));
    await focus('[name=plan]');
    await page.keyboard.type('Pro');
    await field('note').focus();
    await page.keyboard.type('Example note');
    await record('prefilled');
    assert.equal(posts.length,0);
    reject=true;
    await enter(submit);
    await page.waitForFunction(() => !document.querySelector('.limits-lab fieldset').disabled &&
      document.querySelector('.limits-lab [role=status]').textContent.length > 0);
    assert.equal(await field('note').inputValue(),'Example note');
    assert.equal(await field('plan').inputValue(),'Pro');
    assert.equal(posts.length,1);
    await record('rejected');
    reject=false;
    await enter(submit);
    await row.waitFor();
    await focus('[name=plan]');
    assert.equal(posts.length,2);
    assert.equal(posts[0].requestId,posts[1].requestId);
    await record('created');
    await enter(row.locator('button').first());
    await focus('[name=plan]');
    await field('outcome').press('ArrowDown');
    await field('outcome').press('Enter');
    await record('editing');
    await enter(submit);
    await page.waitForFunction(() => document.querySelector('.limits-lab section').innerText.includes(' bytes'));
    await focus('[name=plan]');
    assert.ok((await lab.locator('section').innerText()).includes(bytes+' bytes'));
    await record('accepted');
    await field("plan").fill("Unsaved plan");
    await enter(row.locator('button').nth(1));
    await focus('[data-cancel]');
    assert.ok(!calls.some(([method]) => method==='DELETE'),'confirmation required');
    await record('confirm');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await row.waitFor({state:'detached'});
    await focus('[name=plan]');
    assert.equal(calls.filter(([method]) => method==='DELETE').length,1);
    assert.equal(await field('plan').inputValue(),'Unsaved plan');
    await record('deleted');
    await field('plan').fill('Basic');
    await field('characters').fill('80');
    await field('bytes').fill('90');
    hold=true;
    await submit.dblclick();
    await Promise.race([seen.promise, new Promise((_, fail) =>
      setTimeout(() => fail(new Error('create request missing')), 10000).unref())]);
    await record('saving');
    assert.deepEqual(await page.evaluate(() => window.violations),[]);
    await page.goto(origin+'/?view=documents');
    await page.locator('[data-praxis-results] h2').first().waitFor();
    const before = await page.locator('[data-praxis-results]').innerText();
    release.resolve();
    await resumed.promise;
    assert.equal(await page.locator('[data-praxis-results]').innerText(),before);
    assert.equal(posts.length,3,'double click sends once');
    assert.equal(new Set(posts.map(p=>p.requestId)).size,2);
    assert.doesNotMatch(JSON.stringify(calls),/SENTINEL|private-sentinel|SYNTHETICSECRET/);
    assert.deepEqual(await page.evaluate(() => window.violations),[]);
    assert.equal(diagnostics.length,1,'only the intentionally rejected HTTP request');
    // Known values distinguish plans, providers and rate limits from size limits.
    for (const [provider,plan,outcome,size] of [
      ['gemini','basic','refused',400], ['gemini','Basic','truncated',320],
      ['gemini','Basic','rate_limited',20], ['gemini','Basic','accepted',210],
      ['gemini','Basic','accepted',250], ['gemini','Plus','accepted',600],
      ['chatgpt','Basic','accepted',750],
    ]) {
      const result = await page.evaluate(async input => (await fetch('/api/praxis-limits/v1/records',
        {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input)})).status,
        {provider,plan,outcome,characters:size,bytes:size,files:0,redactions:0,skipped:0,requestId:crypto.randomUUID()});
      assert.equal(result,201);
    }
    await page.goto(url);
    await page.waitForFunction(() => document.querySelectorAll('[data-record]').length === 8);
    const groups = lab.locator('section article');
    assert.equal(await groups.count(),3);
    const basic = groups.filter({hasText:/Gemini · Basic \(6\)/i});
    assert.match(await basic.innerText(),/250 bytes[\s\S]*320 bytes/);
    assert.equal(await row.count(),8);
    assert.deepEqual(await page.evaluate(() => window.actions), []);
    await enter(row.first().locator('button').nth(1));
    await focus('[data-cancel]');
    await page.keyboard.press('Enter');
    await focus('[data-record] button:nth-child(2)');
    assert.equal(await row.count(),8);
    assert.equal(calls.filter(([method]) => method === 'DELETE').length,1);
    assert.deepEqual(await page.evaluate(() => window.violations),[]);
    assert.deepEqual(errors,[]);
    console.log(lang,width,Object.keys(results).length,'states');
  } finally { release.resolve(); await page.close(); }
}
try {
  for (const lang of Object.keys(titles)) for (const width of [390,1200]) {
    await preview('.',origin => navigation(origin,lang,width));
    await preview('.',origin => exercise(origin,lang,width));
  }
  for (const lang of Object.keys(titles)) await preview('.',origin => reader(origin,lang));
  if (mode === '--capture') await writeFile(output,JSON.stringify(matrix,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(matrix,JSON.parse(await readFile(new URL('../tests/limits-observations.json',import.meta.url))));
} finally { await browser.close(); }
