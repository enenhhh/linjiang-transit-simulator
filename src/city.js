import { sharedRightApproach } from './lane_rules.js';
import { installShortBusExtensions } from './bus_short_extensions.js';
import { completeLocalStops } from './bus_infill.js';
import { improveBrtService } from './brt_service_plan.js';
import { installSkyline } from './skyline.js';
import { skewOpposite } from './signal_geometry.js';
import { CityPlanMismatch } from './startup_checks.js';
import { hasBusReverse } from './bus_directions.js';
// 城市数据与几何辅助（不依赖 three）
// 坐标：x 东，z 南；朝向 h：前向 (sin h, cos h)，右法线 (-dz, dx)
import { BOUNDS, CORE, LANDMARKS, PARKS, CITY_NAME, SKELETON, MAIN_AREA, TROLLEY_LINES } from './city_plan.js';
import { fixNetwork } from './city_netfix.js';
export { TROLLEY_LINES };
import { buildWater, buildRaster, buildNetwork, pointInPoly } from './city_gen.js';
import { BAKED_NET } from './baked/network.js';
import { decodeNetwork } from './baked_net.js';
import { buildZones, styleEdge } from './city_zones.js';
import { buildBusSteps } from './city_bus.js';
import { linkEntranceStops } from './city_district_bus.js';
import { buildMetro } from './city_metro.js';
import { refineEntranceSteps } from './metro/layout.js';
import { installAirport, reserveAirportPlatforms } from './airport.js';
import { installBusHeadquarters } from './bus_headquarters.js';
import { installRailHubs } from './rail_hubs.js';
import { buildLotsSteps } from './city_lots.js';
import { getBusDepots, installTerminalSites } from './bus_depot_layout.js';
import { roadSearch } from './road_search.js';
import { appendMotorways } from './city_motorways.js';
import { appendRoundabouts } from './city_roundabouts.js';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CLASS_DEF = {
  arterial: { lanes: 3, laneWidth: 3.5, median: 2, speedLimit: 60, busLane: true, bikeW: 2.0 },
  secondary: { lanes: 2, laneWidth: 3.25, median: 0.3, speedLimit: 50, busLane: false, bikeW: 1.6 },
  branch: { lanes: 1, laneWidth: 3.0, median: 0.15, speedLimit: 40, busLane: false, bikeW: 1.2 },
  // 扩展等级：封闭道路，无信号、无行人、无站点
  expressway: { lanes: 3, laneWidth: 3.75, median: 3, speedLimit: 80, busLane: false, closed: true, elevated: false },
  highway: { lanes: 4, laneWidth: 3.75, median: 3, speedLimit: 120, busLane: false, closed: true },
};
export const SIDEWALK = 6;

// 各阶段耗时权重（node 实测 ms，用于加载进度条）
export const BUILD_PHASES = [['raster', '地形与水系', 5], ['network', '道路网', 2], ['style', '街区风貌', 3], ['metro', '地铁线网', 25], ['motorways', '高架与匝道', 24], ['roundabouts', '环岛', 1], ['bus', '公交线路与站点', 50], ['metroEnt', '地铁出入口', 26], ['lots', '建筑地块', 120], ['index', '空间索引', 7]];
export function buildCity(seed = 20261029, options={}) {
  const g = buildCitySteps(seed,false,options); let r;
  while (!(r = g.next()).done);
  return r.value;
}
// 分阶段生成：每完成一个阶段 yield 一次阶段名，调用方可在两步之间让浏览器重绘进度条。
/**
 * 修复轮 3（S02）：道路断面分级。以前主干路一律双向 6 车道限速 60、次干路一律双向 4 车道限速 50，全城一个样。
 * 现在按“整条路”（同名同等级）分档，一条路从头到尾断面一致，只在桥上保持原来的桥面宽度：
 *   主干路 I 级   环路（二环 / 东西南北环），全长 ≥ 9 km：单向 4 车道，限速 70
 *   主干路 II 级  其余主干路（含 BRT 走廊）：单向 3 车道，限速 60（不变）
 *   主干路 III 级 全长 < 3 km 的短主干路（不含 BRT 走廊）：单向 2 车道，限速 50，中央分隔带 1 m
 *   次干路 I 级   全长 ≥ 1.5 km，或两头都接到主干路：单向 2 车道，限速 50（不变）
 *   次干路 II 级  其余：单向 2 车道，限速 40，中间只画双黄线，非机动车道 1.2 m
 * 车道宽度不变（公交选车看的是车道数和车道宽，线路配车不受影响）。e.sect 记档位：'A1' 'A2' 'A3' 'S1' 'S2'。
 */
/**
 * 修复轮 3（S04、S05）：快速路 / 高速“残段”。
 * 在封闭道路（主线 + 匝道）的有向图上，从“地面能上来的入口”正向搜、从“能下到地面的出口”反向搜，
 * 两头都通的才算能用。剩下的就是残段：城市边缘最后一个出入口以外的主线尾巴（开进去是断头路），
 * 以及只通向这些尾巴的枢纽匝道。残段标 e.stub = true：canTurn 不再允许从正常路段拐进去，
 * 所以社会车辆、导航和公交寻路都不会进；路面还在（表示这条路继续通往城外），玩家硬开进去也只是到头。
 */
export function markMotorwayStubs(city) {
  const { edges, nodes } = city;
  const key = (e, d) => e.id * 2 + (d > 0 ? 1 : 0), head = (e, d) => d > 0 ? e.b : e.a, tail = (e, d) => d > 0 ? e.a : e.b;
  const ok = (e, d) => !e.removed && (!e.oneway || e.oneway === d);
  const closed = edges.filter(e => e.closed && !e.removed);
  const succ = new Map(), pred = new Map(), src = [], sink = [];
  const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  for (const e of closed) for (const d of [1, -1]) {
    if (!ok(e, d)) continue;
    const k = key(e, d), h = head(e, d), t = tail(e, d);
    if (nodes[t].edges.some(id => !edges[id].closed)) src.push(k);
    if (nodes[h].edges.some(id => !edges[id].closed)) sink.push(k);
    for (const id of nodes[h].edges) {
      const f = edges[id]; if (!f.closed || f.removed || f.id === e.id) continue;
      for (const d2 of [1, -1]) {
        if (tail(f, d2) !== h || !ok(f, d2)) continue;
        if (e.allowedOutEdges && !e.allowedOutEdges.includes(f.id)) continue;
        if (f.allowedInEdges && !f.allowedInEdges.includes(e.id)) continue;
        push(succ, k, key(f, d2)); push(pred, key(f, d2), k);
      }
    }
  }
  const reach = (start, adj) => { const seen = new Set(start), st = start.slice(); while (st.length) { const u = st.pop(); for (const v of adj.get(u) || []) if (!seen.has(v)) { seen.add(v); st.push(v); } } return seen; };
  const F = reach(src, succ), B = reach(sink, pred);
  const stats = { edges: 0, m: 0, mainM: 0, rampM: 0, noExitDirections: 0 };
  for (const e of closed) {
    const dirs = [1, -1].filter(d => ok(e, d));
    // 不能只给整条双向道路打残段标记：沿江东西枢纽最后一段主线只有
    // 进城方向能离开。保留双向桥面和合法汇入，不把另一幅车道变成逆行匝道。
    // 只检查「有出口」：城外驶来、能回到地面的来车仍可生成和通行。
    let noExit = 0;
    for (const d of dirs) if (!B.has(key(e, d))) {
      noExit |= d > 0 ? 1 : 2;
      stats.noExitDirections++;
    }
    if (noExit) e.noExitMask = noExit;
    else if (e.noExitMask) delete e.noExitMask;
    if (!dirs.length || dirs.some(d => F.has(key(e, d)) && B.has(key(e, d)))) continue;
    e.stub = true; stats.edges++; stats.m += e.length; if (e.ramp) stats.rampM += e.length; else stats.mainM += e.length;
  }
  for (const k of ['m', 'mainM', 'rampM']) stats[k] = Math.round(stats[k]);
  return stats;
}

/**
 * 修复轮 3（S06）：限高。地面道路从高架 / 立交桥面下面穿过的地方，按“桥面标高 − 路面标高 − 梁高 1.6 m”算净空，
 * 向下取到 0.5 m 一档作为限高（e.heightLimit，米）；净空 5 m 以上的不设限高。
 * 公交寻路、选车都读这个值：双层车（车高 4.2 m）和无轨电车（要给集电杆和架空线留高度）不走限高低于 4.5 m 的路段。
 */
export const DECK_DEPTH = 1.6, HEIGHT_LIMIT_FREE = 5;
export function markHeightLimits(city) {
  const { edges, nodes } = city;
  const cross = (a, b, c, d) => {
    const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z, den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return null;
    const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den, u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
  };
  const stats = { underpasses: 0, limited: 0, min: null, byLimit: {} };
  for (const G of edges) {
    if (!G.gradeSep || G.removed) continue;
    const A = nodes[G.a], B = nodes[G.b];
    for (const o of city.edgesNear((A.x + B.x) / 2, (A.z + B.z) / 2, G.length / 2 + 30)) {
      const e = typeof o === 'number' ? edges[o] : o;
      if (!e || e.id === G.id || e.removed || e.a === G.a || e.a === G.b || e.b === G.a || e.b === G.b) continue;
      const x = cross(A, B, nodes[e.a], nodes[e.b]); if (!x) continue;
      const gap = city.edgeHeight(G, x[0]) - city.edgeHeight(e, x[1]); if (gap < 1) continue;   // 自己在上面，或同层
      if (!e.underDeck) { e.underDeck = true; stats.underpasses++; }
      const net = gap - DECK_DEPTH; if (net >= HEIGHT_LIMIT_FREE) continue;
      const lim = Math.max(2, Math.floor(net * 2 + 1e-6) / 2);
      if (e.heightLimit == null) stats.limited++;
      e.heightLimit = Math.min(e.heightLimit ?? Infinity, lim);
    }
  }
  for (const e of edges) if (e.heightLimit != null) { stats.byLimit[e.heightLimit] = (stats.byLimit[e.heightLimit] || 0) + 1; stats.min = stats.min == null ? e.heightLimit : Math.min(stats.min, e.heightLimit); }
  return stats;
}

// BRT 走廊经过的短主干路：BRT 专用道要求单向至少 3 车道（lane_rules.js），这几条不降到 2 车道。
// 分级在公交线网之前做（站台位置要按最终断面算），所以这里只能写路名；tests/round3.test.mjs 会检查“BRT 路段没有少于 3 车道的”。
const BRT_SHORT_ROADS = new Set(['光明路', '李庄路', '世纪东路', '北岗路', '西郊大桥路', '西郊南路']);
export function applyRoadSections(nodes, edges) {
  const roads = new Map();
  for (const e of edges) {
    if (e.closed || e.legacyClosedClass || (e.cls !== 'arterial' && e.cls !== 'secondary')) continue;
    const k = e.cls + '|' + e.name; let r = roads.get(k);
    if (!r) roads.set(k, r = { cls: e.cls, name: e.name, len: 0, edges: [], nodes: new Map() });
    r.len += e.length; r.edges.push(e);
    r.nodes.set(e.a, (r.nodes.get(e.a) || 0) + 1); r.nodes.set(e.b, (r.nodes.get(e.b) || 0) + 1);
  }
  const artNodes = new Set(); for (const e of edges) if (e.cls === 'arterial' && !e.closed) { artNodes.add(e.a); artNodes.add(e.b); }
  const stats = { A1: 0, A2: 0, A3: 0, S1: 0, S2: 0 };
  for (const r of roads.values()) {
    let sect;
    if (r.cls === 'arterial') {
      const brt = BRT_SHORT_ROADS.has(r.name);
      sect = /环路$/.test(r.name) && r.len >= 9000 ? 'A1' : r.len < 3000 && !brt ? 'A3' : 'A2';
    } else {
      let touch = 0; for (const n of r.nodes.keys()) if (artNodes.has(n)) touch++;
      sect = r.len >= 1500 || touch >= 2 ? 'S1' : 'S2';
    }
    for (const e of r.edges) {
      e.sect = sect; stats[sect] += e.length;
      if (sect === 'A1') { e.speedLimit = 70; if (!e.bridge) e.lanes = 4; }
      else if (sect === 'A3') { e.speedLimit = 50; if (!e.bridge) { e.lanes = 2; e.median = 1; } }
      else if (sect === 'S2') { e.speedLimit = 40; e.median = 0.15; e.bikeW = Math.min(e.bikeW || 0, 1.2); }
    }
  }
  for (const k in stats) stats[k] = Math.round(stats[k]);
  return stats;
}

export function* buildCitySteps(seed = 20261029, detailed = false, options = {}) {
  const { plan, record } = options;
  if (record) record.seed = seed;
  if (plan?.seed === seed && !(typeof process !== 'undefined' && process.env?.BUSSIM_NO_BAKE)) {
    try { return yield* generateCity(seed, detailed, plan, null, options.skipShortBusExtensions); }
    catch (error) {
      if (!(error instanceof CityPlanMismatch)) throw error;
      console.warn('选址数据校验不符，使用完整建城流程：' + error.message);
    }
  }
  return yield* generateCity(seed, detailed, null, record, options.skipShortBusExtensions);
}

function* generateCity(seed, detailed, plan, record, skipShortBusExtensions=false) {
  // 默认仍只返回十个整阶段名称。网页入口另取大工序中的实际批次进度。
  function* substeps(key, iterator) {
    for (const [part, title] of iterator) if (detailed) yield { key, part, title };
  }
  const rnd = mulberry32(seed);
  const PT = {}; let _pt = Date.now(); const ph = (k) => { const n = Date.now(); PT[k] = n - _pt; _pt = n; };
  const water = buildWater();
  const raster = buildRaster(water);
  ph('raster'); yield 'raster';
  // 固定种子的路网已烘焙（tools/bake_network.mjs）；种子不同或设置 BUSSIM_NO_BAKE 时现场生成（约 40 s）
  const noBake = typeof process !== 'undefined' && process.env && process.env.BUSSIM_NO_BAKE;
  const baked = !noBake && BAKED_NET && BAKED_NET.seed === seed;
  const net = baked ? decodeNetwork(JSON.parse(BAKED_NET.data)) : buildNetwork(mulberry32(seed ^ 0x5bd1e995), water, raster);
  // 修复轮 1：路网规划修正（打通宽路孤岛、路名去重），见 city_netfix.js
  const netFix = fixNetwork(net);
  ph('network'); yield 'network';
  const nodes = net.nodes.map((n, i) => ({ id: i, x: n.x, z: n.z, y: 0, grade: 0, signal: false, edges: [], ch: raster.ch(n.x, n.z), outer: false, noSignal: false }));
  const edges = [];
  for (const o of net.edges) {
    // Preserve the old planar graph/IDs as surface distributor roads for the legacy buses.
    // The controlled-access copy uses independent elevated nodes and is excluded from bus routing.
    const legacyClosedClass = CLASS_DEF[o.cls].closed ? o.cls : null;
    const cls = legacyClosedClass ? 'secondary' : o.cls;
    const d = CLASS_DEF[cls];
    const A = nodes[o.a], B = nodes[o.b];
    const dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz);
    const e = { id: edges.length, a: o.a, b: o.b, cls, legacyClosedClass, legacyName: legacyClosedClass ? o.name : null, y0: 0, y1: 0, grade: 0, gradeSep: false, oneway: 0, ramp: false, lanes: d.lanes, laneWidth: d.laneWidth, median: d.median,
      speedLimit: d.speedLimit, busLane: d.busLane, bikeW: d.bikeW || 0, name: legacyClosedClass ? o.name + '辅路' : o.name, length: L, length3D: L, dir: { x: dx / L, z: dz / L },
      rough: false, parking: false, removed: false, closed: !!d.closed, elevated: false, kind: o.kind };
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    let ch = raster.ch(mx, mz); if (ch === 'W') ch = raster.ch(A.x, A.z) !== 'W' ? raster.ch(A.x, A.z) : raster.ch(B.x, B.z);
    styleEdge(e, { ch, bridgeName: o.bridge && o.bridge.name, bridgeType: o.bridge && o.bridge.type, coarse: o.kind === 'skel', boulevard: o.distBoulevard && o.main, skelBoulevard: o.boulevard }, rnd);
    if (o.style === 'old' && !o.bridge) e.style = 'old';
    // 出城路/中环辅路落在主城片区内的路段按城市道路处理（人行道、信号灯、公交可达）
    const dU = raster.district(mx, mz), urbanHere = !!dU && !dU.none && (!dU.suburb || dU.main);
    e.outer = (!!o.outer && !urbanHere) || ch === 'X';
    // 主城范围内穿越绿楔/车辆段等非片区用地的骨架路：保持郊野断面，但公交按城市道路通行（不加郊野惩罚）
    e.urbanLink = e.outer && o.kind === 'skel' && mx > MAIN_AREA.minX && mx < MAIN_AREA.maxX && mz > MAIN_AREA.minZ && mz < MAIN_AREA.maxZ;
    if (o.rough) e.rough = true;
    if (e.outer && !e.closed && !e.bridge) { e.sw = 0; e.style = 'rural'; e.parking = false; }
    if (e.closed) { e.sw = 0; e.parking = false; }
    if (legacyClosedClass) { e.busLane=false; e.bikeW=1.6; e.sw=0; e.speedLimit=50; e.parking=false; e.style='modern'; }
    if (e.bridge && e.outer) e.style = 'bridge';
    edges.push(e);
  }
  const sections = applyRoadSections(nodes, edges);
  for (const e of edges) { nodes[e.a].edges.push(e.id); nodes[e.b].edges.push(e.id); }
  for (const n of nodes) {
    n.outer = n.edges.every(id => edges[id].outer);
    if (n.edges.some(id => edges[id].closed)) n.noSignal = true;
  }

  // ---- 信号灯 ----
  {
    const cands = [];
    for (const n of nodes) {
      const cls = n.edges.map(id => edges[id].cls);
      const art = cls.filter(c => c === 'arterial').length, sec = cls.filter(c => c === 'secondary').length;
      n.signal = false;
      if (n.noSignal || n.outer || cls.some(c => CLASS_DEF[c].closed) || n.edges.length < 3 || !(art >= 1 || sec >= 2)) continue;
      if (n.edges.some(id => edges[id].bridge)) continue;
      const hasBranch = cls.includes('branch');
      // 修复轮 1（S03）：两条主干路相交的四岔以上路口算“大路口”，间距放宽到 150 m（以前一律 260 m，
      // 结果 226 个主干路十字路口没有信号灯，全靠让行）。
      const wide = n.edges.length - cls.filter(c => c === 'branch').length;
      const major = art >= 2 && wide >= 4 || (art >= 3 && n.edges.length >= 4);
      cands.push({ n, hasBranch, major, score: (major ? 40 : 0) + art * 10 + sec * 3 + n.edges.length - (hasBranch ? 8 : 0) });
    }
    cands.sort((p, q) => q.score - p.score || p.n.id - q.n.id);
    const G = new Map(), C = 300, K = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
    for (const c of cands) {
      let dmin = Infinity;
      const gx = Math.floor(c.n.x / C), gz = Math.floor(c.n.z / C);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of G.get((gx + a) * 100003 + gz + b) || []) dmin = Math.min(dmin, Math.hypot(p.x - c.n.x, p.z - c.n.z));
      if (dmin < (c.major ? 150 : 260)) continue;
      if (c.hasBranch && !c.major && dmin < 300) continue;
      c.n.signal = true; const k = K(c.n.x, c.n.z); if (!G.has(k)) G.set(k, []); G.get(k).push(c.n);
    }
    // 和平桥接滨江北路、滨江南路的两端都是同层双向六车道十字口，不是桥上交叉。
    // 两端成对控制，避免桥头相互倒灌；只在这一对实测路口追加，不挤掉附近已布设的灯。
    const bridge = edges.find(e => e.bridge?.name === '和平桥' && e.name === '和平路');
    if (bridge) {
      const heads = [nodes[bridge.a], nodes[bridge.b]];
      if (heads.every(n => !n.noSignal && !n.outer && !n.grade && n.edges.length === 4 &&
          n.edges.every(id => {
            const e = edges[id];
            return e.cls === 'arterial' && e.lanes >= 3 && !e.closed && !e.gradeSep && !e.ramp;
          }))) {
        for (const n of heads) { n.signal = true; n.bridgeHeadSignal = true; }
      }
    }
  }

  const ZALL = buildZones(raster);
  const city = { seed, name: CITY_NAME, nodes, edges, stops: [], lines: [], zones: ZALL.map(z => ({ x: z.x, z: z.z, r: z.r, type: z.type, sub: z.sub || null, ch: z.ch || null })), named: {},
    buildingLots: [], crosswalks: [], parks: PARKS.map(p => ({ x: p.x, z: p.z, r: p.r, lake: !!p.lake, name: p.name })), sidewalk: SIDEWALK, landmarks: LANDMARKS.map(l => ({ ...l })),
    water, river: null, districtAt: raster.ch, districtOf: raster.district,
    bounds: { ...BOUNDS }, core: { ...CORE } };
  city._zoneDefs = ZALL;

  const radCache=installRoadGeometry(city);
  // 交通用：按 400m 网格索引路段，取附近路段 / 附近节点
  const LMR = [];
  const registerLandmarks = list => { for (const l of list) if (l.res) LMR.push({ l, c: Math.cos(l.rot || 0), s: Math.sin(l.rot || 0) }); };
  registerLandmarks(city.landmarks);
  const refreshSpatial = () => {
    const C = 400, EG = new Map(), NG = new Map(), K = (i, j) => i * 100003 + j;
    for (const e of edges) { const A=nodes[e.a],B=nodes[e.b];for(let i=Math.floor(Math.min(A.x,B.x)/C);i<=Math.floor(Math.max(A.x,B.x)/C);i++)for(let j=Math.floor(Math.min(A.z,B.z)/C);j<=Math.floor(Math.max(A.z,B.z)/C);j++){const k=K(i,j);if(!EG.has(k))EG.set(k,[]);EG.get(k).push(e);} }
    for (const n of nodes) { const k = K(Math.floor(n.x / C), Math.floor(n.z / C)); if (!NG.has(k)) NG.set(k, []); NG.get(k).push(n.id); }
    // 节点只属于一个格子；跨格路段用查询序号去重，按第一次命中的顺序返回独立数组。
    const seen = new Uint32Array(edges.length);
    let stamp = 0;
    const near = (G, x, z, r) => {
      const out = [], i0 = Math.floor((x - r) / C), i1 = Math.floor((x + r) / C);
      const j0 = Math.floor((z - r) / C), j1 = Math.floor((z + r) / C);
      if (++stamp > 0xffffffff) { seen.fill(0); stamp = 1; }
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const list = G.get(K(i, j));
        if (!list) continue;
        if (G === NG) { out.push(...list); continue; }
        for (const e of list) if (seen[e.id] !== stamp) { seen[e.id] = stamp; out.push(e); }
      }
      return out;
    };
    city.edgesNear = (x, z, r) => near(EG, x, z, r);
    city.nodesNear = (x, z, r) => near(NG, x, z, r);
    // 到最近车行道边缘的距离（负值 = 在车行道内）
    city.carriageDist = (x, z, skipEdge = -1) => {
      let m = Infinity;
      for (const e of near(EG, x, z, 420)) {
        if (e.id === skipEdge) continue;
        const A = nodes[e.a], B = nodes[e.b], dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
        const d = Math.hypot(x - A.x - dx * t, z - A.z - dz * t) - city.edgeHalfWidth(e);
        if (d < m) m = d;
      }
      return m;
    };
    city.inLandmark = (x, z, pad = 0) => LMR.some(({ l, c, s }) => { const dx = x - l.x, dz = z - l.z; if (Math.abs(dx) > 320 || Math.abs(dz) > 320) return false; const a = dx * c - dz * s, b = dx * s + dz * c; return a > l.res[0][0] - pad && a < l.res[0][1] + pad && b > l.res[1][0] - pad && b < l.res[1][1] + pad; });
  };
  refreshSpatial();
  ph('style'); yield 'style';
  city.metro = buildMetro(city, water, raster, !!plan?.metro); ph('metro'); yield 'metro';
  for (const n of nodes) n.surfaceRadius=city.nodeRadius(n);
  appendMotorways(city, CLASS_DEF); city.motorwayStubs = markMotorwayStubs(city); city.heightLimits = markHeightLimits(city); radCache.clear(); refreshSpatial(); ph('motorways'); yield 'motorways';
  // Fit the surface upgrades to the finished elevated system: preserve its IDs,
  // ramp attachment selections and measured clearances.
  appendRoundabouts(city); radCache.clear(); refreshSpatial(); ph('roundabouts'); yield 'roundabouts';
  yield* substeps('bus', buildBusSteps(city, rnd, city.metro, plan?.routes, record));
  reserveAirportPlatforms(city);
  // 光明大道西行进二环路前要从外侧公交道跨两道左转。在原路段上退站，
  // 保留原站号、线路停靠顺序及对侧站；先于出入口、建筑及运行轨迹生成。
  const bay = city.stops[39], bayEdge = bay && edges[bay.edge];
  if (bay?.name === '光明大道二环路口' && bay.dirSign === -1 && bayEdge.a === 90 &&
      bayEdge.name === '光明大道' && bayEdge.lanes === 3 && bay.pair === 38) {
    const s = city.usableLength(bayEdge) - 34;
    if (s >= 26 && s < bay.s) {
      const d = (s - bay.s) * bay.dirSign;
      bay.s = s;
      bay.x += bayEdge.dir.x * d;
      bay.z += bayEdge.dir.z * d;
    }
  }
  city.netFix = netFix; city.roadSections = sections;
  // buildBus 在寻路前写入 trolley，并同步完成道路准入；架空线网随后直接沿新线路铺设。
  ph('bus'); yield 'bus';
  yield* substeps('metroEnt', refineEntranceSteps(city, plan?.metro, record)); linkEntranceStops(city); ph('metroEnt'); yield 'metroEnt';   // 出入口选址修正（需在公交站台之后、地块之前）
  {
    const G = new Map(), C = 50;
    for (const S of city.metro.stations) for (const e of [...S.entrances, ...S.vents]) { const k = Math.floor(e.x / C) * 100003 + Math.floor(e.z / C); if (!G.has(k)) G.set(k, []); G.get(k).push(e); }
    city.nearMetroEnt = (x, z, r) => { const gx = Math.floor(x / C), gz = Math.floor(z / C); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const e of G.get((gx + a) * 100003 + gz + b) || []) if (Math.hypot(e.x - x, e.z - z) < r + 6) return true; return false; };
  }
  city.routeGeometry = (line, reverse = false) => routeGeometry(city, typeof line === 'number' ? city.lines[line] : line, reverse);
  city.localStopChanges = completeLocalStops(city);
  city.brtServiceChanges = improveBrtService(city);
  city.shortBusExtensions = skipShortBusExtensions ? [] : installShortBusExtensions(city);
  buildCrosswalks(city);
  if (detailed) yield { key: 'lots', part: 0, title: '公交场站与车位' };
  city.busDepots = getBusDepots(city, plan?.depots);
  if (record) record.depots = city.busDepots.map(q =>
    [q.id, q.gate.edge, q.gate.name, q.gate.dirSign, q.gate.s, q.gateZ, q.extraCols, q.extraRows, q.score]);
  yield* substeps('lots', buildLotsSteps(city, rnd, plan?.lots, record)); ph('lots'); yield 'lots';
  {
    // 地块保留区按圆形近似：个别大地块的角会压到出入口亭（亭局部 a∈[-5.4,5.0]、b∈±2.75，外扩 0.6 m），剔除这些地块
    const K = city.metro.stations.flatMap(S => S.entrances.filter(e => !e.stair).map(e => ({ e, fx: Math.sin(e.h), fz: Math.cos(e.h) })));
    const KG = new Map(); for (const k of K) { const key = Math.floor(k.e.x / 100) * 100003 + Math.floor(k.e.z / 100); if (!KG.has(key)) KG.set(key, []); KG.get(key).push(k); }
    const hit = (l) => {
      if (l.inCompound) return false;
      const gx = Math.floor(l.x / 100), gz = Math.floor(l.z / 100), cand = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = KG.get((gx + a) * 100003 + gz + b); if (q) cand.push(...q); }
      if (!cand.length) return false;
      const c = Math.cos(l.rot), s = Math.sin(l.rot);
      for (const { e, fx, fz } of cand) {
        if (Math.abs(l.x - e.x) > 70 || Math.abs(l.z - e.z) > 70) continue;
        for (let a = -6.0; a <= 5.61; a += 0.8) for (let b = -3.35; b <= 3.36; b += 0.67) {
          const x = e.x + fx * a - fz * b, z = e.z + fz * a + fx * b, dx = x - l.x, dz = z - l.z, u = dx * c - dz * s, v = dx * s + dz * c;
          if (Math.abs(u) < l.w / 2 && Math.abs(v) < l.d / 2) return true;
        }
      }
      return false;
    };
    const keepLots = city.buildingLots.filter(l => !hit(l));
    if (keepLots.length !== city.buildingLots.length) { city.buildingLots.length = 0; city.buildingLots.push(...keepLots); }
  }
  installRailHubs(city);
  installAirport(city);
  registerLandmarks(city.railHubs);
  const busHQ = installBusHeadquarters(city);
  if (busHQ) registerLandmarks([busHQ]);
  installTerminalSites(city);
  installSkyline(city);
  buildIndex(city); city.finalizeRoadGeometry(); ph('index'); yield 'index';
  city.buildTimes = PT;
  // All topology, including elevated roads and roundabouts, is now complete.
  return city;
}

export function installRoadGeometry(city) {
  const {edges,nodes}=city;
  // ---- 几何辅助 ----
  const E = (e) => (typeof e === 'number' ? edges[e] : e);
  const N = (n) => (typeof n === 'number' ? nodes[n] : n);
  const edgeHalfWidth = (e) => { e = E(e); return e.oneway ? e.lanes * e.laneWidth / 2 : e.median / 2 + e.lanes * e.laneWidth + (e.bikeW || 0); };
  const edgeHeight = (e, t) => { e=E(e); return (e.y0 ?? nodes[e.a].y ?? 0) + ((e.y1 ?? nodes[e.b].y ?? 0)-(e.y0 ?? nodes[e.a].y ?? 0))*Math.max(0,Math.min(1,t)); };
  const sampleEdge = (e,t) => { e=E(e);t=Math.max(0,Math.min(1,t));const a=nodes[e.a],b=nodes[e.b];return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,y:edgeHeight(e,t),h:Math.atan2(e.dir.x,e.dir.z),pitch:Math.atan2((b.y||0)-(a.y||0),e.length),grade:e.grade||0}; };
  // 生成、车辆选路、导航和进口道箭头统一按方向判定，物理车道几何不变。
  const canTraverse = (e, dirSign) => {
    e = E(e);
    return !e.removed && (!e.oneway || e.oneway === dirSign) && !(e.noExitMask & (dirSign > 0 ? 1 : 2));
  };
  const outgoing = (node) => { node=N(node);return node.edges.map(id=>edges[id]).filter(e=>canTraverse(e,e.a===node.id?1:-1)); };
  const canTurn=(node,inEdge,outEdge)=>{
    node = N(node); inEdge=E(inEdge); outEdge=E(outEdge);
    if(inEdge.closed&&outEdge.closed&&inEdge.id===outEdge.id)return false;
    if (outEdge.noExitMask && !canTraverse(outEdge, outEdge.a === node.id ? 1 : -1)) return false;
    if (node.roundaboutId && inEdge.roundaboutRole !== 'ring' && outEdge.roundaboutRole !== 'ring') return false;
    if (outEdge.stub && !inEdge.stub) return false;   // 修复轮 3（S04）：开不出去的快速路残段不让拐进去
    return (!inEdge.allowedOutEdges||inEdge.allowedOutEdges.includes(outEdge.id))&&(!outEdge.allowedInEdges||outEdge.allowedInEdges.includes(inEdge.id));
  };
  const radCache = new Map();
  // After map construction, road geometry is immutable for live simulation.
  // Use only fixed shape scalars; no actor position, lane occupancy or state.
  // Keep the general geometry functions for build-time edits / synthetic roads.
  let radii=null, lengths=null, angles=null;
  const finalizeRoadGeometry=()=>{
    radii=null;lengths=null;angles=null;
    const rr=new Float64Array(nodes.length),uu=new Float64Array(edges.length),aa=new Float64Array(edges.length*4);
    for(const n of nodes)rr[n.id]=nodeRadius(n);
    for(const e of edges){
      uu[e.id]=usableLength(e);
      const dy=(nodes[e.b].y||0)-(nodes[e.a].y||0),i=e.id*4;
      aa[i]=Math.atan2(e.dir.x,e.dir.z);
      aa[i+1]=Math.atan2(dy,e.length);
      aa[i+2]=Math.atan2(e.dir.x*-1,e.dir.z*-1);
      aa[i+3]=Math.atan2(dy*-1,e.length);
    }
    radii=rr;lengths=uu;angles=aa;
    // Epoch of the completed road graph. Any geometry rebuild invalidates
    // static consumers' estimates; no live road/dispatch state belongs here.
    city.roadGeometryEpoch={};
  };
  // 路口退让距离：考虑相邻道路夹角，保证本路人行道起点不压到相邻道路的车行道，且转角铺装为凸多边形
  const nodeRadius = (n) => {
    n = N(n);
    if (n.surfaceRadius !== undefined) return n.surfaceRadius;
    if(radii&&nodes[n.id]===n&&n.id<radii.length)return radii[n.id];
    return computeRadius(n);
  };
  // Build-time callbacks capture n. Keep their closure out of the hot lookup
  // used by every actor after finalizeRoadGeometry, including opposite lanes.
  const computeRadius = n => {
    if (n.edges.length && n.edges.every(id=>edges[id].gradeSep)) return 3;
    if (radCache.has(n.id)) return radCache.get(n.id);
    let m = 0; for (const id of n.edges) m = Math.max(m, edgeHalfWidth(edges[id]));
    let r;
    if (n.edges.length <= 1) r = 3;
    else if (n.edges.length === 2 && !n.signal) r = m + 3;
    else r = m + 6.5;
    if (n.edges.length >= 2) {
      const L = n.edges.map(id => { const e = edges[id], sg = e.a === n.id ? 1 : -1; return { a: Math.atan2(e.dir.z * sg, e.dir.x * sg), hw: edgeHalfWidth(e), sw: e.closed || e.bridge ? 0 : (e.sw ?? SIDEWALK) }; }).sort((p, q) => p.a - q.a);
      for (let k = 0; k < L.length; k++) {
        const p = L[k], q = L[(k + 1) % L.length];
        let d = q.a - p.a; if (d <= 0) d += Math.PI * 2;
        if (L.length === 2 && k === 1) continue;
        if (L.length === 2 && d > Math.PI) d = Math.PI * 2 - d;
        if (d > Math.PI - 0.05) continue;
        const sd = Math.max(0.2, Math.sin(d)), cd = Math.cos(d);
        r = Math.max(r, (q.hw + (p.hw + p.sw) * cd) / sd + 1, (p.hw + (q.hw + q.sw) * cd) / sd + 1);
        if (n.edges.length >= 3 || d < 2.6) r = Math.max(r, Math.max(p.hw + p.sw, q.hw + q.sw) + 1);
      }
    }
    r = Math.min(r, 75);
    radCache.set(n.id, r);
    return r;
  };
  // Borrow only the surveyed ramp taper. The through lanes retain their
  // original end stations. Never count the borrowed metres twice.
  const laneInset = (e, node) => {
    const r = nodeRadius(node);
    if (!e.ramp || e.oneway !== 1) return r;
    if ((node === 14620 && e.id === 17196 && e.a === node && e.allowedInEdges?.includes(16445)))
      return Math.max(r, Math.min(36, e.length - 9));
    return r;
  };
  const usableLength = (e) => { e = E(e);
    if(lengths&&edges[e.id]===e&&e.id<lengths.length)return lengths[e.id];
    return Math.max(1, e.length - laneInset(e,e.a) - laneInset(e,e.b));
  };
  // Only synchronous pose consumers opt into out. Map, spawn, route and
  // public callers keep their own independent points by default.
  const laneCenter = (e, dirSign, laneIdx, s, out = null) => {
    e = E(e);
    const start = nodes[dirSign > 0 ? e.a : e.b];
    const dx = e.dir.x * dirSign, dz = e.dir.z * dirSign;
    const r0 = laneInset(e,start.id) + s;
    const lat = e.oneway ? (laneIdx + 0.5 - e.lanes / 2) * e.laneWidth : e.median / 2 + (laneIdx + 0.5) * e.laneWidth;
    const t = (dirSign > 0 ? r0 : e.length-r0) / e.length;
    const i=angles&&edges[e.id]===e&&e.id*4<angles.length&&(dirSign===1||dirSign===-1)?e.id*4+(dirSign<0?2:0):-1;
    const pitch = i>=0?angles[i+1]:Math.atan2(((nodes[e.b].y||0)-(nodes[e.a].y||0))*dirSign,e.length);
    const x = start.x + dx * r0 - dz * lat, z = start.z + dz * r0 + dx * lat;
    const y = edgeHeight(e,t), h = i>=0?angles[i]:Math.atan2(dx, dz), grade = e.grade || 0;
    if (!out) return { x, z, y, h, pitch, grade };
    out.x=x; out.z=z; out.y=y; out.h=h; out.pitch=pitch; out.grade=grade;
    return out;
  };
  const otherEnd = (e, n) => (e.a === n ? e.b : e.a);
  const dirFrom = (e, n) => (e.a === n ? 1 : -1);     // 从节点 n 出发的 dirSign
  const turnType = (nodeId, inEdge, inDir, inLane, outEdge, outDir) => {
    inEdge = E(inEdge); outEdge = E(outEdge);
    if (inEdge.id === outEdge.id) return 'uturn';
    const ax = inEdge.dir.x * inDir, az = inEdge.dir.z * inDir;
    const bx = outEdge.dir.x * outDir, bz = outEdge.dir.z * outDir;
    const ang = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
    if (Math.abs(ang) < 0.6) return 'straight';
    if (Math.abs(ang) > 2.6) return 'uturn';
    return ang > 0 ? 'right' : 'left';
  };
  const turnCurve = (nodeId, inEdge, inDir, inLane, outEdge, outDir, outLane) => {
    inEdge = E(inEdge); outEdge = E(outEdge);
    const p0 = laneCenter(inEdge, inDir, inLane, usableLength(inEdge));
    const p2 = laneCenter(outEdge, outDir, outLane, 0);
    const ax = Math.sin(p0.h), az = Math.cos(p0.h), bx = Math.sin(p2.h), bz = Math.cos(p2.h);
    let cx, cz, smoothFallback=false;
    const den = ax * bz - az * bx;
    const rx = p2.x - p0.x, rz = p2.z - p0.z, dd = Math.hypot(rx, rz);
    const pitch = Math.atan2(p2.y - p0.y, Math.max(1, dd)), grade = nodes[nodeId].grade || 0;
    const gore = (inEdge.ramp && laneInset(inEdge,nodeId) > nodeRadius(nodeId)) ||
                 (outEdge.ramp && laneInset(outEdge,nodeId) > nodeRadius(nodeId));
    if (gore) smoothFallback=true;
    else if (Math.abs(den) < 0.15) {
      if (ax * bx + az * bz < 0) { cx = (p0.x + p2.x) / 2 + ax * dd; cz = (p0.z + p2.z) / 2 + az * dd; } // 掉头
      else { cx = (p0.x + p2.x) / 2; cz = (p0.z + p2.z) / 2; }
    } else {
      // p0 + t a = p2 - u b
      const t = (rx * bz - rz * bx) / den, u2 = (rx * az - rz * ax) / den;
      // 斜交小角度路口：两切线交点落在起点后方/终点前方或过远时，退化为中点控制（避免回环）
      if (t < 0 || u2 > 0 || t > dd * 1.5) { smoothFallback=skewOpposite(nodes[nodeId],edges)>=0; cx = (p0.x + p2.x) / 2; cz = (p0.z + p2.z) / 2; }
      else { cx = p0.x + ax * t; cz = p0.z + az * t; }
    }
    const pts = [];
    // 掉头：用三次贝塞尔近似半圆（控制点在前方 2/3 直径处）。以前是二次曲线，顶点处是个尖角，车头在那里猛地一甩。
    if (smoothFallback || (Math.abs(den) < 0.15 && ax * bx + az * bz < 0)) {
      const kk = dd * (smoothFallback ? .34 : .667), K2 = gore ? Math.ceil(dd / .35) : 18;
      const c1x = p0.x + ax * kk, c1z = p0.z + az * kk, c2x = p2.x - bx * kk, c2z = p2.z - bz * kk;
      for (let k = 0; k <= K2; k++) {
        const t = k / K2, u = 1 - t;
        const x = u * u * u * p0.x + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * p2.x;
        const z = u * u * u * p0.z + 3 * u * u * t * c1z + 3 * u * t * t * c2z + t * t * t * p2.z;
        let dx = 3 * u * u * (c1x - p0.x) + 6 * u * t * (c2x - c1x) + 3 * t * t * (p2.x - c2x), dz = 3 * u * u * (c1z - p0.z) + 6 * u * t * (c2z - c1z) + 3 * t * t * (p2.z - c2z);
        if (Math.hypot(dx, dz) < 1e-6) { dx = ax; dz = az; }
        pts.push({ x, z, y: p0.y * u + p2.y * t, pitch, grade, h: Math.atan2(dx, dz) });
      }
      return pts;
    }
    const K = 12;
    for (let k = 0; k <= K; k++) {
      const t = k / K, u = 1 - t;
      const x = u * u * p0.x + 2 * u * t * cx + t * t * p2.x;
      const z = u * u * p0.z + 2 * u * t * cz + t * t * p2.z;
      let dx = 2 * u * (cx - p0.x) + 2 * t * (p2.x - cx), dz = 2 * u * (cz - p0.z) + 2 * t * (p2.z - cz);
      if (Math.hypot(dx, dz) < 1e-6) { dx = ax; dz = az; }
      const y=p0.y*(1-t)+p2.y*t;
      pts.push({ x, z, y, pitch, grade, h: Math.atan2(dx, dz) });
    }
    return pts;
  };

  // ---- A* ----
  const search = roadSearch(nodes, edges);
  const findPath = (from, to, weights, ends = null) => {
    from = typeof from === 'object' ? from.id : from; to = typeof to === 'object' ? to.id : to;
    // 手机导航将首、末路段的部分里程接在 A* 两端；高速匝道的接缝也须服从转向限制。
    if (from === to) return !ends || canTurn(from, ends.first, ends.last) ? [] : null;
    const w = weights || { highway: 0.6, expressway: 0.7, arterial: 0.85, secondary: 0.95, branch: 1.25 };
    // State includes incoming directed edge: ramp lane restrictions cannot be solved by node-only A*.
    const target=nodes[to], minW=Math.min(0.6,...Object.values(w).filter(v=>typeof v==='number'&&v>0));
    const heuristic=n=>Math.hypot(nodes[n].x-target.x,nodes[n].z-target.z,(nodes[n].y||0)-(target.y||0))*minW;
    return search(from, to, heuristic, (current, e, dir, node, inEdge) => {
      if (!canTraverse(e, dir) || (inEdge >= 0 && !canTurn(node, inEdge, e))) return Infinity;
      if (ends && inEdge < 0 && !canTurn(node, ends.first, e)) return Infinity;
      if (ends && (dir > 0 ? e.b : e.a) === to && !canTurn(to, e, ends.last)) return Infinity;
      return current + (e.length3D || e.length) * (w[e.cls] || 1);
    });
  };

  Object.assign(city, { finalizeRoadGeometry, edgeHalfWidth, edgeHeight, edgeY:(e,along)=>edgeHeight(e,along/E(e).length), sampleEdge, canTraverse, canTurn, outgoing, nodeRadius, laneInset, usableLength, laneCenter, turnCurve, turnType, findPath, otherEnd });
  return radCache;
}

export function routeGeometry(city, line, reverse = false) {
  const legs = reverse && hasBusReverse(line) ? (line.legsBack ?? line.legs.slice().reverse().map(l => ({ edge: l.edge, dirSign: -l.dirSign }))) : line.legs;
  const stopIds = reverse && hasBusReverse(line) ? line.stopsBack : line.stops;
  const points = [], pose = {};
  let s = 0, px = null, pz = null, py = 0;
  const push = (p, edge, dirSign, lane, node) => {
    const y = p.y || 0;
    if (px !== null) {
      const ds = Math.hypot(p.x - px, p.z - pz, y - py);
      // Even a discarded sample advances the original chainage, not the anchor.
      s += ds;
      if (ds < 0.05) return;
    }
    px = p.x; pz = p.z; py = y;
    const q = { x: px, z: pz, y, pitch:p.pitch||0, grade:p.grade||0, h: p.h, s, edge, dirSign, lane };
    if (node !== undefined) q.node = node;
    points.push(q);
  };
  const legStart = [];
  const n = legs.length;
  for (let k = 0; k < n; k++) {
    const l = legs[k], e = city.edges[l.edge], lane = e.lanes - 1;
    const U = city.usableLength(e);
    const steps = Math.max(1, Math.ceil(U / 8));
    for (let i = 0; i <= steps; i++) {
      push(city.laneCenter(e, l.dirSign, lane, (U * i) / steps, pose), e.id, l.dirSign, lane);
      if (i === 0) legStart[k] = s;
    }
    const nx = k + 1 < n ? legs[k + 1] : (line.loop ? legs[0] : null);
    if (nx) {
      const node = l.dirSign > 0 ? e.b : e.a;
      const ne = city.edges[nx.edge];
      const curve = city.turnCurve(node, e, l.dirSign, lane, ne, nx.dirSign, ne.lanes - 1);
      for (let i = 1; i < curve.length - 1; i++) push(curve[i], e.id, l.dirSign, lane, node);
    }
  }
  // 首点只作为末弯的几何出口，站序仍由 stopIds 单独构造。
  if (line.loop && points.length > 1) {
    const first = points[0], tail = points.at(-1);
    const seam = Math.hypot(first.x - tail.x, first.z - tail.z, first.y - tail.y);
    s = tail.s + seam;
    if (seam > 0) points.push({ ...first, s });
    else points[points.length - 1] = { ...first, s };
  }
  const stopAt = [];
  for (const id of stopIds) {
    const st = city.stops[id];
    const k = legs.findIndex(l => l.edge === st.edge && l.dirSign === st.dirSign);
    if (k >= 0) stopAt.push({ stopId: id, s: legStart[k] + st.s });
  }
  stopAt.sort((a, b) => a.s - b.s);
  return { points, stopAt, length: line.loop ? s : (points.length ? points[points.length - 1].s : 0) };
}

// ---------------- 斑马线 ----------------
function buildCrosswalks(city) {
  for (const n of city.nodes) {
    if ((n.edges.length < 3 && !n.signal) || n.roundaboutId || n.outer || n.y>0.5) continue;
    for (const id of n.edges) {
      const e = city.edges[id];
      if (e.closed) continue;
      const ds = e.a === n.id ? 1 : -1;
      const r = city.nodeRadius(n) - 3;
      const dx = e.dir.x * ds, dz = e.dir.z * ds;
      city.crosswalks.push({ node: n.id, edge: e.id, x: n.x + dx * r, z: n.z + dz * r, h: Math.atan2(dx, dz), width: e.cls === 'arterial' ? 5 : e.cls === 'secondary' ? 4 : 3, len: city.edgeHalfWidth(e) * 2, median: e.median || 0 });
    }
  }
}

// ---------------- 空间索引 + nearestLane ----------------
export function buildIndex(city) {
  const CELL = 40, { minX, minZ, maxX, maxZ } = city.bounds;
  const W = Math.ceil((maxX - minX) / CELL) + 1, H = Math.ceil((maxZ - minZ) / CELL) + 1;
  const grid = new Array(W * H);
  const ngrid = new Array(W * H);
  const cellOf = (x, z) => [Math.floor((x - minX) / CELL), Math.floor((z - minZ) / CELL)];
  for (const e of city.edges) {
    const A = city.nodes[e.a], B = city.nodes[e.b], pad = city.edgeHalfWidth(e) + 4;
    const [x0, z0] = cellOf(Math.min(A.x, B.x) - pad, Math.min(A.z, B.z) - pad);
    const [x1, z1] = cellOf(Math.max(A.x, B.x) + pad, Math.max(A.z, B.z) + pad);
    for (let gx = Math.max(0, x0); gx <= Math.min(W - 1, x1); gx++) for (let gz = Math.max(0, z0); gz <= Math.min(H - 1, z1); gz++) (grid[gz * W + gx] ??= []).push(e.id);
  }
  for (const n of city.nodes) {
    const r = city.nodeRadius(n);
    const [x0, z0] = cellOf(n.x - r, n.z - r), [x1, z1] = cellOf(n.x + r, n.z + r);
    for (let gx = Math.max(0, x0); gx <= Math.min(W - 1, x1); gx++) for (let gz = Math.max(0, z0); gz <= Math.min(H - 1, z1); gz++) (ngrid[gz * W + gx] ??= []).push(n.id);
  }
  city.nearestLane = (x, z, y = 0, edgeHint = null) => {
    let [gx, gz] = cellOf(x, z);
    gx = Math.min(W - 1, Math.max(0, gx)); gz = Math.min(H - 1, Math.max(0, gz));
    let cand = grid[gz * W + gx];
    if (!cand?.length) { // 远离道路时扩大搜索
      cand = [];
      for (let r = 1; r < 6 && !cand.length; r++)
        for (let ix = gx - r; ix <= gx + r; ix++) for (let iz = gz - r; iz <= gz + r; iz++)
          if (ix >= 0 && iz >= 0 && ix < W && iz < H) { const cell = grid[iz * W + ix]; if (cell) cand.push(...cell); }
      if (!cand.length) cand = city.edges.map(e => e.id);
    }
    const hintId=typeof edgeHint==='number'?edgeHint:edgeHint?.edge;
    const hint=city.edges[hintId];
    const connected=new Set(hint?[hint.id,...city.nodes[hint.a].edges,...city.nodes[hint.b].edges]:[]);
    if(hint) cand=[...new Set([...cand,...connected])];
    let best = null, bd = Infinity;
    for (const id of cand) {
      const e = city.edges[id], A = city.nodes[e.a];
      const rx = x - A.x, rz = z - A.z;
      let along = rx * e.dir.x + rz * e.dir.z;
      const lat = -rx * e.dir.z + rz * e.dir.x; // a→b 方向的右侧为正
      const ac = Math.min(e.length, Math.max(0, along));
      const roadY=city.edgeHeight(e,ac/e.length),dy=Math.abs(roadY-y);
      const d = Math.max(0,Math.hypot(along-ac,lat)-city.edgeHalfWidth(e))+dy*5+(hint&&!connected.has(e.id)?24:0)+(hint&&e.id!==hint.id?0.6:0);
      if (d < bd) { bd = d; best = { e, along, lat }; }
    }
    const { e, along, lat } = best;
    const dirSign = e.oneway || (lat >= 0 ? 1 : -1);
    const alat = Math.abs(lat), hw = city.edgeHalfWidth(e);
    const off = e.oneway ? lat*dirSign + hw : alat - e.median / 2;
    const laneIdx = Math.min(e.lanes - 1, Math.max(0, Math.floor(off / e.laneWidth)));
    const laneLat = e.oneway ? (laneIdx+0.5-e.lanes/2)*e.laneWidth : e.median / 2 + (laneIdx + 0.5) * e.laneWidth;
    const s = dirSign > 0 ? along - city.laneInset(e,e.a) : (e.length - along) - city.laneInset(e,e.b);
    let inJunction = null;
    for (const nid of ngrid[gz * W + gx] || []) {
      const n = city.nodes[nid];
      if (Math.abs((n.y||0)-y)<2.5 && (n.edges.includes(e.id)||!hint) && n.edges.length >= 2 && Math.hypot(n.x - x, n.z - z) < city.nodeRadius(n) - (n.signal ? 6.5 : 3) + 0.01 + (n.signal ? 0 : 0)) { inJunction = nid; break; }
    }
    const U = city.usableLength(e);
    const inSeg = s >= 0 && s <= U;
    // 高架/匝道折点是斜接的连续桥面：弯道外侧两段矩形之间有一条楔形缝（宽≈横距×折角），缝里的点两条边都算“出界”，
    // 会被 followRoad 当成驶出桥面（空气墙）。按横距给端部一点容差把楔缝补上；地面道路的端部属于路口，不改。
    const endTol = e.gradeSep ? 0.3 + alat * 0.35 : 0;
    let crossedSolid = false;
    if (inSeg && !e.oneway && e.cls !== 'branch' && off < 0.15) crossedSolid = true;           // 压中线/隔离带
    if (inSeg && U - s < 30 && e.lanes > 1) {                                      // 路口前实线段
      const rel = off / e.laneWidth;
      const frac = rel - Math.round(rel);
      if (Math.round(rel) > 0 && Math.round(rel) < e.lanes && Math.abs(frac) * e.laneWidth < 0.5) crossedSolid = true;
    }
    if (inSeg && e.busLane && e.cls === 'arterial') {                              // 公交道黄实线（进口段）
      const b = e.median / 2 + (e.lanes - 1) * e.laneWidth;
      if (U - s < 30 && Math.abs(alat - b) < 0.5) crossedSolid = true;
    }
    const share=e.busLane&&inSeg?sharedRightApproach(city,e,dirSign):null;
    const position=city.sampleEdge(e,Math.max(0,Math.min(1,along/e.length)));
    const laneLateral=e.oneway?lat*dirSign-laneLat:alat-laneLat;
    return { edge: e.id, dirSign, laneIdx, s, y:position.y,pitch:position.pitch*dirSign,grade:e.grade||0, lateral: laneLateral, dist: Math.hypot(Math.max(0, Math.abs(along - Math.min(e.length, Math.max(0, along)))), laneLateral),
      onRoad: Math.abs(position.y-y)<2.5 && ((alat <= hw && along >= -endTol && along <= e.length + endTol) || inJunction !== null), inJunction, crossedSolid,
      busLane: !!e.busLane && laneIdx === e.lanes - 1, busBorrow: !!share&&laneIdx===share.lane&&U-s<=share.start };
  };
}
