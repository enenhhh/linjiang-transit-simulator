import { lotDecisions } from './startup_checks.js';
import { depotReservesAt } from './bus_depot_layout.js';
import { AIRPORT, DISTRICTS, EXPANSION_RESERVES, LEGACY_CORE, MAIN_AREA } from './city_plan.js';

// 旧城先采样；扩城不把旧内填网格的起点移到 -11.2km。
const inLegacyCore = (x, z) => x >= LEGACY_CORE.minX && x <= LEGACY_CORE.maxX && z >= LEGACY_CORE.minZ && z <= LEGACY_CORE.maxZ;
const pointInPoly = (x, z, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
const segmentDistance = (x, z, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
// 建筑地块：按片区风格沿街布置 + 街区内部填充（小区/校园/厂区），SAT 防重叠，避开道路、江面、公园、地标

const FRONT = {   // 沿街：片区 → 类型池
  C: ['tower', 'tower', 'office', 'tower', 'office'], V: ['office', 'office', 'shop'], S: ['office', 'shop', 'hotel'],
  O: ['oldres', 'shop', 'oldres', 'courtyard'], R: ['residential', 'shop', 'residential', 'midrise'], N: ['shop', 'midrise'],
  H: ['office', 'residential', 'shop'], I: ['factory', 'warehouse', 'factory'], U: ['shop', 'residential'],
  E: ['shop'], M: ['shop'], A: ['shop'], T: ['shop'], P: [], X: ['residential'],
};
const INNER = {   // 内部填充：类型池 + 网格步长
  C: [['tower', 'office', 'office', 'hotel', 'office'], 62], V: [['office', 'residential'], 50], S: [['office', 'hotel', 'residential', 'compound'], 60],
  O: [['oldres', 'courtyard', 'oldres', 'courtyard', 'shop'], 22], R: [['residential', 'compound', 'midrise', 'compound', 'residential'], 46],
  N: [['compound'], 150], H: [['hospital', 'residential', 'office'], 50], I: [['factory', 'warehouse', 'factory', 'yard'], 64],
  U: [['campus'], 210], E: [['shop'], 80], M: [['office'], 70], A: [[], 60], T: [['residential'], 70], P: [[], 60],
};
// 田园专属类型池：民居/院落占多数，仅少量镇口多层楼；不复用住宅小区。
const RURAL_FRONT = ['house', 'house', 'house', 'house', 'courtyard', 'courtyard', 'shop', 'shop', 'shop', 'midrise'];
const RURAL_INNER = [['house', 'house', 'house', 'house', 'house', 'house', 'courtyard', 'courtyard', 'shop', 'midrise'], 64];
// 与规划中的约0.33–0.34倍率配合，形成4–8m民居、4–6m院落、5–9m店铺及9–13m少量多层楼。
const RURAL_HEIGHT = { house: [12, 24], courtyard: [12, 18], shop: [15, 27], midrise: [27, 39] };
const isRural = D => !!(D?.suburb && D.rural);

export const H_RANGE = {
  tower: [70, 200], office: [24, 70], shop: [5, 12], residential: [24, 60], midrise: [15, 27], oldres: [7, 16], courtyard: [4, 7],
  school: [12, 20], hospital: [24, 45], station: [16, 24], pavilion: [5, 8], factory: [9, 18], warehouse: [8, 12], mall: [18, 30],
  hotel: [30, 60], arcade: [9, 15], yard: [4, 6],
};
const SIZE = {
  tower: [[26, 40], [24, 36]], office: [[22, 40], [16, 28]], shop: [[10, 18], [10, 15]], residential: [[28, 46], [13, 17]],
  midrise: [[22, 36], [12, 15]], oldres: [[12, 22], [10, 14]], courtyard: [[14, 20], [14, 20]], hospital: [[40, 60], [26, 36]],
  factory: [[50, 90], [32, 50]], warehouse: [[40, 70], [26, 36]], hotel: [[30, 44], [18, 24]], arcade: [[8, 14], [12, 16]], yard: [[30, 50], [24, 36]],
  mall: [[55, 80], [38, 52]], pavilion: [[8, 8], [8, 8]], house: [[9, 16], [8, 13]],
};

function prep(l) {
  const c = Math.cos(l.rot), s = Math.sin(l.rot), ux = c, uz = -s, vx = s, vz = c, hw = l.w / 2, hd = l.d / 2;
  l._c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [l.x + ux * hw * a + vx * hd * b, l.z + uz * hw * a + vz * hd * b]);
  l._r = Math.hypot(hw, hd);
  return l._c;
}
function overlap(A, B) {
  if (Math.abs(A.x - B.x) > A._r + B._r || Math.abs(A.z - B.z) > A._r + B._r) return false;
  const ca = A._c, cb = B._c;
  for (const poly of [ca, cb]) for (let i = 0; i < 4; i++) {
    const p = poly[i], q = poly[(i + 1) % 4], nx = -(q[1] - p[1]), nz = q[0] - p[0];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of ca) { const t = v[0] * nx + v[1] * nz; if (t < a0) a0 = t; if (t > a1) a1 = t; }
    for (const v of cb) { const t = v[0] * nx + v[1] * nz; if (t < b0) b0 = t; if (t > b1) b1 = t; }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

export function buildLots(city, rnd) {
  for (const _ of buildLotsSteps(city, rnd)) { /* 同步入口 */ }
}

// 只在整批边和完整区域之间让出主线程。原遍历顺序和随机数消耗保持不变。
export function* buildLotsSteps(city, rnd, plan, record) {
  const { edges, nodes } = city;
  const inRiver = (x, z, pad = 0) => city.water.inWater(x, z, pad);
  const lots = city.buildingLots;
  city.compounds = []; city.farms = []; city.forests = []; city.plazas = [];
  const dAt = city.districtAt, districtOf = (x, z) => city.districtOf && city.districtOf(x, z);
  const densityOf = D => Number.isFinite(D?.density) ? Math.max(0, Math.min(1, D.density)) : 1;
  const heightOf = D => Number.isFinite(D?.heightScale) ? Math.max(0.1, D.heightScale) : 1;
  // 稀疏选择不消费旧城 RNG；调整外围参数不会额外移动核心随机序列。
  const keepAt = (x, z, density) => {
    if (density >= 1) return true; if (density <= 0) return false;
    let h = Math.imul(Math.round(x * 4), 374761393) ^ Math.imul(Math.round(z * 4), 668265263) ^ (city.seed || 1);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296 < density;
  };
  const corridors = EXPANSION_RESERVES.map(r => ({ poly: r.poly, minX: Math.min(...r.poly.map(p => p[0])), maxX: Math.max(...r.poly.map(p => p[0])), minZ: Math.min(...r.poly.map(p => p[1])), maxZ: Math.max(...r.poly.map(p => p[1])) }));
  const inCorridor = (x, z, pad = 0) => corridors.some(r => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad && (pointInPoly(x, z, r.poly) || r.poly.some((a, i) => segmentDistance(x, z, a, r.poly[(i + 1) % r.poly.length]) <= pad)));
  // ---- 道路清除网格 ----
  const RG = 50, rgrid = new Map(), K = (gx, gz) => gx * 100000 + gz;
  for (const e of edges) {
    const A = nodes[e.a], B = nodes[e.b], p = city.edgeHalfWidth(e) + (e.sw || 3) + 40;
    for (let gx = Math.floor((Math.min(A.x, B.x) - p) / RG); gx <= Math.floor((Math.max(A.x, B.x) + p) / RG); gx++)
      for (let gz = Math.floor((Math.min(A.z, B.z) - p) / RG); gz <= Math.floor((Math.max(A.z, B.z) + p) / RG); gz++) {
        const k = K(gx, gz); if (!rgrid.has(k)) rgrid.set(k, []); rgrid.get(k).push(e);
      }
  }
  // 每格的边参数压成 Float64Array（首次查询时生成）：roadDist 每个地块要调用二十次左右，是 buildLots 的热点。
  // 数值与原式逐位一致：d = hypot(…) - 半宽 - 退让。
  const rpack = new Map(), EMPTY = new Float64Array(0);
  const packCell = (k) => {
    const L = rgrid.get(k); if (!L) { rpack.set(k, EMPTY); return EMPTY; }
    const P = new Float64Array(L.length * 7);
    L.forEach((e, i) => { const A = nodes[e.a], o = i * 7; P[o] = A.x; P[o + 1] = A.z; P[o + 2] = e.dir.x; P[o + 3] = e.dir.z; P[o + 4] = e.length; P[o + 5] = city.edgeHalfWidth(e); P[o + 6] = e.gradeSep ? 5 : (e.sw || 3); });
    rpack.set(k, P); return P;
  };
  // 桥下可保留低矮建筑/地面通路；高架/匝道桥面投影外扩 5m 内不建房（给门式墩和检修带留位）。
  const roadDist = (x, z, top = 0) => {
    let m = Infinity;
    const k = K(Math.floor(x / RG), Math.floor(z / RG)), P = rpack.get(k) || packCell(k);
    for (let o = 0; o < P.length; o += 7) {
      const rx = x - P[o], rz = z - P[o + 1], dx = P[o + 2], dz = P[o + 3];
      const al = Math.max(0, Math.min(P[o + 4], rx * dx + rz * dz));
      const d = Math.hypot(x - P[o] - dx * al, z - P[o + 1] - dz * al) - P[o + 5] - P[o + 6];
      if (d < m) m = d;
    }
    return m;
  };
  city._roadDist = roadDist;
  // 外围只沿可通行街道发展；封闭快速路/桥梁不能为无街道地块提供“临街”资格。
  const frontageGrid = new Map(), FG = 200;
  for (const e of edges) {
    if (e.closed || e.bridge) continue;
    const A = nodes[e.a], B = nodes[e.b], p = 260 + city.edgeHalfWidth(e);
    for (let gx = Math.floor((Math.min(A.x, B.x) - p) / FG); gx <= Math.floor((Math.max(A.x, B.x) + p) / FG); gx++)
      for (let gz = Math.floor((Math.min(A.z, B.z) - p) / FG); gz <= Math.floor((Math.max(A.z, B.z) + p) / FG); gz++) {
        const k = K(gx, gz); if (!frontageGrid.has(k)) frontageGrid.set(k, []); frontageGrid.get(k).push(e);
      }
  }
  const streetDist = (x, z) => {
    let m = Infinity;
    for (const e of frontageGrid.get(K(Math.floor(x / FG), Math.floor(z / FG))) || []) {
      const A = nodes[e.a], al = Math.max(0, Math.min(e.length, (x - A.x) * e.dir.x + (z - A.z) * e.dir.z));
      m = Math.min(m, Math.hypot(x - A.x - e.dir.x * al, z - A.z - e.dir.z * al) - city.edgeHalfWidth(e) - (e.sw || 0));
    }
    return m;
  };
  // 地铁地面结构保留区
  const MR = (city.metro && city.metro.reserves) || [];
  const MG = new Map(), BIG = MR.filter(r => r.r > 60); for (const r of MR) { if (r.r > 60) continue; const k = Math.floor(r.x / 100) * 100003 + Math.floor(r.z / 100); if (!MG.has(k)) MG.set(k, []); MG.get(k).push(r); }
  const inMetro = (x, z, pad) => {
    for (const r of BIG) if (Math.hypot(r.x - x, r.z - z) < r.r + pad) return true;
    const gx = Math.floor(x / 100), gz = Math.floor(z / 100);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = MG.get((gx + a) * 100003 + gz + b); if (l) for (const r of l) { const dx = r.x - x, dz = r.z - z, R = r.r + pad; if (dx * dx + dz * dz < R * R) return true; } }
    return false;
  };
  // ---- 公园 / 地标保留 ----
  const LM = city.landmarks;
  const PK = city.parks;
  const inPark = (x, z, pad = 0) => { for (let i = 0; i < PK.length; i++) { const p = PK[i], R = p.r + pad, dx = p.x - x, dz = p.z - z; if (dx >= R || -dx >= R || dz >= R || -dz >= R) continue; if (Math.hypot(dx, dz) < R) return true; } return false; };
  const LMR = LM.filter(l => l.res).map(l => ({ ...l, c: Math.cos(l.rot || 0), s: Math.sin(l.rot || 0) }));
  const inReserve = (x, z, pad) => {
    if (depotReservesAt(city.busDepots ?? [],x,z,pad) || inCorridor(x, z, pad)) return true;
    for (const l of LMR) {
      const c = l.c, s = l.s, dx = x - l.x, dz = z - l.z;
      if (Math.abs(dx) > 300 || Math.abs(dz) > 300) continue;
      const a = dx * c - dz * s, b = dx * s + dz * c, pp = pad * 0.5 + 6;
      if (a > l.res[0][0] - pp && a < l.res[0][1] + pp && b > l.res[1][0] - pp && b < l.res[1][1] + pp) return true;
    }
    return inMetro(x, z, pad * 0.5);
  };
  // 片区街网方向（内部填充建筑朝向）
  const angAt = (x, z) => { const D = city.districtOf && city.districtOf(x, z); return D ? -(D.ang || 0) * Math.PI / 180 : 0; };
  // ---- 碰撞桶 ----
  const CELL = 64, bins = new Map();
  // 每格的高架边列表与桥面走廊矩形只算一次（原先每个候选地块都重建 Set 和矩形）
  const gcell = new Map(), NOG = [], dbox = new Map();
  const gradeCell = (k) => { let G = gcell.get(k); if (G === undefined) { const L = rgrid.get(k); G = L ? L.filter(e => e.gradeSep) : NOG; gcell.set(k, G); } return G; };
  const deckBox = (e) => {
    let c = dbox.get(e); if (c) return c;
    const A = nodes[e.a], B = nodes[e.b];
    c = { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2, w: city.edgeHalfWidth(e) * 2 + 9, d: e.length, rot: Math.atan2(e.dir.x, e.dir.z) };
    prep(c); dbox.set(e, c); return c;
  };
  const testSite = (l, landscape = false) => {
    const cs = prep(l), D = districtOf(l.x, l.z);
    if (!landscape && D?.suburb && streetDist(l.x, l.z) > (l.type === 'campus' ? 180 : l.type === 'compound' ? 135 : 100)) return false;
    if (inCorridor(l.x, l.z, l._r)) return false;
    if ((city.roundabouts || []).some(r => Math.hypot(l.x - r.x, l.z - r.z) < r.radius + l._r + 5)) return false;
    const top = l.h || (l.type === 'compound' ? 100 * heightOf(D) : l.type === 'campus' ? 30 * heightOf(D) : landscape ? 14 : 0);
    if (roadDist(l.x, l.z, top) < 0.5 || inPark(l.x, l.z, -10) || inReserve(l.x, l.z, l._r * 0.6)) return false;
    // 高架完整落在大地块内部时，边角采样并不足够；将桥面走廊与旋转地块做SAT。
    let nearby = null;
    for (let i = Math.floor((l.x - l._r) / RG); i <= Math.floor((l.x + l._r) / RG); i++)
      for (let j = Math.floor((l.z - l._r) / RG); j <= Math.floor((l.z + l._r) / RG); j++) {
        const G = gradeCell(K(i, j)); if (!G.length) continue;
        if (!nearby) nearby = new Set(); for (const e of G) nearby.add(e);
      }
    if (nearby) for (const e of nearby) { if (overlap(l, deckBox(e))) return false; }
    const gx = Math.floor(l.x / CELL), gz = Math.floor(l.z / CELL), rr = Math.ceil(l._r / CELL) + 2;
    for (let i = -rr; i <= rr; i++) for (let j = -rr; j <= rr; j++) {
      const b = bins.get(K(gx + i, gz + j)); if (!b) continue;
      for (const o of b) if (overlap(l, o)) return false;
    }
    for (let i = 0; i < 4; i++) {
      const [x, z] = cs[i];
      if (x < city.bounds.minX || x > city.bounds.maxX || z < city.bounds.minZ || z > city.bounds.maxZ) return false;
      if (roadDist(x, z, top) < 0.5 || inRiver(x, z, 25) || inPark(x, z, 0) || inReserve(x, z, 0)) return false;
    }
    for (let i = 0; i < 4; i++) {
      const [x, z] = cs[i], [x2, z2] = cs[(i + 1) % 4];
      const n = Math.max(1, Math.ceil(Math.hypot(x2 - x, z2 - z) / 7));
      for (let k = 1; k < n; k++) { const t = k / n; if (roadDist(x + (x2 - x) * t, z + (z2 - z) * t, top) < 0.5) return false; }
    }
    return true;
  };
  // 打包时记录占地选择，打开网页时重放；仍按原次序生成每一栋建筑、院落和农田。
  const decisions = (plan || record) && lotDecisions(plan, record);
  const free = plan ? (l, landscape) => {
    const ok = decisions.next(l);
    if (ok && landscape) prep(l); // 农田后续仍需检查包围半径
    return ok;
  } : record ? (l, landscape) => decisions.next(l, testSite(l, landscape)) : testSite;
  const commit = plan ? () => {} : (l) => { const k = K(Math.floor(l.x / CELL), Math.floor(l.z / CELL)); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(l); };
  const tryAdd = (l) => { if (!free(l)) return false; commit(l); lots.push(l); return true; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const R = (a) => a[0] + rnd() * (a[1] - a[0]);
  const mk = (x, z, rot, type, w, d, extra) => {
    const D = districtOf(x, z), range = (isRural(D) && RURAL_HEIGHT[type]) || H_RANGE[type] || [8, 20];
    return { x, z, w, d, h: Math.max(1, Math.round(R(range) * heightOf(D))), type, rot, v: rnd(), ...extra };
  };
  const sizeOf = (type) => { const s = SIZE[type] || [[20, 30], [14, 20]]; return [R(s[0]), R(s[1])]; };
  city._lotHelpers = { tryAdd, free, commit, mk, sizeOf, roadDist, inPark, pick, R };

  // ---- 修复轮 3（S06）：加油站 / 充电站按片区布点，城市广场 ----
  // 以前全城只有城外 4 个加油站（而且是最后才找空地塞进去的），city.plazas 一直是空数组。
  // 现在在撒建筑之前先占位：全城按 2.6 km 方格，每格在离格心最近的主 / 次干路边各放一座加油站和一座充电站；
  // 每个地铁换乘站和 CBD 中心旁边留一块 34 m 见方的广场。占位走的是和建筑同一套 free / commit，所以不会和楼、路、河、地铁口打架。
  city.energyStations = [];
  {
    const sideSite = (e, t, side, depth) => {
      const A = nodes[e.a], nx = -e.dir.z * side, nz = e.dir.x * side, off = city.edgeHalfWidth(e) + (e.sw || 3) + 3 + depth / 2;
      return { x: A.x + e.dir.x * e.length * t + nx * off, z: A.z + e.dir.z * e.length * t + nz * off, rot: Math.atan2(e.dir.x, e.dir.z) + Math.PI / 2 };
    };
    const roadEdges = edges.filter(e => !e.closed && !e.gradeSep && !e.bridge && !e.removed && (e.cls === 'arterial' || e.cls === 'secondary') && e.length >= 70 && !e.roundaboutRole);
    const near = (x, z, r) => roadEdges.map(e => ({ e, d: Math.hypot((nodes[e.a].x + nodes[e.b].x) / 2 - x, (nodes[e.a].z + nodes[e.b].z) / 2 - z) })).filter(o => o.d < r).sort((p, q) => p.d - q.d || p.e.id - q.e.id);
    const place = (cands, w, d, make) => {
      for (const { e } of cands.slice(0, 24)) for (const side of [1, -1]) {
        const c = sideSite(e, 0.5, side, d), res = { x: c.x, z: c.z, w: w + 2, d, rot: c.rot, type: 'reserve' };
        prep(res); if (!free(res)) continue;
        commit(res); make(c, e); return true;
      }
      return false;
    };
    const B = city.bounds, STEP = 2600;
    for (let gx = B.minX + STEP / 2; gx < B.maxX; gx += STEP) for (let gz = B.minZ + STEP / 2; gz < B.maxZ; gz += STEP) {
      const D = districtOf(gx, gz); if (!D || D.none) continue;
      const cands = near(gx, gz, STEP * 0.6); if (!cands.length) continue;
      for (const kind of ['gas', 'charge']) {
        // 充电站优先放次干路边（场地小、离居住区近），加油站优先放主干路边
        const pref = cands.filter(o => (o.e.cls === 'arterial') === (kind === 'gas')), list = pref.length ? [...pref, ...cands.filter(o => !pref.includes(o))] : cands;
        place(list, 24, 38, (c, e) => {
          const l = { x: c.x, z: c.z, w: 24, d: 16, h: 6, type: 'gas', energy: kind, rot: c.rot, v: rnd() }; prep(l); lots.push(l);
          city.energyStations.push({ kind, x: c.x, z: c.z, edge: e.id, name: e.name + (kind === 'gas' ? '加油站' : '充电站') });
        });
      }
    }
    const plazaAt = (x, z, name) => place(near(x, z, 320), 34, 34, (c) => city.plazas.push({ x: c.x, z: c.z, w: 34, d: 34, rot: c.rot, name }));
    for (const st of (city.metro && city.metro.stations) || []) if ((st.lines || []).length >= 2) plazaAt(st.x, st.z, st.name + '站前广场');
    for (const zn of city.zones.filter(z => z.ch === 'C')) plazaAt(zn.x, zn.z, (zn.name || '中心') + '广场');
  }

  // CBD 中心越近越高
  const cbd = city.zones.filter(z => z.ch === 'C');
  const cbdBoost = (x, z) => { let m = 0; for (const c of cbd) m = Math.max(m, 1 - Math.hypot(c.x - x, c.z - z) / 900); return m; };

  // 1) 沿街布置
  // 核心临街与内填均先运行；扩展片区在后追加。
  function* fillFrontage(expansion) {
    const label = expansion ? '外围沿街建筑' : '城区沿街建筑';
    const base = expansion ? .64 : .05, weight = expansion ? .12 : .40;
    for (const [i, e] of edges.entries()) {
      if (i % 2000 === 0) yield [base + weight * i / edges.length, label];
      const A0 = nodes[e.a], B0 = nodes[e.b], D0 = districtOf((A0.x + B0.x) / 2, (A0.z + B0.z) / 2);
      if (!!D0?.suburb !== expansion) continue;
      if (e.closed || e.outer || e.bridge) continue;
      const ch = e.ch || 'R', pool = isRural(D0) ? RURAL_FRONT : e.arcade ? ['arcade'] : FRONT[ch] || FRONT.R;
      if (!pool.length) continue;
      const A = nodes[e.a];
      for (const side of [1, -1]) {
        const nx = -e.dir.z * side, nz = e.dir.x * side;
        const rot = Math.atan2(-nx, -nz);
        const setback = ch === 'C' ? 4 : ch === 'I' ? 10 : ch === 'O' ? 0.3 : ch === 'N' ? 8 : 1.5 + rnd() * 3;
        const off0 = city.edgeHalfWidth(e) + (e.sw || 3) + setback;
        let t = city.nodeRadius(e.a) + (ch === 'O' ? 2 : 6);
        const tEnd = e.length - city.nodeRadius(e.b) - (ch === 'O' ? 2 : 6);
        let first = true, prevType = null;
        while (t < tEnd) {
          let type = pick(pool);
          if (type === prevType && rnd() < 0.5) type = pick(pool);
          let [w, d] = sizeOf(type);
          if (t + w > tEnd + 3) { if (tEnd - t > 9) w = tEnd - t; else break; }
          const c = t + w / 2, off = off0 + d / 2;
          const x = A.x + e.dir.x * c + nx * off, z = A.z + e.dir.z * c + nz * off;
          const l = mk(x, z, rot, type, w, d, { ch, corner: first || t + w > tEnd - 12 });
          if (type === 'tower' || type === 'office') l.h = Math.round(l.h * (0.55 + cbdBoost(x, z) * 0.9));
          const D = districtOf(x, z);
          const allowed = (!expansion || (D?.suburb && isRural(D) === isRural(D0))) && keepAt(x, z, densityOf(D));
          const ok = allowed && tryAdd(l);
          if (!allowed) { t += w + 8; first = false; continue; }
          t += ok ? w + (ch === 'O' || e.arcade ? 0.2 : (e.cls === 'branch' && ch !== 'C' ? 4 + rnd() * 10 : 2 + rnd() * 6)) : 6;
          if (ok) prevType = type;
          first = false;
        }
      }
    }
  }
  yield* fillFrontage(false);
  // 2) 内部填充
  const core = city.core;
  const fillCompound = (x, z) => {
    const W = 95 + rnd() * 50, D = 90 + rnd() * 40, rot = angAt(x, z) + (rnd() - 0.5) * 0.08;
    const cp = { x, z, w: W, d: D, rot, type: 'compound', h: 0 };
    if (!free(cp)) return false;
    commit(cp);
    // 大门朝向最近道路
    const c = Math.cos(rot), s = Math.sin(rot);
    const tests = [[0, D / 2 + 6], [0, -D / 2 - 6], [W / 2 + 6, 0], [-W / 2 - 6, 0]];
    let gate = 0, gd = Infinity;
    tests.forEach(([a, b], k) => { const px = x + c * a + s * b, pz = z - s * a + c * b; const d = roadDist(px, pz); if (d < gd) { gd = d; gate = k; } });
    const hs = heightOf(districtOf(x, z));
    const hi = Math.max(1, Math.round((50 + Math.round(rnd() * 45)) * hs)), lo = Math.max(1, Math.round((30 + Math.round(rnd() * 25)) * hs));
    city.compounds.push({ x, z, w: W, d: D, rot, gate, name: '' });
    const n = W > 120 ? 3 : 2, rows = D > 110 ? 2 : 1, col = rnd();
    for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
      if (rows === 2 && r === 1 && k === Math.floor(n / 2) && rnd() < 0.6) continue;   // 中心绿地
      const bw = (W - 20) / n - 8, bd = 14 + rnd() * 3;
      const a = -W / 2 + 10 + (k + 0.5) * (W - 20) / n, b = rows === 1 ? -D * 0.12 : (r ? D * 0.22 : -D * 0.22);
      const lx = x + c * a + s * b, lz = z - s * a + c * b;
      const l = { x: lx, z: lz, w: Math.max(14, bw), d: bd, h: (k + r) % 2 ? lo : hi, type: 'residential', rot, v: col, ch: 'N', inCompound: true };
      prep(l); lots.push(l);
    }
    return true;
  };
  const fillCampus = (x, z) => {
    const W = 200, D = 150, rot = angAt(x, z) + (rnd() - 0.5) * 0.06;
    const cp = { x, z, w: W, d: D, rot, type: 'campus', h: 0 };
    if (!free(cp)) return false;
    commit(cp);
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (a, b) => [x + c * a + s * b, z - s * a + c * b];
    city.compounds.push({ x, z, w: W, d: D, rot, gate: 0, campus: true });
    const [tx, tz] = P(-45, 0); lots.push({ x: tx, z: tz, w: 96, d: 64, h: 0, type: 'track', rot, v: rnd(), ch: 'U', inCompound: true });
    for (const [a, b, w, d, h] of [[55, -45, 70, 18, 22], [55, 0, 70, 18, 18], [55, 45, 70, 18, 26], [-45, -62, 60, 14, 15]]) {
      const [lx, lz] = P(a, b); const l = { x: lx, z: lz, w, d, h: Math.max(1, Math.round(h * heightOf(districtOf(x, z)))), type: 'school', rot, v: rnd(), ch: 'U', inCompound: true }; prep(l); lots.push(l);
    }
    return true;
  };
  const fillArea = (area, targetDistrict = null, beltOnly = false) => {
  for (let x = area.minX + 20; x < area.maxX - 20; x += 0) {
    const ch0 = targetDistrict ? targetDistrict.ch : dAt(x, 0); const step0 = (isRural(targetDistrict) ? RURAL_INNER : INNER[ch0] || INNER.R)[1];
    for (let z = area.minZ + 20; z < area.maxZ - 20;) {
      if (targetDistrict && (districtOf(x, z)?.id !== targetDistrict.id || inLegacyCore(x, z))) { z += (isRural(targetDistrict) ? RURAL_INNER : INNER[targetDistrict.ch] || INNER.R)[1]; continue; }
      // 主城扩容带：只填旧核心包络以外的城市片区（组团片区仍由各自的 targetDistrict 轮次处理）
      if (beltOnly) { const Db = districtOf(x, z); if (inLegacyCore(x, z) || !Db || Db.suburb || Db.none) { z += (INNER[Db?.ch] || INNER.R)[1]; continue; } }
      const ch = dAt(x, z), [pool, step] = isRural(districtOf(x, z)) ? RURAL_INNER : INNER[ch] || INNER.R;
      const jx = x + (rnd() - 0.5) * step * 0.3, jz = z + (rnd() - 0.5) * step * 0.3;
      z += step;
      if (ch === 'X' || ch === 'W') continue;
      if (!pool.length || inPark(jx, jz, 20) || inRiver(jx, jz, 40)) continue;
      const D = districtOf(jx, jz);
      // 抖动不得把外围建筑撒出片区，绿带中的 X/W 仍保持留白。
      if (D?.suburb && dAt(jx, jz) !== ch) continue;
      if (targetDistrict && D?.id !== targetDistrict.id) continue;
      if (targetDistrict && inLegacyCore(jx, jz)) continue;
      if (beltOnly && (inLegacyCore(jx, jz) || !D || D.suburb || D.none)) continue;
      if (!keepAt(jx, jz, densityOf(D))) continue;
      if (D?.suburb && streetDist(jx, jz) > (ch === 'U' ? 180 : ch === 'N' ? 135 : 100)) continue;
      if (roadDist(jx, jz) < 4) continue;
      const type = pick(pool);
      if (type === 'compound') { fillCompound(jx, jz) || fillCompound(jx, jz + 20); continue; }
      if (type === 'campus') { fillCampus(jx, jz); continue; }
      let [w, d] = sizeOf(type);
      for (let k = 0; k < 3; k++) {
        const l = mk(jx, jz, angAt(jx, jz) + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * (ch === 'O' ? 0.3 : 0.05), type, w, d, { ch });
        if (type === 'tower' || type === 'office') l.h = Math.round(l.h * (0.5 + cbdBoost(jx, jz) * 0.95));
        if (tryAdd(l)) break;
        w *= 0.72; d *= 0.78; if (w < 9) break;
      }
    }
    x += Math.min(step0, 46);
  }
  };
  yield [.45, '中心城区地块'];
  fillArea(LEGACY_CORE);
  yield [.55, '新区地块'];
  fillArea(MAIN_AREA, null, true);
  yield* fillFrontage(true);
  const districts = DISTRICTS.filter(d => d.suburb && !d.none);
  for (const [i, D] of districts.entries()) {
    if (i % 4 === 0) yield [.76 + .1 * i / districts.length, '郊区地块'];
    const xs = D.poly.map(p => p[0]), zs = D.poly.map(p => p[1]);
    fillArea({ minX: Math.max(core.minX, Math.min(...xs)), maxX: Math.min(core.maxX, Math.max(...xs)), minZ: Math.max(core.minZ, Math.min(...zs)), maxZ: Math.min(core.maxZ, Math.max(...zs)) }, D);
  }
  yield [.86, '村镇与工业园区'];
  // 3) 郊区：村镇、工厂/物流、机场、农田、树林
  const inCore = (x, z, m = 0) => x > LEGACY_CORE.minX - m && x < LEGACY_CORE.maxX + m && z > LEGACY_CORE.minZ - m && z < LEGACY_CORE.maxZ + m;
  for (const zn of city._zoneDefs) {
    // 功能区采样点不再充当随机工厂种子；村镇/物流由显式 OUTER 定义。
    if (!zn.sub || inLegacyCore(zn.x, zn.z)) continue;
    const D = districtOf(zn.x, zn.z);
    if (D?.suburb) continue; // 已由有街道的片区地块生成，避免二次撒楼。
    const n = zn.sub === 'village' ? 120 : zn.sub === 'airport' ? 0 : 40;
    let placed = 0;
    for (let k = 0; k < n * 4 && placed < n; k++) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * zn.r, x = zn.x + Math.cos(a) * rr, z = zn.z + Math.sin(a) * rr;
      if (streetDist(x, z) > 100 || !keepAt(x, z, densityOf(districtOf(x, z)))) continue;
      let type, w, d, h;
      if (zn.sub === 'village') { type = 'house'; w = 8 + rnd() * 7; d = 7 + rnd() * 5; h = rnd() < 0.5 ? 4 : rnd() < 0.7 ? 7 : 10; }
      else { type = rnd() < 0.5 ? 'warehouse' : 'factory'; [w, d] = sizeOf(type); h = 8 + rnd() * 10; }
      if (tryAdd({ x, z, w, d, h: Math.max(1, Math.round(h * heightOf(districtOf(x, z)))), type, rot: Math.round(rnd() * 4) * Math.PI / 2 + (rnd() - 0.5) * 0.3, v: rnd(), ch: 'X' })) placed++;
    }
  }
  const apz = city._zoneDefs.find(z => z.sub === 'airport');
  if (apz && AIRPORT) city.airport = { ...AIRPORT, x: AIRPORT.terminal.x, z: AIRPORT.terminal.z };
  const gasNodes = nodes.filter(n => n.outer && n.edges.length >= 3 && !n.edges.some(id => edges[id].closed)).slice(0, 4);
  for (const nd of gasNodes) {
    for (let k = 0; k < 10; k++) { const l = { x: nd.x + 34 + k * 6, z: nd.z + 30, w: 24, d: 16, h: 6, type: 'gas', energy: 'gas', rot: 0, v: rnd() }; if (tryAdd(l)) { city.energyStations.push({ kind: 'gas', x: l.x, z: l.z, edge: -1, name: '城郊加油站' }); break; } }
  }
  yield [.90, '农田与树林'];
  const FB = city.bounds;
  for (let x = FB.minX + 80; x < FB.maxX - 80; x += 150) for (let z = FB.minZ + 80; z < FB.maxZ - 80; z += 150) {
    const cx = x + 75, cz = z + 75;
    if (dAt(cx, cz) !== 'X') continue;
    if (apz && Math.hypot(cx - apz.x, cz - apz.z) < 900) continue;
    if (inMetro(cx, cz, 70) || inCorridor(cx, cz, 100)) continue;
    if (roadDist(cx, cz) < 50) continue;
    if (city._zoneDefs.some(zn => !inCore(zn.x, zn.z, 100) && Math.hypot(zn.x - cx, zn.z - cz) < zn.r + 30)) continue;
    if (inRiver(cx, cz, 70)) continue;
    if (rnd() < 0.66) city.farms.push({ x: cx, z: cz, w: 135, d: 135, rot: (rnd() - 0.5) * 0.08, crop: Math.floor(rnd() * 4) });
    else city.forests.push({ x: cx, z: cz, r: 65 });
  }
  // 田园片区的未建空地：追加少量田块/小树林，不改旧X区域的采样或随机序列。
  // 独立170m格网且足迹≤122m，不需要commit，也不会让相邻田块重叠。
  for (let x = Math.ceil(FB.minX / 170) * 170 + 85; x < FB.maxX; x += 170) for (let z = Math.ceil(FB.minZ / 170) * 170 + 85; z < FB.maxZ; z += 170) {
    const D = districtOf(x, z);
    if (!isRural(D) || inLegacyCore(x, z) || !keepAt(x + 37, z - 59, 0.52)) continue;
    const forest = keepAt(x - 71, z + 43, 0.16), rot = angAt(x, z), w = forest ? 78 : 114, d = forest ? 78 : 94;
    // 多留4m缓冲（树冠/田埂）；复用已有SAT桶检查lot与compound，但不要求贴街。
    const probe = { x, z, w: w + 8, d: d + 8, rot, h: 0, type: 'landscape' };
    if (!free(probe, true)) continue;
    if (inPark(x, z, probe._r) || inMetro(x, z, probe._r) || inRiver(x, z, probe._r + 8)) continue;
    // 内部采样可发现完全包在田块内的道路/小水面；free已检查外缘及已有建筑。
    let clear = true;
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let a = -probe.w / 2; a <= probe.w / 2 && clear; a += probe.w / Math.ceil(probe.w / 12))
      for (let b = -probe.d / 2; b <= probe.d / 2; b += probe.d / Math.ceil(probe.d / 12)) {
        const px = x + c * a + s * b, pz = z - s * a + c * b;
        if (districtOf(px, pz)?.id !== D.id || roadDist(px, pz) < 10 || inRiver(px, pz, 8) || inPark(px, pz, 4) || inReserve(px, pz, 4)) { clear = false; break; }
      }
    if (!clear) continue;
    if (forest) city.forests.push({ x, z, r: 35 });
    else city.farms.push({ x, z, w, d, rot, crop: (Math.floor(x / 170) + Math.floor(z / 170) + (city.seed || 1)) & 3 });
  }
  // 仅桥梁附近地块进入桥墩避让桶，流式首次见桥无需扫描全城建筑。
  if (decisions) decisions.finish();
  yield [.96, '桥梁周边地块'];
  city._roadPierLots = new Map();
  for (const l of lots) {
    const r = Math.hypot(l.w, l.d) / 2;
    let nearGrade = false;
    for (let i = Math.floor((l.x - r) / RG); i <= Math.floor((l.x + r) / RG) && !nearGrade; i++) for (let j = Math.floor((l.z - r) / RG); j <= Math.floor((l.z + r) / RG); j++)
      if ((rgrid.get(K(i, j)) || []).some(e => e.gradeSep)) { nearGrade = true; break; }
    if (nearGrade) for (let i = Math.floor((l.x - r) / 80); i <= Math.floor((l.x + r) / 80); i++) for (let j = Math.floor((l.z - r) / 80); j <= Math.floor((l.z + r) / 80); j++) {
      const k = i + ':' + j; if (!city._roadPierLots.has(k)) city._roadPierLots.set(k, []); city._roadPierLots.get(k).push(l);
    }
    // 第 11 轮 · 内存：这里以前用 delete。V8 里对对象 delete 属性会把它变成“字典模式”，10 万个地块每个多占几百字节，
    // 整座城市因此多出约 70 MB 堆内存。改成置空：键还在，但没有任何代码再读它们（JSON 序列化也会跳过 undefined）。
    l._c = undefined; l._r = undefined;
  }
  // 建完以后，只在建造期间用的碰撞桶 / 高架缓存不再需要；它们被 city._roadDist 的闭包连带着留在内存里，这里清掉。
  bins.clear(); gcell.clear(); dbox.clear(); rpack.clear(); delete city._lotHelpers;      // rpack 用到时会按格重新生成
}
