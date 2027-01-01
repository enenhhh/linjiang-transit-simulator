// 真实城市几何、真实积分器；固定路权、车长和车流输入，仅关闭随机生成与渲染。
// 复算：node tests/road-policy.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';

const city = buildCity(20261029), dt = 0.05;
const make = (signals = null) => new Traffic(null, city, signals, {
  passengerRate: 0, maxBuses: 0, maxCars: 0, maxPeds: 0, maxBikes: 0, busPriority: false,
});
const green = { isSignalized: () => true, rawState: () => ({ color: 'green', remain: 90 }) };
function car(t, id, from, to, distance, v, len = 4.6) {
  const e = city.edges[from], next = city.edges[to];
  const node = (e.b === next.a || e.b === next.b) ? e.b : e.a;
  const dir = e.b === node ? 1 : -1;
  const a = {
    id, e, dir, lane: 0, lanePos: 0, s: city.usableLength(e) - len / 2 - 0.3 - distance,
    mode: 'lane', route: [{ edge: to, dirSign: next.a === node ? 1 : -1 }],
    type: 'car', kind: 'taxi', v, vf: 1, len, wid: 1.8, latExtra: 0, waitT: 0, blockT: 0,
    honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 1e3,
    P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, p: 0.3, th: 0.3, cool: 10, honk: 3.5, yellow: 'smart' },
  };
  t._place(a); t._decide(a); t.cars.push(a);
  assert.equal(a.decision.edge.id, to);
  return a;
}
function tick(t) {
  t.time += dt; t._dt = dt;
  t.roadControl.advance(dt); t._rebuildHash(null);
  for (const a of t.cars) {
    if (a.mode === 'lane') t._updateLaneAgent(a, dt, {});
    else t._updateTurnAgent(a, dt, {});
    t._place(a);
  }
  for (const b of t.buses) t._updateBus(b, dt, {});
}
function parked(t, edge, dir, lane, s, height = 0) {
  const obstacle = { kind: 'taxi', len: 4.6, wid: 1.8, ...city.laneCenter(edge, dir, lane, s) };
  obstacle.y += height;
  t.extraObstacles.push(obstacle);
}

// 中环高架辅路 × 东湖路：一辆 4.6m 出租车驶入出口 0.685m 时原先就解锁了。
for (const len of [4.6, 7.2]) {
  const t = make(), a = car(t, 1, 173, 174, 18, 6, len);
  let release = null, waiting = false;
  for (let i = 0; i < 300; i++) {
    tick(t);
    if (a.e.id !== 174) continue;
    if (!waiting) {
      const { conflictKeys } = t.roadControl.get(314, a.id);
      const permit = t.roadControl.request({ node: 314, id: 'next', conflictKeys, waitAge: 300 });
      assert(!permit.granted); waiting = true;
    }
    if (t.roadControl.isGranted(314, 'next')) { release = a.s; break; }
    assert(t.roadControl.isGranted(314, a.id));
  }
  assert(release > len / 2 + 2 && release < len / 2 + 3);
  console.log('车长 / 出口解锁位置 (m):', len, release.toFixed(3));
}

// 在没有驶出的情况下撤回、进入后车辆被回收，均不遗留占用或排队记录。
for (const departed of [false, true]) {
  const t = make(), a = car(t, 1, 173, 174, 6, 3);
  tick(t);
  if (departed) for (let i = 0; i < 300 && a.e.id !== 174; i++) tick(t);
  assert.equal(a.e.id === 174, departed);
  assert(t.roadControl.isGranted(314, a.id));
  t._despawn(t.cars, 0);
  assert.deepEqual(t.roadControl.snapshot(314), { node: 314, granted: [], waiting: [] });
}

// 两个相交车流同时进场。一路下游有排队时不应阻止另一路；释放后双方均需通过。
let finished = 0;
for (const delay of [0, 14]) for (const speed of [0, 5, 10, 14]) {
  const t = make(), d = speed > 8 ? 37 : 14;
  const a = car(t, 11, 173, 174, d, speed), b = car(t, 22, 13310, 13311, d, speed);
  if (delay) parked(t, 174, 1, 0, 5 + 2.3);
  let crossTime;
  for (let i = 0; i < 500; i++) {
    if (t.time >= delay) t.extraObstacles.length = 0;
    tick(t);
    if (b.e.id === 13311 && b.s > 4.3) crossTime ??= t.time;
    if (t.time < delay) {
      assert.equal(a.e.id, 173);
      assert(city.usableLength(a.e) - a.s > a.len / 2);
      assert.equal(t.roadControl.get(314, a.id), null);
    }
    for (const c of [a, b]) if (c.jn === 314) assert(t.roadControl.isGranted(314, c.id));
    if (crossTime && a.e.id === 174 && a.s > 4.3) { finished += 2; break; }
  }
  if (delay) assert(crossTime < delay);
}
assert.equal(finished, 16);
console.log('无灯交叉车流：16/16，未获准进入 0');

// 出口车道剩 5m 不可用，即使绿灯也不能停在路口。邻道、桥上车辆不拦截，空位够长则正常通过。
for (const signals of [null, green]) for (const [lane, height, space] of [[0,0,5], [1,0,5], [0,8,5], [0,0,10]]) {
  const t = make(signals), a = car(t, 11, 173, 174, 18, 6);
  parked(t, 174, 1, lane, space + 2.3, height);
  for (let i = 0; i < 300 && !(a.e.id === 174 && a.s > 5); i++) tick(t);
  const blocked = lane === 0 && height === 0 && space === 5;
  assert.equal(a.e.id, blocked ? 173 : 174);
  if (blocked) {
    assert.equal(a.mode, 'lane'); assert.equal(a.v, 0);
    t.extraObstacles.length = 0;
    for (let i = 0; i < 300 && a.e.id !== 174; i++) tick(t);
    assert.equal(a.e.id, 174);
  }
}
{
  const signals = { nodes: new Map([[314, { pedOnlyB: true }]]), rawState: () => ({ color: 'red', remain: 10 }) };
  const t = make(signals), a = car(t, 11, 173, 174, 1, 0);
  assert.equal(t._rightRedClear(a, 314), false);
  Object.assign(a, { reckless: true, kind: 'ebike', bike: true });
  a.decision.runRed = true;
  t._crossBusy = () => false;
  assert.equal(t._junctionStop(a, 3, {}), 3, '行人专相位路口不随机闯红');
  signals.nodes.clear();
  // changeSignal clears stale runRed at the first new red phase (including the previous call).
  // Set the scripted reckless decision on the already observed red, not on an unobserved phase.
  a.decision.runRed = true;
  assert.equal(t._rightRedClear(a, 314), true);
  assert.equal(t._junctionStop(a, 3, {}), Infinity, '其余路口保留原激进行为');
}

// 08:00 节点 90 的实测快照：上一处转弯结束时，预测并道车辆净距为 0.5m；
// 真实前车已经离开，下一路口仍有 70m。旧逻辑会在空路上反复按照过期预测刹停。
{
  const t = make(green), a = car(t, 4987, 453, 11984, 70.62, 0);
  a.lane = a.lanePos = 1;
  t._place(a);
  const start = a.s;
  Object.assign(a, { _plGap: 0.5, _plV: 7.14, _squeeze: true });
  for (let i = 0; i < 40; i++) tick(t);
  assert.equal(a._plGap, Infinity);
  assert.equal(a._squeeze, false);
  assert(a.s > start + 3 && a.v > 3, '出弯后不应跟随已不存在的前车');
}

// 茂林路连接段实长 3.077m，下一路口的预约不能把前一个的车尾保护冲掉。
{
  const t = make(), a = car(t, 73, 15561, 8817, 16, 5);
  a.route.push({ edge: 11993, dirSign: city.edges[11993].a === 2369 ? 1 : -1 });
  let both = false;
  for (let i = 0; i < 700; i++) {
    tick(t);
    const old = t.roadControl.isGranted(12037, a.id);
    both ||= old && t.roadControl.isGranted(2369, a.id);
    if (a.e.id === 8817) {
      const s = a.mode === 'lane' ? a.s : city.usableLength(a.e) + a.ts;
      assert.equal(old, s <= 4.3);
    }
    if (a.e.id === 11993 && a.s > 5) break;
  }
  assert(both);
  assert.equal(a.e.id, 11993);
  for (const node of [12037, 2369]) assert.equal(t.roadControl.get(node, a.id), null);
}

function turnAt39(t, id, rev, start) {
  const g = t._routeGeo(id, rev), k = g.stopAt.findIndex(st => st.stopId === 39);
  assert(k >= 0);
  const L = g.lines.find(l => l.s > g.stopAt[k].s);
  assert.equal(L.tt, 'left');
  const b = t._addBus(city.lines[id], rev, L.s - start);
  return { b, L, k };
}
// 12m 公交左转后出口只有 8m，不得让车尾压在路口；20m 空位足够。
for (const space of [8, 20]) {
  const t = make(), { b, L, k } = turnAt39(t, 0, true, 40);
  b.stopIdx = k + 1; b.laneStep = b.laneOffset = L.offIn; t._placeBus(b);
  parked(t, L.edgeOut, L.dirOut, 0, space + 2.3);
  for (let i = 0; i < 500; i++) tick(t);
  if (space === 8) {
    assert(b.s + b.len / 2 < L.s && b.v === 0);
    t.extraObstacles.length = 0;
    for (let i = 0; i < 400; i++) tick(t);
  }
  assert(b.s - b.len / 2 > L.sExit);
}

// 光明大道二环路口站：取到停止线 34m 的新站位，保持同一三车道断面。
// 3 条线 × 2 个信号起点 × 3 个邻道阻挡时长 × 3 个实际停车位置。
let passed = 0;
for (const [id, rev] of [[0,true], [17,false], [70,false]]) {
  for (const red of [0,15]) for (const delay of [0,8,20]) for (const early of [0,2,3]) {
    const t = make({ ...green, rawState: n => n === 90 ? { color: t.time < red ? 'red' : 'green', remain: 90 } : null });
    const { b, L, k } = turnAt39(t, id, rev, 34 + early);
    Object.assign(b, { stopIdx: k, curStop: 39, state: 'closing', doorT: 0 });
    if (delay) parked(t, L.edge, L.dirIn, 1, city.usableLength(L.edge) - 34 - early + 2);
    let entered = false;
    for (let i = 0; i < 1000; i++) {
      if (t.time >= delay) t.extraObstacles.length = 0;
      const prev = b.laneOffset, speed = b.v;
      tick(t);
      if (speed === 0) assert.equal(b.laneOffset, prev, '停车不能原地横移');
      if (t.time < delay) assert.equal(b.laneOffset, 0, '不能抢占邻道');
      if (!entered && b.s + b.len / 2 >= L.s) {
        assert(t.time >= red && t.time >= delay);
        assert(Math.abs(b.laneOffset - L.offIn) < 0.5);
        entered = true;
      }
      if (entered && b.s - b.len / 2 > L.sExit) { passed++; break; }
    }
  }
}
assert.equal(passed, 54);
console.log('光明大道二环路口站发车：54/54 安全转入内道并整车驶出');

// 原网的真实道路序列，连续两个四车道直行口后只有 41m 便要左转。
// 既要提前排到内侧，也不能在路口前尚有停站时抢先并线。
{
  const id = city.lines.length, line = { id, name: '合流测试', stops: [], loop: false,
    legs: [68, 12205, 9902, 9903].map(edge => ({edge, dirSign: 1})) };
  city.lines.push(line);
  const t = make(), g = t._routeGeo(id, false);
  const b = { geo: g, s: 15, v: 10, len: 10.5, laneOffset: 0, laneStep: 0 };
  assert.deepEqual(g.lines.map(l => l.tt), ['straight', 'straight', 'left']);
  assert.equal(t._busLanePlan(b, g, 999, false).goal, -10.5);
  assert.equal(t._busLanePlan(b, g, 130, true).goal, null);
  city.lines.pop();
}
console.log('公交出口容量、连续直行口预并线和行人专相位通过');

// 西枢纽回归：步行玩家不是正在并线的车辆；真车仍触发强制让行。
{
  const t = make(), a = { x: -2.53, z: -.05, h: .15, y: 0, len: 5.2, wid: 1.85, v: 0 };
  const car = { x: 0, z: 0, h: 0, y: 0, speed: 3, len: 4.5, wid: 1.8 };
  for (const flag of ['ped', 'noHash']) {
    t.player = { ...car, [flag]: true };
    assert.equal(t._playerSignalYield(a), 0);
  }
  t.player = car;
  assert.equal(t._playerSignalYield(a), 2);
}
