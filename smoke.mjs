import { busDirections } from './src/bus_directions.js';
// node 冒烟：非渲染逻辑
import { buildCity } from './src/city.js';
import { SignalSystem } from './src/signals.js';
import { BusPhysics } from './src/physics.js';
import { BUS_TYPES } from './src/vehicles.js';
import { Scoring, skipVerdict, dockState, scheduleFor } from './src/scoring.js';
import { busFleetForLine } from './src/vehicles.js';
import { EnergyPack, startSoc, SOC_LIMP } from './src/energy.js';
import { MetroOps } from './src/metro/ops.js';
import { getMetroLayout } from './src/metro/layout.js';
import { METRO_CYCLE_S, METRO_MAX_TRAINS, setupHeadway, headwayAt } from './src/metro/headway.js';

const t0 = Date.now();
const city = buildCity();
console.log('city', city.nodes.length, 'nodes', city.edges.length, 'edges', city.lines.length, 'lines', city.stops.length, 'stops', Date.now() - t0, 'ms');
const sig = new SignalSystem(city);
let bad = 0;
for (const line of city.lines) {
  for (const rev of busDirections(line)) {
    const g = city.routeGeometry(line, rev);
    if (!g.points.length || !g.stopAt.length) { bad++; console.log('empty route', line.name, rev); continue; }
    const p = g.points[0], ln = city.nearestLane(p.x, p.z);
    if (!ln.onRoad) { bad++; console.log('start off road', line.name); }
  }
}
// 物理：沿首条线路直行
const line = city.lines[0], g = city.routeGeometry(line, false);
const P = new BusPhysics(BUS_TYPES.b12); const p0 = g.points[0]; P.reset(p0.x, p0.z, p0.h);
for (let i = 0; i < 300; i++) { P.step(1 / 60, { throttle: 0.6, brake: 0, steer: 0, gear: 'D' }, { grip: 1 }); sig.update(1 / 60); }
console.log('after 5s speed', P.speed.toFixed(2), 'm/s, moved', Math.hypot(P.x - p0.x, P.z - p0.z).toFixed(1));
const Pr = new BusPhysics(BUS_TYPES.b12); Pr.reset(0, 0, 0);
for (let i = 0; i < 120; i++) Pr.step(1 / 60, { throttle: 0.6, gear: 'R' }, {});
console.log('reverse speed', Pr.speed.toFixed(2));
// 评分
const out = []; const sc = new Scoring('normal', (t, p) => out.push([t, p]));
sc.redLight(); sc.redLight(); sc.tick(4); sc.redLight(); sc.checkSpeed(3, 20, 50); sc.collision(5);
const easy = new Scoring('easy', (t, p) => out.push(['easy:' + t, p])); easy.checkSpeed(4, 20, 50);
console.log('penalties', JSON.stringify(out), 'score', sc.score);
console.log('skip', skipVerdict(0, false), skipVerdict(2, false), skipVerdict(0, true));
console.log('dock', JSON.stringify(dockState({ routeS: 103, stopS: 100, speed: 0.2, lateral: 0, laneIdx: 1, lanes: 2 })));
console.log('schedule', scheduleFor(g.stopAt.slice(0, 3)).map(Math.round));
console.log('signal state sample', JSON.stringify(sig.getState([...sig.nodes.keys()][0], city.nodes[[...sig.nodes.keys()][0]].edges[0])));

// =====================================================================================
// 修复轮 2：需要城市数据的核对（纯逻辑的在 tests/round2.test.mjs）
// =====================================================================================
const r2 = (id, name, ok, detail = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(4)} ${name}${detail ? '  → ' + detail : ''}`); };

// ---- S28：车道序号越大越靠右（“变道要打对应方向的灯”依赖这个约定）----
{
  const e = city.edges.find(x => !x.oneway && x.lanes >= 2 && x.length > 80 && !x.ramp);
  const a = city.laneCenter(e, 1, 0, e.length / 2), b = city.laneCenter(e, 1, 1, e.length / 2);
  const right = (b.x - a.x) * -e.dir.z + (b.z - a.z) * e.dir.x;   // 右向 r = (-fz, fx)
  r2('S28', '车道序号越大越靠右', right > 1, `1 号车道在 0 号车道右侧 ${right.toFixed(2)} m`);
}

// ---- S25：电量余量。每条线路按它自己的配车，在最不利的时段（深夜 23:30 出车，电量约 40%）跑完一个单程，
//      到站时电量还要在“限功率”线（8%）以上。能耗用走走停停的工况现算：每 450 m 一站，满载一半，巡航 40 km/h。----
{
  const kwhPerKm = {}, hoursPerKm = {};
  for (const k of Object.keys(BUS_TYPES)) {
    const T = BUS_TYPES[k], Q = new BusPhysics(T); Q.reset(0, 0, 0);
    const load = T.maxPassengers * 0.5 * 65, vc = Math.min(40 / 3.6, T.maxSpeed);
    let x = 0, t = 0;
    for (let stop = 0; stop < 8; stop++) {
      const x1 = x + 450; let v;
      for (;;) {   // 加速 / 巡航，到剩余距离等于制动距离（1.2 m/s²）时开始减速
        v = Q.speed; const need = v * v / (2 * 1.2) + 4;
        const thr = x1 - x <= need ? 0 : v < vc - 0.5 ? 0.75 : v < vc ? 0.25 : 0;
        const brk = x1 - x <= need ? 0.25 : 0;
        Q.step(1 / 30, { throttle: thr, brake: brk, gear: 'D' }, { loadMass: load });
        x += Q.speed / 30; t += 1 / 30;
        if (Q.speed < 0.05 && x1 - x <= need) break;
        if (t > 3600) break;
      }
      for (let i = 0; i < 30 * 18; i++) { Q.step(1 / 30, { brake: 0.3, gear: 'D' }, { loadMass: load }); t += 1 / 30; }   // 站停 18 秒
    }
    kwhPerKm[k] = Q.energyKWh / (x / 1000); hoursPerKm[k] = t / 3600 / (x / 1000);
  }
  let worst = null;
  for (const line of city.lines) {
    for (const rev of busDirections(line)) {
      const km = city.routeGeometry(line, rev).length / 1000;
      for (const k of busFleetForLine(line)) {
        const T = BUS_TYPES[k], E = new EnergyPack(T, 23.5);
        if (T.trolley && line.trolley) continue;                    // 无轨电车在自己的线网下不耗车载电池
        E.step(1, 0, { weather: 'rain', timeOfDay: 23.5, lights: true });   // 取辅助功率
        const needKWh = km * kwhPerKm[k] + E.auxKW * km * hoursPerKm[k];
        const left = (startSoc(23.5) * E.cap - needKWh) / E.cap;
        if (!worst || left < worst.left) worst = { left, line: line.name, k, km, needKWh, cap: E.cap };
      }
    }
  }
  console.log('energy kWh/km', Object.entries(kwhPerKm).map(([k, v]) => `${k}:${v.toFixed(2)}`).join(' '));
  r2('S25', '深夜出车，每条线路的配车都能跑完一个单程且不进入限功率', worst.left > SOC_LIMP + 0.02,
    `最紧：${worst.line} 配 ${worst.k}，${worst.km.toFixed(1)} km 需 ${worst.needKWh.toFixed(0)} kWh（电池 ${worst.cap}），到站剩 ${(worst.left * 100).toFixed(0)}%`);
}

// ---- B03 / S15：设置页用的运行周期表要和运营层现算的一致；早高峰实测发车间隔要和设置页写的一致 ----
{
  const LA = getMetroLayout(city);
  const ops = new MetroOps(city, { layout: LA, timeOfDay: 8, maxTrains: METRO_MAX_TRAINS });
  const cyc = ops.cycles(); let maxDev = 0;
  for (const id of Object.keys(cyc)) maxDev = Math.max(maxDev, Math.abs(cyc[id] - METRO_CYCLE_S[id]) / cyc[id]);
  r2('B03', 'headway.js 里的运行周期表与 MetroOps 现算值偏差 ≤ 3%', Object.keys(cyc).length === Object.keys(METRO_CYCLE_S).length && maxDev <= 0.03,
    Object.keys(cyc).map(id => `${id}号线 ${Math.round(cyc[id])}/${METRO_CYCLE_S[id]}`).join(' ') + `，最大偏差 ${(maxDev * 100).toFixed(1)}%`);
  let same = true; for (const id of Object.keys(cyc)) if (Math.abs(ops.headway(+id, 8) - setupHeadway(+id, 8, METRO_MAX_TRAINS)) > 0.03 * ops.headway(+id, 8)) same = false;
  r2('B03', '设置页显示的间隔 = 运营层的有效间隔', same);
  // 实测：跑 70 分钟（前 20 分钟预热），数 1 号线中间站上行方向的发车
  const mid = ops.lines.get(1).LL, stations = city.metro.lines.find(l => l.id === 1).stations.map(q => q.station), sid = stations[Math.floor(stations.length / 2)];
  const deps = [];
  ops.onEvent = (type, e) => { if (type === 'depart' && e.line === 1 && e.station === sid && ops.time > 1200) { const t = ops.trains.find(x => x.id === e.train); if (t && t.dir > 0) deps.push(ops.time); } };
  // 同时盯着有没有列车在区间里停死（state 是 run、速度为 0 超过 5 分钟）。
  // 上限从 50 提到 72 后，1 号线配 15 列，初始布车曾让两列车在东端终点站顶死、全线堵住（见 ops.js _initTrains 的注释）。
  const stall = new Map(); let maxStall = 0, who = '';
  for (let i = 0; i < 70 * 60 * 4; i++) {
    ops.update(0.25, { timeOfDay: 8 });
    if (i % 40 === 0) for (const t of ops.trains) {
      if (t.state === 'run' && Math.abs(t.v) < 0.05) { const s0 = stall.get(t.id) ?? ops.time; stall.set(t.id, s0); if (ops.time - s0 > maxStall) { maxStall = ops.time - s0; who = `${t.lineId} 号线 #${t.id}`; } }
      else stall.delete(t.id);
    }
  }
  const gaps = deps.slice(1).map((t, i) => t - deps[i]), mean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length), shown = setupHeadway(1, 8, METRO_MAX_TRAINS);
  r2('B03', '1 号线早高峰实测发车间隔与设置页显示值相差 15% 以内', gaps.length >= 8 && Math.abs(mean - shown) / shown < 0.15,
    `实测 ${gaps.length + 1} 班，平均 ${(mean / 60).toFixed(2)} 分；设置页显示 ${(shown / 60).toFixed(2)} 分；名义 ${(headwayAt(8, 1) / 60).toFixed(1)} 分；在线列车 ${ops.trains.length} 列`);
  r2('S15', '早高峰跑 70 分钟，没有列车在区间停死', maxStall < 300, `最长停车 ${Math.round(maxStall)} 秒${who ? '（' + who + '）' : ''}`);
  void mid;
}

console.log(bad ? 'FAIL ' + bad : 'OK');
process.exit(bad ? 1 : 0);
