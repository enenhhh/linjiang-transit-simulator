import {pose} from './ops.js';
import {getApproachLanes,maxUsableLane} from '../lane_rules.js';
import {roadSweep,reservePath} from '../junction_paths.js';
import {slice,sweep,touches} from '../motion_zones.js';
import {busEnvelope,riderEnvelope} from '../bus_conflicts.js';
import {heightOverlap} from '../road_vehicle.js';
import {pointRuns,outsideRun} from '../trajectory_bounds.js';

// The same 10 m chords as tramBodyParts, parametrised by carriage centre.
// Every carriage follows this curve, at centre offsets -10, 0, +10 m.
// A gate may have several trains with different progress and clearance timers.
const cache=new WeakMap();
function carriageSweep(gate,t,r,step,pad){
  const probe={dir:t.dir,cross:t.cross,s:gate.s};
  return sweep(d=>{
    const p=pose(probe,d-5),q=pose(probe,d+5);
    return {x:(p.x+q.x)/2,z:(p.z+q.z)/2,h:Math.atan2(q.x-p.x,q.z-p.z)};
  },-r-12,r+12,10,2.56,step,pad);
}
function geometry(city,gate,t,r){
  let map=cache.get(city);
  if(!map)cache.set(city,map=new Map());
  const key=gate.node+':'+t.dir+':'+!!t.cross;
  if(map.has(key))return map.get(key);
  const rail=carriageSweep(gate,t,r,.75,.32);
  // The rail is immutable. Index consecutive boxes, not traffic or grants.
  const data={rail,runs:pointRuns({},rail,rail.length),thresholds:new Map(),approaches:new Map()};
  map.set(key,data);
  return data;
}
function lastTouch(rail,bodies,runs){
  if (!runs) {
    // Fallback for standalone callers that supplied only a raw rail array.
    for(let i=rail.length-1;i>=0;i--)
      for(const b of bodies)if(touches(rail[i],b))return rail[i].hi+12;
    return -Infinity;
  }
  // Visit blocks from the tail. Within the first intersecting block take
  // the LAST exact hit across all body parts, including a bent rear section.
  for(let k=runs.length-1;k>=0;k--){
    const block=runs[k], start=k ? runs[k-1].end : 0;
    let last=start-1;
    for(const box of bodies){
      if(outsideRun(block,box.x,box.z,block.rx+box.rx,block.rz+box.rz))continue;
      for(let i=block.end-1;i>last;i--)if(touches(rail[i],box)){last=i;break;}
      if(last===block.end-1)break;
    }
    if(last>=start)return rail[last].hi+12;
  }
  return -Infinity;
}
function crosswalk(city,node,e){
  const nd=city.nodes[node],sign=e.a===node?1:-1;
  const d=(city.nodeRadius(nd)-3)*sign;
  const p={x:nd.x+e.dir.x*d,z:nd.z+e.dir.z*d,h:Math.atan2(-e.dir.z,e.dir.x)};
  return [slice(p,p,city.edgeHalfWidth(e)*2+2,e.cls==="arterial"?5:e.cls==="secondary"?4:3,0,0,.4)];
}
function threshold(claim,edge,turn){
  const {data,city,node}=claim;
  if(!data)return Infinity;
  const {thresholds,rail,approaches}=data;
  // Real plans use a per-arm table. Keep the simple precomputed threshold
  // maps used by standalone geometry consumers as a valid input as well.
  if (!approaches) return thresholds.get(edge+':'+turn) ?? Infinity;
  let values=thresholds.get(edge);
  if (values && values[turn] !== undefined) return values[turn];
  const e=city.edges[edge];
  if(!e)return Infinity;
  if (!values) thresholds.set(edge,values=Object.create(null));
  let last=-Infinity;
  if(turn==='walk')last=lastTouch(rail,crosswalk(city,node,e),data.runs);
  else {
    const dir=e.b===node?1:-1;
    if(!approaches.has(edge))approaches.set(edge,getApproachLanes(city,e,dir));
    const ap=approaches.get(edge);
    let known=false;
    for(const lane of ap.lanes)for(const out of lane.exits){
      if(out.turn!==turn)continue;
      const a={e,dir,lane:lane.laneIdx,len:7.2,wid:2.3,decision:{edge:out.edge,dir:out.dirSign,tt:turn}};
      // Cover peak-hour bus lanes and rank-preserving paired turns.
      // A single displayed arrow must be safe for all its legal exits.
      const exits=new Set();
      for(const options of [{busOK:true},{busLanePeak:true},{}]){
        const max=maxUsableLane(e,dir,options),outer=maxUsableLane(out.edge,out.dirSign,options);
        if(a.lane>max)continue;
        if(turn==='straight')exits.add(Math.min(a.lane,outer));
        else if(turn==='uturn')exits.add(0);
        else {
          const right=turn==='right';
          exits.add(right?outer:0);
          const rank=ap.lanes.filter(l=>l.laneIdx<=max && l.turns.includes(turn) &&
            (right?l.laneIdx>a.lane:l.laneIdx<a.lane)).length;
          exits.add(right?Math.max(0,outer-rank):Math.min(rank,outer));
        }
      }
      for(const ol of exits){
        const path=reservePath(city,node,a,ol,false,2,true);
        if(!path.pts)return Infinity;
        last=Math.max(last,lastTouch(rail,roadSweep(path),data.runs));
      }
      known=true;
    }
    if(!known)last=Infinity;
  }
  values[turn]=last;
  return last;
}
export function holds(c,edge,turn) {
  return c.progress<=threshold(c,edge,turn);
}

// Opposite tracks may share an epoch only if every rigid section stays
// disjoint throughout both sweeps. Never assume a terminal crossover is free.
export function separateTracks(city,gate,a,b){
  if(a.dir===b.dir || a.cross || b.cross || !city.nodes[gate.node] || !city.turnCurve)return false;
  if(gate.separate==null){
    // Fixed rails have no lateral driver uncertainty. Use finer chords and
    // a full 0.50 m inter-track clearance, separately from the unchanged
    // public-road envelope (which also covers lane and turn variation).
    const x=carriageSweep(gate,a,gate.radius,.25,.25);
    const y=carriageSweep(gate,b,gate.radius,.25,.25);
    gate.separate=!x.some(p=>y.some(q=>touches(p,q)));
  }
  return gate.separate;
}
// A long vehicle may overhang a green car movement. Keep its independent
// yield check tied to the actual bus curve, without changing the public lamp.
export function railOccupied(lock,boxes) {
  if(!lock?.claims)return !!lock;
  for(const c of lock.claims.values()){
    if(!c.data)return true;
    const memo=c.data.longBodies??=new WeakMap();
    if(!memo.has(boxes))memo.set(boxes,lastTouch(c.data.rail,boxes,c.data.runs));
    if(c.progress<=memo.get(boxes))return true;
  }
  return false;
}
export function restriction(lock,edge,turn,watch=false){
  if(!lock?.claims)return lock;
  let active=null;
  for(const c of lock.claims.values()){
    const end=threshold(c,edge,turn);
    if(c.progress>end)continue;
    // Only the signal controller registers wake-ups. Reading a lamp cannot
    // affect future arbitration. The next change is a position, not an ETA.
    if(watch && end<c.nextRelease)c.nextRelease=end;
    if(!active||c.age>active.age)active=c;
  }
  return active;
}

// These estimates schedule an interruption only. Actual release always
// tests the carriage position; a stopped train never clears by prediction.
export function railApproach(city,gate,t){
  const key=t.dir>0?'forward':'backward';
  let plan=gate[key];
  if(!plan || plan.cross!==t.cross){
    const data=city.nodes[gate.node] && city.turnCurve?geometry(city,gate,t,gate.radius):null;
    plan=gate[key]={node:gate.node,city,data,cross:t.cross};
  }
  return plan;
}
export function releaseTime(plan,gate,q,edge,turn,prepare){
  const marker=threshold(plan,edge,turn);
  if(marker===-Infinity)return 0;
  const t=q.train, v=gate.speed, braking=Math.min(t.v,1.17*prepare);
  const run=Math.min(Math.max(0,q.gap-.65),prepare*(t.v-braking*.5));
  const remaining=(gate.s-t.s)*t.dir+Math.min(marker,gate.radius+24)-run;
  const startup=Math.max(0,v-(t.v-braking))**2/(2*1.17*v);
  return prepare+Math.max(0,remaining)/v+startup+1;
}
export function hasConflict(plan,edge,turn){
  return threshold(plan,edge,turn)!==-Infinity;
}

// A short, non-renewable opportunity for the head already rolling into a
// conflicting green. This is NOT a permit and never delays the stop target.
export function approachGrace(traffic,gate,q){
  const road=gate.road, city=traffic.city;
  if(!road || road.greenEnd<=road.now || !city.turnCurve)return 0;
  const c=railApproach(city,gate,q.train);
  let grace=0;
  function consider(edge,turn,d,v){
    if(v<1 || d<0 || d>Math.min(30,3*v) || road.info.groups.get(edge)!==road.group)return;
    const eta=d/v;
    if(eta<road.greenEnd-road.now && hasConflict(c,edge,turn))grace=Math.max(grace,eta+.4);
  }
  if(traffic.buses)for(const b of traffic.buses){
    const l=b._nl;if(l?.node===gate.node)consider(l.edge,l.tt,l.d,b.v);
  }
  if(traffic.cars)for(const a of traffic.cars){
    const d=a.decision;
    if(a.mode==='lane' && d?.node===gate.node)consider(a.e.id,d.tt,city.usableLength(a.e)-a.s-a.len*.5-.3,a.v);
  }
  return Math.min(grace,road.greenEnd-road.now);
}
export function renew(lock,t,city,gate,r,time){
  const claims=lock.claims??=new Map();
  let c=claims.get(t);
  if(!c||c.dir!==t.dir||c.cross!==t.cross){
    const data=city.nodes[gate.node]&&city.turnCurve?geometry(city,gate,t,r):null;
    c={city,data,node:gate.node,since:time,dir:t.dir,cross:t.cross};
    claims.set(t,c);
  }
  c.at=time;c.age=time-c.since;c.progress=(t.s-gate.s)*t.dir;
  // The batch epoch belongs to the gate, not the last train in the loop.
  lock.since??=time;lock.age=time-lock.since;lock.at=time;
  return c;
}
// The road hash belongs to the previous integration step. Check live poses,
// including exit overhangs, and the remaining paths of committed actors.
function onRail(c,a) {
  if(!c.data || !Number.isFinite(a.x+a.z+a.h) || !a.len || !a.wid)return false;
  // Reuse one scratch rectangle for the synchronous test (slice(a,a,...)).
  // Do not cache the result or retain the live actor.
  const box=c.scratch??={};
  const sn=box.sn=Math.sin(a.h),cs=box.cs=Math.cos(a.h);
  const l=box.l=a.len*.5+.15,w=box.w=a.wid*.5+.15;
  box.x=a.x;box.z=a.z;
  box.rx=Math.abs(sn)*l+Math.abs(cs)*w;box.rz=Math.abs(cs)*l+Math.abs(sn)*w;
  const {rail,runs}=c.data;
  if (!runs) return c.progress<=lastTouch(rail,[box]);
  for(let k=runs.length-1;k>=0;k--){
    const run=runs[k];
    if(rail[run.end-1].hi+12<c.progress)break;
    if(outsideRun(run,box.x,box.z,run.rx+box.rx,run.rz+box.rz))continue;
    const start=k ? runs[k-1].end : 0;
    for(let i=run.end-1;i>=start && rail[i].hi+12>=c.progress;i--)
      if(touches(rail[i],box))return true;
  }
  return false;
}
function acrossTracks(c,boxes) {
  return !boxes || !c.data || c.progress<=lastTouch(c.data.rail,boxes,c.data.runs);
}
function busInCrossing(traffic,c,b){
  const g=b.geo,lines=g?.lines;
  if(!lines?.length)return b.roadNode===c.node;
  // _nl can already name the next node while the body is still in this one.
  const half=b.len*.5,back=b.s-half;
  let i=0,end=lines.length;
  while(i<end){const mid=(i+end)>>>1;if(lines[mid].sExit<back)i=mid+1;else end=mid;}
  const conflict=L=>L.node===c.node && (holds(c,L.edge,L.tt) || !traffic._busXZ ||
    acrossTracks(c,busEnvelope(traffic,b,L).boxes));
  for(;i<lines.length&&lines[i].s<b.s+half+.3;i++)if(conflict(lines[i]))return true;
  const closing=lines.at(-1);
  return g.loop && closing.closing && back<0 && conflict(closing);
}
export function clearing(traffic,c,bounds=null){
  const {node,city}=c,nd=city.nodes[node];
  if(!nd)return false;
  if(traffic.cwOcc?.size)for(const edge of nd.edges)
    if(traffic.cwOcc.get(node+':'+edge)>0&&holds(c,edge,'walk')){
      // Platform accesses have their own fixed, physical tramPedStopGap.
      if(city.tramPedAccess?.some(p=>p.node===node&&p.edge===edge))continue;
      return '行人过街';
    }
  const occ=traffic.junctionOcc?.get(node);
  if(occ)for(const a of occ){
    if(a.mode==='turn' && holds(c,a.e?.id,a.decision?.tt))return '路口清空';
  }
  const reach=(city.nodeRadius?.(nd)??nd.surfaceRadius??0)+45;
  const near=a=>!(Math.abs(a.x-nd.x)>reach || Math.abs(a.z-nd.z)>reach) && heightOverlap(nd,a);
  for(let group=0;group<2;group++){
    const list=group===0?traffic.cars:traffic.bikes;
    if(!list || bounds && outsideRun(bounds[group],nd.x,nd.z,reach,reach))continue;
    for(const a of list){
      if(!near(a))continue;
      const e=a.e,d=a.decision;
      const inside=a.mode==='turn' ? a.jn===node : e && (a.dir===1?e.b:e.a)===node &&
        city.usableLength(e)-a.s<a.len*.5+.3;
      if(inside && (!e || !d || holds(c,e.id,d.tt) || (a.bike &&
          (!traffic._previewBike || acrossTracks(c,riderEnvelope(traffic,a))))))return '路口清空';
      if(onRail(c,a))return '轨道占用';
    }
  }
  if(traffic.buses && !(bounds && outsideRun(bounds[2],nd.x,nd.z,reach,reach)))for(const b of traffic.buses){
    if(near(b) && (onRail(c,b) || (!b._yard && busInCrossing(traffic,c,b))))return '路口清空';
  }
  const player=traffic.player;
  if(player && !player.noHash && !player.ped && near(player) &&
      (player.bodyParts||[player]).some(a=>onRail(c,a)))return '轨道占用';
  for(const a of traffic.extraObstacles||[])if(!a.tram && near(a) && onRail(c,a))return '轨道占用';
  return false;
}
