import fs from'node:fs';import{resolve}from'node:path';import{pathToFileURL}from'node:url';import{performance}from'node:perf_hooks';import{createHash}from'node:crypto';
const warm=600,steps=1800;
const base=resolve(process.argv[2]||process.env.BASELINE||'../public3113-prep/public-source'),html=fs.readFileSync(resolve(base,'dist_single/index.html'),'utf8'),at=html.indexOf('{"seed":20261029,"routes":'),plan=JSON.parse(html.slice(at,html.indexOf("')",at)));
const pos={x:-1582,z:4057};
function fieldValues(a){return Object.entries(a).filter(([k,v])=>v!==undefined&&(v===null||['boolean','number','string'].includes(typeof v))).sort((a,b)=>a[0].localeCompare(b[0],'en'));}
function hash(M){const {T}=M;const data=[T.time,T._frame,T.stats,M.rng,T._nid,T._ops.clock.value,T._opsFinished.size,T._opsContinuity.size,T._opsLive.size];for(const lst of [T.cars,T.bikes,T.buses,T.peds])for(const a of lst)data.push([a.id,a.e?.id,a.dir,a.h,a.v,a.x,a.z,a.s,a.acc,a.mode,a.lane,a.lanePos,a.roadEdge,a.roadNode,a.state,a.opsTrip?.key,a.stopIdx,a.passengers?.length,a.decision?.node,a.decision?.edge?.id,a._rcNode,a._rcBlocked,a._yTo,a._yToT,a._plGap,a._plV,a._hardStop,a._queueHold,a._pendingDT,a._lightWait?.delay,a._redTime,a._ranRed,a._yieldPed,a._squeeze,a._plV,a._rcGrantT,a._rcBooking?.travel,a._rcBooking?.verified,a._rcPendingExit?.length,a.lc?.target,a.lc?.t,a.ts,a.jn,a.driverStyle,a._seenLeader?.id,a.ghost,a.roadDir,a._adhesion,a.lanePos]);for(const a of [...T.cars,...T.bikes])data.push([a.id,fieldValues(a)]);for(const [k,n]of T.roadControl._nodes)data.push([k,T.roadControl.snapshot(k)]);return JSON.stringify(data)}
async function setup(root){const M={root,rng:7331,A:[],trace:createHash('sha256')};const mod=n=>import(pathToFileURL(resolve(root,'src',n+'.js')));Math.random=()=>((M.rng=Math.imul(M.rng,1664525)+1013904223>>>0)/2**32);
 const[{buildCitySteps},{Traffic},{SignalSystem}]=await Promise.all(['city','traffic','signals'].map(mod));M.rng=7331; M.nextRoad=(await mod("traffic")).rnd; const gen=buildCitySteps(20261029,false,{plan:JSON.parse(JSON.stringify(plan))});let q;do{q=gen.next()}while(!q.done);const c=q.value; const line=c.lines.find(l=>l.name==='9路');let best={d:Infinity};for(const rev of [false,true])for(const p of c.routeGeometry(line,rev).points){const d=Math.hypot(p.x-pos.x,p.z-pos.z);if(d<best.d)best={...p,d,rev};}
 const settings={driverSeed:7331,trafficDensity:1,passengerRate:1,timeScale:4,timeMode:'fixed',timeOfDay:8,viewScale:.75,quality:'medium',maxBuses:36,adaptiveSignals:false};
 const T=M.T=new Traffic(null,c,new SignalSystem(c,7331),settings);T.mobileFactor=.8;T.playerRoute={lineId:line.id,rev:best.rev};M.ctx={player:{...pos,y:best.y||0,h:best.h,speed:0,len:12,wid:2.55},timeOfDay:8,weather:'clear',grip:1,depotBoarding:true};console.log("ready",root,M.rng,T.spawnSeed);return M;}
// Re-seed at the city builder boundary in BOTH arms. First ESM imports share
// Three, so seeding before import alone incorrectly advances one PRNG by 76 calls.
import assert from 'node:assert/strict';
import {SimTickClock} from '../src/sim_tick_clock.js';
const roots=[base,new URL('../',import.meta.url).pathname];
const models=[];
for (const root of roots) {
 const m=await setup(root);
 m.clock=new SimTickClock();m.frames=[];m.tickHash=createHash('sha256');
 models.push(m);
}
assert.equal(models[0].rng,models[1].rng);
const types=['buses','cars','bikes','peds'];
const outPath=process.env.OUT||'evidence/pair9.json';
for(let i=-warm;i<steps;i+=6){
 const reversed=!!(i/6%2)!==!!process.env.REVERSE;
 const order=reversed?[models[1],models[0]]:models;
 for(const M of order){
  const T=M.T;
  Math.random=()=>((M.rng=Math.imul(M.rng,1664525)+1013904223>>>0)/2**32);
  const start=performance.now(),cpu0=process.threadCpuUsage();
  const n=M.clock.advance(.1,dt=>{
   const t=performance.now();
   T.signals.update(dt); T.update(dt,M.ctx);
   const ms=performance.now()-t;
   if(i>=0)M.A.push({i:M.A.length,ms,counts:types.map(k=>T[k].length),rng:M.rng});
  });
  const total=performance.now()-start,{user,system}=process.threadCpuUsage(cpu0);
  assert.equal(n,6);
  M.snap=hash(M); M.trace.update(M.snap);
  if(i>=0)M.frames.push({i,ms:total,cpu:(user+system)/1000,ticks:M.clock.ticks,pending:M.clock.pendingSeconds,hash:createHash('sha256').update(M.snap).digest('hex')});
 }
 if(models[0].snap!==models[1].snap){
   const a=JSON.parse(models[0].snap),b=JSON.parse(models[1].snap);
   const j=a.findIndex((x,i)=>JSON.stringify(x)!==JSON.stringify(b[i]));
   console.log('divergence',i,j,a[j],b[j]);throw Error('state differed');
 }
 if(i%300===0)console.log('paired',i);
}
function stats(arr){
 const v=[...arr].sort((a,b)=>a-b),p=q=>v[Math.ceil(q*v.length)-1],mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
 return {mean:mean(v),p50:p(.5),p95:p(.95),p99:p(.99),worst1Mean:mean(v.slice(-Math.ceil(v.length*.01))),max:p(1),gt50:v.filter(x=>x>50).length,gt100:v.filter(x=>x>100).length,ge200:v.filter(x=>x>=200).length};
}
const out=models.map(M=>({root:M.root,route:M.T.playerRoute,seed:M.T.driverSeed,pos,warm,steps,ticks:M.clock.ticks,pending:M.clock.pendingSeconds,time:M.T.time,stats:M.T.stats,roadNext:M.nextRoad(),rng:M.rng,start:M.A[0].counts,end:M.A.at(-1).counts,trace:M.trace.digest('hex'),ms1:stats(M.A.map(x=>x.ms)),ms6:stats(M.frames.map(x=>x.ms)),cpu6:stats(M.frames.map(x=>x.cpu)),frames:M.frames,A:M.A}));
assert.equal(out[0].roadNext,out[1].roadNext);
assert.deepEqual(out[0].A.map(({ms,...s})=>s),out[1].A.map(({ms,...s})=>s));
fs.writeFileSync(outPath,JSON.stringify(out));console.log(JSON.stringify(out.map(({A,frames,...x})=>x)));
