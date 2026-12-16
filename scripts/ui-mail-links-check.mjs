// The first reference is written to an external file from a reviewed clean checkout.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { preview, hash } from './ui-mail-probe.mjs';

const [, , mode, output] = process.argv;
assert.ok(mode === '--verify' || (mode === '--capture' && output));
if (mode === '--capture') {
  assert.equal(execFileSync('git', ['status','--porcelain'], {encoding:'utf8'}), '');
  console.log('source', execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim());
}
const browser = await chromium.launch({ executablePath:process.env.PRAXIS_TEST_CHROMIUM || 'google-chrome' });
const matrix = {};
const titles = {'pt-BR':'Retornos por e-mail',en:'Email replies',it:'Risposte via email'};
const box = {id:'00000000-0000-4000-8000-000000000001',email:'one@example.test',label:'Office',provider:'gmail'};
const item = {uid:1,subject:'Acme interview invitation',from:[{address:'hr@acme.test'}],
  to:[{address:box.email}],date:'2026-01-01',text:'SENTINEL',messageId:'<test@example.test>',attachments:[]};
const application = {id:'app1',reference_number:1,company_name:'Acme',role:'Creative Writer',status:'submitted',revision:1};
async function exercise(origin, lang, width) {
  const page = await browser.newPage({viewport:{width,height:900},locale:lang,reducedMotion:'reduce',timezoneId:'UTC'});
  page.setDefaultTimeout(7000);
  const errors = [], posts = [], events = [], sends = [], results = {};
  let noHeader=false, closed=false, reader=false, link=null, reject=true, hold=false, requests=0, deleted=0;
  const seen=Promise.withResolvers(), release=Promise.withResolvers(), done=Promise.withResolvers();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text());});
  await page.addInitScript(()=>{
    document.addEventListener('securitypolicyviolation',e=>console.error(e.violatedDirective));
    window.attempts=0;
    const original = window.fetch;
    window.fetch = async (...args)=>{
      if (String(args[0]).endsWith('/send')) window.attempts++;
      const response = await original(...args);
      // Model a server rejection without a browser network diagnostic.
      return response.headers.has('x-stub-conflict') ? new Response('{"error":"revision_conflict"}',
        {status:409,headers:{'Content-Type':'application/json'}}) : response;
    };
  });
  await page.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url()), path=url.pathname;
    if (url.origin!==origin) {errors.push('unexpected destination');return route.abort();}
    if (!path.startsWith('/api/')) return route.continue();
    const send=json=>route.fulfill({json});
    if (path.endsWith('/session')) return send({roles:{praxis:reader?'reader':'member'},mailLinks:true,readOnly:true});
    if (path.endsWith('/lifecycle') && req.method()==='GET') return send({writable:false});
    if (path.endsWith('/accounts')) return send({items:[box],limit:5});
    if (path.endsWith('/folders')) return send({items:[{path:'INBOX'}]});
    if (path.endsWith('/messages')) return send({items:[item],uidValidity:'42'});
    if (path.endsWith('/messages/1')) return send(noHeader ? {...item,messageId:''} : item);
    if (path.endsWith('/send')) {sends.push(req.postDataJSON());return send({sentCopy:true});}
    if (path.endsWith('/knowledge')) return send({items:[{id:'1',title:'First',content:'Selected example'},
      {id:'2',title:'Second',content:'Excluded example'}]});
    if (path.endsWith('/applications')) return send({items:[closed?{...application,status:"rejected"}:application],next:null});
    if (path.endsWith('/applications/app1')) return send({item:application,questions:[],events:[]});
    if (!path.startsWith('/api/praxis-mail-links/v1/')) {errors.push(path);return route.abort();}
    requests++;
    const body = req.postDataJSON();
    if (path.endsWith('/lookup')) return send({link});
    if (req.method()==='GET') return send({items:[{...link,reference:'0123456789',available:1}],next:null});
    if (req.method()==='DELETE') {deleted++;assert.equal(body.confirmed,true);link=null;return send({deleted:true});}
    if (path.endsWith('/events')) {
      events.push(body);
      link.recorded=1;
      link.revision++;
      return send({id:'app1',status:body.status,revision:2});
    }
    posts.push(body);
    if (reject) {
      reject=false;
      return route.fulfill({json:{},headers:{'x-stub-conflict':'1'}});
    }
    const held=hold;
    if (held) {hold=false;seen.resolve();await release.promise;}
    link={linkId:body.requestId,applicationId:body.applicationId,recorded:0,revision:1};
    await send(link);
    if (held) done.resolve();
  });
  const L=x=>page.locator(x), enter=x=>L(x).press('Enter');
  const panel='[data-mail-link]', dialog=panel+' dialog', submit=dialog+' .mail-primary';
  async function state(name,selector=panel) {
    const text=await L(selector).innerText();
    assert.ok(text.trim() && !Object.hasOwn(results,name));
    results[name]=hash(text);
  }
  const mail=async()=>{
    await page.goto(origin+'/webmail?lang='+lang);
    await enter('.mail-row');
  };
  try {
    await mail();
    await L('[data-action=link]').waitFor();
    assert.equal(await L(panel+' h4').innerText(),titles[lang],'localized mail heading '+lang);
    await state('possible');
    await enter('[data-action=link]');
    await L(dialog+' h3:focus').waitFor();
    assert.equal(await L(submit).isDisabled(),true);
    await L(dialog+' [type=radio]').press('Space');
    await state('choice');
    await enter(submit);
    await L(dialog+' [role=status]:not(:empty)').waitFor();
    assert.ok(await L(dialog+' [type=radio]').isChecked());
    await state('conflict');
    await enter(submit);
    await L('[data-action=record]').waitFor();
    assert.equal(posts.length,2);
    assert.deepEqual(posts[0],posts[1],'stable retry id');
    assert.deepEqual(Object.keys(posts[0]).sort(),['applicationId','mailboxId','messageRef','requestId']);
    assert.match(posts[0].messageRef,/^[a-f0-9]{64}$/);
    await L(panel+' h4:focus').waitFor();
    await state('linked');
    await enter('[data-action=record]');
    await L(dialog+' select').press('ArrowDown');
    await L(dialog+' select').press('ArrowDown');
    assert.equal(await L(dialog+' select').inputValue(),'interview');
    assert.equal(events.length,0,'no automatic status');
    await state('review');
    await enter(submit);
    await L(panel+' h4:focus').waitFor();
    assert.equal(events.length,1);
    assert.deepEqual(events[0],{requestId:events[0].requestId,linkRevision:1,applicationRevision:1,confirmed:true,status:'interview'});
    assert.equal(await L('[data-action=record]').count(),0);
    await state('recorded');
    await enter('[data-action=draft]');
    await L(dialog+' select').nth(1).press('ArrowDown');
    assert.ok(await L(submit).isDisabled());
    await state('times');
    await L(dialog+' select').nth(1).press('ArrowUp');
    await enter(dialog+' .mail-dialog-content > button');
    await L(dialog+' input').first().press('Space');
    await state('template');
    await enter(submit);
    await L('textarea:focus').waitFor();
    const text=await L('textarea').inputValue();
    assert.ok(text.includes('Selected example')&&!text.includes('Excluded example')&&!text.includes('SENTINEL'));
    assert.equal(await page.evaluate(()=>window.attempts),0,'no unreviewed draft send');
    assert.equal(sends.length,0,'no unreviewed draft send');
    await enter('dialog [type=submit]');
    await L('.mail-review-text').waitFor();
    await L('dialog[open] .mail-primary').press('Enter');
    await state('draft-review','.mail-review-text');
    assert.equal(await page.evaluate(()=>window.attempts),0,'no send on Enter');
    assert.equal(sends.length,0,'no send on Enter');
    await page.keyboard.press('Escape');
    await enter('[data-action=unlink]');
    assert.equal(deleted,0);
    await state('unlink');
    await enter(submit);
    await L('[data-action=link]').waitFor();
    assert.equal(deleted,1);
    await enter('[data-action=link]');
    await L(dialog+' [type=radio]').press('Space');
    hold=true;
    await L(submit).evaluate(b=>{b.click();b.click();});
    await seen.promise;
    await page.goto(origin+'/?view=applications&app=app1&lang='+lang);
    await L('[data-application-mail]').waitFor();
    release.resolve();
    await done.promise;
    assert.equal(posts.length,3,'one POST for double activation');
    await page.reload();
    await L('[data-application-mail] button').waitFor();
    assert.match(await L('[data-application-mail]').innerText(),/0123456789/);
    await state('detail','[data-application-mail]');
    closed=true;
    await mail();
    await L('[data-action=unlink]').waitFor();
    assert.equal(await L('[data-action=record]').count(),0,'no change to a closed application');
    await state('closed');
    link={linkId:link.linkId,revision:2,merged:true};
    await mail();
    await L('[data-merged-link]').waitFor();
    assert.deepEqual(await L(panel+' button').evaluateAll(nodes=>nodes.map(n=>n.dataset.action)),['unlink']);
    assert.equal(await L(panel+' a').count(),0);
    await enter('[data-action=unlink]');
    await page.keyboard.press('Escape');
    assert.equal(deleted,1);
    await enter('[data-action=unlink]');
    await enter(submit);
    await L('[data-action=link]').waitFor();
    assert.equal(deleted,2);
    noHeader=true;
    const before=requests;
    await mail();
    await L(panel+' p').waitFor();
    assert.equal(await L(panel+' button').count(),0);
    assert.equal(requests,before);
    await state('unavailable');
    reader=true;
    const count=requests;
    await mail();
    await L('[data-mail-readonly]').waitFor();
    assert.equal(await L(panel).count(),0);
    await state('reader','[data-mail-readonly]');
    assert.equal(requests,count);
    assert.deepEqual(errors,[]);
    assert.equal(Object.keys(results).length,14);
    matrix[lang+'-'+width]=results;
    console.log(lang,width,'14 states passed');
  } finally { release.resolve();await page.close(); }
}
try {
  for (const lang of Object.keys(titles)) for (const width of [390,1200]) {
    await preview('.',origin=>exercise(origin,lang,width));
  }
  assert.equal(Object.keys(matrix).length,6);
  if (mode==='--capture') await writeFile(output,JSON.stringify(matrix,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(matrix,JSON.parse(await readFile(new URL('../tests/mail-links-observations.json',import.meta.url))));
} finally {await browser.close();}
