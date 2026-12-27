// node tests/road-102-reservations.test.mjs
// 102 路实图，预约/积分使用生产代码，不启用随机生成和渲染。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';

const city = buildCity(20261029), signals = new SignalSystem(city);
const t = new Traffic(null, city, signals, { driverSeed: 7331, maxCars: 0, maxBikes: 0, maxPeds: 0, maxBuses: 0, passengerRate: 0 });
const route = t._routeGeo(city.lines.find(l => l.name === '102路').id, false);
let number = 0;
function car(node, from, to, lane, len = 4.7, distance = .05) {
  const e = city.edges[from], edge = city.edges[to];
  const dir = e.b === node ? 1 : -1, dirOut = edge.a === node ? 1 : -1;
  assert.equal(t.endNode(e, dir), node);
  assert.equal(t.startNode(edge, dirOut), node);
  const a = {
    id: ++number, e, dir, lane, lanePos: lane, s: city.usableLength(e) - len / 2 - .3 - distance,
    mode: 'lane', route: [{ edge: to, dirSign: dirOut }], kind: len > 5 ? 'truck' : 'sedan',
    type: 'car', v: 0, vf: 1, len, wid: len > 5 ? 2.3 : 1.82, latExtra: 0, waitT: 0,
    blockT: 0, honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 1e3,
    P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, p: .3, th: .3, cool: 10, honk: 3.5, yellow: 'smart' },
    decision: { node, edge, dir: dirOut, tt: city.turnType(node, e, dir, lane, edge, dirOut) },
  };
  t._place(a);
  return a;
}

let parallel = 0, merges = 0;
for (const { node } of route.lines) {
  const legs = city.nodes[node].edges;
  if (legs.length < 3 || signals.isSignalized(node)) continue;
  for (const from of legs) for (const to of legs) {
    if (from === to) continue;
    const lanes = Math.min(city.edges[from].lanes, city.edges[to].lanes);
    for (let i = 0; i + 1 < lanes; ++i) {
      const a = car(node, from, to, i), b = car(node, from, to, i + 1);
      if (a.decision.tt !== 'straight' || b.decision.tt !== 'straight') continue;
      // 线路中的新华路 BRT 限制可令两车进入同一个出口道，不能一律按直行放行。
      const merge = t._outLane(a, a.decision) === t._outLane(b, b.decision);
      assert(t._rcRequest(a, node, .05).granted);
      const second = t._rcRequest(b, node, .05);
      assert.equal(second.granted, !merge, [node, from, to, i].join('/'));
      if (merge) { merges++; assert.deepEqual(second.blockedBy, [a.id]); } else parallel++;
      t._rcRelease(a);
      assert(t.roadControl.isGranted(node, b.id));
      t._rcRelease(b);
    }
  }
}
assert(parallel >= 26 && merges >= 8, '102 路沿线回归样本缺失');

// 同一实际交叉口，横穿和同车道跟车均不能抢走预约。高龄等待者也不能越过已占路权车辆。
const node = 1094;
for (const other of [car(node, 4101, 10696, 0), car(node, 12242, 490, 0, 7.2, 7.8)]) {
  const lead = car(node, 12242, 490, 0);
  assert(t._rcRequest(lead, node, .05).granted);
  other.waitT = 200;
  assert.deepEqual(t._rcRequest(other, node, .05).blockedBy, [lead.id]);
  t._rcRelease(lead, .05);
  t._rcAdvanceExit(lead, 4);
  assert(!t.roadControl.isGranted(node, other.id));
  t._rcAdvanceExit(lead, .4);
  assert(t.roadControl.isGranted(node, other.id));
  t._rcRelease(other);
}

// 南湖路 × 星河南大道：车头距停止线相同的两车应同时沿独立出口通过。
// 交换车长与驾驶顺序，实测车身间隙和两车在路口内的重叠时间。
for (const lengths of [[4.7, 7.2], [7.2, 4.7]]) {
  const pair = lengths.map((len, lane) => car(node, 12242, 490, lane, len));
  t.cars.push(...pair);
  let both = 0, minGap = Infinity;
  for (let i = 0; i < 200; ++i) {
    signals.update(.05);
    t.update(.05, { player: { ...city.nodes[node], ped: true, noHash: true }, timeOfDay: 12 });
    if (pair.every(a => a.mode === 'turn' && a.jn === node)) {
      both++;
      const [a, b] = pair;
      for (const c of pair) assert(t.roadControl.isGranted(node, c.id));
      const lateral = Math.abs((a.x - b.x) * Math.cos(a.h) - (a.z - b.z) * Math.sin(a.h));
      minGap = Math.min(minGap, lateral - (a.wid + b.wid) / 2 - Math.abs(Math.sin(a.h - b.h)) * b.len / 2);
    }
    if (pair.every(a => a.e.id === 490 && a.s > 7)) break;
  }
  assert(both > 60 && minGap > .7, '必须实际并行、保持车距');
  assert(pair.every(a => a.e.id === 490 && a.s > 7), '两个车道都应通过');
  assert.equal(t.roadControl.snapshot(node).granted.length, 0);
  while (t.cars.length) t._despawn(t.cars, 0);
  console.log({ lengths, parallelSeconds: both * .05, minGap });
}
console.log({ parallel, merges });

// 复现两条同向车道各排八辆的车队。只比较路口本身：无额外车流，
// 驶出 25 米的车辆移出观察区；不能通过删掉未过线车辆或放松跟车距离达标。
for (const [id, from, to, expected] of [[7156, 14738, 14737, 16], [1094, 12242, 490, 14], [1292, 13366, 540, 14]]) {
  const fronts = [.05, .05], crossed = new Set();
  for (let k = 0; k < 8; k++) for (let lane = 0; lane < 2; lane++) {
    const len = (lane + k) % 3 ? 4.7 : 7.2;
    const a = car(id, from, to, lane, len, fronts[lane]);
    t.cars.push(a);
    fronts[lane] += len + 2.2;
  }
  let gap = Infinity;
  for (let frame = 0; frame < 1200; frame++) {
    signals.update(.05);
    t.update(.05, { player: { ...city.nodes[id], ped: true, noHash: true }, timeOfDay: 12 });
    for (let k = t.cars.length - 1; k >= 0; k--) {
      const a = t.cars[k];
      if (a.mode === 'turn') assert(t.roadControl.isGranted(id, a.id));
      for (let j = k - 1; j >= 0; j--) {
        const b = t.cars[j], dx = b.x - a.x, dz = b.z - a.z;
        const cs = Math.abs(Math.cos(a.h - b.h)), sn = Math.abs(Math.sin(a.h - b.h));
        const side = Math.abs(dx * Math.cos(a.h) - dz * Math.sin(a.h)) - (a.wid + b.wid * cs + b.len * sn) / 2;
        const head = Math.abs(dx * Math.sin(a.h) + dz * Math.cos(a.h)) - (a.len + b.len * cs + b.wid * sn) / 2;
        gap = Math.min(gap, Math.max(side, head));
      }
      if (a.e.id === to) {
        crossed.add(a.id);
        if (a.s > 25) t._despawn(t.cars, k);
      }
    }
  }
  assert(gap > .7, '车身安全间隙 ' + id);
  assert(crossed.size >= expected, '直行车队在一分钟内完成通过的车辆不足 ' + id);
  console.log({ node: id, exitedIn60s: crossed.size, minGap: gap });
  while (t.cars.length) t._despawn(t.cars, 0);
}
