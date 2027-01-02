// Run with --baseline against the unmodified traffic engine to report the original failure modes.
import assert from 'node:assert/strict';
import { trafficCity, trafficOptions, freshTraffic } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { tuneCarDriver } from '../src/road_driver.js';
import { obbOverlap } from '../src/physics.js';

const baseline = process.argv.includes('--baseline');
const city = trafficCity(), dt = 1 / 60;
const east = { node:14344, from:16250, route:[18960] };
const single = { node:14320, from:16212, route:[18503] }; // One ramp, no straight continuation.
const hsr = { node:14620, from:16445, route:Array.from({length:10}, (_,i)=>17196+i) };
const end = leg => leg.dirSign > 0 ? city.edges[leg.edge].b : city.edges[leg.edge].a;
function itinerary(at, previous, ids) {
  return ids.map(id => {
    const e = city.edges[id], dirSign = e.a === at ? 1 : -1;
    assert(e.a === at || e.b === at);
    assert(city.canTraverse(e, dirSign) && city.canTurn(at, previous, e));
    at = dirSign > 0 ? e.b : e.a; previous = e;
    return {edge:id, dirSign};
  });
}
function car(t, id, e, dir, lane, s, v, route, laneStyle=5) {
  const a = {id,e,dir,lane,lanePos:lane,s,v,route,vf:1,len:4.7,wid:1.82,type:'car',kind:'sedan',
    mode:'lane',latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:0,roll:0,
    P:{v0:1,T:1.5,s0:2,a:1.6,b:2,p:.3,th:.3,cool:10,honk:3.5,yellow:'smart',jUp:2,jDn:2.5}};
  t._drivers.take(a,'auto',{pace:5,lane:laneStyle,horn:4});
  tuneCarDriver(a); t._decide(a); t._place(a); t.cars.push(a);
  return a;
}

async function replay(site, lane, {block=0, upstream=[], speed=20, distance, laneStyle=5, rainTruck=false}={}) {
  const Traffic = await freshTraffic(), signals = new SignalSystem(city);
  const t = new Traffic(null,city,signals,{...trafficOptions(201),trafficRadius:800});
  const {node,from,route} = site, e = city.edges[from], dir = e.b === node ? 1 : -1;
  const ctx = {player:{...city.nodes[node],ped:true,noHash:true},timeOfDay:12,
    weather:rainTruck ? 'rain' : 'clear',grip:rainTruck ? .7 : 1};
  const first = city.edges[upstream[0] ?? from];
  const next = city.edges[upstream[1] ?? from];
  const startDir = !upstream.length ? dir : (first.b === next.a || first.b === next.b ? 1 : -1);
  const legs = itinerary(startDir>0 ? first.b : first.a,first,[...upstream.slice(1),...(upstream.length?[from]:[]),...route]);
  const start = distance == null ? 10 : city.usableLength(first) - distance;
  const dest = end(legs.at(-1)), a = car(t,1,first,startDir,lane,start,speed,legs,laneStyle);
  if (distance != null) a.lcCd = 3; // A freshly generated vehicle has an ordinary cooldown.
  if (rainTruck) {
    Object.assign(a,{kind:'truck',len:7.2,wid:2.3});
    t._place(a);
  }
  const outer = e.lanes-1;
  // A stopped queue in the target lane, with real vehicles, normal following and gap checks.
  const blockers = [];
  if (block) for (let s=10;s<city.usableLength(e)-3;s+=14) {
    const b = car(t,2+blockers.length,e,dir,outer,s,0,itinerary(node,e,route));
    b.hire = true; b.hireStop = {edge:from,dir,s,lane:outer}; blockers.push(b);
  }
  t.hireCount = blockers.length; // Account for the stationary fleet in the ambient population cap.
  let entry, exited, overlap=0, minAccel=0, maxLaneStep=0, wrongNose=false, movedBeforeRelease=false;
  let firstChange, stopped=0;
  for (let i=0;i<60*60;i++) {
    if (i===block*60) for (const b of blockers) b.hireStop=null;
    const oldV=a.v, oldLane=a.lanePos;
    signals.update(dt); t.update(dt,ctx);
    assert(t.cars.includes(a),'the vehicle disappeared before reaching the fork');
    for(const b of blockers) if(obbOverlap(a,b)) overlap++;
    if (!entry) {
      minAccel=Math.min(minAccel,(a.v-oldV)/dt);
      maxLaneStep=Math.max(maxLaneStep,Math.abs(a.lanePos-oldLane));
      if (a.lanePos!==oldLane) {
        firstChange ??= a.e.id;
        if (!baseline) assert(a.v>=.25 && Math.abs((a.lc?.target ?? a.lanePos)-oldLane)<=1,'sideways at rest or skipping lanes');
      }
      if (a.v<.03) stopped++;
      if (a.e===e && a.s+a.len/2>=city.usableLength(e) && a.decision?.edge.ramp &&
          (a.lanePos!==outer || a.lc)) wrongNose=true;
      if (i<block*60 && a.lanePos>lane) movedBeforeRelease=true;
      if (a.mode==='turn' && a.jn===node) {
        entry={at:t.time,edge:a.decision.edge.id,lane:a.lane,position:a.lanePos,
          target:end(a.route.at(-1)),speed:a.v,legal:t._laneOK(a,a.decision.tt)};
        if (!baseline) assert.deepEqual(a.route,itinerary(node,e,a.route.map(l=>l.edge)));
      }
    }
    if(entry && a.mode==='lane' && a.e!==e) { exited=a.e.id; break; }
  }
  const report={node,lane,block,upstream:upstream.length,distance,laneStyle,kind:a.kind,weather:ctx.weather,dest,firstChange,entry,exited,
    minAccel,maxLaneStep,wrongNose,overlap,movedBeforeRelease,stopped:stopped*dt};
  console.log(JSON.stringify(report));
  if (baseline) return report;
  assert(entry && exited===entry.edge,'must finish the connector');
  assert.equal(entry.target,dest,'lost destination');
  assert(entry.legal && !wrongNose,'entry before alignment');
  assert.equal(overlap,0);
  assert(maxLaneStep<.06,'lateral snap');
  assert(minAccel >= (distance == null ? -3.501 : -5.001),'unexpected emergency stop');
  if (upstream.length) assert(firstChange!=null && upstream.includes(firstChange),'preparation started too late');
  if (block) assert(!movedBeforeRelease,'crossed into an occupied lane');
  if (block && site===hsr) {
    assert.equal(exited,16444,'take the through road rather than wait for a blocked exit');
    assert(entry.at < block);
  } else {
    assert.equal(exited,route[0]); assert.equal(entry.lane,outer); assert.equal(entry.position,outer);
    if (block) assert(stopped>0 && entry.at>block,'must stop, then resume when safe');
  }
  return report;
}
for(const site of [east,hsr]) for(let lane=0;lane<city.edges[site.from].lanes;lane++) await replay(site,lane);
await replay(single,0);
await replay(single,2,{block:14});
await replay(east,0,{upstream:[16237,16238,16249],speed:27});
await replay(east,2,{block:14});
await replay(hsr,1,{block:20});
// The ambient producer can start just 35 m before the connector, at 10 m/s.
for (const laneStyle of [1,5,10]) await replay(east,0,{distance:35.01,speed:10,laneStyle});
await replay(single,0,{distance:40,speed:10,laneStyle:1});
await replay(east,2,{distance:35.01,speed:10,laneStyle:1,block:14});
await replay(east,0,{distance:35.01,speed:10,laneStyle:1,rainTruck:true});

// Check the retry clock with a temporary closure immediately beyond the
// through road. Only this trial sees the closure; the graph is not mutated.
if (!baseline) {
  const {prepareMotorwayEntry} = await import('../src/motorway_entry.js');
  let closed=true, visits=0;
  const local=Object.create(city);
  local.canTurn=(node,prev,next)=>{
    if (node===14619 && prev.id===16444 && next.id===16443) {
      visits++;
      if (closed) return false;
    }
    return city.canTurn(node,prev,next);
  };
  const Traffic=await freshTraffic(), t=new Traffic(null,local,new SignalSystem(local),trafficOptions(201));
  const e=city.edges[hsr.from], U=city.usableLength(e);
  const original=itinerary(hsr.node,e,hsr.route), a=car(t,1,e,-1,0,U-35.01,10,original);
  for (let i=0;i<180;i++) {
    t.time=i*dt;
    prepareMotorwayEntry(t,a,U,dt);
    assert.equal(a.route,original,'failed search discarded the trip');
  }
  assert.equal(visits,1,'unreachable detour searched again before retry deadline');
  closed=false; t.time=3;
  prepareMotorwayEntry(t,a,U,dt);
  assert.equal(a.decision.edge.id,16444);
  assert.equal(end(a.route.at(-1)),4408);
  assert.deepEqual(a.route,itinerary(hsr.node,e,a.route.map(l=>l.edge)));
  console.log(JSON.stringify({retryAt:t.time,visits,destination:4408,legs:a.route.length}));
}
