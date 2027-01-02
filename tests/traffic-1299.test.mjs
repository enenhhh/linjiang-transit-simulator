// node tests/traffic-1299.test.mjs [--baseline]
// 1299 新华路 × 二环路. Physical seconds throughout, including timetable delays.
// --baseline runs the same trials on 0104 but only reports the observed outcomes.
import assert from 'node:assert/strict';
import { trafficCity, freshTraffic, trafficOptions } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { getApproachLanes } from '../src/lane_rules.js';
import { TramNetwork } from '../src/tram/network.js';
import { limits, stops, tramBodyParts } from '../src/tram/ops.js';
import { restriction } from '../src/tram/priority.js';
import { WorldQuery } from '../src/explore/world_query.js';
import { obbOverlap } from '../src/physics.js';

const baseline = process.argv.includes('--baseline');
const node = 1299, edge = 11242, hz = 60, dt = 1 / hz, duration = 600;
const city = trafficCity({ depots: true }), gate = limits.find(g => g.node === node);
const stopLine = Math.max(gate.turn ? 36 : 23, city.nodes[node].surfaceRadius) + 16;
const round = v => Number.isFinite(v) ? +v.toFixed(4) : null;
const seconds = ticks => ticks == null ? null : round(ticks / hz);
const progress = train => (train.s - gate.s) * train.dir;
const permitted = train => train.priority?.node === node && train.priority.ready === true;
const observer = { ...city.nodes[node], ped: true, noHash: true };
const errors = new Set();
function check(ok, message) { if (!ok) errors.add(message); }
assert.equal(stopLine, 52);
assert.deepEqual([...city.nodes[node].edges].sort((a,b) => a-b), [9902, 9903, 11242, 11441]);

async function simulation(rail, hour = 8, scale = 4) {
  const Traffic = await freshTraffic();
  const c = hour === 8 ? city : trafficCity();
  const signals = new SignalSystem(c, 7331);
  const t = new Traffic(null, c, signals, { ...trafficOptions(), timeScale: scale,
    timeMode: hour === 8 ? 'auto' : 'fixed', busPriority: true });
  if (rail) {
    t.trams = new TramNetwork(t);
    t.trams.view.update = () => {}; // No renderer; Traffic.update owns tick and syncSchedule.
    t.trams.seed(hour, scale);
  }
  const ctx = { player: observer, weather: 'clear', timeOfDay: hour, grip: 1 };
  function step(frame, player = observer) {
    ctx.player = player;
    if (hour === 8) ctx.timeOfDay = hour + (frame - 1) * scale * dt / 3600;
    signals.update(dt);
    t.update(dt, ctx);
  }
  return { t, signals, net: t.trams, step };
}

// Spans are half-open tick intervals. Keep edge-censored samples, but do not
// count an incomplete first/last observation as proof of an internal short phase.
class Windows {
  spans = [];
  sample(frame, open) {
    if (open) this.start ??= frame;
    else if (this.start != null) {
      this.spans.push([this.start, frame]);
      this.start = null;
    }
  }
  report(minimum) {
    const end = duration * hz + 1;
    this.sample(end, false);
    let total = 0, effective = 0, full = 0, last = 1, lastService = 1, gap = 0, serviceGap = 0;
    const spans = this.spans.map(([a,b]) => {
      const n = b - a, boundary = a === 1 ? 'start' : b === end ? 'end' : null;
      total += n;
      gap = Math.max(gap, a - last);
      last = b;
      if (n >= minimum * hz) {
        effective += n;
        if (!boundary) full++;
        serviceGap = Math.max(serviceGap, a - lastService);
        lastService = b;
      }
      const span = [seconds(a), seconds(n)];
      if (boundary) span.push(boundary);
      return span;
    });
    return { spans, total: seconds(total), effective: seconds(effective), full,
      maxClosed: seconds(Math.max(gap, end - last)),
      maxNoService: seconds(Math.max(serviceGap, end - lastService)) };
  }
}

// A restriction belongs to an approach AND a turn, not to the node as a whole.
function vehicleLight(signals, id, turn, prev) {
  const raw = signals.rawState(node, id, turn), display = signals.getState(node, id, turn);
  const held = !!restriction(signals.tramLocks?.get(node), id, turn);
  const red = raw.color === 'red', unknown = raw.countdownKnown === false;
  if (prev.color === 'red' && raw.color === 'yellow') prev.redYellow++;
  if (held) prev.held++;
  if (held && raw.color === 'green') prev.unsafe++;
  if (red && held && display.remain === 1) prev.redOne++;
  if (unknown) prev.unknown++;
  if (raw.color !== display.color || !Number.isFinite(raw.remain) ||
      (held && red && !unknown) || (unknown && (!red || raw.remain <= 0 || display.remain !== null)) ||
      (!unknown && display.remain !== Math.ceil(raw.remain))) prev.badCountdown++;
  prev.color = raw.color;
  return raw.color;
}
function lightCounters() {
  return { held: 0, unknown: 0, redOne: 0, badCountdown: 0, redYellow: 0, unsafe: 0 };
}
function lightReport(key, counts) {
  const { held, unknown, redOne, badCountdown, redYellow, unsafe } = counts;
  check(!redYellow, `${key}: red to yellow`);
  check(!unsafe, `${key}: conflicting green`);
  check(!badCountdown && !redOne, `${key}: false or inconsistent countdown`);
  return { held: seconds(held), unknown: seconds(unknown), redOne: seconds(redOne),
    badCountdownTicks: badCountdown, redYellow, unsafe };
}

function approach(id) {
  const e = city.edges[id], width = city.edgeHalfWidth(e) * 2;
  const ap = getApproachLanes(city, e, e.b === node ? 1 : -1);
  const turns = [...new Set(ap.exits.map(exit => exit.turn))].map(turn =>
    ({ turn, green: new Windows(), counts: lightCounters() }));
  assert(turns.some(m => m.turn === 'straight'));
  assert(city.crosswalks.some(c => c.node === node && c.edge === id));
  const walk = new Windows();
  let planned = 0, plannedWalk = 0, lastWalk, minClearance = Infinity, unsafeWalk = 0, badWalkClock = 0;
  function sample(frame, signals, plain) {
    if (plain.rawState(node, id).color === 'green') planned++;
    if (plain.pedState(node, id).walk) plannedWalk++;
    const p = signals.pedState(node, id);
    const held = restriction(signals.tramLocks?.get(node), id, 'walk');
    if (held && p.walk) unsafeWalk++;
    if ((held || p.countdownKnown === false) && p.displayRemain !== null) badWalkClock++;
    walk.sample(frame, p.walk);
    if (p.walk) lastWalk = frame;
    for (const m of turns) {
      const green = vehicleLight(signals, id, m.turn, m.counts) === 'green';
      m.green.sample(frame, green);
      // Last allowed start, not the start of WALK. Yellow and all-red count
      // towards crossing time, but an early opening of any incoming lane does not.
      if (green && lastWalk != null) minClearance = Math.min(minClearance, (frame - lastWalk) * dt);
    }
  }
  function report(cycle) {
    const roads = {};
    for (const { turn, green, counts } of turns) {
      const key = `${id}:${turn}`, service = green.report(12);
      roads[turn] = { ...service, ...lightReport(key, counts) };
      check(service.maxNoService <= (turn === 'straight' ? cycle : 2 * cycle) + dt, `${key}: starved`);
      if (turn === 'straight') {
        const compatible = id === 9903 || id === 11441;
        check(service.effective >= planned * dt * (compatible ? .90 : .50), `${key}: insufficient effective green`);
      }
    }
    const ped = walk.report(6);
    check(ped.full >= 3 && ped.maxNoService <= 2 * cycle + dt, `${id}: insufficient WALK service`);
    check(!unsafeWalk && !badWalkClock, `${id}: unsafe WALK or false wait`);
    check(Number.isFinite(minClearance) && minClearance + 1e-8 >= width, `${id}: incomplete pedestrian clearance`);
    return { plannedGreen: seconds(planned), roads, walk: { ...ped, planned: seconds(plannedWalk),
      unsafeWalk, badWalkClock, requiredClearance: width, minClearance: round(minClearance) } };
  }
  return { id, sample, report };
}

// A signal board can serve several trains. It cannot substitute for the
// specific train's authority on the tick that its centre crosses the stop line.
function authorized(net, train) {
  return permitted(train) && (baseline && !net.gateAspect || net.gateAspect?.(node, train.dir) === 2);
}
async function timetable() {
  const { t, signals, net, step } = await simulation(true);
  const plain = new SignalSystem(city, 7331), cycle = plain.nodes.get(node).cycle;
  const approaches = city.nodes[node].edges.map(approach), journeys = new Map();
  const total = duration * hz;
  let unauthorized = 0;
  for (let frame = 1; frame <= total; frame++) {
    plain.update(dt);
    step(frame);
    for (const a of approaches) a.sample(frame, signals, plain);
    for (const train of net.live) {
      const s = progress(train);
      let r = journeys.get(train.tripId);
      if (!r) {
        if (s < -210 || s > 0) continue;
        assert(train.tripId && net.runs.has(train.tripId));
        r = { trip: train.tripId, dir: train.dir, approach: frame, coldInside: s > -stopLine, prev: s };
        journeys.set(r.trip, r);
      }
      if (r.clear) continue;
      // The cab can still be showing the previous gate when 1299 receives its claim.
      if (train.priority?.node === node || net.locks.get(node)?.claims?.has(train)) r.request ??= frame;
      if (r.prev <= -stopLine && s > -stopLine) {
        r.entry = frame;
        if (!authorized(net, train)) unauthorized++;
      }
      if (r.prev <= 0 && s > 0) r.center = frame;
      if (s > 55) r.clear = frame; // 36 m envelope + 15 m tail + 4 m margin
      r.prev = s;
    }
  }
  const directions = {};
  for (const dir of [1, -1]) {
    const next = dir > 0 ? 16 : 15;
    assert((stops[next].s - gate.s) * dir > 0);
    const runs = [...net.runs.values()].filter(run => run.dir === dir);
    const trips = [...journeys.values()].filter(r => r.dir === dir).map(r => {
      const run = net.runs.get(r.trip), call = run.stops?.[next];
      if (r.approach <= total - 120 * hz) check(r.center && r.clear, `${r.trip}: did not clear 1299`);
      if (r.clear && !r.coldInside) check(r.entry, `${r.trip}: missing stop-line crossing`);
      return { trip: r.trip, coldInside: r.coldInside, approach: seconds(r.approach), request: seconds(r.request),
        entry: seconds(r.entry), center: seconds(r.center), clear: seconds(r.clear),
        nextArrival: round((call?.arrivedAt - 8 * 3600) / run.scheduleScale), delay: round(call?.delaySec / run.scheduleScale) };
    });
    const cleared = trips.filter(r => r.center != null && r.clear != null).length;
    const arrivals = trips.filter(r => r.nextArrival != null).length;
    check(cleared >= (dir === 1 ? 4 : 8), `T1 ${dir}: lost throughput vs 0104`);
    check(arrivals >= cleared - 1 && arrivals > 0, `T1 ${dir}: did not reach next station`);
    check(runs.every(run => run.state !== 'cancelled'), `T1 ${dir}: cancelled service`);
    directions[dir] = { scheduled: runs.length, completed: runs.filter(r => r.state === 'completed').length,
      pending: runs.filter(r => r.state === 'pending').length, cleared, arrivals, next: stops[next].name, trips };
  }
  check(!unauthorized, 'timetable: unauthorized tram entry');
  const result = { cycle: round(cycle), approaches: Object.fromEntries(approaches.map(a => [a.id, a.report(cycle)])),
    unauthorized, directions };
  // Freeze all 600 s metrics first. A tail cleared in the last seconds may
  // have its scheduled stop outside the window; follow only those same runs.
  const pending = [...journeys.values()].filter(r => r.clear &&
    !Number.isFinite(net.runs.get(r.trip).stops?.[r.dir > 0 ? 16 : 15]?.arrivedAt));
  result.afterWindow = [];
  for (let frame = total + 1; pending.length && frame <= total + 120 * hz; frame++) {
    step(frame);
    for (let i = pending.length - 1; i >= 0; i--) {
      const { trip, dir } = pending[i], run = net.runs.get(trip);
      const call = run.stops?.[dir > 0 ? 16 : 15];
      if (!Number.isFinite(call?.arrivedAt)) continue;
      result.afterWindow.push({ trip, dir, planned: round((call.planned - 8 * 3600) / run.scheduleScale),
        actual: round((call.arrivedAt - 8 * 3600) / run.scheduleScale), delay: round(call.delaySec / run.scheduleScale) });
      pending.splice(i, 1);
    }
  }
  for (const r of pending) check(false, `${r.trip}: no next stop after 120 s of follow-up`);
  t.dispose();
  return result;
}

function contact(actor, train) {
  return tramBodyParts(train).some(p => obbOverlap(actor, { ...p, y: 0, len: 10, wid: 2.56, height: 3.4 }));
}
async function community7(rail) {
  const { t, net, signals, step } = await simulation(rail);
  const positions = new Map(net?.live.map(train => [train, progress(train)]));
  let entries = 0, unauthorized = 0;
  const g = t._routeGeo(41, false), L = g.lines.find(x => x.node === node);
  assert.deepEqual([L.edge, L.dirIn, L.edgeOut, L.dirOut, L.tt], [edge, 1, 9903, 1, 'straight']);
  let b, front, tail, firstGreen, entryLight, stopped = 0, hits = 0, held = 0, redOne = 0;
  const counts = lightCounters();
  for (let frame = 1; frame <= 210 * hz; frame++) {
    if (frame === 75 * hz + 1) {
      b = t._addBus(city.lines[41], false, L.s - 18, 0, 'b8', 'normal', { pace: 6, lane: 5, horn: 5 });
      Object.assign(b, { ride: true, v: 4, skipChance: 0 });
      assert.deepEqual([b.len, g.stopAt[b.stopIdx].stopId], [8, 462]);
    }
    step(frame);
    if (net) for (const train of net.live) {
      const s = progress(train);
      if (positions.get(train) <= -stopLine && s > -stopLine) {
        entries++;
        if (!authorized(net, train)) unauthorized++;
      }
      positions.set(train, s);
    }
    const color = vehicleLight(signals, edge, L.tt, counts);
    if (!b) continue;
    if (net?.nearbyCars.some(train => contact(b, train))) hits++;
    if (!front) {
      if (b.v < .3) stopped++;
      if (color === 'green') firstGreen ??= frame;
      if (restriction(net?.locks.get(node), edge, L.tt)) {
        held++;
        if (color === 'red' && signals.getState(node, edge, L.tt).remain === 1) redOne++;
      }
      if (b.s + b.len / 2 > L.s) { front = frame; entryLight = color; }
    }
    if (b.s - b.len / 2 > L.sExit) { tail = frame; break; }
  }
  check(front && tail > front && entryLight === 'green', `社区7 rail=${rail}: missing legal passage`);
  check(!hits && !t.stats.redRuns, `社区7 rail=${rail}: collision or red run`);
  check(!unauthorized && (rail ? entries > 0 : entries === 0), `社区7 rail=${rail}: missing or unauthorized tram entry`);
  const result = { rail, tramEntries: entries, unauthorized, firstGreen: seconds(firstGreen),
    front: seconds(front), tail: seconds(tail), entryLight,
    stopped: seconds(stopped), heldBeforeEntry: seconds(held), redOneBeforeEntry: seconds(redOne),
    obbHitTicks: hits, redRuns: t.stats.redRuns, signal: lightReport(`社区7 rail=${rail}`, counts) };
  t.dispose();
  return result;
}

async function crossing() {
  const { t, net, step } = await simulation(true, 0, 1);
  const train = net.add(16, -1, true, true);
  assert(train);
  const player = { x: 3536.2813, z: 4367.7686, y: 0, h: 0, speed: 0, height: 1.8, len: .6, wid: .6, ped: true };
  const query = new WorldQuery(city), cw = query.crosswalkAt(player.x, player.z, .4, player.y);
  assert.equal(query.surface(player.x, player.z, player.y).kind, 'road');
  const key = `${cw.node}:${cw.edge}`;
  assert.equal(key, '1299:11441');
  let request, stopped, released, firstPermit, entry, center, clear, intrusion;
  let minGap = Infinity, unauthorized = 0, occupiedPermit = 0, hits = 0, held = 0;
  for (let frame = 1; frame <= (60 + 450 + 120) * hz; frame++) {
    const present = request == null || frame <= request + 450 * hz;
    const before = progress(train);
    t.setPlayerCrosswalk(present ? key : null);
    step(frame, present ? player : observer);
    assert.equal(t.cwOcc.get(key) || 0, +present);
    const s = progress(train);
    if (train.priority?.node === node || net.locks.get(node)?.claims.has(train)) request ??= frame;
    if (present) {
      if (request != null && frame > request) held++;
      minGap = Math.min(minGap, -s - stopLine);
      if (s > -stopLine) intrusion ??= frame;
      if (request != null && frame > request && s <= -stopLine && train.v < .01 && train.phase === 'run') stopped ??= frame;
      if (permitted(train) || net.gateAspect?.(node, train.dir) === 2) occupiedPermit++;
      if (contact(player, train)) hits++;
    } else {
      released ??= frame;
      if (permitted(train)) firstPermit ??= frame;
    }
    if (before <= -stopLine && s > -stopLine) {
      entry ??= frame;
      if (!authorized(net, train)) unauthorized++;
    }
    if (s > 0) center ??= frame;
    if (s > 55) clear ??= frame;
    if (released && clear) break;
  }
  check(request && stopped && held === 450 * hz, 'crosswalk: missing 450 s stopped-train challenge');
  check(!intrusion && minGap >= 0 && !occupiedPermit && !unauthorized, 'crosswalk: tram proceeded without clearance');
  check(!hits, 'crosswalk: player/tram overlap');
  check(released && firstPermit >= released && entry >= firstPermit && center > entry && clear > center &&
    clear - released <= 120 * hz, 'crosswalk: no authorized recovery after player left');
  const since = tick => seconds(tick - request);
  const result = { key, request: seconds(request), held: seconds(held), stoppedAfterRequest: since(stopped),
    minGap: round(minGap), intrusionAfterRequest: since(intrusion), occupiedPermit, unauthorized, obbHitTicks: hits,
    entryAfterRequest: since(entry), centerAfterRequest: since(center), permitAfterRelease: seconds(firstPermit - released),
    clearAfterRequest: since(clear), clearAfterRelease: clear >= released ? seconds(clear - released) : null,
    hardGuards: train.guards || 0 };
  t.dispose();
  return result;
}

const schedule = await timetable();
const without = await community7(false), withTram = await community7(true);
const extra = without.front == null || withTram.front == null ? null : round(withTram.front - without.front);
check(extra != null && extra <= 80, '社区7: more than 80 s additional delay');
const pedestrian = await crossing();
console.log(JSON.stringify({ node, hz, duration, baseline, schedule, community7: { without, withTram, extra }, pedestrian }));
if (!baseline) assert.deepEqual([...errors], []);
