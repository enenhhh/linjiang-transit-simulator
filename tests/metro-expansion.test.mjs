// node tests/metro-expansion.test.mjs [--full] [--all-entrances]
// --full 在一套全网时钟内复核早峰、平峰、晚峰、夜间的到发、双向折返和实际班距。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { MetroOps } from '../src/metro/ops.js';
import { MetroAnnouncer } from '../src/metro/announce.js';
import { MetroAnn } from '../src/metro/drive_audio.js';
import { headwayAt, setupHeadway, METRO_CYCLE_S, METRO_MAX_TRAINS, metroDriveCap, trainsNeeded } from '../src/metro/headway.js';
import { busTransfers } from '../src/bus_announcements.js';
import { metroNet, metroRoute, metroTrackBetween, firstLastAt } from '../src/transit_plan.js';
import { checkTransfers, checkNetworkService } from './metro-line-service.mjs';
import { PY, pinyin } from '../src/metro/render_util.js';

const city = buildCity(), M = city.metro, net = metroNet(city);
const ops = new MetroOps(city,{timeOfDay:8}), LA = ops.layout;
const st = name => M.stations.find(s=>s.name === name);
const names = id => net.lineById.get(id).stations.map(q=>M.stations[q.id].name);
const existing = '王家镇 西环路 西城 青年路 凤凰山 和平路 西门 鼓楼 东门 国贸 东环 市一医院 东城 北环 站北新城 高铁站 市民中心 北城 北门 南门 滨江南 世纪大道 万象城 中央公园 奥体中心 南郊 科教园 学府西 理工大学 学府桥 北城西 文昌路 东环北路 中山路 滨江东 会展中心 新华路 南湖东 南城 南湖 西南新区 科技大道 北城东 东江 世纪东 东港 空港新城 机场 江湾新城 西江 西郊 和平南路 欢乐谷 大剧院 光明桥 科技大桥 东江南岸 东郊 书香花园 枫林花园 丹桂小区 桃园里 碧水家园 江山湾 天元南大道 百合华庭东 创新南路 站前广场西 学府大道 弘毅道 大学城东 锦江里 清风新村 和园苑东 仓储东路 明珠花园'.split(' ');
assert.deepEqual(M.stations.slice(0,76).map(s=>s.name),existing,'旧存档的地铁站 ID 不应变化');
assert(M.stations.every((s,i)=>s.id===i));
assert.equal(M.stations.length,134);
assert.equal(M.stations.filter(s=>s.lines.length>1).length,45);
assert(new Set(M.lines.map(l=>l.color)).size === 13);
assert.deepEqual(M.issues,[]);
assert(LA.checks.ok && LA.checks.walkPairs===LA.checks.walkPairsOk && !LA.checks.closedEntrances);
assert(LA.checks.transferMinDist>=9);
assert.equal(LA.allSwitches().length,26);
assert.equal(ops.trains.filter(t=>t.lineId<10).length,123);
assert(METRO_MAX_TRAINS>=ops.trains.length+4);
assert.equal(LA.checks.platformsChecked,366);
assert.equal(LA.checks.platformsOnStraight,LA.checks.platformsChecked);
assert.equal(M.lines.filter(l=>l.express).length,1);
assert.equal(ops.lines.get(4).LL.vmax*3.6,100);
const additions = [[3,'南湖','香山花园','西南新区'],[4,'东江','安居后路','世纪东'],
  [4,'东港','物流南路','空港新城'],[5,'西郊','稻香南路','和平南路']];
for (const [id,from,newName,to] of additions) {
  const stations=names(id), i=stations.indexOf(from);
  assert.deepEqual(stations.slice(i,i+3),[from,newName,to]);
  for (const engine of [ops,null]) for (const [a,b] of [[from,to],[to,from]]) {
    const route=metroRoute(city,engine,st(a).id,st(b).id);
    assert.deepEqual(route.segments.map(q=>q.lineId),[id]);
    assert.deepEqual(route.segments[0].stations,[st(a).id,st(newName).id,st(b).id]);
  }
}
assert.deepEqual(names(8),'北环 北岗镇 北岗新城 凤凰华庭 科创北 开发区 汽配城 东城 海德小区 滨江北路 东江南岸'.split(' '));
assert.deepEqual(names(9),'玉带 晓风新村 书山西路 医科大学 科教园 王家镇 西城西 金水路 江湾新城 天悦公馆 李庄 物流港 物流园 阳光新村 保税区东 仓储东路'.split(' '));
assert.deepEqual(names(7).slice(-3),['西南新区','南苑北','宝塔路']);
const newTransfers = [['北环',2,8],['东城',1,8],['东江南岸',5,8],['科教园',3,9],['王家镇',1,9],['江湾新城',5,9],['仓储东路',7,9]];
for(const [name,a,b] of newTransfers) {
  const s=st(name);
  assert.deepEqual(s.lines.filter(q=>q<10),[a,b]);
  assert(Math.abs(s.railY[a]-s.railY[b])>=9);
  for (const target of s.lines) {
    const ann = new MetroAnnouncer(null,null,pinyin);
    ann.approaching({next:name,transfers:[target],side:'left'});
    assert(ann.log[0].zh.includes('可换乘'+target+'号线'));
    assert(ann.log[0].en.includes('Transfer to Line '+target+'.'));
    assert(MetroAnn.terminal(name,[target+'号线']).includes('可换乘'+target+'号线'));
  }
}
for (const l of M.lines) {
  const L=net.lineById.get(l.id), ln=ops.lines.get(l.id);
  const d=l.stations.slice(1).map((q,i)=>q.s-l.stations[i].s);
  const grades=l.track.slice(1).map((p,i)=>Math.abs(p.y-l.track[i].y)/(p.s-l.track[i].s));
  assert(l.status==='operating' && l.minRadius>=300);
  assert(Math.max(...grades)<(l.depot || l.express ? .0355 : .0285),l.name);
  assert(Math.min(...d)>700);
  if ([7,8,9].includes(l.id)) assert(Math.max(...d)<2000,l.name);
  if (l.id===4) assert(Math.max(...d)<2230);
  if (l.id===5) assert(Math.max(...d)<2000);
  if(l.id===10) assert.equal(ln.fastCycle,2762.25);
  assert(Math.abs(ops.cycles()[l.id]-METRO_CYCLE_S[l.id])<1);
  assert.deepEqual(ln.LL.switches.map(q=>q.station),[L.stations[0].id,L.stations.at(-1).id]);
  for (const h of [6.5,8,11,18,20,22.8]) {
    const cap=metroDriveCap(h===22.8?'night':'peak');
    assert(trainsNeeded(ops.cycles(),h)<=cap);
    assert.equal(setupHeadway(l.id,h,cap),headwayAt(h,l.id));
    assert.equal(ops.headway(l.id,h),headwayAt(h,l.id));
  }
  for (const dir of [1,-1]) {
    const ids=L.stations.map(s=>s.id); if(dir<0) ids.reverse();
    assert.equal(ln.ref[dir].stopArr.length,ids.length);
    assert.deepEqual(firstLastAt(net,ops,l.id,ids[0],dir),{first:6,last:23,terminal:false});
    assert.equal(firstLastAt(net,ops,l.id,ids.at(-1),dir).terminal,true);
    assert(ops.stationPlatformInfo(ids[0],l.id).every(p=>p.dir===dir && p.toward===M.stations[ids.at(-1)].name && p.psd.length===24));
    for (const a of ['+','-']) for (const b of ['+','-']) {
      const path=LA.tripPath(l.id,dir,a,b);
      assert.deepEqual(path.stops.map(q=>q.stationId),ids);
      assert(path.stops.slice(1).every((p,i)=>p.d>path.stops[i].d));
    }
  }
  if ([8,9].includes(l.id)) {
    const [a,b]=[L.stations[0].id,L.stations.at(-1).id];
    const path=metroTrackBetween(net,l.id,a,b);
    assert(path.length>L.length/6);
    assert.deepEqual(path,metroTrackBetween(net,l.id,b,a).reverse());
  }
}
for(const [a,x,b,l,k] of [
  ['北岗镇','北环','站北新城',8,2],['汽配城','东城','市一医院',8,1],['滨江北路','东江南岸','东郊',8,5],
  ['医科大学','科教园','学府西',9,3],['西城西','王家镇','西环路',9,1],['天悦公馆','江湾新城','西江',9,5],
  ['保税区东','仓储东路','明珠花园',9,7],
]) {
  for(const engine of [ops,null]) for(const dir of [1,-1]) {
    const [left,right]=dir>0?[a,b]:[b,a];
    const r=metroRoute(city,engine,st(left).id,st(right).id);
    assert.deepEqual(r.segments.map(q=>q.type==='transfer'?M.stations[q.station].name:q.lineId),
      dir>0?[l,x,k]:[k,x,l],left+' → '+right);
  }
}
console.log('13 线 134 站；路径、坡度、站序、双向进路、列车、班次、首末班和七处新增换乘通过。');
const everyMouth = process.argv.includes('--all-entrances');
for(const id of [1,3,4,5,7,8,9,11,12,13]) {
  const stops=names(id).map(st);
  const selected=id<8 ? stops.filter(s=>s.id>=76) : stops;
  const {m,p,G,move}=checkTransfers(city,LA,id,selected,stops[1]);
  for(const s of selected) {
    const sl=LA.stations[s.id];
    assert([...s.name].every(c=>PY[c]),s.name);
    assert(sl.entrances.filter(q=>!q.closed).length>=2,s.name);
    assert.equal(sl.waitPoints.filter(q=>q.lineId===id).length,48);
    assert.equal(sl.vertical.filter(q=>q.lineId===id && q.type==='elevator').length,1);
    const feeds=city.stops.filter(q=>q.metro===s.id);
    assert(feeds.some(q=>busTransfers(city,q.id,q.lines[0],8).includes('地铁'+id+'号线')),s.name);
    for (const [idx,entry] of s.entrances.entries()) {
      if (!everyMouth && idx>0 && s.name!=='医科大学' && !(s.name==='北环' && entry.label==='F口')) continue;
      m.ticket=null; m.auto=null; m._left=false; m._blockedT=0; p.x=p.y=p.z=p.v=0;
      const balance=m.balance;
      assert(m.enter(G,s,idx));
      move({kind:'platform',lineId:id,dir:s===stops.at(-1)?-1:1},1);
      assert.equal(m.ticket?.sid,s.id);
      move({kind:'exit',label:entry.label},1);
      assert.equal(m.cur.ent,idx,s.name+entry.label+' 走错出口');
      assert.equal(m.ticket,null);assert.equal(balance-m.balance,2);
      console.log(s.name+'：'+entry.label+' ↔ '+id+' 号线站台，步行、闸机、扣费通过。');
    }
  }
}
if (process.argv.includes('--full')) checkNetworkService(city,LA,M.lines.map(l=>l.id));
