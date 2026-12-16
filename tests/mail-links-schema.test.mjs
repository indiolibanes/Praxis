import test from 'node:test';
import assert from 'node:assert/strict';
import { d1, migrations } from './sqlite-d1.mjs';
import { inviteAccount } from '../src/accounts.mjs';
import { createApplication } from '../src/applications.mjs';

test('SQLite enforces scoped mail link keys, parent ownership and checks', async t => {
  const db = d1({schema:[...migrations,'0015_mail_application_links.sql']});
  const {sql} = db;
  t.after(()=>sql.close());
  const owner = 'acct_owner';
  const {account} = await inviteAccount(db,owner,{email:'member@example.test'});
  await createApplication(db,owner,'test',crypto.randomUUID(),{company:'Example',role:'Writer',status:'submitted'});
  const {id} = sql.prepare('SELECT id FROM applications').get();
  const link = crypto.randomUUID(), ref = 'a'.repeat(64);
  const insert = sql.prepare('INSERT INTO praxis_mail_application_links VALUES(?,?,?,?,?,?,?)');
  const values = [owner,link,'box',ref,id,1,null];
  for (const [index,value] of [[0,account.id],[0,'unknown'],[1,'bad'],[2,''],[3,'a'],[3,'X'.repeat(64)],
    [4,'unknown'],[5,0],[5,1.5],[6,'invalid'],...[0,1,2,3,4,5].map(i=>[i,null])]) {
    assert.throws(()=>insert.run(...values.with(index,value)),/constraint failed/i);
  }
  insert.run(...values);
  assert.throws(()=>insert.run(...values.with(1,crypto.randomUUID())),/UNIQUE/);
  assert.throws(()=>insert.run(...values.with(3,'b'.repeat(64))),/UNIQUE/);
  assert.throws(()=>sql.exec('DELETE FROM applications'),/FOREIGN KEY/);
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
});
