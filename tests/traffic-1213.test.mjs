// node tests/traffic-1213.test.mjs [--baseline] [--scan]
// 1213 中轴大道 × 耕读东巷. Times are physical seconds, distances metres.
// --baseline reports the same trials without enforcing the post-fix outcomes.
import assert from 'node:assert/strict';
import { trafficCity, trafficOptions, freshTraffic } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { allowedLaneIndices, getApproachLanes } from '../src/lane_rules.js';
import { obbOverlap } from '../src/physics.js';

const baseline = process.argv.includes('--baseline');
const city = trafficCity(), node = 1213, line = city.lines[41], hz = 60, dt = 1 / hz;
const incoming = city.edges[12101], opposite = city.edges[519], exit = city.edges[4123];
const inner = city.turnCurve(node, incoming, -1, 0, exit, 1, 0);
const round = x => Number.isFinite(x) ? +x.toFixed(4) : null;
const seconds = ticks => round(ticks / hz);
assert.equal(city.seed, 20261029);
assert(city.tram && line.loop && line.name === '社区7');
assert.deepEqual(allowedLaneIndices(getApproachLanes(city, incoming, -1), 'left', { busOK: true }), [0]);
assert.deepEqual(allowedLaneIndices(getApproachLanes(city, opposite, 1), 'straight'), [0, 1, 2]);

// Signed separation on both bodies' SAT axes, independent of the priority logic.
function gap(a, b) {
  const x = b.x - a.x, z = b.z - a.z;
  const c = Math.abs(Math.cos(a.h - b.h)), s = Math.abs(Math.sin(a.h - b.h));
  const axes = (p, q) => Math.max(
    Math.abs(x * Math.sin(p.h) + z * Math.cos(p.h)) - (p.len + q.len * c + q.wid * s) / 2,
    Math.abs(x * Math.cos(p.h) - z * Math.sin(p.h)) - (p.wid + q.wid * c + q.len * s) / 2);
  return Math.max(axes(a, b), axes(b, a));
}

// Observe only calls the production update makes. In particular don't run a
// second yield/permit query that could change a vehicle's intent or booking.
function diagnostics(t, b, L) {
  const flags = {};
  function observe(name, key, matches) {
    const original = t[name];
    t[name] = function (...args) {
      const value = original.apply(this, args);
      if (matches(value, ...args)) flags[key] = true;
      return value;
    };
  }
  observe('_busCrossConflict', 'cross', (v, a, g, l) => a === b && l === L && v);
  observe('_exitBlocked', 'exit', (v, a, e) => a === b && e === exit && v);
  observe('_pathYieldP', 'path', (v, a) => a === b && v === 0);
  observe('_stoppedTransitLimit', 'body', (v, a) => a.jn === node && v === 0);
  return flags;
}

function addCar(t, lane, speed, parallel) {
  // Parallel control approaches FROM the bus side, two lanes to its right.
  const e = parallel ? incoming : opposite, dir = parallel ? -1 : 1;
  const target = parallel ? opposite : incoming;
  const s = parallel ? city.usableLength(e) - city.usableLength(opposite) + 4 : 4;
  const a = t._spawnCar(0, 0, 0, 0, { e, dir, lane, s, kind: 'sedan', initialSpeed: speed });
  Object.assign(a, { hire: false, lcCd: 5, route: [{ edge: target.id, dirSign: dir }] });
  t._decide(a);
  const d = a.decision;
  assert.deepEqual([d.node, d.tt, d.edge.id, d.dir, a.len, a.wid],
    [node, 'straight', target.id, dir, 4.7, 1.82]);
  assert(t._laneOK(a, d.tt));
  if (speed === 8) assert.equal(a.v, 8);
  return { a, e, dir, target, u: city.usableLength(e), lastV: a.v, wait: 0 };
}

async function replay({ name, skip = 0, at, lane, speed = 8, spacing, parallel, carFirst, seed }) {
  const Traffic = await freshTraffic(skip);
  const signals = new SignalSystem(city, 7331), t = new Traffic(null, city, signals, trafficOptions(7331));
  const ctx = { player: { ...city.nodes[node], ped: true, noHash: true }, weather: 'clear', timeOfDay: 12 };
  if (seed != null) assert.equal(t.spawnSeed, seed, 'wrong road RNG state after construction');
  assert(!signals.isSignalized(node));
  const g = t._routeGeo(line.id, false), L = g.lines.find(l => l.node === node);
  const start = g.stopAt.filter(p => p.s < L.s).at(-1);
  assert.deepEqual([start.stopId, L.edge, L.dirIn, L.edgeOut, L.dirOut, L.tt], [1541, 12101, -1, 4123, 1, 'left']);
  assert(Math.abs(L.s - start.s - 143.27346) < .001);
  const b = t._addBus(line, false, start.s, 0, 'b8', 'normal', { pace: 6, lane: 5, horn: 5 });
  b.ride = true; b.skipChance = 0;
  assert.deepEqual([b.len, b.wid, b.v, b.laneOffset, g.stopAt[b.stopIdx].stopId], [8, 2.3, 0, 0, 1543]);
  const flags = diagnostics(t, b, L), bus = {}, cars = [], errors = new Set();
  const check = (ok, why) => { if (!ok) errors.add(why); };
  const demand = spacing ? Array.from({ length: 48 / spacing }, (_, i) => ({ tick: (12 + spacing * i) * hz, lane: i % 3 }))
    : at == null ? [] : [{ tick: at * hz, lane }];
  let frame = 0, done = 0, preStop = 0, crossStop = 0, exitStop = 0, inStop = 0;
  let joint = 0, peakJoint = 0, dual = 0, pairedHold = 0, beforeBus = 0;
  let minGap = Infinity, depth = 0, hits = 0, hitsGranted = 0, firstHit, worst;
  let busBrake = 0, carBrake = 0, aligned, middle = false, offset, busNode;

  // Nose at the physical line, not the 0.3 m approach buffer or roadNode tag.
  // The two-metre rear guard is per owner; cleared subzones can be reused.
  function track(r, a, front, rear) {
    const rc = t.roadControl, granted = rc.isGranted(node, a.id);
    if (granted) r.grant ??= frame;
    else {
      const blocked = rc.get(node, a.id)?.blockedBy;
      if (blocked?.length) { r.blocker ??= blocked[0]; r.blocked = (r.blocked || 0) + 1; }
    }
    if (front >= 0 && !r.front) {
      r.front = frame;
      if (a === b) check(r.held, 'bus not granted before nose crossed');
    }
    if (rear >= 0) r.tail ??= frame;
    if (r.front && rear <= 2) {
      if (!granted) r.missing = (r.missing || 0) + 1;
      check(granted, a === b ? 'unprotected bus' : 'unprotected car');
    }
    if (rear > 2) {
      r.clear ??= frame;
      if (!rc.get(node, a.id)) r.release ??= frame;
      if (frame > r.clear) check(!rc.get(node, a.id), 'stale reservation after rear + 2 m');
    }
    r.held = granted;
  }

  function contact(a, other) {
    const d = gap(a, other), hit = obbOverlap(a, other);
    minGap = Math.min(minGap, d);
    if (!hit) return;
    hits++; firstHit ??= frame;
    if (other === b && t.roadControl.isGranted(node, a.id)) hitsGranted++;
    if (hit.depth > depth) {
      depth = hit.depth;
      worst = { t: seconds(frame), ids: [a.id, other.id], v: [round(a.v), round(other.v)],
        busS: round(b.s - L.s), carS: round(a.ts), grants: [t.roadControl.isGranted(node, a.id), bus.held] };
    }
  }

  for (let k = 0; k < 125 * hz; k++) {
    const due = demand[cars.length];
    // Preserve every request even if its lane is temporarily full. The ninth
    // live car stays below Traffic's automatic excess-population cull.
    if (due && due.tick <= k && t.cars.length < 9 && t.cars.every(a =>
      a.e !== opposite || a.mode !== 'lane' || Math.abs(a.lanePos - due.lane) > .9 || a.s > 22)) {
      const r = addCar(t, due.lane, speed, parallel);
      r.wait = k - due.tick;
      cars.push(r);
    }
    const prevV = b.v;
    flags.cross = flags.exit = flags.path = flags.body = false;
    signals.update(dt); t.update(dt, ctx); frame = k + 1;
    assert(t.buses.includes(b) && t.cars.length === cars.length - done, 'unexpected spawn or cull');
    const x = b.s - L.s, front = x + b.len / 2, rear = b.s - L.sExit - b.len / 2;
    assert(Number.isFinite(b.x + b.z + b.h + b.s + b.v));
    track(bus, b, front, rear);
    if (!bus.tail) busBrake = Math.max(busBrake, (prevV - b.v) / dt);
    if (front < 0) {
      if (Math.abs(b.laneOffset + incoming.laneWidth) < .06) middle = true;
      if (middle && Math.abs(b.laneOffset - L.offIn) < .06) aligned ??= -front;
      if (k > 10 * hz && b.v < .3) {
        preStop++; if (flags.cross) crossStop++; if (flags.exit) exitStop++;
      }
    } else if (rear < 0) {
      if (offset == null) { offset = b.laneOffset; beforeBus = done; }
      if (b.v < .3) inStop++;
      if (b.roadNode === node) busNode ??= frame;
      if (x >= 0 && b.s < L.sExit) {
        const jc = b._jc;
        check(jc?.L === L && jc.frozen && jc.offStart === -7 && jc.offEnd === 0, 'wrong bus connector');
        if (jc && !bus.arc) {
          bus.arc = frame;
          check(jc.pts.length === inner.length && inner.every((p, i) => p.x === jc.pts[i].x && p.z === jc.pts[i].z), 'not lane 0 to lane 0');
        }
      }
    }
    if (bus.tail === frame) check(b.roadEdge === exit.id && b.roadDir === 1, 'wrong bus exit');
    let stoppedTogether = false;
    for (const r of cars) {
      if (r.done) continue;
      const { a, e, u, target, dir } = r;
      assert(t.cars.includes(a) && Number.isFinite(a.x + a.z + a.h + a.v + a.s), 'lost or invalid car');
      const out = a.e !== e, turning = a.mode === 'turn' && a.jn === node;
      track(r, a, out || turning ? 1 : a.s + a.len / 2 - u, out ? a.s - a.len / 2 : -Infinity);
      carBrake = Math.max(carBrake, (r.lastV - a.v) / dt); r.lastV = a.v;
      if (a.v < .3) r.wait++;
      if (turning) {
        r.arc ??= frame;
        check(a.decision.tt === 'straight' && a.decision.edge === target && a.decision.dir === dir &&
          a.lane === a.outLane && t._laneOK(a, 'straight'), 'illegal straight path');
        if (b.roadNode === node) {
          if (bus.held && r.held) dual++;
          if (b.v < .03 && a.v < .03) stoppedTogether = true;
        }
      }
      contact(a, b);
      for (const other of t.cars) if (other.id < a.id) contact(a, other);
      if (out) {
        check(a.e === target && a.dir === dir, 'wrong car exit');
        if (a.s >= 25 && a.mode === 'lane' && a.e === target && a.dir === dir) {
          check(r.arc && r.tail && r.release, 'car removed before clearing');
          r.done = frame; done++;
        }
      }
    }
    peakJoint = Math.max(peakJoint, joint = stoppedTogether ? joint + 1 : 0);
    if (stoppedTogether && flags.path && flags.body) pairedHold++;
    // Check all pairs before removing even a fully cleared car.
    for (let i = t.cars.length - 1; i >= 0; i--) {
      if (cars.some(r => r.a === t.cars[i] && r.done === frame)) t._despawn(t.cars, i);
    }
    if (bus.clear && frame > bus.clear && done === demand.length && (!spacing || frame >= 60 * hz)) break;
  }

  const pending = t.roadControl.snapshot(node);
  check(hits === 0 && minGap > 0, 'body contact');
  check(aligned > 0 && Math.abs(offset + 7) < .06, 'illegal or incomplete approach lane changes');
  check(bus.front && bus.arc && busNode && bus.tail && bus.release, 'bus failed to clear');
  check(done === demand.length && !t.cars.length, 'demand not drained');
  check(!pending.granted.length && !pending.waiting.length, 'residual owners or waiters');
  if (spacing) {
    check(bus.grant < 60 * hz && bus.front < 60 * hz, 'starved until inflow ended');
    check(carBrake <= 8 && busBrake <= 5, 'hard integration clamp while queueing');
    check(cars.every(r => r.wait < 30 * hz), 'opposing traffic starved');
  }
  if (parallel) check(dual >= hz, 'independent lanes serialized');
  if (carFirst) check(cars[0]?.grant < bus.grant && cars[0]?.front < bus.front, 'opposing priority lost');
  if (!demand.length) check(preStop === 0 && inStop === 0 && bus.tail < 32 * hz, 'empty crossing delayed');
  const times = r => [r.grant, r.front, r.arc, r.tail, r.release].map(seconds);
  return { name, seed: t.spawnSeed, bus: times(bus), car: demand.length === 1 && cars.length ? times(cars[0]) : undefined,
    nodeAt: seconds(busNode), alignedM: round(aligned), off: round(offset), preStop: seconds(preStop),
    crossStop: seconds(crossStop), exitStop: seconds(exitStop), inStop: seconds(inStop), joint: seconds(peakJoint),
    pairedHold: seconds(pairedHold), dual: seconds(dual), busNoGrant: bus.missing || 0,
    blocked: [bus.blocker ?? null, seconds(bus.blocked || 0), cars.find(r => r.blocker)?.blocker ?? null],
    minGap: round(minGap), hits, hitsGranted, depth: round(depth), firstHit: seconds(firstHit), worst,
    cars: [demand.length, cars.length, done], beforeBus, maxCarWait: seconds(Math.max(0, ...cars.map(r => r.wait))),
    brake: [round(busBrake), round(carBrake)], end: seconds(frame), issues: [...errors] };
}

const trials = [
  { name: 'empty' },
  { name: 'lock', skip: 7604, seed: 3141622584, lane: 1, at: 18.5 },
  { name: 'overlap', skip: 13947, seed: 765850629, lane: 2, at: 19.5 },
  { name: 'opposing-first', carFirst: true, lane: 0, at: 12 },
  { name: 'parallel', parallel: true, lane: 2, at: 17.5 },
  { name: 'flow-3s', spacing: 3 },
  { name: 'flow-2s', spacing: 2 },
];
console.log(`1213 ${baseline ? 'baseline' : 'verify'} 60 Hz; bus/car=[grant,nose,arc,tail,release] s, cars=[requested,admitted,exited], brake=[bus,car] m/s²`);
const failures = [];
async function run(spec, quiet = false) {
  const result = await replay(spec);
  if (!quiet || result.hits || (!baseline && result.issues.length)) console.log(JSON.stringify(result));
  if (result.issues.length) failures.push(`${result.name}: ${result.issues.join(', ')}`);
  return result;
}
for (const spec of trials) await run(spec);
if (process.argv.includes('--scan')) {
  // Independent stream per case, including the two exact witness states.
  let count = 0, contacts = 0, stalled = 0;
  for (const speed of [4, 8, 10]) for (const lane of [0, 1, 2]) {
    for (const at of [15, 16, 17, 18, 18.5, 19, 19.5, 20, 20.5, 21, 22, 23, 24]) {
      const r = await run({ name: `scan-${lane}-${at}-${speed}`, skip: [0, 7604, 13947][lane], lane, at, speed }, true);
      count++; if (r.hits) contacts++; if (!r.bus[3] || !r.cars[2]) stalled++;
    }
  }
  console.log(JSON.stringify({ count, contacts, stalled }));
}
if (!baseline) assert.equal(failures.length, 0, failures.join('\n'));
