import assert from 'node:assert/strict';
import test from 'node:test';
import { feedBody, feedJson } from '../src/feed-http.mjs';
import { guardCurator } from '../src/feed-gate.mjs';
import { guardShare } from '../src/share-gate.mjs';
import { folderQuery, readMailJson, sendInput, workspaceMailWrite } from '../src/webmail-contract.mjs';

const id = '00000000-0000-4000-8000-000000000001';
const draft = { requestId:id, confirmed:true, to:'recipient@example.test', subject:'Test', text:'Example' };

test('Webmail review requires explicit consent for plain and rich sends', () => {
  for (const rich of [false,true]) {
    for (const confirmed of [undefined,false,1,'true']) {
      assert.throws(() => sendInput({...draft,confirmed},rich), /mail_invalid/);
    }
    assert.throws(() => sendInput({...draft,subject:'Test\r\nOther'},rich), /mail_invalid/);
    const clean = sendInput({...draft,from:'unused@example.test',account:'ignored'},rich);
    assert.deepEqual(clean, {...draft,inReplyTo:undefined,...(rich ? {attachments:[]} : {})});
  }
  const path = 'accounts/' + id + '/send';
  assert.equal(workspaceMailWrite('POST',path),true);
  for (const method of ['GET','PUT','DELETE']) assert.equal(Boolean(workspaceMailWrite(method,path)),false);
});

test('mail folder cursors bind attachment indexes to valid message identifiers', () => {
  const query = {folder:'INBOX',validity:'42',uid:'4294967295',index:'31'};
  for (const action of ['inline-image','attachment']) {
    assert.deepEqual(folderQuery(action,query), {...query,uid:4294967295,index:31});
    for (const patch of [{validity:null},{uid:'4294967296'},{index:'32'},{uid:'0'}]) {
      assert.throws(() => folderQuery(action,{...query,...patch}), /mail_invalid/);
    }
  }
});

function streamed(...chunks) {
  const body = new ReadableStream({start(controller) {
    for (const chunk of chunks) controller.enqueue(chunk);
    controller.close();
  }});
  return new Response(body,{headers:{'Content-Type':'application/json; charset=utf-8'}});
}

test('Webmail counts bytes across chunks and releases the reader after failure', async () => {
  const bytes = new TextEncoder().encode('"Olá"');
  const split = () => streamed(bytes.slice(0,4),bytes.slice(4));
  assert.equal(await readMailJson(split(),bytes.length),'Olá');
  const large = split();
  await assert.rejects(readMailJson(large,bytes.length-1),/mail_invalid/);
  assert.equal(large.body.locked,false);
  await assert.rejects(readMailJson(streamed(Uint8Array.of(34,255,34))),/mail_invalid/);
});

test('feed boundaries reject malformed UTF-8 and oversized JSON and keep responses private', async () => {
  const bytes = new TextEncoder().encode('"' + 'a'.repeat(131070) + '"');
  assert.equal((await feedBody(streamed(bytes))).length,131070);
  await assert.rejects(feedBody(streamed(bytes,Uint8Array.of(32))),/Body too large/);
  await assert.rejects(feedBody(streamed(Uint8Array.of(34,255,34))),/Invalid JSON/);
  assert.equal(feedJson({}).headers.get('Cache-Control'),'private, no-store');
});

test('unverified callbacks cannot return a successful response from either access gate', async () => {
  const issuer = 'https://example.cloudflareaccess.com', aud = 'a'.repeat(64);
  const context = {
    request:new Request('https://share.horologiarius.com/',{headers:{'Cf-Access-Jwt-Assertion':'fixture'}}),
    env:{SHARE_RUNTIME:'production',CF_PAGES_BRANCH:'share-vault',ACCESS_TEAM_DOMAIN:issuer,
      SHARE_ACCESS_AUD:aud,SHARE_SESSION_NOT_BEFORE:'1',PRAXIS_FEED_ENABLED:'true',PRAXIS_DB:{},
      PRAXIS_FEED_ACCESS_AUD:aud,PRAXIS_FEED_SERVICE_TOKEN_ID:'b'.repeat(32)+'.access'},
    data:{},next:() => assert.fail('unexpected downstream request'),
  };
  for (const gate of [guardShare,guardCurator]) {
    const response = await gate(context,() => async () => new Response('unexpected'));
    assert.equal(response.status,401);
    assert.deepEqual(await response.json(),{error:'invalid_session'});
    assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  }
});

test('search and filing requests are bounded before reaching a mailbox', () => {
  assert.deepEqual(folderQuery('search-messages',{folder:'INBOX',q:'  invoice '}),{folder:'INBOX',search:'invoice'});
  for (const q of ['','   ','a'.repeat(201),'line\nbreak']) {
    assert.throws(() => folderQuery('search-messages',{folder:'INBOX',q}),/mail_invalid/);
  }
  const base = {folder:'INBOX',validity:'42',operation:'archive',uids:[3,3,4]};
  assert.deepEqual(folderQuery('update-messages',base),{folder:'INBOX',validity:'42',operation:'archive',uids:[3,4]});
  for (const patch of [{operation:'erase-all'},{uids:[]},{uids:['1']},{uids:[0]},{uids:Array.from({length:101},(_,i) => i+1)},
    {validity:undefined},{operation:'move'},{operation:'move',destination:'INBOX'}]) {
    assert.throws(() => folderQuery('update-messages',{...base,...patch}),/mail_invalid/);
  }
  const path = 'accounts/00000000-0000-4000-8000-000000000001/messages';
  assert.equal(workspaceMailWrite('PUT',path),true);
  assert.equal(Boolean(workspaceMailWrite('DELETE',path)),false);
});
