#!/usr/bin/env python3
"""Read local renderer diagnostic or paired light/sky test receipts.
No estimates or mobile FPS extrapolation. Emit real native RGB differences."""
import json,statistics,sys,math
from pathlib import Path
from PIL import Image,ImageChops
P=Path(sys.argv[1]);p=json.loads((P/'report.json').read_text()); strict='--strict' in sys.argv[2:]; violations=[]; compared=0
def median(v): return round(statistics.median(v),3) if v else None
def px(a,b):
    A=Image.open(P/a).convert('RGB');B=Image.open(P/b).convert('RGB')
    if A.size!=B.size:return {'sizeDifferent':[A.size,B.size]}
    d=ImageChops.difference(A,B);hist=d.histogram()
    arr=list(d.getdata());n=A.width*A.height
    return {'pixels':n,'changed':sum(any(v) for v in arr),'over8':sum(max(v)>8 for v in arr),'max':max(i%256 for i,v in enumerate(hist) if v),'mae':sum((i%256)*v for i,v in enumerate(hist))/(n*3)}
runs=p['runs']
if runs and 'prep' in runs[0]:
    for r in runs:
        print('RUN',r['id'],r['round'],'enterMs',round(r['prep']['enterMs'],1),'gateWarm',r['prep']['afterWarm'].get('gate'),'startupPrograms',r['prep']['afterWarm']['programs'])
        for f in r['phases']:
            s=f['samples'];last=s[-1]['state'];print(f['name'],'first',round(s[0]['syncedMs'],1),'p50',median([x['syncedMs'] for x in s]),'submitP50',median([x['submitMs'] for x in s]),'gpuCPU',round(f['cpuSec'].get('GPU',0),2),'programs',last['programs'],'heap',last.get('heap'),'textures',last['textures'],'geometry',last['geometry'])
    base=[r for r in runs if r['id']=='A'];cand=[r for r in runs if r['id']=='B']
    if len(base)!=len(cand) or not base:violations.append('missing paired runs')
    for a,b in zip(base,cand):
        if [v['name'] for v in a['phases']]!=[v['name'] for v in b['phases']] or not a['phases']:violations.append('phase list mismatch')
        for x,y in zip(a['phases'],b['phases']):
            u=x['samples'][-1]['state'];v=y['samples'][-1]['state']
            keys=['time','tod','lightMode','lights','gear','camera','pose','power','traffic']
            issues=[k for k in keys if u[k]!=v[k]]
            vpx=px(x['image'],y['image']);compared+=1
            if issues or vpx.get('changed')!=0 or len(x['samples'])!=len(y['samples']):violations.append([a['round'],b['round'],x['name'],issues,vpx])
            print('PAIR',a['round'],b['round'],x['name'],'issues',issues,'visual',vpx)
else:
    if len(runs)!=2:raise ValueError('expected a before/after sky pair')
    a,b=runs
    for x,y in zip(a['phases'],b['phases']):
        vpx=px(x['file'],y['file']);compared+=1
        if x['phase']!=y['phase'] or x['sim']!=y['sim'] or x['pose']!=y['pose'] or vpx.get('changed')!=0:violations.append([x['phase'],vpx])
        print(x['phase'],'sync ms',round(x['sync'],3),round(y['sync'],3),'refresh',x['refresh'],y['refresh'],'draws',x['draws'],y['draws'],'stateSame',x['sim']==y['sim'] and x['pose']==y['pose'],'visual',vpx)

if strict:
    print('EXACT PIXEL + STATE GATE:',compared,'pairs;',len(violations),'mismatches.')
    if not compared or violations:raise SystemExit('INCOMPLETE / MISMATCH: '+str(violations)[:1200])
