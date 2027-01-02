import { nearestDetour } from './driver_policy.js';

// The integer lane changes halfway across the stripe. Entry also requires the
// continuous position to have settled; do not round it at the start of a ramp.
export function motorwayEntryAllowed(t, a) {
  const outer = t.maxLane(a.e, a);
  return !a.lc && a.lane === outer && a.lanePos === outer;
}

// Reuse the result storage for this decision, never its speed or clearance.
// A new route gets its own retry clock.
const plans = new WeakMap();
function continueMainline(t, a, plan) {
  const d = a.decision;
  if (t.time < plan.retryAt) return false;
  const options = [];
  for (const {edge, dirSign:dir, turn:tt} of t._approach(a.e, a.dir).exits) {
    if (!edge.ramp && edge.gradeSep && tt === 'straight' && t._laneOK(a, tt, edge))
      options.push({node:d.node, edge, dir, tt});
  }
  const detour = options.length && nearestDetour(t.city, a, options);
  if (!detour) {
    plan.retryAt = t.time + 3;
    return false;
  }
  const route = [{edge:detour.o.edge.id, dirSign:detour.o.dir}, ...detour.legs];
  if (t._ambientRoutes?.has(a.route)) t._ambientRoutes.add(route);
  if (a.lc?.phase === 'signal') { a.lc = null; a.overtake = null; }
  a.route = route;
  t._decide(a);
  return true;
}

const stay = {stay:true, prepare:false, acc:Infinity, brake:Infinity, room:Infinity};

// _laneChange still owns the indicator, both mirror checks, lateral motion
// and aborts. A route requirement is not permission to enter an occupied lane.
export function prepareMotorwayEntry(t, a, U, dt) {
  const d = a.decision;
  if (!d || a.deadEnd) return null;
  // Equal-width mainline seams carry the manoeuvre but pause its clock.
  // Count only usable lane metres. Do not pick a route at a forced fork.
  let gap = U - a.s - a.len * .5 - .3, edge = d.edge, dir = d.dir;
  if (!edge.ramp && d.tt !== 'straight') return null;
  let limit = edge.speedLimit;
  for (let i = 1; !edge.ramp; i++) {
    if (i > 6 || !edge.gradeSep || edge.lanes !== a.e.lanes) return null;
    gap += t.city.usableLength(edge);
    if (gap > 450) return null;
    const next = a.route?.[i];
    if (!next) {
      const exits = t._approach(edge, dir).exits;
      if (!exits.length) return null;
      limit = Infinity;
      for (const x of exits) {
        if (!x.edge.ramp) return null;
        limit = Math.min(limit, x.edge.speedLimit);
      }
      break;
    }
    edge = t.city.edges[next.edge]; dir = next.dirSign;
    if (!edge) return null;
    limit = edge.speedLimit;
  }

  let plan = plans.get(d);
  if (!plan) {
    plan = {...stay, progressSpeed:3.5, retryAt:0};
    plans.set(d, plan);
  }
  const v = a.v, grip = a._adhesion || 1;
  const decel = Math.max(1.2, a.P.b * grip), emergency = 8 * grip;
  const exitV = limit / 3.6;
  const speed = Math.sqrt(exitV * exitV + 2 * decel * Math.max(0, gap - 1.6 * v));
  plan.acc = Math.max(-emergency, (speed - v) * 1.4);
  plan.room = plan.brake = Infinity;
  plan.progressSpeed = 3.5;
  plan.stay = motorwayEntryAllowed(t, a);
  plan.prepare = !plan.stay;
  if (plan.stay) return plan;

  const lc = a.lc, moving = lc?.phase === 'move';
  const steps = t.maxLane(a.e, a) - (moving ? lc.target : a.lane);
  const signal = a.driver?.signalTime ?? 1.5, laneTime = a.driver?.laneTime ?? 2.5;
  const duration = Math.min(4.4, Math.max(2.5, laneTime + v * .075));
  const left = moving ? Math.max(0, lc.dur - lc.t) : 0;
  const seconds = left + steps * (duration + signal) - (lc?.phase === 'signal' ? Math.min(signal,lc.t) : 0);
  // Stop short of the *next* change when the slot is blocked. The reserved
  // runway is a planning target, not a hard wall: a car can spawn within it.
  const reserve = steps * (3.5 * Math.max(2.5, laneTime) + 1) + 2;
  const space = gap - reserve;
  const denied = lc?.phase === 'signal' ? lc.t >= signal :
    a._laneMirror?.stage === 'wait' && t.time - a._laneMirror.at < .55;
  const braking = denied ? decel : 3.5 * grip;
  if (d.edge.ramp && !moving && space < Math.max(6, v * .75 + v * v / (2 * braking)) &&
      continueMainline(t, a, plan)) return stay;

  // After the second mirror check, allow the advancing car to use its
  // reserved runway. Otherwise the last centimetres of a move can stall.
  const room = Math.max(0, moving && !lc.holdSide ? gap : space);
  const pace = Math.max(.75, (gap - 2) / (seconds + .6));
  const target = Math.min(pace, Math.sqrt(2 * decel * room));
  plan.acc = Math.min(plan.acc, Math.max(-3.5 * grip, (target - v) * 1.1));
  // Only a confirmed, mandatory outward move may use the short rolling
  // profile. The indicator and nominal duration are unchanged; the clock
  // still pauses at rest or on a new obstacle. Never move sideways in place.
  if (d.edge.ramp && moving && lc.mandatory && !lc.returning && !lc.holdSide &&
      lc.target > lc.from && v < 3.5 && left > 0) {
    const run = left + steps * duration;
    plan.progressSpeed = Math.min(3.5, Math.max(1.8, (gap - 2) / run));
  }
  // Bound the post-jerk brake by grip. Only the real nose-to-line distance
  // is a final displacement limit, even when generated near the exit.
  plan.room = Math.max(0, gap);
  if (v * v > 2 * decel * room) {
    const need = v * v / (2 * Math.max(.05, room - v * dt));
    const line = v * v / (2 * Math.max(.05, gap - v * dt));
    plan.brake = -Math.min(emergency, Math.max(line, Math.min(5 * grip, need)));
  }
  return plan;
}
