// Road-only AB/BA. Use two independent source trees with the SAME map plan.
// node tests/perf-p4-pair.mjs OLD_SOURCE OLD.html NEW_OUTPUT.json
// No renderer, passenger adapter or rail: these are not game frames or FPS.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
globalThis.window={ontouchstart:null,devicePixelRatio:2.83,matchMedia:q=>({matches:q.includes("coarse")})};
const fixedPlan={warmFrames:150,normalFrames:0,catchupFrames:0};
const stats=values=>{const a=values.slice().sort((x,y)=>x-y),q=p=>a[Math.ceil(a.length*p)-1];return {n:a.length,mean:a.reduce((v,x)=>v+x,0)/a.length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),over100:a.filter(x=>x>100).length};};

const [old,html,out]=process.argv.slice(2);
assert(old && html && out && !existsSync(out),'Usage: OLD_SOURCE OLD.html NEW_OUTPUT.json (must not exist)');
const before=pathToFileURL(resolve(old,'src')+'/'), after=new URL('../src/',import.meta.url);
assert.notEqual(before.href,after.href,'use distinct module instances');
const source=readFileSync(html,'utf8'), at=source.indexOf('{"seed":20261029,"routes":');
const end=source.indexOf("')",at);
assert(at>0 && end>at,'missing inlined map plan');
const sha=b=>createHash('sha256').update(b).digest('hex');
const seed=7331, origin={x:2896,z:3155}, dt=1/60;
const settings={driverSeed:seed,trafficDensity:1,passengerRate:1,timeScale:4,timeMode:'fixed',timeOfDay:8,
  viewScale:.75,quality:'medium',maxBuses:36,adaptiveSignals:false};
async function init(root){
  let state=seed;
  const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  Math.random=rand;
  const [{buildCitySteps},{Traffic,rnd},{SignalSystem}]=await Promise.all(
    ['city','traffic','signals'].map(f=>import(new URL(f+'.js',root))));
  state=seed;
  const gen=buildCitySteps(20261029,false,{plan:JSON.parse(source.slice(at,end))});
  let city; do {city=gen.next();} while(!city.done);
  const c=city.value,l=c.lines.find(x=>x.name==='社区7');
  let nearest=Infinity,point;
  for(const p of c.routeGeometry(l,false).points){
    const d=Math.hypot(p.x-origin.x,p.z-origin.z);
    if(d<nearest){nearest=d;point=p;}
  }
  const depots=await import(new URL('bus_depot_ops.js',root)), V=await import(new URL('vehicles.js',root));
  const timers=[],snapshots=[],routeCalls=[];
  const original=c.routeGeometry;
  let calls=0,points=0;
  c.routeGeometry=function(v,...args){
    const r=original.call(this,v,...args);
    if(v.id==null&&!v.stops?.length){calls++;points+=r.points.length;}
    return r;
  };
  for(let i=0;i<3;i++){
    const start=performance.now();const ops=new depots.BusDepotOperations(c,c.busDepots||c.depots||[],V,4);timers.push(performance.now()-start);routeCalls.push({calls,points});calls=points=0;
    ops.clock.value=28800;const trips=[];
    for(const p of ops.plans)ops.current(p,tr=>trips.push([tr.key,tr.vehicle.fleetId,tr.driverId,tr.departure,tr.rollout,tr.ready,tr.serviceEnd,tr.parked,tr.hasPrior,tr.next?.key]),true);
    snapshots.push({trips,plans:ops.plans.map(p=>[p.key,p.turnLength,p.run,p.table,p.next&&[...p.next].map(([i,q])=>[i,q.plan.key,q.index]),p.prior&&[...p.prior].map(([i,q])=>[i,q.plan.key,q.index])])});
    if(i===0){
      // A live clock/override/map mutation may not affect another history/game instance.
      ops.clock.value+=1000;ops.overrides.set('test',{});ops.plans[0].outBySite.clear();
    }
    if(i===1)c.finalizeRoadGeometry();
  }
  const begin=performance.now();const t=new Traffic(null,c,new SignalSystem(c,seed),{...settings});timers.push(performance.now()-begin);routeCalls.push({calls,points});
  c.routeGeometry=original;
  t._constructorCheck={timers,snapshots,routeCalls};
  t.playerRoute={lineId:l.id,rev:false}; t.mobileFactor=.8;
  const ctx={player:{...origin,y:point.y||0,h:point.h,speed:0,len:10.5,wid:2.55},
    timeOfDay:8,weather:'clear',grip:1,depotBoarding:true};
  return {t,ctx,rand,state:()=>state,rnd,build:{traffic:sha(readFileSync(new URL('traffic.js',root))),
    policy:sha(readFileSync(new URL('driver_policy.js',root))),spawnSeed:t.spawnSeed,driverSeed:t.driverSeed}};
}
const groups=['cars','bikes','buses','peds'];
const fields=['id','kind','dir','mode','x','y','z','s','ts','h','pitch','v','acc','lane','lanePos','laneStep',
  'laneOffset','_steer','roadEdge','roadNode','_plGap','_plV','_squeeze','_yTo','_yToT','_rcNode','_rcBlocked',
  'state','opsPhase','stopIdx','doorT','_hardStop','_queueHold','_ranRed','_lastLine','_lineGap','_pendingDT'];
function check(a,b,tick){
  assert.equal(a.state(),b.state());
  const A=a.t,B=b.t;
  assert.equal(A._frame,tick);assert.equal(B._frame,tick);
  assert.equal(A.time,B.time);assert.equal(A._nid,B._nid);
  assert.deepEqual(A.stats,B.stats);assert.equal(A.signals.time,B.signals.time);
  assert.equal(A._ops?.clock.value,B._ops?.clock.value);
  for(const group of groups){
    const x=A[group],y=B[group];assert.equal(x.length,y.length);
    for(let i=0;i<x.length;i++){
      const u=x[i],v=y[i];
      // blockedBy is a fresh, sorted array in each world, not an actor ID.
      // Compare contents including order; primitives still use Object.is.
      for(const k of fields) if(!Object.is(u[k],v[k])) {
        assert.deepStrictEqual(u[k],v[k],`tick ${tick} ${group}[${i}].${k}`);
      }
      assert.equal(u.e?.id,v.e?.id);assert.equal(u.opsTrip?.key,v.opsTrip?.key);
      assert.equal(u.decision?.node,v.decision?.node);assert.equal(u.decision?.edge?.id,v.decision?.edge?.id);
      assert.equal(u.decision?.tt,v.decision?.tt);assert.equal(u._pyObj?.ref?.id,v._pyObj?.ref?.id);
      assert.equal(u.decision?.borrowOuter??null,v.decision?.borrowOuter??null);assert.equal(u._busLaneDrain?.id,v._busLaneDrain?.id);assert.equal(u.decision?.runRed,v.decision?.runRed);assert.equal(u.decision?.yellowGo,v.decision?.yellowGo);
    }
  }
  if(tick%60===0){
    assert.deepEqual([...A.roadControl._nodes.keys()],[...B.roadControl._nodes.keys()]);
    for(const id of A.roadControl._nodes.keys()) assert.deepEqual(A.roadControl.snapshot(id),B.roadControl.snapshot(id));
  }
}
function run(m,n){
  Math.random=m.rand;
  const {t,ctx}=m;
  const start=performance.now();
  for(let j=0;j<n;j++){t.signals.update(dt);t.update(dt,ctx);}
  return performance.now()-start;
}
function summary(rows){
  const diff=rows.map(r=>r.B-r.A).sort((a,b)=>a-b);
  return {A:stats(rows.map(r=>r.A)),B:stats(rows.map(r=>r.B)),
    medianDeltaMs:diff[Math.ceil(diff.length/2)-1],faster:diff.filter(x=>x<0).length};
}
// Optional diagnostics run AFTER the entire timed replay and RNG comparison.
// Reuse the two existing cities. Both probes read the very same index and
// live refs, not just two independent scenes with equal vehicle counts.
async function audit(a,b){
  const {busDirections}=await import('../src/bus_directions.js');
  const {followLook}=await import('../src/road_driver.js');
  const t=b.t,base=a.t.probe,current=t.probe;
  const pairs=[],scratchA={},scratchB={};let probes=0,hits=0,near=0;
  for(let i=0;i<16;i++){
    const args=[];
    for(const list of [t.cars,t.bikes,t.buses])for(const v of list){
      const bus=list===t.buses;
      const h=bus?v.h+(v._yawOff||0):v.h;
      const look=bus?followLook(v.v,v.P):v.mode==='turn'?Math.max(20,v.v*3):
        v.driver?followLook(v.v,v.P):Math.max(35,v.v*4.5);
      const q=[v,v.x,v.z,h,look,v.wid,v.len,0,false,null];
      const x=base.call(t,...q,scratchA),y=current.call(t,...q,scratchB);
      assert.equal(x.obj,y.obj);assert.equal(x.gap,y.gap);assert.equal(x.v,y.v);
      probes++;if(y.obj)hits++;if(look<=88)near++;args.push(q);
    }
    const measure=fn=>{
      let sum=0;const start=performance.now(),out={};
      for(let j=0;j<36;j++)for(const q of args){
        const v=fn.call(t,...q,out);if(v.obj)sum+=v.gap+v.v;
      }
      return {ms:performance.now()-start,sum};
    };
    const [x,y]=i%2?[measure(base),measure(current)]:[measure(current),measure(base)].reverse();
    assert.equal(x.sum,y.sum);if(i>=4)pairs.push({A:x.ms,B:y.ms,tick:t._frame,calls:36*args.length});
    if(i<15)run(b,1);
  }
  let directions=0,points=0,stops=0;
  assert.equal(a.t.city.lines.length,t.city.lines.length);
  for(const line of t.city.lines)for(const rev of busDirections(line)){
    const old=a.t.city.routeGeometry(a.t.city.lines[line.id],rev),next=t.city.routeGeometry(line,rev);
    assert.deepEqual(next,old,line.name+' '+rev);
    const x=a.t._makeRouteGeo(old,line.loop),y=t._makeRouteGeo(next,line.loop);
    assert.deepEqual(y.cum,x.cum);assert.deepEqual(y.lines,x.lines);
    assert.deepEqual(y.rampSeamSegments,x.rampSeamSegments);
    directions++;points+=next.points.length;stops+=next.stopAt.length;
  }
  return {method:'Post-run primary look distances on shared snapshots (no bend exception); scalar probe timing only. All scheduled route samples compared separately.',
    directions,points,stops,probes,hits,near,probeTiming:summary(pairs),pairs};
}
const save=Math.random;
try{
  const a=await init(before),b=await init(after);
  assert.deepEqual(a.t._constructorCheck.snapshots,b.t._constructorCheck.snapshots);
  for(const p of a.t._constructorCheck.snapshots)assert.deepEqual(p,a.t._constructorCheck.snapshots[0]);
  const constructors={A:a.t._constructorCheck.timers,B:b.t._constructorCheck.timers,calls:{A:a.t._constructorCheck.routeCalls,B:b.t._constructorCheck.routeCalls}};
  assert.equal(constructors.calls.A[0].calls,constructors.calls.A[1].calls);
  assert.equal(constructors.calls.B[0].calls,constructors.calls.B[2].calls);
  assert.equal(constructors.calls.B[1].calls,constructors.calls.B[3].calls);
  assert(constructors.calls.B[1].calls<constructors.calls.B[0].calls,'repeat constructor must actually avoid road geometry work');
  console.log('constructor count & time',JSON.stringify(constructors));
  assert.equal(a.build.spawnSeed,b.build.spawnSeed);assert.equal(a.build.driverSeed,b.build.driverSeed);
  // Optional isolated boot check. Both worlds share the same start time.
  // Only B prepares routes. The clocks, RNG streams, fleet and ordered caches
  // must be untouched until step 1. Default benchmarks remain unchanged.
  let preload;
  if(process.argv.includes('--opening')){
    a.t._ops.clock.value=b.t._ops.clock.value=8*3600;
    const prep=m=>{const start=performance.now();let slices=0;for(const _ of m.t.openingRoutes(origin))slices++;return {ms:performance.now()-start,slices,roads:m.t._openingRoads.size,lines:m.t.geoCache.size}};
    preload={A:prep(a),B:prep(b)};
    assert(preload.A.roads>0&&preload.B.roads>0);
    assert.equal(a.state(),b.state());assert.equal(a.t._ops.clock.value,b.t._ops.clock.value);
    assert.equal(b.t.buses.length,0);assert(!b.t._dispInit);assert(!b.t._opsRoadCache?.size);
  }
  const {warmFrames,normalFrames,catchupFrames}=fixedPlan;
  const rows=[];let tick=0,opening;
  for(let i=-warmFrames;i<normalFrames+catchupFrames;i++){
    const n=i>=0 && i<normalFrames ? 2 : 6;
    let A,B;
    if(i%2){B=run(b,n);A=run(a,n);}else{A=run(a,n);B=run(b,n);}
    tick+=n; check(a,b,tick); // outside both timers, including the entire warm-up
    if(i===-warmFrames){
      opening={tick,A,B,n,first:i%2?'B':'A',preload};
      if(preload){
        assert(!b.t._openingRoads);
        assert.deepEqual([...a.t._opsRoadCache.keys()],[...b.t._opsRoadCache.keys()]);
      }
    }
    rows.push({tick,A,B,n,first:i%2?'B':'A',counts:groups.map(k=>a.t[k].length)});
  }
  const nextRoad=Array.from({length:8},a.rnd);assert.deepEqual(nextRoad,Array.from({length:8},b.rnd));
  const report={scope:'road only, serial alternating wall milliseconds',settings,origin,node:process.version,
    plan:sha(source.slice(at,end)),A:a.build,B:b.build,checked:rows.length,tick,nextRoad,
    opening,constructors,warm:summary(rows),first7:summary(rows.slice(0,7)),remaining:summary(rows.slice(7)),end:rows.at(-1).counts};
  if(process.argv.includes('--audit')){
    report.A.city=sha(readFileSync(new URL('city.js',before)));
    report.B.city=sha(readFileSync(new URL('city.js',after)));
    report.audit=await audit(a,b);
  }
  writeFileSync(out,JSON.stringify({...report,rows},null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report));
}finally{Math.random=save;}
