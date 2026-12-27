// 用当前游戏线网重建公交线路索引：node tools/report.mjs [--check]
// 在公交和地铁都合入后运行；公交换乘标记取自站台所属地铁站，而不是名称猜测。
import { readFileSync, writeFileSync } from 'node:fs';
import { buildCity } from '../src/city.js';
import { displayBusLines } from '../src/bus_line_order.js';
import { serviceText, lineInService } from '../src/bus_fit.js';
import { hasBusReverse, loopDirection } from '../src/bus_directions.js';
import { busHeadway } from '../src/bus_service.js';
import { TERMINAL_LINKS } from '../src/bus_terminal_hubs.js';

const city = buildCity();
const { stops, metro } = city;
const lines = displayBusLines(city.lines);
const family = { normal:'常规', brt:'快速公交', express:'快线', bridge:'高峰', community:'社区', tourist:'旅游', night:'夜班' };
const stats = [6.5, 8, 11, 18, 20.5, 22, 22.5, 23, 23.5, 2].map(hour => {
  const active = lines.filter(l => lineInService(l,hour));
  const board = new Set(active.flatMap(l => l.loop ? [...l.stops, ...l.stopsBack] : [...l.stops.slice(0,-1), ...l.stopsBack.slice(0,-1)]));
  const live = Array.from(board,id=>stops[id]);
  const linked = new Set(live.map(s => s.metro).filter(id => id != null));
  return '| ' + [String(Math.floor(hour)).padStart(2,'0') + (hour % 1 ? ':30' : ':00'),active.length,
    active.reduce((n,l)=>n+(hasBusReverse(l) ? 2 : 1),0),live.length,linked.size].join(' | ')+' |';
});
const count = lines.reduce((n,l)=>n+(hasBusReverse(l) ? 2 : 1),0);
const hm = seconds => Math.floor(seconds/60) + '分' + (seconds%60 ? seconds%60 + '秒' : '');
const txt = v => String(v ?? '').replaceAll('|','／').replaceAll('\n',' ');
const render = (l,rev) => {
  const seq = rev ? l.stopsBack : l.stops;
  const g = city.routeGeometry(l, rev);
  const names = seq.map(id => stops[id].name);
  const transfer = [...new Set(seq.map(id => stops[id].metro).filter(id => id != null))];
  return { names, km:(g.length/1000).toFixed(2), num:seq.length, transfer,
    interval:lineInService(l,8) ? hm(Math.round(busHeadway(l,8,4,rev)*4)) : '—' };
};
const groups = new Map();
for (const l of lines) {
  if (!groups.has(l.type)) groups.set(l.type, []);
  groups.get(l.type).push({l, a:render(l,false), b:hasBusReverse(l) ? render(l,true) : null});
}
// 共站以同一对站牌为准；同名异址分开列，不能把这个数解释为停车场数。
const sharedHubs = [...city.busTerminalHubs.values()];
const joined = new Set(sharedHubs.flatMap(h => h.lines));
const links = TERMINAL_LINKS.map(([name,rev,anchor,_,added]) => {
  const l=lines.find(l=>l.name===name), stop=stops[added.at(-1)];
  const path=city.routeGeometry(l,!!rev).stopAt;
  const interval=path.at(-1).s-path.find(p=>p.stopId===anchor).s;
  const hub=city.busTerminalHubs.get(stop.terminalHub);
  const other=lines.filter(line=>line!==l && hub.lines.includes(line.id));
  return '| '+[l.name,stops[anchor].name,stop.name+'（'+city.edges[stop.edge].name+'）',
    added.length+' 站，'+Math.round(interval)+' 米',other.map(l=>l.name).join('、')].map(txt).join(' | ')+' |';
});
const data = [
  '# 临江公交线路与逐站表',
  '',
  '由 `node tools/report.mjs` 从与游戏相同的城市数据生成。公交按出车菜单分类，类内按线路号自然排序；对向站台分别统计。',
  '',
  '**' + lines.length + ' 条线路 · ' + count + ' 个运营方向 · ' + stops.length + ' 个方向站台 · ' + new Set(stops.map(s=>s.name)).size + ' 个站名**',
  '',
  '10 路、39 路、社区 3 / 5 / 7 / 9 / 13 / 15 / 21 均双向环行。两侧同名站台分别上车，顺时针为内环、逆时针为外环。游 1、游 2 保留单向观光顺序。社区 7 高峰加班仍投内环，外环按常规班距。',
  '',
  '## 分时服务',
  '',
  '| 时刻 | 营运线路 | 方向数 | 可上车方向站台 | 覆盖地铁站 |',
  '|---|---:|---:|---:|---:|',
  ...stats, '',
  '始发站计入，非环线的到达末站若无其他线路可供上车则不计，站台按方向去重。覆盖地铁站按可上车站台的接驳标记去重，反映站区服务范围，不代表当时地铁也发车。公交末班以时刻表为准，已在途车辆继续完成当趟。地铁站的出入口和接驳线路见 [逐站表](METRO_STATIONS.md)。',
  '',
  '## 共用首末站',
  '',
  sharedHubs.length+' 处首末站由至少两条线路共用，涉及 '+joined.size+' 条线。这里按同一对方向站台统计，不按站名合并。乘车前请看站牌方向，换乘有时要过街。车辆回哪个停车场以运营调度中的车辆详情为准。',
  '',
  '本次 '+new Set(TERMINAL_LINKS.map(row=>row[0])).size+' 条线的 '+links.length+' 个末端延长至共用站。原首末站全部保留为沿途站。里程按驶向新终点时，从原末站到新末站的行车距离计算，两端均有调整的线路分开列出。',
  '',
  '| 线路 | 原首末站 | 新首末站（所在道路） | 该端增加 | 共用首末站的其他线路 |',
  '|---|---|---|---|---|',
  ...links, '',
  '## 线路索引',
  '',
  '里程为完整行车路径长度，不等于道路去重里程。里程、站数和早高峰班距按去程 / 回程列出，班距使用游戏时钟的 08:00 计划值（非实际等候时间）。凌晨结束的夜班线跨日运营。',
];
for (const [type,rows] of groups) {
  data.push('', '### ' + family[type] + ' · ' + rows.length + ' 条', '',
    '| 线路 | 首末站或环线起点 | 定位 | 运营时间 | 里程（km） | 站数 | 08:00 班距 | 接驳地铁站区 |',
    '|---|---|---|---|---:|---:|---|---|');
  for (const {l,a,b} of rows) {
    const pair = k => !b || (k==='interval' && a[k]===b[k]) ? a[k] : a[k]+' / '+b[k];
    const handoff = [...new Set([...a.transfer,...(b?.transfer ?? [])])].map(id => metro.stations[id].name).join('、');
    const ends = a.names[0] + (l.loop ? '（' + loopDirection(l) + (b ? ' / ' + loopDirection(l,true) : ' · 单向') + '）' : ' ↔ ' + a.names.at(-1));
    data.push('| ' + [l.name, ends, l.role || family[type], serviceText(l), pair('km'), pair('num'), pair('interval'), handoff || '—'].map(txt).join(' | ') + ' |');
  }
}
data.push('', '## 各方向停站顺序', '', '环线在末个列出站点后回到同向首站，不中途折返。回程独立列出，不假设与去程完全对称。');
for (const rows of groups.values()) for (const {l,a,b} of rows) {
  data.push('', '### ' + l.name, '', (l.loop?loopDirection(l)+'：':'去程：') + a.names.join(' → ') + (l.loop?' → '+a.names[0]:''));
  if (b) data.push('', (l.loop ? loopDirection(l,true)+'：' : '回程：') + b.names.join(' → ') + (l.loop ? ' → '+b.names[0] : ''));
}
const txtOut = data.join('\n') + '\n', url = new URL('../docs/BUS_LINES.md',import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(url,'utf8') !== txtOut) { console.error('BUS_LINES.md 已过期：请执行 node tools/report.mjs');process.exitCode=1; }
} else writeFileSync(url,txtOut);
console.log('公交索引：' + lines.length + ' 条线路，' + count + ' 个运营方向；' + stops.length + ' 个方向站台。');
