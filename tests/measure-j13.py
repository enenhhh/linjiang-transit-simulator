"""python3 tests/measure-j13.py ../logs/baseline [../logs/after]"""
from math import sin,cos,hypot,atan2
from pathlib import Path
import json,sys,bisect,csv
def measure(folder):
 d=Path(folder)
 rows=json.loads((d/'telemetry.json').read_text())
 g=json.loads((d/'initial.json').read_text())['geometry']
 def xy(s):
  k=bisect.bisect_right(g,[s,1e8]);u,x,z=g[k-1];v,X,Z=g[k];a=(s-u)/(v-u)
  return x+(X-x)*a,z+(Z-z)*a
 def pose(s):
  x,z=xy(s-6);X,Z=xy(s+2.4)
  return *xy(s),atan2(X-x,Z-z)
 def gap(x,z,h,p,q):
  dx,dz=p-x,q-z
  return hypot(max(0,abs(dx*sin(h)+dz*cos(h))-6),max(0,abs(-dx*cos(h)+dz*sin(h))-1.275))-hypot(.25,.25)
 def at(s):
  a=next((a for a in rows if a['s']>=s),None)
  return [round(a['t'],4),round(a['v']*3.6,3)] if a else [None,None]
 def body(a):return a['x'],a['z'],a['h']
 r=min(rows,key=lambda a:abs(a['t']-60.95))
 def ped(a):return next(p for p in a['info']['ped'] if p['id']=='p539')
 p=ped(r); predicted=[]
 for i in range(420):
  u=i*.05;x,z,h=pose(r['s']+u);dt=u/r['v']
  X,Z=p['x'],p['z'];dx,dz=p['v']*sin(p['h']),p['v']*cos(p['h'])
  line=abs((x-X)*cos(p['h'])-(z-Z)*sin(p['h']))-6*abs(sin(h-p['h']))-1.275*abs(cos(h-p['h']))-hypot(.25,.25)
  predicted.append([u,x,z,h,gap(x,z,h,X,Z),gap(x,z,h,X+dt*dx,Z+dt*dz),line])
 def export(name,labels,data):
  with (d/name).open('w') as f:
   c=csv.writer(f);c.writerow(labels.split());c.writerows(data)
 export('prediction.csv','ds x z heading staticNet linearNet lineNet',predicted)
 arc=[a for a in rows if 307.213205<=a['s']<340.006522]
 actual=[]
 for a in arc:
  p1=ped(a);actual.append([a['t'],a['s'],a['v'],a['a'],*body(a),p1['x'],p1['z'],p1['mode'],p1['e'],gap(*body(a),p1['x'],p1['z']),a['info']['probes'][0][6],a['light']])
 export('arc.csv','t s v a x z h px pz mode edge netGap probe light',actual)
 hard=[a for a in arc if a['a']<=-3.5]
 def low(q):return min(a['a'] for a in q)
 j=[a for a in rows if 340.006522<=a['s']<365]
 hit=[a for a in arc if a['info']['probes'][0][6]=='p539']
 a0=next(a for a in rows if a['s']>365)
 out=dict(tEnd=rows[-1]['t'],sEnd=rows[-1]['s'],red=rows[-1]['redRuns'],marks={s:at(s) for s in (125.577041,133.577041,307.213205,325,330,336.17,340.006522,348,365,391.465098,399.465098,490)},brake=low(arc),minV=min(a['v'] for a in arc),hardSeconds=len(hard)/60,afterBrake=low(j),queueBelowHalf=sum(a['v']<.5 for a in j)/60,lineCrossColor=a0['light'],minActual=min(a[11] for a in actual),minProjection=[min(a[i] for a in predicted) for i in (4,5,6)],actualEdgeChange=next((a[0] for a in actual if a[10]!=9503),None),p539Times=[hit[0]['t'],hit[-1]['t']] if hit else [],at6095=[r['s'],r['a'],r['info']['probes'],r.get('line')],wholeMinA=low(rows))
 # SAT separation for recorded, same-level nearby vehicle rectangles.
 def sep(a,o):
  ID,x,z,h,v,l,w,y=o
  dx,dz=x-a['x'],z-a['z']
  def support(h,l,w,n):return .5*(l*abs(cos(h-n))+w*abs(sin(h-n)))
  return max(abs(dx*sin(n)+dz*cos(n))-support(a['h'],12,2.55,n)-support(h,l,w,n) for h0 in (h,a['h']) for n in (h0,h0+1.5707963267948966))
 local=[a for a in rows if 307.214<=a['s']<=391.465]
 cars=[(sep(a,o),a['t'],o[0]) for a in local for o in a['info']['near'] if abs((o[7] or 0)-a['info']['y'])<1.5]
 people=[(gap(*body(a),p['x'],p['z']),a['t'],p['id']) for a in local for p in a['info']['ped']]
 out.update(localMinSAT=min(cars),vehicleOverlaps=sum(d[0]<0 for d in cars),localMinPed=min(people),pedDiscOverlaps=sum(d[0]<0 for d in people),
            queueFirst26=next(([a['t'],a['s'],a['leader']['gap']] for a in arc if (a['leader'] or {}).get('id')==26),None),
            lightsAt365=[a0['t'],a0['signalColor'],a0['line']], 
            p571Min=min((g for g in people if g[2]=='p571'),default=None))
 # 1290: compare observed poses to a constant-speed, fixed-other-traffic counterfactual.
 start=next(a for a in rows if a['t']>=92.149)
 crossing=[]
 for a in local:
  if not start['t']<=a['t']<=start['t']+5:continue
  o=next((o for o in a['info']['near'] if o[0]==4753),None)
  if not o:continue
  x,z,h=pose(start['s']+(a['t']-start['t'])*start['v'])
  crossing.append([a['t'],a['s'],a['v'],a['a'],*body(a),*o[1:7],x,z,h,sep(a,o),sep(dict(x=x,z=z,h=h),o)])
 if crossing:
  export('1290.csv','time s v a x z h otherX otherZ otherH otherV otherLen otherWid simX simZ simH actualSAT simSAT',crossing)
  out['counterfactual4753']=[start['t'],start['v'],min(a[-2] for a in crossing),min(a[-1] for a in crossing),sum(a[-1]<0 for a in crossing)/60]
 out['frontCross1290'] = next(([a['t'],a['signalColor']] for a in local if a['s']>365.28451),None)
 (d/'metrics.json').write_text(json.dumps(out,indent=2));print(d,out)
 return rows
q=[measure(f) for f in sys.argv[1:]]
if len(q)>1:print('first difference (s,v,a)',next((a['t'] for a,b in zip(*q) if any(a[k]!=b[k] for k in ('s','v','a'))),None))
