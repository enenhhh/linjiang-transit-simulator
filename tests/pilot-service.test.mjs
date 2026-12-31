// node tests/pilot-service.test.mjs [--full]
// --full 补跑 4 种驾驶档位 × 2 个方向和固定相位的局部发车抽样。无需浏览器。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { baseCount, serviceCount, expectedDirections, initialDirections, historicalLineTuple, oldStopCount, fixedPhaseFixture } from './coverage-fixture.mjs';
import { buildCity } from '../src/city.js';
import { BUS_TYPES, busFleetForLine, busCompatibilityForLine } from '../src/vehicles.js';
import { lineInService, serviceText, tightTurns } from '../src/bus_fit.js';
import { busHeadway, formatBusFrequency, peakBaseHeadway } from '../src/bus_service.js';
import { allowedLaneIndices, getApproachLanes } from '../src/lane_rules.js';
import { Traffic } from '../src/traffic.js';
import { applyBusDrivingProfile } from '../src/bus_driving.js';
import { predictStopArrivals, busInteriorText } from '../src/arrival_board.js';
import { stopSignAtlas, arrivalBoardAtlas } from '../src/city_tex.js';
import { SignalSystem } from '../src/signals.js';

const full = process.argv.includes('--full');
const city = buildCity(), { lines, stops, edges } = city, pilot = lines[121];
const find = name => lines.find(l => l.name === name);
const t = new Traffic(null, city, new SignalSystem(city));
// ef29498，固定种子。这里不比较新增的挂靠线路数组；比较所有旧线路双向道路、站序和常规时刻。
const old = lines.slice(0, 121).map(historicalLineTuple);
assert.equal(createHash('sha256').update(JSON.stringify(old)).digest('hex'),
  '0da4c3a3ad6a147a5f1415c7ee60b3ed6eb0cabee7a55ba70afbf51375e88246');
assert.equal(lines.length, serviceCount);
// 三条旧线在共用总站接入原后续批次站台，旧站留作沿途站；不得混入其他线路。
const laterPairs = new Map([['37路', [2117, 2118]], ['40路', [1769, 1770]], ['91路', [2380]]]);
assert(stops.length > 1726 && stops.slice(1726, oldStopCount).every(s => s.lines.length && s.lines.every(i =>
  i >= 122 || (lines[i].loop && lines[i].stopsBack.includes(s.id)) || laterPairs.get(lines[i].name)?.includes(s.id) || city.shortBusExtensions.some(q=>q.line===i&&q.added.includes(s.id)))));
assert.deepEqual(city.metro.lines.slice(0, 7).map(l => l.id), [1, 2, 3, 4, 5, 6, 7]);
assert.equal(find('15路').stops.length, 26);
assert.equal(t._busPlan.filter(p => p.line.id < 122).length, 234 + 8);
assert.equal(t._busPlan.filter(p => p.line.id < baseCount).length, initialDirections);
assert.equal(t._busPlan.length, expectedDirections);

const c7 = find('社区7'), d61 = find('61路'), d63 = find('63路');
assert.equal(stops[d61.stops.at(-1)].name, '开发区公交总站');
assert.equal(stops[d63.stopsBack.at(-1)].name, '东港公交总站');
assert.deepEqual(busFleetForLine(c7), ['b8']);
assert.deepEqual([BUS_TYPES.b8.length, BUS_TYPES.b8.maxPassengers], [8, 45]);
assert.deepEqual([c7.headway, c7.stops.length, c7.roadStats.maxBusLength], [420, 25, 8]);
assert.deepEqual([peakBaseHeadway(c7, 8), peakBaseHeadway(c7, 12)], [300, 420]);
assert.equal(t.busHeadway(c7, 8), 60);
assert.equal(t.busHeadway(c7, 12), 105);
assert.equal(t.busHeadway(d61, 8, false), 96);
assert.equal(t.busHeadway(d61, 8, true), 120);
assert.equal(t.busHeadway(d63, 8, false), 120);
assert.equal(t.busHeadway(d63, 8, true), 96);
assert.match(formatBusFrequency(d63, true), /试点高峰 6 分 24 秒/);
assert.doesNotMatch(formatBusFrequency(d63, false), /试点/);
for (const {line, rev} of t._busPlan) for (const tod of [0, 6.99, 7, 8.99, 9, 12, 16, 17, 17.25, 18.99, 19, 22.5]) {
  const peak = (tod >= 7 && tod < 9) || (tod >= 17 && tod < 19);
  const factor = peak ? 0.8 : (tod < 5.5 || tod >= 22.5) && line.type !== 'night' ? 2 : 1;
  let base = peak && line === c7 && !rev ? 300 : peak && ((line === d61 && !rev) || (line === d63 && rev)) ? 480 : line.headway;
  if (line.extensionPeakBase && peak) base=Math.min(line.headway,line.extensionPeakBase);
  if (line.name === '119路' && peak && (rev ? tod >= 17 : tod < 9)) base = 450;
  if (line.name === '社区34' && (rev ? tod >= 7 && tod < 9 : tod >= 16 && tod < 17.25)) base = peak ? 300 : 240;
  for (const scale of [1, 2, 4, 8]) assert.equal(busHeadway(line, tod, scale, rev), Math.max(40, base * factor / Math.min(4, scale)));
  if (line === pilot) assert.equal(lineInService(line, tod), peak);
}
assert.equal(pilot.id, 121);
assert.equal(pilot.name, '快15');
assert(pilot.pilotExpress && !pilot.loop && !pilot.trolley);
assert.match(pilot.role, /试点/);
assert.equal(serviceText(pilot), '07:00-09:00 17:00-19:00');
assert.deepEqual(busFleetForLine(pilot), ['e10']);
assert.equal(t.busHeadway(pilot, 8), 120);
assert.deepEqual(pilot.stops, [331, 442, 626, 429, 423, 1228, 1295, 1299, 234]);
assert.deepEqual(pilot.stopsBack, [...pilot.stops].reverse().map(s => stops[s].pair));
assert.equal(stops.filter(s => s.lines.includes(pilot.id)).length, 18);
assert(busCompatibilityForLine(pilot, 'e10').ok);
assert.equal(tightTurns(BUS_TYPES.e10, pilot.roadStats), 0);
assert.equal(pilot.roadStats.narrowRoadM, 0);
assert.equal(pilot.roadStats.uturns, 0);
assert.equal(pilot.roadStats.xwayM, 0);

for (const rev of [false, true]) {
  const ids = rev ? pilot.stopsBack : pilot.stops, legs = rev ? pilot.legsBack : pilot.legs;
  const geo = city.routeGeometry(pilot, rev);
  assert(geo.length > 14950 && geo.length < 15050);
  assert.deepEqual(geo.stopAt.map(s => s.stopId), ids);
  assert(geo.stopAt.every((s, i, a) => !i || s.s - a[i - 1].s > 1000));
  const [x0, z0, x1, z1] = t._lineBBox(pilot, rev);
  assert(geo.points.every(p => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1 && Number.isFinite(p.s)));
  assert.equal(new Set(legs.map(g => g.edge)).size, legs.length);
  for (const [i, leg] of legs.entries()) {
    const e = edges[leg.edge], next = legs[i + 1];
    assert(!e.closed && !e.busForbidden && !e.gradeSep && city.canTraverse(e, leg.dirSign));
    if (!next) break;
    const out = edges[next.edge], n = leg.dirSign > 0 ? e.b : e.a;
    assert.equal(n, next.dirSign > 0 ? out.a : out.b);
    assert(city.canTurn(n, e, out));
    const approach = getApproachLanes(city, e, leg.dirSign);
    const exit = approach.exits.find(q => q.edgeId === out.id && q.dirSign === next.dirSign);
    assert(exit && exit.turn !== 'uturn');
    assert(allowedLaneIndices(approach, exit.turn, {busOK: true, busLanePeak: true}).length);
  }
  for (const id of ids) assert.equal(stops[id].lines.filter(v => v === pilot.id).length, 1);
  const bus = t._addBus(pilot, rev, 6800);
  assert.deepEqual([bus.typeKey, bus.len, bus.capacity, bus.passengers.length], ['e10', 10.5, 78, 0]);
  const expected = { lineName: '快15', origin: stops[ids[0]].name, destination: stops[ids.at(-1)].name, loop: false };
  assert.deepEqual(t._busDisplay(bus), expected);
  const upcoming = ids[bus.stopIdx];
  assert(busInteriorText(city, bus).includes(stops[upcoming].name));
  assert.equal(predictStopArrivals(city, [bus]).get(upcoming)[0].destination, expected.destination);
  assert.equal(t.callBus(pilot.id, upcoming, 420, 12), null);
  assert.equal(t.callBus(pilot.id, upcoming, 420, 8).rev, rev);
  assert.equal(t.callBus(pilot.id, ids.at(-1), 420, 8), null);
}
// 不削掉常规线原有的中途预载；选中试驾线路也不能偷偷启用平峰 AI 班次。
assert(t._addBus(find('15路'), false, 6800).passengers.length > 0);
t.buses.length = 0;
t.playerRoute = { lineId: pilot.id, rev: false };
t._dispatchBuses(0, stops[1228], 12);
assert(!t.buses.some(b => b.lineId === pilot.id));

// 拦截真实图集绘制文本：九线枢纽所有线路均可见；收班只显示尚在路上的实车。
const priorDocument = globalThis.document, drawn = [];
const ctx = new Proxy({
  measureText: s => ({width: String(s).length * 7}), fillText: (...args) => drawn.push(args),
  createLinearGradient: () => ({addColorStop() {}}),
}, { get: (obj, key) => obj[key] || (() => {}) });
globalThis.document = { createElement: () => ({getContext: () => ctx}) };
try {
  for (const st of [stops[235], stops.find(s => s.lines.length === 9)]) {
    drawn.length = 0;
    const plate = stopSignAtlas([st], lines);
    for (const lid of st.lines) assert(drawn.some(([text,,y]) => text.startsWith(lines[lid].name) && y > 140 && y < 250));
    if (st.lines.includes(121)) assert(drawn.some(([text]) => text === '快15 试点'));
    plate.textures.forEach(x => x.dispose());
  }
  for (const [sid, dest] of [[1228, '东港公交总站'], [1227, '南湖路公交总站']]) {
    const board = arrivalBoardAtlas([{ ...stops[sid], lines: [pilot.id] }], lines, stops);
    const read = snapshot => {
      drawn.length = 0; board.update(snapshot);
      return drawn.map(([text]) => text).join(' ');
    };
    assert(read({tod: 8}).includes('开往' + dest));
    assert(!read({tod: 12}).includes('快15'));
    const arrivals = new Map([[sid, [{lineId: pilot.id, eta: 10, destination: dest}]]]);
    assert(read({tod: 9, arrivals}).includes('快15'));
    board.dispose();
  }
} finally {
  if (priorDocument === undefined) delete globalThis.document;
  else globalThis.document = priorDocument;
}
console.log('Pilot IDs, geometry, directed peak headways, vehicle fit and service signs OK.');

// 有场站的城市使用实名班表；尖峰班次必须按加密班距连续分配，不能以旧相位覆写。
for(const [line,rev] of [[c7,false],[d61,false],[d63,true],[pilot,false],[pilot,true]]){
  const p=t._ops.byKey.get(line.id*2+Number(rev)), peak=p.table.filter(v=>v>=7*3600&&v<9*3600);
  assert(peak.length>=2);
  for(let i=1;i<peak.length;i++) assert.equal(peak[i]-peak[i-1],busHeadway(line,8,1,rev));
  for (const tm of peak) {
    const tr=t._ops.trip(p,0,p.table.indexOf(tm));
    assert(tr.vehicle.fleetId&&tr.driverId&&tr.departure===tm);
  }
}
// 兼容无场站城市：固定相位首次布车，保留原相位算法的所有断言。
const phaseCity=fixedPhaseFixture(city);
const dispatch = new Traffic(null, phaseCity, t.signals, { passengerRate: 0 });
const plan = dispatch._busPlan;
for (const p of plan) if (!p.line.pilotExpress) p.phase = ((2 * p.line.id + Number(p.rev)) * 0.61803398875) % 1;
const samples = [
  [c7, false, 1555], [c7, false, 1227], [d61, false, 913], [d63, true, 982],
  [pilot, false, 1228], [pilot, true, 1300], [pilot, true, 235], [pilot, false, 331],
];
let maxLocal = 0;
for (const [line, rev, sid] of samples) {
  const totals = [];
  for (const enabled of [false, true]) {
    dispatch._busPlan = enabled ? plan : plan.filter(p => p.line !== pilot);
    dispatch.busHeadway = enabled ? Traffic.prototype.busHeadway : l => Math.max(40, l.headway * 0.8 / 4);
    let count = 0;
    for (let i = 0; i < 60; i++) {
      dispatch._busClock = 900 + 13 * i;
      dispatch._dispInit = false; dispatch._dispT = 0; dispatch._tripSeen.clear(); dispatch.buses.length = 0;
      dispatch._dispatchBuses(0, stops[sid], 8);
      maxLocal = Math.max(maxLocal, dispatch.buses.length);
      for (const b of dispatch.buses) if (b.line === line && b.rev === rev) {
        if (line === c7) assert.equal(b.capacity, 45);
        if (line === pilot) assert.equal(b.capacity, 78);
        count++;
      }
    }
    totals.push(count);
  }
  assert(totals[1] > totals[0], line.name + ' @ ' + sid + ' not receiving additional trips: ' + totals);
}
assert(maxLocal < 36, 'Local vehicle cap reached in the fixed pilot sample');
console.log('8 locations × 60 peak startup snapshots per version; local vehicle peak:', maxLocal, '/ 36.');

// 反向虚拟班次恰落在二环路→新华路左转前 15 m。原先在最外道出生，200 s 后仍卡在停止线。
{
  const sim = new Traffic(null, phaseCity, new SignalSystem(phaseCity));
  const p = sim._busPlan.find(p => p.line === pilot && p.rev), geo = sim._routeGeo(pilot.id, true);
  const turn = geo.lines.find(l => l.node === 1299 && l.tt === 'left'), s = turn.s - 15;
  sim._busPlan = [p];
  sim._busClock = s / 6.3 - p.phase * 120 + 1200;
  const q = geo.pts.find(p => p.s >= s), pl = {x: q.x + 140, z: q.z + 90};
  let checked;
  sim._spotBusy = (x, z) => { checked = [x, z]; return true; };
  sim._dispatchBuses(0, pl, 8);
  assert.equal(sim.buses.length, 0);
  assert.equal(sim._tripSeen.size, 0);
  delete sim._spotBusy;
  sim._dispInit = false; sim._dispT = 0;
  sim._dispatchBuses(0, pl, 8);
  const b = sim.buses.find(b => Math.abs(b.s - s) < 0.01);
  assert.equal(b.laneOffset, turn.offIn);
  assert.deepEqual([b.x, b.z], checked);
  const dt = sim._dt = 0.08;
  for (let i = 0; i < 2500 && b.s < turn.sExit + 25; i++) {
    sim.time += dt; sim.signals.update(dt);
    sim._updateBus(b, dt, {timeOfDay: 8, weather: 'clear', grip: 1});
  }
  assert(b.s >= turn.sExit + 25, '试点车中途生成后无法通过左转路口');
  console.log('Pilot spawn in legal lane, exact collision point, turn cleared in', Math.round(sim.time), 's.');
}

// 不加其他车和人，使用真实路口、红绿灯、并线、停站和折返代码，隔离检查走向是否能开完全程。
for (const rev of [false, true]) for (const level of full ? ['low', 'medium', 'high', 'extreme'] : ['high']) {
  const signals = new SignalSystem(city), traffic = new Traffic(null, city, signals);
  const b = traffic._addBus(pilot, rev, 1), visits = [];
  applyBusDrivingProfile(b, { [level]: 1 });
  const dt = traffic._dt = 0.08;
  for (let i = 0; i < 40000 && b.state !== 'layover'; i++) {
    traffic.time += dt; signals.update(dt);
    traffic._updateBus(b, dt, {timeOfDay: 8, weather: 'clear', grip: 1});
    if (b.state === 'dwell' && b.doorT === 1 && b.curStop !== visits.at(-1)) {
      assert.equal(b.v, 0);
      visits.push(b.curStop);
    }
  }
  const trip = [pilot.name, rev ? '返程' : '去程', level, Math.round(traffic.time) + 's', 'edge ' + b.roadEdge].join(' ');
  assert.equal(b.state, 'layover', trip);
  assert.deepEqual(visits, rev ? pilot.stopsBack : pilot.stops, trip);
  b.dwell = 26;
  traffic.playerRoute = { lineId: pilot.id, rev };
  // 同一到达状态的两个独立分支：收班只能沿路回场，在营时须先开完连接道路才能折返。
  const evening={...b, passengers:[...b.passengers]};
  traffic._updateBus(b, dt, {timeOfDay: 9});
  assert.equal(b.rev,rev);
  assert.equal(b.inService,false);
  assert.equal(b.opsPhase,'deadhead-in','收班后不再折返跑客');
  assert(b.geo.length>0);
  traffic.buses[traffic.buses.indexOf(b)]=evening;
  traffic._updateBus(evening,dt,{timeOfDay:17});
  assert(evening._legacyTurn?.rev===!rev && evening.rev===rev && !evening.inService);
  assert(evening.geo.length>0,'折返缺少实体道路');
  for(let i=0;i<25000 && evening._legacyTurn;i++){
    traffic.time+=dt; signals.update(dt);
    traffic._updateBus(evening,dt,{timeOfDay:17,weather:'clear',grip:1});
  }
  assert.equal(evening.rev,!rev);
  assert.equal(evening.curStop,(rev?pilot.stops:pilot.stopsBack)[0]);
  assert.equal(evening.state,'dwell','抵达反向首站后停车');
  console.log(trip, visits.length + ' stops OK');
}
