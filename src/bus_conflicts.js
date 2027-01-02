import {sweep,slice,intersections,touches,eta} from './motion_zones.js';
import {heightOverlap} from './road_vehicle.js';

export function busEnvelope(T,b,L) {
  const prev=b._sweepPath;
  if(prev?.L===L && prev.geo===b.geo && prev.step===b.laneStep && prev.jc===b._jc &&
     prev.off===b.laneOffset && prev.yaw===b._yawOff && prev.meet===b._meetOffset &&
     prev.len===b.len && prev.wid===b.wid && prev.artic===b.artic)return prev;
  const at=d=>T._busXZ(b,L.s+d,true);
  const start=-b.len*.5-2,end=L.sExit-L.s+b.len*.5+2;
  const pad=.24+Math.abs((b.laneOffset||0)-(b.laneStep||0))+
    b.len*.5*Math.abs(Math.sin(b._yawOff||0));
  const boxes=sweep(d=>{
    const p=at(d),q=at(d-(b._bodyHeight?b._rearArm:b.artic&&!b._jc?1.5:b.len*.5)),
      r=at(d+(b._frontArm??(b.artic&&!b._jc?5:b.len*.2)));
    p.h=Math.atan2(r.x-q.x,r.z-q.z);return p;
  },start,end,b.len,b.wid,.8,pad);
  if(b.artic){
    const rear=sweep(d=>{
      const q=at(d-8.2),r=at(d-2.2),p=at(d-5.2);
      p.h=Math.atan2(r.x-q.x,r.z-q.z);return p;
    },start,end,10,b.wid,.8,pad+.35);
    boxes.push(...rear);
  }
  return b._sweepPath={L,geo:b.geo,step:b.laneStep,jc:b._jc,off:b.laneOffset,yaw:b._yawOff,
    meet:b._meetOffset,len:b.len,wid:b.wid,artic:b.artic,boxes,pairs:new WeakMap()};
}
export function sideRisk(T,b,L,o) {
  // A missing connector is not evidence that a stationary body is clear.
  if (!b.geo || !Number.isFinite(L.s) || !(L.sExit > L.s) || !(b.len > 0 && b.wid > 0)) return true;
  const obs=slice(o,o,o.len||5,o.wid||2,0,0,.4);
  return busEnvelope(T,b,L).boxes.some(box=>touches(box,obs));
}
export function riderEnvelope(T,a){
  const last=a._riderSweep;
  if(last?.dc===a.decision && last.mode===a.mode && last.lane===a.lane &&
     Math.abs(a.latExtra-last.lat)<.1 && last.slot===a.slot)return last.boxes;
  const track=a.mode==='turn'?a:T._previewBike(a);
  if(!track)return null;
  const end=track.cum.at(-1)+a.len+2;
  const boxes=sweep(s=>{
    const p=T._turnPos(track,Math.max(0,s),{});
    if(s<0){p.x+=s*Math.sin(p.h);p.z+=s*Math.cos(p.h)}
    return p;
  },-4,end,a.len,a.wid,.7,.24);
  a._riderSweep={dc:a.decision,mode:a.mode,lane:a.lane,lat:a.latExtra,slot:a.slot,boxes};
  return boxes;
}
function bikeZones(T,b,L,a) {
  const path=busEnvelope(T,b,L),old=path.pairs.get(a),dc=a.decision;
  if(old?.dc===dc && old.slot===a.slot && old.mode===a.mode && old.lane===a.lane &&
      Math.abs(old.lat-a.latExtra)<.1)return old.zones;
  const boxes=riderEnvelope(T,a);
  if(!boxes)return null;
  const zones=intersections(path.boxes,boxes);
  path.pairs.set(a,{dc,slot:a.slot,mode:a.mode,lane:a.lane,lat:a.latExtra,zones});
  return zones;
}
// Both actors query the same geometry. A rider with priority may brake or
// accelerate before the crossing. A bus already blocking the cycle path
// must be allowed to clear while the next rider waits outside its envelope.
function hook(T,b,L,a,forBike){
  if(!a.bike||a.decision?.tt!=='straight'||a.decision.node!==L.node||
    a.e.id!==L.edge||a.dir!==L.dirIn||!heightOverlap(b,a))return Infinity;
  const s=b.s-L.s,t=a.mode==='turn'?a.ts:a.s-T.city.usableLength(a.e);
  const zones=bikeZones(T,b,L,a);
  if(!zones?.length)return Infinity;
  let enter=Infinity,near=Infinity;
  const slowBike=Math.max(.4,a.v-Math.max(1,-(a.acc||0))*1.2);
  const turnSpeed=Math.max(2,Math.min(b.v,3.8));
  for(const z of zones){
    if(z.hi<s || z.end<t)continue;
    // Compare time windows per swept slice. Pairing the first contact
    // of one slice with the last of another causes long false stops.
    const firstBus=eta(z.lo-s,b.v,1.4),firstBike=eta(z.start-t,a.v,1.65);
    if(firstBike>(z.hi-s)/turnSpeed+1.25 || (z.end-t)/slowBike+1.2<firstBus)continue;
    enter=Math.min(enter,z.lo);near=Math.min(near,z.start);
  }
  if(!Number.isFinite(enter))return Infinity;
  const busGap=enter-s,bikeGap=near-t,line=-s-b.len*.5-.3;
  const committed=line<0 && (busGap<.6 || bikeGap>a.v*.45+a.v*a.v/5+1.1);
  if(forBike)return committed&&bikeGap>0 ? Math.max(0,bikeGap-.35) : Infinity;
  // Overlap of two projected slices on the approach is not a commitment.
  // Dropping the stop there caused repeated starts between queued riders.
  if(committed && bikeGap>0 || busGap<=0 && line<0)return Infinity;
  return Math.max(0,Math.min(line>=0?line:Infinity,busGap-.45));
}
// The lane agents integrate before buses. Accept a hand-off only after
// every conflicting rider has actually come to rest, and only if the
// entire turn (including the tail) clears each parked rectangle. No
// moving rider is ever commanded to stop in order to obtain a gap.
function waitingClear(T,b,L,a) {
  if(a.mode!=='lane'||a.v!==0||!(a.waitT>=1.5)||a.lc||a.s>=T.city.usableLength(a.e))return false;
  const parked=slice(a,a,a.len,a.wid,0,0,.24);
  return !busEnvelope(T,b,L).boxes.some(box=>box.hi>=b.s-L.s && touches(box,parked));
}
function expired(T,b,g,first,gate){
  const unused=b.s+b.len*.5+.3<=gate.L.s && T.time-gate.since>4 && b.v<.1;
  return gate.geo!==g || gate.L!==first || T.time-gate.tick>.5 || b.state!=='drive' || unused;
}
function held(T,b,L,a){
  const gate=b._bikeGate;
  if(!gate||!gate.riders.has(a)||expired(T,b,b.geo,L,gate)||
     a.mode!=='lane'||a.v!==0||a.decision?.tt!=='straight'||a.decision.node!==L.node||
     a.e.id!==L.edge||a.dir!==L.dirIn)return false;
  const s=b.s-L.s;
  // Release each rider once the rear clears its actual crossing.
  return bikeZones(T,b,L,a)?.some(z=>z.hi>=s) && waitingClear(T,b,L,a);
}
export function bikeStop(T,a){
  if(!a.bike || a.decision?.tt!=='straight' || !T.buses.length)return Infinity;
  let gap=Infinity;
  for(const o of T.hash.query(a.x,a.z,70,T._nearHooks??=[],true)){
    const b=o.ref;
    if(o.kind!=='bus'||!b?.geo?.lines||b._yard)continue;
    const L=b.geo.lines[T._firstBusLine(b,b.geo)];
    if(L?.tt==='right'&&L.node===a.decision.node){
      if(held(T,b,L,a))return 0;
      gap=Math.min(gap,hook(T,b,L,a,true));
    }
  }
  return gap;
}
export function busStop(T,b,g,first,observe=null){
  const gate=b._bikeGate;
  if(gate && expired(T,b,g,g.lines[first],gate)){
    b._bikeGate=null;b._bikeRetry=T.time+2;
  }
  if(!T.bikes?.length){b._bikeGate=null;return Infinity}
  let gap=Infinity;
  for(let i=first;i<g.lines.length;i++){
    const L=g.lines[i];
    if(L.s-b.s>Math.max(50,b.v*b.v/2.5+22))break;
    if(L.tt!=='right')continue;
    const n=T.city.nodes[L.node],line=L.s-b.s-b.len*.5-.3;
    const stopped=i===first && !b._bikeGate && line>=0 && line<7 && b.v<.05 &&
      b.state==='drive' && !b._yard && !b._roadSeam && !b._jc && !b._latV && b.laneStep===b.laneOffset &&
      !T.signals?.isSignalized?.(L.node);
    let offer=stopped && !(T.time<b._bikeRetry);
    let riders=null,who=null,nearest=Infinity,active=false;
    for(const o of T.hash.query(n.x,n.z,T.city.nodeRadius(n)+77,T._nearRiders??=[],true)){
      if(o.kind!=='bike')continue;
      const a=o.ref;
      if(held(T,b,L,a)){active=true;continue}
      const d=hook(T,b,L,a,false);
      if(!Number.isFinite(d))continue;
      // As the queue forms, leave room on the bus side of the cycle
      // lane. The existing drift controller checks neighbours and allows
      // lateral displacement only while the rider is actually rolling.
      if(stopped && a.mode==='lane' && a.v<2 && T.city.usableLength(a.e)-a.s<25)
        a._besideTurnUntil=T.time+.2;
      if(d<nearest){nearest=d;who=a}
      if(offer){
        if(!waitingClear(T,b,L,a))offer=false;
        else (riders??=new Set()).add(a);
      }
    }
    if(b._bikeGate?.L===L){
      if(active)b._bikeGate.tick=T.time;
      else b._bikeGate=null;
    }
    if(offer && riders){
      b._bikeGate={geo:g,L,riders,since:T.time,tick:T.time};
      continue;
    }
    if(nearest<gap){
      gap=nearest;
      if(observe)observe.rider={id:who.id,kind:who.kind,x:who.x,z:who.z,speed:who.v,wait:who.waitT};
    }
  }
  return gap;
}

// A long bus has lateral swing in a turn, but no such swing on a straight
// approach while it is braking for this rider. Confirm with the incoming
// lane normal and the full projected rectangles. A bus over the line, an
// active merge or a conflicting body still uses the normal path guard.
export function yieldingBeside(T,a,b) {
  if(!b.geo?.lines || b._yard || b._roadSeam || b._jc || b.artic ||
     b.laneStep!==b.laneOffset || b._latV || b._yawOff || !a.decision ||
     a.decision.tt!=='straight' || b.roadEdge!==a.e.id || b.roadDir!==a.dir)return false;
  const L=b.geo.lines[T._firstBusLine(b,b.geo)];
  if(L?.tt!=='right'||L.node!==a.decision.node||b.s+b.len*.5+.3>=L.s)return false;
  const sn=a.e.dir.x*a.dir,cs=a.e.dir.z*a.dir;
  const extent=v=>Math.abs(sn*Math.cos(v.h)-cs*Math.sin(v.h))*v.len*.5+v.wid*.5;
  const gap=Math.abs((b.x-a.x)*cs-(b.z-a.z)*sn)-extent(a)-extent(b);
  if(gap<.65 || Math.cos(b.h-a.h)<.995)return false;
  const stop=hook(T,b,L,a,false);
  return Number.isFinite(stop)&&stop>b.v*b.v/(5.8*(b._adhesion||1))+.3;
}
