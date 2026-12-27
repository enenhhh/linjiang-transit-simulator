// 地铁地面以上部分的几何：高架桥面/桥墩、敞口段与洞口、高架站、地下站出入口与风亭、车辆段
// 按 1600m 瓦片输出（视锥剔除）；地下段、敞口段、轨道/接触网由 src/metro/ 渲染（桥面顶 = 轨面 − 0.55，道床由 metro 渲染）
import { GeoBuilder, hex } from './city_geo.js';
import { getMetroLayout } from './metro/layout.js';
import { polyMinusMany } from './metro/render_util.js';
import { KIOSK } from './metro/render_track.js';
import { TOWER, towerHeading } from './metro/walk.js';
import { entranceIdentity } from './metro/entrance_sign.js';

const TILE = 1600;
const tkey = (x, z) => Math.floor((x + 20000) / TILE) * 1000 + Math.floor((z + 20000) / TILE);
const CONC = hex('#c9c6be'), CONC_D = hex('#a9a69e'), DARK = hex('#1c1f22'), RAIL = hex('#5b5f63'), WHITE = [1, 1, 1];

// 凸多边形棱柱（挖去若干凸洞）：顶/底面 + 外轮廓与洞壁
function prism(gb, poly, y0, y1, c, holes = []) {
  const pieces = polyMinusMany(poly, holes);
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  const z = [0, 0];
  for (const P of pieces) {
    for (let i = 1; i + 1 < P.length; i++) {
      gb.tri([P[0][0], y1, P[0][1]], [P[i][0], y1, P[i][1]], [P[i + 1][0], y1, P[i + 1][1]], z, z, z, c, [0, 1, 0]);
      gb.tri([P[0][0], y0, P[0][1]], [P[i][0], y0, P[i][1]], [P[i + 1][0], y0, P[i + 1][1]], z, z, z, c.map(v => v * 0.8), [0, -1, 0]);
    }
    const pc = [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      // 只画位于原外轮廓或洞边上的侧面（片间内部接缝不画）
      if (!onEdge(poly, mx, mz) && !holes.some(h => onEdge(h, mx, mz))) continue;
      gb.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], z, z, z, z, c.map(v => v * 0.9), [mx - pc[0], 0, mz - pc[1]]);
    }
  }
}
function onEdge(P, x, z) { for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < 0.02) return true; } return false; }

export function buildMetroGeometry(city) {
  const M = city.metro; if (!M) return new Map();
  const tiles = new Map();
  const T = (x, z) => { const k = tkey(x, z); let t = tiles.get(k); if (!t) tiles.set(k, t = { main: new GeoBuilder(), glass: new GeoBuilder(), lit: new GeoBuilder(), dark: new GeoBuilder(), entrances: [] }); return t; };
  const cd = (x, z) => (city.carriageDist ? city.carriageDist(x, z) : 99);
  // 沿 a→b 的板：中心线高 y（顶面），宽 w，厚 th，横向偏移 lat
  const slab = (gb, a, b, ya, yb, w, th, col, lat = 0) => {
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, rx = -dz / L, rz = dx / L;
    const P = (p, l, y) => [p.x + rx * (lat + l), y, p.z + rz * (lat + l)];
    const A0 = P(a, -w / 2, ya), A1 = P(a, w / 2, ya), B0 = P(b, -w / 2, yb), B1 = P(b, w / 2, yb);
    const a0 = P(a, -w / 2, ya - th), a1 = P(a, w / 2, ya - th), b0 = P(b, -w / 2, yb - th), b1 = P(b, w / 2, yb - th);
    const z = [0, 0];
    gb.quad(A0, A1, B1, B0, z, z, z, z, col, [0, 1, 0]);
    gb.quad(a0, b0, b1, a1, z, z, z, z, col.map(v => v * 0.8), [0, -1, 0]);
    gb.quad(A0, B0, b0, a0, z, z, z, z, col.map(v => v * 0.9), [-rx, 0, -rz]);
    gb.quad(A1, a1, b1, B1, z, z, z, z, col.map(v => v * 0.9), [rx, 0, rz]);
  };
  const LA = getMetroLayout(city);
  for (const L of M.lines) {
    const line = hex(L.color), P = L.track;
    const elSt = L.stations.filter(q => M.stations[q.station].kind === 'elevated').map(q => q.s);
    for (let i = 0; i + 2 < P.length; i += 2) {
      const a = P[i], b = P[i + 2];
      const ya = a.y, yb = b.y;
      const t = T((a.x + b.x) / 2, (a.z + b.z) / 2);
      if (Math.max(ya, yb) <= -6 || (Math.min(ya, yb) <= -6 && Math.max(ya, yb) <= -6)) continue;
      if (Math.min(ya, yb) >= 0.2) {
        // 高架/路堤：桥面（轨面下 0.55）+ 女儿墙；高架站范围内由车站主体代替
        if (elSt.some(q => Math.abs((a.s + b.s) / 2 - q) < 62)) continue;
        const solid = Math.max(ya, yb) < 4.5;   // 低矮段为实体路堤
        slab(t.main, a, b, ya - 0.55, yb - 0.55, 9.6, solid ? Math.max(ya, yb) + 0.55 : 1.45, CONC);
        for (const sd of [-1, 1]) slab(t.main, a, b, ya + 0.9, yb + 0.9, 0.25, 1.45, CONC_D, sd * 4.68);
        slab(t.lit, a, b, ya - 0.85, yb - 0.85, 0.05, 0.35, line, 4.84);
        slab(t.lit, a, b, ya - 0.85, yb - 0.85, 0.05, 0.35, line, -4.84);
      }
      // 敞口段（-6..0.2）与洞口由 src/metro/render_track.js 渲染（常驻），地面在此挖洞
    }
    // 桥墩（T 形）
    for (const q of L.piers) {
      const t = T(q.x, q.z), top = q.y - 2.0;
      if (top < 1) continue;
      t.main.box(q.x, 0, q.z, 2.0, top - 1.2, 1.8, q.h, CONC_D);
      t.main.box(q.x, top - 1.2, q.z, 7.5, 1.2, 2.4, q.h, CONC);
    }
    // 车辆段
    if (L.depot) {
      const D = L.depot, t = T(D.x, D.z), rot = D.h + Math.PI / 2;
      const c = Math.cos(rot), s = Math.sin(rot), W = (a, b) => [D.x + c * a + s * b, D.z - s * a + c * b];
      t.main.box(D.x, 0, D.z, D.w, 0.12, D.d, rot, hex('#8f8a80'));
      for (let k = 0; k < 9; k++) { const b = -D.d / 2 + 14 + k * (D.d - 28) / 8; for (const r of [-0.72, 0.72]) { const p = W(0, b + r); t.dark.box(p[0], 0.12, p[1], D.w - 20, 0.12, 0.12, rot, RAIL); } }
      const sh = W(D.w / 2 - 110, 0); t.main.box(sh[0], 0, sh[1], 180, 11, D.d - 20, rot, hex('#b7bcc0'));
      const rf = W(D.w / 2 - 110, 0); t.main.box(rf[0], 11, rf[1], 184, 1.2, D.d - 16, rot, hex('#5f7f99'));
      const of = W(-D.w / 2 + 30, -D.d / 2 - 25); t.main.box(of[0], 0, of[1], 40, 14, 20, rot, hex('#d9d4c8'));
      t.lit.box(of[0], 10, of[1], 20, 2.5, 20.6, rot, line);
    }
  }
  // 车站
  for (const S of M.stations) {
    const lineCol = hex(M.lines.find(l => l.id === S.lines[0]).color);
    if (S.kind === 'elevated') {
      const t = T(S.x, S.z), fx = Math.sin(S.h), fz = Math.cos(S.h), rx = -fz, rz = fx, y = S.y;
      const at = (a, b) => [S.x + fx * a + rx * b, S.z + fz * a + rz * b];
      // 站台层梁板（顶 = 轨面 − 0.55）与侧式站台（v∈±[3.7, 11.4]，站台面高于轨面 1.08，长 120）；楼扶梯开孔按 layout
      const SL = LA.stationLayout(S.id), B0 = SL.boxes[0], fF = Math.sin(B0.h), fZ = Math.cos(B0.h), rX = -fZ, rZ = fF;
      const PW = (u, v) => [B0.cx + fF * u + rX * v, B0.cz + fZ * u + rZ * v];
      const rect = (u0, u1, v0, v1) => [PW(u0, v0), PW(u1, v0), PW(u1, v1), PW(u0, v1)];
      const holes = SL.platforms.flatMap(p => p.openings.map(o => rect(o.u0, o.u1, o.v0, o.v1)));
      prism(t.main, rect(-62, 62, -12, 12), y - 2.0, y - 0.55, CONC, holes);
      for (const sd of [-1, 1]) prism(t.main, rect(-60, 60, sd > 0 ? 3.7 : -11.4, sd > 0 ? 11.4 : -3.7), y - 0.55, y + 1.08, hex('#d9d6cf'), holes);
      for (const sd of [-1, 1]) { const p = at(0, sd * 11.8); t.glass.box(p[0], y + 1.0, p[1], 0.3, 4.5, 118, S.h, hex('#9cc2dc')); }
      t.main.box(S.x, y + 6.4, S.z, 26, 0.8, 128, S.h, hex('#e6e9ec'), { bottom: true });              // 雨棚
      for (const sd of [-1, 1]) { const p = at(0, sd * 12.4); t.lit.box(p[0], y + 5.2, p[1], 0.2, 1.1, 40, S.h, lineCol); }
      for (let a = -55; a <= 55; a += 22) for (const sd of [-1, 1]) {
        const p = at(a, sd * 10.5); if (cd(p[0], p[1]) < 1.0) continue;
        t.main.box(p[0], 0, p[1], 1.6, y - 2.0, 1.6, S.h, CONC_D);
      }
    }
    for (const [i, e] of S.entrances.entries()) {
      const t = T(e.x, e.z), E = LA.stationLayout(S.id).entrances[i];
      const identity = entranceIdentity(S,e,M.lines,E?.closed || e.closed);
      const fascia = hex(identity.variant === 'heritage' ? '#454641' : '#1d3341');
      if (e.stair) {   // 高架站楼梯塔（9×7 m，+a 朝车站）：玻璃墙，地面外门 + 二层内门（连站厅），内部楼梯在 render_station.js
        const h = towerHeading(e, S), fx = Math.sin(h), fz = Math.cos(h), P = (a, b) => [e.x + fx * a - fz * b, e.z + fz * a + fx * b];
        const T = TOWER, Hh = S.y - 1, g = hex('#9cc2dc'), ac = (T.a0 + T.a1) / 2, La = T.a1 - T.a0;
        const wallA = (a, gaps) => { for (const [b0, b1, y0, y1] of gaps) { const c = P(a, (b0 + b1) / 2); t.glass.box(c[0], y0, c[1], b1 - b0, y1 - y0, 0.12, h, g); } };
        const yIn = 6, dIn = T.doorIn, dOut = T.doorOut;
        wallA(T.a0, [[-T.hb, dOut[0], 0, Hh], [dOut[1], T.hb, 0, Hh], [dOut[0], dOut[1], 2.5, Hh]]);
        wallA(T.a1, [[-T.hb, dIn[0], 0, Hh], [dIn[1], T.hb, 0, Hh], [dIn[0], dIn[1], 0, yIn], [dIn[0], dIn[1], yIn + 2.4, Hh]]);
        for (const sd of [-1, 1]) { const c = P(ac, sd * T.hb); t.glass.box(c[0], 0, c[1], 0.12, Hh, La, h, g); }
        const c = P(ac, 0);
        t.main.box(c[0], S.y - 1, c[1], 7.6, 0.6, La + 0.6, h, hex('#e6e9ec'));
        t.lit.box(c[0], S.y - 3, c[1], 7.2, 1.2, La + 0.2, h, lineCol);
        const dc = P(T.a0 - .12, 0);
        t.main.box(dc[0], 2.62, dc[1], 4.5, 1.13, .20, h, fascia);
        const dp = P(T.a0 - .225, 0);
        t.entrances.push({ ...identity, x:dp[0], z:dp[1], y:2.66, h:h+Math.PI, w:4.36, hh:1.05 });
        continue;
      }
      // 地下站出入口：玻璃顶亭（+f 端开口），侧墙、顶板、线路色带、地铁标志；地坪中部为楼梯开口（地面已挖洞）
      const fx = Math.sin(e.h), fz = Math.cos(e.h), nx = -fz * e.face, nz = fx * e.face;   // n 指向远离道路
      const P = (a, b) => [e.x + fx * a - nx * b, e.z + fz * a - nz * b];               // b>0 朝道路
      { const R = (a0, a1, b0, b1) => [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)]; prism(t.main, R(-5.4, 5.0, -2.75, 2.75), -0.3, 0.25, hex('#b9b4a8'), [R(KIOSK.f0, KIOSK.f1, -KIOSK.hw, KIOSK.hw)]); }
      const hub = identity.variant === 'hub' || identity.variant === 'interchange', old = identity.variant === 'heritage';
      const beamY = hub ? 3.45 : old ? 3.05 : 2.84;
      const glass = hex(hub ? '#a2c9d7' : old ? '#b3b9ae' : '#9cc2dc');
      const frame = hex(old ? '#584b3b' : '#445765');
      for (const sd of [-1, 1]) {
        const p = P(0, sd * 2.24);
        t.glass.box(p[0], .63, p[1], .15, beamY-.62, 9.44, e.h, glass);
        t.main.box(p[0], .25, p[1], .24, .38, 9.45, e.h, old ? hex('#a89d83') : CONC);
        for (const a of [-4.65,0,4.57]) {
          const q = P(a,sd*2.25);
          t.main.box(q[0],.25,q[1],hub ? .26 : .16,beamY-.23,.18,e.h,frame);
        }
      }
      const back = P(-4.8, 0);
      t.main.box(back[0], .25, back[1], 4.6, beamY-.22, .34, e.h, old ? hex('#95886e') : hex('#74838c'));
      t.main.box(e.x, beamY, e.z, hub ? 5.48 : 5.12, .27, 10.36, e.h, old ? hex('#76544a') : hex('#d9e4e9'), { bottom: true });
      // 枢纽的高雨棚和深檐、历史街区的双层檐、街角的小亭都保留原净通行宽度和地面洞口。
      if (hub || old) {
        const canopy=P(.12,0);
        t.main.box(canopy[0],beamY+.27,canopy[1],old ? 4.4 : 4.95,.18,old ? 9.35 : 10.12,e.h,old ? hex('#945f4b') : hex('#597887'));
      }
      const front = P(5.25,0), plaque=P(5.366,0);
      const signY = beamY-(hub ? .49 : .35);
      t.main.box(front[0],signY-.04,front[1],4.54,1.18,.22,e.h,fascia);
      t.entrances.push({ ...identity, x:plaque[0], z:plaque[1], y:signY, h:e.h, w:4.40, hh:1.10 });
      const marker=P(5.6,1.6);
      t.main.box(marker[0],0,marker[1],.25,3.28,.25,e.h,fascia);
      t.main.box(marker[0],3.28,marker[1],.50,.49,.36,e.h,lineCol);
    }
    for (const v of S.vents) {
      const t = T(v.x, v.z);
      t.main.box(v.x, 0, v.z, 6, 4.2, 9, v.h, hex('#b4b0a6'));
      for (let k = 0; k < 4; k++) t.dark.box(v.x, 1.2 + k * 0.7, v.z, 6.1, 0.25, 7, v.h, DARK);
      t.main.box(v.x, 4.2, v.z, 6.4, 0.3, 9.4, v.h, hex('#8d8a82'));
    }
  }
  return tiles;
}
