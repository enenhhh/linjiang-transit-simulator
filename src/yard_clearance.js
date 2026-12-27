import {yardPathPose} from './bus_depot_ops.js';

// A yard permit only allows the clear prefix of a path. Each sample covers
// the whole body (any heading), plus half a step either way. Thus the
// envelope between samples is also protected, not only the sampled poses.
const STEP=1.4, EXTRA=.7;
function sweep(yard,bus) {
  if (yard.sweep) return yard.sweep;
  const n=Math.ceil(yard.length/STEP), points=new Float64Array(2*(n+1));
  for (let i=0;i<=n;i++) {
    const p=yardPathPose(yard.points,Math.min(yard.length,i*STEP));
    points[2*i]=p.x; points[2*i+1]=p.z;
  }
  return yard.sweep={n,points,radius:Math.hypot(bus.len,bus.wid)/2+STEP/2};
}

// Compare this candidate to *all remaining* poses of the earlier movement,
// so a crossing or an opposing vehicle can never enter the latter's path.
// Positions on a yard path always advance, even while reversing into a bay.
// A prefix that has cleared permanently never needs another collision scan.
function freePrefix(b,v) {
  const back=b._yard, front=v._yard;
  const B=sweep(back,b), A=sweep(front,v);
  const r2=(A.radius+B.radius+EXTRA)**2;
  const seen=back.cleared ||= new WeakMap();
  // A request may wait hundreds of frames at the same crossing. Store the
  // *last* conflicting sample of the earlier trajectory: its remaining
  // suffix only gets shorter, even when physically reversing into a stall.
  // This reuses exactly the previous conservative centre-distance predicate.
  const cached=seen.get(front), first=Math.floor(front.s/STEP);
  let i=0;
  if (cached) {
    if (cached.last>=first) return Math.max(0,(cached.i-1)*STEP);
    i=cached.i+1;
  }
  for (;i<=B.n;i++) {
    const x=B.points[2*i], z=B.points[2*i+1];
    for (let j=A.n;j>=first;j--) {
      const dx=A.points[2*j]-x, dz=A.points[2*j+1]-z;
      if (dx*dx+dz*dz<=r2) {
        seen.set(front,{i,last:j});
        return Math.max(0,(i-1)*STEP);
      }
    }
  }
  seen.set(front,{i:B.n,last:-1});
  return back.length;
}

export function permitYardMove(t,b) {
  const y=b._yard, d=b.opsTrip.depot;
  if (!y.owns && y.returning && y.s<y.apron-.04) return y.apron;
  let limit=y.length;
  if (!y.owns) {
    // FIFO on either side. Alternate when both sides have reached their
    // actual holding point. A request in the public road is not a permit.
    const batch=t._yardBatch?.get(d.id);
    let incoming=false, outgoing=false, approaching=false, activeOut=0;
    for (const v of t.buses) {
      if (v.opsTrip?.depot!==d) continue;
      const q=v._yard;
      if (!q) {
        if (v.opsPhase==='deadhead-in' && v.geo.length-v.s<45) approaching=true;
        continue;
      }
      if (q.owns) { if (!q.returning) activeOut++; continue; }
      if (q.returning && q.s<q.apron-.04) { approaching=true; continue; }
      if (q.returning) incoming=true; else outgoing=true;
      if (q.returning===y.returning && q.queueOrder<y.queueOrder) return y.s;
    }
    // Bounded platoons avoid draining a long line of departures while
    // keeping the only way off the public road occupied, or vice versa.
    if (!y.returning && activeOut>=4) return y.s;
    const rolling=approaching && batch?.returning && t.time-batch.time<26;
    if (outgoing && (incoming || rolling) && batch) {
      const same=batch.count<(batch.returning?4:3);
      if (y.returning!==(same?batch.returning:!batch.returning)) return y.s;
    }
  }
  for (const v of t.buses) {
    const q=v._yard;
    if (!q?.owns || v===b || v.opsTrip?.depot!==d || y.owns && q.ticket>=y.ticket) continue;
    limit=Math.min(limit,freePrefix(b,v));
    if (limit<=y.s) return y.s;
  }
  if (!y.owns) {
    // Don't start a parked bus if it has nowhere to go. Otherwise a
    // partially occupied row can leave a driver's cab in a parked body.
    if (limit<Math.min(y.length,y.s+Math.max(6,b.len*.55))) return y.s;
    y.ticket=t._nextYardTicket=(t._nextYardTicket||0)+1;
    y.owns=true;
    const batch=t._yardBatch?.get(d.id);
    const count=batch?.returning===y.returning ? batch.count+1 : 1;
    (t._yardBatch ||= new Map()).set(d.id,{returning:y.returning,count,time:t.time});
    if (!t._yardLocks.has(d.id)) t._yardLocks.set(d.id,b);
  }
  return limit;
}

// Keep the lead identity for the dispatch monitor. Permits themselves live
// on the actual vehicles and are released with them, including LOD handoff.
export function releaseYardLead(t,b) {
  const key=b.opsTrip?.depot?.id;
  if (t._yardLocks?.get(key)!==b) return;
  let next;
  for (const v of t.buses) {
    if (!v._yard?.owns || v===b || v.opsTrip?.depot?.id!==key) continue;
    if (!next || v._yard.ticket<next._yard.ticket) next=v;
  }
  if (next) t._yardLocks.set(key,next);
  else t._yardLocks.delete(key);
}

// Local centreline (metres from the marked bay) and heading at 9°
// intervals. A parked bus is not a point: an ordinary coach must pull
// almost straight until its rear is clear of its neighbour. The BRT
// needs the full aisle and an extra run past the stall before reversing.
// The poses cover a rigid 18 m envelope even when the model articulates.
const LONG_ARC=[
  [0,9.9],[.25,11.13],[1.4,11.62],[2.56,12],[3.56,12.65],
  [4.76,13.35],[5.9,14.15],[7,14.9],[8,15.28],[8.8,15.3],[9.3,15.3]
];
const BACK_ARC=[
  [0,12.4],[-.27,13.1],[-.62,13.8],[-.83,14.6],[-.5,15.2],
  [.1,15.6],[.82,15.75],[1.63,15.6],[2.65,15.4],[4.1,15.3],[6,15.3]
];
const LEAVE_ARC=Array.from({length:11},(_,i)=>{
  const a=i*Math.PI/20;
  return [9.2*(1-Math.cos(a))+.7*Math.sin(2*a),7+8.3*Math.sin(a)];
});

// Keep the public-road coordinates, gate, shared spine and bay identity.
// Only replace the low-speed approach immediately beside the stall. Yaw
// follows travelled arc length, never the old 3 m preview into a parked bus.
export function berthSteering(points,bay,returning,len) {
  if (!Number.isInteger(bay?.row) || points.length<(returning?13:8)) return null;
  const long=len>12.1, curve=long?LONG_ARC:returning?BACK_ARC:LEAVE_ARC;
  const c=Math.cos(bay.h), s=Math.sin(bay.h);
  const path=curve.map(([x,z],i)=>{
    if (long && returning) x=-x;
    return {x:bay.x+x*c+z*s,z:bay.z-x*s+z*c,y:bay.y,h:bay.h+(returning?-i:i)*Math.PI/20};
  });
  // A short coach noses ahead just past centre, then reverses to line
  // up. The longer vehicle finishes reversing the entire curved section.
  const change=long ? 10 : 5;
  const shift=path[change];
  if (returning) {
    for (let i=0;i<change;i++) path[i].reverse=true;
    points.splice(-5,5,...path.reverse(),{x:bay.x,z:bay.z,y:bay.y,h:bay.h,reverse:true});
  } else points.splice(1,3,...path);
  let distance=0, at=0;
  for (let k=1;k<points.length;k++) {
    const p=points[k], prev=points[k-1];
    distance+=Math.hypot(p.x-prev.x,p.z-prev.z);
    if (p===shift) at=distance;
    if (p===path[0]) path[0].distance=distance;
    else if (p===path.at(-1)) path.at(-1).distance=distance;
  }
  for (let i=1;i<path.length-1;i++) {
    const p=path[i],prev=path[i-1];
    p.distance=prev.distance+Math.hypot(p.x-prev.x,p.z-prev.z);
  }
  return {path,reverse:!!returning,shift:at};
}

export function steeringAt(track,s) {
  if (!track) return null;
  const path=track.path;
  if (s<path[0].distance) {
    // Disable anticipatory steering while leaving a stall, and let an
    // arriving bus finish its turn from the spine before aligning.
    return !track.reverse || s>path[0].distance-3 ? path[0].h : null;
  }
  for (let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i];
    if (s<=b.distance) return a.h+(b.h-a.h)*(s-a.distance)/(b.distance-a.distance);
  }
  return track.reverse?path.at(-1).h:null;
}
