// Mobile FIFO used to re-run A* for virtually every slot on each dispatch.
// Do not test wall-clock milliseconds: assert actual work and exact route data.
import assert from 'node:assert/strict';
globalThis.window={ontouchstart:null,devicePixelRatio:2,matchMedia:q=>({matches:q.includes('coarse')})};
const [{buildCity},{Traffic},{defaults,IS_MOBILE}]=await Promise.all(
  ['city','traffic','settings'].map(f=>import('../src/'+f+'.js')));
assert(IS_MOBILE);
let seed=8361;
Math.random=()=> (seed=(seed*1664525+1013904223)>>>0)/4294967296;
const city=buildCity(), t=new Traffic(null,city,null,{...defaults,driverSeed:365102,timeOfDay:8});
const ops=t._ops, site=ops.depots[0];
const pl={x:site.x,z:site.z,h:0,y:0,speed:0,len:.6,wid:.6,ped:true};
let misses=0;
const cache=t._opsRoadCache, set=cache.set.bind(cache);
cache.set=(key,value)=>{ misses++; return set(key,value); };
for(let i=0;i<60;i++){
  if(i===30) misses=0;
  t._opsDispatch(.8,pl,8+i*3.2/3600);
}
assert(cache.size<=100);
// After decentralising returns, one location no longer sees >100 distinct
// routes in 192 seconds. Stress the same limit using multiple real yards;
// preserve the original steady-state miss check before moving the observer.
const steadyMisses=misses;
for (const yard of ops.depots) {
  if (t._opsProjections.size>100) break;
  t._opsDispatch(.8,{...pl,x:yard.x,z:yard.z},8.06);
  assert(cache.size<=100);
}
assert(t._opsProjections.size>100 && t._opsProjections.size<=512);
assert(t._projectionBytes<=8*1024*1024);
assert(steadyMisses<100,'steady dispatch should not thrash the full-road cache');
const steady=steadyMisses;
let bytes=0, samples=0;
for (const p of t._opsProjections.values()) {
  if(!p)continue;
  bytes+=p.xz.byteLength;
  const g=t._opsRoad(p.from,p.to), n=g.pts.length;
  assert.equal(p.length,g.length); assert.equal(p.cum.length,n);
  for(let i=0;i<n;i++){
    assert.equal(p.cum[i],g.cum[i]);
    assert.equal(p.xz[n+i],g.pts[i].x); assert.equal(p.xz[2*n+i],g.pts[i].z);
  }
  samples+=n;
}
assert.equal(bytes,t._projectionBytes);
let visits=0;
function check(plan) {
  const collect=borrow=>{
    const rows=[];
    ops.current(plan,j=>rows.push([j.key,j.vehicle.fleetId,j.driverId,j.walkStart,j.rollout,
      j.ready,j.departure,j.serviceEnd,j.parked,j.hasPrior,j.nextViaDepot,j.next?.key,
      j.next?.vehicle.fleetId,j.next?.rollout]),borrow);
    return rows;
  };
  const fresh=collect(false);
  assert.deepEqual(collect(true),fresh);
  assert.deepEqual(collect(true),fresh);
  visits+=fresh.length;
}
for(const when of [28800,28803.2,86399,86405,2*86400+64800,36000]) {
  ops.clock.value=when;
  for(const plan of ops.plans) check(plan);
}
const plan=ops.plans.find(p=>!p.rev&&p.line.name==='1路'), i=plan.table.indexOf(36000);
assert(i>=0);
const trip=ops.trip(plan,0,i);
ops.noteDeadheadTime(plan,trip.depot.id,120);
check(plan);
const spare=ops.reserveFor(trip,new Map());
if (spare) {
  ops.swapVehicle(trip,spare);
  for (const p of ops.plans.filter(p=>p.line===plan.line)) check(p);
  for (const k of [...ops.overrides.keys()]) ops.releaseOverride(k);
  check(plan);
}
console.log({site:site.name,steadyMisses:steady,bytes,samples,visits,swapped:!!spare});
