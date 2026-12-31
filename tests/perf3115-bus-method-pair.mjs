// Requires a real 3114 baseline and current source; timing is thread CPU, not displayed FPS.
import fs from'node:fs';import{resolve}from'node:path';import{pathToFileURL,fileURLToPath}from'node:url';import{performance}from'node:perf_hooks';import{createHash}from'node:crypto';
const warm=Number(process.env.WARM||600),steps=Number(process.env.STEPS||1200);
const baseArg=process.env.BASE||process.argv[2];
if(!baseArg)throw Error('Usage: node --allow-natives-syntax tests/perf3115-bus-method-pair.mjs /path/to/3114 /path/to/candidate');
const base=resolve(baseArg),route=process.env.ROUTE==='9'?'9路':'社区7';
const planFrom=file=>{const html=fs.readFileSync(file,'utf8'),at=html.indexOf('{"seed":20261029,"routes":');return JSON.parse(html.slice(at,html.indexOf("')",at)));};
const pos=route==='9路'?{x:-1582,z:4057}:{x:2909,z:3155};
const fast=Function('a','return %HasFastProperties(a)'),sameMap=Function('a','b','return %HaveSameMap(a,b)');
const shape=T=>{const reps=[];let fastCount=0,keys=0;for(const b of T.buses){if(fast(b))fastCount++;if(!reps.some(a=>sameMap(a,b)))reps.push(b);keys+=Object.keys(b).length;}return {count:T.buses.length,fast:fastCount,maps:reps.length,meanFields:keys/T.buses.length};};
const primitive=o=>o?Object.keys(o).sort().flatMap(k=>{const v=o[k];return v===null||['number','string','boolean'].includes(typeof v)?[[k,v]]:[]}):null;

function hash(M){const {T}=M;const data=[T.time,T._frame,T.stats,M.rng,T._nid,T._ops.clock.value,T._opsFinished.size,T._opsContinuity.size,T._opsLive.size];for(const lst of [T.cars,T.bikes,T.buses,T.peds])for(const a of lst)data.push([a.id,a.e?.id,a.dir,a.h,a.v,a.x,a.z,a.s,a.acc,a.mode,a.lane,a.lanePos,a.roadEdge,a.roadNode,a.state,a.opsTrip?.key,a.stopIdx,a.passengers?.length,a.decision?.node,a.decision?.edge?.id,a._rcNode,a._rcBlocked,a._yTo,a._yToT,a._plGap,a._plV,a._hardStop,a._queueHold,primitive(a),primitive(a.decision),primitive(a._humanDrive),primitive(a._yard),primitive(a._pack),a.passengers?.map(p=>[p.id,p.dest,p.state,p.player,p.bellDone])]);for(const [k,n]of T.roadControl._nodes)data.push([k,T.roadControl.snapshot(k)]);return JSON.stringify(data)}
async function setup(root){const M={root,rng:7331,A:[],trace:createHash('sha256')};const mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));Math.random=()=>((M.rng=Math.imul(M.rng,1664525)+1013904223>>>0)/2**32);
 const[{buildCitySteps},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(mod));M.rng=7331;M.nextRoad=(await mod('traffic')).rnd;const gen=buildCitySteps(20261029,false,{plan:planFrom(root===base && process.env.BASEHTML?process.env.BASEHTML:resolve(root,'dist_single/index.html'))});let q;do{q=gen.next()}while(!q.done);const c=q.value; const line=c.lines.find(l=>l.name===route);let best={d:Infinity};for(const rev of [false,true])for(const p of c.routeGeometry(line,rev).points){const d=Math.hypot(p.x-pos.x,p.z-pos.z);if(d<best.d)best={...p,d,rev};}
 const settings={driverSeed:7331,trafficDensity:1,passengerRate:1,timeScale:4,timeMode:'fixed',timeOfDay:8,viewScale:.75,quality:'medium',maxBuses:36,adaptiveSignals:false};
 const T=M.T=new Traffic(null,c,new SignalSystem(c,7331),settings);T.mobileFactor=.8;T.playerRoute={lineId:line.id,rev:best.rev};M.ctx={player:{...pos,y:best.y||0,h:best.h,speed:0,len:route==='9路'?12:10.5,wid:2.55},timeOfDay:8,weather:'clear',grip:1,depotBoarding:true};M.busCPU=0;M.busCalls=0;M.busByTick=[];M.busTick=0;M.active=false;
 const real=T._updateBus;T._updateBus=function(...args){if(!M.active)return real.apply(this,args);const start=process.threadCpuUsage();try{return real.apply(this,args);}finally{const q=process.threadCpuUsage(start),ms=(q.user+q.system)/1000;M.busCPU+=ms;M.busTick+=ms;M.busCalls++;}};
 console.log('ready',root,M.rng,T.spawnSeed);return M;}
const models=[];for(const p of [base,resolve(process.argv[3]||process.env.CANDIDATE||fileURLToPath(new URL('../',import.meta.url)))])models.push(await setup(p));
const shapeSamples=[];
for(let i=-warm;i<steps;i+=15){
 const order=(Math.abs(i/15)%2===0)?models:models.slice().reverse();
 for(const M of order){Math.random=()=>((M.rng=Math.imul(M.rng,1664525)+1013904223>>>0)/2**32);
  for(let j=i;j<Math.min(i+15,steps);j++){
   M.active=j>=0;M.busTick=0;const t=performance.now(),cpuStart=process.threadCpuUsage();M.T.signals.update(1/60);M.T.update(1/60,M.ctx);const {user,system}=process.threadCpuUsage(cpuStart),cpu=(user+system)/1000,ms=performance.now()-t;
   if(j>=0){M.busByTick.push(M.busTick);M.A.push({i:j,cpu,ms,counts:[M.T.buses.length,M.T.cars.length,M.T.bikes.length,M.T.peds.length]});}
  }
  if(i>=0)M.trace.update(hash(M));
  if(i===0 || i===steps-15 || i===Math.floor(steps/30)*15)shapeSamples.push({i,root:M.root,...shape(M.T),heap:process.memoryUsage().heapUsed});
 }
 const a=hash(models[0]),b=hash(models[1]);
 if(a!==b){
  const x=JSON.parse(a),y=JSON.parse(b);let j=0;while(j<Math.max(x.length,y.length)&&JSON.stringify(x[j])===JSON.stringify(y[j]))j++;
  console.log('first diff at',i+15,'field',j,JSON.stringify(x[j]),JSON.stringify(y[j]));
  fs.writeFileSync('perf3115-first-diff.json',JSON.stringify({tick:i+15,field:j,a:x[j],b:y[j],prefixA:x.slice(0,8),prefixB:y.slice(0,8)}));process.exit(1);
 }
}
function stats(A,key,k=1){const vals=[];for(let i=0;i<A.length;i+=k)vals.push(A.slice(i,i+k).reduce((s,x)=>s+x[key],0));vals.sort((a,b)=>a-b);const p=f=>vals[Math.ceil(vals.length*f)-1];return{mean:vals.reduce((s,x)=>s+x,0)/vals.length,p50:p(.5),p95:p(.95),p99:p(.99),max:p(1),n32:vals.filter(x=>x>=32).length,n100:vals.filter(x=>x>=100).length}}
const out=models.map(M=>({root:M.root,nextRoad:Array.from({length:8},()=>M.nextRoad()),busCPU:M.busCPU,busCalls:M.busCalls,busByTick:M.busByTick,trace:M.trace.digest('hex'),start:M.A[0].counts,end:M.A.at(-1).counts,stats: Object.fromEntries(['cpu','ms'].flatMap(k=>[1,3,6].map(n=>[k+n,stats(M.A,k,n)]))),A:M.A}));
if(JSON.stringify(out[0].nextRoad)!==JSON.stringify(out[1].nextRoad))throw Error('road PRNG divergence');
fs.writeFileSync(process.env.OUT||'perf3115-bus-pair.json',JSON.stringify({route,warm,steps,shapeSamples,models:out}));console.log(JSON.stringify(out.map(({A,...x})=>x)));
