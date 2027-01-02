// P4: 无灯地面路口步末小批次放行与横向公平回归。
// 运行：node tests/junction-batch.test.mjs
// 口径：城市种子 20261029（含 T1 走廊），信号种子 7331，司机种子 7331，60 Hz，晴天正午，
// grip:1，观察者位于节点（ped:true, noHash:true），关闭背景生成与人口裁剪、不渲染、不改实际行驶逻辑。
// 获准按步首计时（每步 update 前），驶入出口按步末实际换边计时（每步 update 后 mode==='lane' 换边）。
import assert from 'node:assert/strict';
import { trafficCity, trafficOptions, freshTraffic } from './traffic-fixture.mjs';
import { SignalSystem } from '../src/signals.js';
import { tuneCarDriver } from '../src/road_driver.js';
import { obbOverlap } from '../src/physics.js';
import { roadZones, reservationConflict } from '../src/junction_paths.js';
import { IntersectionController } from '../src/intersection_control.js';

const city = trafficCity(), node = 96, n = city.nodes[node], dt = 1 / 60;
const ctx = { weather: 'clear', timeOfDay: 12, grip: 1, player: { x: n.x, z: n.z, ped: true, noHash: true } };
const specs = {
  A: { edge: 46, dir: 1, lane: 0, out: 13059, outDir: 1 },
  B: { edge: 13060, dir: -1, lane: 0, out: 13061, outDir: -1 },
  C: { edge: 46, dir: 1, lane: 1, out: 13059, outDir: 1 },
};
const PERMS = [['A', 'B', 'C'], ['A', 'C', 'B'], ['B', 'A', 'C'], ['B', 'C', 'A'], ['C', 'A', 'B'], ['C', 'B', 'A']];

function makeCar(t, key, id, d = 0.05, v = 0) {
  const sp = specs[key], e = city.edges[sp.edge];
  assert.equal(t.endNode(e, sp.dir), node);
  assert.equal(t.startNode(city.edges[sp.out], sp.outDir), node);
  const a = {
    id, type: 'car', kind: 'sedan', e, dir: sp.dir, lane: sp.lane, lanePos: sp.lane,
    s: city.usableLength(e) - d - 2.65, v, acc: 0, len: 4.7, wid: 1.82, mode: 'lane',
    route: [{ edge: sp.out, dirSign: sp.outDir }], vf: 1, latExtra: 0, waitT: 0, blockT: 0,
    honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 100, roll: 0,
    P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, jUp: 1.9, jDn: 2.8 },
  };
  t._drivers.take(a, 'auto', { pace: 5, lane: 5, horn: 4 });
  tuneCarDriver(a); t._place(a); t._decide(a);
  assert.equal(a.decision.edge.id, sp.out);
  assert.equal(a.decision.dir, sp.outDir);
  return a;
}

function quietTraffic() {
  // maxCars:5000、trafficRadius:5000 且关闭背景生成器，使背景生成与远距人口回收均不触发；车辆数全程不减少。
  return (async () => {
    const Traffic = await freshTraffic(), signals = new SignalSystem(city, 7331);
    assert(!n.signal && !n.grade && !n.roundaboutId && !signals.isSignalized(node), 'node 96 must be an unsignalized surface junction');
    const t = new Traffic(null, city, signals, { ...trafficOptions(7331), maxCars: 5000, trafficRadius: 5000 });
    t._spawnCar = t._spawnBike = () => false;
    return t;
  })();
}

async function replay3(idMap, orderKeys) {
  const t = await quietTraffic();
  const cars = {};
  // 按 A、B、C 来向固定顺序取司机牌并固定 ID，只改变 t.cars 遍历顺序。
  for (const k of ['A', 'B', 'C']) cars[k] = makeCar(t, k, idMap[k], 0.05, 0);
  t.cars = orderKeys.map(k => cars[k]);
  const grantedAt = {}, enteredAt = {};
  let overlap = 0, unauth = 0, crossedUngranted = 0;

  for (let i = 0; i < 30 * 60; i++) {
    for (const k of ['A', 'B', 'C']) {
      const a = cars[k];
      if (grantedAt[k] === undefined && t.roadControl.isGranted(node, a.id)) grantedAt[k] = +(i * dt).toFixed(4);
    }
    signalsStep(t);
    for (const k of ['A', 'B', 'C']) {
      const a = cars[k];
      if (a.mode === 'turn' && a.jn === node && !t.roadControl.isGranted(node, a.id)) unauth++;
      const dL = city.usableLength(a.e) - a.s - a.len * 0.5 - 0.3;
      if (a.mode === 'lane' && a.e.id === specs[k].edge && dL < -0.2 && !t.roadControl.isGranted(node, a.id)) crossedUngranted++;
      if (enteredAt[k] === undefined && a.mode === 'lane' && a.e.id === specs[k].out) {
        assert.equal(a.dir, specs[k].outDir, 'wrong exit direction');
        enteredAt[k] = +((i + 1) * dt).toFixed(4);
      }
      for (const j of ['A', 'B', 'C']) if (j > k) overlap = Math.max(overlap, obbOverlap(a, cars[j])?.depth || 0);
    }
    assert.equal(t.cars.length, 3, 'triad cars must never be removed');
  }
  const snap = t.roadControl.snapshot(node);
  const residual = snap.granted.length + snap.waiting.length;
  assert.equal(unauth, 0, 'turned without permit');
  assert.equal(crossedUngranted, 0, 'crossed control line without permit');
  assert(overlap <= 0.005, `body overlap ${overlap}`);
  assert.equal(residual, 0, `residual reservations ${JSON.stringify(snap)}`);
  for (const k of ['A', 'B', 'C']) assert(enteredAt[k] !== undefined, `${k} never reached exit`);
  return { grantedAt, enteredAt };
}
function signalsStep(t) { t.signals.update(dt); t.update(dt, ctx); }

// 0) 几何锚点：A、C 的 roadZones 无交集，B 与 A/C 扫掠判交冲突。
{
  const t = await quietTraffic();
  const a = makeCar(t, 'A', 1), b = makeCar(t, 'B', 2), c = makeCar(t, 'C', 3);
  const pa = t._rcPlan(a, node), pb = t._rcPlan(b, node), pc = t._rcPlan(c, node);
  const zones = roadZones(pa, pc);
  assert(!zones || !zones.length, 'A and C roadZones must be disjoint');
  assert(reservationConflict({ plan: pa, travel: 0 }, { plan: pb, travel: 0 }) &&
    reservationConflict({ plan: pc, travel: 0 }, { plan: pb, travel: 0 }), 'B conflicts with A and C');
}

// 1) 固定 A 主车的 ABC/ACB 对照 + 全部 6 种遍历顺序严格一致。
{
  const idMap = { A: 1, B: 2, C: 3 };
  const abc = await replay3(idMap, ['A', 'B', 'C']);
  const acb = await replay3(idMap, ['A', 'C', 'B']);
  assert.deepEqual(abc, acb, 'ABC and ACB must give identical results');
  assert.equal(abc.grantedAt.A, abc.grantedAt.C, 'C co-granted with A in the same step');
  assert(abc.grantedAt.A < 0.05, `co-grant should happen at first batch, got ${abc.grantedAt.A}`);
  assert(abc.enteredAt.C < 10 && abc.enteredAt.A < 10, `C should leave with A (<10s), got ${abc.enteredAt.C} (baseline ABC 23.3667s)`);
  assert(abc.grantedAt.B > abc.grantedAt.A + 4, 'B must wait for real swept clearance, not jump the crossing');
  assert(abc.enteredAt.B > abc.enteredAt.A && abc.enteredAt.B > abc.enteredAt.C, 'mutually exclusive B never exits ahead of A/C');
  for (const order of PERMS) {
    const r = await replay3(idMap, order);
    assert.deepEqual(r, abc, `order ${order.join('')} differs from ABC`);
  }
  console.log('P4 triad 6 orders order-independent:', JSON.stringify(abc));
}

// 2) 换 ID（含 B 拿最小 ID、C 拿最小 ID）× 6 种遍历顺序：同一 ID 映射下顺序无关，三方均公平完成。
{
  for (const idMap of [{ A: 2, B: 1, C: 3 }, { A: 3, B: 1, C: 2 }, { A: 5, B: 7, C: 3 }, { A: 11, B: 4, C: 12 }]) {
    let base = null;
    for (const order of PERMS) {
      const r = await replay3(idMap, order);
      if (!base) base = r; else assert.deepEqual(r, base, `idMap ${JSON.stringify(idMap)} order ${order} dependent`);
      for (const k of ['A', 'B', 'C']) assert(r.grantedAt[k] < 12 && r.enteredAt[k] < 25, `${k} starved under idMap ${JSON.stringify(idMap)}`);
    }
  }
  console.log('P4 ID permutations order-independent and starvation-free.');
}

// 3) 控制器单元边界：首步停车、不撤许可、独占键/占用键不绕过、draining 公交保护、固定窗口不续窗、步外立即结算。
{
  const pc = (a, b) => { const pa = a.plan || a, pb = b.plan || b; return ((pa.tags ?? 0) & (pb.tags ?? 0)) !== 0; };

  // 3a 步内收集首步保持，步末同放；已发许可不撤销。
  {
    const C = new IntersectionController(pc, true);
    C.advance(dt); C.beginStep();
    assert(!C.request({ node: 1, id: 'A', conflictKeys: ['kA'], path: { tags: 1, heading: 0 }, waitAge: 5 }).granted);
    assert(!C.request({ node: 1, id: 'B', conflictKeys: ['kB'], path: { tags: 5, heading: Math.PI / 2 }, waitAge: 5 }).granted);
    assert(!C.request({ node: 1, id: 'C', conflictKeys: ['kC'], path: { tags: 4, heading: 0 }, waitAge: 5 }).granted);
    assert.equal(C.isGranted(1, 'A'), false, 'new request must not be granted mid-step');
    C.endStep();
    assert(C.isGranted(1, 'A') && C.isGranted(1, 'C') && !C.isGranted(1, 'B'));
    C.advance(1); C.beginStep();
    assert(C.request({ node: 1, id: 'A', conflictKeys: ['kA'], path: { tags: 1, heading: 0 }, waitAge: 1 }).granted, 'refresh keeps grant');
    C.request({ node: 1, id: 'B', conflictKeys: ['kB'], path: { tags: 5, heading: Math.PI / 2 }, waitAge: 999 });
    C.endStep();
    assert(C.isGranted(1, 'A') && C.isGranted(1, 'C') && !C.isGranted(1, 'B'), 'grants not revoked by aged waiter');
    C.release(1, 'A'); C.endStep();
    assert(!C.isGranted(1, 'B'), 'B still conflicts with granted C');
    C.release(1, 'C'); C.beginStep(); C.endStep();
    assert(C.isGranted(1, 'B'), 'B granted after A and C released');
  }

  // 3b 已占用独占键 occupancy 对路径不冲突者同样不可绕过。
  {
    const C = new IntersectionController(pc, true);
    C.beginStep();
    C.request({ node: 2, id: 'G', conflictKeys: ['occKey'], path: { tags: 1, heading: 0 }, waitAge: 1 });
    C.endStep();
    C.beginStep();
    C.request({ node: 2, id: 'X', conflictKeys: ['occKey'], path: { tags: 1, heading: 0 }, waitAge: 50 });
    C.endStep();
    assert(!C.isGranted(2, 'X') && C.get(2, 'X').blockedBy.includes('G'));
  }

  // 3c 未获准早到等待者的独占键 earlierWaiting 不可被后来者插队。
  {
    const pc2 = (x, y) => { const a = (x.plan || x).id, b = (y.plan || y).id; return !((a === 'W2' && b === 'H') || (a === 'H' && b === 'W2') || (a === 'W2' && b === 'G2')); };
    const C = new IntersectionController(pc2, true);
    C.beginStep();
    C.request({ node: 3, id: 'H', conflictKeys: ['hk'], path: { id: 'H', heading: 0 }, waitAge: 10 });
    C.endStep();
    C.beginStep();
    C.request({ node: 3, id: 'W1', conflictKeys: ['sharedU'], path: { id: 'W1', heading: Math.PI / 2 }, waitAge: 50 });
    C.request({ node: 3, id: 'W2', conflictKeys: ['sharedU'], path: { id: 'W2', heading: Math.PI / 2 }, waitAge: 20 });
    C.endStep();
    assert(!C.isGranted(3, 'W1') && !C.isGranted(3, 'W2'));
    assert(C.get(3, 'W2').blockedBy.includes('W1'), 'exclusive key holder order preserved');
  }

  // 3d 公交 draining 保护对照（同航向 Y 在窗口内可绕普通非 draining 等待者，但不能绕 draining）。
  for (const draining of [true, false]) {
    const C = new IntersectionController(pc, true);
    C.beginStep();
    C.request({ node: 4, id: 'P', conflictKeys: ['kp'], path: { tags: 1, heading: 0 }, waitAge: 100 });
    C.request({ node: 4, id: 'Bus', conflictKeys: ['kb'], path: { tags: 3, heading: Math.PI, draining }, waitAge: 50 });
    C.request({ node: 4, id: 'Y', conflictKeys: ['ky'], path: { tags: 2, heading: 0 }, waitAge: 10 });
    C.endStep();
    assert(C.isGranted(4, 'P') && !C.isGranted(4, 'Bus'));
    assert.equal(C.isGranted(4, 'Y'), !draining, `draining=${draining}`);
  }

  // 3e 批次固定截止时间：后车不续窗，窗口关闭后恢复等待年龄/等待链优先；步外 request/release 立即结算。
  {
    const pf = (a, b) => { const pa = a.plan || a, pb = b.plan || b; return !!(pa.hard & pb.hard) || !!(pa.soft & pb.soft); };
    const D = new IntersectionController(pf, true);
    D.beginStep();
    D.request({ node: 6, id: 'P', conflictKeys: ['kp'], path: { hard: 1, soft: 0, heading: 0 }, waitAge: 10 });
    D.endStep();
    D.advance(7);
    D.beginStep();
    D.request({ node: 6, id: 'O', conflictKeys: ['ok'], path: { hard: 4, soft: 0, heading: 1 }, waitAge: 50 });
    D.request({ node: 6, id: 'B1', conflictKeys: ['ok'], path: { hard: 0, soft: 2, heading: Math.PI / 2 }, waitAge: 5 });
    D.request({ node: 6, id: 'C1', conflictKeys: ['kc1'], path: { hard: 0, soft: 2, heading: 0 }, waitAge: 2 });
    D.endStep();
    assert(D.isGranted(6, 'P') && D.isGranted(6, 'O') && !D.isGranted(6, 'B1') && D.isGranted(6, 'C1'));
    D.advance(1.5); // t = 8.5 > 初始窗口 until = 8；期间新获准的 O 与 C1 均不得续窗。
    D.beginStep();
    D.request({ node: 6, id: 'C2', conflictKeys: ['kc2'], path: { hard: 0, soft: 2, heading: 0 }, waitAge: 1 });
    D.endStep();
    assert(!D.isGranted(6, 'C2'), 'later arrivals must not extend window past fixed deadline');

    // 步外立即结算与 age 推进
    const E = new IntersectionController(pc, true);
    assert(E.request({ node: 7, id: 's1', conflictKeys: ['a'], path: { tags: 1, heading: 0 }, waitAge: 0 }).granted);
    E.advance(2);
    assert.equal(E.get(7, 's1').granted, true);
    E.release(7, 's1');
    assert.equal(E.get(7, 's1'), null);
  }
  console.log('P4 controller unit boundaries OK.');
}

// 4) 持续灌车与出口堵后放开：统计各进口完成数、P95/最长等待、重叠、无证进入、残留预约；未通过车 0 删除。
async function inflowTrial({ blockSec = 0, spawnUntil = 56, maxSec = 170 }) {
  const t = await quietTraffic();
  const streams = [{ key: 'A', interval: 7.0, offset: 0 }, { key: 'C', interval: 7.6, offset: 0.7 }, { key: 'B', interval: 9.5, offset: 1.4 }];
  const due = [];
  for (const s of streams) for (let at = s.offset; at < spawnUntil - 1e-6; at += s.interval) due.push({ at, key: s.key, done: false });
  const records = [], blockers = [];
  let nextId = 500, unpassedDespawned = 0, despawnCalls = 0;

  const origDespawn = t._despawn.bind(t);
  t._despawn = (list, i) => { despawnCalls++; if (list[i]?._enteredOut === false) unpassedDespawned++; return origDespawn(list, i); };

  const be = city.edges[13059];
  for (let i = 0; i < (blockSec ? 2 : 0); i++) {
    const b = makeCar(t, 'A', 9000 + i, 1, 0);
    b.e = be; b.dir = 1; b.lane = 0; b.lanePos = 0; b.s = 5 + i * 7; b.route = []; b.decision = null;
    b.hire = true; b.hireStop = { edge: be.id, dir: 1, s: b.s, lane: 0 };
    t._place(b); t.cars.push(b); blockers.push(b);
  }
  t.hireCount = blockers.length;
  const initialCarCount = t.cars.length;
  let overlap = 0, unauth = 0, crossedUngranted = 0, cleanAt = null;
  let aEnteredDuringBlock = 0, aHeldAtLineDuringBlock = false;

  for (let f = 0; f < maxSec * 60; f++) {
    const now = f * dt;
    if (blockSec && now >= blockSec && blockers.length) {
      for (const b of blockers) { b.hireStop = null; b.hire = false; }
      t.hireCount = 0;
      blockers.length = 0;
    }
    for (const k of ['A', 'C', 'B']) {
      const item = due.find(d => !d.done && d.key === k && d.at <= now);
      if (!item) continue;
      const sp = specs[k], e = city.edges[sp.edge], d0 = 60, s = city.usableLength(e) - d0 - 2.65;
      let occupied = false;
      for (const c of t.cars) {
        if (c.mode === 'lane' && c.e === e && c.dir === sp.dir && Math.abs((c.lanePos ?? c.lane) - sp.lane) < 0.8 && Math.abs(c.s - s) < 13) { occupied = true; break; }
      }
      if (occupied) continue;
      const a = makeCar(t, k, nextId++, d0, 8);
      a._key = k; a._stuckT = 0; a._enteredOut = false; a._born = now;
      t.cars.push(a); records.push(a); item.done = true;
    }
    signalsStep(t);
    for (const a of records) {
      if (!a._enteredOut) {
        if (a.mode === 'lane' && a.e.id === specs[a._key].out) {
          a._enteredOut = true; a._doneT = now + dt;
          if (a._key === 'A' && now + dt < blockSec) aEnteredDuringBlock++;
        } else if (a.mode === 'lane' && a.e.id === specs[a._key].edge) {
          if (a.v < 0.3) a._stuckT += dt;
          const dL = city.usableLength(a.e) - a.s - a.len * 0.5 - 0.3;
          if (dL < -0.2 && !t.roadControl.isGranted(node, a.id)) crossedUngranted++;
          if (a._key === 'A' && now < blockSec && dL < 1.5 && a.v < 0.3) aHeldAtLineDuringBlock = true;
        }
      }
      if (a.mode === 'turn' && a.jn === node && !t.roadControl.isGranted(node, a.id)) unauth++;
    }
    for (let i = 0; i < t.cars.length; i++) for (let j = i + 1; j < t.cars.length; j++) {
      const a = t.cars[i], b = t.cars[j];
      if (Math.abs(a.x - b.x) > 8 || Math.abs(a.z - b.z) > 8) continue;
      overlap = Math.max(overlap, obbOverlap(a, b)?.depth || 0);
    }
    assert.equal(unpassedDespawned, 0, 'an unpassed vehicle was despawned');
    assert.equal(t.cars.length, initialCarCount + records.length, 'vehicle list shrank unexpectedly');
    if (due.every(d => d.done) && records.every(a => a._enteredOut) && records.every(a => a._rcNode !== node)) {
      const snap = t.roadControl.snapshot(node);
      if (!snap.granted.length && !snap.waiting.length) { cleanAt = +(now + dt).toFixed(2); break; }
    }
  }

  const by = {};
  for (const k of ['A', 'B', 'C']) {
    const list = records.filter(a => a._key === k), waits = list.map(a => a._stuckT).sort((a, b) => a - b);
    by[k] = {
      done: list.filter(a => a._enteredOut).length, spawned: list.length,
      p95Stuck: +(waits[Math.max(0, Math.ceil(waits.length * 0.95) - 1)] || 0).toFixed(3),
      maxStuck: +(Math.max(...waits, 0)).toFixed(3),
    };
  }
  const snap = t.roadControl.snapshot(node);
  const residual = snap.granted.length + snap.waiting.length;
  assert.equal(despawnCalls, 0, 'no car may be despawned in the inflow trial');
  assert.equal(t.cars.length, initialCarCount + due.length);
  assert(due.every(d => d.done), 'all demand must be injected');
  assert.equal(residual, 0);
  assert(overlap <= 0.005, `inflow overlap ${overlap}`);
  assert.equal(unauth, 0); assert.equal(crossedUngranted, 0);
  for (const k of ['A', 'B', 'C']) {
    assert.equal(by[k].done, by[k].spawned, `stream ${k} not fully drained`);
    assert(by[k].maxStuck < (blockSec ? 60 : 35), `stream ${k} max stationary wait ${by[k].maxStuck}`);
  }
  assert(cleanAt !== null && cleanAt < 165, `drain did not finish cleanly in time: ${cleanAt}`);
  if (blockSec) {
    assert.equal(aEnteredDuringBlock, 0, 'stream A entered exit 0 lane while exit storage was blocked');
    assert(aHeldAtLineDuringBlock, 'exit-block guard did not hold stream A at the line');
  }
  return { blockSec, dueTotal: due.length, cleanAt, by, overlap, unauth, crossedUngranted, unpassedDespawned, residual };
}

console.log('P4 inflow:', JSON.stringify(await inflowTrial({ blockSec: 0 })));
console.log('P4 exit-block-then-release:', JSON.stringify(await inflowTrial({ blockSec: 15 })));
console.log('PASS: junction-batch P4 order independence, co-release, fairness and unit boundaries.');
