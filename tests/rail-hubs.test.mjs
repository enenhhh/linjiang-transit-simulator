// node tests/rail-hubs.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { buildLandmarks } from '../src/city_landmarks.js';
import { WorldQuery } from '../src/explore/world_query.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { stationWalk, towerHeading, TOWER } from '../src/metro/walk.js';
import { MetroRide } from '../src/explore/metro_ride.js';
import { MetroOps } from '../src/metro/ops.js';
import { planTrips, stationInfo, metroRouteLite, WALK_V } from '../src/transit_plan.js';
import { intersectsRailSite, railMatches, railWalkLeg } from '../src/rail_hubs.js';
import { busAnnouncement } from '../src/bus_announcements.js';

const city = buildCity(), W = new WorldQuery(city), LA = getMetroLayout(city);
const hubs = city.railHubs;
assert.deepEqual(hubs.map(h => [h.name,h.metro,h.lines,h.exit]), [
  ['临江站','北门',[2],'D口'], ['临江西站','西江',[5,6,10],'C口'],
  ['临江开发区站','科技大道',[4],'B口'], ['高铁站','高铁站',[2,4],'E口'],
]);
// 线网总量另见 transit-expansion.test.mjs。这里锁定旧地面接驳点，防止扩线后指向别的站。
assert.deepEqual(hubs.map(h => [h.sid, h.busIds.filter(id => id < 1726)]), [
  [18, [366, 367]], [49, [1636, 1637]], [41, [278, 279]], [15, [46, 47, 1083, 1084]],
]);
for (const h of hubs) {
  for (const sid of h.busIds) for (const line of city.stops[sid].lines)
    assert(h.busLines.includes(city.lines[line].name), h.name + ' 缺少接驳线路 ' + city.lines[line].name);
}
assert.equal(hubs.filter(h => railMatches(h, '火车站')).length, 4);
const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
function testWalk(points, tag) {
  let previous = points[0];
  for (let k=1; k<points.length; k++) {
    const a = points[k-1], b = points[k], n = Math.ceil(dist(a,b)/.25);
    for (let j=1; j<=n; j++) {
      const q = { x:a.x + (b.x-a.x)*j/n, z:a.z + (b.z-a.z)*j/n };
      const p = W.moveCircle(previous.x, previous.z, q.x, q.z, .4, W.groundY(previous.x, previous.z));
      assert.ok(dist(p,q) < .005, tag+' 踏步碰撞 '+JSON.stringify(q));
      assert.ok(!W.metroEntryAt(p.x,p.z), tag+' 错误触发进站');
      previous = p;
    }
  }
}
// 人物并不精确走在折线上。逐帧按 HUD 指示尝试拐角，覆盖进出地铁亭和红灯。
function followGuide(leg, tag, start = leg.railPath[0]) {
  const p = { x:start.x, z:start.z };
  const signalsSeen = new Set(); let currentSignal = null;
  const G = { city, player:p, xcam:{yaw:0}, signals:{pedState:(node,edge)=>{ currentSignal = node+":"+edge; return {walk:signalsSeen.has(currentSignal)}; }} };
  const nav = Object.create(MetroRide.prototype);
  nav._groundFrom = 0;
  nav._plan = () => ({legs:[leg]});
  const target = leg.railPath.at(-1);
  for (let i=0; i < Math.ceil(leg.dist/.2)+200; i++) {
    const g = nav.footGuide(G);
    if (!g) break;
    if (g.warn) { signalsSeen.add(currentSignal); continue; }
    const m = Math.min(.2, g.dist);
    const q = W.moveCircle(p.x,p.z,p.x+m*Math.sin(g.ang),p.z+m*Math.cos(g.ang),.4,W.groundY(p.x,p.z));
    assert.ok(!W.metroEntryAt(q.x,q.z),tag+' HUD 使玩家误入地铁');
    Object.assign(p, q);
  }
  assert.ok(dist(p,target)<2, tag+' 指引中断 '+JSON.stringify({p,target}));
  assert.equal(signalsSeen.size,leg.railCrossings?.length || 0,tag+' 过街信号缺失');
}
const A = city.airport, air = A.hub;
assert.deepEqual([air.metro,air.lines,air.exit,air.busIds], ['机场',[4],'B口',[1698,1699]]);
assert.equal(railMatches(air,'火车站'),false);
assert.equal(railMatches(air,'铁路'),false);
assert.equal(railMatches(air,'航站楼'),true);
assert.ok(Math.abs(A.ra)<100 && A.rb>650 && A.rb<750);
for (const l of A.solids) {
  assert.ok(city.carriageDist(l.x,l.z)>1 && city.water.dist(l.x,l.z)>5,l.type+' 覆盖道路或河道');
  assert.ok(W.pushOutLots(l.x,l.z).hit,l.type+' 缺少实体碰撞');
}
assert.ok(!W.pushOutLots(air.x,air.z).hit);
let walked=0, crossings=0;
for (const h of city.transferHubs) {
  const st = city.metro.stations[h.sid];
  assert.equal(st.name,h.metro);
  if (h!==air) assert.ok(MetroOps.prototype.stationWeight.call({M:city.metro},h.sid) > 1);
  const e = st.entrances.find(e=>e.label===h.exit);
  assert.equal(e.railName,h.name);
  assert.equal(stationInfo(city,h.sid).entrances.find(q=>q.label===h.exit).landmark.name,h.name);
  const sw = stationWalk(LA,h.sid,city,{groundY:(x,z)=>W.groundY(x,z)});
  const k = sw.kiosks.find(k=>k.label===h.exit);
  assert.ok(k?.exit && !k.closed, h.name+' 入口通道未接通');
  const heading=e.stair?towerHeading(e,st):e.h;
  const trigger=e.stair?TOWER.a0+.25:4.6, exitStart=e.stair?TOWER.a0-.5:5;
  assert.equal(W.metroEntryAt(e.x+trigger*Math.sin(heading),e.z+trigger*Math.cos(heading))?.station.id, h.sid);
  assert.equal(h.access.length, h.busIds.length+(h===air?3:1));
  assert.ok(h.busIds.length>=2 && h.busLines.length>=1);
  assert.equal(W.inLandmark(h.x,h.z,.4),false);
  assert.equal(W.pushOutLots(h.x,h.z).hit,false);
  for (const solid of h.solids || []) assert.equal(W.pushOutLots(solid.x,solid.z).hit,true, solid.type);
  if (h.site) {
    assert.ok(!city.buildingLots.some(l=>intersectsRailSite(l,h.site)),h.name+' 建筑穿插');
    for (const p of [...city.plazas,...city.compounds]) assert.ok(!intersectsRailSite(p,h.site),h.name+' 原有广场/小区穿插');
    for (const s of city.metro.stations) for (const p of [...s.entrances,...s.vents])
      assert.ok(!intersectsRailSite({...p,w:11,d:6,rot:p.h+Math.PI/2},h.site),h.name+' 覆盖地铁设施');
    for (let a=-h.site.hw; a<=h.site.hw; a+=2) for (let b=-h.site.hd; b<=h.site.hd; b+=2) {
      const x=h.site.x+a, z=h.site.z+b;
      assert.ok(city.carriageDist(x,z)>5.5 && city.water.dist(x,z)>8, h.name+' 道路或水系穿插');
    }
  }
  for (const link of h.access) {
    const tag = h.name+':'+(link.stopId ?? h.exit);
    assert.ok(dist(link.points.at(-1),h)<.01);
    if (link.stopId != null) {
      const stop=city.stops[link.stopId];
      assert.equal(stop.railName,h.name);
      assert.ok(busAnnouncement('arrive',{stop,transfers:['10路']}).includes(h.name));
      assert.ok(dist(link.points[0],stop)<.01);
    }
    crossings += link.crossings?.length || 0;
    testWalk(link.points,tag);
    testWalk(link.points.slice().reverse(),tag+' 反向');
    for (const reverse of [true,false]) {
      const first = reverse ? h : link, last = reverse ? link : h;
      const leg = railWalkLeg(city,{type:'walk',from:first,to:last}, WALK_V);
      assert.equal(leg.railPath.length,link.points.length);
      assert.ok(Math.abs(leg.time*WALK_V - link.length)<.01);
      followGuide(leg,tag+' '+reverse);
      if (!reverse && link.stopId == null) {
        const exit=city.metro.stations.flatMap(s=>s.entrances).find(q=>dist(q,link)<.01);
        assert.ok(exit && !exit.closed);
        const angle=exit===e?heading:exit.h, offset=exit===e?exitStart:5;
        followGuide(leg,tag+' 亭口 '+exit.label,{x:exit.x+offset*Math.sin(angle),z:exit.z+offset*Math.cos(angle)});
      }
      walked++;
    }
  }
  for (const other of hubs) {
    if (other === h) continue;
    assert.ok(metroRouteLite(city,other.sid,h.sid)?.segments.length);
    const plans = planTrips(city,{from:other,dest:h,hour:9});
    assert.ok(plans.some(p=>p.legs.at(-1)?.railPath), other.name+'→'+h.name+' 规划没有命中接驳');
  }
  console.log(h.name,h.metro,h.exit,h.walkMetres+'m', h.busLines.join(' / '));
}
assert.equal(walked,42); assert.equal(crossings,9);
const meshes=buildLandmarks(city);
for (const h of hubs) assert.ok(meshes.ids.includes(h.id));
for (const g of [meshes.main,meshes.glass,meshes.lit]) {
  assert.ok(g.attributes.position.array.every(Number.isFinite));
  g.dispose();
}
console.log('Rail + Airport: 5 hubs, 7 metro entrances, 14 bus platforms, 42 walks, 9 crosswalks and 16 directed journeys OK');
