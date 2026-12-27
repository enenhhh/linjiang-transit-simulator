import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildCity, installRoadGeometry } from '../src/city.js';
import { getTurnExits } from '../src/lane_rules.js';
import { planRoad } from '../src/road_nav.js';
import { SignalSystem } from '../src/signals.js';
import { defaults } from '../src/settings.js';
import { Traffic } from '../src/traffic.js';
import { OnFootState } from '../src/explore/state_foot.js';

const city = buildCity(20261029), signals = new SignalSystem(city);
const { edges, stops } = city;
const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-6, msg ?? (a + ' != ' + b));
const keys = new Set([...signals.nodes].filter(([, s]) => s.pedOnlyB).map(([n]) => n));
assert.equal(keys.size, 19);
const marked = city.crosswalks.filter(c => signals.isSignalized(c.node));
const protectedCw = marked.filter(c => keys.has(c.node));
assert.equal(protectedCw.length, 60);
assert.equal(signals.stats.coordNodes, 0, '不在此轮开启全城绿波');
const setPhase = (s, t) => { signals.time = s.cycle - s.offset + t; };
const hud = cw => OnFootState.prototype.pedSignal.call({ G: { signals }, near: { cw: { cw } } });

// 所有带信号的实体斑马线：一周期内有放行、清空及车辆正常绿灯，路口实灯与 AI 同色。
for (const cw of marked) {
  const s = signals.nodes.get(cw.node);
  const A = s.groups.get(cw.edge) === 'A';
  const t = A ? s.gA + s.Y + s.R : 0;
  const clearance = Math.max(4, cw.len - s.Y - s.R);
  const duration = (A ? s.gB : s.gA) - clearance;
  assert(duration > 0, '无起步时间 ' + cw.node + ':' + cw.edge);
  setPhase(s, t + 0.01);
  const ps = signals.pedState(cw.node, cw.edge);
  assert(ps.walk && ps.remain > 3);
  assert.equal(signals.getState(cw.node, cw.edge).color, 'red');
  near(hud(cw).remain, duration - 0.01);
  setPhase(s, t + duration - 0.01);
  assert(signals.pedState(cw.node, cw.edge).walk);
  assert(signals.rawState(cw.node, cw.edge).remain >= cw.len);
  setPhase(s, t + duration + 0.01);
  assert.equal(hud(cw).walk, false);
  near(hud(cw).remain, s.cycle - duration - 0.01);
  setPhase(s, (A ? 0 : s.gA + s.Y + s.R) + 0.1);
  assert(!signals.pedState(cw.node, cw.edge).walk);
  assert.equal(signals.getState(cw.node, cw.edge).color, 'green');
}
const t = new Traffic(null, city, signals, { ...defaults });
let slowCrossings = 0;
for (const cw of protectedCw) {
  const s = signals.nodes.get(cw.node);
  const begin = s.gA + s.Y + s.R;
  const duration = s.gB - Math.max(4, cw.len - s.Y - s.R);
  assert(duration >= 6 && s.gA >= 18);
  assert([...s.groups.values()].every(g => g === 'A'));
  // 两周期 10 Hz，整个行人窗口所有车辆必须是红灯，不是仅检查当前横断面。
  for (let i = 0; i < 20 * s.cycle; i++) {
    setPhase(s, (i + 0.25) / 10);
    const ps = signals.pedState(cw.node, cw.edge);
    if (!ps.walk) continue;
    assert.equal(signals.extendGreen(cw.node, cw.edge, 4), 0);
    for (const edge of s.groups.keys()) assert.equal(signals.getState(cw.node, edge).color, 'red');
  }
  setPhase(s, begin + 0.5);
  signals.setTimeScale(2);
  near(hud(cw).remain, (duration - 0.5) / 2);
  signals.setTimeScale(1);
  // 以 AI 真实最低步速 1.1 m/s 在最晚可起步时刻下场，两个方向均完整走过人行道。
  for (const sd of [-1, 1]) {
    setPhase(s, begin + duration - 0.01);
    const e = edges[cw.edge], u = city.nodeRadius(cw.node) - 3;
    const p = { e, node: cw.node, sd, du: e.a === cw.node ? -1 : 1,
      u: e.a === cw.node ? u : e.length - u, life: 600, phase: 0, mode: 'waitCross',
      vw: 1.1, wait: 0, v: 0, latOff: 0, x: cw.x, z: cw.z, h: 0 };
    t._updatePed(p, 0.05, {});
    assert.equal(p.mode, 'cross');
    for (let j = 0; j < 1200 && p.mode === 'cross'; j++) {
      t.time += 0.05;
      signals.update(0.05);
      assert.equal(signals.rawState(cw.node, cw.edge).color, 'red');
      t._updatePed(p, 0.05, {});
    }
    assert.equal(p.mode, 'walk');
    assert.equal(t.cwOcc.get(p.k), 0);
    slowCrossings++;
  }
}
console.log({ signals: signals.nodes.size, marked: marked.length, protectedNodes: keys.size,
  protectedCrosswalks: protectedCw.length, slowCrossings });

// 逐个方向反向搜索，不能用“有一个后继”来掩盖只有环、出不去的孤岛。
const key = (e, d) => e.id * 2 + (d > 0 ? 1 : 0);
const pred = new Map(), canLeave = new Set(), open = [];
for (const e of edges) if (e.closed) for (const d of [1, -1]) {
  if (!city.canTraverse(e, d)) continue;
  const k = key(e, d);
  open.push(k);
  const turns = getTurnExits(city, e, d);
  assert(turns.length > 0, '无合法出口 ' + e.id + '/' + d);
  for (const o of turns) {
    assert.notEqual(o.edge.id, e.id);
    if (!o.edge.closed) { canLeave.add(k); continue; }
    const next = key(o.edge, o.dirSign);
    if (!pred.has(next)) pred.set(next, []);
    pred.get(next).push(k);
  }
}
for (const k of canLeave) for (const v of pred.get(k) ?? []) canLeave.add(v);
assert.deepEqual(open.filter(k => !canLeave.has(k)), []);
// 枢纽匝道边号由构建顺序决定。按枢纽和方向定位，不把前面其它互通的边号当成固定线路。
for (const name of ['outer-east','outer-west']) {
  const hub = city.interchanges.find(h=>h.id===name);
  const out = hub.movements.filter(m=>edges[m.fromEdge].motorway==='G60' && city.canTraverse(m.fromEdge,1));
  assert.equal(out.length,2,name+' 应有两个合法绕城方向');
  const incoming = out[0].fromEdge, fork = edges[incoming].b;
  assert(out.every(m=>m.fromEdge===incoming && edges[m.toEdge].motorway==='G98' && edges[m.ramps[0]].a===fork));
  const arriving = hub.movements.filter(m=>edges[m.toEdge].motorway==='G60' && edges[m.toEdge].a===fork);
  assert.equal(arriving.length,2,name+' 应保留两条绕城汇入');
  const blocked = arriving[0].toEdge;
  assert(arriving.every(m=>m.toEdge===blocked && edges[m.fromEdge].motorway==='G98'));
  const alternatives = out.map(m=>m.ramps[0]), merges = arriving.map(m=>m.ramps.at(-1));
  const e = edges[blocked];
  assert.equal(e.oneway, 0, '不能把双向道路重画为单行线');
  assert.equal(city.canTraverse(e, 1), false);
  assert.equal(city.canTraverse(e, -1), true);
  assert(!city.canTurn(e.a, incoming, e));
  assert.deepEqual(getTurnExits(city, incoming, 1).map(x => x.edge.id), alternatives);
  for (const id of merges) {
    assert(!city.canTraverse(id, -1));
    assert.deepEqual(getTurnExits(city, id, 1).map(x => [x.edge.id, x.dirSign]), [[blocked, -1]]);
  }
  const at = (i, d, s) => city.laneCenter(i, d, 1, s);
  const a = at(incoming, 1, 50), b = at(blocked, 1, 80), c = at(blocked, -1, 35), d = at(incoming, -1, 75);
  assert.equal(planRoad(city, a, b), null, '末段不可绕开方向限制');
  assert.equal(planRoad(city, b, d), null, '首段不可绕开方向限制');
  assert.equal(planRoad(city, at(blocked, 1, 30), b), null, '同路段直达也要检查方向');
  assert.deepEqual(planRoad(city, c, d).legs.map(q => [q.edge, q.dirSign]), [[blocked, -1], [incoming, -1]]);
}
// 首尾为受限制匝道时，不能只在最短路算完后判错：应选择合法的次短路径。
const net = { nodes: [[0, 0], [2, 0], [4, 0], [6, 0], [3, 4]].map(([x, z], id) => ({ id, x, z, edges: [] })), edges: [] };
for (const [a, b] of [[0, 1], [1, 2], [2, 3], [1, 4], [4, 2]]) {
  const id = net.edges.length;
  net.edges.push({ id, a, b, oneway: 1, closed: true, cls: 'expressway',
    length: Math.hypot(net.nodes[a].x - net.nodes[b].x, net.nodes[a].z - net.nodes[b].z) });
  net.nodes[a].edges.push(id); net.nodes[b].edges.push(id);
}
installRoadGeometry(net);
const chain = () => net.findPath(1, 2, undefined, { first: 0, last: 2 })?.map(x => x.edge);
assert.deepEqual(chain(), [1]);
net.edges[0].allowedOutEdges = [3];
assert.deepEqual(chain(), [3, 4]);
assert.equal(net.findPath(1, 1, undefined, { first: 0, last: 1 }), null);
delete net.edges[0].allowedOutEdges;
net.edges[2].allowedInEdges = [4];
assert.deepEqual(chain(), [3, 4]);
net.edges[2].allowedInEdges = [];
assert.equal(chain(), undefined);
console.log({ usableMotorwayDirections: open.length, toSurface: canLeave.size,
  noExitDirections: city.motorwayStubs.noExitDirections });

// 双向站牌、道路坐标和每条途经线路的轨迹来自同一个站位。
const S = stops[39], opposite = stops[38], road = edges[453];
assert.equal(S.name, '光明大道二环路口');
assert.equal(S.pair, opposite.id);
assert.equal(opposite.pair, S.id);
near(opposite.s, 26);
near(city.usableLength(road) - S.s, 34);
assert(S.s >= 26 && S.bay && S.dirSign === -1);
const lane = city.laneCenter(road, S.dirSign, road.lanes - 1, S.s);
const off = road.laneWidth / 2 + 2.2 + road.bikeW;
near(S.x, lane.x - Math.cos(lane.h) * off);
near(S.z, lane.z + Math.sin(lane.h) * off);
for (const o of stops) if (S.id !== o.id && Math.cos(S.h - o.h) > -0.3) {
  assert(Math.hypot(S.x - o.x, S.z - o.z) >= 210, '同向站距过近');
}
for (const id of S.lines) {
  const g = t._routeGeo(id, city.lines[id].stopsBack.includes(39));
  const j = g.lines.find(j => j.node === 90 && j.edge === S.edge);
  near(j.s - g.stopAt.find(st => st.stopId === 39).s, 34);
}

// 真实公交几何和 AI，三个跨两车道左转方向 × 八种到达相位；无邻车、无乘降干扰。
function departures(city, Traffic, SignalSystem, defaults) {
  const output = [];
  for (const name of ['1路', '23路', '70路']) {
    const line = city.lines.find(l => l.name === name), times = [];
    const rev = line.stopsBack.includes(39);
    for (let phase = 0; phase < 8; phase++) {
      const signals = new SignalSystem(city);
      const traffic = new Traffic(null, city, signals, { ...defaults });
      const g = traffic._routeGeo(line.id, rev);
      const stop = g.stopAt.find(v => v.stopId === 39);
      const J = g.lines.find(v => v.edge === 453 && v.node === 90);
      assert.equal(J.tt, 'left');
      const bus = traffic._addBus(line, rev, stop.s - 22);
      bus.v = 5;
      const dt = 1 / 30;
      signals.time = phase * signals.nodes.get(90).cycle / 8;
      let docked = false, cleared = null, offset;
      for (let i = 1; i <= 240 * 30; i++) {
        signals.update(dt);
        traffic._dt = dt;
        traffic.time += dt;
        traffic._updateBus(bus, dt, {});
        if (bus.state === 'dwell' && bus.curStop === 39) docked = true;
        if (offset == null && bus.s + bus.len / 2 >= J.s) offset = bus.laneOffset;
        if (bus.s - bus.len / 2 >= J.sExit) {
          assert(docked, '不能通过跳站完成测试');
          assert(Math.abs(offset - J.offIn) <= 1, '不得从外侧车道硬左转');
          cleared = +(i * dt).toFixed(2);
          break;
        }
      }
      assert(docked, '应在 #39 停靠');
      times.push(cleared);
    }
    output.push({ line: name, times });
  }
  const flat = output.flatMap(x => x.times).filter(Number.isFinite);
  return { passed: flat.length, output };
}
const after = departures(city, Traffic, SignalSystem, defaults);
assert.equal(after.passed, 24);
console.log('after:', JSON.stringify(after));

// 可选：仅在本补丁独立 A/B 评估时比较同一基线，避免把后续增开线路误当成退化。
const base = process.argv.find(a => a.startsWith('--baseline='))?.slice('--baseline='.length);
if (base) {
  const get = f => import(new URL(f + '.js', pathToFileURL(resolve(base) + '/')));
  const [C, T, Sg, D] = await Promise.all(['city', 'traffic', 'signals', 'settings'].map(get));
  const old = C.buildCity(20261029), oldSignals = new Sg.SignalSystem(old);
  const hash = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
  const mapStats = c => [c.nodes.length, c.edges.length, c.lines.length, c.stops.length, c.buildingLots.length];
  assert.deepEqual(mapStats(city), mapStats(old));
  assert.equal(hash(city.lines), hash(old.lines));
  assert.equal(hash(city.stops.filter(s => s.id !== 39)), hash(old.stops.filter(s => s.id !== 39)));
  assert.equal(hash(city.buildingLots), hash(old.buildingLots));
  assert.equal(hash(city.metro.stations), hash(old.metro.stations));
  near(Math.hypot(S.x - old.stops[39].x, S.z - old.stops[39].z), 8);
  for (const [id, prev] of oldSignals.nodes) {
    const cur = signals.nodes.get(id);
    if (keys.has(id)) { assert.equal(prev.gB, 0); assert.equal(prev.gA, cur.gA); continue; }
    for (const k of ['gA', 'gB', 'cycle', 'offset']) near(cur[k], prev[k]);
    assert.deepEqual(cur.groups, prev.groups);
  }
  const before = departures(old, T.Traffic, Sg.SignalSystem, D.defaults);
  console.log('before:', JSON.stringify(before), 'unchanged map counts:', mapStats(city));
  assert.equal(before.passed, 0);
}
