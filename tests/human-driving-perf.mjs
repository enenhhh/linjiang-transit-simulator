// Deterministic source-layer trace: real traffic, passenger adapter and metro. NOT a WebGL frame test.
// Usage: node --expose-gc human-driving-perf.mjs /absolute/path/to/bussim 7331 30 1200 300 plain 8
import {resolve} from 'node:path';import {pathToFileURL}from'node:url';import{createHash}from'node:crypto';
import{performance}from'node:perf_hooks';import {Session} from 'node:inspector';import {promisify}from'node:util';import{readFileSync}from'node:fs';
const [root='.',seedS='7331',cad='30',nf='1200',w='300',method='plain',hourS='8',clockMode='variable']=process.argv.slice(2);
const seed=+seedS,frames=+nf,warm=+w,hour=+hourS,dtList=cad==='mixed'?[1/60,1/24,1/40,1/15]:[1/Number(cad)],base=pathToFileURL(resolve(root,'src')+'/');let rng=seed;Math.random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
const load=n=>import(new URL(n+'.js',base));const [{buildCity},{SignalSystem},{Traffic},{FlowBusPassengers},{MetroOps},{getCityFlow}]=await Promise.all(['city','signals','traffic','flow_bus_passengers','metro/ops','flow_system'].map(load));
const city=buildCity(),settings={driverSeed:seed,trafficDensity:1,passengerRate:1,timeScale:4,timeMode:'auto',timeOfDay:hour};
const signals=new SignalSystem(city,seed),flow=getCityFlow(city,hour*3600,{sync:true,timeScale:4,scale:1}),ops=new MetroOps(city,{timeOfDay:hour,flow}),T=new Traffic(null,city,signals,settings),P=new FlowBusPassengers(null,city,settings,undefined,flow);
const loc=city.stops[city.lines.find(x=>x.name==='102路').stops[0]],player={x:loc.x,y:loc.y??0,z:loc.z,h:loc.h,speed:3,len:12,wid:2.55};
const ctx={player,weather:'clear',grip:1,passengers:P,depotBoarding:true,timeOfDay:hour}, evs=createHash('sha256');ctx.onEvent=e=>evs.update(JSON.stringify([T._frame,e?.type,e?.id,e?.bus?.id]));
const counts={};const rev=f=>{const v=counts[f]??=(0);counts[f]=v+1;};
if(method==='count'){for(const [k,o,names] of [['traffic',T,['_updateLaneAgent','_updateTurnAgent','_updateBus','_updatePed','_rebuildHash','_dispatchBuses','_opsAdvance','_updateStopBerths','probe']],['space',T.hash,['query','add','clear']],['reservation',T.roadControl,['request','advance','release']],['metro',ops,['update']],['pax',P,['update','syncOperations']]])for(const n of names){const fn=o[n];o[n]=function(...args){rev(k+'.'+n);return fn.apply(this,args);};}}
const cpu=()=>{const {user,system}=process.threadCpuUsage();return (user+system)*.001},round=n=>+n.toFixed(4);
const hash=createHash('sha256'), rngTr=createHash('sha256'),state=o=>hash.update(JSON.stringify(o)),check=()=>{state([T._frame,rng,T._nid,T.time,signals.time,T._busClock,T.stats,flow.live,flow.daily.boardings,ops.events]);for(const list of [T.cars,T.bikes,T.buses,T.peds])for(const a of list)state([a.id,a.e?.id,a.dir,a.h,a.x,a.y,a.z,a.s,a.v,a.acc,a.lane,a.lanePos,a.mode,a.roadEdge,a.roadNode,a.state,a.stopIdx,a.opsTrip?.key,a.passengers?.length,a.decision?.node,a.decision?.edge?.id,a._rcNode,a._rcBlocked]);for(const t of ops.trains)state([t.id,t.d,t.v,t.state,t.dir,t.stopIdx,t.load]);for(const [k,c] of T.roadControl._nodes){state([k,T.roadControl.snapshot(k)]);} };
const fixed=clockMode==='fixed',clock=fixed?new (await load('sim_tick_clock')).SimTickClock():null;
const profile=method==='profile',session=profile&&new Session();let post;if(profile){session.connect();post=promisify(session.post.bind(session));await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:500});}
const stats={},add=(k,v)=>(stats[k]??=[]).push(v);let sim=0,priorDay=Math.floor(hour/24),dateChanges=0;const sumKinds=[0,0,0,0]; console.error('ready',process.pid,loc.name,city.stops.length,Math.round(process.memoryUsage.rss()/1048576));
let draws=0, activeDraws=0, ticks=0, renderStats={},anchor,anchorSet,stableSteps=0;
const ids=()=>[T.cars,T.buses,T.bikes,T.peds].map(a=>a.map(x=>x.id).join(',')).join('|');
if(profile)await post('Profiler.start');
function tick(dt){let i=ticks++;
if(i===warm){anchorSet=ids();anchor={counts:{...T.stats},roster:createHash('sha256').update(anchorSet).digest('hex'),sim};}
sim+=dt;const h=hour+sim*4/3600,day=Math.floor(h/24);if(day!==priorDay)dateChanges++;priorDay=day;
ctx.timeOfDay=h%24;player.x=loc.x+Math.sin(loc.h)*3*sim;player.z=loc.z+Math.cos(loc.h)*3*sim;
const wall=performance.now(),s=cpu();ops.update(dt,{clockOwner:false,timeOfDay:ctx.timeOfDay,focus:player,wet:false});signals.update(dt);const a=cpu();T.update(dt,ctx);const b=cpu();P.update(dt,{timeOfDay:ctx.timeOfDay,player,buses:T.buses,weather:'clear'});const end=cpu(),wall2=performance.now();
if(i>=warm){if(process.env.ANCHOR && ids()===anchorSet)++stableSteps;add('totalCpu',end-s);add('trafficCpu',b-a);add('metroSignalCpu',a-s);add('paxViewCpu',end-b);add('wallUpdate',wall2-wall);for(const [k,n] of ['cars','buses','bikes','peds'].entries())sumKinds[k]+=T[n].length;}rngTr.update(String(rng)+':'+T._nid+':'+T.stats.cars+':'+T.stats.buses+';');
if(i%29===0||i===warm+frames-1)check();}
global.gc?.();
while(ticks<warm+frames){
 const expected=warm+frames-ticks;
 const delta=process.env.WARM_HZ && ticks<warm ? 1/Number(process.env.WARM_HZ) : dtList[draws%dtList.length]; const st=cpu(),ws=performance.now();
 if(fixed)clock.advance(Math.min(delta,expected/60),tick);else tick(delta);
 ++draws;
 if(ticks>warm){++activeDraws;const c=cpu()-st;const ww=performance.now()-ws;(renderStats.cpu??=[]).push(c);(renderStats.wall??=[]).push(ww);}
}
for(const [k,v] of Object.entries(renderStats)){const x=v.sort((a,b)=>a-b);renderStats[k]={p50:quant(x,.5),p95:quant(x,.95),mean:round(x.reduce((a,b)=>a+b,0)/x.length)};}
if(profile){const {profile:p}=await post('Profiler.stop');const by=new Map(p.nodes.map(n=>[n.id,n])),groups={};let total=0;for(let i=1;i<p.samples.length;i++){let f=by.get(p.samples[i]).callFrame,key=(f.url.split('/').pop()||'?')+':'+f.functionName,dt=p.timeDeltas[i];total+=dt;groups[key]=(groups[key]||0)+dt;}console.log(JSON.stringify({sampledTop:Object.entries(groups).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([k,v])=>[k,round(v/total*100)]),samples:p.samples.length}));session.disconnect();}
function quant(xs,q){return round(xs[Math.min(xs.length-1,Math.ceil(q*xs.length)-1)]);}for(const k in stats){const v=stats[k].sort((a,b)=>a-b);stats[k]={p50:quant(v,.5),p95:quant(v,.95),p99:quant(v,.99),mean:round(v.reduce((s,x)=>s+x,0)/v.length)};}
const out={seed,cad,clockMode,draws,activeDraws,ticks,renderStats,anchor,stableSteps,frames,warm,method,hour,stage:'source-logic-no-render',clock:'threadCpuUsage ms per update',node:process.version,loc:loc.name,totalSimSeconds:round(sim),dateChanges,stats,meanPopulation:Object.fromEntries(['cars','buses','bikes','peds'].map((k,i)=>[k,round(sumKinds[i]/frames)])),actors:T.stats,trainCount:ops.trains.length,flow:flow.live,logicalDay:flow.day,planPerf:flow.planPerf,trace:hash.digest('hex'),rngCounts:rngTr.digest('hex'),events:evs.digest('hex'),counts};console.log(JSON.stringify(out));process.exit(0);
