// node tests/bus-expansion.test.mjs [--drive]；后者逐方向跑实际到站，不是路网静态采样。
import assert from 'node:assert/strict';
import { baseCount, additions, expectedDirections, oldStopCount, fixedPhaseFixture } from './coverage-fixture.mjs';
import { buildCity } from '../src/city.js';
import { lineInService } from '../src/bus_fit.js';
import { busHeadway, formatBusFrequency } from '../src/bus_service.js';
import { busFleetForLine, busCompatibilityForLine } from '../src/vehicles.js';
import { allowedLaneIndices, getApproachLanes } from '../src/lane_rules.js';
import { PassengerSystem } from '../src/passengers.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { applyBusDrivingProfile } from '../src/bus_driving.js';

const city = buildCity(), { stops, lines, edges } = city;
const traffic = new Traffic(null, city, new SignalSystem(city), { passengerRate: 0 });
const plans = traffic._busPlan.filter(p => p.line.id >= 122);
const find = name => lines.find(l => l.name === name);
const extra = lines.slice(122,baseCount);
const fresh = lines.slice(baseCount);
assert.deepEqual(additions.map(d=>d.name),Array.from({length:44},(_,i)=>(131+i)+'路'));
assert.deepEqual(fresh.map(l=>l.name),additions.map(d=>d.name));
assert(fresh.every(l=>l.type==='normal' && !l.loop && !l.xway && l.stops.length>=4));
assert.equal(traffic._busPlan.length, expectedDirections);
assert.equal(traffic._busPlan.filter(p=>p.line.id>=baseCount).length,2*additions.length);
// 91 路接入 10 路共用首末站；354 原来的对侧 2380 是北部扩容时才建成的站牌。
assert.equal(find('91路').stopsBack[0],2380);
assert.equal(stops[2380].pair,354);
assert(stops.slice(2133,oldStopCount).every(t=>t.lines.length>0 && t.lines.every(id=>
  id>=baseCount || city.shortBusExtensions.some(q=>q.line===id&&q.added.includes(t.id)) || city.localStopChanges.some(q=>q.line===id&&q.stop===t.id) || (lines[id].loop && lines[id].stopsBack.includes(t.id)) ||
  (lines[id].name==='91路' && t.id===2380)) && t.pair>=0));
assert.deepEqual(['normal', 'community', 'night'].map(type => extra.filter(l => l.type === type).length), [18, 14, 8]);
assert.equal(plans.filter(p=>p.line.id<baseCount).length, 80);
assert.equal(new Set(lines.map(l => l.name)).size, lines.length);
assert.equal(stops[1777].name, '高铁南广场');
assert.equal(stops[2072].name, '高铁站公交枢纽');
const timed = (name, rev, hours) => hours.map(hour => busHeadway(find(name), hour, 1, rev));
assert.deepEqual(timed('119路', false, [8, 12, 18]), [360, 540, 432]);
assert.deepEqual(timed('119路', true, [8, 12, 18]), [432, 540, 360]);
assert.deepEqual(timed('社区34', true, [8, 12, 16, 17]), [240, 360, 360, 288]);
assert.deepEqual(timed('社区34', false, [8, 12, 16, 17, 17.25]), [288, 360, 240, 240, 288]);
assert.match(formatBusFrequency(find('社区34')), /16:00.*17:15/);
assert.deepEqual([20.49, 20.5, 21, 22.49, 22.5, 23, 0, 5.49, 5.5, 12].map(h => extra.filter(l => lineInService(l, h)).length),
  [32, 33, 33, 33, 40, 40, 8, 8, 18, 32]);
for (const m of city.metro.stations) {
  if (m.name === '物流港') for (const i of [845, 846, 1974, 1975]) assert.equal(stops[i].metro, m.id);
  if (m.name === '金水路') for (const i of [859, 860]) assert.equal(stops[i].metro, m.id);
}

// 科教园：城郊4路20:30收车时，N9 同时首发。全网各站保留至少一个运营中的站台。
for (const hour of [20.5, 21.5, 22, 22.5, 23]) {
  const serving = stops.filter(s => s.metro != null && s.lines.some(id => {
    const l = lines[id];
    return lineInService(l, hour) && (l.loop || l.stops.at(-1) !== s.id && l.stopsBack?.at(-1) !== s.id);
  }));
  const links = new Set(serving.map(s => s.metro));
  const missing = city.metro.stations.filter(m => !links.has(m.id)).map(m => m.name);
  console.log('Active bus connections', hour, links.size, '/', city.metro.stations.length);
  // 这一轮扩容原测九线首版的前 102 站。10 号线后增车站的缺口在 c196fcb 已存在；
  // 继续检查全部 116 站，不得新增缺口，也不将旧缺口误报为本轮环线造成。
  const historicalGaps = hour < 22.5 ? ['北辰里','浣花东路'] : ['北辰里','二环西','浣花东路','润园府'];
  assert.deepEqual(missing.filter(s => !historicalGaps.includes(s)), [], 'New missing metro feeders @ ' + hour + ': ' + missing);
  assert(city.metro.stations.slice(0, 102).every(m => links.has(m.id)));
}

// 覆盖昼夜交接、清晨、通勤和非运营时段；同一站的备选线路也不能让乘客去等已收车的线路。
const passengers = new PassengerSystem(null, city);
for (const hour of [0, 5.49, 5.5, 8, 12, 16, 18, 22.49, 22.5, 23, 23.25, 23.5]) {
  const seen = new Set();
  for (const s of stops) {
    for (let i = 0; i < 3; i++) {
      const p = passengers._newPax(s.id, hour, false);
      if (p) for (const id of p.lines) {
        const l = lines[id];
        assert(!l.pilotExpress && s.lines.includes(id) && lineInService(l, hour), [s.id, hour, l.name].join('/'));
        seen.add(id);
      }
    }
  }
  for (const l of [...extra,...fresh]) assert.equal(seen.has(l.id), lineInService(l, hour), l.name + ' @ ' + hour);
}
console.log('12 day/night demand windows; generated passengers:', passengers.stats.spawned);

let calls = 0, newCalls = 0;
for (const {line: l, rev} of plans) {
  const geo = city.routeGeometry(l, rev), ids = rev ? l.stopsBack : l.stops, legs = rev ? l.legsBack : l.legs;
  calls += ids.length;
  if (l.id >= baseCount) {
    newCalls += ids.length;
    assert.equal(new Set(ids).size,ids.length,l.name+' 经过同站两次');
    assert(ids.every((id,i)=>stops[id].lines.includes(l.id) && (i===0 || stops[ids[i-1]].name!==stops[id].name)),l.name+' 连续站名相同或站牌缺线');
    assert(busFleetForLine(l).length,l.name+' 没有适配车型');
    assert(geo.stopAt[0].s<=300 && geo.length-geo.stopAt.at(-1).s<=300,l.name+' 首末站空驶过长');
    assert.notEqual(stops[ids[0]].name,stops[ids.at(-1)].name,l.name+' 首末站同名');
  }
  assert.deepEqual(geo.stopAt.map(s => s.stopId), ids);
  if (!l.loop) assert.deepEqual(l.stopsBack, [...l.stops].reverse().map(id => stops[id].pair));
  for (const key of busFleetForLine(l)) assert(busCompatibilityForLine(l, key).ok, l.name + ' / ' + key);
  assert(geo.stopAt.every((s, i, a) => !i || s.s - a[i - 1].s >= 200), l.name);
  assert.equal(new Set(legs.map(g => g.edge)).size, legs.length);
  for (const [i, leg] of legs.entries()) {
    const e = edges[leg.edge], next = legs[i + 1] || (l.loop && legs[0]);
    assert(!e.closed && !e.busForbidden && !e.gradeSep && !e.stub && city.canTraverse(e, leg.dirSign));
    if (!next) continue;
    const out = edges[next.edge], n = leg.dirSign > 0 ? e.b : e.a;
    assert.equal(n, next.dirSign > 0 ? out.a : out.b);
    assert(city.canTurn(n, e, out));
    const approach = getApproachLanes(city, e, leg.dirSign);
    const exit = approach.exits.find(q => q.edgeId === out.id && q.dirSign === next.dirSign);
    assert(exit && exit.turn !== 'uturn', l.name + ' @ ' + n);
    assert(allowedLaneIndices(approach, exit.turn, {busOK: true, busLanePeak: true}).length);
  }
}
console.log('Checked directions / scheduled stops:', plans.length, calls);
console.log('New ordinary routes / directions / scheduled stops:',fresh.length,fresh.length*2,newCalls);

// 先在完整场站版查同一地点的班表、车辆、备用叫车，再复测旧相位算法的密集样本。
traffic._dispatchBuses(0,stops[1555],8);
assert(traffic._ops && traffic.buses.length>0 && traffic.buses.length<=36);
assert.equal(new Set(traffic.buses.map(b=>b.opsTrip.key)).size,traffic.buses.length);
assert.equal(new Set(traffic.buses.map(b=>b.fleetId)).size,traffic.buses.length);
const booking=traffic.callBus(find('社区21').id,find('社区21').stops[0],420,8);
assert(booking?.queued && booking.fleetId);
traffic._dispatchBuses(2,stops[1555],8);
assert([...traffic._opsExtras.values()].some(q=>q.vehicle.fleetId===booking.fleetId));
while(traffic.buses.length) traffic._removeBus(traffic.buses.at(-1));
traffic._opsExtras.clear();
// 固定相位的高密度起点，保留多线路、同向重复班次留位，不得回收已召来的车。
const peak = new Traffic(null, fixedPhaseFixture(city), traffic.signals, {passengerRate: 0});
for (const p of peak._busPlan) if (!p.line.pilotExpress) p.phase = ((2 * p.line.id + Number(p.rev)) * .61803398875) % 1;
peak._busClock = 900 + 13 * 58;
peak._dispatchBuses(0, stops[1555], 8);
assert(peak.buses.length > 25 && peak.buses.length < 36);
for (const name of ['社区7', '社区21', 'B1', 'B2']) assert(peak.buses.some(b => b.line.name === name));
const called = peak.callBus(find('社区21').id, find('社区21').stops[0], 420, 8);
assert(called && peak.buses.length <= 36);
peak._dispatchBuses(2, stops[1555], 8);
assert(peak.buses.includes(called) && called.called && peak.buses.length <= 36);

if (process.argv.includes('--drive')) {
  // 同一套信号相位、每次只向避碰器暴露本方向车辆，让车辆不能彼此干扰，隔离验证驾驶路径。
  const dt = traffic._dt = 0.08, trips = [];
  for (const {line, rev} of plans) {
    const bus = traffic._addBus(line, rev, 1);
    applyBusDrivingProfile(bus, {high: 1});
    trips.push({bus, visits: [], ids: rev ? line.stopsBack : line.stops,
      ctx: {timeOfDay: line.type === 'night' ? 0 : 8, weather: 'clear', grip: 1}});
    traffic.buses.length = 0;
  }
  for (let tick = 0; tick < 50000 && !trips.every(t => t.done); tick++) {
    traffic.time += dt; traffic.signals.update(dt);
    for (const t of trips) {
      if (t.done) continue;
      const {bus, visits, ids} = t;
      traffic.buses[0] = bus;
      traffic._updateBus(bus, dt, t.ctx);
      if (bus.state === 'dwell' && bus.curStop !== visits.at(-1)) visits.push(bus.curStop);
      t.done = bus.line.loop ? visits.length === ids.length : bus.state === 'layover';
    }
  }
  const failures = [];
  for (const {bus, visits, ids, done} of trips) {
    const label = bus.line.name + (bus.rev ? '回' : '去') + ' edge ' + bus.roadEdge;
    if (!done || visits.length!==ids.length || visits.some((sid,i)=>sid!==ids[i])) {
      failures.push({label,done,visited:visits.length,expected:ids.length,
        state:bus.state,at:Math.round(bus.s),last:stops[visits.at(-1)]?.name,next:stops[ids[visits.length]]?.name});
    }
  }
  assert.deepEqual(failures,[], '以下线路未能按序跑完全程');
  console.log('AI completed', trips.length, 'directions;', calls, 'correct stops.');
  console.log('Of these, new ordinary services:', fresh.length*2, 'directions;', newCalls, 'correct stops.');
}
