#!/usr/bin/env python3
"""Raw G8 performance/state/image gate. No test runs here."""
import json,sys,statistics as st,math
from pathlib import Path
from PIL import Image,ImageChops
p=Path(sys.argv[1]);r=json.loads((p/'report.json').read_text())
N=r['frames'];rs=r['runs'];fails=[]
if len(rs)!=len(r['order']):raise ValueError('Incomplete A/B')
def stat(v):
 v=sorted(v)
 return (round(st.median(v),3),round(v[math.ceil(len(v)*.95)-1],3)) if v else None
def pix(a,b):
 A=Image.open(p/a).convert('RGB');B=Image.open(p/b).convert('RGB')
 if A.size!=B.size:return {'sizeMismatch':[A.size,B.size]}
 d=ImageChops.difference(A,B);hist=d.histogram();n=A.width*A.height
 if not d.getbbox():return {'pixels':n,'changed':0,'max':0,'mae':0}
 changed=sum(any(v) for v in d.getdata())
 return {'pixels':n,'changed':changed,'max':max(i%256 for i,v in enumerate(hist) if v),'mae':sum((i%256)*v for i,v in enumerate(hist))/(n*3)}
def state(s):return {k:v for k,v in s['state'].items() if k!='heap'}
def frame(s):return (state(s),s['calls'],s['tri'])
def gas(run):
 return {q['ordinal']:q['ms'] for q in run.get('gpuTimes',{}).get('results',[]) if not q['invalid'] and q['ms'] is not None}
for run in rs:
 print('RUN',run['round'],run['id'],'surface',run['prep']['renderSize'],'MSAA',run['prep']['mainSamples'],'entry',round(run['prep']['enterMs'],2),'programs',run['prep']['afterWarm']['programs'],'initial flag',run['initialUniforms'])
 if len(run['phases'])!=len(r['phaseList']):fails.append('Incomplete phases')
 if run['errors'] or run['external']:fails.append('WebGL/console/offline failure')
 if run['id']=='B' and not any(f['uniforms']['zero']>0 for f in run['phases']):fails.append('No group zero observed in candidate')
 gpu=gas(run)
 for phase in run['phases']:
  ss=phase['samples'];g=[gpu[x['ordinal']] for x in ss if x['ordinal'] in gpu]
  print(run['id'],run['round'],phase['name'],'first',round(ss[0]['syncedMs'],2),'sync p50/p95',stat([x['syncedMs'] for x in ss]),'GPU p50/p95',stat(g),'GPU n',len(g),'submit',stat([x['submitMs'] for x in ss]),'programs',ss[-1]['state']['programs'],'heap',ss[-1]['state']['heap'],'uniforms',phase['uniforms'])
for a,b in zip([x for x in rs if x['id']=='A'],[x for x in rs if x['id']=='B']):
 for k in ('renderSize','gfx','mainSamples','antialias'):
  if a['prep'][k]!=b['prep'][k]:fails.append(f'surface parity {k}')
 if a['prep']['afterWarm']['programs']!=b['prep']['afterWarm']['programs']:fails.append('initial program count differed')
 for i,(x,y) in enumerate(zip(a['initial'],b['initial'])):
  if frame(x)!=frame(y):fails.append(f'initial frame parity {i}')
 for x,y in zip(a['phases'],b['phases']):
  visual=pix(x['image'],y['image']);print('PAIR',a['round'],b['round'],x['name'],visual)
  if x['name']!=y['name'] or len(x['samples'])!=N or len(y['samples'])!=N:fails.append('phase mismatch')
  if visual.get('changed',-1)!=0:fails.append(f'pixel parity {x["name"]}')
  for i,(s,t) in enumerate(zip(x['samples'],y['samples'])):
   if frame(s)!=frame(t):
    keys=[k for k in state(s) if state(s)[k]!=state(t)[k]]
    fails.append(f'frame parity {x["name"]}/{i}: {keys}; calls {s["calls"]} vs {t["calls"]}; tri {s["tri"]} vs {t["tri"]}')
for id in 'AB':
 runs=[x for x in rs if x['id']==id]
 for active in (False,True):
  samples=[];gpuvals=[]
  for run in runs:
   gpu=gas(run)
   for phase in run['phases']:
    for s in phase['samples']:
     if any(l['intensity']!=0 for l in s['state']['lights'])==active:
      samples.append(s)
      if s['ordinal'] in gpu:gpuvals.append(gpu[s['ordinal']])
  print('TOTAL',id,'active',active,'sync p50/p95',stat([x['syncedMs'] for x in samples]),'GPU p50/p95',stat(gpuvals),'GPU n',len(gpuvals),'submit',stat([x['submitMs'] for x in samples]))
print('STRICT PARITY:', 'PASS' if not fails else 'FAIL')
for f in fails[:100]:print('FAIL',f)
if fails:sys.exit(1)
