// 城市通与漫游乘地铁：真实线网 + 可重放的上下车/刷卡状态，不依赖浏览器。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { MetroRide } from '../src/explore/metro_ride.js';
import { inService, stationLabel } from '../src/metro/service.js';
import { metroNet, planTrips } from '../src/transit_plan.js';

const city = buildCity(), net = metroNet(city);
const ops = new MetroOps(city, { timeOfDay: 8 });
const G = { city, metroOps: ops, tod: 8, player: { x: 0, y: 0, z: 0 }, xcam: { yaw: 0 },
  hud: {}, state: { name: 'onFoot' }, states: { metroPassenger: { leave() {} } }, phone: { _navMode: 'transit' } };
const m = new MetroRide(G);
m._setStation(0);
assert.equal(stationLabel('高铁站'), '高铁站');
assert.equal(stationLabel('鼓楼'), '鼓楼站');

// 先刷不通过、过期重刷、正常出站、异常无票出站。
const gate = m.sw.gates[0];
const pos = k => {
  const [x, z] = gate.F.P(gate.u + gate.paidDir * k, gate.v);
  Object.assign(G.player, { x, z, y: gate.y });
};
pos(-1); assert(m.tapGate()); m._gateTick(5.1);
assert.equal(m.ticket, null);
assert(m.tapGate()); pos(1); m._gateTick(.1);
assert.equal(m.ticket.sid, 0);
for (let i = 0; i < 2; i++) {
  assert(m.tapGate()); assert(!m.tapGate()); m._gateTick(5.1);
  assert.equal(m.balance, 100); assert.equal(m.ticket.sid, 0); assert.equal(m.trips.length, 0);
}
assert(m.tapGate()); pos(-1); m._gateTick(.1);
assert.equal(m.balance, 98); assert.equal(m.ticket, null); assert.equal(m.trips.length, 1);
pos(1); assert(m.tapGate()); pos(-1); m._gateTick(.1);
assert.equal(m.balance, 98); assert.equal(m.trips.length, 1);
console.log('Gate: settle once on crossing, no phantom same-station charges');

// 真实接驳：前后各一段公交，地铁 2→1。站点静止/反向上车都不能跳到进站口。
const from = city.stops[83], dest = city.stops[352];
const plans = planTrips(city, { from, dest, ops, hour: 8, max: 10 });
const trip = plans.find(p => p.sig === 'b1>m2>m1>b8');
assert(trip);
G.phone._selectedPlan = trip;
const [feed, tail] = trip.legs.filter(l => l.type === 'bus');
const [m1, m2] = trip.legs.filter(l => l.type === 'metro');
const enter = trip.legs.find(l => l.type === 'metroIn'), exit = trip.legs.find(l => l.type === 'metroOut');
Object.assign(G.player, { x: from.x, z: from.z });
assert(m.footGuide(G).text.includes(city.lines[feed.lineId].name));
const bus = { lineId: feed.lineId, rev: !feed.rev, state: 'dwell', curStop: feed.fromStopId };
G.state = { name: 'busPassenger', bus };
assert(m.footGuide(G).warn);
bus.rev = feed.rev; bus.curStop = feed.toStopId;
assert(m.footGuide(G).hot);
G.state = { name: 'onFoot' };
assert(m.footGuide(G).text.includes(enter.entrance));
m._setStation(m1.to); m._arrived = { sid: m1.to }; m._navTick(1);
assert(m.guide.text.includes(m2.lineId + '号线'));

// 坐过了东门：在行驶中的车内提示下一站下车，实际下车后改为反向一站，不回始发站。
const path = ops.lines.get(m2.lineId).ref[m2.dir].path;
const k = path.stops.findIndex(s => s.stationId === m2.to) + 1;
m.space = 'train';
m.train = { path, lineId: m2.lineId, dir: m2.dir, stopIdx: k, state: 'run' };
m._navTick(1);
assert(m.guide.warn && m.guide.text.includes('坐过站'));
const actual = path.stops[k].stationId;
m.space = 'station'; m.train = null; m._setStation(actual); m._arrived = { sid: actual }; m._navTick(1);
const recovery = G.phone._selectedPlan.legs[0];
assert.equal(G.phone._selectedPlan.sig, 'm1>b8');
assert.equal(recovery.from, actual);
assert.equal(recovery.to, exit.station);
assert.equal(recovery.dir, -m2.dir);
assert(m.guide.text.includes(recovery.toward));
m._setStation(exit.station); m._arrived = { sid: exit.station }; m._navTick(1);
assert(m.guide.text.includes(exit.entrance));
m._leaveToStreet();
assert(m.footGuide(G).text.includes(city.lines[tail.lineId].name));
G.state = { name: 'busPassenger', bus: { lineId: tail.lineId, rev: tail.rev, curStop: tail.toStopId, state: 'dwell' } };
assert(m.footGuide(G).hot);
G.state = { name: 'onFoot' };
assert.equal(m.footGuide(G), null);
console.log('Guidance: bus → metro transfer → missed stop recovery → bus → arrival');

// 夜间冷启动、开班、末班保留、到终点后不折返。关闭时不凭空以平均车隔规划。
assert(!inService(5.99) && inService(6) && inService(23) && !inService(23.01));
const night = new MetroOps(city, { timeOfDay: 2, layout: ops.layout });
for (let i = 0; i < 65; i++) night.update(.1, { timeOfDay: 2 });
assert.equal(night.trains.length, 0);
const line = net.lines[0];
const od = { from: net.byId.get(line.firstId), dest: net.byId.get(line.lastId) };
assert(planTrips(city, { ...od, ops, hour: 8 }).some(p => p.metroLines.length));
assert(!planTrips(city, { ...od, ops: night, hour: 2 }).some(p => p.metroLines.length));
assert(!planTrips(city, { ...od, ops, hour: 2 }).some(p => p.metroLines.length));
night.update(.1, { timeOfDay: 6 });
assert(night.trains.length > 0 && night.trains.every(t => t.stopIdx === 0));
// 已在始发站车内时跨过末班窗口，不能直接删除车或把玩家困在车内。
const waiting = night.trains[0];
waiting.rider = true;
for (let i = 0; i < 50; i++) night.update(.1, { timeOfDay: 23.1 });
assert(waiting.closingService && waiting.doors.anyOpen && night.trains.includes(waiting));
m.ops = night; G.tod = 23.1; m.space = 'train'; m.train = waiting;
m._ejectToPlatform();
assert.equal(m.space, 'station');
assert.equal(m.sid, waiting.stationId);
assert(!waiting.rider && m.sw.stand(G.player.x, G.player.z, G.player.y));
for (let i = 0; i < 150; i++) night.update(.1, { timeOfDay: 23.1 });
assert(!night.trains.includes(waiting));
assert(m.prompts(G).some(i => i.text.includes('已停运')));
const last = ops.trains.find(t => t.state === 'run' && t.stopIdx > 0 && t.stopIdx < t.path.stops.length - 1);
const nextId = last.path.stops[last.stopIdx].stationId;
ops.events.length = 0;
for (let i = 0; i < 80; i++) ops.update(.1, { timeOfDay: 23.1 });
assert(ops.trains.includes(last));
assert(ops.nextArrivals(nextId, last.lineId, last.dir).some(a => a.trainId === last.id));
assert(!ops.events.some(e => e.type === 'inject' || e.type === 'turnback'));
assert.equal(ops.need(last.ln), 0);
ops._turnback(last, last.path.stops.at(-1));
assert(!ops.trains.includes(last));
console.log('Service: night closed, 06:00 origin service, last trains finish without turnback');
