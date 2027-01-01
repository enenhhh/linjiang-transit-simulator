// node tests/perf-p4-intervals.mjs BASE.json CANDIDATE.json [NEW.json]
// No game or browser. Recompute only closed, within-phase intervals.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {align,analyze,compare,stats} from './perf-p0-stats.mjs';

const [left,right,out]=process.argv.slice(2);
assert(left && right,'Provide two controlled fixed records, in baseline/candidate order');
const load=file=>{
 const data=readFileSync(file),sample=JSON.parse(data);
 assert(sample.config.mode==='fixed' && sample.config.settled);
 // Official 0105 can leave its worker alive after returning to the menu.
 // Report that baseline lifecycle difference, do not falsify the raw record.
 return {sample,sha256:createHash('sha256').update(data).digest('hex')};
};
const [{sample:a,sha256:ha},{sample:b,sha256:hb}]=[left,right].map(load);
const sa=analyze(a),sb=analyze(b),pair=compare(a,b,sa,sb);
assert(pair.matched,pair.issues.join('; '));
for(const k of ['initial','first','last']){
 for(const field of ['solved','hits','resources'])assert.deepEqual(a[k][field],b[k][field],k+'.'+field);
}
for(const k of ['warmRows','rows']){
 for(const [i,r] of a[k].entries()){
  for(const field of ['tick','steps','debt','x','z'])assert.equal(b[k][i][field],r[field],k+' '+r.i+' '+field);
 }
}
const round=x=>Math.round(x*1000)/1000;
function phase(rows){
 const spans=align(rows).map((s,i)=>{
  const r=rows[i];
  // outside is timed around pumps; offers and paths are nested in them.
  // settleMs overlaps that work and may include idle time: never add it.
  return {frame:r.i,tick:r.tick,js:r.js,main:r.js+s.outside,outside:s.outside,
   flow:s.flowWithTimers,offer:s.offerWithTimers,path:s.pathWithTimers,
   maxOffer:s.maxOfferWithTimers,offers:s.offers,settle:s.settleMs,interval:s.interval,
   traffic:r.traffic,maxTraffic:Math.max(...r.stepTraffic),models:r.models,rail:r.rail,
   busFull:r.busFull??0,stream:r.stream??0,boards:r.boards??0};
 });
 const metrics={};
 for(const k of ['main','outside','flow','offer','path','maxOffer','settle','interval']){
  metrics[k]=stats(spans.map(s=>s[k]));
 }
 const batches=spans.filter(r=>r.offers>0);
 const compact=list=>list.map(s=>Object.fromEntries(Object.entries(s).map(([k,v])=>[k,round(v)])));
 return {js:stats(rows.map(r=>r.js)),...metrics,trafficTick:stats(rows.flatMap(r=>r.stepTraffic)),
  offers:batches.reduce((s,x)=>s+x.offers,0),batches:compact(batches),
  worst:compact([...spans].sort((x,y)=>y.main-x.main).slice(0,5))};
}
function summarize(d,sha256){
 const n=d.config.normalFrames;
 const snapshots=['initial','first','last'].map(k=>{
  const {n,near,live,lag,pending,waiting,solved,hits,hirePreview,resources}=d[k];
  return {n,near,generated:live.generated,lag,pending,waiting,solved,hits,hirePreview,resources};
 });
 return {sha256,build:d.build,workerStopped:d.workerStopped,started:d.started,durationMs:d.durationMs,snapshots,
  opening:phase(d.warmRows),normal:phase(d.rows.slice(0,n)),catchup:phase(d.rows.slice(n))};
}
const report={method:'P0 fixed, ms. main = frame JS + following off-frame pumps; interval includes harness waits, not FPS. No open intervals or phase crossings.',
 pair,checkpoints:a.rows.length+a.warmRows.length,baseline:summarize(a,ha),candidate:summarize(b,hb)};
for(const k of ['opening','normal','catchup']){
 const x=report.baseline[k],y=report.candidate[k];
 assert.equal(x.offers,y.offers,k+' offer count');
 assert.deepEqual(x.batches.map(v=>[v.tick,v.offers]),y.batches.map(v=>[v.tick,v.offers]),k+' offer epochs');
}
if(out){
 writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log('Matched',report.checkpoints,'checkpoints; preview counters:',b.last.hirePreview);
 for(const k of ['opening','normal','catchup']){
  const x=report.baseline[k],y=report.candidate[k];
  console.log(k,'offers',x.offers,'main thread',x.main,'->',y.main);
 }
}else console.log(JSON.stringify(report,null,2));
