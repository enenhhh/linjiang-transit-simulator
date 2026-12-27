"""python3 tests/compare15.py <phase-two-log-directory>"""
from pathlib import Path
import sys,json,csv,math
log=Path(sys.argv[1])
def get(k):return json.loads((log/(k+'.json')).read_text())
def export(n,rows):
 with (log/(n+'.csv')).open('w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(dict.fromkeys(k for r in rows for k in r)));w.writeheader();w.writerows(rows)
before,after=get('run13'),get('final15')
for x,y in zip(before,after):
 kind=x['stats']['kind']
 assert y['stats']['kind']==kind
 if kind=='csv':
  assert y['stats']['minGap']>=x['stats']['minGap'] and y['stats']['drop']>x['stats']['drop']
  assert y['stats']['minCmd']<0
 if kind in ('emergency','short','steady','berth'):
  for k in ('gap','s','v','a'):
   assert len(x['trace'])==len(y['trace'])
   assert max(abs(a[k]-b[k]) for a,b in zip(x['trace'],y['trace']))<1e-7,(kind,k)
 if kind=='berth':assert x['stats']['peakBrake']==y['stats']['peakBrake'] and y['stats']['source']=='berth-zero'
 for label,q in [('13',x),('15',y)]:
  if kind=='csv':export('follow'+label,q['trace'])
  print(label,kind,'min gap',q['stats']['minGap'],'peak decel',q['stats']['peak'],'min jerk',q['stats']['jerk'],'travel',sum(a['v']/60 for a in q['trace']),'events',q['stats']['events'])
for a,b in zip(get('bends13'),get('bends15')):
 assert a['stats']['node']==b['stats']['node']
 if a['stats']['kind']!='cross':continue
 for v,c in [(13,a),(15,b)]:
  r=c['r'];stop=next(t for t in r if t['v']==0);brake=next(t for t in r if t['a']<0)
  print(v,c['stats']['node'],'first stop',stop['t'],'travel to stop',stop['s']+18,'net',c['stats']['minNet'],'jerk while moving',min((t['a']-p['a'])*60 for t,p in zip(r[1:],r) if t['v']>0))
 assert a['r']==b['r']
for v in (13,15):
 lines=(log/('cross%d.log'%v)).read_text().splitlines()
 print(v,'marked crossing',lines[-1])
 assert len(lines)==21 and all(json.loads(x)['overlap']==0 for x in lines[:-1])
assert (log/'cross13.log').read_bytes()==(log/'cross15.log').read_bytes()
print('PASS')
