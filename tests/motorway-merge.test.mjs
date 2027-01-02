// P5: 快速路多股合流互锁回归（学苑枢纽 14118 及同构节点 14518、14708）。
// 运行：node tests/motorway-merge.test.mjs
// 口径：城市种子 20261029（含 T1 走廊），信号种子 7331，司机种子 201，晴天正午，grip:1，
// 观察者位于节点（ped:true, noHash:true），关闭背景生成与人口裁剪（全程 0 删车），不替换实际行驶逻辑。
// 直接通过生产 traffic.js 的 _junctionStop -> _mergeLead -> motorwayMergeLead 驱动。
import assert from 'node:assert/strict';
import { trafficCity, trafficOptions, freshTraffic } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { tuneCarDriver } from '../src/road_driver.js';
import { obbOverlap } from '../src/physics.js';
import { heightOverlap } from '../src/road_vehicle.js';
import { motorwayMergeLead } from '../src/motorway_merge.js';

const city = trafficCity();

function makeCar(t, id, edgeId, dir, lane, d, v, route) {
  const e = city.edges[edgeId];
  const a = {
    id, type: 'car', kind: 'sedan', e, dir, lane, lanePos: lane,
    s: city.usableLength(e) - d - 2.65, v, acc: 0, len: 4.7, wid: 1.82, mode: 'lane',
    route: route.map(r => ({ edge: r[0], dirSign: r[1] })), vf: 1, latExtra: 0, waitT: 0, blockT: 0,
    honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 100, roll: 0,
    P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, jUp: 1.9, jDn: 2.8 },
  };
  t._drivers.take(a, 'auto', { pace: 5, lane: 5, horn: 4 });
  tuneCarDriver(a); t._place(a); t._decide(a);
  return a;
}

async function quietTraffic() {
  const Traffic = await freshTraffic(), signals = new SignalSystem(city, 7331);
  const t = new Traffic(null, city, signals, { ...trafficOptions(201), maxCars: 5000, trafficRadius: 5000 });
  t._spawnCar = t._spawnBike = () => false;
  return t;
}

const SITES = {
  14118: { node: 14118, inEdges: [15948, 19376, 19476], out: 15947, outLane: 2 },
  14518: { node: 14518, inEdges: [16275, 19577, 19677], out: 16274, outLane: 2 },
  14708: { node: 14708, inEdges: [16532, 17443, 18564], out: 16533, outLane: 2 },
};

async function triadReplay({ site, idPerm = [1, 2, 3], trav = [0, 1, 2], dt = 1 / 60, v0 = 0, dList = [18, 15.5, 13], sec = 30 }) {
  const t = await quietTraffic(), n = city.nodes[site.node];
  const ctx = { weather: 'clear', timeOfDay: 12, grip: 1, player: { x: n.x, z: n.z, ped: true, noHash: true } };
  const outE = city.edges[site.out], outDir = outE.a === site.node ? 1 : -1;
  const cars = site.inEdges.map((eid, i) => {
    const e = city.edges[eid], dir = e.a === site.node ? -1 : 1;
    assert.equal(t.endNode(e, dir), site.node, 'approach must end at merge node');
    const lane = e.ramp ? 0 : site.outLane;
    const a = makeCar(t, idPerm[i], eid, dir, lane, dList[i], v0, [[site.out, outDir]]);
    assert.equal(t._outLane(a, a.decision), site.outLane, 'expected target exit lane');
    a._specIdx = i;
    return a;
  });
  t.cars = trav.map(i => cars[i]);
  const initialLane = cars.map(a => a.lane);
  const entered = {};
  let overlap = 0, wrongRoad = 0, latDrift = 0, minAcc = 0, mLeadFrames = 0;
  const steps = Math.round(sec / dt);
  for (let f = 0; f < steps; f++) {
    const oldV = cars.map(a => a.v);
    t.signals.update(dt); t.update(dt, ctx);
    cars.forEach((a, i) => {
      minAcc = Math.min(minAcc, (a.v - oldV[i]) / dt);
      if (a._mLead) mLeadFrames++;
      if (entered[i] === undefined && a.e.id === site.out && a.mode === 'lane') {
        entered[i] = { t: +((f + 1) * dt).toFixed(4), lane: a.lane, lanePos: a.lanePos, dir: a.dir };
      }
      if (entered[i] === undefined) {
        if (a.mode === 'lane' && a.e.id !== site.inEdges[i]) wrongRoad++;
        if (a.mode === 'turn' && (a.jn !== site.node || a.decision?.edge?.id !== site.out)) wrongRoad++;
        if (a.mode === 'lane') latDrift = Math.max(latDrift, Math.abs(a.lanePos - initialLane[i]));
      }
      for (let j = i + 1; j < cars.length; j++) overlap = Math.max(overlap, obbOverlap(a, cars[j])?.depth || 0);
    });
  }
  assert.equal(t.cars.length, 3, 'no car removed');
  for (let i = 0; i < cars.length; i++) {
    const e = entered[i];
    assert(e, `car ${i} (edge ${site.inEdges[i]}) failed to merge within ${sec}s`);
    assert.equal(e.lane, site.outLane, 'wrong exit lane index');
    assert(Math.abs(e.lanePos - site.outLane) < 0.01, 'not settled in target lane');
    assert.equal(e.dir, outDir, 'wrong exit direction');
    assert(e.t < 20, `merge took too long (${e.t}s) for car ${i}`);
  }
  assert(overlap <= 0.005, `OBB overlap ${overlap}`);
  assert.equal(wrongRoad, 0, 'entered wrong road');
  assert(latDrift <= 0.05, `lateral drift while queued ${latDrift}`);
  assert(minAcc > -6.5, `hard emergency deceleration ${minAcc}`);
  assert(mLeadFrames > 0, '_mLead must actively coordinate following, not be cleared');
  return { entered, overlap, wrongRoad, latDrift, minAcc };
}

// 1) 14118 三股合流矩阵：6 种 ID 分配 × 3 种步长 × 初速 0/1，以及交换更新顺序。
{
  for (const idPerm of [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]) {
    for (const dt of [1 / 60, 0.05, 0.1]) {
      for (const v0 of [0, 1]) {
        const r = await triadReplay({ site: SITES[14118], idPerm, dt, v0 });
        if (idPerm[0] === 1 && idPerm[1] === 2 && dt === 1 / 60 && v0 === 0) assert(r.minAcc > -3, 'base case must not brake hard');
      }
    }
  }
  const base = await triadReplay({ site: SITES[14118] });
  const baseEn = [0, 1, 2].map(i => base.entered[i].t);
  for (const idPerm of [[1, 2, 3], [1, 3, 2]]) {
    for (const trav of [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      await triadReplay({ site: SITES[14118], idPerm, trav, dt: 1 / 60, v0: 0 });
    }
  }
  console.log('P5 14118 triad matrix OK; base entry times:', JSON.stringify(baseEn));
}

// 2) 同构节点 14518、14708 对照（边号已核实）：原 ID、换 ID、初速 0/1 均合法合流。
for (const key of [14518, 14708]) {
  for (const idPerm of [[1, 2, 3], [1, 3, 2]]) {
    for (const v0 of [0, 1]) await triadReplay({ site: SITES[key], idPerm, dt: 1 / 60, v0 });
  }
  console.log(`P5 node ${key} comparison OK.`);
}

function slotFree(t, edgeId, dir, lane, d) {
  const e = city.edges[edgeId], s = city.usableLength(e) - d - 2.65;
  if (s < 1) return false;
  const p = city.laneCenter(e, dir, lane, s);
  const cand = { x: p.x, y: p.y || 0, z: p.z, h: p.h ?? Math.atan2(e.dir.x * dir, e.dir.z * dir), len: 4.7, wid: 1.82, height: 1.65 };
  for (const c of t.cars) {
    if (obbOverlap(cand, c)) return false;
    if (c.mode === 'lane' && c.e === e && c.dir === dir && Math.abs((c.lanePos ?? c.lane) - lane) < 0.8 && Math.abs(c.s - s) < 12) return false;
  }
  return true;
}

// 3) 主线持续来车 + 两匝道周期需求：三股都完成合流，匝道不饿死，0 重叠、0 错路、0 删车。
{
  const t = await quietTraffic(), dt = 1 / 60;
  const ctx = { weather: 'clear', timeOfDay: 12, grip: 1, player: { x: nX(14118), z: nZ(14118), ped: true, noHash: true } };
  const nextMain = { t: 0 };
  const rampSched = [];
  for (const [tag, eid, d] of [['R1', 19376, 13.5], ['R2', 19476, 12.5]]) {
    for (let k = 0; k < 5; k++) rampSched.push({ tag, eid, d, at: k * 10 + (tag === 'R2' ? 1.5 : 0), done: false });
  }
  let id = 100;
  const records = [];
  let overlap = 0, wrongRoad = 0;
  for (let f = 0; f < 100 * 60; f++) {
    const now = f * dt;
    while (nextMain.t <= now && nextMain.t < 50) {
      if (slotFree(t, 15948, -1, 2, 22)) {
        const a = makeCar(t, id++, 15948, -1, 2, 22, 7, [[15947, -1]]);
        Object.assign(a, { _s: 'M', _in: 15948, _done: false, _stuck: 0 });
        t.cars.push(a); records.push(a); nextMain.t += 4.5;
      } else break;
    }
    for (const r of rampSched) {
      if (r.done || now < r.at || !slotFree(t, r.eid, 1, 0, r.d)) continue;
      const a = makeCar(t, id++, r.eid, 1, 0, r.d, 0, [[15947, -1]]);
      Object.assign(a, { _s: r.tag, _in: r.eid, _done: false, _stuck: 0 });
      t.cars.push(a); records.push(a); r.done = true;
    }
    t.signals.update(dt); t.update(dt, ctx);
    for (const a of records) {
      if (!a._done) {
        if (a.mode === 'lane' && a.e.id === 15947) { a._done = true; assert.equal(a.lane, 2); }
        else if (a.mode === 'lane' && a.e.id !== a._in) wrongRoad++;
        else if (a.mode === 'lane' && a.v < 0.3) a._stuck += dt;
      }
    }
    for (let i = 0; i < t.cars.length; i++) for (let j = i + 1; j < t.cars.length; j++) {
      const a = t.cars[i], b = t.cars[j];
      if (Math.abs(a.x - b.x) > 8 || Math.abs(a.z - b.z) > 8) continue;
      overlap = Math.max(overlap, obbOverlap(a, b)?.depth || 0);
    }
  }
  const by = {};
  for (const s of ['M', 'R1', 'R2']) {
    const list = records.filter(a => a._s === s);
    by[s] = { done: list.filter(a => a._done).length, n: list.length, maxStuck: +Math.max(0, ...list.map(a => a._stuck)).toFixed(2) };
  }
  assert.equal(t.cars.length, records.length, 'no car despawned');
  assert.equal(by.M.done, by.M.n); assert.equal(by.R1.done, by.R1.n); assert.equal(by.R2.done, by.R2.n);
  assert(by.R1.maxStuck < 20 && by.R2.maxStuck < 20, 'ramp starved under mainline inflow');
  assert(overlap <= 0.005 && wrongRoad === 0);
  console.log('P5 continuous mainline inflow OK:', JSON.stringify(by));
}

// 4) 下游出口车道堵塞 15s 后恢复：堵塞期不追尾不重叠，放开后全部排空恢复合流。
{
  const t = await quietTraffic(), dt = 1 / 60;
  const ctx = { weather: 'clear', timeOfDay: 12, grip: 1, player: { x: nX(14118), z: nZ(14118), ped: true, noHash: true } };
  const blockers = [];
  const arriveN = 14117, outE = city.edges[15947];
  let bRoute = null;
  for (const id of city.nodes[arriveN].edges) {
    if (id === 15947) continue;
    const e = city.edges[id], ds = e.a === arriveN ? 1 : -1;
    if (!city.canTraverse(e, ds) || !city.canTurn(arriveN, outE, e) || (ds > 0 ? e.a : e.b) !== arriveN) continue;
    bRoute = [[id, ds]]; break;
  }
  for (const s of [6, 14]) {
    const b = makeCar(t, 900 + blockers.length, 15947, -1, 2, 1, 0, bRoute);
    b.s = s; b.lanePos = 2; b.v = 0; b.hire = true; b.hireStop = { edge: 15947, dir: -1, s, lane: 2 }; b.lcCd = 1e3;
    t._place(b); t.cars.push(b); blockers.push(b);
  }
  t.hireCount = blockers.length;

  const rampSched = [];
  for (const [tag, eid, d] of [['R1', 19376, 14], ['R2', 19476, 13]]) {
    for (let k = 0; k < 4; k++) rampSched.push({ tag, eid, d, at: k * 12 + (tag === 'R2' ? 1.2 : 0), done: false });
  }
  const nextMain = { t: 2 };
  let id = 100;
  const records = [];
  let overlap = 0, overlapPre = 0, wrongRoad = 0, heldDuringJam = false;
  for (let f = 0; f < 85 * 60; f++) {
    const now = f * dt;
    if (now >= 15) for (const b of blockers) if (b.hireStop) { b.hireStop = null; b.hire = false; }
    while (nextMain.t <= now && nextMain.t < 45) {
      if (slotFree(t, 15948, -1, 2, 24)) {
        const a = makeCar(t, id++, 15948, -1, 2, 24, 6, [[15947, -1]]);
        Object.assign(a, { _s: 'M', _in: 15948, _done: false });
        t.cars.push(a); records.push(a); nextMain.t += 8;
      } else break;
    }
    for (const r of rampSched) {
      if (r.done || now < r.at || !slotFree(t, r.eid, 1, 0, r.d)) continue;
      const a = makeCar(t, id++, r.eid, 1, 0, r.d, 0, [[15947, -1]]);
      Object.assign(a, { _s: r.tag, _in: r.eid, _done: false });
      t.cars.push(a); records.push(a); r.done = true;
    }
    t.signals.update(dt); t.update(dt, ctx);
    for (const a of records) {
      if (now < 15 && a.e.id === a._in && a.mode === 'lane' && a.v < 0.5 && a._mLead) heldDuringJam = true;
      if (!a._done) {
        if (a.mode === 'lane' && a.e.id === 15947) { a._done = true; assert.equal(a.lane, 2); }
        else if (a.mode === 'lane' && a.e.id !== a._in) wrongRoad++;
      }
    }
    for (let i = 0; i < t.cars.length; i++) for (let j = i + 1; j < t.cars.length; j++) {
      const a = t.cars[i], b = t.cars[j];
      if (Math.abs(a.x - b.x) > 9 || Math.abs(a.z - b.z) > 9) continue;
      const d = obbOverlap(a, b)?.depth || 0;
      overlap = Math.max(overlap, d);
      if (now < 15) overlapPre = Math.max(overlapPre, d);
    }
  }
  for (const s of ['M', 'R1', 'R2']) {
    const list = records.filter(a => a._s === s);
    assert.equal(list.filter(a => a._done).length, list.length, `stream ${s} failed to recover after jam release`);
  }
  assert(overlap <= 0.005 && overlapPre <= 0.005, `jam overlap ${overlap} / pre ${overlapPre}`);
  assert.equal(wrongRoad, 0);
  assert(heldDuringJam, 'cars should hold on virtual lead while exit storage is full');
  assert.equal(t.cars.length, records.length + 2, 'no car despawned during jam test');
  assert.equal(t.cars.filter(a => a.mode === 'turn' && a.v < 0.05).length, 0, 'no cars left stopped inside connector');
  console.log('P5 downstream jam then recovery OK.');
}
function nX(id) { return city.nodes[id].x; }
function nZ(id) { return city.nodes[id].z; }

// 5) 不同出口车道互不干扰（实车）：15948 lane 1 -> outLane 1 与 lane 2 -> outLane 2 各自独立成行。
{
  const t = await quietTraffic(), dt = 1 / 60;
  const ctx = { weather: 'clear', timeOfDay: 12, grip: 1, player: { x: nX(14118), z: nZ(14118), ped: true, noHash: true } };
  const a1 = makeCar(t, 71, 15948, -1, 1, 13, 0, [[15947, -1]]);
  const a2 = makeCar(t, 72, 15948, -1, 2, 14, 0, [[15947, -1]]);
  assert.equal(t._outLane(a1, a1.decision), 1);
  assert.equal(t._outLane(a2, a2.decision), 2);
  t.cars.push(a1, a2);
  let mLeadCross = 0, overlap = 0, en1, en2;
  for (let f = 0; f < 20 * 60; f++) {
    t.signals.update(dt); t.update(dt, ctx);
    if (a1.e.id === 15948 && a1._mLead) mLeadCross++;
    if (a2.e.id === 15948 && a2._mLead) mLeadCross++;
    if (en1 === undefined && a1.e.id === 15947 && a1.mode === 'lane') en1 = a1.lane;
    if (en2 === undefined && a2.e.id === 15947 && a2.mode === 'lane') en2 = a2.lane;
    overlap = Math.max(overlap, obbOverlap(a1, a2)?.depth || 0);
  }
  assert.equal(mLeadCross, 0, 'different target exit lanes must not share merge virtual lead');
  assert.equal(en1, 1, 'lane 1 car must enter exit lane 1');
  assert.equal(en2, 2, 'lane 2 car must enter exit lane 2');
  assert(overlap <= 0.005);
  console.log('P5 distinct exit lanes independence OK.');
}

// 6) 模块纯逻辑单测：不同层高不互让、未确认去向保守避让、多车全序跟车严格无环。
{
  const tgt = { id: 99, lanes: 3, ramp: false, dir: { x: 0, z: 1 } };
  const eA = { id: 1, lanes: 3, ramp: false }, eB = { id: 2, lanes: 1, ramp: true }, eC = { id: 3, lanes: 1, ramp: true };
  const mkCar = (id, e, s, extra = {}) => ({
    id, e, dir: 1, s, lane: e.lanes - 1, lanePos: e.lanes - 1, len: 4.7, wid: 1.82, v: 0, y: 0, height: 1.65,
    mode: 'lane', decision: { node: 10, edge: tgt, dir: 1 }, h: 0, P: { a: 1.6, b: 2, T: 1.7, s0: 2 }, ...extra,
  });
  const mockT = (list, outLaneFn = () => 2) => ({
    city: { nodes: { 10: { x: 0, z: 0, id: 10 } }, edges: { 1: eA, 2: eB, 3: eC, 99: tgt },
      usableLength: e => (e.ramp ? 40 : 100), laneCenter: (e, dir, lane, s) => ({ x: 0, y: 0, z: s, h: 0 }),
      turnCurve: null },
    time: 1, _frame: 1,
    _outLane: outLaneFn, endNode: () => 10, _v0: () => 15,
    hash: { query: (x, z, r, arr) => { arr.length = 0; for (const item of list) arr.push(item); return arr; } },
    roadControl: { _inStep: false },
  });

  // 未确认去向车让行 + 层高隔离 + 不同 outLane 分组。
  {
    const u = mkCar(1, eB, 32, { decision: null });
    const a = mkCar(2, eA, 80, { lane: 2, lanePos: 2 });
    const oU = { ref: u, x: 0, y: 0, z: 12, h: 0, len: 4.7, wid: 1.82, height: 1.65 };
    const oA = { ref: a, x: 5, y: 0, z: 0, h: 0, len: 4.7, wid: 1.82, height: 1.65 };
    assert(motorwayMergeLead(mockT([oU, oA]), a, 10, 17.35), 'must yield to unconfirmed approacher in group');
    oU.y = 8;
    assert.equal(motorwayMergeLead(mockT([oU, oA]), a, 10, 17.35), null, 'different deck height must not yield');
    assert(heightOverlap(a, { ...oU, y: 0 }) && !heightOverlap(a, oU), 'heightOverlap guard sanity');
    const u2 = { ...u, id: 3, decision: { node: 10, edge: tgt, dir: 1 } };
    const oU2 = { ...oU, ref: u2, y: 0 };
    assert.equal(motorwayMergeLead(mockT([oU2, oA], c => c === u2 ? 1 : 2), a, 10, 17.35), null, 'different outLane separate groups');
  }

  // 6 辆分布在 3 条进口道的车：用互不相同的 pv 识别前驱，构建有向图并断言严格无环。
  {
    const cars = [
      mkCar(11, eA, 82, { lane: 1, lanePos: 1, v: 2.1 }),
      mkCar(12, eB, 26, { lane: 0, lanePos: 0, v: 3.7 }),
      mkCar(13, eC, 24, { lane: 0, lanePos: 0, v: 5.3 }),
      mkCar(14, eA, 60, { lane: 0, lanePos: 0, v: 7.9 }), // 另一 lane 头，也映射 outLane 2（模拟内道并入同一车道）
      mkCar(15, eB, 16, { lane: 0, lanePos: 0, v: 11.3 }), // 与 eB 同边 -> 不作为 12 的前驱
      mkCar(16, eC, 30, { lane: 0, lanePos: 0, v: 13.6 }),
    ];
    // 固定各车 lane 使 curLane 分组明确（eB 两辆车 lane 都是 0 同边跳过互为前驱；13、16 同边同理）。
    const vToCar = new Map(cars.map(c => [+c.v.toFixed(4), c]));
    const obs = cars.map((c, i) => ({ ref: c, x: (i % 3) * 4, y: 0, z: i * 3, h: 0, len: 4.7, wid: 1.82, height: 1.65 }));
    const t = mockT(obs, () => 2);
    t._frame = 77; t.time = 5;
    const leadMap = new Map();
    for (const a of cars) {
      const dL = t.city.usableLength(a.e) - a.s - a.len * 0.5 - 0.3;
      const lead = motorwayMergeLead(t, a, 10, dL);
      if (lead) {
        const p = vToCar.get(+lead.v.toFixed(4));
        if (p) leadMap.set(a.id, p.id);
      }
    }
    assert(leadMap.size >= 3, 'expected a non-trivial follow graph');
    for (const startId of leadMap.keys()) {
      const seen = new Set([startId]);
      let cur = leadMap.get(startId), steps = 0;
      while (cur !== undefined && steps++ < 20) {
        assert(!seen.has(cur), `cycle detected in merge follow graph at ${cur}`);
        seen.add(cur);
        cur = leadMap.get(cur);
      }
    }
    console.log('P5 merge acyclicity graph OK, edges:', leadMap.size);
  }
}

console.log('PASS: motorway-merge P5 three-stream merge, fairness and downstream recovery.');
