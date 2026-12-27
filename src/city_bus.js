import { checkPlan } from './startup_checks.js';
import { installTerminalHubs } from './bus_terminal_hubs.js';
import { installLoopDirections } from './bus_directions.js';
// 公交网络：先按线路走向统一布设成对站点，再由每条线路停靠其经过的全部站点（快线只停大站）
import { POIS, BUS_LINES, OUTER, TROLLEY_LINES } from './city_plan.js';
import { districtBusBatches, addDistrictServices } from './city_district_bus.js';
import { roadSearch } from './road_search.js';
import { shortStopName, STOP_NAME_MAX, maxBusLengthFor, TALL_BUS_CLEARANCE } from './bus_fit.js';

export const LINE_COLORS = ['#e53935', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#f4511e', '#3949ab',
  '#7cb342', '#d81b60', '#5e35b1', '#00897b', '#c0ca33', '#6d4c41', '#039be5', '#fdd835', '#546e7a', '#ef6c00', '#ad1457', '#2e7d32', '#0277bd'];
// 发车间隔（秒）。修复轮 1：按线路层级分档，不再所有普通线一律 10 分钟。
// 干线 6 分、普通 10 分、支线（8 米车）7 分、社区 7 分、大站快车 10 分、高峰线 6 分、城郊 15 分、BRT 4 分、BRT 快线 8 分。
export const HEADWAY = { normal: 600, express: 600, night: 1800, tourist: 1200, community: 420, bridge: 360, brt: 240 };
const TIER_HEADWAY = { trunk: 360, feeder: 420, suburb: 900, airport: 900, brtx: 480 };
// 干线：贯穿主城的东西/南北/对角/半环走廊
const TRUNK_LINES = new Set(['1路', '2路', '3路', '5路', '6路', '9路', '11路', '13路', '16路']);
const MIN_GAP = 230;      // 同一条线上相邻两站的最小里程；更近的合并
const TYPE_COLOR = { express: '#ff1744', night: '#283593', tourist: '#ff9800', community: '#26a69a', bridge: '#d500f9', brt: '#00a99d' };

const WEIGHTS = {
  normal: { highway: 40, expressway: 30, arterial: 0.85, secondary: 0.9, branch: 1.6 },
  express: { highway: 0.5, expressway: 0.6, arterial: 0.6, secondary: 1.1, branch: 4 },
  bridge: { highway: 3, expressway: 0.7, arterial: 0.6, secondary: 1.1, branch: 4 },
  brt: { highway: 60, expressway: 60, arterial: 0.45, secondary: 2.4, branch: 9 },   // BRT 只走主干路专用道
  brtx: { highway: 0.42, expressway: 0.3, arterial: 0.6, secondary: 2.4, branch: 9 },  // 第 8 轮：BRT 快线，中段走快速路/高架（经匝道上下）
  night: { highway: 40, expressway: 30, arterial: 0.75, secondary: 0.95, branch: 2.2 },
  tourist: { highway: 60, expressway: 60, arterial: 1.0, secondary: 0.85, branch: 1.2 },
  community: { highway: 60, expressway: 60, arterial: 1.6, secondary: 1.0, branch: 0.7 },
  airport: { rural: true, highway: 0.4, expressway: 0.5, arterial: 0.7, secondary: 1.2, branch: 4 },
  suburb: { rural: true, highway: 40, expressway: 30, arterial: 0.9, secondary: 0.9, branch: 1.1 },
};
const PROFILE = {   // sp：目标站距；gap：最小站距
  normal: { sp: 520, gap: 300 }, night: { sp: 560, gap: 300 }, tourist: { sp: 480, gap: 280 }, community: { sp: 360, gap: 230 },
  suburb: { sp: 900, gap: 400 }, express: { sp: 1500, gap: 1100 }, bridge: { sp: 1300, gap: 900 }, brt: { sp: 900, gap: 620 }, airport: { sp: 2600, gap: 2000 },
};
const EDGE_END = 26;      // 站点距停止线（支路 18）
const endGap = (e) => (e.cls === 'branch' ? 18 : EDGE_END);
const ALL_STOP = (L) => L.type !== 'express' && L.type !== 'bridge' && L.type !== 'brt';

// 单车道支路只配短车；无轨和 18 m BRT 在寻路阶段就不得进入，提速不能绕过此准入。
export const isNarrowBusRoad = (e) => !!e && e.cls === 'branch' && e.lanes <= 1;
const longBusRoadOK = (e) => !isNarrowBusRoad(e);

/**
 * 线路双方向道路适应性统计，附加在 line.roadStats，配车与选车提示都以它为准。
 * 修复轮 1：去掉了 minTurnRadius。它量的是 AI 在路口里走的贝塞尔曲线（最外侧车道到最外侧车道），
 * 主干路右转也只有 3～5 m，比 8 米车的最小转弯半径还小，67 条线因此全部报“急弯”。
 * 现在改记每一处右转的几何（偏转角、进出口本向路面宽），由 bus_fit.js 按车型算“要不要借对向车道”。
 */
export function lineRoadStats(city, line) {
  const directions = !line.legsBack?.length ? [line.legs || []] : [line.legs || [], line.legsBack || []];
  let lengthM = 0, narrowRoadM = 0, minLaneWidth = Infinity, minLanes = Infinity, uturns = 0, xwayM = 0, rampM = 0, minHeightLimit = Infinity;
  const turns = [];
  const ownWidth = (e) => e.lanes * e.laneWidth + (e.oneway ? 0 : (e.bikeW || 0));
  for (const legs of directions) {
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i], e = city.edges[l.edge]; if (!e) continue;
      const len = city.usableLength(e);
      lengthM += len;
      if (isNarrowBusRoad(e)) narrowRoadM += len;
      // 修复轮 3（S13、S32）：快速路 / 高速里程和单车道匝道里程，选车时用（上快速路的线只配 80 km/h 以上的车，铰接车不上匝道）
      if (e.heightLimit != null) minHeightLimit = Math.min(minHeightLimit, e.heightLimit);
      if (e.cls === 'expressway' || e.cls === 'highway') { xwayM += e.length; if (e.ramp && e.lanes < 2) rampM += e.length; }
      minLaneWidth = Math.min(minLaneWidth, e.laneWidth);
      minLanes = Math.min(minLanes, e.lanes);
      const next = legs[i + 1] || (line.loop && legs[0]); if (!next) continue;
      const ne = city.edges[next.edge]; if (!ne) continue;
      if (e.roundaboutRole === 'ring' || ne.roundaboutRole === 'ring' || e.gradeSep || ne.gradeSep) continue;
      if (ne.id === e.id) { uturns++; continue; }
      const ax = e.dir.x * l.dirSign, az = e.dir.z * l.dirSign, bx = ne.dir.x * next.dirSign, bz = ne.dir.z * next.dirSign;
      const ang = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
      if (Math.abs(ang) > 2.6) { uturns++; continue; }
      if (ang > 0.6) turns.push([+Math.cos(ang / 2).toFixed(3), +ownWidth(e).toFixed(2), +ownWidth(ne).toFixed(2)]);   // 右转（靠路缘一侧）
    }
  }
  const narrowRatio = lengthM > 0 ? narrowRoadM / lengthM : 0;
  const rs = {
    lengthM, narrowRoadM, narrowRatio,
    minLaneWidth: Number.isFinite(minLaneWidth) ? minLaneWidth : 0,
    minLanes: Number.isFinite(minLanes) ? minLanes : 0,
    turns, uturns, xwayM: Math.round(xwayM), rampM: Math.round(rampM),
    minHeightLimit: Number.isFinite(minHeightLimit) ? minHeightLimit : null,   // 修复轮 3（S06）：沿线最低的限高（米），没有就是 null
  };
  rs.maxBusLength = maxBusLengthFor(rs);
  rs.recommendedBusLength = rs.maxBusLength < 12 ? rs.maxBusLength : null;   // 旧字段，保留兼容
  return rs;
}

// 仅显式context线路使用：按真实片区及出行目的地分类，不用随机抖动制造站距差异。
export function contextStopProfile(city, x, z, metro) {
  if ((metro?.stations || []).some(p => Math.hypot(p.x - x, p.z - z) < 380)) return { sp: 480, gap: 300, context: 'station' };
  const zones = city._zoneDefs || [];
  const inZone = type => zones.some(p => p.type === type && Math.hypot(p.x - x, p.z - z) < p.r);
  if (inZone('industrial')) return { sp: 950, gap: 500, context: 'industry' };
  if (inZone('station') || inZone('school')) return { sp: 580, gap: 320, context: 'center' };
  const district = city.districtOf?.(x, z);
  // 外围显式聚落优先于通用命名网格；低密田园里的480m命名采样不代表连续建成区。
  const villageZone = zones.find(p => p.type === 'residential' && p.sub === 'village' && Math.hypot(p.x - x, p.z - z) < p.r);
  const settlement = villageZone || (!(district?.suburb && district.density < 0.35) &&
    zones.find(p => p.type === 'residential' && Math.hypot(p.x - x, p.z - z) < p.r));
  if (settlement) {
    const village = settlement.sub === 'village';
    const center = village && Math.hypot(settlement.x - x, settlement.z - z) < Math.min(350, settlement.r * 0.5);
    return center ? { sp: 580, gap: 320, context: 'town-center' }
      : { sp: village ? 760 : 640, gap: 380, context: 'settlement' };
  }
  if (district && !district.none) {
    if (district.ch === 'I') return { sp: 950, gap: 500, context: 'industry' };
    if (district.ch === 'S' || district.ch === 'U') return { sp: 620, gap: 340, context: 'center' };
    if (!district.suburb || district.density >= 0.35) return { sp: 780, gap: 400, context: 'settlement' };
  }
  return { sp: 1200, gap: 600, context: 'fields' };
}

export function buildBus(city, rnd, fullMetro) {
  for (const _ of buildBusSteps(city, rnd, fullMetro)) { /* 同步入口 */ }
}

export function* buildBusSteps(city, rnd, fullMetro, routes, record) {
  // 历史线路的选站/命名只看当时已开通的76站，后续新地铁站在旧网定名后接入。
  const metro = fullMetro && { stations: fullMetro.stations.slice(0, 76) };
  // Added rail stations receive entrance links after bus construction. Do not
  // let a rail extension rename existing bus stops or change route fit.
  const busReference = fullMetro && { ...fullMetro, stations:fullMetro.stations.filter(s=>s.createdOnLine<10 && s.id<116) };
  const { nodes, edges } = city;
  const okEdge = (e) => !e.closed && !e.bridge && e.roundaboutRole !== 'ring' && city.usableLength(e) >= 2 * endGap(e) + 8;
  const rings = new Map((city.roundabouts || []).map(r => [r.id, r]));
  // Keep the same surface corridor and stops on the way back. Each forward
  // ring run becomes the complementary legal arc, not a reversed ring run.
  const reverseLegs = legs => {
    const reverse = [];
    for (let i = legs.length - 1; i >= 0;) {
      const leg = legs[i], edge = edges[leg.edge];
      if (edge.roundaboutRole !== 'ring') {
        reverse.push({ edge: leg.edge, dirSign: -leg.dirSign }); i--; continue;
      }
      const ring = rings.get(edge.roundaboutId);
      const start = edge.b;
      while (i > 0 && edges[legs[i - 1].edge].roundaboutId === ring.id && edges[legs[i - 1].edge].roundaboutRole === 'ring') i--;
      const end = edges[legs[i].edge].a;
      let j = ring.nodeIds.indexOf(start);
      do {
        reverse.push({ edge: ring.edgeIds[j], dirSign: 1 });
        j = (j + 1) % ring.edgeIds.length;
      } while (ring.nodeIds[j] !== end);
      i--;
    }
    return reverse;
  };
  // ---- POI → 节点 ----
  const named = city.named;
  const pois = { ...POIS };
  for (const d of [...BUS_LINES, ...districtBusBatches().flat()]) for (const v of d.via) if (Array.isArray(v)) pois[v.join(',')] = { x: v[0], z: v[1] };
  // 修复轮 1（S08）：“宽路”路口必须在全城连通的双车道以上路网里。以前只要求路口接着一条宽路，
  // 结果有的总站落在只靠单车道支路进出的小岛上（东城公交总站在康复街），所有到这里的线都被迫走支路、降级配车。
  const wideComp = new Int32Array(nodes.length).fill(-1); let wideMain = -1;
  {
    const wideEdge = (e) => !e.closed && !e.busForbidden && longBusRoadOK(e) && (!e.oneway || e.roundaboutRole === 'ring');
    let bestSize = 0, cid = 0;
    for (const n0 of nodes) {
      if (wideComp[n0.id] >= 0 || !n0.edges.some(id => wideEdge(edges[id]))) continue;
      const stack = [n0.id]; wideComp[n0.id] = cid; let size = 0;
      while (stack.length) {
        const u = stack.pop(); size++;
        for (const id of nodes[u].edges) { const e = edges[id]; if (!wideEdge(e)) continue; const v = e.a === u ? e.b : e.a; if (wideComp[v] < 0) { wideComp[v] = cid; stack.push(v); } }
      }
      if (size > bestSize) { bestSize = size; wideMain = cid; }
      cid++;
    }
  }
  // 可吸附路口及权重只跟路网有关；同一遍按原节点顺序保留普通与宽路的最近点。
  const candidates = [];
  for (const n of nodes) {
    if (n.roundaboutId || n.edges.every(id => edges[id].closed || edges[id].gradeSep)) continue;
    if (!n.edges.some(id => !edges[id].closed && !edges[id].bridge)) continue;
    const wide = wideComp[n.id] === wideMain && n.edges.some(id => !edges[id].closed && !edges[id].busForbidden && longBusRoadOK(edges[id]));
    const major = n.edges.some(id => edges[id].cls === 'arterial' || edges[id].cls === 'secondary');
    candidates.push({ n, wide, weight: major ? 1 : 1.6 });
  }
  const namedWide = {};
  // 宽路路口离规划点不超过“原吸附点 + 余量”时才用它；再远说明这一片只有支路，保留原位置。
  // 干线、快线、夜班、旅游线余量 650 m（宁可站设在片区边上的大路，也不让 12 米车钻单车道）；其余线路 300 m。
  const namedNear = {}, namedTrunk = {};
  for (const [k, p] of Object.entries(pois)) {
    let best = -1, wideBest = -1, bd = Infinity, wd = Infinity;
    for (const { n, wide, weight } of candidates) {
      const dx = n.x - p.x, dz = n.z - p.z;
      if (Math.abs(dx) > (wide ? wd : bd) || Math.abs(dz) > (wide ? wd : bd)) continue;
      const d = Math.hypot(dx, dz) * weight;
      if (d < bd) { bd = d; best = n.id; }
      if (wide && d < wd) { wd = d; wideBest = n.id; }
    }
    named[k] = best; namedWide[k] = wideBest;
    const a = nodes[named[k]], b = nodes[namedWide[k]];
    const da = a ? Math.hypot(a.x - p.x, a.z - p.z) : Infinity, db = b ? Math.hypot(b.x - p.x, b.z - p.z) : Infinity;
    namedNear[k] = db <= da + 300 ? namedWide[k] : named[k];
    namedTrunk[k] = db <= da + 650 ? namedWide[k] : named[k];
  }
  // ---- 线路走向 ----
  const useCnt = new Float32Array(edges.length);
  const search = roadSearch(nodes, edges);
  const pathLength = p => p.reduce((sum, l) => sum + edges[l.edge].length, 0);
  // 修复轮 3（覆盖率、S24）：cover 线路（“填空线”）寻路时，没有公交的次干路按 0.55 折算、没有公交的主干路 0.8，
  // 已经有三条以上线路的路段加价 —— 让新线自己去找空白的路，而不是再往干线走廊上叠。绕行上限见 planSegment。
  let coverMode = false;
  // 修复轮 3（S06）：当前线路要求的最小限高（米）。双层观光车和无轨电车的线路设成 4.5，寻路时不进限高更低的桥下路段
  let needClear = 0;
  const coverK = (e, eid) => !coverMode ? 1 : useCnt[eid] === 0 ? (e.cls === 'secondary' ? 0.55 : e.cls === 'arterial' ? 0.8 : 1) : useCnt[eid] >= 3 ? 1.35 : 1;
  const path = (from, to, w, ban, pen, xway = false, roadOK = null, prefer = null) => {
    if (from === to) return [];
    // 与通用 findPath 一致：状态保留有向入边，否则转向限制会让节点去重丢掉合法解。
    const T = nodes[to], minW = Math.min(...Object.values(w).filter(v => typeof v === 'number' && v > 0));
    const hf = (n) => Math.hypot(nodes[n].x - T.x, nodes[n].z - T.z) * minW * (prefer ? 0.75 : 1) * (coverMode ? 0.55 : 1);
    return search(from, to, hf, (current, e, dirSign, node, inEdge) => {
      const eid = e.id;
      if (ban && ban.has(eid)) return Infinity;
      // 单向匝道不通行公交；环岛是可通行的地面路，且连续折线不按独立路口计罚。
      const ring = e.roundaboutRole === 'ring';
      const mw = xway && e.gradeSep;   // BRT 快线可走快速路主线和匝道
      if ((e.closed && !mw) || (e.busForbidden && !mw) || (e.oneway && !ring && !mw) || !city.canTraverse(e, dirSign)) return Infinity;
      if (roadOK && !roadOK(e)) return Infinity; // 包括 ban 解除后的基准路径，绝不回退进窄路。
      if (needClear && e.heightLimit != null && e.heightLimit < needClear) return Infinity;
      if (inEdge >= 0 && !city.canTurn(node, inEdge, e)) return Infinity;
      const old = e.style === 'old' && e.cls === 'branch' && w.branch > 1 ? 3 : 1;
      return current + e.length * (w[e.cls] || 1) * old * (!ring && !mw && e.outer && !e.urbanLink && !w.rural ? 25 : 1) * (pen ? 1 + pen * Math.min(useCnt[eid], 6) : 1) * (prefer && prefer.has(eid) ? 0.75 : 1) * coverK(e, eid) + (ring || mw ? 0 : 25);
    });
  };
  const planSegment = (from, to, w, ban, pen, xway, roadOK, keepBan = false, prefer = null) => {
    // 环线必须保留 ban，避免回程沿原路倒推并在相消步骤中把整个环抵消掉；
    // 非环线以“无 ban 且无跨线共用惩罚”的同准入路径为基准，给绕行设上限 max(80m, 10%)。
    const baseBan = keepBan ? ban : null;
    const cm = coverMode; coverMode = false;            // 基准路径不带覆盖偏好
    let baseline = path(from, to, w, baseBan, 0, xway, roadOK, prefer);
    if (!baseline && baseBan) baseline = path(from, to, w, null, 0, xway, roadOK, prefer);
    coverMode = cm;
    if (!baseline) return null;
    let p = path(from, to, w, ban, pen, xway, roadOK, prefer);
    if (!p) p = baseline;
    else {
      const actual = pathLength(p), shortest = pathLength(baseline);
      if (actual > shortest + Math.max(80, shortest * (coverMode ? 0.3 : 0.1))) p = baseline;
    }
    return p;
  };
  const lines = [];
  const calculateLine = (def) => {
    const w0 = def.xway ? WEIGHTS.brtx : WEIGHTS[def.prof || def.type] || WEIGHTS.normal;
    // 修复轮 3（S19）：rural = 允许走郊野断面的道路而不加 25 倍惩罚。城边的支线（37、39 路等）以前为了躲开一小段
    // 郊野路要绕出两三倍的路；它们本来就在城乡结合部，走这些路是合理的。层级、班次不变（不同于 prof:'suburb'）。
    const w = def.rural ? { ...w0, rural: true } : w0;
    const trolley = TROLLEY_LINES.includes(def.name) && !def.loop;
    const strictWide = trolley || def.type === 'brt';       // 无轨、BRT：任何情况下都不进单车道支路
    const pen = def.type === 'brt' ? 0 : def.type === 'express' || def.type === 'bridge' || def.prof ? 0.15 : 0.55;
    // 修复轮 1（S08/S12）：除社区线外一律“宽路优先”——途经点吸附到有双车道的路口，寻路先禁用单车道支路；
    // 只有某一段宽路走不通、或比不限路宽多绕 35% 以上时，这一段才退回原来的走法。
    const plan = (snapMap, roadOK, detour) => {
      const wps = def.via.map(v => Array.isArray(v) ? v.join(',') : v).map(k => { if (snapMap[k] == null || snapMap[k] < 0) throw new Error('bad POI ' + k); return snapMap[k]; });
      if (def.loop) wps.push(wps[0]);
      const all = [], ban = new Set();
      for (let k = 0; k < wps.length - 1; k++) {
        let p = planSegment(wps[k], wps[k + 1], w, ban, pen, !!def.xway, roadOK, !!def.loop);
        if (roadOK && !strictWide && (!p || detour < Infinity)) {
          const q = planSegment(wps[k], wps[k + 1], w, ban, pen, !!def.xway, null, !!def.loop);
          if (!p || (q && pathLength(p) > pathLength(q) * detour + 250)) p = q;
        }
        if (!p) throw new Error(`no path for ${def.name} via segment ${k}: ${String(def.via[k])} -> ${String(def.via[k + 1])}`);
        all.push(...p); for (const l of p) ban.add(l.edge);
      }
      let out = [];
      for (const l of all) { const t = out[out.length - 1]; if (t && t.edge === l.edge && t.dirSign === -l.dirSign) out.pop(); else out.push(l); }
      // 修复轮 1（S20）：环线的起点如果在一条岔路里，开头出岔路、结尾又原路进岔路，这段去回各走一遍的路直接去掉
      if (def.loop) while (out.length > 2 && out[0].edge === out[out.length - 1].edge && out[0].dirSign === -out[out.length - 1].dirSign) out = out.slice(1, -1);
      // 中途为了够一个途经点而“进去再原路出来”的小回环（1.2 km 以内）也去掉：车从岔口直接往前走
      else for (let i = 1; i < out.length - 1; i++) {
        let j = -1, len = 0, same = false;
        for (let k = i + 1; k < out.length - 1; k++) { len += edges[out[k].edge].length; if (len > 1200) break; if (out[k].edge === out[i].edge) { j = k; same = out[k].dirSign === out[i].dirSign; break; } }
        if (j > 0) { out.splice(i, same ? j - i : j - i + 1); i--; }   // 同向再走一遍＝绕了一圈：留后一次；反向＝进去又出来：两次都去掉
      }
      return { legs: out, wps };
    };
    const narrowShare = (ls) => { let n = 0, t = 0; for (const l of ls) { const e = edges[l.edge], len = city.usableLength(e); t += len; if (isNarrowBusRoad(e)) n += len; } return t ? n / t : 0; };
    let R, feeder = false;
    coverMode = !!def.cover;
    needClear = def.type === 'tourist' || TROLLEY_LINES.includes(def.name) ? TALL_BUS_CLEARANCE : 0;
    if (strictWide) R = plan(namedWide, longBusRoadOK, Infinity);
    else if (def.type === 'community') R = plan(named, null, 1);
    // 修复轮 3（S19）：direct = 不做“宽路优先”，途经点吸附到最近的路口、走最短路。给城边的短支线用：
    // 这些片区宽路稀，宽路优先会让车为了多走几百米双车道路绕出一倍的里程。支路占比高时按支线配 8 米车。
    else if (def.direct) { R = plan(named, null, 1); feeder = narrowShare(R.legs) > 0.25; }
    else {
      // 普通线如果按原走法有四分之一以上在单车道支路上，说明它本来就是服务支路片区的支线：保留走法，配 8 米车、加密班次。
      const major = def.type !== 'normal' || TRUNK_LINES.has(def.name);
      const wide = plan(major ? namedTrunk : namedNear, longBusRoadOK, def.type === 'tourist' ? Infinity : major ? 2.2 : 1.7);
      const any = def.type === 'normal' && !def.prof && !major ? plan(named, null, 1) : null;
      if (any && narrowShare(any.legs) > 0.25 && narrowShare(wide.legs) > 0.12) { R = any; feeder = true; }
      else R = wide;
    }
    coverMode = false; needClear = 0;
    let legs = R.legs; const wps = R.wps, roadOK = strictWide ? longBusRoadOK : null;
    if (ALL_STOP(def)) for (const l of legs) useCnt[l.edge] += 1;
    let legsBack = def.loop ? [] : reverseLegs(legs);
    if (def.xway && !def.loop) {
      // 匝道和主线分幅单向：回程不能把去程倒过来，要按反向途经点另算一遍
      // 修复轮 1（B06）：回程优先走去程走过的地面道路（代价打七五折），两个方向才会用同一批站、同一个总站
      // 只在不比“各走各的”多绕 8% 以上时采用，否则沿用独立计算的回程
      const rw = wps.slice().reverse(), same = new Set(legs.filter(l => !edges[l.edge].gradeSep).map(l => l.edge));
      const planBack = (prefer) => {
        const back = [];
        for (let k = 0; k < rw.length - 1; k++) {
          const p = planSegment(rw[k], rw[k + 1], w, null, pen, true, roadOK, false, prefer);
          if (!p) throw new Error(`no return path for ${def.name} via segment ${k}`);
          back.push(...p);
        }
        return back;
      };
      const plain = planBack(null), shared = planBack(same);
      legsBack = pathLength(shared) <= pathLength(plain) * 1.08 ? shared : plain;
    }
    return { feeder, legs, legsBack };
  };

  // 只复用固定线路选出的有向边。实际运营的寻路、拥堵、站台及班次仍根据当前世界计算。
  // 正反方向一起保留；绝不把高架、单向匝道的返程简单反转。
  if (record) record.routes = {};
  const encode = legs => legs.map(l => (l.edge + 1) * l.dirSign);
  const decode = codes => codes.map(code => {
    const edge = Math.abs(code) - 1, dirSign = Math.sign(code);
    checkPlan(edges[edge] && city.canTraverse(edges[edge], dirSign), '公交道路方向');
    return { edge, dirSign };
  });
  const makeLine = (def, li) => {
    let route;
    if (routes) {
      const row = routes[def.name];
      checkPlan(row?.[0] === li, '公交线路编号');
      const legs = decode(row[2]);
      route = { feeder: !!row[1], legs, legsBack: row[3] ? decode(row[3]) : def.loop ? [] : reverseLegs(legs) };
    } else route = calculateLine(def);
    const { feeder, legs, legsBack } = route;
    if (record) record.routes[def.name] = [li, +feeder, encode(legs), def.xway ? encode(legsBack) : null];
    const trolley = TROLLEY_LINES.includes(def.name) && !def.loop;
    // 线路层级：决定发车间隔、运营时间和配车
    const tier = def.type === 'brt' ? (def.xway ? 'brtx' : 'brt') : def.prof === 'airport' ? 'airport' : def.prof === 'suburb' ? 'suburb'
      : def.type !== 'normal' ? def.type : TRUNK_LINES.has(def.name) ? 'trunk' : feeder ? 'feeder' : 'normal';
    const line = { id: li, name: def.name, type: def.type, tier, feeder, xway: !!def.xway, prof: def.prof || null, stopPolicy: def.stopPolicy || null, role: def.role || '', via: def.via,
      color: def.type === 'normal' ? LINE_COLORS[li % LINE_COLORS.length] : TYPE_COLOR[def.type], legs, legsBack, stops: [], stopsBack: [], loop: !!def.loop,
      headway: TIER_HEADWAY[tier] ?? HEADWAY[def.type], trolley };
    return line;
  };
  for (const [li, def] of BUS_LINES.entries()) {
    if (li % 20 === 0) yield [.06 + .43 * li / BUS_LINES.length, '主城公交线路'];
    lines.push(makeLine(def, li));
  }
  yield [.49, '沿线公交站台'];
  // 各边被线路使用的方向
  const dirUsed = new Set(), K = (eid, d) => eid * 2 + (d > 0 ? 1 : 0);
  for (const L of lines) for (const l of [...L.legs, ...L.legsBack]) dirUsed.add(K(l.edge, l.dirSign));

  // ---- 站点（成对） ----
  const stops = [];
  const byKey = new Map();
  const listAt = (eid, d) => byKey.get(K(eid, d)) || [];
  const geomAt = (e, d, s) => {
    const c = city.laneCenter(e, d, e.lanes - 1, s), off = e.laneWidth / 2 + 2.2 + (e.bikeW || 0);
    return { x: c.x - Math.cos(c.h) * off, z: c.z + Math.sin(c.h) * off, h: c.h };
  };
  const mk = (e, d, s) => {
    const g = geomAt(e, d, s);
    const st = { id: stops.length, name: '', edge: e.id, dirSign: d, s, h: g.h, x: g.x, z: g.z, lines: [], bay: e.cls === 'arterial', zone: 'residential', pair: -1, major: 0 };
    stops.push(st); const k = K(e.id, d); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(st);
    return st;
  };
  // 新站可行性：不与同向已有站过近（直线 200m 内且朝向相近）
  const tooClose = (x, z, h, lim) => {
    for (const o of stops) { if (Math.abs(o.x - x) > lim || Math.abs(o.z - z) > lim) continue; if (Math.hypot(o.x - x, o.z - z) < lim && Math.cos(o.h - h) > -0.3) return true; }
    return false;
  };
  const placePair = (e, d, s) => {
    const U = city.usableLength(e);
    const g = geomAt(e, d, s);
    if (tooClose(g.x, g.z, g.h, 210)) return null;
    const a = mk(e, d, s);
    if (dirUsed.has(K(e.id, -d))) { const b = mk(e, -d, U - s); a.pair = b.id; b.pair = a.id; }
    return a;
  };
  // 一条线路沿途站点（按行驶顺序）
  const lineStopsOn = (L, legs) => {
    const cnt = new Map(); for (const l of legs) cnt.set(l.edge, (cnt.get(l.edge) || 0) + 1);
    const out = [], seen = new Set();
    for (const l of legs) {
      const kk = K(l.edge, l.dirSign);
      if (seen.has(kk)) continue; seen.add(kk);
      const list = listAt(l.edge, l.dirSign).slice().sort((p, q) => p.s - q.s);
      for (const st of list) out.push(st);
    }
    return out;
  };
  // 首末站：线路两端可用边上若无站则新建
  const ensureEnds = (L, P) => {
    const cnt = new Map(); for (const l of L.legs) cnt.set(l.edge, (cnt.get(l.edge) || 0) + 1);
    if (L.loop) return;
    for (let k = L.legs.length - 1; k >= 0; k--) {
      const l = L.legs[k], e = edges[l.edge]; if (!okEdge(e) || cnt.get(e.id) !== 1) continue;
      const U = city.usableLength(e), EG = endGap(e), here = listAt(e.id, l.dirSign);
      if (here.some(st => st.s > U - 140)) break;
      const seq = lineStopsOn(L, L.legs), last = seq[seq.length - 1];
      const g = geomAt(e, l.dirSign, U - EG);
      if (last && Math.hypot(last.x - g.x, last.z - g.z) < Math.min(P.gap, 400) * 0.6) break;
      const a = mk(e, l.dirSign, U - EG);
      if (dirUsed.has(K(e.id, -l.dirSign))) { const b = mk(e, -l.dirSign, EG); a.pair = b.id; b.pair = a.id; }
      break;
    }
    for (let k = 0; k < L.legs.length; k++) {
      const l = L.legs[k], e = edges[l.edge]; if (!okEdge(e) || cnt.get(e.id) !== 1) continue;
      const EG = endGap(e), here = listAt(e.id, l.dirSign);
      if (here.some(st => st.s < 160)) break;
      const seq = lineStopsOn(L, L.legs), first = seq[0];
      const g = geomAt(e, l.dirSign, EG + 10);
      if (first && Math.hypot(first.x - g.x, first.z - g.z) < Math.min(P.gap, 400) * 0.6) break;
      const a = mk(e, l.dirSign, EG + 10);
      if (dirUsed.has(K(e.id, -l.dirSign))) { const b = mk(e, -l.dirSign, city.usableLength(e) - EG - 10); a.pair = b.id; b.pair = a.id; }
      break;
    }
  };
  // context线先找沿线真实目的地；只在可停靠非桥非封闭路段，且离路口保留endGap。
  // 复用附近同向站；不能安全靠近的目的地不强行造站，保持成对和全站停规则。
  const seedContextStops = (L, cnt) => {
    const anchors = L.via.filter(v => typeof v === 'string').map(k => POIS[k]).filter(Boolean);
    anchors.push(...(metro?.stations || []));
    // OUTER是手工指定的真实聚落/园区中心；_zoneDefs还含700m命名采样，不能全当出行锚点。
    anchors.push(...OUTER.filter(z => ['station', 'school', 'industrial'].includes(z.type)));
    for (const p of anchors) {
      let best = null, bd = 320;
      for (const l of L.legs) {
        const e = edges[l.edge]; if (!okEdge(e) || cnt.get(e.id) !== 1) continue;
        const U = city.usableLength(e), EG = endGap(e), a = geomAt(e, l.dirSign, 0), b = geomAt(e, l.dirSign, U);
        const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const s = Math.max(EG, Math.min(U - EG, t * U)), g = geomAt(e, l.dirSign, s), d = Math.hypot(p.x - g.x, p.z - g.z);
        if (d < bd) { bd = d; best = { e, dir: l.dirSign, s, g }; }
      }
      if (!best) continue;
      const nearby = stops.some(st => Math.hypot(st.x - best.g.x, st.z - best.g.z) < 280 && Math.cos(st.h - best.g.h) > 0.3);
      if (!nearby) placePair(best.e, best.dir, best.s);
    }
  };
  // 普通线路依次布站（重要线路在前）
  const order = lines.filter(ALL_STOP).sort((p, q) => (p.type === 'normal' && !p.prof ? 0 : 1) - (q.type === 'normal' && !q.prof ? 0 : 1) || p.id - q.id);
  for (const L of order) {
    const P = PROFILE[L.prof || L.type] || PROFILE.normal;
    const cnt = new Map(); for (const l of L.legs) cnt.set(l.edge, (cnt.get(l.edge) || 0) + 1);
    const contextual = L.stopPolicy === 'context';
    if (contextual) seedContextStops(L, cnt);
    // 沿线累计距离；起点处先放首站
    let since = P.sp;   // 距上一站
    for (let k = 0; k < L.legs.length; k++) {
      const l = L.legs[k], e = edges[l.edge], U = city.usableLength(e);
      const usable = okEdge(e) && cnt.get(e.id) === 1;
      const here = usable ? listAt(e.id, l.dirSign).slice().sort((p, q) => p.s - q.s) : [];
      let pos = 0;   // 当前在本边上的 s
      const nextExisting = () => here.find(st => st.s > pos + 1);
      while (true) {
        const ex = nextExisting();
        const local = contextual ? geomAt(e, l.dirSign, Math.min(U, pos + Math.max(0, P.sp - since))) : null;
        const spacing = contextual ? contextStopProfile(city, local.x, local.z, metro) : P;
        const want = pos + Math.max(0, spacing.sp - since);
        if (ex && ex.s <= want + 120) { since = 0; pos = ex.s; continue; }   // 复用已有站
        const EG = endGap(e);
        if (!usable || want > U - EG) break;
        let s = Math.max(EG, want);
        if (ex && ex.s - s < spacing.gap) { since += ex.s - pos; pos = ex.s; since = 0; continue; }
        // 下一边上已有站离得太近也跳过
        const st = placePair(e, l.dirSign, s);
        if (st) { here.push(st); here.sort((p, q) => p.s - q.s); since = 0; pos = s; }
        else { since += 60; pos = s + 60; if (pos > U - EG) break; }
      }
      since += Math.max(0, U - pos) + (k + 1 < L.legs.length ? 20 : 0);
    }
    ensureEnds(L, P);
  }
  for (const L of lines) if (!ALL_STOP(L)) ensureEnds(L, PROFILE[L.prof || L.type]);
  // ---- 修复轮 1（S18）地铁接驳：车站 300 m 内没有公交站、但有线路从旁边经过的，在离站最近的路段补一对站 ----
  for (const ms of (metro && metro.stations) || []) {
    if (stops.some(st => Math.hypot(st.x - ms.x, st.z - ms.z) < 300)) continue;
    let best = null, bd = 300;
    for (const e of edges) {
      const A = nodes[e.a], B = nodes[e.b];
      if (Math.min(A.x, B.x) > ms.x + 320 || Math.max(A.x, B.x) < ms.x - 320 || Math.min(A.z, B.z) > ms.z + 320 || Math.max(A.z, B.z) < ms.z - 320) continue;
      // 地铁口的站允许设在稍短的路段上（可用长度 ≥ 44 m，站设在正中，两头各留 ≥ 22 m）
      if (e.closed || e.bridge || e.roundaboutRole === 'ring' || city.usableLength(e) < 44) continue;
      for (const d of [1, -1]) {
        if (!dirUsed.has(K(e.id, d))) continue;
        const U = city.usableLength(e), EG = Math.min(endGap(e), U / 2), a = geomAt(e, d, 0), b = geomAt(e, d, U);
        const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((ms.x - a.x) * dx + (ms.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const sPos = Math.max(EG, Math.min(U - EG, t * U)), g = geomAt(e, d, sPos), dist = Math.hypot(ms.x - g.x, ms.z - g.z);
        if (dist < bd) { bd = dist; best = { e, d, s: sPos }; }
      }
    }
    if (best) placePair(best.e, best.d, best.s);
  }
  // 修复轮 3（S23）：没有对向站、但对向其实有线路经过的站，补上对向站（对向没有任何线路的，建完后标成“单向站”）
  for (const st of stops.slice()) {
    if (st.dead || st.pair >= 0 || !dirUsed.has(K(st.edge, -st.dirSign))) continue;
    const e = edges[st.edge], U = city.usableLength(e), s2 = U - st.s, g = geomAt(e, -st.dirSign, s2);
    const opp = listAt(e.id, -st.dirSign).filter(o => !o.dead && o.pair < 0).sort((p, q) => Math.abs(p.s - s2) - Math.abs(q.s - s2))[0];
    if (opp) { st.pair = opp.id; opp.pair = st.id; continue; }      // 对面本来就有一个没配对的站：直接配成一对
    if (listAt(e.id, -st.dirSign).length || tooClose(g.x, g.z, g.h, 210)) continue;
    const b = mk(e, -st.dirSign, s2); st.pair = b.id; b.pair = st.id;
  }
  // 修复轮 3（S18 余）：每个地铁站 300 m 内最近的那个公交站打上 metroFeed 标记，下面“合并过近的站”时优先保留它
  // （哪怕旁边是某条线的首末站）。新增线路后，东环北路站唯一的接驳站就是这样被 230 m 外的一个首末站挤掉的。
  for (const ms of (metro && metro.stations) || []) {
    let best = null, bd = 300;
    for (const st of stops) { if (st.dead) continue; const d = Math.hypot(st.x - ms.x, st.z - ms.z); if (d < bd) { bd = d; best = st; } }
    if (best) { best.metroFeed = true; if (best.pair >= 0) stops[best.pair].metroFeed = true; }
  }
  // ---- 修复轮 1（B05）合并过近的站 ----
  // 以前各线的首末站是各建各的，别的线路过时就会连着停两三个相距不到 200 m 的站（最近 66 m）。
  // 现在沿每条全站停线路检查相邻站的里程，小于 MIN_GAP 的去掉一个（连同对向站）：
  // 优先保留线路首末站、地铁站旁的站、经过线路多的站。
  {
    const lineUse = new Map();
    for (const L of lines) { const seen = new Set(); for (const l of [...L.legs, ...L.legsBack]) { const k = K(l.edge, l.dirSign); if (!seen.has(k)) { seen.add(k); lineUse.set(k, (lineUse.get(k) || 0) + 1); } } }
    const seqS = (legs) => {
      const out = [], seen = new Set(); let s = 0;
      for (const l of legs) {
        const kk = K(l.edge, l.dirSign), e = edges[l.edge];
        if (!seen.has(kk)) { seen.add(kk); const pad = (e.length - city.usableLength(e)) / 2; for (const st of listAt(l.edge, l.dirSign).slice().sort((p, q) => p.s - q.s)) out.push({ st, s: s + pad + st.s }); }
        s += e.length;
      }
      out.total = s;
      return out;
    };
    const drop = (st) => { const l = byKey.get(K(st.edge, st.dirSign)), i = l ? l.indexOf(st) : -1; if (i >= 0) l.splice(i, 1); st.dead = true; };
    const nearMetro = (st) => ((metro && metro.stations) || []).some(m => Math.hypot(m.x - st.x, m.z - st.z) < 200);
    for (let pass = 0; pass < 10; pass++) {
      const ends = new Set();
      for (const L of lines) { if (L.loop) continue; for (const legs of [L.legs, L.legsBack]) { const q = seqS(legs); if (q.length) { ends.add(q[0].st.id); ends.add(q[q.length - 1].st.id); } } }
      const score = (st) => (st.metroFeed ? 150 : 0) + (ends.has(st.id) || ends.has(st.pair) ? 100 : 0) + (nearMetro(st) ? 20 : 0) + (lineUse.get(K(st.edge, st.dirSign)) || 0) + (st.pair >= 0 ? 0.5 : 0);
      let n = 0;
      const judge = (a, b) => { if (a === b || a.dead || b.dead) return; const v = score(a) >= score(b) ? b : a; drop(v); if (v.pair >= 0) drop(stops[v.pair]); n++; };
      for (const L of lines) {
        if (!ALL_STOP(L)) continue;
        const lim = L.type === 'community' ? 200 : MIN_GAP;
        for (const legs of L.loop ? [L.legs] : [L.legs, L.legsBack]) {
          const q = seqS(legs);
          for (let i = 1; i < q.length; i++) if (q[i].s - q[i - 1].s < lim) judge(q[i - 1].st, q[i].st);
          if (L.loop && q.length > 2 && q.total - q[q.length - 1].s + q[0].s < lim) judge(q[q.length - 1].st, q[0].st);
        }
      }
      if (!n) break;
    }
  }
  yield [.62, '公交停站顺序'];
  // ---- 线路停靠序列 ----
  for (const L of lines) {
    if (ALL_STOP(L)) {
      L.stops = lineStopsOn(L, L.legs).map(s => s.id);
      if (!L.loop) L.stopsBack = lineStopsOn(L, L.legsBack).map(s => s.id);
    }
  }
  // 站点重要度：线路数
  for (const L of lines) for (const id of [...L.stops, ...L.stopsBack]) stops[id].major++;
  // 快线：在沿途站中按大站间距挑选（优先换乘多的站）
  for (const L of lines) {
    if (ALL_STOP(L)) continue;
    const P = PROFILE[L.prof || L.type];
    const pick = (legs, allow = null) => {
      const seqAll = lineStopsOn(L, legs);
      const seq = allow ? seqAll.filter((st, i) => i === 0 || i === seqAll.length - 1 || allow(st)) : seqAll;
      if (!seq.length) return [];
      // 累计里程
      const sAt = new Map(); let s = 0;
      for (const l of legs) { const e = edges[l.edge]; for (const st of listAt(l.edge, l.dirSign)) sAt.set(st.id, s + st.s); s += city.usableLength(e) + 20; }
      const out = [seq[0]];
      let i = 1;
      while (i < seq.length) {
        const base = sAt.get(out[out.length - 1].id);
        // 窗口 [gap, gap*1.8] 内选最重要的站
        let best = null;
        for (let j = i; j < seq.length; j++) {
          const d = sAt.get(seq[j].id) - base;
          if (d < (allow ? P.gap * 0.8 : P.gap)) continue;
          if (d > P.sp * 1.6 && best) break;
          if (!best || seq[j].major + (seq[j].landmark ? 2 : 0) > best.major + (best.landmark ? 2 : 0)) best = seq[j];
          if (d > P.sp * 1.6) break;
        }
        if (!best) break;
        out.push(best); i = seq.indexOf(best) + 1;
      }
      const last = seq[seq.length - 1];
      if (out[out.length - 1] !== last) { if (sAt.get(last.id) - sAt.get(out[out.length - 1].id) < P.gap * 0.5 && out.length > 1) out.pop(); out.push(last); }
      return out.map(st => st.id);
    };
    L.stops = pick(L.legs);
    if (L.xway && !L.loop) {
      // 修复轮 1（B06）BRT 快线：上下匝道分幅，两个方向的地面路段不完全重合。中途站只从“两个方向都经过”的成对站里挑，
      // 首末站各用各自方向路径上的第一个/最后一个站（同一枢纽的不同站台，站名相同）。
      const seqB = lineStopsOn(L, L.legsBack), ordB = new Map(seqB.map((st, i) => [st.id, i]));
      L.stops = pick(L.legs, st => st.pair >= 0 && ordB.has(st.pair));
      const back = new Set(L.stops.map(id => stops[id].pair).filter(id => id >= 0 && ordB.has(id)));
      if (seqB.length) { back.add(seqB[0].id); back.add(seqB[seqB.length - 1].id); }
      L.stopsBack = [...back].sort((p, q) => ordB.get(p) - ordB.get(q));
      // 首末站如果和相邻的中途站挨得太近（不同站台），去掉那个中途站及其对向站
      const tooNear = (a, b) => Math.hypot(stops[a].x - stops[b].x, stops[a].z - stops[b].z) < P.gap * 0.6;
      const prune = (ids, other) => {
        for (const [e, n] of [[0, 1], [ids.length - 1, ids.length - 2]]) {
          if (ids.length > 2 && stops[ids[e]].pair !== undefined && tooNear(ids[e], ids[n]) && !other.includes(stops[ids[e]].pair)) {
            const victim = ids[n], pr = stops[victim].pair; ids.splice(n, 1); const k = other.indexOf(pr); if (k > 0 && k < other.length - 1) other.splice(k, 1);
          }
        }
      };
      prune(L.stopsBack, L.stops); prune(L.stops, L.stopsBack);
    } else if (!L.loop) {
      // 回程：选同一批站的对向站（若无对向站则按回程重新挑选）
      // 修复轮 1（B06）：以前只要有一个对向站不在回程路径上，就整条回程重新挑站，B4、B5 因此去 6 站回 7 站、去 3 站回 6 站。
      // 现在逐站对应：对向站在回程路径上就用它；不在（匝道分幅）就取回程路径上离去程站最近的站（450 m 内）。
      const seqB = lineStopsOn(L, L.legsBack), ordB = new Map(seqB.map((st, i) => [st.id, i]));
      const back = [];
      for (const id of L.stops.slice().reverse()) {
        const f = stops[id];
        let pid = f.pair >= 0 && ordB.has(f.pair) ? f.pair : -1;
        if (pid < 0) { let bd = 450; for (const st of seqB) { const d = Math.hypot(st.x - f.x, st.z - f.z); if (d < bd) { bd = d; pid = st.id; } } }
        if (pid >= 0 && !back.includes(pid)) back.push(pid);
      }
      back.sort((p, q) => ordB.get(p) - ordB.get(q));
      L.stopsBack = back.length >= 2 ? back : pick(L.legsBack);
      // 回程补到的站如果有对向站在去程路径上，去程也停，保证两个方向站数一致
      const seqF = lineStopsOn(L, L.legs), ordF = new Map(seqF.map((st, i) => [st.id, i]));
      for (const id of L.stopsBack) { const pr = stops[id].pair; if (pr >= 0 && ordF.has(pr) && !L.stops.includes(pr)) L.stops.push(pr); }
      L.stops.sort((p, q) => ordF.get(p) - ordF.get(q));
    }
  }
  // ---- 修复轮 1（S21）裁掉首站之前、末站之后没有站的路径 ----
  for (const L of lines) {
    if (L.loop) continue;
    const trim = (legs, ids) => {
      if (!ids.length || !legs.length) return legs;
      const f = stops[ids[0]], l = stops[ids[ids.length - 1]];
      const i0 = legs.findIndex(g => g.edge === f.edge && g.dirSign === f.dirSign);
      let i1 = -1; for (let i = legs.length - 1; i >= 0; i--) if (legs[i].edge === l.edge && legs[i].dirSign === l.dirSign) { i1 = i; break; }
      return i0 < 0 || i1 < i0 ? legs : legs.slice(i0, i1 + 1);
    };
    L.legs = trim(L.legs, L.stops); L.legsBack = trim(L.legsBack, L.stopsBack);
  }
  // 道路适应性按最终走向统计；按可配车长微调间隔，保证车小了运力不掉
  for (const L of lines) {
    L.roadStats = lineRoadStats(city, L);
    const ml = L.roadStats.maxBusLength;
    if (L.tier === 'normal' || L.tier === 'trunk' || L.tier === 'suburb') {
      if (ml === 8) L.headway = Math.round(L.headway * 0.7 / 30) * 30;
      else if (ml === 10.5) L.headway = Math.round(L.headway * 0.9 / 30) * 30;
    }
  }
  for (const L of lines) for (const id of [...L.stops, ...L.stopsBack]) if (!stops[id].lines.includes(L.id)) stops[id].lines.push(L.id);
  // BRT 站台：BRT 线路停靠的站升级为加长站台（world 中渲染为封闭式站廊），并固定为港湾站
  for (const L of lines) if (L.type === 'brt') for (const id of [...L.stops, ...L.stopsBack]) { stops[id].brt = true; stops[id].bay = true; }
  // BRT 走廊：按行驶方向标记（brtDir bit0 = a→b，bit1 = b→a），该方向最外侧车道渲染为 BRT 专用道
  for (const L of lines) if (L.type === 'brt') {
    const mark = (l) => { const e = edges[l.edge]; if (e.closed || e.gradeSep) return; e.brt = true; e.brtDir = (e.brtDir || 0) | (l.dirSign > 0 ? 1 : 2); };
    for (const l of L.legs) mark(l);
    if (L.legsBack) for (const l of L.legsBack) mark(l); else for (const l of L.legs) mark({ edge: l.edge, dirSign: -l.dirSign });
  }

  // ---- 修复轮 1（S02）：公交专用道只划在公交够密的路段 ----
  // 以前所有主干路一律划专用道（278 km），其中 44 km 根本没有公交线。现在按高峰每小时每方向的车次算：
  // ≥ 8 车次/h 才保留；同一条路上被夹在两段专用道中间、有公交的短路段补上；连起来不足 400 m 的零碎专用道取消。BRT 走廊始终保留。
  {
    const flow = new Float32Array(edges.length * 2);
    for (const L of lines) {
      const perH = 3600 / ((L.headway || 600) * 0.8);
      for (const l of L.legs) flow[l.edge * 2 + (l.dirSign > 0 ? 0 : 1)] += perH;
      if (L.legsBack && L.legsBack.length) for (const l of L.legsBack) flow[l.edge * 2 + (l.dirSign > 0 ? 0 : 1)] += perH;
      else if (!L.loop) for (const l of L.legs) flow[l.edge * 2 + (l.dirSign > 0 ? 1 : 0)] += perH;
    }
    const f = (e) => Math.max(flow[e.id * 2], flow[e.id * 2 + 1]);
    let before = 0, after = 0;
    for (const e of edges) { if (!e.busLane) continue; before += e.length; e.busFlow = Math.round(f(e)); if (!e.brt && f(e) < 8) e.busLane = false; }
    const touches = (n, e) => nodes[n].edges.some(id => id !== e.id && edges[id].busLane && edges[id].name === e.name);
    for (let pass = 0; pass < 2; pass++) for (const e of edges) {
      if (e.busLane || e.cls !== 'arterial' || e.closed || e.gradeSep || e.legacyClosedClass || f(e) < 2 || e.length > 320) continue;
      if (touches(e.a, e) && touches(e.b, e)) e.busLane = true;
    }
    const seen = new Set();
    for (const e0 of edges) {
      if (!e0.busLane || seen.has(e0.id)) continue;
      const comp = [], q = [e0]; seen.add(e0.id); let len = 0, brt = false;
      while (q.length) { const e = q.pop(); comp.push(e); len += e.length; brt = brt || !!e.brt; for (const n of [e.a, e.b]) for (const id of nodes[n].edges) { const o = edges[id]; if (o.busLane && o.name === e.name && !seen.has(id)) { seen.add(id); q.push(o); } } }
      if (len < 400 && !brt) for (const e of comp) e.busLane = false;
    }
    for (const e of edges) if (e.busLane) after += e.length;
    city.busLaneStats = { beforeKm: +(before / 1000).toFixed(1), afterKm: +(after / 1000).toFixed(1) };
  }

  // ---- 去掉无线路的站并重新编号 ----
  const keep = stops.filter(s => s.lines.length);
  const remap = new Map(keep.map((s, i) => [s.id, i]));
  keep.forEach((s, i) => { s.pair = remap.has(s.pair) ? remap.get(s.pair) : -1; s.id = i; delete s.major; });
  for (const L of lines) { L.stops = L.stops.map(id => remap.get(id)); L.stopsBack = L.stopsBack.map(id => remap.get(id)); }
  city.stops.length = 0; city.stops.push(...keep);
  city.lines.length = 0; city.lines.push(...lines);
  nameStops(city, metro);
  installPeakExpress(city);
  // 先固定九线版旧站名；新线路借用旧站作终点时，不得把同站改名成附近的另一个总站。
  const batches = districtBusBatches();
  for (const [i, batch] of batches.entries()) {
    yield [.74 + .24 * i / batches.length, '片区公交线路'];
    if (!batch.length) continue;
    const previousStops = city.stops.length;
    addDistrictServices(city, busReference, makeLine, geomAt, lineRoadStats, batch);
    nameStops(city, busReference, previousStops);
  }
  installLoopDirections(city, reverseLegs, geomAt, lineRoadStats);
  installTerminalHubs(city, lineRoadStats);
  // 修复轮 3（S23）：对向没有线路经过（单向环线上）的站标成“单向站”，站牌和手机里都会写明
  for (const st of city.stops) if (st.pair < 0) st.oneWay = true;
  // 修复轮 3（U17 余）：超过 8 个字的站名配一个缩写（st.short），缩写不和别的站名、别的缩写重复；同名站共用一个缩写
  {
    const taken = new Set(city.stops.map(s => s.name)), byName = new Map();
    for (const st of city.stops) {
      if (st.name.length <= STOP_NAME_MAX) continue;
      if (!byName.has(st.name)) { const sh = shortStopName(st.name, taken); taken.add(sh); byName.set(st.name, sh); }
      st.short = byName.get(st.name);
    }
  }
}

// 快15：沿 15 路至奥体中心，按游2的实际街道绕到新华路、二环路，再沿 95 路接入高新园和东港。
// 拼接锚点必须是同一侧的同一站台，而非同名站或两点间的直线。若自定义种子无法满足，保留原网。
function installPeakExpress(city) {
  const { lines, stops, edges } = city;
  const id = 121; // 预留独立编号，0…120 仍与原版一一对应
  if (lines.length !== id || lines.some(l => l.name === '快15')) return;
  const segments = [
    ['15路', ['南湖路公交总站', '晨光小区', '嘉禾中路南湖路口', '南湖路天元南大道口', '奥体中心']],
    ['游2', ['奥体中心', '百合华庭东', '锦绣府东门']],
    // 不停物流港南：站位紧贴左转路口，出站后没有足够的距离跨两条车道。
    ['95路', ['锦绣府东门', '高新园中', '东港公交总站']],
  ];
  const legs = [], ids = [];
  for (const [name, names] of segments) {
    const ref = lines.find(l => l.name === name);
    if (!ref) return;
    const selected = names.map(n => stops[ref.stops.find(s => stops[s].name === n)]);
    if (selected.some(st => !st || st.pair < 0) || (ids.length && ids.at(-1) !== selected[0].id)) return;
    const indices = selected.map(st => ref.legs.findIndex(l => l.edge === st.edge && l.dirSign === st.dirSign));
    if (indices.some((v, i) => v < 0 || (i > 0 && v <= indices[i - 1]))) return;
    const skip = ids.length ? 1 : 0; // 两段共享同一站及其路段，不能重复经过
    ids.push(...selected.slice(skip).map(st => st.id));
    legs.push(...ref.legs.slice(indices[0] + skip, indices.at(-1) + 1).map(l => ({ ...l })));
  }
  const line = {
    id, name: '快15', type: 'express', tier: 'express', pilotExpress: true,
    role: '试点 · 南湖—奥体—东港大站车', color: '#bd3e14',
    headway: HEADWAY.express, hours: [[7, 9], [17, 19]],
    loop: false, trolley: false, feeder: false, xway: false, prof: null, stopPolicy: null,
    via: ids.map(i => [stops[i].x, stops[i].z]),
    legs, legsBack: legs.slice().reverse().map(l => ({ edge: l.edge, dirSign: -l.dirSign })),
    stops: ids, stopsBack: ids.slice().reverse().map(i => stops[i].pair),
  };
  for (const [path, stations] of [[line.legs, line.stops], [line.legsBack, line.stopsBack]]) {
    let node = null, prev = null, cursor = 0;
    for (const { edge, dirSign } of path) {
      const e = edges[edge];
      if (e.closed || e.busForbidden || e.gradeSep || isNarrowBusRoad(e) || !city.canTraverse(e, dirSign)) return;
      if (prev && (node !== (dirSign > 0 ? e.a : e.b) || !city.canTurn(node, prev, e))) return;
      const st = stops[stations[cursor]];
      if (st && st.edge === edge && st.dirSign === dirSign) cursor++;
      node = dirSign > 0 ? e.b : e.a; prev = e;
    }
    if (cursor !== stations.length) return;
  }
  const rs = line.roadStats = lineRoadStats(city, line);
  if (rs.uturns || rs.xwayM || rs.maxBusLength < 10.5 || (rs.minHeightLimit != null && rs.minHeightLimit < 3.5)) return;
  lines.push(line);
  for (const sid of [...line.stops, ...line.stopsBack]) stops[sid].lines.push(line.id);
}

// ---------------- 站名 ----------------
// 修复轮 1（S22 / U17 / B05）：
//  - “公交总站”只给规划里的枢纽（POIS.terminal，700 m 内）。以前每条线的两头都叫“某某公交总站”，全网 103 个，
//    别的线中途会连着经过好几个。
//  - 同一枢纽的几组站台可以共用总站名；但同一条线连着停两个同名站时，后一个加方位（“高铁站公交枢纽东”）。
//  - 兜底站名先用“路口名”，再用“附近小区 + 方位”，最后才是“某路中段 / 甲站”。
function nameStops(city, metro, first = 0) {
  const used = new Set(city.stops.slice(0, first).map(s => s.name));
  const ZS = city._zoneDefs, zoneNamesUsed = ZS.map(() => 0);
  const { stops, edges, nodes, lines } = city;
  const setName = (st, name, zone) => { used.add(name); st.name = name; if (zone) st.zone = zone; const p = st.pair >= 0 ? stops[st.pair] : null; if (p) { p.name = name; if (zone) p.zone = zone; } };
  const center = (st) => { const p = st.pair >= 0 ? stops[st.pair] : null; return p ? [(st.x + p.x) / 2, (st.z + p.z) / 2] : [st.x, st.z]; };
  const markTerminal = (st) => { st.terminal = true; if (st.pair >= 0) stops[st.pair].terminal = true; };
  // 功能区
  for (const st of stops) {
    if (st.id < first) continue;
    const [x, z] = center(st);
    let best = -1, bd = Infinity;
    ZS.forEach((zn, k) => { const d = Math.hypot(zn.x - x, zn.z - z) / zn.r; if (d < bd) { bd = d; best = k; } });
    st.zone = bd < 1.4 ? ZS[best].type : 'residential';
  }
  // 1) 公交总站：线路首末站落在规划枢纽 700 m 内
  const POI_T = Object.entries(POIS).filter(([, p]) => p.terminal);
  for (const L of lines) {
    if (L.loop) continue;
    const ends = [[L.stops[0], L.via[0]], [L.stops[L.stops.length - 1], L.via[L.via.length - 1]], [L.stopsBack[0], L.via[L.via.length - 1]], [L.stopsBack[L.stopsBack.length - 1], L.via[0]]];
    for (const [id, key] of ends) {
      const st = stops[id]; if (!st) continue;
      markTerminal(st);
      if (st.name) continue;
      const [x, z] = center(st);
      let best = null, bd = 700;
      const own = typeof key === 'string' ? POIS[key] : null;
      if (own && own.terminal && Math.hypot(own.x - x, own.z - z) < 700) best = own;
      else for (const [, p] of POI_T) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
      // 远端站区不是站房门口的公交枢纽，不能诱导玩家走专用通道。
      if (first && best === POIS.HSR_T && z > -4600) setName(st, '高铁南广场');
      else if (best) setName(st, best.terminal);
    }
  }
  // 2) 地铁站：每座车站最近的一对站（≤320 m）
  if (metro) for (const ms of metro.stations) {
    let best = null, bd = 320;
    for (const st of stops) { const [x, z] = center(st); const d = Math.hypot(ms.x - x, ms.z - z); if (d < bd) { bd = d; best = st; } }
    if (!best) continue;
    best.metro = ms.id; if (best.pair >= 0) stops[best.pair].metro = ms.id;
    // 新线在既有社区站接驳：保留乘客熟悉的公交站名、沿线其它站的命名次序和快15的拼接锚点。
    // metro 标识仍双向生效，报站和换乘使用真实地铁站 ID，不依赖站名后缀。
    if (ms.keepFeederName && (!first || best.id < first)) continue;
    const nm = ms.name + '地铁站';
    if (!best.name && !used.has(nm)) setName(best, nm);
  }
  // 路名兜底
  const DIR4 = (dx, dz) => (Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? '东' : '西') : (dz > 0 ? '南' : '北'));
  const roadName = (st) => {
    const [x, z] = center(st);
    const e = edges[st.edge], na = nodes[e.a], nb = nodes[e.b];
    const n = Math.hypot(na.x - x, na.z - z) < Math.hypot(nb.x - x, nb.z - z) ? na : nb;
    const cands = [];
    const cross = (node) => { for (const id of node.edges) { const o = edges[id]; if (o.name !== e.name && !o.closed) cands.push(e.name + o.name + '口', o.name + e.name + '口'); } };
    cross(n); cross(n === na ? nb : na);
    cands.sort((p, q) => (p.length > 9 ? 1 : 0) - (q.length > 9 ? 1 : 0));          // 太长的路口名排后面
    // 附近小区 / 单位 + 方位
    let zb = null, zd = Infinity;
    for (const zn of ZS) { if (zn.landmark || !zn.names || !zn.names.length) continue; const d = Math.hypot(zn.x - x, zn.z - z); if (d < zd) { zd = d; zb = zn; } }
    const zoneC = [];
    if (zb && zd < Math.max(500, zb.r * 1.3)) for (const nm of zb.names) { if (/[东西南北中]$/.test(nm)) continue; const dir = DIR4(x - zb.x, z - zb.z); zoneC.push(nm + dir, nm + dir + '门'); }
    // 长路上前后都没有路口：用 420 m 内最近的另一条路的名字（“仓储前路”“仓储前路口”）
    const near = [];
    for (const o of city.edgesNear ? city.edgesNear(x, z, 420) : []) {
      if (!o || o.closed || o.name === e.name || o.gradeSep) continue;
      const A = nodes[o.a], B = nodes[o.b];
      near.push([Math.hypot((A.x + B.x) / 2 - x, (A.z + B.z) / 2 - z), o.name]);
    }
    near.sort((p, q) => p[0] - q[0]);
    const nearC = []; for (const [d, nm] of near) { if (d > 420 || nearC.length >= 12) break; if (!nearC.includes(nm)) nearC.push(nm, nm + '口', e.name + nm + '口'); }
    const short = cands.filter(c => c.length <= 9), long = [...cands.filter(c => c.length > 9), ...nearC];
    const seg = [e.name + '中段', e.name + DIR4(x - (na.x + nb.x) / 2 || 1, z - (na.z + nb.z) / 2) + '段', e.name + '东', e.name + '西', e.name + '南', e.name + '北'];
    let name = [...short, ...zoneC, ...seg, ...long].find(c => !used.has(c));
    // 郊外长路、四周什么都没有：用最近片区的名字 + 方位（2.5 km 内），再不行用“某路 N 公里”（按离市中心的距离取整）
    if (!name) {
      const far = ZS.filter(zn => zn.names && zn.names.length).map(zn => [Math.hypot(zn.x - x, zn.z - z), zn]).filter(p => p[0] < 2500).sort((p, q) => p[0] - q[0]);
      for (const [, zn] of far) { for (const nm of zn.names) { if (/[东西南北中]$/.test(nm)) continue; const d4 = DIR4(x - zn.x, z - zn.z); for (const c of [nm + d4, nm + d4 + '口', nm + d4 + '郊']) if (!used.has(c)) { name = c; break; } if (name) break; } if (name) break; }
    }
    for (let k = Math.max(1, Math.round(Math.hypot(x, z) / 1000)); !name && k < 99; k++) if (!used.has(e.name + k + '公里')) name = e.name + k + '公里';
    return name || e.name + st.id + '号站';
  };
  // 3) 地标 / 片区名
  for (const st of stops) {
    if (st.name) continue;
    const [x, z] = center(st);
    let name = null, zone = null;
    let lb = -1, ld = Infinity;
    ZS.forEach((zn, k) => { if (!zn.landmark) return; const d = Math.hypot(zn.x - x, zn.z - z); if (d < ld && zoneNamesUsed[k] < zn.names.length) { ld = d; lb = k; } });
    if (lb >= 0 && ld < ZS[lb].r) { name = ZS[lb].names[zoneNamesUsed[lb]++]; zone = ZS[lb].type; st.landmark = true; }
    else {
      let best = -1, bd = Infinity;
      ZS.forEach((zn, k) => { if (zn.landmark) return; const d = Math.hypot(zn.x - x, zn.z - z) / zn.r; if (d < bd) { bd = d; best = k; } });
      if (best >= 0 && bd < 0.8 && zoneNamesUsed[best] < ZS[best].names.length && ((st.id * 7) % 10) < 6) name = ZS[best].names[zoneNamesUsed[best]++];
    }
    if (!name || used.has(name)) { name = roadName(st); zone = null; }
    setName(st, name, zone);
  }
  // 4) 同一条线上连着两个同名站（同一枢纽的两组站台）：后一个加方位，仍重名就改用路名
  for (let pass = 0; pass < 3; pass++) {
    let n = 0;
    for (const L of lines) for (const ids of L.loop ? [L.stops] : [L.stops, L.stopsBack]) {
      for (let i = 1; i < ids.length; i++) {
        const a = stops[ids[i - 1]], b = stops[ids[i]];
        if (a.name !== b.name || a.id === b.id || a.pair === b.id) continue;
        if (a.id < first && b.id < first) continue;
        const keepB = b.id < first || (a.id >= first && i === ids.length - 1);                 // 末站保留总站名，改前一个
        const v = keepB ? a : b, o = keepB ? b : a, [vx, vz] = center(v), [ox, oz] = center(o);
        let nm = o.name + DIR4(vx - ox, vz - oz);
        if (used.has(nm)) nm = roadName(v);
        setName(v, nm); n++;
      }
    }
    if (!n) break;
  }
}
