// 复现：node tests/metro-exit.test.mjs。使用实际线网、车体位置、左右门状态与玩家移动，不只测点落在矩形内。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { MetroRide } from '../src/explore/metro_ride.js';
import { CONSIST, TrainDoors } from '../src/metro/train.js';
import { CBTC } from '../src/metro/signal.js';
import { trainStand } from '../src/metro/walk.js';

const city = buildCity(), ops = new MetroOps(city, { timeOfDay: 8, trains: false });
const p = { x: 0, y: 0, z: 0, phase: 0, h: 0, v: 0 };
const G = { city, metroOps: ops, tod: 8, player: p, xcam: { yaw: 0, blend() {} }, hud: {} };
const m = new MetroRide(G), dt = 1 / 30;
function trainStart(t, d, offset, tx) {
  const P = ops.carPose(t, d.car);
  const sx = (t.doorSide === 'left') === t.aEnd ? 1 : -1;
  Object.assign(m, { train: t, space: 'train', seat: null, ta: d.fromHead + offset, tx: sx * tx,
    vl: { x: 0, z: 0 }, drift: 0, lh: 0, _lastH: P.heading, view: 'first', prevView: 'first', cur: null });
  t.rider = true;
  const input = { x: Math.cos(P.heading) * sx, z: -Math.sin(P.heading) * sx, mag: 1 };
  G.xcam.yaw = Math.atan2(input.x, input.z);
  return input;
}
function alight(t, d, label, offset = 0, tx = .88) {
  const step = trainStart(t, d, offset, tx);
  for (let i = 0; i < 75 && m.space === 'train'; i++) {
    m._trainStep(dt, step);
    if (m.space === 'train') assert(trainStand(m.ta, m.tx, m._openOf(t)), label + ' 跨过门框或扶手柱');
  }
  assert.equal(m.space, 'station', label + ' 开门后下不去');
  assert.equal(m.sid, t.stationId);
  assert.equal(m.cur.lineId, t.lineId);
  assert(!t.rider && m.sw.stand(p.x, p.z, p.y), label + ' 落脚点无地面');
  const entry = t.path.stops[t.stopIdx];
  const i = d.car * 4 + d.door;
  const psd = entry.platform.psd[(t.dir > 0) === t.aEnd ? i : 23 - i];
  assert(Math.hypot(p.x - psd.x, p.z - psd.z) < .75, label + ' 误入别的门或股道');
  return psd;
}
function walkIn(t, psd, label) {
  const st = t.path.stops[t.stopIdx];
  const step = { x: Math.cos(psd.h) * st.platform.side, z: -Math.sin(psd.h) * st.platform.side, mag: 1 };
  Object.assign(m, { train: null, space: 'station', view: 'first' });
  t.rider = false;
  m._portals();
  G.xcam.yaw = Math.atan2(step.x, step.z);
  Object.assign(p, { x: psd.x - .7 * step.x, z: psd.z - .7 * step.z, h: G.xcam.yaw, y: psd.y, v: 0 });
  m.cur = m.sw.stand(p.x, p.z, p.y)?.cell;
  assert(m.cur, label + ' 门前没有可站立的候车位置');
  for (let i = 0; i < 35 && m.space === 'station'; i++) m._stationStep(dt, step);
}
function board(t, psd, d, label) {
  walkIn(t, psd, label);
  assert.equal(m.space, 'train', label + ' 开门后上不去');
  assert.equal(m.train, t);
  assert(Math.abs(m.ta - d.fromHead) < .4 && trainStand(m.ta, m.tx, m._openOf(t)), label + ' 未进入匹配车门');
}

// 真实 ATO 从相邻站驶入学府桥。门前正中直行原来会顶住扶手柱；偏门心 40 cm 会卡门框。
const school = city.metro.stations.find(s => s.name === '学府桥');
for (const dir of [1, -1]) {
  const path = ops.lines.get(3).ref[dir].path;
  const prior = path.stops[path.stops.findIndex(s => s.stationId === school.id) - 1];
  const t = ops.addPlayerTrain({ lineId: 3, dir, startStationId: prior.stationId, mode: 'ATO' });
  t.isPlayer = false;
  m._setStation(prior.stationId);
  for (let i = 0; i < 300 / dt && !(t.stationId === school.id && t.doors.anyOpen); i++) ops._updateTrain(t, dt);
  assert.equal(t.stationId, school.id);
  assert(t.doors.anyOpen && t.inWindow);
  for (const d of CONSIST.doorOffsets) for (const [a, x] of [[0, 0], [0.40, .88], [-.40, .88]]) {
    alight(t, d, '学府桥 ' + dir + ' ' + d.car + '/' + d.door, a, x);
  }
  console.log(city.metro.stations[prior.stationId].name + ' → 学府桥: 24 doors × 3 approaches OK, ATO error ' + t.stopErr.toFixed(3) + ' m');
  ops.removePlayerTrain();
}

const names = new Set();
let exited = 0, boarded = 0, endOnly = 0;
for (const ln of ops.lines.values()) {
  const t = ops.addPlayerTrain({ lineId: ln.id, dir: 1, mode: 'ATO' });
  for (const dir of [1, -1]) for (const alternate of [false, true]) {
    // 终点站两条股道都可折返；中间站不重复计入。
    const tr = (dir > 0) !== alternate ? '+' : '-';
    const path = ops.layout.tripPath(ln.id, dir, tr, tr);
    for (const [stopIdx, st] of path.stops.entries()) {
      if (alternate && !st.origin && !st.terminal) continue;
      m._setStation(st.stationId);
      names.add(m.S.name);
      for (const aEnd of [true, false]) for (const err of [0, -CBTC.window, CBTC.window]) {
        Object.assign(t, { aEnd, dir, path, stopIdx, d: st.d + err, doors: new TrainDoors() });
        ops._arrive(t, st, true);
        t.doors.update(3);
        assert(t.doors.anyOpen && t.v === 0);
        for (const d of CONSIST.doorOffsets) {
          const label = [m.S.name, ln.id, dir, st.track, aEnd ? 'A' : 'B', err, d.car + 1, d.door + 1].join('/');
          // 门心直行，以及极限停车偏差和人体位置反向叠加（学府桥等原来会被退回车内）。
          const offset = Math.sign(err) * (aEnd ? -.36 : .36);
          const psd = alight(t, d, label, offset);
          exited++;
          if (st.terminal) {
            assert.notEqual(m._boardTrain(), t, label + ' 下车同帧不能提示乘客重新上车');
            if (d.car === 0 && d.door === 0 && err === 0) assert.match(m.rightPanel(G), /终到清客/, label);
            walkIn(t, psd, label);
            assert.equal(m.space, 'station', label + ' 终到清客不应上车');
            endOnly++;
          } else {
            board(t, psd, d, label);
            boarded++;
          }
        }
      }
    }
  }
  ops.removePlayerTrain();
}
assert.equal(names.size, city.metro.stations.length);
assert.equal(exited, boarded + endOnly);
console.log(names.size + ' stations, both directions/A+B, nominal & ±0.5 m: ' + exited + ' alights, ' + boarded + ' boards, ' + endOnly + ' terminal rejections OK');

// 关门预警、关闭中、未打开、搭错侧以及超出停车窗均不得通行；楼梯围栏、非门区域和闸机不放宽。
const t = ops.addPlayerTrain({ lineId: 3, dir: 1, startStationId: school.id, mode: 'ATO' });
const st = t.nextStop, door = CONSIST.doorOffsets[0], psd = st.platform.psd[0];
m._setStation(school.id);
function reject(label) {
  const input = trainStart(t, door, 0, .88);
  for (let i = 0; i < 32; i++) m._trainStep(dt, input);
  assert.equal(m.space, 'train', label);
  walkIn(t, psd, label);
  assert.equal(m.space, 'station', label);
  assert(!m.sw.portals.some(c => c.enabled), label);
}
t.doors.update(3);
t.doors.close();
reject('warning');
t.doors.update(3.1);
t.doors.update(.2);
reject('closing');
t.doors.update(5);
reject('closed');
t.doors.open(st.doorSide); t.doors.update(.2);
reject('barely open');
t.doors.update(3);
t.d = st.d + CBTC.window + .01;
reject('outside stop window');
t.d = st.d;
t.dyn.v = .5;
reject('moving');
t.dyn.v = 0;
t.doors = new TrainDoors();
t.doors.open(st.doorSide === 'left' ? 'right' : 'left'); t.doors.update(3);
reject('wrong side');
t.doors = new TrainDoors();
t.doors.open(st.doorSide); t.doors.update(3);
const input = trainStart(t, door, 1.4, 0);
for (let i = 0; i < 40; i++) m._trainStep(dt, input);
assert.equal(m.space, 'train');
assert(Math.abs(m.tx) < 1, '不能从座椅和车壁穿过');
assert(!trainStand(door.fromHead, .35, m._openOf(t)), '扶手柱实体仍须保留');
console.log('Door interlocks, closed side, poles and cabin walls OK');
