// 修复轮 3 的回归检查（node，无浏览器）：线网（§3.1）、键位表（§3.3 S33 / U15）。
// 用法：node tests/round3.test.mjs
import { buildCity } from '../src/city.js';
import { BUS_TYPES, busFleetForLine, busCompatibilityForLine, lineUsesXway, XWAY_MIN_SPEED } from '../src/vehicles.js';
import { STOP_NAME_MAX, clearanceNeed } from '../src/bus_fit.js';
import * as KM from '../src/keymap.js';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; } else { fail++; console.log('  FAIL', name, detail); } };
const city = buildCity();
const lines = city.lines, stops = city.stops;

// ---------- §3.1 线网 ----------
ok('S15/S18 线路数 ≥ 115', lines.length >= 115, lines.length);
ok('netFix 没有剩下的孤岛', city.netFix && city.netFix.islandsLeft === 0, JSON.stringify(city.netFix));
{
  const sec = city.roadSections || {};
  ok('S02 道路断面五类都有', ['A1', 'A2', 'A3', 'S1', 'S2'].every(k => sec[k] > 0), JSON.stringify(sec));
}
{
  // U17余：站名简称
  const list = Object.values(stops).filter(s => s && s.name);
  const long = list.filter(s => s.name.length > STOP_NAME_MAX);
  ok('U17 长站名都有简称', long.every(s => s.short && s.short.length <= STOP_NAME_MAX), long.filter(s => !s.short || s.short.length > STOP_NAME_MAX).slice(0, 3).map(s => s.name).join(','));
  const byShort = new Map(); for (const s of long) { if (!byShort.has(s.short)) byShort.set(s.short, new Set()); byShort.get(s.short).add(s.name); }
  ok('U17 简称不重名', [...byShort.values()].every(v => v.size === 1), [...byShort].filter(([, v]) => v.size > 1).slice(0, 3).map(([k]) => k).join(','));
}
{
  // S04/S05：高速匝道
  const stubs = city.motorwayStubs || {};
  ok('S04 断头匝道已标记', stubs.edges > 0 || Object.keys(stubs).length > 0, JSON.stringify(stubs).slice(0, 120));
  const stubEdge = new Set(city.edges.filter(e => e.stub).map(e => e.id));
  const onStub = lines.filter(l => [...(l.legs || []), ...(l.legsBack || [])].some(g => stubEdge.has(g.edge ?? g.e ?? g[0])));
  ok('S04 没有公交线路走断头匝道', onStub.length === 0, onStub.map(l => l.name).join(','));
  const notes = city.motorwayNotes || [];
  ok('S04 港口出口匝道已补', notes.some(n => n.fixed), JSON.stringify(notes).slice(0, 200));
}
{
  // S06：加油 / 充电站、广场、限高
  const es = city.energyStations || [];
  ok('S06 加油站 ≥ 20', es.filter(e => e.kind === 'gas').length >= 20, es.filter(e => e.kind === 'gas').length);
  ok('S06 充电站 ≥ 20', es.filter(e => e.kind === 'charge').length >= 20, es.filter(e => e.kind === 'charge').length);
  ok('S06 广场 ≥ 10', (city.plazas || []).length >= 10, (city.plazas || []).length);
}
{
  // S13 / 限高：每条线的每款默认车型都能跑（没有任何警告），限高线路上没有超高的车
  const bad = [], tall = [];
  for (const l of lines) {
    const fleet = busFleetForLine(l); if (!fleet || !fleet.length) { bad.push(l.name + ':无车型'); continue; }
    for (const key of fleet) {
      const T = BUS_TYPES[key]; if (!T) { bad.push(l.name + ':未知车型 ' + key); continue; }
      const c = busCompatibilityForLine(l, key);
      if (c.warnings.length) bad.push(l.name + ':' + key + ':' + c.warnings[0].slice(0, 12));
      const lim = l.roadStats && l.roadStats.minHeightLimit;
      if (lim != null && clearanceNeed(T) > lim + 1e-6) tall.push(`${l.name}:${key}:${lim}`);
    }
  }
  ok('S13 每条线的默认车型没有适配警告', bad.length === 0, bad.slice(0, 5).join(' '));
  ok('S06 限高线路的默认车型都过得去', tall.length === 0, tall.join(' '));
  const limited = lines.filter(l => l.roadStats && l.roadStats.minHeightLimit != null);
  ok('S06 有线路经过限高路段（检查不是空的）', limited.length >= 1, limited.length);
  const low = limited.filter(l => l.trolley && l.roadStats.minHeightLimit < 4.5);
  ok('S06 无轨线路不走限高 4.5 m 以下的桥', low.length === 0, low.map(l => l.name).join(','));
  ok('S06 限高统计', city.heightLimits && city.heightLimits.underpasses > 100 && city.heightLimits.limited >= 1 && city.heightLimits.min >= 4, JSON.stringify(city.heightLimits));
  // S13：只有走快速路的线才配高速车型以外的限制 —— 走快速路 300 m 以上的线，默认车型最高车速都 ≥ 80
  const slow = lines.filter(l => lineUsesXway(l)).flatMap(l => busFleetForLine(l).filter(k => (BUS_TYPES[k].maxSpeed || 0) < XWAY_MIN_SPEED - 1e-6).map(k => l.name + ':' + k));
  ok('S13 走快速路的线路不配低速车', slow.length === 0, slow.join(' '));
}
{
  // S16：地铁 3、4、5 号线有停车场
  const ml = (city.metro && city.metro.lines) || [];
  const noYard = ml.filter(l => !(l.depot || l.yard)).map(l => l.name || l.id);
  ok('S16 每条地铁线有车辆段或停车场', ml.length >= 5 && noYard.length === 0, noYard.join(','));
}

// ---------- §3.3 键位 ----------
ok('S33 公共功能在各模式里主键一致', KM.sharedConflicts().length === 0, JSON.stringify(KM.sharedConflicts()));
for (const f of KM.SHARED) for (const [m, a] of Object.entries(f.actions)) ok(`S33 ${m} 有 ${f.id}`, KM.codeOf(m, a) === f.code, `${m}.${a} = ${KM.codeOf(m, a)}`);
for (const m of KM.MODES) for (const [a] of KM.MODE_ACTIONS[m]) ok(`S33 ${m}.${a} 有默认键`, !!KM.codeOf(m, a));
{
  const b = {};
  let r = KM.rebind(b, 'shared:camera', 'KeyY');
  ok('U15 公共键位一改三处', r.ok && KM.MODES.every(m => KM.codeOf(m, 'camera', b) === 'KeyY') && KM.keysFor('metro', b).KeyV !== 'camera');
  r = KM.rebind(b, 'shared:help', 'KeyW');
  ok('U15 不能占用 W', !r.ok && KM.codeOf('bus', 'help', b) === 'F1');
  r = KM.rebind(b, 'shared:pause', 'KeyP');
  ok('U15 暂停键不能改', !r.ok);
  r = KM.rebind(b, 'bus:frontDoor', 'KeyP');
  ok('U15 抢键时报告被顶掉的功能', r.ok && r.displaced.some(d => d.mode === 'bus' && d.action === 'rearDoor') && KM.codeOf('bus', 'rearDoor', b) === '', JSON.stringify(r));
  ok('U15 单模式改键不影响别的模式', KM.codeOf('explore', 'gearP', b) === 'KeyP');
  r = KM.rebind(b, 'bus:rearDoor', 'KeyP');
  ok('U15 同一个键只留最后一次改键', r.ok && KM.codeOf('bus', 'rearDoor', b) === 'KeyP' && !('bus:frontDoor' in b));
  KM.resetBinds(b);
  ok('U15 恢复默认', Object.keys(b).length === 0 && KM.codeOf('bus', 'frontDoor', b) === 'KeyO' && KM.sharedConflicts(b).length === 0);
  ok('U15 键名', KM.keyLabel('KeyC') === 'C' && KM.keyLabel('Digit1') === '1' && KM.keyLabel('Escape') === 'Esc' && KM.keyLabel('') === '未设置');
}

// ---------- §3.3 S26 碰撞偏航冲量 / S30 车型 ----------
{
  const { BusPhysics } = await import('../src/physics.js');
  const mk = () => { const P = new BusPhysics(BUS_TYPES.b12); P.reset(0, 0, 0); P.speed = 0; return P; };   // 车头朝 +z，右侧是 -x
  const car = (x, z, h, speed) => ({ x, z, h, len: 4.7, wid: 1.8, speed, kind: 'car', y: 0, height: 1.5 });
  // 小车从右侧（-x 方向）撞车头：车头被推向左（+x）→ 向左转（yawRate < 0）
  let P = mk(); P.collideWith([car(-P.width / 2 - 2.2, P.length / 2 - 1, Math.PI / 2, 8)]);
  const front = P.yawRate, latFront = P.lateralVel;
  // 同样的车撞车尾：方向相反
  P = mk(); P.collideWith([car(-P.width / 2 - 2.2, -P.length / 2 + 1, Math.PI / 2, 8)]);
  const rear = P.yawRate;
  // 撞正中间：几乎不转
  P = mk(); P.collideWith([car(-P.width / 2 - 2.2, 0, Math.PI / 2, 8)]);
  const mid = P.yawRate;
  ok('S26 侧撞车头和侧撞车尾，车身转向相反', front * rear < 0 && Math.abs(front) > 0.02 && Math.abs(rear) > 0.02, `front ${front.toFixed(3)} rear ${rear.toFixed(3)}`);
  ok('S26 撞车头：车头被推开的方向和平动一致', Math.sign(front) === Math.sign(latFront) || latFront === 0, `yaw ${front.toFixed(3)} lat ${latFront.toFixed(3)}`);
  ok('S26 撞在正中间几乎不转', Math.abs(mid) < Math.abs(front) * 0.2, `mid ${mid.toFixed(4)}`);
  ok('S26 单次偏航冲量有上限', Math.abs(front) <= 0.6 + 1e-9 && Math.abs(rear) <= 0.6 + 1e-9);
  const { TRAFFIC_CAR_KINDS } = await import('../src/traffic.js');
  ok('S30 社会车辆有摩托车、皮卡、小型客车', ['moto', 'pickup', 'minibus'].every(k => TRAFFIC_CAR_KINDS.includes(k)), TRAFFIC_CAR_KINDS.join(','));
}

console.log(`round3: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
