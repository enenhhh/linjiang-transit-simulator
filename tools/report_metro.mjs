// 从当前可玩数据更新地铁概要、逐站表和线位快照；本脚本不会修改游戏数据。
import { readFileSync, writeFileSync } from 'node:fs';
import { buildCity } from '../src/city.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { setupHeadway, metroDriveCap } from '../src/metro/headway.js';
import { displayBusLines } from '../src/bus_line_order.js';

const city = buildCity(), metro = city.metro, layout = getMetroLayout(city);
const lines = metro.lines.toSorted((a,b)=>a.id-b.id);
const hubs = city.transferHubs ?? city.railHubs ?? [];
const byLine = new Map(lines.map(l=>[l.id,l]));
const r = (n, digits = 1) => Number(n.toFixed(digits));
const km = n => (n / 1000).toFixed(2);
const ends = l => [l.stations[0].s, l.stations.at(-1).s];
const distance = l => ends(l)[1] - ends(l)[0];
const show = id => metro.stations[id].name;
const route = l => [show(l.stations[0].station), show(l.stations.at(-1).station)].join(' ↔ ');
const service = l => l.status === 'operating' ? '已运营' : '未开通';
const entranceOf = (station, e) => {
  const g = layout.stations[station.id].entrances.find(a=>a.label===e.label);
  const points = g?.passage ?? [];
  const len = points.reduce((v,p,i)=> i ? v + Math.hypot(p.x-points[i-1].x, p.z-points[i-1].z) : v, 0);
  return {label:e.label,kind:g?.kind ?? (e.stair?'tower':'kiosk'),x:r(e.x),z:r(e.z),h:r(e.h,3),open:!(g?.closed ?? e.closed),passage:r(len)};
};
const stationBuses = new Map();
for (const stop of city.stops) {
  if (stop.metro == null) continue;
  let ids = stationBuses.get(stop.metro);
  if (!ids) stationBuses.set(stop.metro, ids = new Set());
  for (const id of stop.lines) ids.add(id);
}
const heading = '# 地铁车站一览（自动生成）\n\n由 `node tools/report_metro.mjs` 从当前游戏数据生成。营业里程从首站算起，不含车辆段和折返尾轨；坐标单位米（x 向东、z 向南）。\n';
const totals = [
  '# 临江地铁：当前运营线网（自动生成）',
  '',
  '本表只列模拟器里已经可乘坐、可驾驶的线路。设想中的线路不计入。本表和逐站一览由同一份城市数据生成。',
  '',
  `共 **${lines.length} 条线、${metro.stations.length} 座不同的车站、${metro.stations.filter(s=>s.lines.length>1).length} 座换乘站**；运营里程合计 ${km(lines.reduce((sum,l)=>sum+distance(l),0))} km，开放出入口 ${layout.stations.flatMap(s=>s.entrances).filter(e=>!e.closed).length} 个。`,
  '',
  '10号线为西站机场线，普通车21站、快车6站，详见 [10号线运营说明](METRO_LINE_10.md)。机场两站须经B口出站换乘。',
  '',
  '| 线路 | 状态 | 首末站 | 运营里程 | 车站 | 最长站距 | 早高峰间隔 |',
  '|---|---|---|---:|---:|---:|---:|',
];
const detail = [heading];
for (const l of lines) {
  const [first] = ends(l);
  const longest = Math.max(...l.stations.slice(1).map((q,i)=>q.s-l.stations[i].s));
  totals.push(`| ${l.name} | ${service(l)} | ${route(l)} | ${km(distance(l))} km | ${l.stations.length} | ${km(longest)} km | ${(setupHeadway(l.id,8,metroDriveCap('peak'))/60).toFixed(1)} 分 |`);
  detail.push(`## ${l.name}（${service(l)}）\n\n${l.role}。运营里程 ${km(distance(l))} km，${l.stations.length} 站，${l.yard?.name ?? l.depot?.name ?? '站后折返'}。\n\n| 序 | 车站 | 站型 | 运营里程 | 本线轨面 | 地铁换乘 | 开放出入口 | 接驳公交 |\n|---:|---|---|---:|---:|---|---|---|`);
  for (const [i,q] of l.stations.entries()) {
    const s = metro.stations[q.station], open = layout.stations[s.id].entrances.filter(e=>!e.closed);
    const transfers = s.lines.filter(id=>id!==l.id).map(id=>byLine.get(id).name).join('、') || (s.streetTransfer ? s.streetTransfer.line+'号线（'+s.streetTransfer.label+'出站换乘）':'—');
    const bus = displayBusLines([...(stationBuses.get(s.id) ?? [])].map(id=>city.lines[id]).filter(Boolean)).map(l=>l.name).join('、') || '—';
    detail.push(`| ${i+1} | ${s.name} | ${s.kind==='elevated'?'高架':'地下'} | ${km(q.s-first)} km | ${r(s.railY[l.id])} m | ${transfers} | ${open.map(e=>e.label).join('、') || '—'} | ${bus} |`);
  }
  detail.push('');
}
totals.push('', '以上为首末站间营业里程，不含车辆段和尾轨。4、10 号线最高 100 km/h，其他线路最高 80 km/h。', '', '## 既有换乘站', '');
for (const s of metro.stations.filter(s=>s.lines.length>1)) totals.push(`- ${s.name}：${s.lines.map(id=>byLine.get(id).name).join('、')}`);
if (hubs.length) {
  totals.push('', '## 铁路枢纽的地面接驳', '', '| 铁路站 | 类型 | 地铁接驳 | 推荐出口 | 出口步行至站前 | 公交接驳站 |', '|---|---|---|---|---:|---|');
  for (const h of hubs) totals.push(`| ${h.name} | ${h.role} | ${h.metro}（${h.lines.map(id=>byLine.get(id).name).join('、')}） | ${h.exit} | ${h.walkMetres ? '约 '+h.walkMetres+' m' : '—'} | ${(h.stops ?? [...new Set(h.busIds.map(id=>city.stops[id].name))]).join('、') || '—'} |`);
  totals.push('', '上表是出地铁后步行到铁路站前广场，不是站内换乘。站址、接驳与玩法边界见 [铁路枢纽说明](RAIL_HUBS.md)。');
}
totals.push('', '具体站位、出入口和公交接驳见 [地铁车站一览](METRO_STATIONS.md)。更新命令：`node tools/report_metro.mjs`。', '');
const json = {
  schemaVersion: 2,
  units: {coordinates:'m', bearing:'rad', track:'[x,z,railY,s]'},
  lines: lines.map(l=>({
    id:l.id,name:l.name,color:l.color,status:l.status,role:l.role,length:r(distance(l)),trackLength:r(l.length),minRadius:l.minRadius,
    stations:l.stations.map(q=>({station:q.station,s:r(q.s)})),depot:l.depot,yard:l.yard,portals:l.portals,
    track:l.track.filter((_,i)=>i%4===0 || i===l.track.length-1).map(p=>[r(p.x),r(p.z),r(p.y),r(p.s)]),
  })),
  stations: metro.stations.map(s=>({
    id:s.id,name:s.name,kind:s.kind,x:r(s.x),z:r(s.z),y:r(s.y),h:r(s.h,3),lines:s.lines,railY:s.railY,platform:s.platform,
    entrances:s.entrances.map(e=>entranceOf(s,e)),
    vents:s.vents.map(v=>({x:r(v.x),z:r(v.z)})),
  })),
  switches:layout.allSwitches().map(s=>({id:s.id,station:s.station,s0:r(s.s0),s1:r(s.s1),D:s.D})),
  ...(hubs.length ? {railHubs:hubs.map(h=>({
    id:h.id,name:h.name,role:h.role,metroStation:h.sid,exit:h.exit,walkFromMetro:true,walkMetres:h.walkMetres ?? null,
    forecourt:{x:r(h.x),z:r(h.z)},busStops:h.busIds,
  }))} : {}),
};
for (const [name, data] of Object.entries({
  'METRO_NETWORK.md':totals.join('\n'),
  'METRO_STATIONS.md':detail.join('\n'),
  'metro.json':JSON.stringify(json)+'\n',
})) {
  const url = new URL('../docs/'+name,import.meta.url);
  if(process.argv.includes('--check')) {
    if(readFileSync(url,'utf8')!==data){console.error(name+': 快照过期，请执行 node tools/report_metro.mjs');process.exitCode=1;}
  } else writeFileSync(url,data);
}
