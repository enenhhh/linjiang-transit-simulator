// Invariants independent of traffic demand. The long 60 Hz replay lives in traffic-1213.
import assert from 'node:assert/strict';
import { trafficCity, trafficOptions, freshTraffic } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { busAdmission, advanceBusReservations, clearBusReservations, transitTravel, yieldingToBus } from '../src/bus_reservation.js';
import { REAR_CLEARANCE, reservationConflict, roadZones } from '../src/junction_paths.js';
import { obbOverlap } from '../src/physics.js';

const c = trafficCity(), Traffic = await freshTraffic();
const t = new Traffic(null, c, new SignalSystem(c), trafficOptions());
const node = 1213, route = t._routeGeo(41, false), L = route.lines.find(l => l.node === node);
const controller = t.roadControl, dt = 1 / 60;
const empty = () => {
  assert.equal(controller.hasTransit(node), false);
  assert.deepEqual(controller.snapshot(node), { node, granted: [], waiting: [] });
};
function create(type = 'b8') {
  const b = t._addBus(c.lines[41], false, L.s - 15, L.offIn, type, 'normal', { pace: 6, lane: 5, horn: 5 });
  b.s = L.s - b.len / 2 - 1.3;
  t._busJC(b, L, false); t._placeBus(b); t._rebuildHash(null);
  return b;
}
const admit = (b, stop = null) => busAdmission(t, b, { L, d: 1 }, stop, Infinity, dt, 3);
function opposite(lane) {
  const e = c.edges[519];
  return { id: 90 + lane, type: 'car', mode: 'lane', e, dir: 1, lane, lanePos: lane, len: 4.7, wid: 1.82,
    v: 8, s: 4, P: { b: 2 }, decision: { node, tt: 'straight', edge: c.edges[12101], dir: 1 } };
}

for (const type of ['b8','b12','b18']) {
  const b = create(type);
  const stop = { d: 1, kind: 'crosswalk' };
  assert.equal(admit(b, stop), stop); empty();
  assert.equal(admit(b), null);
  const q = b._busApproach;
  assert(q.granted && controller.hasTransit(node) && controller.isGranted(node, b.id));
  assert.equal(q.plan.lane, 0); assert.equal(q.plan.outLane, 0);
  const paths = [0,1,2].map(i => t._rcPlan(opposite(i), node));
  const limits = paths.map(p => roadZones(p, q.plan).clearBy);
  assert(limits.every(Number.isFinite));
  assert(limits[0] < limits[1] && limits[1] < limits[2]);
  assert(paths.every(p => reservationConflict(p, q)));
  assert(paths.every(p => reservationConflict(q, p)));
  assert(reservationConflict({ pts: null }, q), 'unknown trajectory fails closed');
  const a = opposite(1);
  assert(yieldingToBus(t,b,L,a));
  a.s = c.usableLength(a.e) - 4;
  assert(!yieldingToBus(t,b,L,a), 'an unstoppable approach is not exempt');
  assert(!yieldingToBus(t,b,L,{ ...a, type: 'bike', bike: true }));
  assert.equal(admit(b, stop), stop); empty(); // unused grant returned
  assert.equal(admit(b), null);
  const claim = b._busApproach;
  b.s = L.s - b.len / 2 + .1;
  advanceBusReservations(t,b);
  assert.equal(b._busApproach, null); assert.equal(b._busClaims[0], claim);
  b._nl = { node: 7164 };
  b.s = L.s + 1; t._busJC(b,L,true);
  function travel(s) {
    b.s = L.s + s;
    b.laneStep = b.laneOffset = L.offIn * (1 - Math.min(1, s / (L.sExit - L.s)));
    t._placeBus(b); advanceBusReservations(t,b);
  }
  travel(10); controller.advance(3600); advanceBusReservations(t,b);
  assert.equal(claim.travel, 10);
  assert(controller.isGranted(node,b.id));
  assert(paths.every(p => reservationConflict(p,claim)), 'time cannot release a stopped body');
  if (type === 'b8') {
    travel(limits[0] - .001); assert(reservationConflict(paths[0],claim));
    travel(limits[0] + .001); assert(!reservationConflict(paths[0],claim));
    assert(reservationConflict(paths[1],claim) && reservationConflict(paths[2],claim));
    assert.equal(controller.approachBlocker(node, 91, paths[1]), b.id);
    assert.equal(controller.approachBlocker(node, 90, paths[0]), null);
    b.laneOffset += 1; advanceBusReservations(t,b);
    assert(reservationConflict(paths[0],claim), 'off-trajectory progress is not proof of clearance');
  }
  travel(L.sExit - L.s + b.len / 2 + REAR_CLEARANCE - .001);
  assert(controller.isGranted(node,b.id));
  travel(L.sExit - L.s + b.len / 2 + REAR_CLEARANCE + .001);
  empty(); t._removeBus(b);
}

{
  const b = create();
  b.laneStep = b.laneOffset = -3.5;
  assert.equal(busAdmission(t,b,{L,d:.1},null,Infinity,dt,3).kind,'bus-lane'); empty();
  b.laneStep = b.laneOffset = L.offIn;
  assert.equal(admit(b), null);
  t._removeBus(b); empty();
}

// A true obstacle outside the nominal centre samples still constrains a
// single integration step. Check both participants and the deck filter.
{
  const b = create(), forward = s => ({x:b.x + s*Math.sin(b.h), z:b.z + s*Math.cos(b.h)});
  const car = { ...forward(b.len/2 + 1.21), h:b.h+Math.PI/2, len:4.7, wid:1.82, y:b.y, speed:0, kind:'sedan' };
  assert(!obbOverlap(b,car));
  t.extraObstacles.push(car); t._rebuildHash(null);
  const simPos = (bus,d) => bus.s + d;
  const safe = transitTravel(t,b,.9,simPos);
  assert(safe >= 0 && safe < .4);
  assert(!obbOverlap({ ...b, ...forward(safe) }, car));
  car.y += 10; t._rebuildHash(null);
  assert.equal(transitTravel(t,b,.9,simPos),.9);
  const oncoming = { ...forward(b.len/2 + 2.65), h:b.h+Math.PI, len:4.7, wid:1.82, y:b.y, mode:'lane' };
  assert(transitTravel(t,oncoming,.9) < .4);
  t.extraObstacles.length=0; t._removeBus(b);
}

// Wrap the route without consuming the outstanding rear clearance at s=0.
{
  const b = create(); admit(b);
  const q = b._busApproach; b.s = L.s; advanceBusReservations(t,b);
  q.geo = b.geo = { loop:true, length:L.sExit };
  b.s = .5; advanceBusReservations(t,b); assert(controller.isGranted(node,b.id));
  b.s = b.len/2 + REAR_CLEARANCE + .1; advanceBusReservations(t,b); empty();
  clearBusReservations(t,b); t._removeBus(b);
}
t.dispose();
console.log('PASS: real bus envelopes, directional release, stopped tails, lane validity, body guard, route wrap and removal');
