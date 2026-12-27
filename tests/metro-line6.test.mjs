// node tests/metro-line6.test.mjs [--tower | --full]
// --tower 加测换乘 4 号线后的高架站出口，--full 还会跑四个固定时段的全网 ATO。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { checkTransfers, checkService } from './metro-line-service.mjs';
import { MetroOps } from '../src/metro/ops.js';
import { MetroAnnouncer } from '../src/metro/announce.js';
import { MetroAnn } from '../src/metro/drive_audio.js';
import { headwayAt, setupHeadway, METRO_CYCLE_S, METRO_MAX_TRAINS, metroDriveCap, trainsNeeded } from '../src/metro/headway.js';
import { busTransfers } from '../src/bus_announcements.js';
import { metroNet, metroRoute, metroTrackBetween, firstLastAt } from '../src/transit_plan.js';
import { fareBetween } from '../src/metro/walk.js';

const city = buildCity(), M = city.metro, net = metroNet(city), L = net.lineById.get(6);
const station = name => M.stations.find(s => s.name === name);
const w = station('西江'), e = station('东港'), b = station('百合华庭东');
const stops = L.stations.map(s => M.stations[s.id]);
assert.deepEqual(stops.map(s => s.name), [
  '西江', '书香花园', '枫林花园', '丹桂小区', '桃园里', '南湖', '碧水家园',
  '江山湾', '天元南大道', '奥体中心', '百合华庭东', '创新南路', '东港',
]);
assert.equal(M.stations.length, 134);
assert.equal(L.length, 16612);
assert.equal(L.color, '#008678');
assert.ok(M.lines.find(l => l.id === 6).minRadius >= 400);
assert.deepEqual(M.issues, []);
assert.deepEqual(stops.filter(s => s.lines.length > 1).map(s => [s.id, s.lines]),
  [[49,[5,6,10]], [60,[6,7]], [39,[3,6]], [24,[2,6]], [65,[6,10]], [45,[4,6]]]);
const path = metroTrackBetween(net, 6, w.id, e.id);
assert.ok(path.length > 3200);
assert.deepEqual(path, metroTrackBetween(net, 6, e.id, w.id).reverse());
const ops = new MetroOps(city, { timeOfDay: 8 }), LA = ops.layout, ln = ops.lines.get(6);
assert(LA.checks.ok && LA.checks.walkPairs === LA.checks.walkPairsOk);
assert.equal(ln.LL.switches.length, 2);
assert(Math.abs(ln.cycle - METRO_CYCLE_S[6]) < 1);
assert.equal(ln.trains.length, 13);
assert.equal(ops.trains.length, 167);
assert.deepEqual([...ops.lines.values()].map(l => l.trains.length), [16,14,22,9,12,13,14,10,13,17,10,9,8]);
assert.equal(METRO_MAX_TRAINS, 175);
assert.equal(fareBetween(LA, w.id, e.id).yuan, 4);
for (const [dir, from, to] of [[1,w,e],[-1,e,w]]) {
  const ann = new MetroAnnouncer(null,null);
  const transfers = to.lines.filter(l => l !== 6);
  ann.approaching({next:to.name, terminal:true, transfers});
  assert(ann.log[0].zh.includes('可换乘'+transfers.map(id=>id+'号线').join('、')));
  assert(ann.log[0].en.includes('Transfer to Line '+transfers.join(', Line ')+'.'));
  assert(MetroAnn.terminal(to.name, transfers.map(l => l+'号线')).includes('可换乘'+transfers.map(id=>id+'号线').join('、')));
  assert.equal(ln.ref[dir].stopArr.length, 13);
  assert.deepEqual(firstLastAt(net, ops, 6, from.id, dir), { first:6, last:23, terminal:false });
  assert.equal(firstLastAt(net, ops, 6, to.id, dir).terminal, true);
  assert(ops.stationPlatformInfo(from.id, 6).every(p => p.toward === to.name && p.dir === dir && p.psd.length === 24));
  for (const o of [ops, null]) {
    const direct = metroRoute(city, o, from.id, to.id);
    assert.deepEqual(direct.segments.map(s => [s.lineId, s.dir, s.stations.length]), [[6,dir,13]]);
  }
}
for (const [h, expected] of [[6.5,420],[8,240],[11,360],[18,240],[20,420],[22.8,540]]) {
  const cap = metroDriveCap(h === 22.8 ? 'night' : 'peak');
  assert(trainsNeeded(ops.cycles(), h) <= cap);
  assert.equal(ops.headway(6, h), expected);
  for (const lid of ops.lines.keys()) {
    assert.equal(setupHeadway(lid, h, cap), headwayAt(h, lid));
    assert.equal(ops.headway(lid, h), headwayAt(h, lid));
  }
}
for (const s of stops) {
  const sl = LA.stations[s.id];
  assert(sl.entrances.length >= 2 && sl.entrances.every(q => !q.closed), s.name);
  assert.equal(sl.waitPoints.filter(q => q.lineId === 6).length, 48);
  assert.equal(sl.vertical.filter(q => q.lineId === 6 && q.type === 'elevator').length, 1);
  const feed = city.stops.filter(q => q.metro === s.id);
  const legacy = [1636,180,1666,480,326,1285,436,432,428,534,1227,1295,228][stops.indexOf(s)];
  assert.deepEqual(feed.filter(q=>q.id<1726).map(q=>q.id),s.name==='奥体中心'?[82,83,legacy,legacy+1]:[legacy,legacy+1],s.name);
  for (const q of feed) {
    assert(busTransfers(city,q.id,q.lines[0],8).includes('地铁6号线'));
    assert(!busTransfers(city,q.id,q.lines[0],1).includes('地铁6号线'));
  }
}
assert.equal(city.lines[121].name, '快15');
assert.deepEqual([1227,1228,1295,1296].map(i => city.stops[i].name), ['百合华庭东','百合华庭东','锦绣府东门','锦绣府东门']);
for (const [from, dest, via, line] of [['书香花园','江湾新城','西江',5],['桃园里','西南新区','南湖',3],['百合华庭东','南郊','奥体中心',2],['百合华庭东','空港新城','东港',4]]) {
  for (const o of [ops,null]) {
    const route = metroRoute(city,o,station(from).id,station(dest).id);
    assert.deepEqual(route.segments.map(s => s.type === 'transfer' ? M.stations[s.station].name : s.lineId), [6,via,line]);
  }
}
console.log('6号线：16.612 km，13 站，保留全部 26 个原公交接驳站位，双向站台、时刻、运营与线路图通过。');

const {m,p,G,move}=checkTransfers(city, LA, 6, stops, b);
console.log('6 号线换乘站步梯、付费区电梯通路通过。');
for (const s of stops.filter(s => s.lines.length > 1 || s === b || s.name === '创新南路')) {
  m.ticket=null; m.auto=null; m._left=false; p.x=p.y=p.z=p.v=0;
  const balance = m.balance;
  assert(m.enter(G,s,0));
  move({kind:'platform',lineId:6,dir:s===e?-1:1},1);
  assert.equal(m.ticket?.sid,s.id);
  move({kind:'exit',label:s.entrances[0].label},1);
  assert.equal(m.ticket,null); assert.equal(balance-m.balance,2);
}
console.log('抽测车站：A 口入闸 → 6 号线站台 → A 口出闸，实际地面出口和单次扣费通过。');

if (process.argv.includes('--full') || process.argv.includes('--tower')) {
  // 从东港换乘 4 号线到机场方向：两座高架站，双侧站台分别走过两个折返梯塔。
  for (const name of ['空港新城','机场']) {
    const dest = station(name);
    assert.equal(dest.kind,'elevated');
    for (const track of ['+','-']) for (const e of dest.entrances) {
      m._setStation(dest.id); m._left=false; m.auto=null; m._blockedT=0;
      m.ticket={sid:b.id}; m.balance=100;
      const pt = m.sw.st.waitPoints.find(q => q.lineId===4 && q.track===track && q.car===2 && q.door===2);
      Object.assign(p,{x:pt.x,y:pt.y,z:pt.z,v:0}); m.cur=m.sw.stand(pt.x,pt.z,pt.y)?.cell;
      assert(m.cur);
      move({kind:'exit',label:e.label},1);
      assert.equal(m.cur?.ent,dest.entrances.indexOf(e));
      assert.equal(m.ticket,null);
      assert.equal(100-m.balance,fareBetween(LA,b.id,dest.id).yuan);
    }
  }
  console.log('空港新城、机场：两个方向各走 A/B 口，8 次真实刷卡出站通过。');
}

if (process.argv.includes('--full')) checkService(city, LA, 6, stops);
