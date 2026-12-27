// 真实线网：对向站台选择必须计入两端步行、信号、候车，不能克隆一名乘客或隔空上车。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { PassengerSystem } from '../src/passengers.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { platformAccess } from '../src/platform_access.js';
import { planTrips } from '../src/transit_plan.js';
import { WorldQuery } from '../src/explore/world_query.js';
import { MetroRide } from '../src/explore/metro_ride.js';

const city = buildCity(), S = city.stops, access = platformAccess(city);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const select = (c, hour = 8) => platformAccess(c).choose(1227, 456, hour, { eligible: new Set([41]) });
const choice = select(city), { bus, original, egress } = choice, first = choice.access;
assert.deepEqual([S[1227].name, S[456].name], ['百合华庭东', '锦绣府东']);
assert.deepEqual([original.lineId, original.stops, original.wait], [41, 18, 30]);
assert.deepEqual([bus.lineId, bus.rev, bus.fromStopId, bus.toStopId, bus.directionName, bus.stops, bus.wait],
  [81, true, 1228, 457, '北岗镇南门', 3, 24]);
assert.deepEqual([first.cw.node, first.cw.edge, first.signal, egress.cw.node, egress.cw.edge, egress.signal],
  [1302, 542, false, 1027, 12304, true]);
assert.equal(Math.round(first.dist), 273);
assert.equal(Math.round(egress.dist), 474);
assert.equal(Math.round(original.dist), 7545);
assert.equal(Math.round(bus.dist), 2841);
// The unmodified 2702 baseline measured 18 stops and 351.5436s benefit.
assert.equal(Math.round(choice.originalTime - choice.time), 352);
assert.equal(select(city, 2), null);
assert.equal(select({ ...city, crosswalks: [] }), null);
assert.equal(select({ ...city, edges: city.edges.map(e => e.id === S[1227].edge ? { ...e, bridge: true } : e) }), null);
assert.equal(select({ ...city, edges: city.edges.map(e => e.id === S[457].edge ? { ...e, barrier: true } : e) }), null);
for (const edit of [{ pair: 456 }, { name: '错误同名站' }, { y: 5 }, { dirSign: -1 }, { edge: 542 }]) {
  const stops = S.slice(); stops[1228] = { ...S[1228], ...edit };
  assert.equal(select({ ...city, stops }), null);
}
assert.equal(select({ ...city, lines: city.lines.map(l => [14, 81].includes(l.id) ? { ...l, headway: 14400 } : l) }), null);

// 城市通与实际乘客共用路径；尚未过街、红灯和已下车时的地面引导不能跳步。
const plans = planTrips(city, { from: S[1227], dest: { ...S[456], stopId: 456 }, hour: 8 });
const plan = plans.find(p => p.sig === 'b81');
assert.equal(plan.tag, '过街直达');
const actualBus=plan.legs.find(l=>l.type==='bus');
assert.equal(actualBus.waitSource,'班表');
assert(Math.abs(plan.time-choice.time+bus.wait-actualBus.wait)<1e-6);
assert.deepEqual(plan.legs.filter(l => l.crossing).map(l => l.crossing), [first, egress]);
assert(plans.some(p => p.sig === 'b41'));
const G = { city, phone: { _selectedPlan: plan, _navMode: 'transit' }, player: S[1227], xcam: { yaw: 0 } };
const hud = Object.assign(Object.create(MetroRide.prototype), { G });
const guide = pt => { G.player = pt; return hud.footGuide(G)?.text; };
assert.match(guide(S[1227]), /新华路.*斑马线/);
for (const pt of first.points.slice(1, -1)) guide(pt);
assert.match(guide(S[1228]), /等候.*北岗镇南门/);
G.state = { name: 'busPassenger', bus: { lineId: 81, rev: true, curStop: 457, state: 'dwell' } };
assert.match(guide(S[457]), /本站下车/);
G.state = { name: 'onFoot' };
G.signals = { pedState: () => ({ walk: false }) };
assert.match(guide(S[457]), /斑马线/);
for (const pt of egress.points.slice(1, egress.crossIndex)) guide(pt);
assert.match(guide(egress.points[egress.crossIndex]), /红灯/);
G.signals.pedState = () => ({ walk: true });
assert.match(guide(egress.points[egress.crossIndex]), /沿斑马线/);
for (const pt of egress.points.slice(egress.crossIndex + 1, -1)) guide(pt);
assert.equal(guide(S[456]), undefined);

// 从原有客流抽取一人，实际跑两次过街、前门上车和后门下车。模拟到站，不靠瞬移完成步行。
const cfg = { passengerRate: 0, timeScale: 4, maxPeds: 0, maxBuses: 0, maxCars: 0, maxBikes: 0 };
const signals = new SignalSystem(city), pax = new PassengerSystem(null, city, cfg), traffic = new Traffic(null, city, signals, cfg);
pax.setWalkingTraffic(traffic); traffic._paxSys = pax;
let p;
for (let i = 0; i < 10000; i++) {
  p = pax._newPax(1227, 8, false);
  if (p?.dest === 456 && p.lines.has(41)) break;
}
assert.equal(p.dest, 456); assert(p.lines.has(41));
const generated = pax.stats.spawned, events = [], onEvent = ev => events.push(ev);
pax._onEvent = onEvent;
pax._enqueueDemand(p, 8);
assert.deepEqual([p.originStop, p.goalStop, p.dest, p.direction, ...p.lines], [1227, 456, 457, true, 81]);
assert.equal(pax.waitingAt(1227), 0);
assert.equal(pax._incoming[1228], 1);
const walk = route => {
  const key = route.cw.node + ':' + route.cw.edge;
  const state = traffic._cwState(key);
  if (!route.signal) state.hold = traffic.time + 130;
  let occupied = false, held = false;
  for (let n = 0; n < 7000 && pax.accessWalkers.length; n++) {
    assert.equal(pax.waitingAt(1228, 81), 0);
    const before = { x: p.x, z: p.z };
    traffic.time += .1; signals.update(.1); pax._tickAccess(.1);
    assert(dist(before, p) <= .321, '过街必须按行人步速移动');
    const occ = traffic.cwOcc.get(key) || 0;
    if (state.hold > traffic.time) {
      assert.equal(occ, 0);
      if (pax.accessWalkers[0]?.crossing?.mode === 'waitCross') held = true;
    }
    if (occ) { assert.equal(occ, 1); occupied = true; }
  }
  if (!route.signal) assert(held);
  assert(occupied); assert.equal(traffic.cwOcc.get(key), 0); assert.equal(state.peds.length, 0);
  assert.equal(pax.accessWalkers.length, 0);
  assert(dist(p, S[route.to]) < .01);
};
walk(first);
assert.equal(pax._incoming[1228], 0);
assert.equal(pax.waitingAt(1228, 81), 1);
assert.equal(pax.waitingAt(1228, 14), 0);
assert(!pax._canApproach(p, { bus: { lineId: 81, rev: false } }));
const vehicle = traffic._addBus(city.lines[81], true, 5);
const dwell = (sid, waitingState) => {
  const k = vehicle.geo.stopAt.findIndex(q => q.stopId === sid);
  Object.assign(vehicle, { state: 'dwell', stopIdx: k, curStop: sid, s: vehicle.geo.stopAt[k].s });
  traffic._placeBus(vehicle); pax.busArrive(vehicle, sid); pax.busDoors(vehicle, true);
  for (let n = 0; n < 150 && p.state !== waitingState; n++) pax.update(.1, { timeOfDay: 8, player: S[sid], onEvent });
  assert.equal(p.state, waitingState);
};
dwell(1228, 'onboard');
assert(vehicle.passengers.includes(p)); assert.equal(pax.waitingAt(1228), 0);
pax.busDepart(vehicle);
dwell(457, 'egress');
assert(!vehicle.passengers.includes(p));
walk(egress);
assert.equal(p.state, 'arrived');
assert.equal(pax.stats.spawned, generated);
for (const kind of ['paxChoice', 'paxPlatform', 'board', 'alight', 'paxDestination'])
  assert.equal(events.filter(e => e.type === kind).length, 1, kind);
assert.equal(events.find(e => e.type === 'paxDestination').stopId, 456);

// 逐米核对高峰具有过街收益的实际站台路线，碰撞、路面和斑马线都必须通过。
const world = new WorldQuery(city), paths = new Set();
for (const l of city.lines) {
  if (l.pilotExpress) continue;
  const eligible = new Set([l.id]);
  for (const seq of l.stopsBack.length ? [l.stops, l.stopsBack] : [l.stops]) {
    for (const [i, f] of seq.entries()) for (const [j, t] of seq.entries()) {
      if (f === t || !l.loop && j <= i) continue;
      const opt = access.choose(f, t, 8, { eligible });
      if (opt?.access) paths.add(opt.access);
      if (opt?.egress) paths.add(opt.egress);
    }
  }
}
assert(paths.has(first) && paths.has(egress));
// 还要覆盖平峰、夜间、临近末班时可能出现的备选路径，不以早高峰抽样代替安全性检验。
const candidates = S.map(s => access.crossing(s.id)).filter(Boolean);
assert.equal(access.crossing(400), null); // 西郊路横道与立交护栏冲突
for (const r of candidates) for (let j = 1; j < r.points.length; j++) {
  const a = r.points[j - 1], b = r.points[j], n = Math.max(1, Math.ceil(dist(a, b)));
  for (let i = 0; i <= n; i++) {
    const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
    assert(!world.moveCircle(x, z, x, z, .4, .15).blocked, '通路受阻: ' + r.from);
    assert(world.surface(x, z, .15).kind === 'walk' || world.crosswalkAt(x, z, 0, .15), '横穿行车道: ' + r.from);
  }
}

// 快15只分流已有需求。对照组只移除试点，保留后续新增的常规线及其 ID，避免把新区客流变化误判为试点新增需求。
if (city.lines[121]?.pilotExpress) {
  const { PassengerSystem: Before } = await import('../src/passengers.js?before');
  const { PassengerSystem: After } = await import('../src/passengers.js?after');
  const base = { ...city, lines: city.lines.map(l => l.id === 121 ? null : l), stops: S.map(s => ({ ...s, lines: s.lines.filter(id => id !== 121) })) };
  const before = new Before(null, base), after = new After(null, city);
  before.update(.1, { timeOfDay: 8 }); after.update(.1, { timeOfDay: 8 });
  assert.deepEqual(before._acc, after._acc);
  assert.equal(before.stats.spawned, after.stats.spawned);
  for (const sid of [...city.lines[121].stops, ...city.lines[121].stopsBack]) {
    for (let i = 0; i < 50; i++) {
      const a=before._newPax(sid,8,false), b=after._newPax(sid,8,false);
      if(a&&b)assert.notEqual(a,b);
      const project=p=>p && Object.fromEntries(Object.entries(p.toJSON()));
      assert.deepEqual(project(a),project(b));
    }
  }
  const fast = hour => access.choose(331, 423, hour, { eligible: new Set([13]) });
  assert.equal(fast(8)?.bus.lineId, 121);
  assert.notEqual(fast(12)?.bus.lineId, 121);
}
console.log('OK: single-demand crossing, real doors, signals, City Pass and', paths.size, 'peak paths;', candidates.length, 'validated walking paths');
