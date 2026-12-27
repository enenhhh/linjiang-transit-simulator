// 新华路 102 路前方的社区21：强制左转的「让位」不是强制并线。
// 在实际三车道上检查空间、速度、层高和车身间隙。无随机额外车流。
// node tests/road-queued-turn-guards.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { tuneCarDriver } from '../src/road_driver.js';
import { mergeLimit } from '../src/merge_courtesy.js';

const city = buildCity(20261029), line = city.lines.find(l => l.name === '社区21');
const create = () => new Traffic(null, city, new SignalSystem(city), {
  driverSeed: 365102, maxBuses: 0, maxCars: 0, maxPeds: 0, maxBikes: 0, passengerRate: 0, busPriority: false,
});
const find = rev => create()._routeGeo(line.id, rev).lines.find(L => L.node === 1292 && L.edge === 540 && L.tt === 'left');
const rev = !find(false), L = find(rev), e = city.edges[L.edge], U = city.usableLength(e);

function scene(type) {
  const t = create(), b = t._addBus(line, rev, L.s - 26.7 - (type === 'b8' ? 4 : 6), 0, type, 'normal');
  b._lcWait = 15; b.v = .03; b.acc = 0;
  t._placeBus(b);
  const s = U - (L.s - b.s), plan = t._busLanePlan(b, b.geo, 260, true);
  assert(plan.needLane && plan.goal === -7 && b.roadEdge === 540 && b.roadNode == null);
  function car(offset, v = 0, lane = 1) {
    const a = {
      id: t._nid++, type: 'car', kind: 'sedan', e, dir: L.dirIn, lane, lanePos: lane, mode: 'lane', v, vf: 1, acc: 0,
      len: 4.7, wid: 1.82, latExtra: 0, waitT: 0, blockT: 0, honkCd: 0, panic: 0, flash: 0, cutT: 0, lcCd: 1e3,
      s: s + offset, route: [{ edge: 13366, dirSign: city.edges[13366].a === 1292 ? 1 : -1 }],
      P: { v0: 1, T: 1.7, s0: 2, a: 1.6, b: 2, jUp: 1.9, jDn: 2.8, p: .3, th: .3, cool: 10, honk: 3.5, yellow: 'smart' },
    };
    t._drivers.take(a, 'auto', { pace: 5, lane: 5, horn: 4 });
    tuneCarDriver(a); t._place(a); t._decide(a); t.cars.push(a);
    return a;
  }
  return { t, b, s, car };
}

// 静态近车条件下只执行公交决策和后车礼让，不移动探针车辆。
for (const type of ['b8', 'b12']) {
  for (const test of ['level', 'opposite', 'speed', 'alongside', 'tight-rear', 'front', 'safe', 'eligible']) {
    const { t, b, car } = scene(type), d = b.len / 2 + 2.35;
    const offset = test === 'alongside' ? 0 : test === 'front' ? d + 3 : test === 'tight-rear' ? -d - 1 : -d - 8;
    const a = car(offset, test === 'speed' ? 15 : 0);
    if (test === 'level') a.y += 8;
    if (test === 'opposite') a.h += Math.PI;
    if (['level', 'opposite', 'speed', 'eligible'].includes(test)) car(0); // 保持并排车，检验排队让行
    const before = [a.x, a.z, a.v];
    let cap = Infinity;
    for (let k = 0; k < 30; k++) {
      t.signals.update(.05); t._dt = .05; t.time += .05; t._rebuildHash(null);
      cap = Math.min(cap, mergeLimit(a, t.time));
      t._updateBus(b, .05, { weather: 'clear', timeOfDay: 8 });
      if (b.laneStep < -.1) break;
    }
    if (['level', 'opposite', 'speed', 'alongside'].includes(test)) assert(!Number.isFinite(cap), '误拦后车 ' + test);
    if (test === 'safe') assert(b.laneStep <= -3.4, '安全空隙仍应允许并线');
    else assert(Math.abs(b.laneStep) < .1, '危险并入 ' + test);
    if (test === 'eligible') assert(Number.isFinite(cap) && cap >= -1.4);
    assert.deepEqual(before, [a.x, a.z, a.v]);
  }
}

// 对两个有向矩形的四条轴做投影，最大正间距代表至少一条分离轴。
function separation(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const cs = Math.abs(Math.cos(a.h - b.h)), sn = Math.abs(Math.sin(a.h - b.h));
  const axis = (c, o) => Math.max(
    Math.abs(dx * Math.sin(c.h) + dz * Math.cos(c.h)) - (c.len + o.len * cs + o.wid * sn) / 2,
    Math.abs(dx * Math.cos(c.h) - dz * Math.sin(c.h)) - (c.wid + o.wid * cs + o.len * sn) / 2);
  return Math.max(axis(a, b), axis(b, a));
}

// 相邻两列实车同时排队：运行完整更新，不能原地侧滑、跳过一条车道或穿模。
for (const type of ['b8', 'b12']) for (const dt of [.1, .05]) {
  const { t, b, s, car } = scene(type);
  for (const lane of [1, 0]) for (let pos = U - 2.7; pos >= 3; pos -= 7.15) car(pos - s, 0, lane);
  let gap = Infinity;
  const steps = [];
  for (let k = 0; k < 100 / dt; k++) {
    t.signals.update(dt);
    const old = b.laneOffset, v = b.v, step = b.laneStep;
    const player = { x: b.x, z: b.z, h: b.h, speed: b.v, noHash: true };
    t.update(dt, { timeOfDay: 8, player, weather: 'clear', grip: 1 });
    if (Math.abs(b.laneStep - step) > 2.5) steps.push(b.laneStep);
    if (v < .2) assert.equal(old, b.laneOffset, '原地横移');
    for (const a of t.cars) gap = Math.min(gap, separation(a, b));
    if (b.s + b.len / 2 >= L.s) break;
  }
  assert(gap > .15, '并线时挤占实际车身');
  assert(steps.length === 2 && Math.abs(steps[0] + 3.5) < .15 && Math.abs(steps[1] + 7) < .15);
  assert(b.laneOffset < -6.85 && b.s + b.len / 2 >= L.s, '应完成两次独立并线后到达路口');
  console.log({ type, dt, elapsed: t.time.toFixed(2), minGap: gap.toFixed(3), steps });
}
