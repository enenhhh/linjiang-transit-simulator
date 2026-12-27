// 铁路枢纽的锚点不是站房中心，而是玩家能走到的站前集合点。
// (a,b) 相对站前广场，+b 朝向城市；站房在 -b 侧。全部位于既有街坊内。
// 在站址、站名、公交及地块生成完毕后落位，不向旧城生成器插入随机数或重排站号。
import { displayBusLines } from './bus_line_order.js';

const SITES = [
  { id: 'lj-central', name: '临江站', role: '普铁总站', en: 'LINJIANG', metro: '北门',
    aliases: ['火车站', '老火车站', '临江火车站', '普铁站'], x: -111, z: -1523, rot: Math.PI / 2,
    w: 126, rear: 76, front: 26, weight: 1.55, stops: ['北门地铁站'], accent: '#ab352b' },
  { id: 'lj-west', name: '临江西站', role: '西部城际枢纽', en: 'LINJIANG WEST', metro: '西江',
    aliases: ['火车西站', '火车站', '铁路西站', '城际站'], x: -6879, z: 697, rot: -Math.PI / 2,
    w: 132, rear: 79, front: 26, weight: 1.45, stops: ['西江地铁站'], accent: '#006666' },
  { id: 'lj-tech', name: '临江开发区站', role: '市域通勤站', en: 'LINJIANG DEVELOPMENT ZONE', metro: '科技大道',
    aliases: ['火车站', '开发区火车站', '通勤站', '市域站'], x: 2856, z: -4705, rot: Math.PI,
    w: 136, rear: 46, front: 25, weight: 1.24, stops: ['科技大道地铁站'], accent: '#155283' },
  { id: 'hsr', name: '高铁站', role: '高速铁路枢纽', en: 'LINJIANG HSR', metro: '高铁站',
    aliases: ['临江高铁站', '高铁站南广场', '火车站'], x: 675, z: -4865, rot: 0,
    existing: true, weight: 1.8, stops: ['高铁站公交枢纽'], accent: '#174783' },
];

export function railPoint(h, a, b) {
  const c = Math.cos(h.rot), s = Math.sin(h.rot);
  return { x: h.x + c * a + s * b, z: h.z - s * a + c * b };
}

// 城市通、地铁站厅和地面指示牌都读这一组接驳信息，不另造同名车站。
export function railHubFor(city, sid) { return (city?.transferHubs || city?.railHubs)?.find(h => h.sid === sid); }
export function railMatches(h, q) {
  return h.name.includes(q) || h.role.includes(q) || h.aliases.some(a => a.includes(q)) || h.id !== 'airport-terminal' && (q === '铁路' || q === '铁路枢纽');
}

// 既有道路网是烘焙数据。不移动道路与出入口，只清除站地内的随机地块。
// 由于三个地块均正交于世界轴，先 AABB 粗筛，再对旋转建筑做分离轴测试。
export function intersectsRailSite(lot, site, pad = 0) {
  const dx = lot.x - site.x, dz = lot.z - site.z;
  if (Math.abs(dx) > site.hw + pad + lot.w + lot.d || Math.abs(dz) > site.hd + pad + lot.w + lot.d) return false;
  const c = Math.cos(lot.rot || 0), s = Math.sin(lot.rot || 0), C = Math.abs(c), S = Math.abs(s);
  const w = site.hw + pad, d = site.hd + pad, a = lot.w / 2, b = lot.d / 2;
  return Math.abs(dx) < w + C * a + S * b && Math.abs(dz) < d + S * a + C * b &&
    Math.abs(dx * c - dz * s) < a + C * w + S * d && Math.abs(dx * s + dz * c) < b + S * w + C * d;
}

function setupPlot(h) {
  const end = (h.front - h.rear) / 2, depth = h.rear + h.front;
  const alongZ = Math.abs(Math.sin(h.rot)) > .5;
  h.site = { ...railPoint(h, 0, end), hw: (alongZ ? depth : h.w) / 2, hd: (alongZ ? h.w : depth) / 2 };
  h.res = [[-h.w / 2, h.w / 2], [-h.rear, h.front]];
  h.kind = 'railHub';
  h.d = depth;
  h.h = h.id === 'lj-central' ? 30 : h.id === 'lj-west' ? 22 : 15;
  // 由同一组尺寸绘制与碰撞。雨棚、悬空标牌和广场铺装均不可生成空气墙。
  h.solids = [];
  const add = (type, a, b, w, d, height) => h.solids.push({ ...railPoint(h, a, b), a, b, rot: h.rot, w, d, h: height, type });
  const hallRear = h.rear - (h.id === 'lj-tech' ? 13 : 30);
  add('hall', 0, -(hallRear + 14) / 2, h.w - 18, hallRear - 14, h.h - 3);
  add('platforms', 0, -(hallRear + h.rear) / 2, h.w - 4, h.rear - hallRear, 7);
  for (const side of [-1, 1]) {
    for (const a of [16, 30, 44]) add('pillar', a * side, -7, .65, .65, 5.6);
    for (const b of [0, 17]) add('garden', (h.w / 2 - 13) * side, b, 10, 5, 1);
    add('bench', 31 * side, 8, 6, 1.2, 1);
  }
}

export function installRailHubs(city) {
  const hubs = city.railHubs = [];
  for (const spec of SITES) {
    const station = city.metro.stations.find(s => s.name === spec.metro);
    if (!station) continue;
    const ent = station.entrances.filter(e => !e.closed).sort((a, b) =>
      Math.hypot(a.x - spec.x, a.z - spec.z) - Math.hypot(b.x - spec.x, b.z - spec.z))[0];
    if (!ent) continue;
    const bus = city.stops.filter(st => st.lines?.length && spec.stops.includes(st.name) && Math.hypot(st.x - spec.x, st.z - spec.z) < 420);
    const hub = { ...spec, sid: station.id, lines: station.lines.slice(), exit: ent.label,
      distance: Math.round(Math.hypot(ent.x - spec.x, ent.z - spec.z)), busIds: bus.map(b => b.id),
      busLines: displayBusLines([...new Set(bus.flatMap(b => b.lines))].map(id => city.lines[id])).map(l => l.name) };
    accessPaths(city, hub, ent);
    hubs.push(hub);
    station.railWeight = spec.weight;
    ent.railName = hub.name;
    for (const stop of bus) stop.railName = hub.name;
    if (!spec.existing) {
      setupPlot(hub);
      city.landmarks.push(hub);
    } else {
      // 旧高铁站将整个 410 × 380 m 地块当作建筑，站前广场与人行道都不可达。
      // 原地标保留作街景禁建区，步行、车辆和相机只碰到站房、站台及七个石墩。
      hub.solids = [
        { x: 600, z: -4990, rot: 0, w: 240, d: 110, h: 34, type: 'hall' },
        { x: 600, z: -5119, rot: 0, w: 384, d: 148, h: 7, type: 'platforms' },
      ];
      for (let i = -3; i <= 3; i++) hub.solids.push({ x: 600 + i * 28, z: -4890, w: 3.2, d: 3.2, h: .6, rot: 0, type: 'bollard' });
      for (let i = -5; i <= 5; i++) hub.solids.push({ x: 600 + i * 240 / 11, z: -4929, w: 1.6, d: 1.6, h: 22, rot: 0, type: 'pillar' });
    }
  }
  const plots = hubs.filter(h => h.site).map(h => h.site);
  // 围墙、门柱与绿化共用一个装饰地块。只撤掉相交的装饰，不改路网或站外楼房。
  if (city.compounds) city.compounds=city.compounds.filter(c=>!plots.some(p=>intersectsRailSite(c,p)));
  city.buildingLots = city.buildingLots.filter(l => !plots.some(p => intersectsRailSite(l, p, 9)));
}

// 公交远侧站台先走到对应的既有斑马线。C 口、B 口开口背向广场，
// 一出站就指向直线终点会把人送回亭内，所以先沿开口外侧绕行。
const ACCESS = {
  'lj-central': { metro: [], bus: {
    366: [[-105,-1595],[-105,-1545]],
    367: [[-67.6,-1621.4],[-70.8,-1598.4],[-104,-1597],[-105,-1545]],
  } },
  'lj-west': { metro: [[-6904,736]], bus: {
    1636: [[-6919,819],[-6905,816],[-6909.5,788],[-6914.5,764],[-6918,747],[-6905,738]],
    1637: [[-6914.5,764],[-6918,747],[-6905,738]],
  } },
  'lj-tech': { metro: [[2898,-4722]], bus: {
    278: [], 279: [[2936,-4768],[2932,-4735],[2901,-4728]],
  } },
  hsr: { metro: [[726,-4746],[720,-4747],[720,-4816]], bus: {
    46: [[1075.5,-4836.9],[1074.5,-4870.5],[949,-4872],[862,-4866]],
    47: [[862,-4866]],
    1083: [[905,-4863],[862,-4866]],
    1084: [[1016,-5082],[985,-5096],[905,-4911],[905,-4863],[862,-4866]],
  } },
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function accessPaths(city, h, ent) {
  const spec = ACCESS[h.id], plaza = { x: h.x, z: h.z };
  const path = (ref, via, start, stopId) => {
    const points = [start, ...via.map(([x,z]) => ({ x,z })), plaza];
    const length = points.slice(1).reduce((v, p, i) => v + dist(points[i], p), 0);
    // 一条接驳路上可能先横过站前大道，再过广场支路。只识别特意画在斑马线两端的途经点。
    const crossings = [];
    if (stopId != null) for (let at = 1; at < points.length - 2; at++) {
      const a = points[at], b = points[at+1];
      const mid = { x:(a.x+b.x)/2, z:(a.z+b.z)/2 };
      const cw = city.crosswalks.find(c => dist(c,mid) < 1);
      if (cw) crossings.push({ node:cw.node, edge:cw.edge, at, cw });
    }
    return { x: ref.x, z: ref.z, points, length, stopId, cw:crossings[0]?.cw ?? null, crossings };
  };
  const mouth = { x: ent.x + Math.sin(ent.h) * 6.7, z: ent.z + Math.cos(ent.h) * 6.7 };
  h.access = [path(ent, spec.metro, mouth, null)];
  h.walkMetres = Math.round(h.access[0].length);
  for (const id of h.busIds) {
    const s = city.stops[id];
    let via = spec.bus[id];
    // 新接驳台按所在道路和位置判定，不依赖新线路的增删顺序或自动站号。
    if (h.id === 'hsr' && Math.abs(s.x - 600) < 18 && Math.abs(s.z + 4718) < 10) {
      via = [[613.5,-4789.6],[616.7,-4803.6],[643,-4834]];
      if (s.x < 600) via.unshift([588,-4784.56],[612,-4784.56]);
    }
    if (via) h.access.push(path(s, via, { x:s.x, z:s.z }, id));
  }
}

// 只替换以枢纽为起点或终点的那段步行。其它路线及原有过街导航不动。
export function railWalkLeg(city, leg, speed) {
  if (leg.type !== 'walk' || leg.crossing) return leg;
  const linked=airportWalkLeg(city,leg,speed);
  if(linked!==leg)return linked;
  for (const hub of city.transferHubs || city.railHubs || []) {
    const reverse = dist(leg.from, hub) < 4;
    if (!reverse && dist(leg.to, hub) > .5) continue;
    const p = reverse ? leg.to : leg.from;
    const link = hub.access.find(a => dist(a, p) < .5 || dist(a.points[0], p) < 3);
    if (!link) continue;
    const railPath = reverse ? link.points.slice().reverse() : link.points;
    const railCrossings = (link.crossings || []).map(({node,edge,at}) => ({
      node,edge,at:reverse ? railPath.length - 2 - at : at,
    })).sort((a,b)=>a.at-b.at);
    return { ...leg, railPath, railExit: !reverse && link.stopId == null, railCrossings, railCrossing:railCrossings[0] ?? null,
      dist: link.length, time: link.length / speed };
  }
  return leg;
}

export function airportWalkLeg(city,leg,speed) {
  if(leg.type!=='walk'||leg.crossing)return leg;
  const air=city.airport?.brtMetroTransfer, sta=air&&city.metro?.stations[air.stationId];
  const portal=sta?.entrances.find(e=>e.label===air.entrance&&!e.closed);
  if(portal)for(const p of air.routes){
    const st=city.stops[p.stopId], mouth=p.points.at(-1);
    const out=dist(leg.from,st)<.75 && (dist(leg.to,portal)<.75||dist(leg.to,mouth)<.75),
      rev=(dist(leg.from,portal)<.75||dist(leg.from,mouth)<.75)&&dist(leg.to,st)<.75;
    if(!out&&!rev)continue;
    const railPath=rev?p.points.slice().reverse():p.points.slice();
    const railCrossings=p.crossings.map(q=>({...q,at:rev?railPath.length-2-q.at:q.at}));
    return {...leg,railPath,railCrossings,railCrossing:railCrossings[0]??null,railExit:rev,
      dist:p.length,time:p.length/speed+p.crossings.length*12};
  }
  return leg;
}
