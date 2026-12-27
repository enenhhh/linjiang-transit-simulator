// 原版城市和运营模块，省略画面/声音设备。Node 直接导入 ExploreGame 时忽略样式。
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Game } from '../src/game.js';
import { Scoring } from '../src/scoring.js';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { PassengerSystem } from '../src/passengers.js';
import { BusPassengerState } from '../src/explore/state_bus.js';
import { OnFootState } from '../src/explore/state_foot.js';
import { predictStopArrivals, upcomingBusSlot, busInteriorText } from '../src/arrival_board.js';
register('data:text/javascript,' + encodeURIComponent(
  "export function load(url,ctx,next){return url.endsWith('.css') ? {format:'module',source:'',shortCircuit:true} : next(url,ctx)}"
));
const { ExploreGame } = await import('../src/explore.js');
const city = buildCity(), { stops, lines, edges } = city;
const line = lines.find(l => l.name === '1路');
const geo = city.routeGeometry(line, false), si = line.stops.findIndex(id => stops[id].name === '荷塘苑');
assert(si > 0 && si + 2 < geo.stopAt.length);
const slot = geo.stopAt[si], id = slot.stopId, st = stops[id];
const empty = { passengerRate: 0, maxBuses: 0 };
const silent = new Proxy({}, { get: () => () => {} });
const lane = stop => ({ onRoad:true, edge: stop.edge, dirSign: stop.dirSign, lateral: 0, laneIdx: edges[stop.edge].lanes - 1 });
const dt = 0.05;

function driver() {
  const notes = [], P = new PassengerSystem(null, city, empty);
  const bus = { id: 'player', x: st.x, z: st.z, h: st.h, lineId: line.id, rev: false, ai: false,
    capacity: 75, passengers: [], nextStopId: id, doorCount: 2 };
  P.registerBus(bus);
  const g = Object.assign(Object.create(Game.prototype), {
    city, passengers: P, bus, line, geo, phys: { speed: 0, h:st.h }, stopIdx: si, docked: null, schedule: [],
    stopsServed: 0, trips: 0, simT: 10, scoring: new Scoring(), updateDisplay() {}, type: { length: 12 },
    routeS: slot.s, ui: { toast: msg => notes.push(msg) }, ann: silent, audio: silent, doorCount: 2,
    doorOpen: [false, false], doorT: [0, 0],
  });
  const tick = () => {
    g.simT += dt;
    g.doorT = g.doorOpen.map(Number);
    if (g.docked) P.busDoors(bus, g.doorOpen);
    g.operations(dt, lane(stops[g.nextStopId()]), g.anyDoorOpen());
    P.update(dt, { player: st, timeOfDay: 8 });
  };
  const queue = () => P.waiting[id].push({ id:'q', lines:new Set([line.id]), state:'wait', dest:line.stops[si+2], stop:id,
    x:st.x, z:st.z, wait:0, patience:600 });
  tick();
  assert(g.dockOk);
  return { g, bus, P, notes, tick, queue };
}

// 后门不能替代前门。只开后门直接离站不得记为正常完成；后来补开前门需要给完整的上车时间。
for (const fix of [false, true]) {
  const { g, bus, P, notes, tick, queue } = driver();
  queue();
  g.toggleDoor(1);
  for (let n = 0; n < 165; n++) tick();
  assert(!g.docked.dwellDone && !notes.includes('可以关门'));
  assert.equal(notes.filter(t => t.includes('前门')).length, 1);
  assert.equal(g.stopsServed, 0);
  if (fix) {
    g.toggleDoor(0);
    for (let n = 0; n < 160; n++) tick();
    assert.equal(P.stats.boarded, 1);
    assert(g.docked.dwellDone && notes.includes('可以关门'));
    g.toggleDoor(0);
  }
  g.toggleDoor(1); g.phys.speed = 2; tick();
  assert.equal(g.stopsServed, fix ? 1 : 0);
  assert.equal(P.stats.missed, fix ? 0 : 1);
  assert.equal(g.scoring.final().score === 100, fix);
  assert.equal(bus.passengers.length, fix ? 1 : 0);
}
{
  const { g, bus, P, tick, queue } = driver();
  queue();
  bus.capacity = 1; bus.passengers.push({dest: line.stops[si+2]});
  g.toggleDoor(1); tick();
  assert(g.docked.dwellDone, '满员且无人下车时，无须开前门');
  assert(!P.needsFrontDoor(bus));
}
{
  const { g, bus, P, tick } = driver();
  const p = { dest:id, state:'onboard', bellDone:true };
  bus.passengers.push(p); P._bs(bus).bellFor = id;
  g.routeS = slot.s + 22; g.phys.speed = 5; tick();
  const next = geo.stopAt[si+1];
  assert.equal(p.dest, next.stopId); assert(p.overshot && !p.bellDone);
  assert(P.onboardStats(bus).wantStop && P._bs(bus).bellFor == null);
  for (let n=0; n<310; n++) tick();
  assert.equal(P._bs(bus).bellFor, next.stopId);
  g.phys.speed = 0; g.routeS = next.s; tick(); g.toggleDoor(1);
  for (let n=0; n<55; n++) tick();
  assert.equal(P.stats.alighted, 1); assert.equal(bus.passengers.length, 0);
}
console.log('Driver service, rear-only, full bus, missed stop re-bell and alighting OK');

// 蠕行越线和正常速度直行同判；倒回原路段、红灯右转、绿灯直行不误罚。
function cross(v, color = 'red', direction = 'straight') {
  const { g } = driver();
  const a = { id:0, dir:{x:0,z:1}, a:0, b:1, speedLimit:50 }, e = { ...a, id:1, a:1, b:2 };
  g.city = { edges:[a,e], turnType: () => direction };
  g.signals = { getState: () => ({ color }) };
  g.input = { cancelIndicator() {} }; g._indOn = { left: 10, right: 10 };
  g.lastLane = { edge: a.id, dirSign: 1, inJunction: null, laneIdx: 0 };
  g.phys.h = Math.atan2(a.dir.x, a.dir.z); g.phys.speed = v;
  g.violations(dt, { edge: a.id, dirSign: 1, inJunction: a.b }, a, {});
  assert.equal(g.scoring.score, 100);
  const exit = direction === 'back' ? a : e;
  g.phys.speed = direction === 'back' ? -1 : 5;
  g.violations(dt, { edge: exit.id, dirSign: 1, inJunction: null }, exit, {});
  return g.scoring.score;
}
assert.equal(cross(.4), 90); assert.equal(cross(.6), 90);
assert.equal(cross(.4,'green'), 100); assert.equal(cross(.4,'red','right'), 100); assert.equal(cross(.4,'red','back'), 100);
console.log('Signal scoring at crawl and normal entry, reverse, right turn and green OK');

const P = new PassengerSystem(null, city, empty), T = new Traffic(null, city, new SignalSystem(city), empty);
const b = T._addBus(line, false, slot.s - 200);
assert.equal(b.passengers.length, 0);
for (let n=0; n<50; n++) { P.busArrive(b,id); P.busDepart(b); P.update(dt,{timeOfDay:8}); }
assert.equal(P.stats.spawned, 0); assert.equal(P.totalWaiting(), 0);
const night = lines.find(l => l.type === 'night');
assert(night);
assert.equal(T.callBus(night.id, night.stops[1], 420, 12), null);
assert.equal(T.callBus(line.id, id, 420, 1), null);
assert.equal(T.callBus(line.id, line.stops.at(-1), 420, 12), null);
const special = T.callBus(night.id, night.stops[1], 420, 1);
assert(special);
for (let i=0; i<5; i++) assert(T.callBus(line.id,line.stops[i+1],420,12));
assert.equal(T.callBus(line.id,id,420,12), null);
const ctx = { passengers: P, weather:'clear', grip:1, timeOfDay:1 };
const at = special.geo.stopAt[1];
Object.assign(special,{s:at.s-3,v:0,stopIdx:1,passengers:[],_skipChecked:at.stopId,_skip:true});
T._placeBus(special); T._updateBus(special,dt,ctx);
assert.equal(special.curStop,at.stopId);
for (let i=0; i<38; i++) T._updateBus(special,dt,ctx);
assert(P.playerBoard(special));
for (let i=0; i<100 && special.called; i++) T._updateBus(special,dt,ctx);
assert(!special.called && special.state==='drive');
assert(T.callBus(line.id,id,420,12));
T._paxSys=P; T._dispatchBuses(2,{x:30000,z:30000},1);
assert(T.buses.includes(special) && P.player.bus===special && special.passengers.includes(P.player.pax));
P.playerAlight(special);
Object.assign(special,{state:'layover',dwell:25});
const closingRev=special.rev;
T._updateBus(special,dt,{...ctx,timeOfDay:12});
assert.equal(special.rev,closingRev,'收班不可反向营运');
assert.equal(special.inService,false,'收班后未进入载客班次');
assert(special.state==='layover' || special.opsPhase==='deadhead-in','收班保持原方向待命，或沿道路空驶回厂');
T._dispatchBuses(2,{x:30000,z:30000},12);
assert(!T.buses.includes(special));
console.log('0× arrivals, runners and initial loads; service hours, six slots, boarded rider retention OK');

// 环线首站位于几何零点之后，下一站 HUD/语音/LED/站牌在跨圈前后保持一致。
const loop = lines.find(l => l.loop && T._routeGeo(l.id,false).stopAt[0].s < 70);
const ring = T._addBus(loop,false,T._routeGeo(loop.id,false).length-32);
const first = ring.geo.stopAt[0], firstStop = stops[first.stopId];
assert.equal(ring.stopIdx,ring.geo.stopAt.length);
assert.equal(upcomingBusSlot(ring).s,ring.geo.length+first.s);
P.player.bus = ring; assert.equal(P.playerBell(ring),first.stopId);
const led = busInteriorText(city,ring,P.player);
assert(led.includes(firstStop.name) && led.includes('停车请求') && !led.includes('结束'));
assert(!busInteriorText(city,ring,{}).includes('停车请求'));
const arrivals = predictStopArrivals(city,[ring]);
assert(arrivals.get(first.stopId)[0].eta>0);
assert(!arrivals.has(ring.geo.stopAt.at(-1).stopId));
for (const state of ['drive','layover']) {
  const ended = { ...b, state, stopIdx:b.geo.stopAt.length, s:b.geo.length-2 };
  assert.equal(predictStopArrivals(city,[ended]).size,0);
}
const events=[], G=Object.assign(Object.create(ExploreGame.prototype), {
  city, traffic:T, passengers:P, tod:12, time:55, audio:silent, weather:'clear', hud:{toast:t=>events.push(t)},
  ann:{announceNext:n=>events.push(n)}, player:{x:st.x,z:st.z},
});
const rs = new BusPassengerState(G);
Object.assign(rs, {bus:ring, phase:'ride', _loopLap:0, _audioStopIdx:ring.stopIdx, _prevState:'drive', _rideDoorT:0});
assert(rs.hudStatus().sub.includes(firstStop.name));
assert(rs.topPanel().includes('<span class="cur">'+firstStop.name+'</span>'));
const eta = G.stopEta(first.stopId).find(x=>x.lineId===loop.id).sec;
assert(Number.isFinite(eta) && eta > 0);
rs.updateAudio(dt);
ring.s=0; ring.stopIdx=0; rs.updateAudio(dt);
assert.deepEqual(events,[firstStop.name]);
assert.equal(busInteriorText(city,ring,P.player),led);
Object.assign(ring,{s:ring.geo.length-32,stopIdx:ring.geo.stopAt.length,v:5,pi:0});
T._placeBus(ring);
for(let i=0;i<520 && ring.state==='drive';i++) T._updateBus(ring,dt,{...ctx,timeOfDay:12});
assert.equal(ring.state,'dwell'); assert.equal(ring.curStop,first.stopId);
console.log('Loop boundary preserves HUD, ETA, bell, LED and announcement; no terminal ghost ETA');

const foot = new OnFootState(G); G.state=foot;
G.nearStop = () => ({ stop:st,d:Math.hypot(G.player.x-st.x,G.player.z-st.z) });
let walked=0; G.startRoadNav=(dest,mode)=>{ assert.equal(dest.name,st.name);assert.equal(mode,'walk');walked++;return true; };
G.player.x=st.x+35; G.serviceAction('wait',{line:String(line.id)});
assert.equal(walked,1); assert(!G.busWait && !P.player.wait);
G.player.x=st.x+25; G.serviceAction('wait',{line:String(line.id)});
assert(G.busWait && P.playerWaitsFor(id,line.id));
G.player.x=st.x+26; foot._busWaitLogic(dt);
assert(!G.busWait && !P.player.wait);
G.tod=12; T._tod=12; if(T._ops) T._ops.clock.value=12*3600; G.busWait={stopId:night.stops[1],lines:new Set([night.id])}; G.callBus();
assert(events.at(-1).includes('不运营'));
console.log('Walk-to-stop instead of registering beyond 25m; inactive service feedback OK');
