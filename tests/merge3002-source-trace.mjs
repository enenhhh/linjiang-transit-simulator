// Deterministic source-layer trace: real traffic, passenger adapter and metro. NOT a WebGL frame test.
// Usage: node --expose-gc human-driving-perf.mjs /absolute/path/to/bussim 7331 30 1200 300 plain 8
import {resolve} from 'node:path';import {pathToFileURL}from'node:url';import{createHash}from'node:crypto';
import{performance}from'node:perf_hooks';import {Session} from 'node:inspector';import {promisify}from'node:util';import{readFileSync,writeFileSync}from'node:fs';
const [root='.',seedS='7331',cad='30',nf='1200',w='300',method='plain',hourS='8',clockMode='variable']=process.argv.slice(2);
const seed=+seedS,frames=+nf,warm=+w,hour=+hourS,dtList=cad==='mixed'?[1/60,1/24,1/40,1/15]:[1/Number(cad)],base=pathToFileURL(resolve(root,'src')+'/');let rng=seed;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
const load=n=>import(new URL(n+'.js',base));const [{buildCity,buildCitySteps},{SignalSystem},{Traffic},{FlowBusPassengers},{MetroOps},{getCityFlow}]=await Promise.all(['city','signals','traffic','flow_bus_passengers','metro/ops','flow_system'].map(load));
const flowScale=Number(process.env.PERF_FLOW_SCALE??1);
function loadCity(){
 if(!process.env.PLAN)return buildCity();
 const plan=JSON.parse(readFileSync(process.env.PLAN,'utf8'));
 const it=buildCitySteps(20261029,false,{plan});
 let v;do{v=it.next()}while(!v.done);return v.value;
}
const city=loadCity(),settings={driverSeed:seed,trafficDensity:1,passengerRate:flowScale,timeScale:4,timeMode:'auto',timeOfDay:hour};
const signals=new SignalSystem(city,seed),flow=getCityFlow(city,hour*3600,{sync:true,timeScale:4,scale:flowScale}),ops=new MetroOps(city,{timeOfDay:hour,flow}),T=new Traffic(null,city,signals,settings),P=new FlowBusPassengers(null,city,settings,undefined,flow);
const scenario=process.env.PERF_SCENE??'102',
 depots=city.busDepots||city.depots||[],
 depot=scenario==='depot'? (depots.find(d=>String(d.id)===process.env.PERF_DEPOT)??[...depots].sort((a,b)=>Number(!!b.boarding)-Number(!!a.boarding)||(b.bays?.length||0)-(a.bays?.length||0))[0]) : null,
 ring=scenario==='roundabout'?(city.nodes[Number(process.env.PERF_NODE)]??city.nodes.filter(n=>n.roundaboutId&&n.edges.some(id=>city.edges[id].roundaboutRole==='approach')).sort((a,b)=>a.x*a.x+a.z*a.z-b.x*b.x-b.z*b.z)[0]):null,
 origin=city.stops[city.lines.find(x=>x.name==='102路').stops[0]];
if (scenario==='depot'&&!depot)throw Error('No depot');
if (scenario==='roundabout'&&!ring)throw Error('No roundabout');
let ringView=null;if(ring){const e=city.edges[ring.edges.find(id=>city.edges[id].roundaboutRole==='approach')];
 if(!e)throw Error('node not an actual ring approach');
 const dir=e.b===ring.id?1:-1,q=city.laneCenter(e,dir,e.lanes-1,Math.max(0,city.usableLength(e)-24)),off=e.laneWidth/2+(e.bikeW||0)+1.7;
 ringView={...q,x:q.x-Math.cos(q.h)*off,z:q.z+Math.sin(q.h)*off,name:'环岛进口 node '+ring.id};
}
const loc=depot?{...(depot.boarding?.wait??depot.boarding??depot.room??depot.entry), h:depot.gate.h, name:depot.name+' 候车区'}:ringView??origin,
stationary=scenario!=='102',
player={x:loc.x,y:loc.y??0,z:loc.z,h:loc.h,speed:stationary?0:3,len:stationary ? .5 : 12,wid:stationary ? .5 : 2.55,ped:stationary};
if(process.env.PERF_MOBILE_FACTOR)T.mobileFactor=Number(process.env.PERF_MOBILE_FACTOR);
const weather=process.env.PERF_WEATHER??'clear',traceEvery=Math.max(1,Number(process.env.PERF_TRACE_EVERY??29)),deepTrace=process.env.PERF_TRACE_EVERY!=null;
if(process.env.PERF_DENSITY)T.density=Number(process.env.PERF_DENSITY);
const ctx={player,weather,grip:1,passengers:P,depotBoarding:true,timeOfDay:hour}, evs=createHash('sha256');ctx.onEvent=e=>evs.update(JSON.stringify([T._frame,e?.type,e?.id,e?.bus?.id]));
const counts={};const rev=f=>{const v=counts[f]??=(0);counts[f]=v+1;};
if(method==='count'){
 // Diagnose repeated identical full-cell rectangles at the same hash
 // generation. This instrumentation is NEVER used in a CPU timing comparison.
 const rects=new Set(),realAdd=T.hash.add,realClear=T.hash.clear,realQuery=T.hash.query;
 T.hash.clear=function(...args){rects.clear();return realClear.apply(this,args);};
 T.hash.add=function(...args){if(rects.size)rects.clear();return realAdd.apply(this,args);};
 T.hash.query=function(x,z,r,out,vo){
   const c=this.cell,k=[Math.floor((x-r)/c),Math.floor((x+r)/c),Math.floor((z-r)/c),Math.floor((z+r)/c),!!vo].join(':');
   const group=vo?'vehicle':'all';rev('query.total.'+group);
   if(rects.has(k))rev('query.repeated.'+group);else rects.add(k);
   return realQuery.call(this,x,z,r,out,vo);
 };
 const realClaim=T._claim;T._claim=function(o){const c=realClaim.call(this,o);const k='claim.points.'+Math.ceil(c.length/3/6)*6;rev(k);return c;};
 const realYield=T._pathYieldP,probeBuf=[];T._pathYieldP=function(a,path,H,node,entry,...other){
   if(path.length>=10){const mi=(path.length/5>>1)*5,list=this.hash.query(path[mi],path[mi+1],H*.5+18,probeBuf);
     const group=a.kind==='bus'?'bus':'road';rev('path.calls.'+group);
     if(!list.some(o=>o.ref&&o.ref!==a&&o.kind!=='ped'))rev('path.empty.'+group);
     const k='path.points.'+group+'.'+Math.ceil(path.length/5/5)*5;rev(k);
   }
   return realYield.call(this,a,path,H,node,entry,...other);
 };
 for(const [k,o,names] of [['traffic',T,['_updateLaneAgent','_updateTurnAgent','_updateBus','_updatePed','_rebuildHash','_dispatchBuses','_opsAdvance','_updateStopBerths','probe']],['space',T.hash,['query','add','clear']],['reservation',T.roadControl,['request','advance','release']],['metro',ops,['update']],['pax',P,['update','syncOperations']]])for(const n of names){const fn=o[n];o[n]=function(...args){rev(k+'.'+n);return fn.apply(this,args);};}}
const cpu=()=>{const {user,system}=process.threadCpuUsage();return (user+system)*.001},round=n=>+n.toFixed(4);
const hash=createHash('sha256'),rngTr=createHash('sha256'),traceLog=process.env.PERF_TRACE_LOG,tickRecords=[];
let localHash=null,details=null;
const state=o=>{const value=JSON.stringify(o);hash.update(value);if(localHash)localHash.update(value);if(details)details.push(value);};
const check=()=>{if(traceLog){localHash=createHash('sha256');details=process.env.PERF_TRACE_FROM!==undefined&&T._frame>=Number(process.env.PERF_TRACE_FROM)&&T._frame<=Number(process.env.PERF_TRACE_TO??process.env.PERF_TRACE_FROM)?[]:null;}
state([T._frame,rng,T._nid,T.time,signals.time,T._busClock,T.stats,flow.live,flow.daily.boardings,ops.events]);for(const list of [T.cars,T.bikes,T.buses,T.peds])for(const a of list)state([a.id,a.e?.id,a.dir,a.h,a.x,a.y,a.z,a.s,a.v,a.acc,a.lane,a.lanePos,a.mode,a.roadEdge,a.roadNode,a.state,a.stopIdx,a.opsTrip?.key,a.passengers?.length,a.decision?.node,a.decision?.edge?.id,a._rcNode,a._rcBlocked,deepTrace?[
  a.pitch,a.roll,a._steer,a.laneStep,a.laneOffset,a._latV,a.blinkL,a.blinkR,a._yTo,a._yToT,a._plGap,a._plV,a._hardStop,a._queueHold,a._yard?.s,a._yard?.owns,a._yard?.committed,a._yard?.obstacleHold,a._yard?.wheelSteer,a._yard?.steering?.dwell,a._yard?.steering?.shifted,a.inService,a.opsPhase,a.doorT,a.dwell,a.curStop,a._opsDone,a.passengers?.map(x=>[x.id,x.dest,x.player])]:null]);for(const t of ops.trains)state([t.id,t.d,t.v,t.state,t.dir,t.stopIdx,t.load]);for(const [k,c] of T.roadControl._nodes){const snap=T.roadControl.snapshot(k);for(const rec of [...snap.granted,...snap.waiting])delete rec.conflictKeys;state([k,snap]);}
if(localHash){tickRecords.push({tick:T._frame,hash:localHash.digest('hex'),...(details?{details}:{})});localHash=null;details=null;} };
const fixed=clockMode==='fixed',clock=fixed?new (await load('sim_tick_clock')).SimTickClock():null;
const profile=method==='profile',session=profile&&new Session();let post;if(profile){session.connect();post=promisify(session.post.bind(session));await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:500});}
const stats={},add=(k,v)=>(stats[k]??=[]).push(v);let sim=0,priorDay=Math.floor(hour/24),dateChanges=0;const sumKinds=[0,0,0,0];let yardTicks=0,stationaryBusTicks=0,busDriveTicks=0; console.error('ready',process.pid,loc.name,city.stops.length,Math.round(process.memoryUsage.rss()/1048576));
let draws=0,activeDraws=0,ticks=0,renderStats={},anchor,anchorSet,stableSteps=0;
const memory=process.env.PERF_MEM?{samples:0,peakRssBytes:0,peakHeapBytes:0}:null;
function sampleMemory(){if(!memory)return;const m=process.memoryUsage();memory.samples++;memory.peakRssBytes=Math.max(memory.peakRssBytes,m.rss);memory.peakHeapBytes=Math.max(memory.peakHeapBytes,m.heapUsed);}

const ids=()=>[T.cars,T.buses,T.bikes,T.peds].map(a=>a.map(x=>x.id).join(',')).join('|');
if(profile)await post('Profiler.start');
function tick(dt){let i=ticks++;
if(i===warm){anchorSet=ids();anchor={counts:{...T.stats},roster:createHash('sha256').update(anchorSet).digest('hex'),sim};}
sim+=dt;const h=hour+sim*4/3600,day=Math.floor(h/24);if(day!==priorDay)dateChanges++;priorDay=day;
ctx.timeOfDay=h%24;if(!stationary){player.x=loc.x+Math.sin(loc.h)*3*sim;player.z=loc.z+Math.cos(loc.h)*3*sim;}
const wall=performance.now(),s=cpu();ops.update(dt,{clockOwner:false,timeOfDay:ctx.timeOfDay,focus:player,wet:weather==='rain'});signals.update(dt);const a=cpu();T.update(dt,ctx);const b=cpu();P.update(dt,{timeOfDay:ctx.timeOfDay,player,buses:T.buses,weather});const end=cpu(),wall2=performance.now();
if(i>=warm){if(process.env.ANCHOR && ids()===anchorSet)++stableSteps;add('totalCpu',end-s);add('trafficCpu',b-a);add('metroSignalCpu',a-s);add('paxViewCpu',end-b);add('wallUpdate',wall2-wall);for(const [k,n] of ['cars','buses','bikes','peds'].entries())sumKinds[k]+=T[n].length;for(const b of T.buses){if(b._yard)yardTicks++;if(b.state==='drive'&&!b._yard&&b.geo){busDriveTicks++;if(b.v===0)stationaryBusTicks++;}}}rngTr.update(String(rng)+':'+T._nid+':'+T.stats.cars+':'+T.stats.buses+';');
if(i%traceEvery===0||i===warm+frames-1)check();if(memory&&i%60===0)sampleMemory();}
global.gc?.();if(memory){memory.initial=process.memoryUsage();sampleMemory();}
// Optional paired runner alternates the execution order in small blocks.
while(ticks<warm+frames){
 if(process.send && process.env.PAIRED_STEPS && ticks%Number(process.env.PAIRED_STEPS)===0){
   await new Promise(resume=>{process.once('message',resume);process.send(ticks)});
 }
 const expected=warm+frames-ticks;
 const delta=process.env.WARM_HZ && ticks<warm ? 1/Number(process.env.WARM_HZ) : dtList[draws%dtList.length]; const st=cpu(),ws=performance.now();
 if(fixed)clock.advance(Math.min(delta,expected/60),tick);else tick(delta);
 ++draws;
 if(ticks>warm){++activeDraws;const c=cpu()-st;const ww=performance.now()-ws;(renderStats.cpu??=[]).push(c);(renderStats.wall??=[]).push(ww);}
}
for(const [k,v] of Object.entries(renderStats)){const x=v.sort((a,b)=>a-b);renderStats[k]={p50:quant(x,.5),p95:quant(x,.95),mean:round(x.reduce((a,b)=>a+b,0)/x.length)};}
if(profile){const {profile:p}=await post('Profiler.stop');const by=new Map(p.nodes.map(n=>[n.id,n])),groups={},inclusive={},parent=new Map(),trees={};for(const n of p.nodes)for(const child of n.children||[])parent.set(child,n.id);let total=0;
for(let i=1;i<p.samples.length;i++){
 let id=p.samples[i],f=by.get(id).callFrame,key=(f.url.split('/').pop()||'?')+':'+f.functionName,dt=p.timeDeltas[i];total+=dt;groups[key]=(groups[key]||0)+dt;
 const seen=new Set();
 while(id){const f=by.get(id).callFrame,k=(f.url.split('/').pop()||'?')+':'+f.functionName;if(!seen.has(k)){seen.add(k);inclusive[k]=(inclusive[k]||0)+dt;}id=parent.get(id);}
 if (key.startsWith('traffic.js:')){const nodes=[...seen],tree=nodes.slice(0,6).reverse().join(' > ');trees[tree]=(trees[tree]||0)+dt;}
}
const sorted=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,75).map(([k,v])=>[k,round(v/total*100)]);
console.log(JSON.stringify({sampledTop:sorted(groups),inclusive:sorted(inclusive),trees:sorted(trees),samples:p.samples.length}));
if(process.env.PERF_CPU_PROFILE)writeFileSync(process.env.PERF_CPU_PROFILE,JSON.stringify(p));session.disconnect();}
function quant(xs,q){return round(xs[Math.min(xs.length-1,Math.ceil(q*xs.length)-1)]);}for(const k in stats){const v=stats[k].sort((a,b)=>a-b);stats[k]={p50:quant(v,.5),p95:quant(v,.95),p99:quant(v,.99),mean:round(v.reduce((s,x)=>s+x,0)/v.length)};}
if(traceLog)writeFileSync(traceLog,tickRecords.map(x=>JSON.stringify(x)).join('\n')+'\n');
if(memory){sampleMemory();memory.final=process.memoryUsage();global.gc?.();memory.afterFinalGC=process.memoryUsage();}
const out={memory,scenario,weather,flowScale,density:T.density,mobileFactor:T.mobileFactor,depotId:depot?.id,traceEvery,yardTicks,stationaryBusTicks,busDriveTicks,seed,cad,clockMode,draws,activeDraws,ticks,renderStats,anchor,stableSteps,frames,warm,method,hour,stage:'source-logic-no-render',clock:'threadCpuUsage ms per update',node:process.version,loc:loc.name,totalSimSeconds:round(sim),dateChanges,stats,meanPopulation:Object.fromEntries(['cars','buses','bikes','peds'].map((k,i)=>[k,round(sumKinds[i]/frames)])),actors:T.stats,trainCount:ops.trains.length,flow:flow.live,logicalDay:flow.day,planPerf:flow.planPerf,trace:hash.digest('hex'),rngCounts:rngTr.digest('hex'),events:evs.digest('hex'),counts};console.log(JSON.stringify(out));process.exit(0);
