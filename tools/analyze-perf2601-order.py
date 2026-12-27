"""Report mirrored repeated-run signs rather than pooling a lucky observation.
Usage: python3 tools/analyze-perf2601-order.py TARGET.json result-A/report.json ...
Do not interpret software-renderer GPU queries or forced-sync times as phone FPS.
"""
from pathlib import Path
from statistics import median
from math import ceil,isfinite
import json,sys,hashlib
out=Path(sys.argv[1]); assert not out.exists() and len(sys.argv)>2
def H(f):return hashlib.sha256(f.read_bytes()).hexdigest()
def pct(x,y):return round(100*(x-y)/x,2) if x>0 else None
def q(s,p):return sorted(s)[ceil(len(s)*p)-1]
docs=[]
for fn in sys.argv[2:]:
 p=Path(fn); doc=json.loads(p.read_text());cfg=doc['config'];rounds=cfg['rounds'];wf=cfg['warmup'];n=cfg['frames']
 assert cfg['settled'] and cfg['actorTrace'] and cfg['profilePhases']; inputs={x['id']:x['sha256'] for x in doc['inputs']}
 assert inputs['before']=='7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81'
 d={'source':p.parent.name+'/'+p.name,'sourceSha256':H(p),'input':inputs,'mobileNativePreset':cfg['nativePreset'],'isSameBuildAACrossover':cfg['sameBuildAA'],'weather':cfg['settings']['weather'],'results':[]};docs.append(d)
 for scene in cfg['scenes']:
  rr=[x for x in doc['runs'] if x['scene']==scene];pairList=[]
  if len(rr)!=2*rounds:continue
  for i in range(1,rounds+1):
   a,b=[next(x for x in rr if x['id']==s and x['round']==i) for s in ['before','after']]
   pr=next(x for x in doc['comparisons'] if x['scene']==scene and x['round']==i)
   record={'round':i,'first':next(x['id'] for x in rr if x['round']==i),'samePoseActorsGeometry':all(a[k] is not None and a[k]==b[k] for k in ['poseSha256','actorTraceSha256','geometryTraceSha256']),'issues':pr['issues'],'populationChanges':pr['populationChanges'],'pixelDiff':pr['visual'],'measuredDraws':n,'each':{}}
   for r in [a,b]:
    rows=r['samples'];assert len(rows)==n
    F=[s['syncedMs'] for s in rows];G=[s['syncWaitMs'] for s in rows];J=[s['submittedMs'] for s in rows];C=[s['phase_allLogicMs'] for s in rows]
    assert all(finite0>=0 and isfinite(finite0) for seq in (F,G,J,C) for finite0 in seq)
    gpu={x['ordinal']:x['ms'] for x in (r.get('gpuTimes') or {}).get('results',[]) if wf<=x['ordinal']<wf+n and x.get('ms') and x['ms']>0 and not x.get('disjoint')}
    record['each'][r['id']]={'syncedP50':round(median(F),3),'syncedP95':round(q(F,.95),3),'submittedP50':round(median(J),3),'waitP50':round(median(G),3),'logicP50':round(median(C),3),'extraSyncWaitFraction':round(sum(G)/sum(F),4),
       'gpuSampleCount':len(gpu),'gpuP50':round(median(gpu.values()),3) if gpu else None,'callsP50':median([s['calls'] for s in rows]),'trianglesP50':median([s['triangles'] for s in rows])}
   aa,bb=record['each'].values();record['p50ReductionPct']=pct(aa['syncedP50'],bb['syncedP50']);record['p95ReductionPct']=pct(aa['syncedP95'],bb['syncedP95']);pairList.append(record)
  ds=[z['p50ReductionPct'] for z in pairList]
  basis='pixel-exact' if all(z['pixelDiff'].get('changed')==0 for z in pairList) else ('expected-AA-change' if cfg['sameBuildAA'] else 'not-pixel-exact')
  if not all(z['samePoseActorsGeometry'] and not z['issues'] and not z['populationChanges'] for z in pairList):basis='not-state-matched'
  d['results'].append({'scene':scene,'quality':cfg['settings']['quality'],'basis':basis,'orders':[x['first'] for x in pairList],
    'p50ReductionPctPerOrder':ds,'p50ObservedDirection':'too-few-orders' if len(set(x['first'] for x in pairList))<2 else ('lower-both-orders' if min(ds)>0 else ('higher-both-orders' if max(ds)<0 else 'mixed-order')),'pairs':pairList})
out.write_text(json.dumps({'method':'Each pair is evaluated separately in original execution order, positive = less wall time. No statistical significance or independence of consecutive frames assumed. GPU intervals may contain driver/queue stalls. ExtraSyncWaitFraction is blocking at a forced single-pixel read in this benchmark; not GPU utilisation or free time available in normal gameplay. One identical frame or actor fingerprint does not guarantee city-wide equivalence.','reports':docs},ensure_ascii=False,indent=1))
print([(d['source'],[(r['scene'],r['p50ReductionPctPerOrder'],r['p50ObservedDirection'],r['basis']) for r in d['results']]) for d in docs])
