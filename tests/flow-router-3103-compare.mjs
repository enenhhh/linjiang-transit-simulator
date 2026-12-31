// Node 24. Run: node lj3103-compare.mjs base opt > lj3103-results.json
// base = unmodified 2026123102 with dist_single/index.html, opt = patched copy.
// Apply from opt/ with git apply ../lj3103-router.patch.
// Both need the release dependencies. No renderer, network, or source writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {Worker} from 'node:worker_threads';
const roots=process.argv.slice(2,4).map(p=>pathToFileURL(resolve(p)+'/'));
assert.equal(roots.length,2);
const src=(i,p)=>new URL('src/'+p+'.js',roots[i]),mod=(i,p)=>import(src(i,p));
const read=u=>readFileSync(u,'utf8'),hash=x=>createHash('sha256').update(x).digest('hex');
const report={node:process.version,order:['base','opt'],citySeed:20261029,seed:102,startDate:'2026-12-31',
  files:roots.map((_,i)=>['flow_router','flow_choice'].map(p=>hash(read(src(i,p)))))};
// Observe every RNG result without altering it. Only the demand module is hooked.
const hooks=registerHooks({load(url,ctx,next){
  const obj=next(url,ctx);
  if(!url.endsWith('/src/flow_demand.js'))return obj;
  const code=String(obj.source),mark='return mix(seed)/4294967296';
  assert(code.includes(mark));
  return {...obj,source:code.replace(mark,'const v=mix(seed)/4294967296;globalThis.draws.push(v);return v')};
}});
const html=read(new URL('dist_single/index.html',roots[0])),at=html.indexOf('{"seed":20261029,"routes":');
assert(at>0);const plan=JSON.parse(html.slice(at,html.indexOf("')",at)));
const {buildCitySteps}=await mod(0,'city'),it=buildCitySteps(report.citySeed,false,{plan});
let step;do{step=it.next()}while(!step.done);
const city=step.value;
(await mod(0,'tram/ops')).installCorridor(city); // production main.js post-build
const ops=new (await mod(0,'bus_depot_ops')).BusDepotOperations(city,city.busDepots,await mod(0,'vehicles'),4);
const traces=[{},{}],flows=[];
for(const i of [0,1]){
  globalThis.draws=[];
  const {CityFlow}=await mod(i,'flow_system'),f=new CityFlow(city,{sync:true,seed:report.seed,startDate:report.startDate,tram:true,timeScale:4});
  f._init();f.bindBusOps(ops);(await mod(i,'taxi/flow')).attachMarket(f,{scale:4,weather:'clear'});
  assert(f.net.serviceById.has('tram:T1:1'));flows.push(f);
  const tr=traces[i],raw=f.net.plan,accept=f._accept,request=f._request;
  tr.prep=globalThis.draws;
  f.net.plan=(...args)=>{
    const start=process.threadCpuUsage(),t=performance.now(),result=raw(...args);
    tr.wall+=performance.now()-t;const cpu=process.threadCpuUsage(start);tr.cpu+=(cpu.user+cpu.system)/1000;
    tr.calls.push([args,result]);return result;
  };
  f._request=function(g,avoid){tr.jobs.push([g.id,g.demandId,g.n,g.born,this._job(g),avoid]);return request.call(this,g,avoid)};
  f._accept=function(g,result){tr.picks.push([g.id,g.n,result]);return accept.call(this,g,result)};
}
hooks.deregister();assert.deepEqual(traces[0].prep,traces[1].prep);
const {stops,walks,services}=flows[0].net,data={stops,walks,services};
report.city={stops:stops.length,walks:walks.length,services:services.length,dailyTrips:flows[0].demand.baseDailyTrips};
report.method='CityFlow.advanceTo, sync, clear hire market, T1 scale 4, depot operations. Alternate AB/BA each minute. Cold start separate. Plan CPU = main thread user + system, comparisons and hashing outside timers.';
const sum=[0,1].map(()=>({planCpuMs:0,planWallMs:0,replayCpuMs:0,replayWallMs:0}));
const rows=[],sample=[];
for(let m=0;m<=10;m++){
  const times=[],order=m%2?[1,0]:[0,1];
  for(const i of order){
    const f=flows[i],tr=traces[i];
    Object.assign(tr,{cpu:0,wall:0,draws:[],calls:[],jobs:[],picks:[]});
    globalThis.draws=tr.draws;
    const cpu=process.threadCpuUsage(),t=performance.now();
    f.advanceTo(27000+m*60);
    const replayWallMs=performance.now()-t,c=process.threadCpuUsage(cpu);
    times[i]={planCpuMs:tr.cpu,planWallMs:tr.wall,replayCpuMs:(c.user+c.system)/1000,replayWallMs};
    if(m)for(const k in times[i])sum[i][k]+=times[i][k];
    tr.snap=f.snapshot();tr.stats={...f.net.stats};
  }
  for(const k of ['draws','jobs','calls','picks','stats','snap'])assert.deepEqual(traces[0][k],traces[1][k],k+' at '+m);
  const {calls,draws,jobs,picks,snap,stats}=traces[0];assert(draws.length);
  if(m===0)for(const [id,,,,g,avoid] of jobs.slice(0,32))sample.push([id,g,avoid]);
  const modes={};for(const [,legs] of calls){
    const key=legs?.map(l=>l.mode).join('+')||'null';modes[key]=(modes[key]||0)+1;
  }
  rows.push({now:snap.now,order,times,requests:calls.length,od:jobs.length,accepted:picks.length,draws:draws.length,
    modes,stats,live:snap.live,boardings:snap.boardings,transfers:snap.transfers,exact:true,
    sha256:hash(JSON.stringify([draws,jobs,calls.map(c=>c[1]),picks,snap]))});
  console.error('minute',m,'plans',calls.length,'CPU ms',times.map(t=>Math.round(t.planCpuMs)),'exact');
}
const total=k=>rows.slice(1).reduce((n,r)=>n+r[k],0),hits=rows.at(-1).stats.hits-rows[0].stats.hits;
report.measured={from:27000,to:27600,od:total('od'),plans:total('requests'),uncached:total('requests')-hits,draws:total('draws'),
  totals:sum,speedup:Object.fromEntries(Object.keys(sum[0]).map(k=>[k,sum[0][k]/sum[1][k]])),
  cpuSavedPercent:100*(1-sum[1].planCpuMs/sum[0].planCpuMs)};
report.rows=rows;
console.error(report.measured);
// Probe the production closure in memory only, after timing.
async function instrument(i){
  const u=src(i,'flow_router'),code=read(u).replace("from './metro/fare.js'","from '"+src(i,'metro/fare').href+"'")
    .replace('return {stops,services,walks,stopById','return {limits,stops,services,walks,stopById');
  return (await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).hydrateFlowNetwork;
}
const factories=await Promise.all([instrument(0),instrument(1)]);
const nets=factories.map(make=>make(structuredClone(data)));
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function compareBounds(ns,end){
  const [a,b]=ns.map(net=>net.limits(end));
  for(const k of ['d','hops'])assert(bytes(a[k]).equals(bytes(b[k])),k+' at '+end);
  assert.deepEqual(a.egress,b.egress);
}
const targets=stops.map((s,i)=>i).sort((a,b)=>Number(stops[a].mode==='bus')-Number(stops[b].mode==='bus')).slice(0,320);
for(const end of [...targets,...targets.slice(-10),...targets.slice(0,10)])compareBounds(nets,end);
assert.deepEqual(nets[0].stats,nets[1].stats);
report.bounds={exactBytesAndEgress:true,distinct:targets.length,hits:nets[0].stats.treeHits,builds:nets[0].stats.treeBuilds};
assert.equal(report.bounds.hits,10);assert.equal(report.bounds.builds,330);
// Short edges that must re-open a popped node, ties and the overflow bucket.
const toy={stops:['a','b','c','d','e'].map(id=>({id,x:0,z:0})),services:[],
  walks:[['a','d',6],['b','d',.5],['c','a',0],['a','b',.25],['e','c',42000],['e','d',59000],['a','b',.25]].map(([from,to,sec])=>({from,to,sec,m:0}))};
const small=factories.map(make=>make(structuredClone(toy)));
for(let i=0;i<5;i++)compareBounds(small,i);
assert.equal(small[1].limits(3).d[4],42000.75);
report.bounds.shortAndOverflow=true;
const t1=services.find(s=>s.id==='tram:T1:1'),from=t1.stops[0],to=t1.stops[2];
const nowSec=t1.departures.find(t=>t>=27000),profile={maxWalkM:0,maxTransfers:0,maxWaitSec:1800};
const cache=[];
function query(label,ctx={},p={}){
  const old={...nets[0].stats},[a,b]=nets.map(n=>n.plan(from,to,{...profile,...p},{nowSec,...ctx}));
  assert.deepEqual(a,b,label);assert.deepEqual(nets[0].stats,nets[1].stats);
  cache.push({label,hit:nets[0].stats.hits>old.hits,newTree:nets[0].stats.treeBuilds>old.treeBuilds,result:a});
  return a;
}
const first=query('cold');assert.equal(first[0].service,t1.id);
assert.deepEqual(query('same'),first);assert(cache.at(-1).hit);
assert.equal(query('avoid',{avoidService:new Set([t1.id])}),null);
query('time bucket',{nowSec:nowSec+301});
query('missed departure',{nowSec:nowSec+1},{maxWaitSec:0});
assert.equal(cache.at(-1).result,null);
query('walk budget',{},{maxWalkM:10});
query('transfer limit',{},{maxTransfers:1});
query('crowd epoch',{crowdEpoch:42});
query('crowd changed within epoch',{crowdEpoch:42,crowding:{[t1.id]:1.4}});
query('crowd revision',{crowdingRevision:43});
query('crowd bands',{crowding:new Map([[t1.id,.8]])});
for(const r of cache.slice(2))assert(!r.hit,r.label);
for(const [scale,change] of [[2,{at:nowSec,active:[[t1.id,0,0]]}],[4,null]]){
  for(const net of nets){net.retimeTrams(scale,change);assert.equal(net.stats.cacheSize+net.stats.templateSize,0)}
  const legs=query('scale '+scale);assert(cache.at(-1).newTree);
  assert.equal(legs[0].rideSec,first[0].rideSec*scale/4);
  for(const id of t1.stops)compareBounds(nets,stops.findIndex(s=>s.id===id));
}
report.cache=cache;
async function worker(i){
  const w=new Worker(new URL('tests/perf2601-view-worker-thread.mjs',roots[i]),{workerData:src(i,'flow_route_worker').href});
  try{return await new Promise((ok,fail)=>{
    w.on('error',fail);w.on('message',out=>{
      if(out.ready){w.postMessage({network:data});w.postMessage({jobs:sample,now:27000,crowding:{}})}
      else if(out.error)fail(Error(out.error));else ok(out.results);
    });
  })}finally{await w.terminate()}
}
sample.push([0,{from,to,profile}]);
const receipt=await worker(0);assert.deepEqual(receipt,await worker(1));
for(const i of [0,1]){
  const n=(await mod(i,'flow_router')).hydrateFlowNetwork(structuredClone(data)),{pickFlowPath}=await mod(i,'flow_choice');
  assert.deepEqual(receipt,sample.map(([id,g,avoid])=>[id,pickFlowPath(n,g,27000,{},avoid)]));
}
report.worker={jobs:receipt.length,workerAndSyncExact:true,sha256:hash(JSON.stringify(receipt))};
function summarize(report){
  const ratios=report.rows.slice(1).map(r=>r.times[0].planCpuMs/r.times[1].planCpuMs).sort((a,b)=>a-b);
  report.measured.medianMinutePlanSpeedup=(ratios[4]+ratios[5])/2;
  report.measured.fasterMinutes=ratios.filter(r=>r>1).length;
  report.includingCold=report.order.map((_,i)=>Object.fromEntries(Object.keys(report.measured.totals[i])
    .map(k=>[k,report.rows.reduce((s,r)=>s+r.times[i][k],0)])));
  report.notes=[
    'rows[0] = cold advance including prior four minutes. rows[1..10] = timed minutes. All times in ms, arrays ordered base then opt.',
    'Exact = deepStrictEqual for RNG draws, OD jobs, plan inputs and all outputs, accepted choices, router stats and CityFlow snapshot. files = SHA256 [flow_router,flow_choice] by variant.',
    'No T1 legs in sampled demand. Explicit T1 OD exercised separately in worker and cache checks. No physical vehicle simulation or renderer.',
    'Minute 3/4 timings fluctuate strongly. Replay includes the hire market and trace collection. Cold wall time increased. No 30-minute or browser startup extrapolation.'
  ];
}
summarize(report);
console.log(JSON.stringify(report,null,2));
