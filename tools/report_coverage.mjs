import { withoutTerminalLinks } from './terminal_baseline.mjs';
// 独立复算：node tools/report_coverage.mjs [--check] [--map out.png] [--json out.json]
// 坐标均为游戏内米。只比较能上车的方向站台，不读取公交站是否画在地图上。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { MAIN_AREA, PARKS } from '../src/city_plan.js';
import { lineRoadStats } from '../src/city_bus.js';
import { buildCity } from '../src/city.js';
import { serviceHours, lineInService } from '../src/bus_fit.js';
import { busFleetForLine } from '../src/vehicles.js';
import { COVERAGE_BUS_NORTH } from '../src/city_coverage_bus_north.js';
import { COVERAGE_BUS_SOUTH } from '../src/city_coverage_bus_south.js';

const city = buildCity(20261029);
const {lines, stops, metro} = city, N = 162, K = 2133;
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
// 与 1b6d74b 独立构建结果逐项比对。只有路线、班表、双向站序、站位、车型都未变时，才可在新包中切片回放旧网。
// 在旧版对照组中移除后加的反向环行班次，按当时只统计去程（不含闭合接缝）的方式还原配车。
const before = lines.slice(0, N).map(withoutTerminalLinks).map(l => {
  if (!l.loop) return l;
  const legacy = { ...l, legsBack: [], stopsBack: [] };
  return { ...legacy, roadStats: lineRoadStats(city, { ...legacy, loop:false }) };
}), additions = lines.slice(N);
// 1b6d74b 时还未引入铛铛车：游览线先按道路限长选中巴，足够宽时才配双层车。
const oldFleet = l => l.type !== 'tourist' ? busFleetForLine(l) :
  l.roadStats.maxBusLength < 12 ? busFleetForLine({ ...l, type:'normal' }) : ['d11'];
assert.equal(digest(before.map(l=>[l.id,l.name,l.legs,l.legsBack,l.stops,l.stopsBack,l.headway,serviceHours(l),oldFleet(l)])),
  '14526c1e3fdb7252b1ef907f1035133f28f10bf2b7ee02f9847993f07ae249b2', '旧 162 线班表或路径不同，请重新确定对照版本。');
assert.equal(digest(stops.slice(0,K).map(t=>[t.id,t.name,t.edge,t.dirSign,t.x,t.z])),
  '44a355d3354fb1e279825235892a3496396181ce826674ca597ba25bc30de600', '旧站台发生变更');
assert.equal(digest(metro.stations.slice(0,102).map(s=>[s.id,s.name,s.x,s.z,s.lines.filter(id=>id<10)])),
  'f89f5b98e70b1a35bfd6b2bf846eb6eabb99d69ff7dd7cb2f2aa4a6f0e99c7d8', '地铁站位或换乘关系发生变更');
assert.equal(digest(metro.lines.filter(l=>l.id<10).map(l=>[l.id,l.name,l.stations,l.track,l.length])),
  'c897125afeb79ea184e6cf65d8ae06580041f0ac03c4949f129078acb76592f2', '轨道发生变更');
assert.equal(digest(city.nodes.map(n=>[n.id,n.x,n.z])),
  '9671421dab76641500ef891779ffbf1e26d8d64758ae7cee942621fd5bb734bf', '道路节点发生变更');
assert.equal(digest(city.edges.map(e=>[e.id,e.name,e.a,e.b,e.cls,e.lanes,e.length,e.closed,e.removed,e.oneway,e.busForbidden,e.speedLimit,e.busLane,e.laneWidth,e.median,e.gradeSep,e.y0,e.y1])),
  'fb25ec7a6753f6f1053c8000bf8c79802a16188d4de483d860db42a66b3445b9', '路段发生变更');
assert.deepEqual(additions.map(l=>l.name), [...COVERAGE_BUS_NORTH,...COVERAGE_BUS_SOUTH].map(d=>d.name), '默认城市有新增线路未生成');
assert(additions.every(l=>l.type === 'normal' && !l.loop && l.stops.length >= 4 && l.stopsBack.length === l.stops.length));

// 复用原版交通体检的行列原点、间距与排除规则。合并组团只作补充，不能挪进主样本使分母漂移。
const main = [], belt = [], names = new Map(), {minX,minZ,maxX,maxZ} = MAIN_AREA;
for (let x=minX+125; x<maxX; x+=250) for (let z=minZ+125; z<maxZ; z+=250) {
  const d = city.districtOf(x,z);
  if (!d || (d.suburb && !d.main) || city.water.dist(x,z)<0 || PARKS.some(p=>Math.hypot(x-p.x,z-p.z)<p.r)) continue;
  names.set(d.id,d.name);
  (d.suburb ? belt : main).push([x,z,d.id]);
}
assert.equal(digest(main),'a94c1d36f868ac1618c59cfbe0f7327fffb0d8b835336d5a2e0249623664f19b','主城样点不能变化');
assert.equal(main.length,4055); assert.equal(belt.length,386);
const grid = main.concat(belt);
// 南苑新村与南郊镇的部分区域超出主城包络。仅作 162 路走廊案例，不能纳入全城分母。
const south = [];
for (let x=minX+125; x<maxX; x+=250) for (let z=minZ+125; z<11600; z+=250) {
  if (z<maxZ) continue;
  const id=city.districtOf(x,z)?.id;
  if (['ex_nanjiao','ex_south_garden'].includes(id) && city.water.dist(x,z)>=0 && !PARKS.some(p=>Math.hypot(x-p.x,z-p.z)<p.r)) south.push([x,z,id]);
}
assert.equal(south.length,110);
const groups = new Map();
grid.forEach(([, ,d],i)=>{ if (!groups.has(d)) groups.set(d,[]); groups.get(d).push(i); });
const indexed = grid.map((_,i)=>i);
const coreIds = indexed.slice(0,main.length), beltIds = indexed.slice(main.length);
const count = (xs, pred) => xs.reduce((n,x)=>n+Number(pred(x)),0);
const pct = (n,d=main.length) => (n*100/d).toFixed(2);
const pp = (b,a,d=main.length) => (a>=b?'+':'') + pct(a-b,d);
const hourLabel = h => String(Math.floor(h)).padStart(2,'0') + (h%1===0?':00':':30');
const memo = new Map();
function measure(network,h,points=grid) {
  const active = network.filter(l=>lineInService(l,h));
  const ids = [...new Set(active.flatMap(l=>l.loop ? [...l.stops, ...l.stopsBack] : [...l.stops.slice(0,-1), ...l.stopsBack.slice(0,-1)]))].sort((a,b)=>a-b);
  const key = (points===grid?'grid:':'south:') + ids.join(':');
  if (!memo.has(key)) {
    const px = Float64Array.from(ids,id=>stops[id].x), pz = Float64Array.from(ids,id=>stops[id].z);
    const dist = points.map(([x,z])=>{
      let sq = Infinity;
      for (let i=0;i<px.length;i++) {
        const dx=x-px[i], dz=z-pz[i]; sq=Math.min(sq,dx*dx+dz*dz);
      }
      return Math.sqrt(sq);
    });
    memo.set(key,dist);
  }
  const dist = memo.get(key);
  if (points!==grid) return {dist};
  const ordered = dist.slice(0,main.length).sort((a,b)=>a-b);
  return {active:active.length,boardable:ids.length,dist,
    median:Math.round(ordered[(main.length-1)/2]),p90:Math.round(ordered[Math.ceil(main.length*.9)-1])};
}
function compare(b,a,indices) {
  const n = indices.length;
  const range = m => {
    const old = count(indices,i=>b.dist[i]<=m), now = count(indices,i=>a.dist[i]<=m);
    assert(indices.every(i=>a.dist[i]<=b.dist[i]),'出现覆盖回退');
    return {old,now,added:now-old,left:n-now,pctOld:pct(old,n),pctNow:pct(now,n),pp:pp(old,now,n)};
  };
  return {n,near:range(300),standard:range(500)};
}
const views = [5.5,8,12,18,21,22,22.5,23,23.5,2].map(h=>{
  const b=measure(before,h), a=measure(lines,h);
  return {h,label:hourLabel(h),b,a,main:compare(b,a,coreIds),belt:compare(b,a,beltIds),all:compare(b,a,indexed)};
});
const at = h=>views.find(v=>v.h===h);
const morning=at(8), late=at(23);
assert.deepEqual(views.map(v=>[v.main.near.old,v.main.standard.old]),
  [[1459,2455],[2682,3741],[2693,3743],[2682,3741],[2643,3717],[2625,3703],[2308,3444],[2237,3382],[1065,1866],[1065,1866]]);
const districts = [...groups].map(([id,idx])=>({
  id,name:names.get(id),belt:idx[0]>=main.length,
  ...compare(morning.b,morning.a,idx),late:compare(late.b,late.a,idx).standard,
})).sort((a,b)=>b.standard.added-a.standard.added || b.near.added-a.near.added || b.n-a.n);
const byGroup = isBelt => districts.filter(d=>d.belt===isBelt);
const dirCount = xs=>xs.reduce((n,l)=>n+(l.stopsBack.length?2:1),0);
const routeKm = xs=>[...new Set(xs.flatMap(l=>[...l.legs,...l.legsBack].map(e=>e.edge)))].reduce((sum,i)=>sum+city.edges[i].length,0)/1000;
const stats = {old:N,now:lines.length,added:additions.length,platforms:stops.length,
  places:new Set(stops.map(t=>t.name)).size,directions:dirCount(lines),
  normal:lines.filter(l=>l.type==='normal').length,
  oldKm:+routeKm(before).toFixed(2),nowKm:+routeKm(lines).toFixed(2)};
const format = s => s.pctOld+'% → '+s.pctNow+'%';
const numbers = (x,y) => x+' → '+y;
const row = (...parts) => '| '+parts.join(' | ')+' |';
const districtTable = rows=>[
  row('片区','样点','500 米覆盖','新增点','变化（百分点）','300 米覆盖','23:00 · 500 米'),
  '|---|---:|---:|---:|---:|---:|---:|',
  ...rows.map(d=>row(d.name,d.n,format(d.standard),d.standard.added,d.standard.pp,format(d.near),format(d.late))),
];
const s=morning.main.standard, p=morning.main.near;
const corridor=compare(measure(before,8,south),measure(lines,8,south),south.map((_,i)=>i));
const logistic=grid.findIndex(([x,z])=>x===-8575 && z===7175);
const worst=byGroup(false).sort((a,b)=>b.standard.left-a.standard.left).slice(0,3);
const md=[
  '# 临江公交 · 常规线路覆盖复测',
  '',
  '**'+stats.added+' 条新常规线，'+N+' → '+stats.now+' 条公交。** 在同一座城市的 '+main.length+' 个样点中，早上 8 点有 '+s.added+' 个点首次进入可上车站台的 500 米范围。原先 '+(main.length-s.old)+' 个未覆盖点还剩 '+s.left+' 个，减少 '+pct(s.added,main.length-s.old)+'%。',
  '',
  '与上一轮普通线扩容版相比，本版不增加线路编号。9 条普通、社区环线增设对向，运营方向 401 → 410，对向站台新增 50 个（2771 → 2821）。下表以最初的九线版为基准，包含环线补站和 1604 末端接驳的效果，不应将变化全部归给 44 条普通线。',
  '',
  '## 早高峰｜08:00',
  '',
  row('指标','九线首版','本版','变化'),
  '|---|---:|---:|---:|',
  ...[[500,s],[300,p]].map(([m,q])=>row(m+' 米内样点',q.old+'（'+q.pctOld+'%）',q.now+'（'+q.pctNow+'%）',q.pp+' 个百分点')),
  row('最近站台距离中位数',morning.b.median+' 米',morning.a.median+' 米','缩短 '+(morning.b.median-morning.a.median)+' 米'),
  row('最近站台距离第 90 百分位',morning.b.p90+' 米',morning.a.p90+' 米','缩短 '+(morning.b.p90-morning.a.p90)+' 米'),
  row('公交双向行经道路（含高架，按路段去重）',stats.oldKm+' km',stats.nowKm+' km','+'+(stats.nowKm-stats.oldKm).toFixed(2)+' km'),
  '',
  '公交全网共 '+stats.directions+' 个运营方向、'+stats.platforms+' 个方向站台、'+stats.places+' 个不同站名。方向站台包含到达专用站台，但计算覆盖时不计只能下车的站台。新线的首末站、逐站表、班距和建议换乘见 [公交索引](BUS_LINES.md)。',
  '',
  '## 线路实例与剩余空白',
  '',
  '- 在出车页搜索 150 路（霞飞路滨河路口 → 高铁南广场）或 174 路（创业园中 → 机场地铁接驳站）。145、147 路可以在漱石路中段换乘，留意道路两侧不同方向的站台。',
  '- 153 路从物流园公交总站进入园内，经物流园东到阳光新村地铁站。它不是两端间的快线：去程约 3.13 千米、6 站。园区南缘样点（−8575，7175）到可上车站台的直线距离由 '+Math.round(morning.b.dist[logistic])+' 米缩短到 '+Math.round(morning.a.dist[logistic])+' 米。',
  '- 162 路接通南苑新村与南郊新城。另取主城南界外（z ≥ 8700 米）南苑新村、南郊镇的 '+south.length+' 个同网格样点，08:00 的 500 米覆盖由 '+corridor.standard.old+' 点增至 '+corridor.standard.now+' 点（'+format(corridor.standard)+'）。这组样点独立列示，不加入下表的主城样点或外围组团。',
  '- 08:00 的 '+s.left+' 个 500 米空白点中，较集中的有'+worst.map(d=>d.name+' '+d.standard.left+' 个').join('、')+'。23:30 起常规新线收车，通宵覆盖取决于夜班线路。',
  '',
  '## 各时段｜同一组 '+main.length+' 点',
  '',
  row('时刻','在营线路','可上车方向站台','300 米内','变化（百分点）','500 米内','变化（百分点）','新增 500 米点'),
  '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...views.map(v=>row(v.label,numbers(v.b.active,v.a.active),numbers(v.b.boardable,v.a.boardable),format(v.main.near),v.main.near.pp,format(v.main.standard),v.main.standard.pp,v.main.standard.added)),
  '',
  '## 早高峰片区明细',
  '',
  '按 500 米内新增样点从多到少排列。小片区只有几个点，即使比例较高，也不等于服务人数多。',
  '',
  ...districtTable(byGroup(false)),
  '',
  '## 补充：并入主城的八个外围组团',
  '',
  '以下区域仍带郊区标签，未混入主样本。分母固定，旧版与新版各算一次。',
  '',
  row('口径','样点','08:00 · 300 米','08:00 · 500 米','变化（百分点）','23:00 · 500 米'),
  '|---|---:|---:|---:|---:|---:|',
  ...[['主样本','main'],['八个组团','belt'],['合计','all']].map(([name,key])=>row(name,morning[key].n,format(morning[key].near),format(morning[key].standard),morning[key].standard.pp,format(late[key].standard))),
  '',
  ...districtTable(byGroup(true)),
  '',
  '## 如何复测',
  '',
  '- 旧版是提交 1b6d74b（九线首版）。脚本先核对旧 162 线及 2133 个方向站台的指纹，再用相同班表分别计算旧网和新网；另校验九线基准的轨道和站位，以及道路和格点指纹；后开的10号线不计入公交覆盖对比。',
  '- 固定种子 20261029，在主城规划包络内取边长 250 米的网格中心点，剔除无片区点、水面、指定公园范围及郊区标签，等权计数。补充口径另加 8 个并入主城的组团。所有比例与百分点均由未舍入的点数计算。这里行经道路计双向及高架；CITY_PLAN 的审计值仅计去程开放地面道路，不能跨口径相减。',
  '- 只要有一条在营业时段内的线路能从该方向站台继续前行，就计入该站台。非环线去程、回程各排除最后一站，环线保留全部站。共用站台和格点不重复计数。',
  '- 距离为样点到最近可上车站台的平面直线距离，不代表实际步行、人口覆盖、候车时间、上车余位或有合适的直达车。时刻按游戏班表，不计在途末班车。',
  '- 在源码目录执行 node tools/report_coverage.mjs --check 核对本文。加 --json coverage.json 导出明细；安装 Playwright Chromium 后，加 --map coverage.png 生成对比图。',
  '',
].join('\n');
const url=new URL('../docs/BUS_COVERAGE.md',import.meta.url);
if (process.argv.includes('--check')) assert.equal(readFileSync(url,'utf8'),md,'覆盖报告已过期');
else writeFileSync(url,md);
const arg=k=>process.argv.includes(k)?process.argv[process.argv.indexOf(k)+1]:null;
if (arg('--json')) writeFileSync(arg('--json'),JSON.stringify({seed:city.seed,stats,views,districts,grid,corridor}));
if (arg('--map')) {
  const {renderCoverage}=await import('./render_coverage.mjs');
  await renderCoverage(arg('--map'),{stats,grid:main,views,districts:byGroup(false),water:city.water.rivers});
}
console.log(JSON.stringify({stats,morning:morning.main,late:late.main,belt:morning.belt,top:byGroup(false).slice(0,5).map(d=>[d.name,d.standard.added,d.near.added])},null,2));
