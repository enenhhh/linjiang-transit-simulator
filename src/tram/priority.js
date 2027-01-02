import {pose} from './ops.js';
import {getApproachLanes,maxUsableLane} from '../lane_rules.js';
import {roadSweep,reservePath} from '../junction_paths.js';
import {slice,sweep,touches} from '../motion_zones.js';

// The same 10 m chords as tramBodyParts, parametrised by carriage centre.
// Every carriage follows this curve, at centre offsets -10, 0, +10 m.
// A gate may have several trains with different progress and clearance timers.
const cache=new WeakMap();
function geometry(city,gate,t,r){
  let map=cache.get(city);
  if(!map)cache.set(city,map=new Map());
  const key=gate.node+':'+t.dir+':'+!!t.cross;
  if(map.has(key))return map.get(key);
  const probe={dir:t.dir,cross:t.cross,s:gate.s};
  const rail=sweep(d=>{
    const p=pose(probe,d-5),q=pose(probe,d+5);
    return {x:(p.x+q.x)/2,z:(p.z+q.z)/2,h:Math.atan2(q.x-p.x,q.z-p.z)};
  },-r-12,r+12,10,2.56,.75,.32);
  const data={rail,thresholds:new Map(),approaches:new Map()};
  map.set(key,data);
  return data;
}
function lastTouch(rail,bodies){
  for(let i=rail.length-1;i>=0;i--)
    for(const b of bodies)if(touches(rail[i],b))return rail[i].hi+10+2;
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
  const {thresholds,rail,approaches}=data,key=edge+':'+turn;
  if(thresholds.has(key))return thresholds.get(key);
  const e=city.edges[edge];
  if(!e)return Infinity;
  let last=-Infinity;
  if(turn==='walk')last=lastTouch(rail,crosswalk(city,node,e));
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
        last=Math.max(last,lastTouch(rail,roadSweep(path)));
      }
      known=true;
    }
    if(!known)return Infinity;
  }
  thresholds.set(key,last);
  return last;
}
export function holds(c,edge,turn) {
  return c.progress<=threshold(c,edge,turn);
}
// A long vehicle may overhang a green car movement. Keep its independent
// yield check tied to the actual bus curve, without changing the public lamp.
export function railOccupied(lock,boxes) {
  if(!lock?.claims)return !!lock;
  for(const c of lock.claims.values()){
    if(!c.data)return true;
    const memo=c.data.longBodies??=new WeakMap();
    if(!memo.has(boxes))memo.set(boxes,lastTouch(c.data.rail,boxes));
    if(c.progress<=memo.get(boxes))return true;
  }
  return false;
}
export function restriction(lock,edge,turn){
  if(!lock?.claims)return lock;
  let active=null;
  for(const c of lock.claims.values())if(holds(c,edge,turn)&&(!active||c.age>active.age))active=c;
  return active;
}
export function renew(lock,t,city,gate,r,time,signals=null){
  const claims=lock.claims??=new Map();
  let c=claims.get(t);
  if(!c||c.dir!==t.dir||c.cross!==t.cross){
    const data=city.nodes[gate.node]&&city.turnCurve?geometry(city,gate,t,r):null;
    c={city,data,node:gate.node,since:time,dir:t.dir,cross:t.cross};
    c.roadYellow=signals?.tramClaimYellow?.(gate.node,lock,c);
    claims.set(t,c);
  }
  c.at=time;c.age=time-c.since;c.progress=(t.s-gate.s)*t.dir;
  lock.age=c.age;lock.at=time;
  return c;
}
export function clearing(traffic,c){
  if(!c.data)return false;
  const node=c.node;
  if(traffic.cwOcc?.size)for(const edge of c.city.nodes[node].edges)
    if(traffic.cwOcc.get(node+':'+edge)>0&&holds(c,edge,'walk')){
      // Platform accesses already have an exact stop target in tramPedStopGap.
      // Do not replace it with a moving target at the edge of the node.
      if(c.city.tramPedAccess?.some(p=>p.node===node&&p.edge===edge))continue;
      return '行人过街';
    }
  const occ=traffic.junctionOcc?.get(node);
  if(occ)for(const a of occ){
    if(a.mode==='turn' && holds(c,a.e.id,a.decision?.tt))return '路口清空';
  }
  return false;
}
