import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';
import { addDays, localDay } from '../../src/watchdog/model.mjs';

const source = `
  import { watchdogApi } from '../../web/praxis/watchdog-api.mjs';
  import radar from '../../web/radar/worker.mjs';
  const identity = {account:'acct_owner',role:'owner'};
  const now = new Date();
  export default {
    async fetch(request,env) {
      const path = new URL(request.url).pathname;
      if (path === '/test-cron') {
        const tasks = [];
        radar.scheduled({scheduledTime:+now},env,{waitUntil(task){tasks.push(task);}});
        await Promise.all(tasks);
        return new Response(null,{status:204});
      }
      return watchdogApi(request,env,identity,path.slice('/api/praxis-watchdog/v1/'.length),now);
    },
  };
`;
const origin = 'https://praxis.example.test';
const pref = {timeZone:'America/Campo_Grande',offsets:[],retentionDays:90};

test('Watchdog writes, revision guards and the scheduled handler use real local D1 semantics', async () => {
  const {outputFiles} = await build({stdin:{contents:source,resolveDir:new URL('.',import.meta.url).pathname},
    bundle:true,format:'esm',write:false,external:['cloudflare:workers']});
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules:[{type:'ESModule',path:'worker.mjs',contents:outputFiles[0].text}],
    compatibilityDate:'2026-12-02',d1Databases:['PRAXIS_DB'],
    bindings:{PRAXIS_WATCHDOG_ENABLED:'true'},
  }));
  try {
    const db = await mf.getD1Database('PRAXIS_DB');
    for (const name of [
      '0001_initial.sql','0002_rate_limits.sql','0003_opportunities.sql','0004_application_lifecycle.sql','0005_accounts.sql',
      '0010_webmail.sql','0011_watchdog.sql','0012_watchdog_mail.sql','0013_watchdog_notifications.sql',
    ]) {
      const sql = readFileSync(new URL('../../migrations/'+name,import.meta.url),'utf8');
      await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
    }
    await db.prepare("UPDATE praxis_accounts SET email='watchdog@example.test',status='active' WHERE id='acct_owner'").run();
    const api = (path,method = 'GET',data) => mf.dispatchFetch(origin+'/api/praxis-watchdog/v1/'+path,{
      method,...(data ? {headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)} : {}),
    });
    const settings = await api('settings','PUT',{revision:0,data:pref});
    assert.equal(settings.status,200);
    const id = 'synthetic_d1_example';
    const nextRenewalOn = addDays(localDay(new Date(),pref.timeZone),1);
    const data = {name:'Synthetic D1 example',status:'active',autoRenew:true,nextRenewalOn};
    assert.equal((await api('subscriptions','POST',{id,data})).status,201);
    assert.equal((await api('subscriptions','POST',{id,data})).status,200);
    const edited = await api('subscriptions/'+id,'PUT',{revision:1,data:{...data,name:'Edited example'}});
    assert.equal(edited.status,200);
    assert.equal((await edited.json()).revision,2);
    assert.equal((await api('subscriptions/'+id,'PUT',{revision:1,data})).status,409);
    assert.equal((await api('settings','PUT',{revision:1,data:{...pref,offsets:[7,1,0]}})).status,200);
    assert.deepEqual((await (await api('alerts')).json()).items,[]);
    for (let run = 0; run < 2; run++) {
      assert.equal((await mf.dispatchFetch(origin+'/test-cron')).status,204);
      const {items} = await (await api('alerts')).json();
      assert.equal(items.length,1);
      assert.equal(items[0].offset_days,1);
    }
    assert.equal((await api('subscriptions/'+id,'DELETE',{revision:2})).status,200);
    assert.equal((await api('subscriptions/'+id)).status,404);
  } finally { await mf.dispose(); }
});
