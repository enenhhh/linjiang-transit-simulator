import { busEnvelope } from './bus_conflicts.js';
import { REAR_CLEARANCE, reservationConflict } from './junction_paths.js';
import { canLaneTurn } from './lane_rules.js';
import { heightOverlap } from './road_vehicle.js';
import { slice, touches } from './motion_zones.js';

// A head vehicle may ask the next *stoppable* wave for a gap. This is not
// a deadline for revoking an existing grant, or for crossing an occupied path.
const GAP_WAIT = 6;
const busOptions = { busOK: true };

function controlled(t, L) {
  const n = t.city.nodes[L.node], from = t.city.edges[L.edge], to = t.city.edges[L.edgeOut];
  return n?.edges?.length >= 3 && !n.grade && !n.roundaboutId && !n.signal &&
    from && to && !from.gradeSep && !to.gradeSep && !from.ramp && !to.ramp &&
    !from.roundaboutRole && !to.roundaboutRole && !t.signals?.isSignalized?.(L.node);
}

function approachLane(t, b, L) {
  const e = t.city.edges[L.edge];
  const lane = Math.round(e.lanes - 1 + b.laneOffset / e.laneWidth);
  if (!canLaneTurn(t._approach(e, L.dirIn), lane, L.tt, busOptions)) return -1;
  const off = (lane - e.lanes + 1) * e.laneWidth;
  if (Math.abs(b.laneOffset - off) > .35 || Math.abs(b.laneStep - off) > .35) return -1;
  return lane;
}

// The bus and its rear section are sliced in route s, never car arc length.
// Capture the selected lane once, not a new envelope per metre of the turn.
function movement(t, b, L, lane) {
  const e = t.city.edges[L.edge], out = t.city.edges[L.edgeOut];
  const inner = (L.tt === 'left' || L.tt === 'uturn') && lane < e.lanes - 1;
  // Do not replace the previous connector while the rear still follows it.
  let probe = b;
  if (b._jc && b._jc.L !== L || inner && !b._jc) {
    probe = Object.create(b); probe._jc = null;
    if (inner) t._busJC(probe, L, false);
  }
  const jc = inner ? probe._jc : null;
  const off = jc ? jc.offEnd : L.tt === 'straight' ? b.laneOffset : 0;
  const outLane = Math.max(0, Math.min(out.lanes - 1, Math.round(out.lanes - 1 + off / out.laneWidth)));
  const env = busEnvelope(t, probe, L);
  // intersections() merges overlapping intervals in increasing chainage.
  // The articulated trailer was generated as a second, separate sweep.
  const slices = b.artic ? env.boxes.slice().sort((a, b) => a.lo - b.lo) : env.boxes;
  return { transit: true, node: L.node, from: L.edge, dir: L.dirIn, lane, to: L.edgeOut,
    outDir: L.dirOut, outLane, tt: L.tt, heading: Math.atan2(e.dir.x * L.dirIn, e.dir.z * L.dirIn),
    slices, start: jc?.offStart, end: jc?.offEnd, offset: b.laneOffset };
}

export function cancelApproach(t, b) {
  const q = b._busApproach;
  if (q?.requested) t.roadControl.release(q.L.node, b.id);
  b._busApproach = null;
}

export function clearBusReservations(t, b) {
  cancelApproach(t, b);
  if (b._busClaims) for (const q of b._busClaims) t.roadControl.release(q.L.node, b.id);
  b._busClaims = null;
}

// Only known lane agents with a real line and matching path can accept a gap.
// Their approach brake starts before they reach the normal request distance.
function enoughRoom(a, gap) {
  const v = a.v, brake = Math.max(1, Math.min(2.5, a.P.b * (a._adhesion || 1)));
  return gap >= v * .65 + v * v / (2 * brake) + 1;
}

function approaching(a, node) {
  return a?.type === 'car' && !a.bike && a.mode === 'lane' && a.decision?.node === node &&
    !a.e.gradeSep && !a.e.ramp && !a.e.roundaboutRole && a.P;
}

function mustPassFirst(t, b, q) {
  const node = q.L.node, n = t.city.nodes[node];
  for (const o of t._junctionVehicles(n, 92)) {
    const a = o.ref;
    if (!approaching(a, node) || !heightOverlap(b, a) || t.roadControl.isGranted(node, a.id)) continue;
    const gap = t.city.usableLength(a.e) - a.s - a.len / 2 - .3;
    if (gap > 90 || a.e.id === q.L.edge && gap > q.L.s - b.s) continue;
    if (gap >= 0 && (a.v < .3 || enoughRoom(a, gap))) continue;
    if (reservationConflict(t._rcPlan(a, node), q)) return true;
  }
  return false;
}

// Ignore only an unentered AI prediction stopped by this specific booking.
// A player, a rider, a moving body inside the junction or an already granted
// movement is never exempt from the independent yield and body checks.
export function yieldingToBus(t, b, L, a) {
  const q = b._busApproach;
  if (!q?.granted || q.L !== L || !approaching(a, L.node) || a.lc ||
      t.roadControl.isGranted(L.node, a.id)) return false;
  const gap = t.city.usableLength(a.e) - a.s - a.len / 2 - .3;
  return gap >= 0 && (a.v < .3 || enoughRoom(a, gap) ||
    a.acc < 0 && a.v * a.v <= -2 * a.acc * gap) &&
    reservationConflict(t._rcPlan(a, L.node), q);
}

// Called after rail, exit storage, pedestrians, riders and queue guards.
// A downstream signal must not suppress admission control at the nearer mouth.
export function busAdmission(t, b, next, stop, leadGap, dt, rank) {
  let q = b._busApproach;
  const L = next?.L, d = next?.d;
  if (q && (q.L !== L || q.geo !== b.geo || (stop && stop.d <= d))) {
    cancelApproach(t, b); q = null;
  }
  if (!L || d < 0 || d > 55 || (stop && stop.d <= d) || !controlled(t, L)) return stop;
  const near = d <= Math.min(18, 4 + b.v * .85);
  if (!near && !q) return stop;
  if (leadGap <= d + 1.5 || b._roadSeam || b._yard) {
    if (q) cancelApproach(t, b);
    return d <= b.v * dt + .5 ? { d, kind: 'bus-reservation' } : stop;
  }
  const lane = approachLane(t, b, L);
  if (lane < 0) {
    if (q) cancelApproach(t, b);
    // Keep rolling room for an already checked lane change, never turn out of
    // the wrong lane. _busLaneMove still performs both physical gap checks.
    return d <= b.v * dt + .25 ? { d, kind: 'bus-lane' } : stop;
  }
  if (q && (lane !== q.plan.lane || Math.abs(q.plan.offset - b.laneOffset) > .15)) {
    cancelApproach(t, b); q = null;
  }
  if (!q) {
    const plan = movement(t, b, L, lane);
    q = b._busApproach = { L, geo: b.geo, plan, travel: 0, verified: false,
      requested: false, granted: false, draining: false, wait: 0, key: 'bus:' + b.id };
  }
  if (q.requested && t.roadControl.isGranted(L.node, b.id)) {
    q.granted = true;
    q.idle = b.v < .15 ? (q.idle || 0) + dt : 0;
    if (q.idle < 3) return stop;
    // Only an unused grant can be returned. A committed claim has moved to
    // _busClaims and cannot be cancelled by this timer.
    cancelApproach(t, b); b._rcRetryAt = t.time + 1.5;
    return { d, kind: 'bus-reservation' };
  }
  if (b.v < 1.2 && d < 8) q.wait += dt;
  if (!q.requested) {
    const cross = t._busCrossConflict(b, b.geo, L, d);
    if (t.time < b._rcRetryAt || (cross && q.wait < GAP_WAIT) || mustPassFirst(t, b, q))
      return { d, kind: cross ? 'cross-yield' : 'bus-reservation' };
    q.requested = true;
  }
  q.draining = q.wait >= GAP_WAIT;
  const waitAge = q.wait + Math.max(0, rank - 1) * 4 + (L.tt === 'straight' ? 2 : 0);
  const result = t.roadControl.request({ node: L.node, id: b.id, conflictKeys: q.key, path: q, waitAge });
  q.granted = result.granted;
  if (!q.granted) return { d, kind: 'bus-reservation' };
  return stop;
}

// Final single-step guard for real bodies. Cars integrate first, so they must
// clear the stationary bus. The bus then checks the sweep from the hash pose
// to the car's actual new pose. No future heading or grant is cached.
function candidatePose(t, a, distance, bus, position) {
  const p = t._transitPose ??= {};
  if (!bus) {
    if (a.mode === 'turn') return t._turnPos(a, a.ts + distance, p, true);
    p.x = a.x + distance * Math.sin(a.h); p.z = a.z + distance * Math.cos(a.h); p.h = a.h;
    return p;
  }
  p.geo = a.geo; p.s = position(a, distance); p.pi = a.pi; p.v = a.v;
  p.len = a.len; p.artic = a.artic; p._bodyHeight = a._bodyHeight;
  p._frontArm = a._frontArm; p._rearArm = a._rearArm; p._jc = a._jc;
  p._yawOff = a._yawOff; p._latV = a._latV; p.laneOffset = a.laneOffset; p._roadSeam = a._roadSeam;
  t._placeBus(p);
  return p;
}

export function transitTravel(t, a, distance, position = null) {
  if (!(distance > 0)) return distance;
  const bus = position != null;
  const near = t.hash.query(a.x, a.z, 22 + distance, t._transitNear ??= [], true, true);
  let proposed;
  for (const o of near) {
    const r = o.ref;
    if (r === a || (!bus && o.kind !== 'bus') || !r || r.dead) continue;
    const reach = (a.len + a.wid + o.len + o.wid) * .5 + distance + 3;
    const dx = o.x - a.x, dz = o.z - a.z;
    if (dx * dx + dz * dz > reach * reach || !heightOverlap(a, o)) continue;
    const other = o.kind === 'player' || !Number.isFinite(r.h) ? o : r;
    const obstacle = slice(o, other, o.len, o.wid, 0, 1, .04);
    proposed ??= slice(a, candidatePose(t, a, distance, bus, position), a.len, a.wid, 0, 1, .04);
    if (!touches(proposed, obstacle)) continue;
    // If already within the comfort margin, don't pin two parallel moving
    // bodies together. Still require actual separation for the entire step.
    const tight = touches(slice(a, a, a.len, a.wid, 0, 0, .04), obstacle);
    const fixed = tight ? slice(o, other, o.len, o.wid, 0, 1, 0) : obstacle;
    let lo = 0, hi = distance;
    for (let k = 0; k < 7; k++) {
      const mid = (lo + hi) * .5;
      const trial = slice(a, candidatePose(t, a, mid, bus, position), a.len, a.wid, 0, mid, tight ? 0 : .04);
      if (touches(trial, fixed)) hi = mid; else lo = mid;
    }
    if (lo === 0) return 0;
    distance = lo; proposed = null;
  }
  return distance;
}

export function advanceBusReservations(t, b) {
  const next = b._busApproach;
  if (next?.granted && b.s + b.len / 2 + .3 >= next.L.s) {
    (b._busClaims ??= []).push(next);
    b._busApproach = null;
  }
  const claims = b._busClaims;
  if (!claims) return;
  for (let i = claims.length - 1; i >= 0; i--) {
    const q = claims[i], { L, geo, plan } = q;
    let s = b.s;
    if (geo.loop && L.sExit + b.len / 2 + REAR_CLEARANCE >= geo.length && s < b.len + REAR_CLEARANCE) s += geo.length;
    if (geo !== b.geo || s > L.sExit + b.len / 2 + REAR_CLEARANCE) {
      t.roadControl.release(L.node, b.id); claims.splice(i, 1); continue;
    }
    q.travel = s - L.s;
    const jc = b._jc;
    if (plan.start != null) {
      const k = Math.min(1, Math.max(0, q.travel / (L.sExit - L.s)));
      q.verified = jc?.L === L && jc.frozen && jc.offStart === plan.start && jc.offEnd === plan.end &&
        Math.abs(b.laneOffset - (plan.start + k * (plan.end - plan.start))) <= .24;
    } else q.verified = q.travel > 0 && Math.abs(b.laneOffset - plan.offset) <= .15 && !b._roadSeam;
  }
  if (!claims.length) b._busClaims = null;
}
