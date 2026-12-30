import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const roots=process.argv.slice(2);
if(!roots.length)throw Error('node perf3003-rail-hot.mjs before/source [after/source]');
const N=Number(process.env.RAIL_TICKS||1800), warm=Number(process.env.RAIL_WARM||180);
const seed=7331,time0=8;
function reset(){let r=seed;Math.random=()=>((r=Math.imul(r,1664525)+1013904223>>>0)/2**32);return()=>r}
const cpu=()=>process.threadCpuUsage(), elapsed=a=>{const d=process.threadCpuUsage(a);return (d.user+d.system)/1000};
const sha=items=>createHash('sha256').update(JSON.stringify(items)).digest('hex');
const med=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
const metric=a=>({n:a.length,median:med(a),mean:a.reduce((s,v)=>s+v,0)/a.length,p95:[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1],total:a.reduce((s,v)=>s+v,0)});
const results=[];
for(let ix=0;ix<roots.length;ix++){
 const uri=pathToFileURL(resolve(roots[ix],'src')+'/');
 const imp=f=>import(new URL(f,uri));
 const {buildCity}=await imp('city.js');
 const {getMetroLayout,TrackPath}=await imp('metro/layout.js');
 const {MetroOps}=await imp('metro/ops.js');const {CityFlow}=await imp('flow_system.js');
 reset();let t=cpu();const city=buildCity(20261029);const cityMs=elapsed(t);
 t=cpu();const layout=getMetroLayout(city);const layoutMs=elapsed(t);
 let calls=0;const dist=TrackPath.prototype.distOf;TrackPath.prototype.distOf=function(...args){calls++;return dist.apply(this,args)};
 const timings=[], fingerprints=[];
 // First construct and second construct use the same immutable layout but an ordinary fresh operating ledger.
 for(let run=0;run<2;run++){
  const peek=reset();
  const flow=new CityFlow(city,{sync:true,timeScale:4});await flow.prepare();flow.advanceTo(time0*3600);
  calls=0;let t=cpu();const op=new MetroOps(city,{layout,flow,timeOfDay:time0,atoSeed:seed});const constructMs=elapsed(t),initCalls=calls;
  const refs=[...op.lines].map(([id,l])=>[id,[1,-1].map(k=>[Array.from(l.ref[k].t),Array.from(l.ref[k].d),l.ref[k].stopArr,l.ref[k].runTime]),l.fastRef&&[1,-1].map(k=>[Array.from(l.fastRef[k].t),Array.from(l.fastRef[k].d),l.fastRef[k].stopArr,l.fastRef[k].runTime])]);
  const refHash=sha(refs),initialTrainIds=op.trains.map(t=>t.id), refCount=refs.reduce((s,r)=>s+r[1].length+(r[2]?.length||0),0);
  let targetTotal=0,targetMax=0;for(const tr of op.trains){targetTotal+=tr.prof.targets.length;targetMax=Math.max(targetMax,tr.prof.targets.length)}
  const counts={constructMs,initCalls,trains:op.trains.length,targetAvg:targetTotal/op.trains.length,targetMax,refs:refCount,refHash,initialTrainIds};
  const trace=createHash('sha256'); const eventCounts={};let samples=[],distCalls=0;
  op.onEvent=(kind,e)=>{eventCounts[kind]=(eventCounts[kind]||0)+1;trace.update(JSON.stringify(e))}
  for(let i=0;i<warm+N;i++){
   const h=time0+(i+1)/60/3600;
   const d0=calls;const start=cpu();
   op.update(1/60,{timeOfDay:h,focus:{x:3741,z:4701},wet:i>600,clockOwner:true});
   const cost=elapsed(start);
   if(i>=warm){samples.push(cost);distCalls+=calls-d0}
   // Hash actual physical control state, MA, ATP, door states, position, style, and flow ledger at frequent fixed points; outside timing.
   if(i%15===0||i===warm+N-1)trace.update(JSON.stringify([op.time,op.trains.map(t=>[t.id,t.lineId,t.dir,t.d,t.v,t.a,t.state,t.stopIdx,t.ma,t.maV,t.maReason,t.stationId,t.occ,t.dmi,t.atp,t.atoEfficiency,t.atoStyle,t.doorState,t.pis?.kind,t.pis?.start,t.load,t.flowExchange?.boarded,t.flowExchange?.alighted,t.dyn.kWh]),op.interlock.state(),flow.live,peek()]));
  }
  const r={...counts,metric:metric(samples),distCalls,simSeconds:op.time,trace:trace.digest('hex'),eventCounts,finalFlow:{...flow.live},rng:peek()};timings.push(r);console.log(JSON.stringify({root:roots[ix],run,...r,initialTrainIds:[initialTrainIds[0],initialTrainIds.at(-1)]}));op.dispose();
 }
 results.push({root:roots[ix],cityMs,layoutMs,timings});
}
if(results.length===2)for(let i=0;i<2;i++){
 const a=results[0].timings[i],b=results[1].timings[i];for(const k of ['refHash','initialTrainIds','trace','eventCounts','finalFlow','rng','simSeconds'])assert.deepEqual(b[k],a[k],k+' differs on run '+i)
}
console.log(JSON.stringify({comparison:results.map(x=>({root:x.root,cityMs:x.cityMs,layoutMs:x.layoutMs,construct:x.timings.map(r=>r.constructMs),metric:x.timings.map(r=>r.metric),distCalls:x.timings.map(r=>r.distCalls),refHash:x.timings.map(r=>r.refHash),trace:x.timings.map(r=>r.trace)})),parity:results.length===2?'exact sampled state, events and reference':'single baseline'}))
