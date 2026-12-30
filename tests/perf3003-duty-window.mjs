import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [beforeRoot,afterRoot]=process.argv.slice(2);
if(!beforeRoot||!afterRoot)throw Error('supply the two actual source roots');
const imp=(root,n)=>import(pathToFileURL(resolve(root,'src',n)));
const {buildCity}=await imp(beforeRoot,'city.js');
const {Traffic}=await imp(beforeRoot,'traffic.js');
const A=await imp(beforeRoot,'bus_depot_ops.js');
const B=await imp(afterRoot,'bus_depot_ops.js');
let rnd=7331;Math.random=()=>((rnd=(Math.imul(rnd,1664525)+1013904223>>>0))/2**32);
const city=buildCity(20261029), traffic=new Traffic(null,city,null,{maxBuses:36,trafficDensity:1,timeScale:4});
const orig=traffic._ops;if(!orig)throw Error('actual depot schedules absent');
const faster=Object.assign(Object.create(B.BusDepotOperations.prototype),orig,{clock:new B.BusServiceClock(),_nearWindows:new Map(),_dispatchCache:new Map(),overrides:new Map(orig.overrides),deferredTurns:new Map(orig.deferredTurns)});
const ops=[orig,faster];const plans=orig.plans;
const fingerprint=t=>[t.key,t.day,t.index,t.vehicle.fleetId,t.departure,t.rollout,t.walkStart,t.parked,t.ready,t.serviceEnd,t.driverId,t.shiftLabel,t.hasPrior,t.nextViaDepot,t.next?.key,t.next?.walkStart,t.next?.parked,t.nextDuty?.key];
function collect(o,p){const arr=[];o.current(p,t=>arr.push(fingerprint(t)),true);return arr}
let queries=0,active=0;
function at(now,scale,subset=plans){
 for(const o of ops){o.scale=scale;o.clock.value=now}
 for(const p of subset){const a=collect(orig,p),b=collect(faster,p);assert.deepEqual(b,a,p.key+' at '+now+' scale '+scale);queries++;active+=a.length}
}
const selected=plans.filter((_,i)=>i%7===0);
for(const scale of [4,1]){
 for(let i=0;i<180;i++)at(8*3600+i*.7*scale,scale);
 for(let i=0;i<80;i++)at(86400-40+i*.7*scale,scale);
 for(let i=0;i<20;i++)at(86400+15-i*1.7,scale,selected);
 // Exact inclusive window, walk/park state boundaries, cross-day timetables.
 for(const p of selected){const k=Math.floor(p.table.length/3),t=orig.trip(p,0,k,false);
  const lead=Math.max(p.turnLead||0,(p.rangeOut+p.maxYard+p.maxWalk+24)*scale);
  for(const boundary of [t.walkStart,t.parked,t.departure+p.scanBack,t.departure-lead])
   for(const d of [-1e-5,-1e-9,0,1e-9,1e-5])at(boundary+d,scale,[p]);
 }
}
// An observed reroute changes its estimates, and override removal invalidates
// a cached window before the next small time step. Keep shared fixture plans
// identical while exercising each implementation's actual public invalidation.
for(const p of selected.slice(0,5)){
 const v=p.sites[0];if(!v)continue;
 const old=p.outBySite.get(v.id),range=p.rangeOut,newSec=(old??p.out)+7;
 at(8*3600,4,[p]);
 orig.noteDeadheadTime(p,v.id,newSec);
 if(old===undefined)p.outBySite.delete(v.id);else p.outBySite.set(v.id,old);
 p.rangeOut=range;faster.noteDeadheadTime(p,v.id,newSec);
 at(8*3600+.1,4,[p]);
 const key=orig.trip(p,0,0,false).key,veh=p.blocks[0].plan.assignment[p.blocks[0].index];
 for(const o of ops){o.overrides.set(key,veh);o.releaseOverride(key)}
 at(8*3600+.2,4,[p]);
}
const runs=[];
for(const i of [0,1,1,0]){
 const o=ops[i],fn=o.visit;let visits=0,hash=0,count=0;
 o.visit=function(...a){visits++;return fn.apply(this,a)}
 o.scale=4;o._nearWindows.clear();
 let cpu=process.threadCpuUsage(),start=performance.now();
 for(let k=0;k<240;k++){
  o.clock.value=8*3600+k*2.8;
  for(const p of plans)o.current(p,t=>{count++;hash+=t.walkStart+t.parked+t.departure+t.vehicle.fleetId.length},true);
 }
 const diff=process.threadCpuUsage(cpu);runs.push({mode:i?'after':'before',wallMs:performance.now()-start,cpuMs:(diff.user+diff.system)/1000,visits,count,hash});
 o.visit=fn;console.log(JSON.stringify(runs.at(-1)));
}
assert(runs.every(r=>r.count===runs[0].count&&r.hash===runs[0].hash));
console.log(JSON.stringify({plans:plans.length,checks:queries,active,exact:true,runs}));
