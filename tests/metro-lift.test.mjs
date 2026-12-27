// 实际线网，逐帧乘梯。node tests/metro-lift.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroRide } from '../src/explore/metro_ride.js';
import { LIFT, liftLevel } from '../src/metro/lift.js';
import { walkSearch } from '../src/metro/walk.js';

const city = buildCity(), p = { x: 0, y: 0, z: 0, h: 0, v: 0, phase: 0 };
const G = { city, player: p, metroOps: { trains: [] }, tod: 8, xcam: { yaw: 0, fpPitch: 0 }, hud: {} };
const m = new MetroRide(G), dt = 1 / 30, idle = { x: 0, z: 0, mag: 0 };
let label, lifts = 0, towers = 0, trips = 0, routes = 0;
function step(inp = idle) {
  const { x, y, z } = p;
  m._stationStep(dt, inp);
  assert(Math.abs(p.y - y) < .072 && Math.hypot(p.x - x, p.z - z) < .24, label + ': 不能瞬移');
  assert(m.sw.stand(p.x, p.z, p.y, m.cur), label + ': 实际身体圆周没有落脚点');
}
function until(fn, max = 500) {
  for (let i = 0; i < max && !fn(); i++) step();
  assert(fn(), label + ': 等待超时 ' + m.prompts(G)[0]?.text + ' ' + fn);
}
function act(op) {
  assert.equal(m.lifts.context()?.op, op, label);
  const h = m.prompts(G);
  assert.equal(h[0].key, 'E');
  assert.equal(m.touchActions(h)[0].id, 'interact');
  assert(m.action(G, 'interact'));
}
function place(car, i, u = LIFT.stop, v = 0) {
  const [x, z] = car.F.P(car.side(i) * u, v);
  Object.assign(p, { x, z, y: car.height(i), v: 0, h: car.F.h + (car.side(i) === 1 ? Math.PI : 0) });
  G.xcam.yaw = p.h;
  m.cur = m.sw.stand(x, z, p.y)?.cell;
  assert(m.cur, label + ': 无法在门口站立');
}
// 用同一套身体圆周碰撞走到实际闸机/候车区，而不只验证井口局部有落脚点或抽象图可达。
function checkRoute(car, i, paid) {
  place(car, i);
  const { spec } = car;
  const platform = paid && i === 1;
  const gates = m.sw.gates.filter(g => g.lineId === spec.lineId);
  const waits = m.sw.st.waitPoints.filter(t => t.lineId === spec.lineId && (!spec.track || t.track === spec.track));
  const goal = q => platform ? q.cell.level === 'platform' && waits.some(t => Math.hypot(q.x - t.x, q.z - t.z) < .9)
    : q.cell.level === 'concourse' && gates.some(g => {
      const l = g.F.L(q.x, q.z), side = (l.u - g.u) * g.paidDir * (paid ? 1 : -1);
      return side > .75 && side < 1.9 && Math.abs(l.v - g.v) < .7;
    });
  // 大型换乘厅的本侧可能没有出口，须横跨付费厅前往另一端的有效闸机。
  // 调高搜索预算并保留同线、免台阶、不可穿闸的限制，不能用以前的空闸口充数。
  const r = walkSearch(m.sw, p, goal, { step: .45, maxN: 70000, noGates: true });
  assert(r?.pts?.length, label + ': 候梯区与' + (platform ? '站台候车点' : '闸机') + '不通');
  assert(r.pts.every(q => q.cell.kind === 'floor'), label + ': 未找到平层步行路线');
  routes++;
}
function ride(car, i, manual = false) {
  const j = 1 - i;
  if (car.phase !== 'open') {
    act('call');
    if (car.floor !== i) {
      until(() => car.phase === 'moving');
      assert.equal(car.door, 0); assert.notEqual(car.y, p.y);
    }
    until(() => car.phase === 'open');
  }
  assert.equal(car.floor, i);
  assert.equal(car.door, 1);
  if (manual) {
    const walk = { x: -car.F.fx * car.side(), z: -car.F.fz * car.side(), mag: 1 };
    for (let k = 0; k < 40 && m.cur !== car.cell; k++) step(walk);
    assert.equal(m.cur?.kind, 'lift', label);
    step(); step(); step();
    until(() => p.v === 0);
  } else {
    act('enter');
    until(() => !m.lifts.walk);
  }
  assert.equal(m.cur.kind, 'lift', label);
  const before = p.y;
  act('select');
  assert.equal(car.phase, 'closing');
  assert.equal(p.y, before);
  until(() => car.phase === 'moving');
  const moving = { x: car.F.fx, z: car.F.fz, mag: 1 };
  let n = 0;
  const { x, z } = p;
  for (; car.phase === 'moving' && n < 500; n++) {
    step(moving);
    assert.equal(p.x, x);
    assert.equal(p.z, z);
    assert.equal(car.door, 0);
    assert.equal(p.y, car.y);
    assert(car.speed >= 0 && car.speed <= LIFT.speed + 1e-8);
    assert(!m.sw.stand(p.x, p.z, car.height(i)), label + ': 非停靠层井口未锁');
  }
  assert(n > 90 && n < 500);
  assert.equal(car.phase, 'opening');
  assert.equal(p.y, car.height(j));
  until(() => car.phase === 'open');
  if (manual) {
    const walk = { x: car.F.fx * car.side(), z: car.F.fz * car.side(), mag: 1 };
    for (let k = 0; k < 40 && m.cur === car.cell; k++) step(walk);
    until(() => p.v === 0);
  } else {
    act('exit');
    until(() => !m.lifts.walk);
  }
  assert.equal(m.cur.level, liftLevel(car.spec, j), label);
  assert.equal(p.y, car.height(j));
  if (car.spec.track && j) assert.equal(m.cur.track, car.spec.track);
  trips++;
}
for (const S of city.metro.stations) {
  m._setStation(S.id);
  assert(m.sw.lifts.length >= S.lines.length);
  for (const car of m.sw.lifts) {
    lifts++;
    const paid = car.spec.purpose === 'platform';
    if (!paid) towers++;
    label = S.name + '/' + car.spec.lineId + '/' + (car.spec.track || car.spec.purpose) + '/' + (car.spec.ent ?? '');
    const ticket = m.ticket = paid ? { sid: S.id, time: 0 } : null;
    for (const i of [0, 1]) {
      assert(!m.sw.stand(car.F.x, car.F.z, car.height(i)), label + ': 闭门能进井道');
      if (paid || i === 1) checkRoute(car, i, paid);
      place(car, i, LIFT.stop, i ? -.27 : .46);
      assert.equal(m.cur.level, liftLevel(car.spec, i));
      if (liftLevel(car.spec, i) === 'concourse') {
        m.ticket = paid ? null : { sid: S.id };
        assert(!m.lifts.context()?.op, label + ': 未过闸能乘梯跨票区');
        m.ticket = ticket;
      }
      ride(car, i);
      assert.equal(m.ticket, ticket);
      assert.equal(m.balance, 100);
      until(() => car.phase === 'idle');
      car.reset();
    }
    if (S.name === '南门' || !paid || (S.name === '滨江南' && car.spec.lineId === 5)) {
      place(car, 0);
      ride(car, 0, true);
      until(() => car.phase === 'idle');
      ride(car, 1, true);
      until(() => car.phase === 'idle');
    }
    if (S.name === '南门') {
      place(car, 0, -2.08);
      assert(!m.lifts.context(), '隔后墙可呼梯');
      place(car, 0);
      act('call'); until(() => car.phase === 'open');
      place(car, 0, 1.18);
      for (let k = 0; k < 240; k++) step();
      assert.equal(car.door, 1, '门区有人时不可夹人');
      for (const [u, v] of [[0, 1], [0, -1], [-1, 0], [1, .8]]) {
        assert(!m.sw.stand(...car.F.P(u, v), car.y), '井道侧壁或门框可穿透');
      }
    }
    // 高架塔的步道与楼梯、地面门和站厅内门仍然相通。
    if (!paid) {
      const k = m.sw.towers.find(k => k.idx === car.spec.ent);
      for (const track of ['+', '-']) {
        const goal = m.sw.st.waitPoints.find(pt => pt.track === track).node;
        const route = m.LA.graph.findPath(k.E.groundNode, goal, { stepFree: true });
        assert(route, label + ': 高架出入口没有无台阶路径');
        const types = route.edges.map(id => m.LA.graph.edges[id].type);
        assert.deepEqual(types.filter(t => t !== 'walk' && t !== 'platformEdge'), ['elevator', 'gate', 'elevator']);
      }
      for (const i of [0, 1]) {
        place(car, i);
        const r = walkSearch(m.sw, p, q => q.cell === (i ? k.bridge : k.exit), { step: .35, maxN: 3500, noGates: true });
        assert(r?.pts?.length, label + ': 电梯未接通地面大门或连廊');
      }
    }
  }
}
console.log(city.metro.stations.length + ' stations / ' + lifts + ' lifts (' + towers + ' street towers) / ' + trips + ' rides / ' + routes + ' step-free approaches: call, open, enter, lock, travel, leave, fare zones OK');
