"""Mutate one isolated checkout at a time. No external requests or credentials."""
from pathlib import Path
import os,subprocess as sp,sys,json
root=Path(sys.argv[1]).resolve()
root.mkdir(parents=True,exist_ok=True)
api='web/praxis/limits-api.mjs'
handoff='ui/Handoff.tsx'
lab='ui/LimitsLab.tsx'
gate='src/share-gate.mjs'
bridge='ui/limits-bridge.ts'
tests='node --test tests/limits.test.mjs'
browser='node scripts/ui-limits-check.mjs --verify'
mutants=[]
def add(name,changes,marker,command=tests):
 mutants.append((name,changes,marker,command))
for name,secret in [('request','SYNTHETIC REQUEST PHRASE'),('filename','private-sentinel.txt'),('secret','sk-synthetic0123456789123456789')]:
 add(name,[(api,'...values, hash, now, now',f"...values, hash, now, '{secret}'")],'Limits never stores or logs')
add('cross-account',[(api,'FROM praxis_limits WHERE account_id=?\n',"FROM praxis_limits WHERE account_id=? OR 1=1\n")],'Limits isolates accounts')
add('missing-gate',[(api,"!validAccountId(identity?.account) || !['owner', 'member'].includes(identity.role)",'false')],'Limits gate rejects')
add('preview',[(gate,"origin === praxisOrigin &&","true &&"),(api,"origin !== 'https://praxis.indiolibanes.dev'","false")],'Limits gate rejects')
add('outcome',[(api,'plan && outcomes.includes(outcome)','plan')],'Limits validates JSON')
add('negative', [('src/limits-contract.mjs','data[key] >= 0','true')],'Limits validates JSON')
add('duplicate',[(api,'create ? input.requestId :','create ? crypto.randomUUID() :')],'Limits isolates accounts')
add('revision',[(api,'AND revision=? RETURNING ${columns}','AND revision>=? RETURNING ${columns}')],'Limits isolates accounts')
add('confirmation',[(api,'if (remove) requireInput(input.confirm === true);','')],'Limits isolates accounts')
add('expiry',[(bridge,'age < 1800000','age < 3600000')],'expired bridge',browser)
add('content',[(handoff,'at: Date.now(), provider: key','text: item.text, at: Date.now(), provider: key')],'metrics only',browser)
for label,action in [('copy',"void copyPackage('automatic')"),('open',"window.open('about:blank')")]:
 add('auto-'+label,[(handoff,'settle(section);',action+'; settle(section);')],'explicit copy and open only',browser)
add('connect-src',[('web/praxis/functions/_middleware.js',"connect-src 'self';","connect-src 'self' https://extra.example.test;")],'Limits gate rejects')
for lang,word in [('pt','Provedor'),('en','Provider'),('it','Fornitore')]:
 add('missing-'+lang,[(lab,"'"+word+"'","''")],'Expected values to be strictly deep-equal',browser)
add('inventory',[('scripts/ui-equivalence.mjs',"'handoff','limits','integrations'","'handoff','integrations'")],'CI and inventories require','node --test tests/ci-workflow.test.mjs')
def run(command,path):
 with path.open('w') as log:
  result=sp.run(command.split(),stdout=log,stderr=sp.STDOUT,timeout=240)
 return result.returncode
assert not sp.check_output(['git','status','--porcelain'])
for name,changes,marker,command in mutants:
 if len(sys.argv)>2 and name not in sys.argv[2:]:continue
 saved={}
 print(name,flush=True)
 try:
  for filename,old,new in changes:
   p=Path(filename)
   source=p.read_text()
   assert source.count(old)==1,(filename,old)
   saved[p]=source
   p.write_text(source.replace(old,new))
  assert run('npm run build',root/(name+'-build.log'))==0
  log=root/(name+'-red.log')
  code=run(command,log)
  if code==0 or marker not in log.read_text():
   print(log.read_text()[-2500:], flush=True)
   raise AssertionError(name)
 finally:
  for p,source in saved.items():p.write_text(source)
  assert not sp.check_output(['git','status','--porcelain'])
  assert run('npm run build',root/(name+'-restore.log'))==0
  assert run(command,root/(name+'-green.log'))==0,name
 print('DETECTED AND RESTORED',name,marker,flush=True)
