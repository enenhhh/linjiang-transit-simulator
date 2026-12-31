import { busTimetable } from './bus_service.js';
// 末端接驳：只向既有站台延伸，不改站名或坐标，更不把相隔几条街的同名站合并。
// [线路，延长下行末端(1)或上行末端(0)，原末站，新增有向路段（负号为反向），新增停靠站]
// 每个条目同时接入对向首站。N15 的两站在同一路段，不能再拼一条重复路段。
export const TERMINAL_LINKS = [
  ['4路', 1, 151, [-13107,-13106,13105], [377]], // 滨江北路朝阳东路口，与87路共站
  ['12路', 0, 151, [-13107,-13106,13105], [377]],
  ['31路', 0, 339, [-10986,-4957,-4956,-4955,-4954,13348], [316]], // 盛世里
  ['37路', 0, 608, [533,534,535,536], [2118]], // 和平路蓝田路口
  ['40路', 1, 646, [14107], [1770]], // 站前广场西地铁站
  ['城郊2路', 0, 605, [-532,-531], [1284]], // 槐荫里
  ['城郊2路', 1, 1565, [-522,-12025], [89]], // 南郊公交总站
  ['78路', 0, 475, [-12121,-11768,-10553,-13437], [400]], // 南城公交总站，西郊路站区
  ['91路', 0, 366, [266,-13094,-13095], [354]], // 环城路富民巷口，接10路环线
  ['109路', 0, 1465, [8028,9130,8029,991,11059], [807]], // 南环路长安大街口
  ['111路', 1, 1486, [991,11059], [807]],
  ['N5', 0, 1698, [13680,-844,-843,-842], [1613]], // 机场地铁接驳站
  ['116路', 0, 513, [10996,-14963,14962,12953,-12215], [2131,185]], // 南城公交总站，世纪大道站区
  ['120路', 1, 1836, [9739,948,949], [1411]], // 科创北公交总站
  ['129路', 0, 1286, [-5567,-9741,-5566,-9689,10492,13283], [324]], // 南湖路凤鸣中路口
  ['130路', 1, 1134, [683,13471], [1144]], // 物流园公交总站，物流园路站区
  ['N15', 1, 1978, [], [842]], // 物流园公交总站，西环路站区
  ['132路', 1, 2142, [13558], [871]], // 王家镇地铁站
  ['141路', 1, 726, [-938,-11961], [1085]], // 北岗新城公交总站
  ['142路', 0, 396, [12319,36], [398]], // 北城东公交总站北
  ['142路', 1, 1579, [693,-9496,-12290], [714]], // 北环公交总站
  ['146路', 1, 2345, [-10546,-2310,-2309,412], [1840]], // 科技大道仓储路口
  ['155路', 0, 2468, [-13446,-571], [1280]], // 西郊路仓储东路口
  ['160路', 0, 2548, [339,515,516,517,12168], [70]], // 滨江广场
  ['161路', 1, 819, [12769], [1897]], // 南环路和平路口
];

function extend(city, line, reverse, old, links, ids, roadStats) {
  if (!line || line.loop || line.trolley || !ids.length || ids.length > 2) return;
  const {edges, stops} = city;
  const route = reverse ? 'legsBack' : 'legs', opposite = reverse ? 'legs' : 'legsBack';
  const seq = reverse ? 'stopsBack' : 'stops', back = reverse ? 'stops' : 'stopsBack';
  if (line[seq].at(-1) !== old || stops[old]?.pair !== line[back][0]) return;
  const added = links.map(n => ({edge: Math.abs(n), dirSign: Math.sign(n)}));
  const side = [line[route].at(-1), ...added];
  const used = new Set(line[route].map(leg => leg.edge));
  for (let i = 1; i < side.length; i++) {
    const prev = side[i-1], next = side[i], a = edges[prev.edge], b = edges[next.edge];
    if (!a || !b || used.has(b.id) || b.closed || b.gradeSep || b.busForbidden || b.stub ||
        !city.canTraverse(b, 1) || !city.canTraverse(b, -1)) return;
    const n = prev.dirSign > 0 ? a.b : a.a;
    if (n !== (next.dirSign > 0 ? b.a : b.b) || !city.canTurn(n, a, b) || !city.canTurn(n, b, a)) return;
    used.add(b.id);
  }
  let pos = 0, along = stops[old].s;
  const pairs = [];
  for (const id of ids) {
    const here = stops[id], there = stops[here?.pair];
    if (!here || !there || there.pair !== id || here.name !== there.name ||
        here.edge !== there.edge || here.dirSign !== -there.dirSign || here.lines.includes(line.id)) return;
    while (pos < side.length && side[pos].edge !== here.edge) { pos++; along = -1; }
    if (side[pos]?.dirSign !== here.dirSign || here.s <= along) return;
    along = here.s;
    pairs.unshift(there.id);
  }
  if (pos !== side.length - 1) return;
  const updated = {
    ...line, [route]: line[route].concat(added),
    [opposite]: added.slice().reverse().map(g => ({edge:g.edge, dirSign:-g.dirSign})).concat(line[opposite]),
    [seq]: line[seq].concat(ids), [back]: pairs.concat(line[back]),
  };
  const stats = roadStats(city, updated);
  if (stats.uturns > line.roadStats.uturns || stats.maxBusLength !== line.roadStats.maxBusLength) return;
  Object.assign(line, updated, {roadStats:stats});
  for (const id of [...ids, ...pairs]) stops[id].lines.push(line.id);
}

// 只校正新接入且实测泊位相互覆盖的同秒始发。399 站另有 N7，但与 142 路
// 的泊位中心相隔 15.3 米，可以并行；184 站 86、116 路虽分区，实际仅隔 6 米。
// [站牌、调整线路、同泊位优先线路、调整秒数]。不按站名去挪对向或路过的车辆。
const BERTH_CONFLICTS = [
  [376, '4路', '12路', 60],
  [399, '142路', '68路', 60],
  [1143, '130路', '78路', 60],
  [184, '116路', '86路', -60],
  [808, '109路', '111路', 60],
];
function coordinateBerths(named) {
  for (const [stop, moving, fixed, offset] of BERTH_CONFLICTS) {
    const line=named.get(moving), other=named.get(fixed);
    const starts=l=>l?.stops[0]===stop || l?.stopsBack?.[0]===stop;
    if (!starts(line) || !starts(other)) continue;
    line.terminalSlot={stop, offset, occupied:busTimetable(other,other.stops[0]!==stop)};
  }
}

// 用站台对而非字符串作主键；环线以起讫接缝为准，同一线路的两圈只算一条。
export function installTerminalHubs(city, roadStats) {
  if (city.seed === 20261029) {
    const named = new Map(city.lines.map(l => [l.name, l]));
    for (const [name, rev, old, links, ids] of TERMINAL_LINKS)
      extend(city, named.get(name), rev, old, links, ids, roadStats);
    coordinateBerths(named);
  }
  refreshTerminalHubs(city);
}

export function refreshTerminalHubs(city) {
  for (const s of city.stops) if (s.terminalHub != null) delete s.terminalHub;
  const bySite = new Map();
  for (const line of city.lines) {
    for (const seq of [line.stops, line.stopsBack]) {
      if (!seq?.length) continue;
      const st = city.stops[line.loop ? seq[0] : seq.at(-1)];
      const peer = city.stops[st.pair];
      const key = peer?.pair === st.id ? Math.min(st.id, peer.id) : st.id;
      if (!bySite.has(key)) bySite.set(key, new Set());
      bySite.get(key).add(line.id);
    }
  }
  city.busTerminalHubs = new Map();
  for (const [key, members] of bySite) {
    if (members.size < 2) continue;
    const anchor = city.stops[key], peer = city.stops[anchor.pair];
    const sites = peer?.pair === anchor.id ? [anchor, peer] : [anchor];
    city.busTerminalHubs.set(key, {name:anchor.name, sites:sites.map(s => s.id), lines:[...members]});
    for (const st of sites) {
      st.terminal = true;
      st.terminalHub = key;
    }
  }
}

