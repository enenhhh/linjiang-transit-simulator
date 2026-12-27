// Combine raw paired measurements into numeric tables; never infer FPS from a
// synchronous software-GPU stopwatch. Refuse unmatched/visually changed pairs.
// Usage: node tools/summarize-perf2601.mjs ../evidence/run/report.json ...
import {readFileSync} from 'node:fs';import {basename,dirname} from 'node:path';
const rd=x=>x==null?null:+x.toFixed(2);
function agg(xs){if(!xs.length)return null;xs=[...xs].sort((a,b)=>a-b);const k=xs.length>>1,m=xs.length%2?xs[k]:(xs[k-1]+xs[k])/2;return{n:xs.length,p50:rd(m),p95:rd(xs[Math.ceil(.95*xs.length)-1]),mean:rd(xs.reduce((a,b)=>a+b,0)/xs.length)};}
const results=[];for(const p of process.argv.slice(2)){
 const r=JSON.parse(readFileSync(p,'utf8'));
 for(const scene of r.config.scenes){
  const rows=r.comparisons.filter(x=>x.scene===scene),ok=rows.filter(x=>!x.issues.length&&!x.populationChanges.length&&!x.visual.error&&!x.visual.changed);
  const row={name:basename(dirname(p)),scene,config:{...r.config,settings:r.config.settings},actualPairs:rows.length,eligible:ok.length,skipped:rows.filter(x=>!ok.includes(x)).map(x=>({round:x.round,issues:x.issues,population:x.populationChanges,pixels:x.visual.changed}))};
  for(const id of ['before','after']){
   const runs=r.runs.filter(x=>x.scene===scene&&x.id===id&&ok.some(y=>y.round===x.round));
   const sam=runs.flatMap(x=>x.samples),timers=runs.flatMap(x=>x.gpuTimes?.results?.filter(t=>!t.disjoint&&t.ms>0&&t.ordinal>=r.config.warmup).map(t=>t.ms)??[]);
   row[id]={source:r.inputs.find(x=>x.id===id)?.sha256,rounds:runs.map(x=>x.round),pixels:runs[0]?.state.renderSize,
     synced:agg(sam.map(x=>x.syncedMs)),submitted:agg(sam.map(x=>x.submittedMs)),gpuQuery:agg(timers),calls:agg(sam.map(x=>x.calls)),tri:agg(sam.map(x=>x.triangles)),
     stageMedianP95:Object.fromEntries(Object.keys(sam[0]??{}).filter(k=>k.startsWith('phase')).map(k=>[k,agg(sam.map(s=>s[k]))]))};
  }results.push(row);
 }
}console.log(JSON.stringify(results,null,2));
