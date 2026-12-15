from pathlib import Path
from PIL import Image
import sys,json,hashlib,subprocess
root=Path(sys.argv[1])
def pixels(p):
 im=Image.open(p).convert("RGBA")
 return [im.size,hashlib.sha256(im.tobytes()).hexdigest()]
def read(d):
 shots={str(f.relative_to(d)):pixels(f) for f in d.rglob('*.png')}
 pairs={}
 for k in shots:
  other=k.replace("watchdog/base/","watchdog/head/").replace("webmail/base-","webmail/head-")
  if k!=other:pairs[k]=[shots[k],shots[other]]
 assert pairs
 (d/'rgba.json').write_text(json.dumps(pairs,indent=2))
 print(d,len(pairs),'differences',sum(x!=y for x,y in pairs.values()),flush=True)
 return pairs
pairs=read(root/'pair')
diff={k:v for k,v in pairs.items() if v[0]!=v[1]}
assert all(k.startswith('webmail/base-') for k in diff)
groups=set()
for k in diff:
 lang,g=k.split('base-')[1].replace('pt-BR','pt_BR').split('-')[:2]
 groups.add((lang.replace('_','-'),g))
seen={}
if (root/'classification.json').exists():
 seen=json.load(open(root/'classification.json'))
 groups={(l,g) for l,g in groups if any(k not in seen and k.startswith('webmail/base-'+l+'-'+g+'-') for k in diff)}
 print('Pending keys from first campaign',sorted(set(diff)-set(seen)))
for i in range(5 if seen else 0,20):
 if not groups: break
 for tree,kind in [('../s9','bb'),('.','ab')]:
  d=root/(kind+str(i))
  for lang,g in sorted(groups):
   subprocess.run(['node','scripts/ui-webmail-check.mjs','--verify','--base','../s9','--head',tree,'--locale',lang,'--scenario',g,'--output',str(d/'webmail')],check=True)
  r=read(d)
  for k,(a,b) in r.items():
   if k not in diff:continue
   assert (d/k).with_suffix('.json').read_bytes()==(d/k.replace('base-','head-')).with_suffix('.json').read_bytes()==(root/'pair'/k).with_suffix('.json').read_bytes()
   if diff[k][1]==a or (tree=='../s9' and diff[k][1]==b):seen.setdefault(k,[]).append([d.name,'identical original on S9'])
   if tree=='.' and a==b:seen.setdefault(k,[]).append([d.name,'exact paired repeat'])
 (root/'classification.json').write_text(json.dumps(seen,indent=2))
 groups={(l,g) for l,g in groups if any(k not in seen and k.startswith('webmail/base-'+l+'-'+g+'-') for k in diff)}
assert not groups,groups
