// Chinese road direction signs: local canvas atlas, real graph destinations, chunk-owned resources.
import * as THREE from 'three';
import { GeoBuilder, hex } from './city_geo.js';

const WHITE = '#ffffff', GREEN = '#007a46', GREEN_EDGE = '#005f38', BLUE = '#0754a6';
const RED_BAND = '#bd242c', YELLOW_BAND = '#ffd52c', INK = '#171c20';
const CELL_W = 768, CELL_H = 384;
const FONT = '"Microsoft YaHei", "Noto Sans CJK SC", "PingFang SC", sans-serif';
// Transliteration only; these entries do not create destinations.
const EN = {
  // 第8轮：枢纽名拼音（入口牌“××方向”、出口预告牌）
  '绕城西': 'Raocheng Xi', '绕城西枢纽': 'Raocheng Xi Shuniu', '绕城东': 'Raocheng Dong', '绕城东枢纽': 'Raocheng Dong Shuniu', '绕城北': 'Raocheng Bei', '绕城北枢纽': 'Raocheng Bei Shuniu', '绕城南': 'Raocheng Nan', '绕城南枢纽': 'Raocheng Nan Shuniu', '学苑': 'Xueyuan', '学苑枢纽': 'Xueyuan Shuniu', '南湖枢纽': 'Nanhu Shuniu', '中环东': 'Zhonghuan Dong', '中环东枢纽': 'Zhonghuan Dong Shuniu', '站北': 'Zhanbei', '站北枢纽': 'Zhanbei Shuniu', '沿江东': 'Yanjiang Dong', '沿江东枢纽': 'Yanjiang Dong Shuniu', '沿江西': 'Yanjiang Xi', '沿江西枢纽': 'Yanjiang Xi Shuniu', '空港枢纽': 'Konggang Shuniu',
  '高铁新城': 'Gaotie Xincheng', '开发区': 'Kaifaqu', '东城': 'Dongcheng', '东港': 'Donggang',
  '空港新城': 'Konggang Xincheng', '建设路': 'Jianshe Lu', '站港高架': 'Zhangang Gaojia',
  '绕城高速': 'Raocheng Gaosu', '机场高速': 'Jichang Gaosu', '沿江高速': 'Yanjiang Gaosu',
  '科技大道': 'Keji Dadao', '光明大道': 'Guangming Dadao', '中山路': 'Zhongshan Lu',
  '东风路': 'Dongfeng Lu', '东湖路': 'Donghu Lu', '东环北路': 'Donghuan Beilu',
  '二环路': 'Erhuan Lu', '人民大道': 'Renmin Dadao', '世纪大道': 'Shiji Dadao',
  '学府大道': 'Xuefu Dadao', '新华路': 'Xinhua Lu', '和平路': 'Heping Lu',
  '滨江北路': 'Binjiang Beilu', '滨江南路': 'Binjiang Nanlu', '南湖路': 'Nanhu Lu',
  '西城大道': 'Xicheng Dadao', '中轴大道': 'Zhongzhou Dadao', '市民路': 'Shimin Lu',
  '站前大道': 'Zhanqian Dadao', '会展大道': 'Huizhan Dadao', '北岗路': 'Beigang Lu',
  '王家大道': 'Wangjia Dadao', '南郊大道': 'Nanjiao Dadao', '南郊镇环路': 'Nanjiaozhen Huanlu',
  '北岗大道': 'Beigang Dadao', '北岗镇路': 'Beigangzhen Lu', '东湖田园路': 'Donghu Tianyuan Lu',
  '中环高架': 'Zhonghuan Gaojia', '南北高架': 'Nanbei Gaojia', '机场': 'Jichang', '高铁站': 'Gaotiezhan',
  '玉带': 'Yudai', '学苑北': 'Xueyuan Bei', '大学城': 'Daxuecheng', '西城': 'Xicheng', '西郊': 'Xijiao',
  '南湖': 'Nanhu', '西南新区': 'Xinan Xinqu', '北岗': 'Beigang', '东湖产业园': 'Donghu Chanyeyuan', '东湖': 'Donghu',
  '空港': 'Konggang', '南郊': 'Nanjiao', '南苑': 'Nanyuan', '王家': 'Wangjia', '科教园': 'Kejiaoyuan',
  '世纪东路': 'Shiji Donglu', '北环路': 'Beihuan Lu', '东环路': 'Donghuan Lu', '南环路': 'Nanhuan Lu', '西环路': 'Xihuan Lu',
  '沿江西部延伸线': 'Yanjiang Xiyanxian', '沿江东部延伸线': 'Yanjiang Dongyanxian', '青年路': 'Qingnian Lu', '西郊路': 'Xijiao Lu',
};
const edgeOf = (city, id) => id != null && typeof id === 'object' ? id : city.edges[id];
const directionOf = (s) => s.dirSign ?? s.direction ?? 1;
const distanceOf = (s) => s.distanceM ?? s.distance;
const routeOf = (s) => s.routeCode ?? s.route ?? '';
const arrowOf = (s) => ['straight', 'left', 'right', 'uturn', 'merge'].includes(s) ? s : undefined;
// Only certified set-backs get an advance board. Never round or derive a distance here.
const advanceLabel = (distance) => distance === 1000 ? '1 km' : distance === 500 ? '500 m' : '';
const approachKey = (edge, dir) => `${edge}/${dir}`;
const markerNumber = n => /^\d+[A-Z]?$/.test(String(n).trim().toUpperCase()) ? String(n).trim().toUpperCase() : '';
const isExitGuide = s => s.kind === 'exit' || s.kind === 'advance';
const allows = (e, dir) => !e.removed && (!e.oneway || e.oneway === dir);
function sample(city, e, t) {
  if (city.sampleEdge) return city.sampleEdge(e, t);
  const a = city.nodes[e.a], b = city.nodes[e.b];
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
    y: (e.y0 ?? a.y ?? 0) + ((e.y1 ?? b.y ?? 0) - (e.y0 ?? a.y ?? 0)) * t };
}
function turnArrow(ax, az, bx, bz) {
  const angle = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  return Math.abs(angle) < 0.38 ? 'straight' : Math.abs(angle) > 2.65 ? 'uturn' : angle > 0 ? 'right' : 'left';
}
function exitArrow(city, s, e) {
  const interchange = (city.interchanges || []).find(i => i.id === s.interchange);
  if (!interchange) return 'straight';
  const node = s.divergeNode ?? s.targetNode ?? interchange.divergeNode;
  const ramp = (interchange.ramps || []).map(id => edgeOf(city, id)).find(q => q &&
    (q.a === node || q.b === node) && allows(q, q.a === node ? 1 : -1) && q.rampKind !== 'on');
  if (!ramp) return 'straight';
  const sg = ramp.a === node ? 1 : -1;
  // A 1 km pre-sign may sit before a curve: its arrow describes the actual local
  // diverge geometry, not the bearing from the pre-sign to the destination.
  const approach = edgeOf(city, s.approachEdge ?? ramp.allowedInEdges?.[0]) ||
    (city.nodes[node]?.edges || []).map(id => edgeOf(city, id)).find(q => q && !q.ramp &&
      q.motorway === e.motorway && allows(q, q.b === node ? 1 : -1)) || e;
  const dir = approach.b === node ? 1 : approach.a === node ? -1 : directionOf(s);
  return turnArrow(approach.dir.x * dir, approach.dir.z * dir, ramp.dir.x * sg, ramp.dir.z * sg);
}
function destinations(s, defaultArrow = 'straight') {
  return (s.destinations?.length ? s.destinations : s.name ? [s.name] : []).map(d => typeof d === 'string'
    ? { name: d, en: EN[d] || '', arrow: defaultArrow }
    : { ...d, en: d.en || EN[d.name] || '', arrow: arrowOf(d.arrow) || defaultArrow }).filter(d => d.name).slice(0, 3);
}

// Sparse blue signs only name roads physically incident to the upcoming node. No POI guesses.
function urbanSigns(city, edgeList, explicitEdges) {
  const out = [];
  for (const e of edgeList) {
    if (e.closed || e.gradeSep || e.ramp || e.outer || e.removed || e.length < 115) continue;
    if (e.cls !== 'arterial' && e.cls !== 'secondary') continue;
    for (const dir of e.oneway ? [e.oneway] : [1, -1]) {
      if (explicitEdges.has(approachKey(e.id, dir))) continue;
      const n = city.nodes[dir > 0 ? e.b : e.a];
      // One selected junction in three, and at most two approaches per junction.
      if (!n.signal || n.id % 3 !== 0) continue;
      const approaches = n.edges.map(id => city.edges[id]).filter(q => !q.closed && !q.gradeSep &&
        q.length >= 115 && (q.cls === 'arterial' || q.cls === 'secondary') && allows(q, q.b === n.id ? 1 : -1))
        .sort((a, b) => (a.cls === 'arterial' ? 0 : 1) - (b.cls === 'arterial' ? 0 : 1) || a.id - b.id).slice(0, 2);
      if (!approaches.some(q => q.id === e.id)) continue;
      const seen = new Set(), ds = [];
      for (const id of n.edges) {
        const q = city.edges[id], sg = q.a === n.id ? 1 : -1;
        if (q.id === e.id || q.closed || q.gradeSep || !q.name || !allows(q, sg)) continue;
        const arrow = turnArrow(e.dir.x * dir, e.dir.z * dir, q.dir.x * sg, q.dir.z * sg);
        if (arrow === 'uturn' || seen.has(q.name + arrow)) continue;
        seen.add(q.name + arrow); ds.push({ name: q.name, en: EN[q.name] || '', arrow, targetEdge: q.id });
      }
      if (!ds.length || !ds.some(d => d.name !== e.name)) continue;
      const setback = Math.min(e.length * 0.62, (city.nodeRadius?.(n) || 20) + 45);
      out.push({ id: `urban-${e.id}-${dir}`, edge: e.id, dirSign: dir, t: dir > 0 ? 1 - setback / e.length : setback / e.length,
        kind: 'guide', color: 'blue', name: e.name, destinations: ds.slice(0, 3), targetNode: n.id });
    }
  }
  return out;
}

// Placement conflicts can cross tile and edge boundaries. Resolve the complete
// city in the original priority order before assigning ownership to edge IDs.
function resolveExplicit(city) {
  const explicit = [], occupied = new Set();
  for (const s of [...(city.roadSigns || []), ...(city.roundaboutSigns || [])]) {
    const id = s.edgeId ?? s.edge, e = edgeOf(city, id), dir = directionOf(s);
    if (!e || (dir !== 1 && dir !== -1) || !allows(e, dir) || !Number.isFinite(s.t) || s.t < 0 || s.t > 1) continue;
    const distance = distanceOf(s), kind = s.kind || 'guide';
    const distanceText = kind === 'advance' ? advanceLabel(distance) : '';
    if (kind === 'speed' && (!Number.isFinite(s.speedLimit) || s.speedLimit <= 0)) continue;
    if (kind === 'advance' && !distanceText) continue;
    const arrow = arrowOf(s.arrow) || ((kind === 'advance' || kind === 'exit') ? exitArrow(city, s, e) : 'straight');
    const ds = destinations(s, arrow);
    if (!ds.length && kind !== 'speed' && kind !== 'merge') continue;
    explicit.push({ ...s, edge: e.id, dirSign: dir, kind, distance, distanceText,
      route: routeOf(s), destinations: ds, color: kind === 'roundabout' ? 'blue' : s.color || (e.closed ? 'green' : 'blue') });
    occupied.add(approachKey(e.id, dir));
  }
  // Keep the most immediate instruction if metadata would otherwise stack boards.
  const priority = s => ({ exit: 0, gate: 0, entrance: 1, merge: 1, advance: 2, roundabout: 3, guide: 4, speed: 5 }[s.kind] ?? 4);
  explicit.sort((a, b) => priority(a) - priority(b) || (a.distance || 0) - (b.distance || 0));
  const selected = [];
  for (const s of explicit) {
    const e = city.edges[s.edge], p = sample(city, e, s.t), movement = s.movementId ?? s.interchange;
    const forExit = isExitGuide(s), sameApproach = q => q.dirSign === s.dirSign && q.edge === s.edge;
    const headingDot = q => q.dirSign * s.dirSign * (city.edges[q.edge].dir.x * e.dir.x + city.edges[q.edge].dir.z * e.dir.z);
    const separation = q => Math.hypot(q.position.x - p.x, q.position.z - p.z, (q.position.y || 0) - (p.y || 0));
    if (forExit) {
      s.destinations = s.destinations.map(d => ({ ...d, targetRoute: d.targetRoute ?? s.targetRoute ?? s.route,
        routeBand: d.routeBand ?? s.routeBand, routeLabel: d.routeLabel ?? s.routeLabel,
        exitNumber: markerNumber(d.exitNumber ?? s.exitNumber) }));
      s.movementIds = movement == null ? [] : [movement];
      // A fork can have multiple legal destinations at precisely the same board.
      // Combine only identical placement/tier; never move or relabel a network setback.
      const shared = selected.find(q => q.color === s.color && q.kind === s.kind && q.distanceText === s.distanceText &&
        separation(q) < 1e-4 && (sameApproach(q) || (e.motorway != null && e.motorway === city.edges[q.edge].motorway && headingDot(q) > 0.99)));
      if (shared) {
        for (const d of s.destinations) {
          if (!shared.destinations.some(old => old.name === d.name && old.arrow === d.arrow &&
            old.targetRoute === d.targetRoute && old.exitNumber === d.exitNumber)) shared.destinations.push(d);
        }
        if (movement != null && !shared.movementIds.includes(movement)) shared.movementIds.push(movement);
        continue;
      }
    }
    if (selected.some(q => sameApproach(q) && Math.abs(q.t - s.t) * e.length < 38 &&
      (!forExit || (q.kind === s.kind && q.distanceText === s.distanceText && movement != null && q.movementIds?.includes(movement))))) continue;
    if (movement != null && selected.some(q => q.kind === s.kind && q.distanceText === s.distanceText &&
      (q.movementIds?.includes(movement) || (q.movementId ?? q.interchange) === movement) && headingDot(q) > 0.7 && separation(q) < 38)) continue;
    selected.push({ ...s, position: p });
  }
  return {selected, occupied};
}

function uniqueEdges(city, edgeList) {
  return [...new Map(edgeList.map(e => { e = edgeOf(city, e); return [e?.id, e]; })).values()].filter(Boolean);
}

/** Pure placement extraction, also usable by small graph fixtures (no DOM/THREE allocations).
 * roadSigns: {id,edge|edgeId,t,dirSign|direction,kind,route|routeCode,exitNumber,
 * destinations:[name|{name,en,arrow}],distance|distanceM,targetNode,interchange,speedLimit,color}.
 * roundaboutSigns use the same schema, with kind: 'roundabout' and circulation: 'ccw' or 'cw'.
 * Distances belong to the DATA layer: no Euclidean fallback and no invented remote destinations.
 */
export function roadSignPlacements(city, edgeList = city.edges) {
  // General callers (including mutable map fixtures) always read live data.
  const edges = uniqueEdges(city, edgeList), ids = new Set(edges.map(e => e.id));
  const {selected, occupied} = resolveExplicit(city);
  return selected.filter(s => ids.has(s.edge)).concat(urbanSigns(city, edges, occupied));
}

// Sign data consists of plain nested records, including undefined fields.
// Avoid JSON round trips and retain array ordering on older WebViews.
function copyRecord(x) {
  if (!x || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map(copyRecord);
  const copy = {...x};
  for (const key of Object.keys(copy)) if (typeof copy[key] === 'object') copy[key] = copyRecord(copy[key]);
  return copy;
}

// A world owns its immutable map snapshot. No global placement/atlas cache.
// A complete World._index() always installs a new snapshot, even when reusing
// the same city object. An in-place map editor can also signal a completed
// edit explicitly, including same-length, nested changes and graph edits.
const edits = new WeakMap();
export function invalidateRoadSigns(city) {
  edits.set(city, (edits.get(city) || 0) + 1);
}
export function createRoadSignIndex(city) {
  let revision, roads, rings, edgesRef, nodesRef, junctions, nRoad, nRing;
  let selected, occupied, slots;
  function rebuild() {
    ({selected, occupied} = resolveExplicit(city));
    slots = new Map();
    for (let i = 0; i < selected.length; i++) {
      const edge = selected[i].edge;
      let list = slots.get(edge);
      if (!list) slots.set(edge, list = []);
      list.push(i);
    }
    revision = edits.get(city);
    roads = city.roadSigns; rings = city.roundaboutSigns;
    nRoad = roads?.length; nRing = rings?.length;
    edgesRef = city.edges; nodesRef = city.nodes; junctions = city.interchanges;
  }
  rebuild();
  return function lookup(edgeList = city.edges) {
    if (revision !== edits.get(city) || roads !== city.roadSigns || rings !== city.roundaboutSigns ||
        nRoad !== roads?.length || nRing !== rings?.length || edgesRef !== city.edges ||
        nodesRef !== city.nodes || junctions !== city.interchanges) rebuild();
    const edges = uniqueEdges(city, edgeList), order = [];
    for (const e of edges) {
      const entries = slots.get(e.id);
      if (entries) for (const i of entries) order.push(i);
    }
    // Atlas indices depend on the original global order, not edge order.
    order.sort((a,b) => a-b);
    const signs = order.map(i => copyRecord(selected[i]));
    return signs.concat(urbanSigns(city, edges, occupied));
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}
function text(ctx, str, x, y, size, width, weight = 600, align = 'left') {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align; ctx.fillText(String(str), x, y, width);
}
// A solid road arrowhead, shared by the gantry and diagram signs.
function head(ctx, x, y, dx, dy, size) {
  ctx.fillStyle = WHITE;
  ctx.beginPath(); ctx.moveTo(x, y);
  ctx.lineTo(x - size * dx + size * dy * 0.52, y - size * dy - size * dx * 0.52);
  ctx.lineTo(x - size * dx - size * dy * 0.52, y - size * dy + size * dx * 0.52);
  ctx.closePath(); ctx.fill();
}
function roadLine(ctx, points, width) {
  ctx.strokeStyle = WHITE; ctx.lineWidth = width; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(...points[0]);
  for (const p of points.slice(1)) ctx.lineTo(...p);
  ctx.stroke();
}
function tipArrow(ctx, x, y, dx, dy, length, width, headSize) {
  roadLine(ctx, [[x - dx * length, y - dy * length], [x - dx * headSize * 0.78, y - dy * headSize * 0.78]], width);
  head(ctx, x, y, dx, dy, headSize);
}
function namePair(ctx, d, x, y, width, size, align = 'left') {
  ctx.fillStyle = WHITE;
  text(ctx, d.name, x, y - (d.en ? size * 0.19 : 0), size, width, 700, align);
  if (d.en) text(ctx, d.en, x, y + size * 0.49, Math.min(23, size * 0.43), width, 500, align);
}
const exitBadge = s => {
  if (!isExitGuide(s)) return '';
  const numbers = [...new Set(s.destinations.map(d => d.exitNumber))];
  return numbers.length === 1 ? numbers[0] : '';
};
const raisedTop = (s) => exitBadge(s) ? 57 : 0;
const TAB_X = 540;

function routeShield(ctx, s, route, x, y, scale = 1) {
  const w = route.length > 3 ? 134 : 112, h = 62;
  const red = s.routeBand === 'red' || (s.routeBand !== 'yellow' && /^G/i.test(route));
  const band = s.routeLabel || (red ? '国家高速' : /^S/i.test(route) ? '省级高速' : '快速路');
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.save();
  roundRect(ctx, 0, 0, w, h, 7); ctx.clip();
  ctx.fillStyle = red ? RED_BAND : YELLOW_BAND; ctx.fillRect(0, 0, w, 22);
  ctx.fillStyle = red ? WHITE : INK; text(ctx, band, w / 2, 12, 16, w - 10, 700, 'center');
  ctx.restore();
  ctx.strokeStyle = WHITE; ctx.lineWidth = 3; roundRect(ctx, 0, 0, w, h, 7); ctx.stroke();
  ctx.fillStyle = WHITE; text(ctx, route, w / 2, 43, 35, w - 13, 700, 'center');
  ctx.restore();
  return w * scale;
}
function drawGreen(ctx, s) {
  const top = raisedTop(s), boardH = CELL_H - top;
  if (top) {
    ctx.fillStyle = GREEN_EDGE; roundRect(ctx, TAB_X, 4, CELL_W - TAB_X - 7, top + 24, 12); ctx.fill();
    ctx.fillStyle = GREEN; roundRect(ctx, TAB_X + 6, 9, CELL_W - TAB_X - 19, top + 14, 8); ctx.fill();
    ctx.strokeStyle = WHITE; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = WHITE;
    text(ctx, '出口', TAB_X + 24, 31, 29, 65, 700);
    text(ctx, exitBadge(s), CELL_W - 33, 31, 36, 92, 700, 'right');
  }
  ctx.fillStyle = GREEN_EDGE; ctx.fillRect(0, top, CELL_W, boardH);
  ctx.fillStyle = GREEN; roundRect(ctx, 6, top + 6, CELL_W - 12, boardH - 12, 15); ctx.fill();
  ctx.strokeStyle = WHITE; ctx.lineWidth = 5;
  roundRect(ctx, 13, top + 13, CELL_W - 26, boardH - 26, 12); ctx.stroke();

  if (s.kind === 'merge') {
    const cx = CELL_W * 0.64;
    tipArrow(ctx, cx, 87, 0, -1, 204, 21, 47);
    roadLine(ctx, [[cx - 160, 283], [cx - 130, 238], [cx - 76, 209], [cx - 28, 180], [cx, 148]], 21);
    namePair(ctx, { name: '合流' }, 70, 184, 188, 67);
    return;
  }
  const rows = s.destinations;
  const routes = new Set(rows.map(d => d.targetRoute ?? s.targetRoute ?? s.route));
  const route = routes.size === 1 ? String(routes.values().next().value || '') : '';
  if (route) routeShield(ctx, rows[0].targetRoute ? rows[0] : s, route, 40, top + 30);
  const base = top + (route ? 105 : 33);
  const end = CELL_H - (s.distanceText ? 69 : 26), rowH = (end - base) / rows.length;
  rows.forEach((d, i) => {
    const left = d.arrow === 'left';
    const cx = left ? 116 : CELL_W - 116, cy = base + rowH * (i + 0.5);
    const length = Math.min(145, rowH * 0.83), angle = left ? -Math.PI / 4 : d.arrow === 'right' ? Math.PI / 4 : 0;
    const dx = Math.sin(angle), dy = -Math.cos(angle);
    tipArrow(ctx, cx + dx * length / 2, cy + dy * length / 2, dx, dy, length, length * 0.22, length * 0.38);
    let margin = left ? 202 : 44;
    const rowRoute = !route && d.targetRoute;
    if (rowRoute) {
      const scale = Math.min(0.82, rowH / 85);
      margin += routeShield(ctx, d, String(rowRoute), margin, cy - 31 * scale, scale) + 15;
    }
    const endX = CELL_W - (left ? 44 : 202), rowBadge = !top && d.exitNumber;
    if (rowBadge) {
      const mark = `出口 ${rowBadge}`, font = Math.min(20, rowH * 0.22);
      ctx.fillStyle = WHITE;
      text(ctx, mark, endX, cy - font * 0.6, font, 82, 700, 'right');
    }
    namePair(ctx, d, margin, cy, endX - margin - (rowBadge ? 87 : 0), Math.min(87, rowH * (d.en ? 0.59 : 0.8)));
  });
  if (s.distanceText) {
    ctx.fillStyle = WHITE;
    text(ctx, s.distanceText, CELL_W - 45, CELL_H - 44, 43, 270, 700, 'right');
  }
}

function drawBlue(ctx, s) {
  ctx.fillStyle = BLUE; ctx.fillRect(0, 0, CELL_W, CELL_H);
  ctx.strokeStyle = WHITE; ctx.lineWidth = 5;
  roundRect(ctx, 12, 12, CELL_W - 24, CELL_H - 24, 14); ctx.stroke();
  const diagram = { left: [], right: [], straight: [] };
  for (const d of s.destinations) (diagram[d.arrow] || diagram.straight).push(d);
  const { left, right, straight } = diagram;
  const circular = s.kind === 'roundabout', cx = CELL_W / 2, cy = 218, r = 58, line = 16;
  roadLine(ctx, [[cx, 342], [cx, cy + (circular ? r : 0)]], line);
  if (circular) {
    ctx.strokeStyle = WHITE; ctx.lineWidth = line;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    // Tangent heads indicate circulation, without adding any fictitious exit legs.
    const sense = s.circulation === 'cw' ? 1 : -1;
    for (const a of [Math.PI / 4, 5 * Math.PI / 4]) {
      head(ctx, cx + r * Math.cos(a), cy + r * Math.sin(a), -sense * Math.sin(a), sense * Math.cos(a), 24);
    }
  }
  const sideLabels = (group, side) => {
    if (!group.length) return;
    tipArrow(ctx, cx + side * 106, cy, side, 0, 106 - (circular ? r - 2 : 0), line, 26);
    const cxLabel = cx + side * 226;
    const size = group.length > 1 ? 34 : 52;
    group.forEach((d, i) => namePair(ctx, d, cxLabel, cy + (i - (group.length - 1) / 2) * 60, 228, size, 'center'));
  };
  sideLabels(left, -1); sideLabels(right, 1);
  if (straight.length) {
    tipArrow(ctx, cx, 111, 0, -1, cy - 111 - (circular ? r - 2 : 0), line, 27);
    const width = Math.min(560 / straight.length, 455);
    straight.forEach((d, i) => namePair(ctx, d, cx + (i - (straight.length - 1) / 2) * (width + 12),
      60, width, straight.length > 1 ? 42 : 55, 'center'));
  }
}

// 国标风格的入口标志（GB 5768.2：快速路/高速公路相关信息用绿底白字；设在地面道路上的预告牌为蓝底，路名套绿底块）
const arrowVec = a => a === 'left' ? [-1, 0] : a === 'right' ? [1, 0] : [0, -1];
function expressBlock(ctx, s, x, y, w, h) {
  ctx.fillStyle = GREEN; roundRect(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = WHITE; ctx.lineWidth = 4; roundRect(ctx, x + 5, y + 5, w - 10, h - 10, 9); ctx.stroke();
  const route = String(s.targetRoute || s.route || ''), shield = /^[GS]\d/i.test(route) ? routeShield(ctx, s, route, x + 18, y + h / 2 - 31 * 0.8, 0.8) + 14 : 0;
  ctx.fillStyle = WHITE;
  namePair(ctx, { name: s.name, en: EN[s.name] || '' }, x + 18 + shield + (w - 36 - shield) / 2, y + h / 2, w - 44 - shield, Math.min(64, h * 0.52), 'center');
}
function towardText(s) { return s.towards?.length ? `${s.towards.join(' · ')} 方向` : ''; }
/** 地面进口道上的入口预告：蓝底 + 绿底路名块 + “入口” + 转向箭头 */
function drawEntrance(ctx, s) {
  ctx.fillStyle = BLUE; ctx.fillRect(0, 0, CELL_W, CELL_H);
  ctx.strokeStyle = WHITE; ctx.lineWidth = 5; roundRect(ctx, 12, 12, CELL_W - 24, CELL_H - 24, 14); ctx.stroke();
  const [dx, dy] = arrowVec(s.arrow), left = s.arrow === 'left', ax = left ? 118 : CELL_W - 118, tx = left ? 214 : 40, tw = CELL_W - 254;
  if (dy) tipArrow(ctx, ax, 74, 0, -1, 232, 30, 62); else tipArrow(ctx, ax + dx * 78, 192, dx, 0, 156, 30, 62);
  expressBlock(ctx, s, tx, 40, tw, 150);
  ctx.fillStyle = WHITE;
  text(ctx, '入口', tx + tw / 2, 243, 74, tw, 700, 'center');
  const t = towardText(s); if (t) text(ctx, t, tx + tw / 2, 320, 40, tw - 10, 600, 'center');
}
/** 匝道口上方的入口牌：绿底，路名 + “入口” + 去向 */
function drawGate(ctx, s) {
  ctx.fillStyle = GREEN_EDGE; ctx.fillRect(0, 0, CELL_W, CELL_H);
  ctx.fillStyle = GREEN; roundRect(ctx, 6, 6, CELL_W - 12, CELL_H - 12, 15); ctx.fill();
  ctx.strokeStyle = WHITE; ctx.lineWidth = 5; roundRect(ctx, 13, 13, CELL_W - 26, CELL_H - 26, 12); ctx.stroke();
  const route = String(s.targetRoute || s.route || ''), shield = /^[GS]\d/i.test(route) ? routeShield(ctx, s, route, 44, 42) + 22 : 0;
  ctx.fillStyle = WHITE;
  namePair(ctx, { name: s.name, en: EN[s.name] || '' }, 44 + shield, 76, CELL_W - 250 - shield, 78);
  ctx.fillStyle = YELLOW_BAND; roundRect(ctx, CELL_W - 196, 36, 156, 80, 10); ctx.fill();
  ctx.fillStyle = INK; text(ctx, '入口', CELL_W - 118, 78, 56, 140, 700, 'center');
  ctx.strokeStyle = WHITE; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(40, 148); ctx.lineTo(CELL_W - 40, 148); ctx.stroke();
  const t = towardText(s); ctx.fillStyle = WHITE;
  if (t) text(ctx, t, 44, 222, 66, CELL_W - 230, 700);
  text(ctx, `匝道限速 ${s.speedLimit || 40}`, 44, 318, 40, CELL_W - 240, 600);
  tipArrow(ctx, CELL_W - 118, 176, 0, -1, 164, 30, 62);
}

function drawSign(ctx, s, x, y) {
  ctx.save(); ctx.translate(x, y); ctx.textBaseline = 'middle';
  if (s.kind === 'entrance') { drawEntrance(ctx, s); ctx.restore(); return; }
  if (s.kind === 'gate') { drawGate(ctx, s); ctx.restore(); return; }
  if (s.kind === 'speed') {
    const cx = CELL_W / 2, cy = CELL_H / 2;
    ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(cx, cy, 161, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = RED_BAND; ctx.lineWidth = 27;
    ctx.beginPath(); ctx.arc(cx, cy, 145, 0, 2 * Math.PI); ctx.stroke();
    ctx.fillStyle = INK; text(ctx, s.speedLimit, cx, cy + 2, 166, 228, 700, 'center');
  } else if (s.color === 'blue') drawBlue(ctx, s);
  else drawGreen(ctx, s);
  ctx.restore();
}

/** 调试/预览用：把一组标志画到一张画布上 */
export function drawSignSheet(canvas, signs, cols = 3) {
  canvas.width = cols * CELL_W; canvas.height = Math.ceil(signs.length / cols) * CELL_H;
  const ctx = canvas.getContext('2d');
  signs.forEach((s, i) => drawSign(ctx, s, (i % cols) * CELL_W, Math.floor(i / cols) * CELL_H));
  return canvas;
}
function* makeAtlasSteps(signs,staged) {
  const cols = Math.min(4, Math.ceil(Math.sqrt(signs.length))), rows = Math.ceil(signs.length / cols);
  const scale = Math.min(1, 4096 / (cols * CELL_W), 4096 / (rows * CELL_H));
  const canvas = document.createElement('canvas'); canvas.width = Math.ceil(cols * CELL_W * scale); canvas.height = Math.ceil(rows * CELL_H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Road signs require a 2D canvas context');
  ctx.scale(scale, scale);
  const cellX = i => (i % cols) * CELL_W, cellY = i => Math.floor(i / cols) * CELL_H;
  for(let i=0;i<signs.length;i++){if(staged&&i>0)yield;drawSign(ctx,signs[i],cellX(i),cellY(i));}
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  texture.name = 'road-signs-chunk-atlas';
  const uv = (i, x, y, w, h) => [
    (cellX(i) + x + 2) * scale / canvas.width, 1 - (cellY(i) + y + h - 2) * scale / canvas.height,
    (cellX(i) + x + w - 2) * scale / canvas.width, 1 - (cellY(i) + y + 2) * scale / canvas.height,
  ];
  return { texture, uv };
}

/** Returns a THREE.Group. Ownership: userData.dispose releases ONLY its materials and atlas;
 * the world/chunk owner must traverse and dispose geometries. No global canvas/material cache.
 * Works with both streamed chunk edges and a disjoint permanent outer-road edge list.
 */
export function buildRoadSigns(city, edgeList = city.edges, lookup = null) {
  const gen=buildRoadSignsSteps(city,edgeList,lookup,false);for(;;){const r=gen.next();if(r.done)return r.value;}
}
export function* buildRoadSignsSteps(city,edgeList=city.edges,lookup=null,staged=true){
  const group = new THREE.Group(); group.name = 'road-signs';
  const signs = lookup ? lookup(edgeList) : roadSignPlacements(city, edgeList); group.userData.signs = signs;
  const materials = [], textures = []; let disposed = false;
  group.userData.dispose = () => {
    if (disposed) return; disposed = true;
    textures.forEach(t => t.dispose()); materials.forEach(m => m.dispose());
    // Release JS canvas/placement references, too; never detach shared city metadata.
    textures.forEach(t => { t.image = null; }); group.userData.signs = [];
  };
  if (!signs.length) return group;
  let done=false;const geos=[];try {
  const atlas = yield* makeAtlasSteps(signs,staged); textures.push(atlas.texture);
  const frame = new GeoBuilder(), faces = new GeoBuilder();
  const metal = hex('#aeb9bf'), back = hex('#68787d'), base = hex('#a5a39a');
  for (let i = 0; i < signs.length; i++) {
    if(staged&&i>0)yield;
    const s = signs[i], e = city.edges[s.edge], p = s.position || sample(city, e, s.t), dir = s.dirSign;
    const dx = e.dir.x * dir, dz = e.dir.z * dir, rx = -dz, rz = dx;
    const h = Math.atan2(-dx, -dz), hw = city.edgeHalfWidth(e), rapid = s.color !== 'blue', speed = s.kind === 'speed';
    const width = speed ? 1.15 : rapid && !e.ramp ? 9.6 : 6.0, y = p.y || 0;
    const pixel = width / (speed ? 338 : CELL_W), top = rapid && !speed ? raisedTop(s) : 0;
    const height = speed ? width : (CELL_H - top) * pixel;
    const bottom = y + (speed ? 2.1 : rapid ? 6.1 : 5.4);
    const postLat = hw + (e.gradeSep ? 0.8 : 1.4), gantry = rapid && !e.ramp && !speed;
    const center = speed ? postLat : e.oneway ? 0 : hw * 0.53;
    const P = (lat, yy, forward = 0) => [p.x + rx * lat + dx * forward, yy, p.z + rz * lat + dz * forward];
    const posts = gantry ? [-postLat, postLat] : [postLat];
    for (const lat of posts) {
      const b = P(lat, y), top = P(lat, bottom + height * 0.65);
      frame.cyl(b[0], y, b[2], gantry ? 0.19 : 0.14, gantry ? 0.16 : 0.11, top[1] - y, 8, metal);
      frame.box(b[0], y, b[2], 0.62, 0.14, 0.62, h, base);
    }
    const beamY = bottom + height * 0.65;
    if (!speed) frame.beam(P(gantry ? -postLat : center - width / 2 + 0.2, beamY, 0.22), P(postLat, beamY, 0.22), gantry ? 0.25 : 0.18, metal);
    if (gantry) {
      frame.beam(P(-postLat, beamY + 0.6, 0.22), P(postLat, beamY + 0.6, 0.22), 0.13, metal);
      for (let lat = -postLat; lat < postLat - 1; lat += 3) frame.beam(P(lat, beamY, 0.22), P(Math.min(postLat, lat + 3), beamY + 0.6, 0.22), 0.08, metal);
    }
    const board = P(center, bottom);
    // Face normal points upstream, keeping atlas text upright in both directions.
    const panel = (lat, yy, w, hh, uv) => {
      const face = P(lat, yy, -0.091);
      faces.panel(face[0], yy, face[2], h, w, hh, uv);
    };
    if (speed) {
      const r = width * 0.48, p0 = P(center, bottom + height / 2, 0.06), ring = a =>
        P(center + Math.cos(a) * r, p0[1] + Math.sin(a) * r, 0.06);
      for (let j = 0; j < 24; j++) frame.tri(p0, ring(j * Math.PI / 12), ring((j + 1) * Math.PI / 12),
        [0, 0], [0, 0], [0, 0], back, [dx, 0, dz]);
      panel(center, bottom, width, height, atlas.uv(i, CELL_W / 2 - 169, CELL_H / 2 - 169, 338, 338));
    } else {
      frame.box(board[0], bottom - 0.035, board[2], width + 0.09, height + 0.07, 0.16, h, back);
      panel(center, bottom, width, height, atlas.uv(i, 0, top, CELL_W, CELL_H - top));
      if (top) {
        const tabW = CELL_W - TAB_X - 7, yy = bottom + height, lat = center + (TAB_X + tabW / 2 - CELL_W / 2) * pixel;
        const tab = P(lat, yy, 0.06);
        frame.box(tab[0], yy - 0.015, tab[2], tabW * pixel, (top - 4) * pixel, 0.035, h, back);
        panel(lat, yy, tabW * pixel, top * pixel, atlas.uv(i, TAB_X, 0, tabW, top));
      }
    }
  }
  const poleMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.45 });
  const faceMaterial = new THREE.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.5, roughness: 0.65, metalness: 0,
    emissive: 0xffffff, emissiveMap: atlas.texture, emissiveIntensity: 0.16 });
  materials.push(poleMaterial, faceMaterial);
  if(staged)yield;const fg=staged?yield* frame.buildSteps():frame.build();geos.push(fg);
  if(staged)yield;const bg=staged?yield* faces.buildSteps():faces.build();geos.push(bg);
  const structure=new THREE.Mesh(fg,poleMaterial),boards=new THREE.Mesh(bg,faceMaterial);
  structure.castShadow = true; structure.receiveShadow = true; boards.receiveShadow = false;
  structure.name = 'road-sign-supports'; boards.name = 'road-sign-faces'; group.add(structure, boards);
  group.userData.atlasCount = 1; group.userData.signCount = signs.length;
  done=true;return group;
  } finally {if(!done){for(const g of geos)g.dispose();group.userData.dispose();}}
}
