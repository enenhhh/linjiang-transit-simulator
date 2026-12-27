// Actual morning peak CityFlow event engine using identical immutable city,
// fleet operations and demand catchments. Feed each exact router variant
// into the production CityFlow; compare complete receipts, cohort routes
// and upcoming events, not merely passenger totals. No 3D/FPS claim.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {buildCity} from '../src/city.js';
import {buildFlowNetworkData} from '../src/flow_network.js';
import {buildFlowCatchments} from '../src/flow_demand.js';
import {CityFlow} from '../src/flow_system.js';
import {BusDepotOperations} from '../src/bus_depot_ops.js';
import {BUS_TYPES,busTypeForLine,busFleetForLine} from '../src/vehicles.js';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const base=process.env.BUSSIM_BASE?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../../baseline/',import.meta.url);
const {hydrateFlowNetwork:baseline}=await import(new URL('src/flow_router.js',base));
import {hydrateFlowNetwork as candidate} from '../src/flow_router.js';
const start=performance.now(),city=buildCity(),data=buildFlowNetworkData(city);
const catchments=buildFlowCatchments(city,baseline(structuredClone(data)));
const ops=new BusDepotOperations(city,city.busDepots||city.depots||[],{BUS_TYPES,busTypeForLine,busFleetForLine},4);
const prepMs=performance.now()-start,minutes=Math.max(5,Math.min(120,Number(process.argv[2])||30)),from=7*3600+45*60;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function receipt(f){
 const groups=[...f.q].map(([key,q])=>[key,[...q]]);
 const onboard=[...f.runs].map(([id,r])=>[id,r.index,r.load,r.cap,r.seats,r.fleetId,r.gen,[...r.loads]]);
 const future=f.heap.a.map(e=>[e.t,e.tag,e.n,e.tag==='departure'?e.d.id:e.tag==='remote'?[e.d.r.id,e.d.ix,e.d.gen]:e.d]);
 const snap=f.snapshot(),l=snap.live;
 assert.equal(l.generated,l.planning+l.walking+l.waiting+l.bus+l.metro+l.completed+l.abandoned);
 assert.equal(snap.waiting,snap.stops.reduce((a,b)=>a+b.waiting,0));
 assert.equal(snap.boardings,snap.hours.reduce((a,b)=>a+b.boardings,0));
 assert.equal(snap.onboardBus+snap.onboardMetro,snap.vehicles.reduce((a,b)=>a+b.onboard,0));
 return {now:f.now,live:l,boardings:snap.boardings,denied:snap.denied,meanWait:snap.meanWait,routes:f.planPerf.routes,
   sha256:digest([snap,groups,onboard,future,[...f.queueCounts],[...f.lastVisits],f.serial,f.workSeq,f.heap.next,f.net.stats])};
}
const result=[];
for(const [label,hydrate] of [['baseline',baseline],['candidate',candidate]]){
 const net=hydrate(structuredClone(data)),f=new CityFlow(city,{net,catchments,sync:true,seed:102,startDate:'2026-12-17'});
 f.bindBusOps(ops);const stages=[],time=[];let t=performance.now();f.advanceTo(from);time.push(performance.now()-t);stages.push(receipt(f));
 for(let m=5;m<=minutes;m+=5){
  t=performance.now();f.advanceTo(from+m*60);time.push(performance.now()-t);stages.push(receipt(f));
  console.log(JSON.stringify({label,simMinutes:m,advanceMs:time.at(-1),receipt:stages.at(-1)}));
 }
 const ms=time.reduce((a,b)=>a+b,0);
 result.push({label,stages,time,ms,stats:net.stats});
 console.log(JSON.stringify({label,prepareMs:prepMs,minutes,ms,final:stages.at(-1),stats:net.stats}));
 global.gc?.();
}
assert.deepEqual(result[0].stages,result[1].stages,'CityFlow receipt, cohort route and future event digest');
assert.deepEqual(result[0].stats,result[1].stats);
console.log(JSON.stringify({minutes,stages:result[0].stages.length,baselineMs:result[0].ms,candidateMs:result[1].ms,
 speedup:result[0].ms/result[1].ms,firstAdvanceMs:[result[0].time[0],result[1].time[0]],
 exactCityFlowParity:true,receipt:result[0].stages.at(-1)}));
