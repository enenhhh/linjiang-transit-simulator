"""python tests/pace-summary.py [directory of test outputs]"""
from pathlib import Path
import json,statistics,sys
d=Path(sys.argv[1]) if len(sys.argv)>1 else Path('../results')
old=Path(__file__).resolve().parents[1]/'docs/validation-2001/2001'
def read(p):return json.loads(p.read_text(encoding='utf8'))
def rows(n,folder=d):
 f=folder/(n+'.jsonl')
 return [json.loads(x)for x in f.read_text(encoding='utf8').splitlines() if x.endswith('}')] if f.exists() else []
def run(pre):
 city=rows(pre+'-city');crosses=rows(pre+'-junction');tiers=rows(pre+'-tier')
 folder=old if pre=='base' else d
 def sample(typ):
  a=[x[typ] for x in city]
  total=lambda k:sum(i[k] for i in a)
  return dict(km=round(total('distance')/1000,3),kmh=round(36*total('distance')/total('ticks'),3),stopped=round(100*total('stopped')/total('ticks'),2),exits=total('exits'),dwells=total('dwells'),dv421=total('hard'))
 out=dict(sites=len(city),bus=sample('bus'),car=sample('car'),reds=sum(r['reds'] for r in city),fixedCases=len(crosses),fixedExits=sum(r['exits'] for r in crosses),tierCases=len(tiers))
 out['tier15m']={h:[round(statistics.mean(t['meters'] for t in tiers if t['mode']==m and t['habit']==h),2) for m in ['slow','gentle','normal','brisk','extreme','auto']]for h in dict.fromkeys(t['habit']for t in tiers)}
 stops=rows('stations',folder)
 out['stops']=dict(count=len(stops),passed=sum(t['opened'] and t['aligned'] and t['valid'] and not t['moving'] for t in stops),
    averageArrival=round(statistics.mean(t['arrive']for t in stops if t['arrive']!=None),4),meanPeak=round(-statistics.mean(t['peak']for t in stops),4),meanZero=round(statistics.mean(t['zero']or 0 for t in stops),5))
 for kind in ['settled','followGrid']:
  a=rows(kind,folder);out[kind]=dict(n=len(a),overlap=sum(t['cross']for t in a),minGap=round(min(t['min']for t in a),3))
 x=rows('crossGrid',folder);m=rows('more',folder)
 for name,a in [('walk',[r for r in x if not r['red']]),('red',[r for r in x if r['red']]),('full',rows('fullGrid',folder)),('delayed',[r for r in m if 'start'in r])]:
  if a:
   out[name]=dict(n=len(a),minGap=min(r['min']for r in a),overlap=sum(r['overlap']>0 for r in a),above10=sum(r['peakB']< -10 for r in a),cleared=sum(r['clearAt']!=None for r in a),crossedRed=sum(r['red'] and r['worst']>0 for r in a))
 for route in ['forward','reverse']:
  if not (folder/(route+'.json')).exists():continue
  data=read(folder/(route+'.json'));trace=read(folder/(route+'-trace.json'))
  out[route]={k:data[k]for k in ['arrived','seconds','stops','redRuns','queueSeconds','longestIdleSeconds']}
  out[route].update(peak=round(-min(t['measuredA'] for t in trace),3),above10=sum(t['measuredA']< -10 for t in trace),above421=sum(t['measuredA']< -4.21 for t in trace))
 return out
print(json.dumps({v:run(v) for v in ['base','new']},indent=2))
