import { yardPathLength, yardPathPose } from './bus_depot_ops.js';
import { heightOverlap } from './road_vehicle.js';

// The gate is a driveway, not a junction that interrupts the public road.
// Local x is towards the road and z along the adjacent lane. Bounds below
// use vehicle bodies, not centers; a long bus must stop further back.
export function depotAccess(city, depot, bus, points, length, returning) {
  const gate = depot.gate, e = city.edges[gate.edge];
  const fx = Math.sin(gate.h), fz = Math.cos(gate.h);
  const lane = e.laneWidth / 2, curb = lane + (e.bikeW || 0);
  if (returning) {
    // Choose the first pose clear of the cycle lane, not the far end
    // of the apron. Moving an 18 m bus farther inward before it has a spine
    // slot puts its nose across the outbound aisle while its tail is clear.
    const end = Math.min(length, yardPathLength(points.slice(0, 5)));
    let apron = end;
    // Holding a full-size articulated bus perpendicular to the curb can
    // put its nose across the shared spine. Stop diagonally instead. Allow
    // more turn on wider sites; test the full rear against the cycle lane.
    const depth=(gate.x-depot.x)*fz-(gate.z-depot.z)*fx;
    const holdYaw=bus.len>12.1 ? Math.max(.40,Math.min(.90,.45+.064*(depth-53))) : Math.PI/2;
    for (let s = bus.len / 2; s < end; s += .25) {
      const p = yardPathPose(points, s);
      const ahead = yardPathPose(points, Math.min(length, s + 3));
      const dx = p.x - gate.x, dz = p.z - gate.z;
      // Check both the local path tangent and the controller's look-ahead
      // heading. Use the larger projected half-width while it straightens.
      const outer = h => {
        const a=Math.min(holdYaw,Math.abs(Math.atan2(Math.sin(h-gate.h),Math.cos(h-gate.h))));
        return Math.sin(a)*bus.len/2 + Math.abs(Math.cos(a))*bus.wid/2;
      };
      if (dx * fz - dz * fx + Math.max(outer(p.h), outer(ahead.h)) <= -curb - .55) { apron = s; break; }
    }
    return { apron, fx, fz, lane, curb, holdYaw };
  }
  const stop = Math.max(0, length - (bus.len / 2 + curb + 4.4));
  const swept = [];
  for (let s = stop; s < length; s += .65) swept.push(yardPathPose(points, s));
  swept.push({ ...gate });
  return { stop, swept, fx, fz, lane, curb };
}

const halfAxis = (len, wid, sin, cos) => [Math.abs(cos) * len / 2 + Math.abs(sin) * wid / 2,
  Math.abs(sin) * len / 2 + Math.abs(cos) * wid / 2];

/** Overlap of oriented vehicle rectangles, including overhanging front/rear. */
export function accessBodiesOverlap(a, aLen, aWid, b, pad = 0.12) {
  const delta = b.h - a.h, sn = Math.sin(delta), cs = Math.cos(delta);
  const [bAlong, bLat] = halfAxis(b.len, b.wid, sn, cs);
  const [aAlong, aLat] = halfAxis(aLen, aWid, sn, cs);
  const fx = Math.sin(a.h), fz = Math.cos(a.h), dx = b.x - a.x, dz = b.z - a.z;
  const u = dx * fx + dz * fz, v = dx * fz - dz * fx;
  return Math.abs(u) < aLen / 2 + bAlong + pad && Math.abs(v) < aWid / 2 + bLat + pad &&
    Math.abs(u * cs + v * sn) < b.len / 2 + aAlong + pad &&
    Math.abs(v * cs - u * sn) < b.wid / 2 + aLat + pad;
}

// The yard permit predicts other scheduled yard vehicles, not people or
// unscheduled obstacles. Keep this separate from gate right-of-way: only a
// body in the swept corridor uses up the available braking room.
export function yardObstacleAt(bus, pose, nearby, motion = 0) {
  // Only these scalar fields participate in heightOverlap. Avoid copying the
  // complete bus, including its schedule and driver state, for every obstacle.
  const heightPose=pose.y===bus.y?bus:{y:pose.y,height:bus.height,kind:bus.kind,ped:bus.ped,
    pitch:bus.pitch,len:bus.len,length:bus.length};
  for (const o of nearby) {
    if (!heightOverlap(heightPose, o)) continue;
    const walking = o.kind === 'ped' || o.kind === 'player' && o.ref?.ped;
    const pad = walking ? .45 : .25;
    if (accessBodiesOverlap(pose, bus.len, bus.wid, o, pad)) return o;
    // Guard the immediately accepted step against a body that also moves
    // inside this tick. Do not reserve this projection for many seconds.
    const travel=Math.min(1.4, (o.speed || 0) * motion);
    if (travel>.025) {
      const x=Math.sin(o.h)*travel, z=Math.cos(o.h)*travel;
      const next={...o,x:o.x+x,z:o.z+z};
      if (accessBodiesOverlap(pose,bus.len,bus.wid,next,pad)) return o;
    }
  }
  return null;
}

export function yardObstacleRoom(bus, room, poseAt, nearby) {
  if (!(room > 0) || !nearby.length) return Infinity;
  // First find the obstruction, then refine the last 60 cm so the
  // braking target does not jump from one sample to the next. The
  // actually accepted next pose is still checked by the caller.
  const step=.6;
  for (let d=Math.min(step,room);;) {
    if (yardObstacleAt(bus,poseAt(d),nearby)) {
      let lo=Math.max(0,d-step),hi=d;
      for (let j=0;j<4;j++) {
        const mid=(lo+hi)*.5;
        if (yardObstacleAt(bus,poseAt(mid),nearby)) hi=mid; else lo=mid;
      }
      return Math.max(0,lo-.35);
    }
    if (d>=room) return Infinity;
    d=Math.min(room,d+step);
  }
}

/** One scan, only when a vehicle is at its yield line. No global road polling. */
export function drivewayIsBlocked(bus, yard, gate, nearby) {
  const { fx, fz, lane, curb, swept } = yard.access;
  const clearTime = (yard.length - yard.s) / 3.25 + 1.6;
  for (const o of nearby) {
    if (o.ref === bus || !heightOverlap(bus, o)) continue;
    const dx = o.x - gate.x, dz = o.z - gate.z;
    const x = dx * fz - dz * fx, z = dx * fx + dz * fz;
    const dh = o.h - gate.h, sin = Math.sin(dh), cos = Math.cos(dh);
    const [along, lat] = halfAxis(o.len, o.wid, sin, cos);
    const ped = o.kind === 'ped' || (o.kind === 'player' && o.ref?.ped);
    // A stationary upstream car is not a wall across the driveway. But a
    // queued vehicle already overlapping the target berth is, even at rest.
    const laneConflict = x + lat > -(o.kind === 'bike' ? curb : lane) - .18 && x - lat < lane + .18;
    if (!ped && laneConflict) {
      const buffer = bus.len / 2 + 2.5;
      if (z - along < buffer + 2 && z + along > -buffer) return true;
      // Leave time for the bus to swing, fill the lane and build speed. A
      // departing car already clear of the merge is not counted twice.
      const speed = (o.speed || 0) * cos;
      if (z + along <= -buffer && speed > .35 && -z - along < buffer + speed * clearTime) return true;
      if (z - along >= buffer && speed < -.35 && z - along < buffer - speed * clearTime) return true;
    }
    // Bicycles and pedestrians can cross the apron outside the motor lane.
    // Also catch oblique vehicles and buses already coming in through it.
    if (Math.abs(z) < 30 && Math.abs(x) < 30) {
      if (swept.some(p => accessBodiesOverlap(p, bus.len, bus.wid, o, ped ? .45 : .20))) return true;
      if (ped && o.speed > .25) {
        // Check the nearby footway, not pedestrians all down the street.
        const duration = Math.min(clearTime, 4);
        const dotX = Math.sin(o.h), dotZ = Math.cos(o.h);
        for (let t = 1; t <= duration; t++) {
          const q = { ...o, x:o.x+dotX*o.speed*t, z:o.z+dotZ*o.speed*t };
          if (swept.some(p => accessBodiesOverlap(p, bus.len, bus.wid, q, .35))) return true;
        }
      }
    }
  }
  return false;
}

// A second inbound bus must queue before the pull-out envelope, not with
// its body on the shared lane attachment. The additional buffer covers the
// outbound bus's tail before it has straightened on the public lane.
export function returnGateHold(road, busLength, currentS) {
  const half = busLength / 2;
  let s = road.length - (half + 18);
  const j = road.lines.at(-1);
  // When a driveway is immediately past a junction, hold the queue on its
  // approach rather than stopping the next bus halfway through the turn.
  if (j && s < j.sExit + half + 1.5 && currentS < j.s - half - 1) s = Math.min(s, j.s - half - 1);
  return Math.max(0, s);
}
