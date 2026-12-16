import assert from 'node:assert/strict';
import test from 'node:test';
import { imapText, readImap, readJmap } from '../web/mail/adapters.mjs';
import { pageSize } from '../web/mail/config.mjs';

const mail = 'urn:ietf:params:jmap:mail';
const box = {sessionUrl:'https://mail.example.test/session',secret:'fixture'};
const session = {apiUrl:'https://mail.example.test/api',primaryAccounts:{[mail]:'a'},
  accounts:{a:{accountCapabilities:{[mail]:{}}}}};
const fetcher = reply => async (url,options) => {
  assert.equal(options.redirect,'error');
  if (url===box.sessionUrl) return Response.json(session);
  assert.equal(url,session.apiUrl);
  return Response.json({methodResponses:reply(JSON.parse(options.body).methodCalls)});
};

test('JMAP drops missing messages without shifting the provider pagination offset', async () => {
  const result = await readJmap(box,{action:'messages',folder:'in',offset:4},fetcher(([query]) => {
    assert.equal(query[1].position,4);
    return [['Email/query',{accountId:'a',ids:['missing','m'],position:4,total:7},'q'],
      ['Email/get',{accountId:'a',list:[{id:'m',keywords:{$seen:true}}]},'m']];
  }));
  assert.equal(result.next,6);
  assert.deepEqual(result.items.map(row=>[row.id,row.unread]),[['m',false]]);
});

test('JMAP refuses mismatched response identities and oversized responses', async () => {
  for (const [accountId,tag] of [['other','f'],['a','wrong']]) {
    await assert.rejects(readJmap(box,{action:'folders'},fetcher(()=>
      [['Mailbox/get',{accountId,list:[]},tag]])),/JMAP method failed/);
  }
  await assert.rejects(readJmap(box,{action:'folders'},async ()=>
    new Response(new Uint8Array(2*1024*1024+1))),/response too large/);
});

test('JMAP retries a lost anchor once with the checkpoint overlap and original window', async () => {
  const at='2026-01-02T00:00:00.000Z', before='2026-01-03T00:00:00.000Z';
  const queries=[];
  const result=await readJmap(box,{action:'watchdog-scan',since:at,before,cursor:{protocol:'jmap',at,anchor:'old'}},
    fetcher(([[name,args]])=>{
      if (name==='Mailbox/get') return [[name,{accountId:'a',list:[{id:'in',role:'inbox'}]},'f']];
      queries.push(args);
      if (queries.length===1) return [['error',{type:'anchorNotFound'},'q']];
      return [['Email/query',{accountId:'a',ids:['next']},'q'],
        ['Email/get',{accountId:'a',list:[{id:'next',receivedAt:at}]},'m']];
    }));
  assert.equal(queries.length,2);
  assert.equal(queries[0].anchor,'old');
  assert.equal(queries[1].anchor,undefined);
  assert.deepEqual(queries[1].filter,{inMailbox:'in',after:'2026-01-01T23:59:59.000Z',before});
  assert.deepEqual(result.cursor,{protocol:'jmap',at,anchor:'next'});
});

test('JMAP rejects a nonempty page that cannot advance the scan', async () => {
  await assert.rejects(readJmap(box,{action:'watchdog-scan',since:'2026-01-01T00:00:00.000Z'},
    fetcher(([[name]])=> name==='Mailbox/get'
      ? [[name,{accountId:'a',list:[{id:'in',role:'inbox'}]},'f']]
      : [['Email/query',{accountId:'a',ids:['gone']},'q'],['Email/get',{accountId:'a',list:[]},'m']])),
  /did not advance/);
});

test('IMAP excludes attachment subtrees, prefers plain text and clips streamed bytes', async () => {
  const client={
    fetchOne:async()=>({uid:7,bodyStructure:{type:'multipart/mixed',childNodes:[
      {type:'multipart/alternative',disposition:'ATTACHMENT',childNodes:[{type:'text/plain',part:'1.1'}]},
      {type:'text/html',part:'2'},{type:'text/plain',part:'3'}]}}),
    download:async(uid,part,options)=>{
      assert.deepEqual([uid,part,options],[7,'3',{uid:true,maxBytes:5}]);
      return {content:[Buffer.from('ab'),Buffer.from('cde')]};
    },
  };
  const item=await imapText(client,7,'9',4);
  assert.deepEqual([item.id,item.text,item.truncated],['9.7','abcd',true]);
});

test('IMAP paginates newest first in read-only mode and closes after failure', async () => {
  let closed=0;
  const client={
    on(){},connect:async()=>{},close(){closed++;},
    mailboxOpen:async(name,options)=>{
      assert.deepEqual([name,options],['Inbox',{readOnly:true}]);
      return {uidValidity:11n,exists:pageSize+3};
    },
    fetchAll:async range=>{
      assert.equal(range,'2:'+(pageSize+1));
      return [{uid:2},{uid:8}];
    },
  };
  const query={action:'messages',folder:'Inbox',offset:2};
  const create=()=>client;
  const result=await readImap({},query,create);
  assert.deepEqual(result.items.map(item=>item.id),['11.8','11.2']);
  assert.equal(result.next,pageSize+2);
  assert.equal(closed,1);
  client.fetchAll=async()=>{throw new Error('fixture failure');};
  await assert.rejects(readImap({},query,create),/fixture failure/);
  assert.equal(closed,2);
});
