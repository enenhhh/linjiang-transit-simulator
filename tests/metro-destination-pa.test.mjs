// node tests/metro-destination-pa.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { MetroRide } from '../src/explore/metro_ride.js';
import { MetroAnnouncer } from '../src/metro/announce.js';
import { MetroAnn } from '../src/metro/drive_audio.js';
import { metroGuide, pendingSight, updateSight } from '../src/metro/destination_pa.js';
import { startMetroDepartureNotice, updateMetroPassengerInfo } from '../src/metro/passenger_info.js';
import { busAnnouncement, stopFeature } from '../src/bus_announcements.js';

const city = buildCity(), M = city.metro, station = name => M.stations.find(s => s.name === name);
const open = s => s.entrances.filter(e => !e.closed);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const local = (e, p, radius = 0) => dist(e, p) <= 650 + radius && !city.water.segmentWet(e.x, e.z, p.x, p.z, 0, 10);
// Coordinates are checked from an actual open entrance, not the centre of a
// long station. A name on another bank of the river is not a local POI.
function nearby(s, name) {
  const gates = open(s);
  for (const p of city.parks) if (p.name === name && gates.some(e => local(e, p, p.r))) return true;
  for (const p of city.landmarks) {
    if (p.name !== name && !(name === '摩天轮' && p.id === 'wheel')) continue;
    if (gates.some(e => local(e, p, Math.min(p.w, p.d) / 2))) return true;
  }
  // A named stop may indicate the east/west side of a place, not another POI.
  for (const p of city.stops) {
    if (!p.lines?.length || !(p.name === name || p.name.replace(/[东西南北]门?$|中$/, '') === name)) continue;
    if (gates.some(e => local(e, p))) return true;
  }
  for (const edge of city.edges) {
    if (edge.name !== name || edge.removed || edge.closed) continue;
    const a = city.nodes[edge.a], b = city.nodes[edge.b];
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const e of gates) {
      const k = Math.min(1, Math.max(0, ((e.x-a.x)*dx + (e.z-a.z)*dz) / (dx*dx + dz*dz || 1)));
      if (local(e, {x:a.x+k*dx, z:a.z+k*dz})) return true;
    }
  }
  return false;
}
let multiple = 0, sights = 0, maxLength = 0, checked = 0;
for (const s of M.stations) {
  const g = metroGuide(city, s);
  if (g.destinations.length >= 2) multiple++;
  assert.equal(g.destinations.length, new Set(g.destinations).size);
  assert(g.destinations.length <= 2 && !g.destinations.includes(s.name));
  assert(g.destinations.length || g.airport, s.name + ' 缺少导向');
  for (const name of g.destinations) assert(nearby(s, name), s.name + ' 离 ' + name + ' 太远，或隔河');
  if (g.sight) {
    sights++;
    assert(g.sight.length < 35);
    const poi = city.landmarks.find(p => g.sight.includes(p.name));
    assert(poi, s.name+' 缺少实景地标');
    // Campus frontage is a 240×300 plaza, TV tower sits in a park with the
    // same centre, and South Lake's entrance is much closer than its centre.
    const inPark = city.parks.find(p => p.x === poi.x && p.z === poi.z);
    assert(open(s).some(e => local(e, poi, inPark?.r || (poi.kind === 'univ' ? 120 : Math.min(poi.w, poi.d) / 2))),
      s.name + ' 地标不在步行圈内：' + poi.name);
  }
  if (g.exit) assert(open(s).some(e => e.label === g.exit && e.railName === g.hub));
  for (const line of s.lines) for (const side of ['left','right']) {
    const transfers = s.lines.filter(l => l !== line), labels = transfers.map(l => l + '号线');
    const ann = new MetroAnnouncer(null, null);
    ann.approaching({next:s.name, side, transfers, guide:g, terminal:g.airport});
    const zh = ann.log[0].zh;
    assert.equal(zh, MetroAnn.approach(s.name, side, labels, g, g.airport));
    assert(zh.includes(side === 'left' ? '开左侧门' : '开右侧门'));
    assert(!/站站|undefined|null|、、|。。/.test(zh), zh);
    assert.equal(zh.includes('站内可换乘'), !!transfers.length, zh);
    if (labels.length) assert(zh.includes('站内可换乘' + labels.join('、')));
    if (g.destinations.length) assert(zh.includes('前往'+g.destinations.join('、')+'的乘客，请准备下车。'));
    maxLength = Math.max(maxLength,zh.length);
    checked++;
  }
}
assert(multiple >= M.stations.length * .9);
assert(sights >= 9);
assert(maxLength <= 62, maxLength);
function approach(name, line) {
  const s = station(name), guide = metroGuide(city, s);
  return MetroAnn.approach(name, 'left', s.lines.filter(l => l !== line), guide, guide.airport);
}
assert.match(approach('西江',10), /站内可换乘5号线、6号线。前往临江西站、望江新村的乘客，请准备下车。乘火车请走C口。/);
assert.match(approach('北门',2), /前往临江站、城隍庙.*D口/);
assert.match(approach('科技大道',4), /前往临江开发区站、创业园.*B口/);
assert.match(approach('高铁站',4), /高铁站即将.*2号线.*E口/);
assert.match(approach('科教园',10), /站内可换乘3号线、9号线/);
assert(!approach('科教园',10).includes('临江西站'));
assert.match(approach('机场航站楼',10), /航站楼请走C口。转乘4号线请从B口出站，重新进站/);
assert.match(approach('机场',4), /前往航站楼或转乘10号线请从B口出站。转乘需重新进站/);
assert.match(metroGuide(city, station('南门'), -1).sight, /文峰塔.*七层/);
assert.match(metroGuide(city, station('南门'), 1).sight, /城楼.*飞檐/);
for (const [s, label] of [['西江','C口'],['机场航站楼','C口'],['机场','B口']]) {
  const e = open(station(s)).find(p => p.label === label);
  try {
    e.closed = true;
    assert(!metroGuide(city,station(s)).exit);
    if (s==='机场') assert(!metroGuide(city,station('机场航站楼')).outside);
  } finally { delete e.closed; }
}
assert.doesNotMatch(MetroAnn.arrive('高铁站','left',['4号线']),/站站/);
assert.match(stopFeature('文峰塔'), /七层.*八角/);
assert.match(stopFeature('南门城楼'), /飞檐/);
assert.doesNotMatch(busAnnouncement('arrive',{ stopName:'文峰塔',transfers:['游1'] }), /八角/);
assert.doesNotMatch(busAnnouncement('arrive',{ stopName:'南门城楼',style:'brief' }), /飞檐/);

// Real PIS on a fast train must use the next *served* stop, never the
// geographical neighbour. Both directions and all terminal arrangements.
const ops = new MetroOps(city, {timeOfDay:8});
let segments = 0;
for (const [lineId, ln] of ops.lines) for (const service of [ln.ref, ln.fastRef].filter(Boolean)) {
  for (const dir of [1,-1]) {
    const path = service[dir].path;
    for (let i=1;i<path.stops.length;i++) {
      const stop = path.stops[i], s = M.stations[stop.stationId], g = metroGuide(city,s,dir);
      const t = { path, stopIdx:i, lineId, dir, state:'run', d:path.stops[i-1].d, v:18, doorState:{}, doors:{} };
      const rider = Object.create(MetroRide.prototype);
      Object.assign(rider, {space:'train', train:t, city, M, ops, _trainSeen:{}, _boardSid:path.stops[i-1].stationId,
        ann:new MetroAnnouncer(null,null), _dest:()=>M.stations[path.stops.at(-1).stationId].name});
      ops.time=0;
      startMetroDepartureNotice(t,ops.time);
      rider._watch(.01); rider._watch(.01);
      assert.equal(rider.ann.log.length,1);
      assert(rider.ann.log[0].zh.includes('下一站，'+s.name));
      ops.time=15;
      t.d+=115;
      rider._watch(.01); rider._watch(.01);
      if (g.sight && stop.d-t.d>=690) assert.equal(rider.ann.log.at(-1).zh,g.sight);
      ops.time=33;
      t.d=stop.d-375;
      updateMetroPassengerInfo(t,ops.time);
      rider._watch(.01); rider._watch(.01);
      const a=rider.ann.log.at(-1);
      assert.equal(a.kind,stop.terminal?'terminal':'approach');
      assert(a.zh.includes(s.name));
      assert.equal(rider.ann.log.filter(q=>q.kind==='sight').length<=1,true);
      if (stop.terminal) assert(a.zh.includes('全部下车'));
      if (s.name==='西江') assert(a.zh.includes('临江西站') && a.en.includes('Linjiang West'));
      segments++;
    }
  }
}
const tr = {state:'run', d:0, stopIdx:0, path:{stops:[{d:1800}]}};
startMetroDepartureNotice(tr,0);
const cue = pendingSight(tr.pis, metroGuide(city, station('南门')));
const never = () => assert.fail('导览不应抢播或过期补播');
assert.equal(updateSight(cue,tr,7,false,never),cue);
assert.equal(updateSight(cue,tr,15,true,never),cue);
assert.equal(updateSight(cue,tr,31,false,never),null);
assert.equal(updateSight(cue,{...tr, d:1200},15,false,never),null);
assert.equal(updateSight(cue,{...tr, stopIdx:1},15,false,never),null);
assert.equal(updateSight(cue,{...tr, pis:null},15,false,never),null);
assert.equal(updateSight(cue,{...tr, closingService:true},15,false,never),null);
console.log({ stations:M.stations.length, multiple, sights, checked, segments, maxLength });
console.log(approach('西江',10),approach('机场航站楼',10));
