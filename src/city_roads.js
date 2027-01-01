// 道路几何：路面、路口、人行道、隔离带、标线、贴花
import { GeoBuilder, hex } from './city_geo.js';
import { deckMixSet, insideOtherDeck, RAIL_PAD } from './deck_overlap.js';
import * as THREE from 'three';
import { metroStructureConflict, chunkKey, chunkCoords } from './city_furniture.js';
import { getApproachLanes, isBrtLane, sharedRightApproach, ROAD_ARROW_CELLS } from './lane_rules.js';

const WHITE = hex('#f0f0ea'), YELLOW = hex('#f2c230'), CURB = hex('#a9a9a4');

const ROAD_TINT = { old: [0.6, 0.57, 0.54], ind: [0.86, 0.85, 0.82], new: [0.9, 0.9, 0.92], cbd: [0.95, 0.95, 0.95], rural: [0.92, 0.9, 0.86] };
// 桥：桥面（路面已画在 y=0，江面低于地面）、两侧人行道 + 护栏、桥墩、主梁侧板
function bridgeDeck(city, e, P, t0, t1, hw, rail, walk, shoulder) {
  const inRiver = (x, z, pad) => city.water.inWater(x, z, pad);
  if (e.outer) {   // 外围长路段：只在江面范围内加护栏/桥头
    let a = null, b = null;
    for (let t = t0; t <= t1; t += 5) { const p = P(t, 0); if (inRiver(p[0], p[1], 12)) { if (a === null) a = t; b = t; } }
    if (a === null) return; t0 = a; t1 = b;
  }
  const h = Math.atan2(e.dir.x, e.dir.z), L = t1 - t0, mid = (t0 + t1) / 2;
  for (const sd of [1, -1]) {
    const pw = P(mid, sd * (hw + 1.5)); walk.box(pw[0], 0, pw[1], 3, 0.2, L, h, [0.85, 0.85, 0.83]);
    const pr = P(mid, sd * (hw + 2.9)); rail.box(pr[0], 0.2, pr[1], 0.15, 0.12, L, h, hex('#d8dde2'));
    rail.box(pr[0], 1.15, pr[1], 0.12, 0.1, L, h, hex('#d8dde2'));
    for (let t = t0; t <= t1; t += 2.5) { const pp = P(t, sd * (hw + 2.9)); rail.box(pp[0], 0.2, pp[1], 0.1, 1.0, 0.1, h, hex('#aab2ba')); }
    const pg = P(mid, sd * (hw + 3.05)); shoulder.box(pg[0], -2.2, pg[1], 0.3, 2.2, L, h, hex('#b8b4aa'));
  }
  // 桥墩（落到江面以下）
  for (let t = t0 + 30; t < t1 - 20; t += 50) { const pp = P(t, 0); shoulder.box(pp[0], -6, pp[1], 4, 4, hw * 1.6, h + Math.PI / 2, hex('#9e9a90')); }
  // 桥头灯柱
  for (const t of [t0 + 2, t1 - 2]) for (const sd of [1, -1]) { const pp = P(t, sd * (hw + 2.9)); rail.box(pp[0], 0, pp[1], 0.8, 2.2, 0.8, h, hex('#c9c3b5')); }
}

const roadY = (city, e, t) => city.edgeHeight ? city.edgeHeight(e, Math.max(0, Math.min(1, t / e.length))) : (e.y0 || 0) + ((e.y1 || 0) - (e.y0 || 0)) * t / e.length;
// 纵断面棱柱：只包梁体/护栏的截面，不向地面挤出挡墙。
function gradeBox(g, P, a, b, left, right, low, high, col) {
  const A = P(a, left, low), B = P(b, left, low), C = P(b, right, low), D = P(a, right, low);
  const E = P(a, left, high), F = P(b, left, high), G = P(b, right, high), H = P(a, right, high), uv = [0, 0];
  g.quad(E, F, G, H, uv, uv, uv, uv, col, [0, 1, 0]);
  g.quad(A, D, C, B, uv, uv, uv, uv, col, [0, -1, 0]);
  for (const [p, q, r, s] of [[A, B, F, E], [B, C, G, F], [C, D, H, G], [D, A, E, H]]) {
    const cx = (A[0] + C[0]) / 2, cz = (A[2] + C[2]) / 2;
    g.quad(p, q, r, s, uv, uv, uv, uv, col, [(p[0] + q[0]) / 2 - cx, 0, (p[2] + q[2]) / 2 - cz]);
  }
}
// 同幅连续边共用斜接截面，弯道既不留外角缝，也不叠两块共面的三角形。
function gradeMiter(city, e, n) {
  const ownSign = e.a === n.id ? 1 : -1;
  const other = n.edges.map(id => city.edges[id]).filter(q => q.id !== e.id && q.gradeSep && !!q.ramp === !!e.ramp && q.motorway === e.motorway && Math.abs(city.edgeHalfWidth(q) - city.edgeHalfWidth(e)) < 0.1);
  if (other.length !== 1) return [-e.dir.z, e.dir.x];
  const q = other[0], sg = q.a === n.id ? -ownSign : ownSign;
  const mx = -e.dir.z - q.dir.z * sg, mz = e.dir.x + q.dir.x * sg, d = mx * -e.dir.z + mz * e.dir.x;
  if (d < 0.5) return [-e.dir.z, e.dir.x];
  return [mx / d, mz / d];
}
function gradeRoad(city, e, road, mark, rail, shoulder) {
  const A = city.nodes[e.a], B = city.nodes[e.b], hw = city.edgeHalfWidth(e);
  const t0 = A.edges.every(id => city.edges[id].gradeSep) ? 0 : city.nodeRadius(A), t1 = e.length - (B.edges.every(id => city.edges[id].gradeSep) ? 0 : city.nodeRadius(B));
  const ma = gradeMiter(city, e, A), mb = gradeMiter(city, e, B);
  const P = (t, lat, y = 0) => {
    const blend = Math.min(12, e.length / 2);
    const w = Math.max(0, 1 - t / blend), v = Math.max(0, 1 - (e.length - t) / blend);
    const nx = -e.dir.z + (ma[0] + e.dir.z) * w + (mb[0] + e.dir.z) * v, nz = e.dir.x + (ma[1] - e.dir.x) * w + (mb[1] - e.dir.x) * v;
    return [A.x + e.dir.x * t + nx * lat, roadY(city, e, t) + y, A.z + e.dir.z * t + nz * lat];
  };
  // 匝道渐变段与主线共用桥面：落在另一幅行车道里的护栏/边线不画
  const mix = deckMixSet(city).has(e.id), STEP = mix ? 4 : 12;
  const hidden = (t, lat, pad) => { if (!mix) return false; const c = P(t, lat); return insideOtherDeck(city, e, c[0], c[2], c[1], pad); };
  const noRail = (t, lat) => (e.ramp && roadY(city, e, t) < 0.9) || hidden(t, lat, RAIL_PAD);
  const line = (lat, a, b, w, col) => {
    for (let t = a; t < b; t += STEP) { const q = Math.min(b, t + STEP); if (hidden((t + q) / 2, lat)) continue; const p = [P(t, lat - w / 2, 0.025), P(q, lat - w / 2, 0.025), P(q, lat + w / 2, 0.025), P(t, lat + w / 2, 0.025)]; mark.quad(...p, ...p.map(() => [0, 0]), col, [0, 1, 0]); }
  };
  const dash = (lat, a, b) => { for (let t = a; t < b; t += 15) line(lat, t, Math.min(b, t + 6), 0.15, WHITE); };
  for (let t = t0; t < t1; t += 12) {
    // 匝道与主线共面的那一段略微抬高 8mm，避免两块路面闪烁
    const q = Math.min(t1, t + 12);
    if (mix && e.ramp) {
      // 匝道在主线桥面范围内不再另铺一层路面（否则盖住主线车道线、两层沥青闪烁）：按 4m×3 条细分，只画露在外面的部分
      for (let u = t; u < q; u += 4) {
        const v = Math.min(q, u + 4);
        for (let k = 0; k < 3; k++) {
          const l0 = -hw + (2 * hw) * k / 3, l1 = -hw + (2 * hw) * (k + 1) / 3;
          if (hidden((u + v) / 2, (l0 + l1) / 2, -0.2)) continue;
          const pp = [P(u, l0, 0.008), P(v, l0, 0.008), P(v, l1, 0.008), P(u, l1, 0.008)];
          road.quad(...pp, ...pp.map(w => [w[0] / 8, w[2] / 8]), ROAD_TINT[e.style] || [1, 1, 1], [0, 1, 0]);
        }
      }
    } else {
      const p = [P(t, -hw), P(q, -hw), P(q, hw), P(t, hw)];
      road.quad(...p, ...p.map(v => [v[0] / 8, v[2] / 8]), ROAD_TINT[e.style] || [1, 1, 1], [0, 1, 0]);
    }
    if (Math.max(roadY(city, e, t), roadY(city, e, q)) > 1) gradeBox(shoulder, P, t, q, -hw - 0.7, hw + 0.7, -1.25, -0.08, hex('#aaa79f'));
    for (const sd of [-1, 1]) {
      gradeBox(shoulder, P, t, q, sd * hw, sd * (hw + 0.7), -0.07, -0.005, hex('#66676a'));
      const ra = A.edges.length > 2 ? 16 : t0, rb = B.edges.length > 2 ? e.length - 16 : t1;
      for (let u = Math.max(t, ra), ue = Math.min(q, rb); u < ue; u += STEP) { const v = Math.min(ue, u + STEP); if (!noRail((u + v) / 2, sd * (hw + 0.45))) gradeBox(rail, P, u, v, sd * (hw + 0.25), sd * (hw + 0.65), 0.12, 1.22, hex('#c8c8c1')); }
    }
    if (!e.oneway && e.median > 0) {
      const ra = A.edges.length > 2 ? 16 : t0, rb = B.edges.length > 2 ? e.length - 16 : t1;
      for (let u = Math.max(t, ra), ue = Math.min(q, rb); u < ue; u += STEP) { const v = Math.min(ue, u + STEP); if (!noRail((u + v) / 2, 0)) gradeBox(rail, P, u, v, -0.3, 0.3, 0.02, 0.94, hex('#bdbab2')); }
    }
  }
  for (const sd of [-1, 1]) line(sd * (hw - 0.18), t0, t1, 0.18, WHITE);
  if (e.oneway) {
    for (let k = 1; k < e.lanes; k++) dash(-hw + k * e.laneWidth, t0 + 2, t1 - 2);
    // 匝道导向箭头与减速横线沿纵坡贴地，绝不画成对向双幅。
    if (e.ramp && t1 - t0 > 24 && !hidden((t0 + t1) / 2, 0)) {
      const sg = e.oneway, mid = (t0 + t1) / 2;
      line(0, mid - 3, mid + 3, 0.18, WHITE);
      for (const sd of [-1, 1]) {
        const a = P(mid + sg * 3, 0, 0.028), b = P(mid, sd * 0.85, 0.028), dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz), nx = -dz / L * 0.1, nz = dx / L * 0.1;
        mark.quad([a[0] + nx, a[1], a[2] + nz], [b[0] + nx, b[1], b[2] + nz], [b[0] - nx, b[1], b[2] - nz], [a[0] - nx, a[1], a[2] - nz], [0, 0], [0, 0], [0, 0], [0, 0], WHITE, [0, 1, 0]);
      }
    }
  } else for (const sd of [-1, 1]) {
    line(sd * (e.median / 2 + 0.12), t0, t1, 0.15, YELLOW);
    for (let k = 1; k < e.lanes; k++) dash(sd * (e.median / 2 + k * e.laneWidth), t0 + 2, t1 - 2);
  }
  // 桥墩候选固定间距；只移动/省略柱，不在交叉道路上落墩。
  const airportAccess=e.ramp && e.interchange==='airport' ? city.airport?.blocksPier : null;
  const pierLaterals=airportAccess?[0,-hw*.7,hw*.7,-hw-3.5,hw+3.5,-hw-8.5,hw+8.5]:[0,-hw*.7,hw*.7,-hw-3.5,hw+3.5];
  pier: for (let base = 22; base < e.length - 12; base += 46) {
    for (const offset of [0, 9, -9, 18, -18]) for (const lat of pierLaterals) {
      const t = base + offset; if (t < 10 || t > e.length - 10) continue;
      const p = P(t, lat), top = p[1] - 1.25; if (top < 4.5) continue;
      if(airportAccess?.(p[0],p[2],1.85))continue; // 2.6 m column half-diagonal, ground footprint
      let clear = true;
      for (const other of city.edgesNear ? city.edgesNear(p[0], p[2], 120) : city.edges) {
        if (other.id === e.id) continue;
        const B = city.nodes[other.a], al = Math.max(0, Math.min(other.length, (p[0] - B.x) * other.dir.x + (p[2] - B.z) * other.dir.z));
        const y = roadY(city, other, al);
        if (y > top + 1 || y + 4.5 < 0) continue;
        if (Math.hypot(p[0] - B.x - other.dir.x * al, p[2] - B.z - other.dir.z * al) < city.edgeHalfWidth(other) + 2.5) { clear = false; break; }
      }
      if (!clear || city.inLandmark?.(p[0], p[2], 3) || city.nearMetroEnt?.(p[0], p[2], 4)) continue;
      if (city._roadPierLots === undefined) {
        city._roadPierLots = new Map();
        for (const l of city.buildingLots || []) { const r = Math.hypot(l.w, l.d) / 2; for (let i = Math.floor((l.x - r) / 80); i <= Math.floor((l.x + r) / 80); i++) for (let j = Math.floor((l.z - r) / 80); j <= Math.floor((l.z + r) / 80); j++) { const k = i + ':' + j; if (!city._roadPierLots.has(k)) city._roadPierLots.set(k, []); city._roadPierLots.get(k).push(l); } }
      }
      for (const l of city._roadPierLots.get(Math.floor(p[0] / 80) + ':' + Math.floor(p[2] / 80)) || []) {
        const dx = p[0] - l.x, dz = p[2] - l.z, c = Math.cos(l.rot), s = Math.sin(l.rot);
        if (Math.abs(dx * c - dz * s) < l.w / 2 + 2 && Math.abs(dx * s + dz * c) < l.d / 2 + 2) { clear = false; break; }
      }
      if (!clear) continue;
      const bottom = city.water?.inWater(p[0], p[2], 0) ? -6 : 0;
      if (metroStructureConflict(city, p[0], p[2], bottom, top, 2)) continue;
      const cap = P(t, lat / 2), capWidth = Math.max(hw * 1.6, Math.abs(lat) + 2.6);
      let railClear = true;
      for (let q = -capWidth / 2; q <= capWidth / 2; q += 2) {
        const x = cap[0] - e.dir.z * q, z = cap[2] + e.dir.x * q;
        if (airportAccess?.(x,z,1.74,top-.55) || metroStructureConflict(city, x, z, top - 0.55, top, 2)) { railClear = false; break; }
      }
      if (!railClear) continue;
      shoulder.box(p[0], bottom, p[2], 2.6, top - bottom - 0.5, 2.6, 0, hex('#a29f96'));
      shoulder.box(cap[0], top - 0.55, cap[2], capWidth, 0.55, 2.8, Math.atan2(e.dir.x, e.dir.z), hex('#aaa79f'));
      continue pier;
    }
  }
}

// 远景路面：整城只含路面四边形与路口（单网格，常驻）
export function buildFarRoads(city) {
  const g = new GeoBuilder(), chunks = [];
  for (const e of city.edges) {
    if (e.outer && !e.gradeSep) continue;   // 常驻道路已有完整顶面，不能再叠一层远景
    const A = city.nodes[e.a], B = city.nodes[e.b], hw = city.edgeHalfWidth(e) + (e.gradeSep ? 0.7 : e.sw || 0);
    const dx = e.dir.x, dz = e.dir.z, nx = -dz, nz = dx, L = e.length;
    const P = (t, lat) => [A.x + dx * t + nx * lat, roadY(city, e, t) - 0.04, A.z + dz * t + nz * lat];
    const c = e.style === 'old' ? hex('#5a5652') : hex('#6b6d70');
    g.quad(P(0, -hw), P(L, -hw), P(L, hw), P(0, hw), [0, 0], [0, 0], [0, 0], [0, 0], c, [0, 1, 0]);
    const [i, j] = chunkCoords(chunkKey((A.x + B.x) / 2, (A.z + B.z) / 2));
    for (let k = 0; k < 6; k++) chunks.push((i + 0.5) / 128, (j + 0.5) / 128);
  }
  const geo = g.build(); geo.setAttribute('farChunk', new THREE.Float32BufferAttribute(chunks, 2));
  return geo;
}

export function roundaboutIsland(r) {
  return r.polygon.slice(0, -1).map(p => [r.x + (p.x - r.x) * (1 - 7 / r.radius), r.z + (p.z - r.z) * (1 - 7 / r.radius)]);
}

export function buildRoundaboutIslands(city) {
  const g = new GeoBuilder(), curb = hex('#c7c5b9'), grass = hex('#577c42');
  for (const r of city.roundabouts || []) {
    const P = roundaboutIsland(r), uv = [0, 0];
    g.fan(r.x, r.z, P, .26, grass);
    for (let i = 0; i < P.length; i++) {
      const [x,z] = P[i], [xx,zz] = P[(i + 1) % P.length];
      g.quad([x,0,z],[xx,0,zz],[xx,.26,zz],[x,.26,z],uv,uv,uv,uv,curb,[x+xx-2*r.x,0,z+zz-2*r.z]);
      g.strip(x,z,xx,zz,.26,.27,curb);
    }
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI * .2, d = r.radius * .29, x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d;
      g.cyl(x,.26,z,1.45,.96,.62,8,hex(i % 2 ? '#49663c' : '#667c40'));
    }
  }
  return g.build();
}

// 仅构建给定路段/路口/站点/斑马线（分块流式加载）
export function buildRoadGeometry(city, edgeList = city.edges, nodeList = city.nodes, stopList = city.stops, cwList = city.crosswalks) {
  const gen=buildRoadGeometrySteps(city,edgeList,nodeList,stopList,cwList,false);
  for(;;){const r=gen.next();if(r.done)return r.value;}
}
export function* buildRoadGeometrySteps(city, edgeList = city.edges, nodeList = city.nodes, stopList = city.stops, cwList = city.crosswalks, staged=true) {
  const road = new GeoBuilder(), roadOld = new GeoBuilder(), mark = new GeoBuilder(), walk = new GeoBuilder(), green = new GeoBuilder();
  const arrows = new GeoBuilder(), busText = new GeoBuilder(), rail = new GeoBuilder(), tactile = new GeoBuilder(), shoulder = new GeoBuilder();
  const junction = (n) => n.edges.length >= 3 || n.signal;
  const BRT_RED = hex('#9a3b2c');
  const builders=[road,roadOld,mark,walk,green,arrows,busText,rail,tactile,shoulder];
  const nv=()=>builders.reduce((n,b)=>n+b.nv,0);
  let items=0,lastNv=0;
  const checkpoint=()=>++items>=6||nv()-lastNv>=2400;
  const reset=()=>{items=0;lastNv=nv();};
  const brtStops = new Map();                                    // BRT 站台按 边:方向 索引，用于画停靠框
  for (const st of city.stops || []) if (st.brt) { const k = st.edge + ':' + st.dirSign; if (!brtStops.has(k)) brtStops.set(k, []); brtStops.get(k).push(st); }

  for (const e of edgeList) {
    if(staged&&checkpoint()){yield;reset();}
    if (e.gradeSep) { gradeRoad(city, e, road, mark, rail, shoulder); continue; }
    const SW = e.sw || city.sidewalk;
    const A = city.nodes[e.a], B = city.nodes[e.b];
    const ra = city.nodeRadius(A), rb = city.nodeRadius(B);
    const dx = e.dir.x, dz = e.dir.z, nx = -dz, nz = dx;
    const hw = city.edgeHalfWidth(e);
    const P = (t, lat) => [A.x + dx * t + nx * lat, A.z + dz * t + nz * lat];
    const t0 = ra, t1 = e.length - rb;
    // 路面（老城区：更暗更粗糙的独立材质）
    const q = [P(t0, -hw), P(t1, -hw), P(t1, hw), P(t0, hw)];
    (e.style === 'old' ? roadOld : road).quad(...q.map(p => [p[0], 0, p[1]]), ...q.map(p => [p[0] / 8, p[1] / 8]), ROAD_TINT[e.style] || [1, 1, 1], [0, 1, 0]);
    if (e.roundaboutRole === 'ring') {
      // 单向单幅：不画双黄线或人行道；接入口留出连续的合流开口。
      mark.strip(...P(t0, -hw + .2), ...P(t1, -hw + .2), .14, .021, WHITE);
      mark.strip(...P(t0, hw - .2), ...P(t1, hw - .2), .14, .021, WHITE);
      continue;
    }
    if (e.bridge) { bridgeDeck(city, e, P, t0, t1, hw, rail, walk, shoulder); if (!e.outer) continue; }
    // 人行道（两侧，端部收进以免伸入路口）
    const rural = e.outer && !e.closed;
    if (e.closed || rural) {
      // 封闭道路/郊区：路肩 + 护栏（波形梁），无人行道
      for (const sd of [1, -1]) {
        const ps = P((t0 + t1) / 2, sd * (hw + 1.5));
        shoulder.box(ps[0], -0.01, ps[1], 3, 0.02, t1 - t0, Math.atan2(dx, dz), hex(rural ? '#8d7f66' : '#55575b'));
        if (e.closed) {
          const pr = P((t0 + t1) / 2, sd * (hw + 0.6)); rail.box(pr[0], 0.45, pr[1], 0.12, 0.35, t1 - t0, Math.atan2(dx, dz), hex('#c9ced3'));
          for (let t = t0; t < t1; t += 12) { const pp = P(t, sd * (hw + 0.7)); rail.box(pp[0], 0, pp[1], 0.12, 0.8, 0.12, 0, hex('#9aa0a6')); }
        }
      }
      if (e.closed) { const pm = P((t0 + t1) / 2, 0); rail.box(pm[0], 0, pm[1], 0.6, 0.9, t1 - t0, Math.atan2(dx, dz), hex('#bdbab2')); }
    }
    for (const sd of (e.closed || rural) ? [] : [1, -1]) {
      const a0 = t0, a1 = t1;
      const pa = P((a0 + a1) / 2, sd * (hw + SW / 2));
      walk.box(pa[0], 0, pa[1], SW, 0.15, a1 - a0 + (A.edges.length <= 1 ? 0 : 0), Math.atan2(dx, dz), [1, 1, 1], { uvU: 4, uvV: 4, topCol: [1, 1, 1], topWorld: 3 });
      // 盲道：沿人行道中线
      const pt = P((a0 + a1) / 2, sd * (hw + SW * 0.42)); tactile.box(pt[0], 0.151, pt[1], 0.5, 0.01, Math.max(1, a1 - a0 - 4), Math.atan2(dx, dz), [1, 1, 1], { noTop: false, topWorld: 0.5 });
      // 路缘石
      const pc = P((a0 + a1) / 2, sd * (hw + 0.12));
      walk.box(pc[0], 0, pc[1], 0.25, 0.17, a1 - a0, Math.atan2(dx, dz), CURB);
    }
    // 中央隔离带 / 中线
    const L = t1 - t0;
    const line = (lat, ta, tb, w, col) => { const p = P(ta, lat), r = P(tb, lat); mark.strip(p[0], p[1], r[0], r[1], w, 0.02, col); };
    const dashed = (lat, ta, tb, w, col, dash, gap) => { for (let t = ta; t < tb; t += dash + gap) line(lat, t, Math.min(tb, t + dash), w, col); };
    if (e.closed) {
      line(e.median / 2 - 0.3, t0, t1, 0.2, YELLOW); line(-e.median / 2 + 0.3, t0, t1, 0.2, YELLOW);
    } else if (e.cls === 'arterial' || e.greenMedian) {
      const pm = P((t0 + t1) / 2, 0);
      if(!e.tram) green.box(pm[0], 0, pm[1], e.median, 0.25, Math.max(1, L - 2), Math.atan2(dx, dz), hex('#4d7d34'), { topCol: hex('#4f8a38') });
      line(e.median / 2 + 0.1, t0, t1, 0.15, YELLOW); line(-e.median / 2 - 0.1, t0, t1, 0.15, YELLOW);
    } else if (e.cls === 'secondary') {
      line(0.1, t0, t1, 0.12, YELLOW); line(-0.1, t0, t1, 0.12, YELLOW);
    } else {
      dashed(0, t0 + 1, t1 - 1, 0.12, YELLOW, 2, 4);
    }
    // 车道分隔线；sd=+1 为 a→b 车道（进口端在 b），sd=-1 进口端在 a
    for (const sd of [1, -1]) {
      const brtLane = isBrtLane(e, sd),share=sharedRightApproach(city,e,sd);
      const flat = !e.bridge && !e.gradeSep && !e.elevated;
      const inT = sd > 0 ? t1 : t0, solidA = sd > 0 ? Math.max(t0, t1 - 30) : t0, solidB = sd > 0 ? t1 : Math.min(t1, t0 + 30);
      const dA = sd > 0 ? t0 + 2 : t0 + 30, dB = sd > 0 ? t1 - 30 : t1 - 2;
      for (let k = 1; k < e.lanes; k++) {
        const lat = sd * (e.median / 2 + k * e.laneWidth);
        const isBus = e.busLane && k === e.lanes - 1;
        const col = isBus ? YELLOW : WHITE;
        if (isBus && brtLane) {
          // BRT 专用道分隔：社会车道一侧黄实线（不得驶入），公交一侧虚线（公交可借道超车）+ 间隔布置的矮隔离墩
          line(lat - sd * 0.2, t0, t1, 0.14, YELLOW);
          if (dB > dA) dashed(lat + sd * 0.2, dA, dB, 0.14, YELLOW, 6, 9);
          line(lat + sd * 0.2, solidA, solidB, 0.14, YELLOW);
          if (flat) for (let t = dA + 14; t < dB - 18; t += 20) {
            const p = P(t + 2, lat); green.box(p[0], 0, p[1], 0.2, 0.1, 4, Math.atan2(dx, dz), hex('#d9a81c'), { topCol: hex('#f0c63a') });
          }
          continue;
        }
        if(isBus&&share){
          const a=inT-sd*share.start,b=inT-sd*share.guide;
          if(sd>0)dashed(lat,dA,a,.15,YELLOW,6,9);else dashed(lat,a,dB,.15,YELLOW,6,9);
          dashed(lat,Math.min(a,b),Math.max(a,b),.20,YELLOW,2.5,2.5);
          // White channelisation line at shared terminal guide; the right-only
          // borrowing rule is separately signed. Upstream remains bus priority.
          line(lat,solidA,solidB,.15,WHITE);
        }else{
          if (dB > dA) dashed(lat, dA, dB, 0.15, col, 6, 9);
          line(lat, solidA, solidB, 0.15, col);
        }
      }
      if (brtLane) {
        // BRT 专用道彩色铺装（砖红色），站台处画黄色停靠框
        const lc = sd * (e.median / 2 + (e.lanes - 0.5) * e.laneWidth), wL = e.laneWidth - 0.55;
        mark.strip(...P(t0, lc), ...P(t1, lc), wL, 0.0185, BRT_RED);
        for (const st of brtStops.get(e.id + ':' + sd) || []) {
          const tc = sd > 0 ? t0 + st.s : t1 - st.s, ta = Math.max(t0 + 1, tc - 9), tb = Math.min(t1 - 1, tc + 9);
          for (const o of [-1, 1]) line(lc + o * (wL / 2 - 0.25), ta, tb, 0.2, YELLOW);
          for (const t of [ta, tb]) { const a = P(t, lc - (wL / 2 - 0.15)), b = P(t, lc + (wL / 2 - 0.15)); mark.strip(a[0], a[1], b[0], b[1], 0.2, 0.021, YELLOW); }
          for (let t = ta + 1.5; t < tb - 1; t += 3) {                         // 框内斜线
            const a = P(t, lc - (wL / 2 - 0.35)), b = P(Math.min(tb - 0.3, t + 1.6), lc + (wL / 2 - 0.35)); mark.strip(a[0], a[1], b[0], b[1], 0.14, 0.021, YELLOW);
          }
        }
      }
      // 外侧边线
      if (e.bikeW) {
        const l0 = e.median / 2 + e.lanes * e.laneWidth, lm = sd * (l0 + e.bikeW / 2);
        mark.strip(...P(t0, lm), ...P(t1, lm), e.bikeW - 0.3, 0.019, hex('#3f8f5a'));
        line(sd * l0, t0, t1, 0.15, WHITE);
      }
      line(sd * (hw - 0.2), t0, t1, 0.15, WHITE);
      const endNode = sd > 0 ? B : A;
      const ds = sd;
      const U = city.usableLength(e);
      if (endNode.roundaboutRole === 'junction') {
        const t = inT - sd * 1.0;
        dashed(sd * (hw - .2), Math.max(t0, t - 2), Math.min(t1, t + 2), .15, .5, .5);
        // 双虚线加倒三角：让行而非停车线，只画入环方向。
        for (let lat = e.median / 2 + .45; lat < hw - .35; lat += .94) {
          for (const row of [0, .62]) {
            const a = P(t - sd * row, sd * lat), b = P(t - sd * row, sd * Math.min(hw - .1, lat + .55));
            mark.strip(...a, ...b, .23, .023, WHITE);
          }
        }
        for (let k = 0; k < e.lanes; k++) {
          const p = city.laneCenter(e, sd, k, U - 6), f = [Math.sin(p.h), Math.cos(p.h)];
          const q = (s, lat) => [p.x + f[0] * s - f[1] * lat, p.z + f[1] * s + f[0] * lat];
          const a = q(-1.25, -.75), b = q(-1.25, .75), c = q(1.25, 0);
          for (const [v,w] of [[a,b],[b,c],[c,a]]) mark.strip(...v, ...w, .17, .024, WHITE);
        }
      } else if (junction(endNode) && !e.closed && !endNode.outer) {
        // 停止线
        const a = P(inT, sd * (e.median / 2 + 0.2)), b = P(inT, sd * (hw - 0.1));
        const ox = -dx * sd * 0.25, oz = -dz * sd * 0.25;
        mark.strip(a[0] + ox, a[1] + oz, b[0] + ox, b[1] + oz, 0.45, 0.021, WHITE);
        // 导向箭头与 AI 共用进口车道功能表：只画 canTurn 后仍实际存在的转向。
        if (e.lanes > 1 && U >= 17) {
          const approach = getApproachLanes(city, e, ds);
          for (const lane of approach.lanes) {
            const ti = lane.arrowType;
            if (ti === null) continue;
            const c = city.laneCenter(e, ds, lane.laneIdx, U - Math.min(14,U*.48));
            arrows.decal(c.x, c.z, c.h, Math.min(6,U*.28), 1.6, 0.022, [ti/ROAD_ARROW_CELLS+2/(128*ROAD_ARROW_CELLS),0,(ti+1)/ROAD_ARROW_CELLS-2/(128*ROAD_ARROW_CELLS),1]);
          }
        }
      }
      if(share){
        for(const distance of [share.start-12,share.guide+9]){
          const c=city.laneCenter(e,sd,share.lane,U-distance);
          busText.decal(c.x,c.z,c.h,8,2.2,.022,[(256+2)/384,0,(384-2)/384,1]);
        }
      }
      // 公交专用文字
      if (e.busLane) {
        for (let s = 25; s < U - (share?share.start+5:40); s += brtLane ? 90 : 120) {
          const c = city.laneCenter(e, ds, e.lanes - 1, s);
          busText.decal(c.x, c.z, c.h, brtLane ? 8 : 10, 2.2, 0.022, brtLane ? [(128+2)/384,0,(256-2)/384,1] : [2/384,0,(128-2)/384,1]);
        }
      }
    }
    // 坑洼（rough）：深色斑块
    if (e.rough) {
      for (let t = t0 + 10; t < t1 - 10; t += 17) {
        const lat = ((t * 7.31) % 1 - 0.5) * hw * 1.4, p = P(t, lat);
        const pts = []; for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, rr = 0.5 + ((k * 3.7 + t) % 1) * 0.5; pts.push([p[0] + Math.cos(a) * rr, p[1] + Math.sin(a) * rr]); }
        mark.fan(p[0], p[1], pts, 0.015, hex('#2a2a2c'));
      }
    }
  }
  // 站点：约 36m 双泊位黄色“公交停靠区”框，仍夹在路段可用范围。
  for (const st of stopList) {
    if(staged&&checkpoint()){yield;reset();}
    const e = city.edges[st.edge], U = city.usableLength(e);
    const s0 = Math.max(0, st.s - 26), s1 = Math.min(U, st.s + 10);
    const a = city.laneCenter(e, st.dirSign, e.lanes - 1, s0), b = city.laneCenter(e, st.dirSign, e.lanes - 1, s1);
    const rx = -Math.cos(a.h), rz = Math.sin(a.h), hl = e.laneWidth / 2 - 0.3;
    for (const sd of [-1, 1]) mark.strip(a.x + rx * hl * sd, a.z + rz * hl * sd, b.x + rx * hl * sd, b.z + rz * hl * sd, 0.15, 0.023, YELLOW);
    mark.strip(a.x + rx * hl, a.z + rz * hl, b.x - rx * hl, b.z - rz * hl, 0.15, 0.023, YELLOW);
    mark.strip(a.x - rx * hl, a.z - rz * hl, b.x + rx * hl, b.z + rz * hl, 0.15, 0.023, YELLOW);
  }
  // 路口铺面：各进口道端点 + 外侧（钝角/弯道外侧）斜接点；转角人行道按实际夹角生成多边形
  const X2 = (p, u, q, v) => { const den = u[0] * v[1] - u[1] * v[0]; if (Math.abs(den) < 1e-4) return null; const t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / den; return [p[0] + u[0] * t, p[1] + u[1] * t]; };
  // 弯折点曲线段：中心线取与两条边相切的二次曲线（起止点 = 两条边各自退让 r 处，控制点 = 节点），
  // 与 AI/线路在节点内走的 turnCurve 是同一族曲线。内侧曲率半径不够（会自相交）或两边不是普通地面道路时返回 false，沿用原来的斜接铺面。
  const bendSweep = (n, r, L, oldN) => {
    const [p, q] = L, e1 = p.e, e2 = q.e;
    if (e1.gradeSep || e2.gradeSep || e1.roundaboutRole || e2.roundaboutRole || e1.bridge || e2.bridge || r < 1.5) return false;
    const E1 = [n.x + p.u[0] * r, n.z + p.u[1] * r], E2 = [n.x + q.u[0] * r, n.z + q.u[1] * r], N0 = [n.x, n.z];
    const th = Math.acos(Math.max(-1, Math.min(1, -(p.u[0] * q.u[0] + p.u[1] * q.u[1]))));
    const K = th < 0.02 ? 1 : Math.max(2, Math.min(14, Math.ceil(th / (5 * Math.PI / 180))));
    const sw = p.sw && q.sw && !n.outer;
    const bx = 2 * (E1[0] - 2 * N0[0] + E2[0]), bz = 2 * (E1[1] - 2 * N0[1] + E2[1]);
    const S = [];
    for (let i = 0; i <= K; i++) {
      const t = i / K, u = 1 - t;
      const x = u * u * E1[0] + 2 * u * t * N0[0] + t * t * E2[0], z = u * u * E1[1] + 2 * u * t * N0[1] + t * t * E2[1];
      let tx = 2 * u * (N0[0] - E1[0]) + 2 * t * (E2[0] - N0[0]), tz = 2 * u * (N0[1] - E1[1]) + 2 * t * (E2[1] - N0[1]);
      const tl = Math.hypot(tx, tz) || 1, cr = Math.abs(tx * bz - tz * bx);
      const rho = cr < 1e-9 ? Infinity : tl * tl * tl / cr;
      const hw = p.hw + (q.hw - p.hw) * t, w = sw ? p.sw + (q.sw - p.sw) * t : 0;
      if (rho < hw + w + 0.8) return false;
      tx /= tl; tz /= tl;
      S.push({ x, z, tx, tz, nx: -tz, nz: tx, hw, w });
    }
    const at = (k, lat) => [S[k].x + S[k].nx * lat, S[k].z + S[k].nz * lat];
    const y0 = n.y || 0, tint = oldN ? ROAD_TINT.old : [1, 1, 1], G = oldN ? roadOld : road;
    const same = e1.cls === e2.cls && e1.lanes === e2.lanes && e1.laneWidth === e2.laneWidth && e1.median === e2.median && !e1.closed && !e2.closed;
    const fanOf = (B, poly, y, col, k) => {
      let cx = 0, cz = 0; for (const v of poly) { cx += v[0]; cz += v[1]; } cx /= poly.length; cz /= poly.length;
      poly.sort((a, b) => Math.atan2(a[1] - cz, a[0] - cx) - Math.atan2(b[1] - cz, b[0] - cx));
      B.fan(cx, cz, poly, y, col, k);
    };
    const line = (k, lat, w, col) => { const a = at(k, lat), b = at(k + 1, lat); mark.strip(a[0], a[1], b[0], b[1], w, 0.02, col); };
    for (let k = 0; k < K; k++) {
      const a = S[k], b = S[k + 1];
      fanOf(G, [at(k, -a.hw), at(k + 1, -b.hw), at(k + 1, b.hw), at(k, a.hw)], y0, tint, 8);
      if (sw) for (const sd of [1, -1]) {
        const A = at(k, sd * a.hw), B = at(k + 1, sd * b.hw);
        fanOf(walk, [A.slice(), B.slice(), at(k + 1, sd * (b.hw + b.w)), at(k, sd * (a.hw + a.w))], 0.15, [1, 1, 1], 3);
        walk.quad([A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], 0.17, B[1]], [A[0], 0.17, A[1]], [0, 0], [0, 0], [0, 0], [0, 0], CURB, [-sd * a.nx, 0, -sd * a.nz]);
        walk.strip(A[0], A[1], B[0], B[1], 0.25, 0.171, CURB);
      }
      if (!same) continue;
      const e = e1;
      if (e.cls === 'arterial' || e.greenMedian) {
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, len = Math.hypot(b.x - a.x, b.z - a.z);
        if(!e.tram&&!e2.tram) green.box(mx, 0, mz, e.median, 0.25, len + 0.05, Math.atan2(b.x - a.x, b.z - a.z), hex('#4d7d34'), { topCol: hex('#4f8a38') });
        line(k, e.median / 2 + 0.1, 0.15, YELLOW); line(k, -e.median / 2 - 0.1, 0.15, YELLOW);
      } else if (e.cls === 'secondary') { line(k, 0.1, 0.12, YELLOW); line(k, -0.1, 0.12, YELLOW); }
      else if (k % 2 === 0) line(k, 0, 0.12, YELLOW);
      for (const sd of [1, -1]) for (let j = 1; j < e.lanes; j++) line(k, sd * (e.median / 2 + j * e.laneWidth), 0.12, e.busLane && j === e.lanes - 1 ? YELLOW : WHITE);
    }
    return true;
  };
  for (const n of nodeList) {
    if(staged&&checkpoint()){yield;reset();}
    if (n.edges.every(id => city.edges[id].gradeSep)) continue;   // 高架连续梁在节点合缝，不生成普通平交铺面
    const r = city.nodeRadius(n);
    const oldN = n.edges.every(id => city.edges[id].style === 'old');
    const L = n.edges.map(id => {
      const e = city.edges[id], sg = e.a === n.id ? 1 : -1, ux = e.dir.x * sg, uz = e.dir.z * sg, hw = city.edgeHalfWidth(e);
      const sw = e.gradeSep || e.closed || e.bridge || (e.outer && !e.closed) ? 0 : (e.sw || city.sidewalk);
      const px = -uz, pz = ux;   // 朝角度增大方向的法线
      const at = (lat) => [n.x + ux * r + px * lat, n.z + uz * r + pz * lat];
      return { e, a: Math.atan2(uz, ux), u: [ux, uz], hw, sw, cPlus: at(hw), cMinus: at(-hw), oPlus: at(hw + sw), oMinus: at(-hw - sw) };
    }).sort((p, q) => p.a - q.a);
    // 第9轮：两条路相接的弯折点改成圆顺的曲线段（路面、路缘、人行道、标线都沿曲线扫掠）
    if (L.length === 2 && !n.signal && bendSweep(n, r, L, oldN)) continue;
    const pts = [];
    for (const q of L) pts.push(q.cPlus, q.cMinus);
    const corners = [];
    if (L.length >= 2) for (let k = 0; k < L.length; k++) {
      const p = L[k], q = L[(k + 1) % L.length];
      let d = q.a - p.a; if (d <= 0) d += Math.PI * 2;
      const Mc = X2(p.cPlus, p.u, q.cMinus, q.u), Mo = X2(p.oPlus, p.u, q.oMinus, q.u);
      const far = (M) => !M || Math.hypot(M[0] - n.x, M[1] - n.z) > r * 2.6;
      if (d > Math.PI + 0.06 && !far(Mc)) pts.push(Mc);
      corners.push({ p, q, d, Mc: far(Mc) ? null : Mc, Mo: far(Mo) ? null : Mo });
    }
    if (n.edges.length === 1) { // 断头路回车场
      const hw = L[0].hw;
      for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; pts.push([n.x + Math.cos(a) * (hw + 1), n.z + Math.sin(a) * (hw + 1)]); }
    }
    pts.sort((p, q) => Math.atan2(p[1] - n.z, p[0] - n.x) - Math.atan2(q[1] - n.z, q[0] - n.x));
    (oldN ? roadOld : road).fan(n.x, n.z, pts, n.y || 0, oldN ? ROAD_TINT.old : [1, 1, 1], 8);
    if (n.outer || n.edges.every(id => city.edges[id].gradeSep)) continue;
    for (const c of corners) {
      const { p, q, d } = c;
      if (!p.sw || !q.sw) continue;
      let poly, curb;
      if (d < Math.PI - 0.05) {
        // 外侧交点须位于路缘弦外侧，否则（大半径路口）只沿弦铺一条人行道带
        const mx = (p.cPlus[0] + q.cMinus[0]) / 2 - n.x, mz = (p.cPlus[1] + q.cMinus[1]) / 2 - n.z, ml = Math.hypot(mx, mz) || 1;
        const beyond = c.Mo && ((c.Mo[0] - n.x) * mx + (c.Mo[1] - n.z) * mz) / ml > ml + 0.5;
        poly = beyond ? [p.cPlus, p.oPlus, c.Mo, q.oMinus, q.cMinus] : [p.cPlus, p.oPlus, q.oMinus, q.cMinus]; curb = [p.cPlus, q.cMinus];
      }
      else if (d <= Math.PI + 0.06) { poly = [p.cPlus, p.oPlus, q.oMinus, q.cMinus]; curb = [p.cPlus, q.cMinus]; }
      else { if (!c.Mc || !c.Mo) continue; poly = [p.cPlus, p.oPlus, c.Mo, q.oMinus, q.cMinus, c.Mc]; curb = [p.cPlus, c.Mc, q.cMinus]; }
      let cx = 0, cz = 0; for (const v of poly) { cx += v[0]; cz += v[1]; } cx /= poly.length; cz /= poly.length;
      walk.fan(cx, cz, poly, 0.15, [1, 1, 1], 3);
      for (let i = 0; i + 1 < curb.length; i++) {
        const A = curb[i], B = curb[i + 1];
        walk.quad([A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], 0.17, B[1]], [A[0], 0.17, A[1]], [0, 0], [0, 0], [0, 0], [0, 0], CURB, [n.x - (A[0] + B[0]) / 2, 0, n.z - (A[1] + B[1]) / 2]);
        walk.strip(A[0], A[1], B[0], B[1], 0.25, 0.171, CURB);
      }
    }
  }
  // 斑马线
  for (const cw of cwList) {
    if(staged&&checkpoint()){yield;reset();}
    if ((cw.y || 0) > 1 || city.edges[cw.edge]?.gradeSep) continue;
    const fx = Math.sin(cw.h), fz = Math.cos(cw.h), rx = -fz, rz = fx;
    const n = Math.floor(cw.len / 1.0);
    for (let i = 0; i < n; i++) {
      const lat = -cw.len / 2 + 0.5 + i * 1.0;
      if (Math.abs(lat) < Math.max(0.6, (cw.median || 0) / 2 + 0.3)) continue;   // 中央绿化带/隔离带不画条纹
      const cx = cw.x + rx * lat, cz = cw.z + rz * lat;
      mark.strip(cx - fx * cw.width / 2, cz - fz * cw.width / 2, cx + fx * cw.width / 2, cz + fz * cw.width / 2, 0.5, 0.021, WHITE);
    }
  }
  const out={};let done=false;
  try {
    for(const [k,b] of Object.entries({road,roadOld,mark,walk,green,arrows,busText,rail,tactile,shoulder})){
      if(staged){yield;out[k]=yield* b.buildSteps();}else out[k]=b.build();
    }
    done=true;return out;
  } finally {if(!done)for(const geo of Object.values(out))geo.dispose();}
}
