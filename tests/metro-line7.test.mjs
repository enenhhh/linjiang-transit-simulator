// node tests/metro-line7.test.mjs [--full]；--full 加跑四时段全网折返。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { headwayAt, setupHeadway, METRO_CYCLE_S, METRO_MAX_TRAINS, metroDriveCap, trainsNeeded } from '../src/metro/headway.js';
import { busTransfers } from '../src/bus_announcements.js';
import { metroNet, metroRoute, metroTrackBetween, firstLastAt } from '../src/transit_plan.js';
import { checkTransfers, checkService } from './metro-line-service.mjs';
import { PY } from '../src/metro/render_util.js';

const city = buildCity(), M = city.metro, net = metroNet(city), L = net.lineById.get(7);
const station = name => M.stations.find(s => s.name === name);
const stops = L.stations.map(s => M.stations[s.id]);
const [first] = stops, last = stops.at(-1);
assert.deepEqual(stops.map(s=>s.name),[
  '站北新城','站前广场西','学府大道','弘毅道','大学城东','理工大学','锦江里','青年路','西郊',
  '清风新村','和园苑东','丹桂小区','仓储东路','明珠花园','西南新区','南苑北','宝塔路',
]);
assert.equal(M.stations.length,134);
assert.equal(M.stations.filter(s=>s.lines.length>1).length,45);
assert.equal(new Set(stops).size,17);
assert.equal(Math.round(L.length),23463);
assert.equal(L.color,'#c0256d');
const line = M.lines.find(l=>l.id===7);
assert(line.minRadius>=350);
assert.deepEqual(M.issues,[]);
assert.deepEqual(stops.filter(s=>s.lines.length>1).map(s=>[s.id,s.lines]),
  [[14,[2,7]], [station("弘毅道").id,[7,13]], [28,[3,7]], [station("锦江里").id,[7,11]], [3,[1,7]], [50,[5,7]], [72,[7,10]], [60,[6,7]], [74,[7,9]], [40,[3,7]]]);
// 原 24 站的 3/7 换乘环补入香山花园；南延两站在换乘环之外。
const loop = new Set([...net.lineById.get(3).stations.slice(2), ...L.stations.slice(5,15)].map(s=>s.id));
assert.equal(loop.size,29);
assert(loop.has(station('香山花园').id));
assert(!loop.has(station('南苑北').id) && !loop.has(last.id));
const path = metroTrackBetween(net,7,first.id,last.id);
assert(path.length>3900);
assert.deepEqual(path,metroTrackBetween(net,7,last.id,first.id).reverse());
const ops = new MetroOps(city,{timeOfDay:8}), LA=ops.layout, ln=ops.lines.get(7);
assert(LA.checks.ok && LA.checks.walkPairs===LA.checks.walkPairsOk);
assert.equal(ln.LL.switches.length,2);
assert(Math.abs(ln.cycle-METRO_CYCLE_S[7])<1);
assert.equal(ln.trains.length,14);
assert.equal(ops.trains.length,167);
assert.equal(METRO_MAX_TRAINS,175);
for (const [h,expected] of [[6.5,480],[8,300],[11,420],[18,300],[20,480],[22.8,600]]) {
  const cap=metroDriveCap(h===22.8?'night':'peak');
  assert(trainsNeeded(ops.cycles(),h)<=cap);
  assert.equal(ops.headway(7,h),expected);
  for (const lid of ops.lines.keys()) {
    assert.equal(setupHeadway(lid,h,cap),headwayAt(h,lid));
    assert.equal(ops.headway(lid,h),headwayAt(h,lid));
  }
}
for(const [dir,from,to] of [[1,first,last],[-1,last,first]]) {
  assert.equal(ln.ref[dir].stopArr.length,17);
  assert.deepEqual(firstLastAt(net,ops,7,from.id,dir),{first:6,last:23,terminal:false});
  assert.equal(firstLastAt(net,ops,7,to.id,dir).terminal,true);
  assert(ops.stationPlatformInfo(from.id,7).every(p=>p.toward===to.name && p.dir===dir && p.psd.length===24));
}
for(const s of stops) {
  const sl=LA.stations[s.id], feed=city.stops.filter(q=>q.metro===s.id);
  assert([...s.name].every(c=>PY[c]),s.name);
  assert(sl.entrances.length>=2 && sl.entrances.every(q=>!q.closed),s.name);
  assert.equal(sl.waitPoints.filter(q=>q.lineId===7).length,48);
  assert.equal(sl.vertical.filter(q=>q.lineId===7 && q.type==='elevator').length,1);
  assert(feed.length>0,s.name);
  assert(feed.some(q=>busTransfers(city,q.id,q.lines[0],8).includes('地铁7号线')),s.name);
}
for (const [from,to] of [['丹桂小区','青年路'],['理工大学','西郊'],['西南新区','理工大学'],['站北新城','西南新区'],['西南新区','宝塔路'],['宝塔路','明珠花园']]) {
  for(const o of [ops,null]) {
    const route=metroRoute(city,o,station(from).id,station(to).id);
    assert.deepEqual(route.segments.map(s=>s.lineId),[7],from+'→'+to);
  }
}
console.log('7 号线 23.46 km，17 站均有公交接驳，3/7 号线形成 29 站换乘环；原六线高峰班距不变。');
if(process.argv.includes('--full')) checkService(city,LA,7,stops);
const {m,p,G,move}=checkTransfers(city,LA,7,stops,station('锦江里'));
console.log('七处换乘站双向步梯、双电梯路径通过，不出闸。');
for(const s of stops) {
  m.ticket=null; m.auto=null; m._left=false; p.x=p.y=p.z=p.v=0;
  const balance=m.balance;
  assert(m.enter(G,s,0));
  move({kind:'platform',lineId:7,dir:s===last?-1:1},1);
  assert.equal(m.ticket?.sid,s.id);
  move({kind:'exit',label:s.entrances[0].label},1);
  assert.equal(m.ticket,null); assert.equal(balance-m.balance,2);
  console.log(s.name+'：A 口 → 7 号线 → A 口，进出闸通过。');
}
