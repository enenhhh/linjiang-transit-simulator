// 只在整合后的城市上运行：线路专项测试之外，还要防止新增线路改变旧站、挤掉白天接驳或挤满 AI 上限。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildCity } from '../src/city.js';
import { metroNet, metroRouteLite } from '../src/transit_plan.js';
import { MetroOps } from '../src/metro/ops.js';
import { headwayAt, trainsNeeded, metroDriveCap } from '../src/metro/headway.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { defaults } from '../src/settings.js';
import { additions, baseCount, serviceCount, expectedDirections, initialDirections, historicalLineTuple } from './coverage-fixture.mjs';
import { lineInService } from '../src/bus_fit.js';
const city = buildCity(), {lines,stops,metro} = city;
const {stations} = metro;
const hash = a => createHash('sha256').update(JSON.stringify(a)).digest('hex');
// 122 线发布版实测：不只比数量，全部旧线双向路段、次序、站台和时刻都应稳定。
assert.equal(hash(lines.slice(0,122).map(historicalLineTuple)),
  '0ea3d0322616b0723af35cbafe10bbaf5efd992bce54c95b325fe054f6ab289c', '旧线路或班距改变');
assert.equal(hash(stops.slice(0,1726).map(t=>[t.id,t.name,t.edge,t.dirSign,t.x,t.z])),
  'caa350c2a38fdf2f37f18d6ce4657d2b30c5202bed7827c4c639e54cce2baf94', '旧站台位置或名称改变');
assert.equal(hash(stations.slice(0,76).map(s=>[s.id,s.name,s.x,s.z])),
  '2abb55ba59d9cb3c12a509a800f6fd3922e24ad1a4e7058a0464035d3c5773ec', '旧地铁站序或位置改变');
assert.deepEqual([lines.length, stations.length, stations.filter(s=>s.lines.length>1).length],[serviceCount,116,31]);
const extra = lines.slice(122, baseCount);
assert.deepEqual(lines.slice(baseCount).map(l=>l.name),additions.map(l=>l.name));
assert(lines.slice(baseCount).every(l=>l.type==='normal' && !l.loop && !l.pilotExpress));
assert.equal(new Set(lines.map(l=>l.id)).size,serviceCount);
assert.deepEqual(['normal','community','night'].map(type=>extra.filter(l=>l.type===type).length),[18,14,8]);
assert.equal(new Set(lines.map(l=>l.name)).size,lines.length);
const sig = new Set();
for (const l of lines) {
  for (const leg of l.legsBack.length ? [l.legs,l.legsBack] : [l.legs]) {
    const key = leg.map(e => e.edge+':'+e.dirSign).join('|');
    if (l.id>=122) assert(!sig.has(key), l.name+' 与其他运营方向完全重合');
    sig.add(key);
  }
}
const net = metroNet(city), ops = new MetroOps(city,{timeOfDay:8});
const cycles=ops.cycles();
assert.equal(net.lines.length,10);
assert(ops.layout.checks.ok);
assert.equal(ops.layout.stations.flatMap(s=>s.entrances).filter(e=>!e.closed).length,503);
assert(ops.trains.length<=trainsNeeded(cycles,8));
assert.equal(ops.trains.filter(t=>t.lineId<10).length,119);
assert(ops.maxTrains>=ops.trains.length+4);
for (const l of net.lines) {
  assert(ops.lines.get(l.id).trains.length>=2);
  for (const h of [5.5,6.5,8,11,18,20,22.8]) {
    assert.equal(ops.headway(l.id,h),headwayAt(h,l.id),h+'点'+l.name+'计划被上限放大');
    assert(trainsNeeded(cycles,h)<=metroDriveCap(h===22.8?'night':'peak'));
  }
}
// 换乘寻路：在九线全网检查每个有向站对，而不是仅验证线路各自连通。
let pairs=0;
for (const a of stations) for(const b of stations) if(a.id!==b.id) {
  const r=metroRouteLite(city,a.id,b.id);
  assert(r?.time>0 && (r.segments[0].from?.sid??r.segments[0].from)===a.id && (r.segments.at(-1).to?.sid??r.segments.at(-1).to)===b.id,a.name+'→'+b.name);
  ++pairs;
}
const traffic = new Traffic(null,city,new SignalSystem(city),{...defaults});
assert.equal(traffic._busPlan.filter(p=>p.line.id<baseCount).length,initialDirections);
assert.equal(traffic._busPlan.length,expectedDirections);
assert.equal(new Set(traffic._busPlan.map(p=>p.line.id+':'+p.rev)).size,expectedDirections);
assert.equal(defaults.maxBuses,36);
const samples=[], missing=[];
for (const h of [6.5,8,11,18,20.5,21.5,22,22.5,23,2]) {
  const available=lines.filter(l=>lineInService(l,h));
  const board = new Set(available.flatMap(l => l.loop ? [...l.stops, ...l.stopsBack] : [...l.stops.slice(0,-1),...l.stopsBack.slice(0,-1)]));
  const feed=stops.filter(t=>t.metro!=null && board.has(t.id));
  const linked=new Set(feed.map(s=>s.metro));
  if(h>=6.5 && h<=23) {
    for(const s of stations.slice(0,102)) if(!linked.has(s.id)) missing.push([h,s.name]);
  }
  if(h===2) assert.equal(available.length,16);
  const sample={h,service:available.length,linked:linked.size,peak:0,capped:0,spawned:0,extra:0};
  for(const s of stations) {
    // 全网每个地铁站各一次独立冷启动，复用已计算的路线几何。真实运营算法仍会执行视距、车辆间距和时段过滤。
    while(traffic.buses.length) traffic._removeBus(traffic.buses.at(-1));
    traffic._tripSeen.clear();
    assert.equal(traffic._opsLive.size,0);
    traffic._ops.clock.value=null; traffic._ops.clock.lastTod=null;
    traffic._dispInit=false; traffic._dispT=0; traffic._busClock=900+s.id*13;
    traffic._dispatchBuses(0,s,h);
    const n=traffic.buses.length;
    assert(n<=defaults.maxBuses);
    assert.equal(new Set(traffic.buses.map(b=>b.opsTrip.key)).size,n);
    assert.equal(new Set(traffic.buses.map(b=>b.fleetId)).size,n);
    // 末班车收车后仍要沿路回场，旧版“当前时刻”判断不适用于进出场。
    for (const b of traffic.buses) {
      assert.equal(b.opsTrip.vehicle.fleetId,b.fleetId);
      assert(lineInService(b.line,b.opsTrip.departure/3600) && Number.isFinite(b.x+b.z));
    }
    sample.peak=Math.max(n,sample.peak);
    sample.capped+=Number(n===defaults.maxBuses);
    sample.spawned+=n;
    sample.extra+=traffic.buses.filter(b=>b.lineId>=122).length;
  }
  assert(sample.extra>0);
  samples.push(sample);
}
console.log(JSON.stringify({pairs,trains:ops.trains.length,cap:ops.maxTrains,samples,missing}));
assert.deepEqual(missing,[], '新增地铁站不能因为新夜班车更近而失去既有白天接驳');
