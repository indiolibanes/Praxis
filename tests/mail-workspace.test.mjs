import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceMail } from '../web/mail/workspace.mjs';
import { mailboxInput, maxMessageBytes, sendInput } from '../src/webmail-contract.mjs';

const box = mailboxInput({provider:'custom',label:'Fixture',email:'a@example.test',password:'fixture',
  imap:{host:'imap.fastmail.com',port:993},smtp:{host:'smtp.fastmail.com',port:465}});
const draft = sendInput({requestId:'00000000-0000-4000-8000-000000000001',confirmed:true,
  to:'b@example.test',subject:'Fixture',text:'Synthetic message'});
const query = {folder:'INBOX',uid:7,validity:'42'};
const resolve = async () => '192.0.2.1';

function fixture(overrides = {}) {
  const events = [];
  const client = {
    on(){}, async connect(){ events.push('connect'); }, close(){ events.push('close'); },
    mailbox:{uidValidity:42n,exists:1},
    async getMailboxLock(folder,{readOnly}) {
      events.push([folder,readOnly]);
      return {release(){ events.push('release'); }};
    },
    async fetchOne(){ return {uid:7,size:1}; },
    ...overrides,
  };
  return {events,client,run:createWorkspaceMail({resolve,imap:()=>client})};
}

test('stale mailbox and missing page anchor release the lock without reading another message', async () => {
  let calls=0;
  const {events,run}=fixture({async fetchOne(){calls++;return false;}});
  await assert.rejects(run('get-message',box,{...query,validity:'41'}),{message:'mail_folder_changed',status:409});
  assert.equal(calls,0);
  await assert.rejects(run('list-messages',box,{...query,before:9}),{message:'mail_folder_changed',status:409});
  assert.equal(calls,1);
  const cycle=['connect',['INBOX',true],'release','close'];
  assert.deepEqual(events,[...cycle,...cycle]);
});

test('oversized messages keep summary only and reject both file routes before downloading', async () => {
  const fields=[];
  const {run}=fixture({async fetchOne(uid,options){fields.push(options);return {uid,size:maxMessageBytes+1};}});
  const item=await run('get-message',box,query);
  assert.equal(item.oversized,true);
  assert.equal(item.text,'');
  assert.deepEqual(item.attachments,[]);
  for (const action of ['attachment','inline-image'])
    await assert.rejects(run(action,box,{...query,index:0}),{message:'mail_invalid',status:413});
  assert.equal(fields.length,3);
  assert.ok(fields.every(field=>field.size && !field.source));
});

test('source size and vanished UID are checked again after fetching metadata', async () => {
  for (const [raw,status] of [[false,404],[{source:Buffer.alloc(maxMessageBytes+1)},413]]) {
    const {run,events}=fixture({async fetchOne(uid,fields){return fields.source ? raw : {uid,size:1};}});
    await assert.rejects(run('get-message',box,query),{status});
    assert.deepEqual(events.slice(-2),['release','close']);
  }
});

test('marking unread removes only the seen flag under a writable lock', async () => {
  const calls=[];
  const {run,events}=fixture({async messageFlagsRemove(...args){calls.push(args);return true;}});
  assert.deepEqual(await run('flags',box,{...query,read:false}),{unread:true});
  assert.deepEqual(calls,[[7,['\\Seen'],{uid:true}]]);
  assert.deepEqual(events,['connect',['INBOX',false],'release','close']);
});

test('implicit TLS mode refuses upgrade-only endpoints before resolution', async () => {
  let calls=0;
  const run=createWorkspaceMail({requireImplicitTls:true,resolve:async()=>{calls++;return '192.0.2.1';}});
  for (const key of ['imap','smtp']) {
    const settings={...box.settings,[key]:{...box.settings[key],secure:false}};
    await assert.rejects(run('verify',{...box,settings},{}),{message:'mail_server_invalid',status:400});
  }
  assert.equal(calls,0);
});

test('oversized compiled MIME never reaches the SMTP transport', async () => {
  let calls=0;
  const run=createWorkspaceMail({resolve,compile:{async sendMail(){return {message:Buffer.alloc(maxMessageBytes+1)};}},
    smtp(){calls++;}});
  await assert.rejects(run('send',box,draft),{message:'mail_invalid',status:400});
  assert.equal(calls,0);
});

for (const [error,expected] of [[{responseCode:550},'mail_send_rejected'],[{code:'ECONNRESET'},'mail_send_uncertain']]) {
  test('SMTP reports '+expected+' without retry or append', async () => {
    const events=[];
    const run=createWorkspaceMail({resolve,imap(){events.push('imap');},
      smtp:()=>({async sendMail(){events.push('smtp');throw Object.assign(new Error('fixture'),error);}})});
    await assert.rejects(run('send',box,draft),{message:expected,status:502});
    assert.deepEqual(events,['smtp']);
  });
}

test('accepted delivery survives a failed Sent copy without resending', async () => {
  const sent=[],copies=[];
  const {client,events}=fixture({
    async list(){return [{path:'Sent',flags:new Set(),specialUse:'\\Sent'}];},
    async append(...args){copies.push(args);throw new Error('fixture');},
  });
  const run=createWorkspaceMail({resolve,imap:()=>client,
    smtp:()=>({async sendMail(message){sent.push(message);return {accepted:[draft.to]};}})});
  assert.deepEqual(await run('send',box,draft),{sentCopy:false});
  assert.equal(sent.length,1);
  assert.deepEqual(copies,[['Sent',sent[0].raw,['\\Seen']]]);
  assert.deepEqual(events,['connect','close']);
});

test('implicit TLS mode still lets iCloud submit through STARTTLS', async () => {
  const run=createWorkspaceMail({requireImplicitTls:true,resolve,imap(){throw Object.assign(new Error('fixture'),{code:'ECONNRESET'});}});
  const settings={...box.settings,imap:{host:'imap.mail.me.com',port:993,secure:true},
    smtp:{host:'smtp.mail.me.com',port:587,secure:false}};
  await assert.rejects(run('list-folders',{...box,settings},{}),error => error.message!=='mail_server_invalid');
});
