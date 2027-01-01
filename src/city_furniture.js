import { stopExtent } from './stop_zones.js';
// 街道家具（分块合并几何）：垃圾桶、消防栓、长椅、护栏、报刊亭、共享单车、路名牌、交通标志、
// 路边停车位与停放车辆、灌木带、花坛
import { sharedRightApproach,isBrtLane } from './lane_rules.js';
import { speedSignIndex } from './city_tex2.js';
import { GeoBuilder, hex } from './city_geo.js';
import { depotDrivewayAt } from './bus_depot_layout.js';

// 原点偏移覆盖 ±12km 地图、1.5km 地面外沿及流式前瞻，z 桶始终非负。
export const CHUNK = 400, CHUNK_OFF = 20000;
export const chunkKey = (x, z) => Math.floor((x + CHUNK_OFF) / CHUNK) * 1000 + Math.floor((z + CHUNK_OFF) / CHUNK);
// 固定1000列编码要求偏移后的z桶非负；上面的20km余量覆盖地图边缘前瞻。
export const chunkCoords = (k) => { const gx = Math.floor(k / 1000); return [gx, k - gx * 1000]; };
export const chunkCenter = (k) => { const [gx, gz] = chunkCoords(k); return [gx * CHUNK - CHUNK_OFF + CHUNK / 2, gz * CHUNK - CHUNK_OFF + CHUNK / 2]; };

// 站点空间网格（缓存在 city 上），近站判定 O(1)
export function stopGrid(city) {
  if (city._stopGrid) return city._stopGrid;
  const G = 50, m = new Map();
  for (const s of city.stops) { const k = Math.floor(s.x / G) * 100000 + Math.floor(s.z / G); if (!m.has(k)) m.set(k, []); m.get(k).push(s); }
  city._stopGrid = { near(x, z, r) {
    const gx = Math.floor(x / G), gz = Math.floor(z / G);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of m.get((gx + i) * 100000 + gz + j) || []) { const rr = r + (s.brt ? 13 : stopExtent(s)); if (Math.abs(s.x - x) < rr && Math.abs(s.z - z) < rr) return true; }
    return false;
  } };
  return city._stopGrid;
}
// 立体道路的稀疏投影桶：只索引新增桥面，不把24km地图铺成密集格网。
export function gradeRoadConflict(city, x, z, top, bottom = 0, pad = 0, exclude = -1) {
  if (!city._gradeRoadGrid) {
    const G = 80, cells = new Map();
    for (const e of city.edges) {
      if (!e.gradeSep) continue;
      const A = city.nodes[e.a], B = city.nodes[e.b], r = city.edgeHalfWidth(e) + 18;
      for (let i = Math.floor((Math.min(A.x, B.x) - r) / G); i <= Math.floor((Math.max(A.x, B.x) + r) / G); i++)
        for (let j = Math.floor((Math.min(A.z, B.z) - r) / G); j <= Math.floor((Math.max(A.z, B.z) + r) / G); j++) {
          const k = i + ':' + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(e);
        }
    }
    city._gradeRoadGrid = { G, cells };
  }
  const { G, cells } = city._gradeRoadGrid;
  for (const e of cells.get(Math.floor(x / G) + ':' + Math.floor(z / G)) || []) {
    if (e.id === exclude) continue;
    const A = city.nodes[e.a], t = Math.max(0, Math.min(e.length, (x - A.x) * e.dir.x + (z - A.z) * e.dir.z));
    if (Math.hypot(x - A.x - e.dir.x * t, z - A.z - e.dir.z * t) > city.edgeHalfWidth(e) + pad) continue;
    const y = city.edgeHeight ? city.edgeHeight(e, t / e.length) : (e.y0 || 0) + ((e.y1 || 0) - (e.y0 || 0)) * t / e.length;
    if (y - 1.8 <= top && y + 1.4 >= bottom) return true;
  }
  return false;
}
// 轨道结构/行车净空；洞口敞口、高架梁、既有墩柱与站台雨棚均以真实高度参加避让。
export function metroStructureConflict(city, x, z, bottom, top, pad = 0) {
  if (!city.metro) return false;
  if (!city._metroStructureGrid) {
    const cells = new Map(), G = 80;
    const put = q => {
      for (let i = Math.floor((Math.min(q.ax, q.bx) - q.r) / G); i <= Math.floor((Math.max(q.ax, q.bx) + q.r) / G); i++)
        for (let j = Math.floor((Math.min(q.az, q.bz) - q.r) / G); j <= Math.floor((Math.max(q.az, q.bz) + q.r) / G); j++) {
          const k = i + ':' + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(q);
        }
    };
    for (const line of city.metro.lines || []) {
      const P = line.track || [];
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], b = P[i + 1]; if (Math.max(a.y, b.y) < -8) continue;
        put({ ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, r: 7, low: -2.1, high: 5.2 });
      }
      for (const p of line.piers || []) put({ ax: p.x, az: p.z, bx: p.x, bz: p.z, ay: 0, by: 0, r: 4.5, low: 0, high: p.y - 1.8 });
    }
    for (const S of city.metro.stations || []) if (S.kind === 'elevated') {
      const dx = Math.sin(S.h) * 64, dz = Math.cos(S.h) * 64;
      put({ ax: S.x - dx, az: S.z - dz, bx: S.x + dx, bz: S.z + dz, ay: S.y, by: S.y, r: 13.5, low: -2.1, high: 7.3 });
      // 站台层下的站厅/支柱也不是可落墩的空地。
      put({ ax: S.x - dx, az: S.z - dz, bx: S.x + dx, bz: S.z + dz, ay: 0, by: 0, r: 13.5, low: 0, high: S.y - 2 });
    }
    city._metroStructureGrid = { G, cells };
  }
  const { G, cells } = city._metroStructureGrid, seen = new Set();
  for (let i = Math.floor((x - pad) / G); i <= Math.floor((x + pad) / G); i++) for (let j = Math.floor((z - pad) / G); j <= Math.floor((z + pad) / G); j++)
    for (const q of cells.get(i + ':' + j) || []) {
      if (seen.has(q)) continue; seen.add(q);
      const dx = q.bx - q.ax, dz = q.bz - q.az, t = Math.max(0, Math.min(1, ((x - q.ax) * dx + (z - q.az) * dz) / (dx * dx + dz * dz || 1)));
      const y = q.ay + (q.by - q.ay) * t;
      if (y + q.low > top || y + q.high < bottom) continue;
      if (Math.hypot(x - q.ax - dx * t, z - q.az - dz * t) <= q.r + pad) return true;
    }
  return false;
}
export function buildFurniture(city, rnd, signUV, nameUV, roadNames, edgeList = city.edges, stopList = city.stops) {
  const gen=buildFurnitureSteps(city,rnd,signUV,nameUV,roadNames,edgeList,stopList,false);
  for(;;){const r=gen.next();if(r.done)return r.value;}
}
export function* buildFurnitureSteps(city,rnd,signUV,nameUV,roadNames,edgeList=city.edges,stopList=city.stops,staged=true){
  let j=0;
  const chunks = new Map();
  const C = (x, z) => {
    const k = chunkKey(x, z);
    if (!chunks.has(k)) chunks.set(k, { furn: new GeoBuilder(), sign: new GeoBuilder(), name: new GeoBuilder(), mark: new GeoBuilder(), cx: 0, cz: 0, n: 0 });
    const c = chunks.get(k); c.cx += x; c.cz += z; c.n++; return c;
  };
  let SW = city.sidewalk;
  const col = {
    bin: hex('#2e7d32'), bin2: hex('#546e7a'), hydrant: hex('#d32f2f'), wood: hex('#8d6e4a'), steel: hex('#8a9095'),
    rail: hex('#e8e8e8'), railR: hex('#c62828'), kiosk: hex('#1e5aa8'), kioskRoof: hex('#e0e0e0'),
    bikeY: hex('#f9a825'), bikeB: hex('#1e88e5'), bikeG: hex('#43a047'), tire: hex('#222222'), shrub: hex('#3f7a2e'),
    flower: [hex('#e53935'), hex('#fdd835'), hex('#ec407a'), hex('#ffffff')], planter: hex('#9e9a92'), pole: hex('#7b8186'),
  };
  const carCols = ['#f5f5f5', '#212121', '#9e9e9e', '#b71c1c', '#1565c0', '#c0c0c0', '#3e2723', '#004d40'].map(hex);
  const nearStop = (x, z, r) => depotDrivewayAt(city.busDepots??[],x,z,r*.3) || stopGrid(city).near(x, z, r) || (city.nearMetroEnt && city.nearMetroEnt(x, z, r)) || gradeRoadConflict(city, x, z, 3.2, 0, 1.5);
  const roadIdx = new Map(roadNames.map((n, i) => [n, i]));

  // 竖立的交通标志：杆 + 双面板（正面贴图，背面灰）
  const sign = (x, z, h, idx, size = 0.9, y = 2.2) => {
    if (idx == null || gradeRoadConflict(city, x, z, y + size, 0, 0.6)) return;
    const c = C(x, z);
    c.furn.box(x, 0, z, 0.08, y + size, 0.08, h, col.pole);
    const fx = Math.sin(h) * 0.05, fz = Math.cos(h) * 0.05;
    c.sign.panel(x + fx, y, z + fz, h, size, size, signUV(idx));
    c.sign.panel(x - fx, y, z - fz, h + Math.PI, size, size, signUV(63));
  };

  for (const e of edgeList) {
    if(staged&&++j%2===0)yield;
    if (e.bridge || e.gradeSep) continue;
    SW = e.sw || city.sidewalk;
    const A = city.nodes[e.a], B = city.nodes[e.b], hw = city.edgeHalfWidth(e);
    const t0 = city.nodeRadius(A), t1 = e.length - city.nodeRadius(B), L = t1 - t0;
    const roadH = Math.atan2(e.dir.x, e.dir.z);
    const P = (t, lat) => [A.x + e.dir.x * t - e.dir.z * lat, A.z + e.dir.z * t + e.dir.x * lat];
    if (e.closed) {
      // 高速/快速路：限速牌（路右侧）每 400m
      for (const sd of [1, -1]) for (let t = t0 + 80; t < t1 - 40; t += 400) {
        const tt = sd > 0 ? t : e.length - t, p = P(tt, sd * (hw + 2.2));
        const h = sd > 0 ? roadH + Math.PI : roadH;   // 面朝来车
        sign(p[0], p[1], h, speedSignIndex(e.speedLimit), 1.4, 2.5);
      }
      continue;
    }
    const rural = e.outer;
    for (const sd of [1, -1]) {
      // sd=+1：a→b 方向右侧路边，来车方向为 +dir，标志面朝 -dir
      const faceIn = sd > 0 ? roadH + Math.PI : roadH;
      const tStart = sd > 0 ? t0 : t1, along = (k) => sd > 0 ? t0 + k : t1 - k;   // 沿行驶方向自入口
      const curb = hw + 0.5, mid = hw + SW * 0.5, back = hw + SW - 0.6;
      if (L < 30) continue;
      // 入口限速牌 + 公交专用道牌
      { const p = P(along(12), sd * (hw + 0.7)); sign(p[0], p[1], faceIn, speedSignIndex(e.speedLimit)); }
      if (e.busLane && L > 80) { const p = P(along(40), sd * (hw + 0.7)); sign(p[0], p[1], faceIn, isBrtLane(e,sd)?3:60, 1.0, 2.6); }
      const share=sharedRightApproach(city,e,sd);
      if(share){const p=P(along(L-share.start-6),sd*(hw+.7));sign(p[0],p[1],faceIn,61,1.15,2.6);}
      // 人行横道牌（接近路口出口端）
      if (!rural && L > 60 && city.nodes[sd > 0 ? e.b : e.a].signal) { const p = P(along(L - 18), sd * (hw + 0.7)); sign(p[0], p[1], faceIn, 4); }
      if (rural) {
        if (L > 100) { const p = P(along(L / 2), sd * (hw + 2)); sign(p[0], p[1], faceIn, 9); }
        continue;
      }
      // 路名牌（路口出口一侧，平行道路，双面）
      if (L > 40 && roadIdx.has(e.name)) {
        const p = P(along(4), sd * (hw + 0.9)), c = C(p[0], p[1]), uv = nameUV(roadIdx.get(e.name));
        const ph = roadH + Math.PI / 2 * sd;
        if (!gradeRoadConflict(city, p[0], p[1], 3.5, 0, 1.2)) {
        c.furn.box(p[0], 0, p[1], 0.1, 3.4, 0.1, roadH, col.pole);
        const ox = Math.sin(ph) * 0.06, oz = Math.cos(ph) * 0.06;
        c.name.panel(p[0] + ox, 2.6, p[1] + oz, ph, 2.0, 0.5, uv);
        c.name.panel(p[0] - ox, 2.6, p[1] - oz, ph + Math.PI, 2.0, 0.5, uv);
        }
      }
      // 隔离护栏（主干道人行道沿缘石，避开站台和路口段）
      if (e.cls === 'arterial') {
        for (let k = 20; k < L - 20; k += 2.5) {
          const p = P(along(k), sd * curb), c = C(p[0], p[1]);
          if (nearStop(p[0], p[1], 9)) continue;
          c.furn.box(p[0], 0.15, p[1], 0.06, 0.95, 0.06, roadH, col.rail);
          const q = P(along(k + 1.25), sd * curb);
          c.furn.box(q[0], 1.0, q[1], 0.05, 0.08, 2.5, roadH, k % 10 < 2.5 ? col.railR : col.rail);
          c.furn.box(q[0], 0.4, q[1], 0.04, 0.05, 2.5, roadH, col.rail);
        }
      }
      // 灌木带（次干道/主干道人行道外侧）与花坛
      if (e.cls !== 'branch') {
        for (let k = 16; k < L - 16; k += 18) {
          const p = P(along(k), sd * back), c = C(p[0], p[1]);
          if (nearStop(p[0], p[1], 9)) continue;
          c.furn.box(p[0], 0.15, p[1], 0.9, 0.7 + rnd() * 0.3, 10, roadH, col.shrub.map(v => v * (0.8 + rnd() * 0.4)));
        }
      }
      // 散布家具：垃圾桶 / 消防栓 / 长椅 / 报刊亭 / 共享单车 / 花坛
      for (let k = 14 + rnd() * 10; k < L - 14; k += 22 + rnd() * 18) {
        const pick = rnd();
        const p = P(along(k), sd * (pick < 0.55 ? hw + 1.0 : back - 0.4));
        if (nearStop(p[0], p[1], 8)) continue;
        const c = C(p[0], p[1]);
        if (pick < 0.3) { // 分类垃圾桶对
          c.furn.box(p[0], 0.15, p[1], 0.5, 0.95, 0.5, roadH, col.bin);
          const q = P(along(k + 0.6), sd * (hw + 1.0)); c.furn.box(q[0], 0.15, q[1], 0.5, 0.95, 0.5, roadH, col.bin2);
        } else if (pick < 0.45) { // 绿化小品（消防栓改为独立按间距布置，见下）
          c.furn.box(p[0], 0.15, p[1], 1.2, 0.35, 1.2, roadH, col.planter); c.furn.box(p[0], 0.5, p[1], 0.8, 0.5, 0.8, roadH, col.shrub);
        } else if (pick < 0.55) { // 树池花坛
          c.furn.box(p[0], 0.15, p[1], 1.6, 0.4, 3, roadH, col.planter);
          for (let f = 0; f < 6; f++) { const q = P(along(k - 1.2 + f * 0.5), sd * (hw + 1.0 + (f % 2 ? 0.3 : -0.3))); c.furn.box(q[0], 0.55, q[1], 0.35, 0.25, 0.35, roadH, col.flower[f % 4]); }
        } else if (pick < 0.72) { // 长椅
          c.furn.box(p[0], 0.55, p[1], 0.5, 0.06, 1.8, roadH, col.wood);
          const bx = P(along(k), sd * (back - 0.15)); c.furn.box(bx[0], 0.6, bx[1], 0.06, 0.45, 1.8, roadH, col.wood);
          for (const o of [-0.7, 0.7]) { const q = P(along(k + o), sd * (back - 0.4)); c.furn.box(q[0], 0.15, q[1], 0.45, 0.4, 0.06, roadH, col.steel); }
        } else if (pick < 0.8 && e.cls !== 'branch') { // 报刊亭
          c.furn.box(p[0], 0.15, p[1], 2.0, 2.4, 2.6, roadH, col.kiosk); c.furn.box(p[0], 2.55, p[1], 2.4, 0.15, 3.0, roadH, col.kioskRoof);
        } else { // 共享单车停放区：地面白框 + 一排单车
          const bc = [col.bikeY, col.bikeB, col.bikeG][Math.floor(rnd() * 3)], n = 4 + Math.floor(rnd() * 5);
          const q0 = P(along(k - 0.5), sd * (hw + 1.2)), q1 = P(along(k + n * 0.7), sd * (hw + 1.2));
          c.mark.strip(q0[0], q0[1], q1[0], q1[1], 1.9, 0.16, hex('#f0f0f0'));
          for (let b = 0; b < n; b++) {
            const q = P(along(k + b * 0.7), sd * (hw + 1.2)), bh = roadH + Math.PI / 2 + (rnd() - 0.5) * 0.3;
            c.furn.box(q[0], 0.5, q[1], 0.06, 0.08, 1.4, bh, bc);
            for (const o of [-0.5, 0.5]) c.furn.box(q[0] + Math.sin(bh) * o, 0.17, q[1] + Math.cos(bh) * o, 0.05, 0.6, 0.6, bh, col.tire);
            c.furn.box(q[0], 0.55, q[1], 0.5, 0.05, 0.05, bh, col.steel);
          }
        }
      }
      // 路边停车位（支路，parking=true）+ 停放车辆：位于最外侧车道外缘内侧
      // 消防栓：独立布置，每侧约 120m 一个（两侧错开）
      for (let k = 25 + (sd > 0 ? 0 : 60) + rnd() * 20; k < L - 15; k += 120) {
        const p = P(along(k), sd * (hw + 1.0));
        if (nearStop(p[0], p[1], 8)) continue;
        const c = C(p[0], p[1]);
        c.furn.box(p[0], 0.15, p[1], 0.3, 0.7, 0.3, roadH, col.hydrant); c.furn.box(p[0], 0.85, p[1], 0.2, 0.15, 0.2, roadH, col.hydrant);
        c.furn.box(p[0], 0.55, p[1], 0.5, 0.1, 0.1, roadH, col.hydrant);
      }
      if (e.parking && e.laneWidth >= 3.25 && L > 50) {   // 窄路（唯一行车道）不允许路边停车
        const lat = e.median / 2 + e.laneWidth - 1.1;
        for (let k = 15; k < L - 18; k += 6) {
          const p0 = P(along(k), sd * lat), p1 = P(along(k + 6), sd * lat), c = C(p0[0], p0[1]);
          if (nearStop(p0[0], p0[1], 14)) continue;
          // 白色停车位线（外框）
          const a0 = P(along(k), sd * (lat - 1.0)), a1 = P(along(k), sd * (lat + 1.0));
          c.mark.strip(a0[0], a0[1], a1[0], a1[1], 0.1, 0.025, hex('#f0f0f0'));
          const b0 = P(along(k), sd * (lat - 1.0)), b1 = P(along(k + 6), sd * (lat - 1.0));
          c.mark.strip(b0[0], b0[1], b1[0], b1[1], 0.1, 0.025, hex('#f0f0f0'));
          if (rnd() < 0.55) {
            const m = P(along(k + 3), sd * lat), cc = carCols[Math.floor(rnd() * carCols.length)], hh = sd > 0 ? roadH : roadH + Math.PI;
            const big = rnd() < 0.25;
            c.furn.box(m[0], 0.3, m[1], 1.8, big ? 0.9 : 0.7, big ? 4.7 : 4.4, hh, cc);
            const t = P(along(k + 3 - (sd > 0 ? 0.2 : -0.2)), sd * lat);
            c.furn.box(t[0], 1.0 - (big ? -0.2 : 0), t[1], 1.6, big ? 0.7 : 0.55, big ? 3.2 : 2.3, hh, hex('#26323a'));
            for (const [wx, wz] of [[-0.8, -1.4], [0.8, -1.4], [-0.8, 1.4], [0.8, 1.4]]) {
              const ox = Math.cos(hh) * wx + Math.sin(hh) * wz, oz = -Math.sin(hh) * wx + Math.cos(hh) * wz;
              c.furn.box(m[0] + ox, 0, m[1] + oz, 0.25, 0.6, 0.6, hh, col.tire);
            }
          }
          void p1;
        }
        { const p = P(along(10), sd * (hw + 0.7)); sign(p[0], p[1], faceIn, 6); }
      } else if (e.cls !== 'branch' && L > 120) { const p = P(along(L * 0.5), sd * (hw + 0.7)); if (!nearStop(p[0], p[1], 12)) sign(p[0], p[1], faceIn, 5); }
    }
  }
  // 站台旁的公交站标志
  for (const st of stopList) { if (st.brt) continue; const fx = Math.sin(st.h), fz = Math.cos(st.h); const setback = 6.5 + stopExtent(st); sign(st.x - fx * setback, st.z - fz * setback, st.h + Math.PI, 7, 0.8, 2.4); }
  for (const c of chunks.values()) { c.cx /= c.n; c.cz /= c.n; }
  return chunks;
}
