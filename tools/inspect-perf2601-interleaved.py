"""Measure within-ordinal deltas separately for each slot before combining.
python3 tools/inspect-perf2601-interleaved.py TRIAGE_DIR NEW.json
Includes the genuine identical-build negative control. No phone FPS or inference
of significance from two short repeated, serially correlated sequences.
"""
from pathlib import Path
import json,sys,hashlib
from statistics import median
from math import ceil
root=Path(sys.argv[1]);out=Path(sys.argv[2]);assert not out.exists()
def H(f):return hashlib.sha256(f.read_bytes()).hexdigest()
def q(v,p):a=sorted(v);return a[ceil(p*len(a))-1] if a else None
def rv(d,id,r):return next(t for t in d['runs'] if t['id']==id and t['round']==r and t['scene']=='bus-driving')
summ={'notes':'Same moving bus + real D/W, equal physics ticks; two pages prepared then one draws and synchronises, then its peer. Alternating first side every ordinal counters long-run background drift but two resident scenes/SwiftShader scheduling still differs from normal single-tab phone gameplay. Individual frame pairs are NOT independent statistical replications. Positive reduction = candidate lower. A/A tests reproducibility; it is not subtracted to invent a performance gain.','cases':[]}
orig=None;schema=1
for case in ('same-2401-noise','final-bus-interleaved','fallback-bus-interleaved'):
 f=root/case/'report.json'
 if not f.is_file():summ['cases'].append({'case':case,'status':'missing'});continue
 d=json.loads(f.read_text());cfg=d['config'];inputs={t['id']:t['sha256'] for t in d['inputs']};runs=[]
 if not d.get('parityGate',{}).get('passed') or not cfg.get('frameLockstep'):
  summ['cases'].append({'case':case,'status':'unmatched-or-incomplete','sourceSHA256':H(f),'parity':d.get('parityGate')});continue
 assert inputs['before']=='7251167ce17fba1af5a6c636af9eabd87bfe860274ac37ed0ee12a43c6816f81'
 if case=='same-2401-noise':assert inputs['before']==inputs['after']
 else:assert inputs['before']!=inputs['after']
 for rr in d['interleaving']:
  r=rr['round'];a=rv(d,'before',r);b=rv(d,'after',r);n=cfg['frames'];warm=cfg['warmup'];ids=rr['drawingFirst'][warm:];assert len(ids)==n and n%2==0 and all(ids[k]!=ids[k+1] for k in range(n-1));assert all(a[k]==b[k] and a[k] for k in ('poseSha256','actorTraceSha256','geometryTraceSha256'))
  G=[{xx['ordinal']-warm:xx['ms'] for xx in x['gpuTimes']['results'] if not xx.get('disjoint') and (xx.get('ms') or 0)>0} for x in (a,b)]
  modes=[]
  for key in ('before','after','combined'):
   idx=[i for i,v in enumerate(ids) if key=='combined' or key==v];rows={}
   for metric in ('syncedMs','submittedMs','syncWaitMs','phase_allLogicMs','asyncGpuMs'):
    if metric=='asyncGpuMs':vx=[(G[0][i],G[1][i]) for i in idx if i in G[0] and i in G[1]]
    else:vx=[(a['samples'][i][metric],b['samples'][i][metric]) for i in idx]
    if not vx:rows[metric]=None;continue
    delta=[x-y for x,y in vx];percent=[100*(x-y)/x for x,y in vx if x>0]
    rows[metric]={'pairedCount':len(vx),'beforeP50':round(median(x for x,y in vx),3),'afterP50':round(median(y for x,y in vx),3),'pairedMedianSavedMs':round(median(delta),3),'pairedMedianSavedPct':round(median(percent),3) if percent else None,'pairedP95AbsDiffMs':round(q([abs(k) for k in delta],.95),3),'candidateFasterFrameCount':sum(x>0 for x in delta)}
   modes.append({'firstDrawn':key,'metrics':rows})
  runs.append({'round':r,'initializedFirst':rr['initializationOrder'][0],'groups':modes})
 summ['cases'].append({'case':case,'status':'strict-state-and-pixel-pass','inputs':inputs,'sourceSHA256':H(f),'rounds':runs})
out.write_text(json.dumps(summ,ensure_ascii=False,indent=1))
for c in summ['cases']:
 print(c['case'], c['status'], [(row['initializedFirst'],[(z['firstDrawn'],z['metrics']['syncedMs']['pairedMedianSavedPct']) for z in row['groups']]) for row in c.get('rounds',[])])
