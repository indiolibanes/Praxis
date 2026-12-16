import assert from 'node:assert/strict';
import test from 'node:test';
import {messageReference, suggest, signals, templates} from '../src/mail-application-rules.mjs';

const app = {company_name:'Ácme',role:'Creative Writer',reference_number:4};
const check = (subject,sender='hr@acme.test') => suggest(subject,sender,[app]);
test('mail signals recognize whole phrases in all three languages', () => {
  assert.equal(Object.keys(signals).length,5);
  for (const [status,terms] of Object.entries(signals)) {
    assert.equal(terms.length,6);
    for (const term of terms) assert.equal(check(term.toUpperCase()).status,status,term);
  }
  assert.equal(check('ACME job offers').status,null);
  for (const language of ['pt-BR','en','it']) assert.equal(templates[language].length,3);
});

test('automatic replies and conflicting or negated subjects suppress mail suggestions', () => {
  for (const prefix of ['Automatic reply','Resposta automática','Risposta automatica','Newsletter','Unsubscribe',
    'Cancelar inscrição','Annulla iscrizione','Out of office','Application received','Candidatura recebida',
    'Candidatura ricevuta','Re: Fwd','Not','Não','Non','Application unsuccessful']) {
    assert.deepEqual(check(prefix+': Interview invitation ACME'),{matches:[],status:null},prefix);
  }
  for (const from of ['no-reply','noreply','mailer-daemon']) {
    assert.deepEqual(check('ACME job offer',from+'@acme.test'),{matches:[],status:null});
  }
});

test('mail ranking uses exact terms, a threshold and deterministic ties', () => {
  assert.equal(check('AcmeX').matches.length,0);
  assert.equal(check('Creative Writer','hr@acme.linkedin.com').matches.length,0);
  assert.equal(check('Creative Writer').matches[0].score,4);
  assert.equal(check('ACME creative writer').matches[0].score,7);
  const result = suggest('Acme','',[4,2,1,3].map(reference_number => ({...app,reference_number})));
  assert.deepEqual(result.matches.map(m=>m.item.reference_number),[1,2,3]);
});

test('mail references preserve case, scope and a single bounded header', async () => {
  const ref = await messageReference('a',' <X@a> ');
  assert.match(ref,/^[a-f0-9]{64}$/);
  assert.equal(await messageReference('a','<X@a>'),ref);
  assert.notEqual(await messageReference('b','<X@a>'),ref);
  assert.notEqual(await messageReference('a','<x@a>'),ref);
  for (const bad of ['','x@a','<a b@c>','<a@b><c@d>','<x@a@b>','<'+'é'.repeat(500)+'@b>']) {
    assert.equal(await messageReference('a',bad),null);
  }
});

test('forwarded subjects in all three languages suppress mail suggestions, after any reply prefixes', () => {
  // Outlook in Italian forwards with "I:" and replies with "R:"; Portuguese uses "ENC:" and "RES:" (S10 audit, phase 4).
  for (const prefix of ['I:','R: I:','RE: I:','Inoltro:','ENC:','RES: ENC:','Res: Fwd:','Fw:','FWD:','Re: Re: Fw:']) {
    assert.deepEqual(check(prefix+' Interview invitation ACME'),{matches:[],status:null},prefix);
  }
  for (const reply of ['R:','RES:','Re:','RE: RE:']) assert.equal(check(reply+' Interview invitation ACME').status,'interview',reply);
  assert.equal(check('Interview invitation ACME: I confirm').status,'interview');
});

test('suppress do-not-reply sender tokens without matching unrelated addresses', () => {
  for (const user of ['donotreply','DO-NOT-REPLY','jobs+donotreply','do-not-reply.eu'])
    assert.deepEqual(check('Interview invitation ACME',user+'@acme.test'),{matches:[],status:null});
  for (const address of ['adonotreply@acme.test','donotreplying@acme.test','hr@donotreply.test'])
    assert.equal(check('Interview invitation ACME',address).status,'interview');
});
