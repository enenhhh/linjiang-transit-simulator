// 地铁车站几何（按 layout.stationLayout）：地下站站台层/站厅层/换乘节点/出入口通道与楼梯，高架站站台与站厅细节
// 站台（花岗岩、安全线、盲道）、全高/半高屏蔽门（门头灯、门号）、立柱、吊顶灯带、轨行区侧墙站名/广告灯箱、PIS 屏、楼梯/扶梯/无障碍电梯、
// 闸机阵列、售票机、客服中心、安检、付费区栏杆、导向标识。纯几何 + canvas 图集，材质与动画在 render.js。
import * as THREE from 'three';
import { MB, col, mul, add, sub, scale, norm, cross, lerp, clamp, frameOf, fbox, rectPoly, polyMinusMany, polyOverlap, clipHalf, FONT, FONT_NUM, pinyin, subtractIntervals, AY } from './render_util.js';
import { PLAT, CONC_Y, OFF } from './layout.js';
import { HALL, HALL_CEIL, boxHalf, KIOSK } from './render_track.js';
import { CONSIST } from './train.js';
import { towerPlan, TOWER } from './walk.js';
import { ESC_FLAT, ESC_SLAB, STAIR_SLAB, stairSpec } from './ramp_profile.js';
import { ENT, CORR_W, CORR_H, entranceProfile, entranceShafts, entranceGateGeom, gateLinePlan, hallColumns } from './entrance_clearance.js';
import { LIFT, liftToward } from './lift.js';
import { buildLiftShaft } from './render_lift.js';
import { hallWayfinding } from './hall_wayfinding.js';
import { prepareStation, hallGallery, liftBoards, dressColumn, crossbeam } from './station_identity.js';
import { posterSet, hallPoster, passagePoster, skyPoster, trackPoster } from './station_posters.js';
export { drawAd } from './station_posters.js';
export { ENT, entranceProfile } from './entrance_clearance.js';

const C_WALLW = col('#eeede8'), C_COLM = col('#d9dcdf'), C_STEEL = col('#9aa1a8'), C_DSTEEL = col('#5d646b'), C_DARK = col('#26292c'), C_BLACK = col('#151719');
const C_GLASSF = col('#7f8a92'), C_YEL = col('#e2b21a'), C_CONC = col('#b9b6ae'), C_LIGHT = col('#fffaf0'), C_GREEN = col('#2fd36a'), C_RED = col('#e03a2a');
const C_CEILD = col('#3e4247'), C_FLOOR2 = col('#c8c5bd'), C_RUBBER = col('#202224'), C_WOOD = col('#9a7a55');
const UP = [0, 1, 0];
export const CEIL_C = 3.6, CEIL_P = 3.4;          // 站厅/站台吊顶净高
const HEAD = 3.0;                                  // 屏蔽门门头顶（相对站台面）

// ---------------- 标识图集（每站一张 canvas） ----------------
export class SignAtlas {
  constructor(w = 2048, h = 1024) {
    this.c = document.createElement('canvas'); this.c.width = w; this.c.height = h; this.g = this.c.getContext('2d');
    this.W = w; this.H = h; this.rows = []; this.used = 0; this.cmds = [];
    this.g.fillStyle = '#ffffff'; this.g.fillRect(0, h - 64, 64, 64);   // uv(0,0) 白色块（未贴图面）
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
  }
  // 先用旧行的空位（小门牌可以填到灯箱旁），变高后留到建站结束一次性重绘。
  add(w, h, draw) {
    let row = this.rows.find(r => r.h >= h && r.x + w <= this.W);
    if (!row) {
      row = { x: this.used + h > this.H - 66 ? 70 : 0, y: this.used, h };
      this.rows.push(row);
      this.used += h + 2;
    }
    const x = row.x, y = row.y;
    row.x += w + 2;
    const cmd = () => { this.g.save(); this.g.beginPath(); this.g.rect(x, y, w, h); this.g.clip(); this.g.translate(x, y); draw(this.g, w, h); this.g.restore(); };
    if (y + h <= this.H) cmd();
    this.cmds.push(cmd);
    return [x / this.W, 1 - (y + h) / this.H, (x + w) / this.W, 1 - y / this.H];
  }
  // 站内所有贴图面都合批在同一个 MB 中。只在需要时扩高，不为小站分配整张大图。
  fit(sign) {
    if (this.used - 2 <= this.H) return;
    const old = this.H;
    this.H = this.c.height = Math.ceil(this.used / 64) * 64;
    for (let i = 1; i < sign.nv * 2; i += 2) sign.u[i] = 1 - (1 - sign.u[i]) * old / this.H;
    this.redraw();
  }
  redraw() { this.g.clearRect(0, 0, this.W, this.H); this.g.fillStyle = '#fff'; this.g.fillRect(0, this.H - 64, 64, 64); for (const c of this.cmds) c(); this.tex.needsUpdate = true; }
}
const lineName = (id) => `${id}号线`;
function drawNamePlate(g, w, h, name, py, color) {
  g.fillStyle = '#f4f3ef'; g.fillRect(0, 0, w, h);
  g.fillStyle = color; g.fillRect(0, 0, w, h * 0.16); g.fillRect(0, h * 0.92, w, h * 0.08);
  g.fillStyle = '#1d2226'; g.textBaseline = 'middle';
  let s = h * 0.46; g.font = `700 ${s}px ${FONT}`; g.textAlign = 'center'; g.fillText(name, w / 2, h * 0.47);
  g.font = `500 ${h * 0.17}px ${FONT_NUM}`; g.fillStyle = '#4a5157'; g.fillText(py, w / 2, h * 0.78);
}
function drawHanging(g, w, h, items, color) {
  // items: [{text, sub, arrow:'up'|'left'|'right'|'down', badge}]，深灰底白字；长站名按格宽缩字，避免溢出到相邻箭头。
  g.fillStyle = '#23272b'; g.fillRect(0, 0, w, h); g.fillStyle = '#3a3f45'; g.fillRect(0, h - 4, w, 4);
  g.textBaseline = 'middle';
  const n = items.length, cw = w / n;
  items.forEach((it, i) => {
    const x0 = i * cw, cy = h / 2;
    g.save(); g.beginPath(); g.rect(x0 + 5, 4, cw - 10, h - 8); g.clip();
    let x = x0 + 10;
    if (it.arrow) { drawArrow(g, x + h * 0.28, cy, h * 0.52, it.arrow); x += h * 0.62; }
    if (it.badge) { const bw = h * 0.58; g.fillStyle = it.badgeCol || color; g.fillRect(x, cy - h * 0.29, bw, h * 0.58); g.fillStyle = '#fff'; g.font = `800 ${h * 0.4}px ${FONT_NUM}`; g.textAlign = 'center'; g.fillText(it.badge, x + bw / 2, cy + 1); x += bw + h * 0.12; }
    const avail = Math.max(1, x0 + cw - 8 - x);
    let fs = h * 0.34; g.font = `700 ${fs}px ${FONT}`;
    while (g.measureText(it.text || '').width > avail && fs > h * 0.16) { fs -= 1; g.font = `700 ${fs}px ${FONT}`; }
    g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.fillText(it.text || '', x, cy - (it.sub ? h * 0.14 : 0), avail);
    if (it.sub) {
      let ss = h * 0.19; g.font = `500 ${ss}px ${FONT_NUM}`;
      while (g.measureText(it.sub).width > avail && ss > h * 0.11) { ss -= 1; g.font = `500 ${ss}px ${FONT_NUM}`; }
      g.fillStyle = '#c9cfd4'; g.fillText(it.sub, x, cy + h * 0.25, avail);
    }
    g.restore();
    if (i < n - 1) { g.fillStyle = '#4b5258'; g.fillRect(x0 + cw - 2, 8, 2, h - 16); }
  });
}
function drawArrow(g, cx, cy, s, dir) {
  g.save(); g.translate(cx, cy); g.rotate({ up: 0, right: Math.PI / 2, down: Math.PI, left: -Math.PI / 2, upleft: -Math.PI / 4, upright: Math.PI / 4 }[dir] || 0);
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -s / 2); g.lineTo(s * 0.42, -s * 0.05); g.lineTo(s * 0.14, -s * 0.05); g.lineTo(s * 0.14, s / 2); g.lineTo(-s * 0.14, s / 2); g.lineTo(-s * 0.14, -s * 0.05); g.lineTo(-s * 0.42, -s * 0.05); g.closePath(); g.fill(); g.restore();
}
// 深蓝灯箱、黄色出口编号；两面内容分别生成，不复用反向箭头或镜像文字。
function drawHallFace(g, w, h, item, color) {
  const yellow = '#ffd33e', ink = '#0a1b2c';
  g.fillStyle = ink; g.fillRect(0, 0, w, h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  function text(t, x, y, size, fill, max, numeric = false) {
    g.fillStyle = fill; g.font = `800 ${size}px ${numeric ? FONT_NUM : FONT}`;
    g.fillText(t, x, y, max);
  }
  const title = (x, width, english, fill) => {
    text(item.title, x, .375 * h, .45 * h, fill, width);
    text(english, x, .765 * h, .195 * h, fill, width, true);
  };
  if (item.lineId != null) {
    drawArrow(g, w * .15, h / 2, h * .60, 'up');
    title(w * .41, w * .33, { '进站': 'Entrance', '站厅': 'Concourse', '站台': 'Platform' }[item.title], '#fff');
    g.fillStyle = color; g.fillRect(w * .68, .15 * h, .68 * h, .7 * h);
    text(String(item.lineId), w * .68 + .34 * h, .52 * h, .56 * h, '#fff', .6 * h, true);
    return;
  }
  if (!item.groups?.length) { title(w / 2, .85 * w, 'No exit', '#ff9b64'); return; }
  const groups = item.groups;
  const units = groups.reduce((n, q) => n + q.labels.reduce((m, t) => m + (t.includes(' · 出站换乘') ? 3 : 1), 0) + 1, 0);
  const left = Math.min(w * .33, h * 1.53);
  title(left / 2, left * .82, item.title === '出站' ? 'Way out' : 'Exit', yellow);
  const unit = Math.min(.99 * h, (w - left - 8) / units);
  const chip = Math.min(unit * .86, .72 * h);
  const gap = Math.max(0, (w - left - units * unit) / (groups.length * 2));
  let x = left;
  function arrow(dir) {
    const cx = x + unit / 2, s = Math.min(.65 * h, unit * .90);
    if (dir === 'back') {
      g.save(); g.translate(cx, h / 2); g.scale(s, s);
      g.strokeStyle = '#fff'; g.lineWidth = .19;
      g.beginPath(); g.moveTo(.32, .43); g.lineTo(.32, -.12); g.arc(0, -.12, .32, 0, -Math.PI, true);
      g.lineTo(-.32, .20); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-.62, .12); g.lineTo(-.02, .12); g.lineTo(-.32, .5); g.fill();
      g.restore();
    } else drawArrow(g, cx, h / 2, s, dir);
    x += unit;
  }
  for (const group of groups) {
    g.fillStyle = '#8493a0'; g.fillRect(x - 1.5, h * .14, 3, h * .72);
    x += gap;
    if (group.arrow !== 'right') arrow(group.arrow);
    for (const label of group.labels) {
      const cx = x + unit / 2;
      g.fillStyle = yellow; g.fillRect(cx - chip / 2, (h - chip) / 2, chip, chip);
      const [exit, transfer] = label.split(' · 出站换乘');
      text(exit.replace(/口$/, ''), cx, .52 * h, chip * .80, ink, chip * .9, true);
      x += unit;
      if (transfer) {
        text('出站换乘', x + unit, .32 * h, .32 * h, '#fff', 1.94 * unit);
        text(transfer, x + unit, .70 * h, .37 * h, '#a9e4ff', 1.94 * unit);
        x += 2 * unit;
      }
    }
    if (group.arrow === 'right') arrow('right');
    x += gap;
  }
}

function buildHallSigns(B, st, info, lineColor, ceiling, towers) {
  const cache = new Map();
  const boards = info.wayfinding = hallWayfinding(st, entranceGateGeom(), towers);
  for (const b of boards) {
    const uv = face => {
      const w = Math.round(72 * b.w / b.height), key = w + JSON.stringify(face);
      if (!cache.has(key)) {
        const color = face.lineId != null ? lineColor(face.lineId) : null;
        cache.set(key, info.atlas.add(w, 72, (g, W, H) => drawHallFace(g, W, H, face, color)));
      }
      return cache.get(key);
    };
    const top = b.kind === 'corridor' ? CONC_Y + CORR_H : ceiling;
    // 高厅用加长吊杆而非把小字一同抬高；与通道相接的门头保持同一视线高度。
    const bottom = b.kind === 'corridor' ? top - .45 : Math.min(top - .59, st.kind === 'elevated' ? top : CONC_Y + 3.02);
    const center = [b.x, bottom, b.z];
    hangSign(B, center, b.h + Math.PI, b.w, b.height, uv(b.front), uv(b.back), top);
  }
}

// ---------------- 并集空间（同层多个凸多边形房间：地面去重、吊顶去重、墙面互相裁切形成门洞） ----------------
// fp: {poly, y0, y1, walls:[bool], noFloor, noCeil, light}
function segInConvex(a, b, P) {   // 线段 a→b 在凸多边形 P 内的参数区间
  let t0 = 0, t1 = 1; let A2 = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; A2 += p[0] * q[1] - q[0] * p[1]; } const s = A2 > 0 ? 1 : -1;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length];
    const nx = -(q[1] - p[1]) * s, nz = (q[0] - p[0]) * s;   // 内法线
    const fa = nx * (a[0] - p[0]) + nz * (a[1] - p[1]), fb = nx * (b[0] - p[0]) + nz * (b[1] - p[1]);
    if (fa < 1e-6 && fb < 1e-6) return null;
    if (fa < 1e-6) t0 = Math.max(t0, fa / (fa - fb)); else if (fb < 1e-6) t1 = Math.min(t1, fa / (fa - fb));
  }
  return t1 - t0 > 1e-4 ? [t0, t1] : null;
}
// 墙面矩形（沿长 0..L × y0..y1）挖去若干矩形洞 → 四边形
function wallWithHoles(mb, a, b, y0, y1, holes, cl, inward, uvs = 2.4, e = 0) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-3) return;
  const xs = new Set([0, L]); for (const h of holes) { xs.add(clamp(h[0], 0, L)); xs.add(clamp(h[1], 0, L)); }
  const X = [...xs].sort((p, q) => p - q);
  const P = (t, y) => [a[0] + (b[0] - a[0]) * t / L, y, a[1] + (b[1] - a[1]) * t / L];
  for (let i = 0; i + 1 < X.length; i++) {
    const x0 = X[i], x1 = X[i + 1]; if (x1 - x0 < 1e-4) continue;
    const xm = (x0 + x1) / 2, gaps = holes.filter(h => h[0] < xm && h[1] > xm).map(h => [h[2], h[3]]);
    for (const [ya, yb] of subtractIntervals(y0, y1, gaps)) {
      const uv = [[x0 / uvs, ya / uvs], [x1 / uvs, ya / uvs], [x1 / uvs, yb / uvs], [x0 / uvs, yb / uvs]];
      mb.quad(P(x0, ya), P(x1, ya), P(x1, yb), P(x0, yb), cl, [inward[0], 0, inward[1]], e, uv);
    }
  }
}
function renderUnion(B, fps, floorHoles, ceilHoles, info, I, nameUV) {
  const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
  fps.forEach((f, i) => {
    // 地面
    if (!f.noFloor) {
      const others = fps.filter((g, j) => j < i && !g.noFloor && Math.abs(g.y0 - f.y0) < 0.01).map(g => g.poly);
      for (const p of polyMinusMany(f.poly, [...others, ...floorHoles])) B.floor.floor(p, f.y0, f.floorCol || [1, 1, 1], true, 0, 2.4);
    }
    // 吊顶
    if (!f.noCeil) {
      const others = fps.filter((g, j) => j !== i && !g.noCeil && (g.y1 > f.y1 + 0.01 || (Math.abs(g.y1 - f.y1) < 0.01 && j < i)) && g.y0 < f.y1).map(g => g.poly);
      for (const p of polyMinusMany(f.poly, [...others, ...ceilHoles])) B.ceil.floor(p, f.y1, f.roof || [1, 1, 1], false, 0, 2.4);
      // 灯带：沿长轴，跳过与先前房间重叠处
      if (f.light) {
        const [A, Bp, Cp, D] = f.poly, l1 = Math.hypot(Bp[0] - A[0], Bp[1] - A[1]), l2 = Math.hypot(D[0] - A[0], D[1] - A[1]);
        const [P0, P1, Q0] = l1 >= l2 ? [A, Bp, D] : [A, D, Bp], Lm = Math.max(l1, l2), Wd = Math.min(l1, l2);
        const ax = [(P1[0] - P0[0]) / Lm, (P1[1] - P0[1]) / Lm], bx = [(Q0[0] - P0[0]) / Wd, (Q0[1] - P0[1]) / Wd];
        const rows = Wd > 8 ? [Wd * 0.25, Wd * 0.5, Wd * 0.75] : [Wd / 2];
        for (const r of rows) for (let t = 1.2; t < Lm - 1.2; t += 2.4) {
          const c = [P0[0] + ax[0] * t + bx[0] * r, P0[1] + ax[1] * t + bx[1] * r];
          if (fps.some((g, j) => j < i && pip(g.poly, c[0], c[1]))) continue;
          const q = (u, v) => [c[0] + ax[0] * u + bx[0] * v, c[1] + ax[1] * u + bx[1] * v];
          const strip = [q(-0.6, -0.08), q(0.6, -0.08), q(0.6, 0.08), q(-0.6, 0.08)];
          if (ceilHoles.some(h => polyOverlap(strip, h) && strip.some((p, i) => segInConvex(p, strip[(i + 1) % 4], h)))) continue;
          B.misc.floor(strip, f.y1 - 0.02, f.lamp || C_LIGHT, false, 6);
        }
      }
    }
    // 墙
    const P = f.poly, s = area(P) > 0 ? 1 : -1;
    for (let k = 0; k < P.length; k++) {
      if (f.walls && !f.walls[k]) continue;
      const a = P[k], b = P[(k + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const inward = [-(b[1] - a[1]) / L * s, (b[0] - a[0]) / L * s];
      const holes = [], passages = [];
      fps.forEach((g, j) => {
        if (j === i) return;
        const yy0 = Math.max(f.y0, g.y0), yy1 = Math.min(f.y1, g.y1); if (yy1 <= yy0) return;
        const t = segInConvex(a, b, g.poly); if (t) {
          holes.push([t[0] * L, t[1] * L, yy0 - 0.01, yy1]);
          if (f.lid && g.mouth) passages.push([t[0] * L, t[1] * L]);
        }
      });
      if (f.wallHoles) for (const h of f.wallHoles) if (h.k === k) holes.push(h.r);
      wallWithHoles(B.wall, a, b, f.y0, f.y1, holes, f.wallCol || [1, 1, 1], inward);
      // 门楣贴合真正的墙洞；共享 B/C 通道只镶一组。暖光边框只贴在实体墙上，不另加障碍。
      if (passages.length) {
        const ends = subtractIntervals(0, L, holes.map(h => [h[0], h[1]]));
        const skin = (d, o) => [a[0] + (b[0] - a[0]) * d / L + inward[0] * o, a[1] + (b[1] - a[1]) * d / L + inward[1] * o];
        const bar = (x, z, lo, hi, color, o, glow = 0) => B.misc.wall(...skin(x,o), ...skin(z,o), f.y0 + lo, f.y0 + hi, color, inward, glow);
        for (const [i, [lo, hi]] of passages.entries()) {
          if (hi - lo < 2 || passages.slice(0, i).some(([p,q]) => p < hi - .1 && q > lo + .1)) continue;
          if (holes.some(h => h[3] > f.y0 + CORR_H + .05 && h[0] < hi && h[1] > lo)) continue;
          const steel = col('#30465a'), brass = col('#ffbd42');
          bar(lo, hi, CORR_H, CORR_H + .24, steel, .038);
          bar(lo, hi, CORR_H, CORR_H + .054, brass, .047, 1);
          for (const [d, dir] of [[lo,-1],[hi,1]]) {
            if (!ends.some(([p,q]) => p <= d + dir * .23 && q >= d + dir * .23)) continue;
            bar(d, d + dir * .22, .12, CORR_H + .24, steel, .038);
            bar(d, d + dir * .054, .14, CORR_H + .053, brass, .047, 1);
          }
          B.misc.floor([skin(lo,.03),skin(hi,.03),skin(hi,.14),skin(lo,.14)],f.y0 + .009, brass, true);
        }
      }
      // 真正的墙段确定后才安装灯箱，避免交叉站厅里原先的悬空站名牌。
      if (f.lid && k % 2 === 0) {
        const seg = subtractIntervals(0, L, holes.map(h => [h[0], h[1]])), galleries = [];
        const pt = (d, o = 0) => [a[0] + (b[0] - a[0]) * d / L + inward[0] * o, a[1] + (b[1] - a[1]) * d / L + inward[1] * o];
        for (const sd of [-1, 1]) {
          const d = L / 2 + sd * f.paid * .54;
          // 同半区内找最近的连续净墙，留出柱距及闸机客服中心净空。
          const left = L / 2 + (sd > 0 ? 4.5 : 8 - f.paid), right = L / 2 + (sd > 0 ? f.paid - 8 : -4.5);
          const valid = seg.map(([start, end]) => [Math.max(left, start + 4.4), Math.min(right, end - 4.4)])
            .filter(([l,r]) => r >= l).map(([l,r]) => clamp(d, l, r)).sort((p, q) => Math.abs(p - d) - Math.abs(q - d));
          if (valid.length) {
            galleries.push(valid[0]);
            const [x,z] = pt(valid[0]);
            hallGallery(B, info, I, frameOf(x, z, Math.atan2(...inward)), f.y0, f.lid, nameUV);
          }
        }
        hallPoster(B, info, I, f, k, L, pt, inward, seg, galleries);
        for (const [p, q] of seg) {
          const [x, z] = pt(p, .027), [xx, zz] = pt(q, .027);
          if (!I.body) {
            B.misc.wall(x, z, xx, zz, f.y1 - .32, f.y1 - .12, f.tint, inward);
            B.misc.wall(x, z, xx, zz, f.y1 - .12, f.y1 - .065, C_LIGHT, inward, 1);
            B.misc.wall(x, z, xx, zz, f.y0 + .12, f.y0 + .43, col('#bdcad3'), inward);
            continue;
          }
          B.misc.wall(x, z, xx, zz, f.y1 - .46, f.y1 - .14, I.base, inward);
          B.misc.wall(x, z, xx, zz, f.y1 - .52, f.y1 - .46, I.trim, inward, 9);
          B.misc.wall(x, z, xx, zz, f.y1 - .14, f.y1 - .095, I.lamp, inward, 6);
        }
      }
      if (f.exit && L >= 12) {
        const walls = subtractIntervals(0, L, holes.map(h => [h[0],h[1]]));
        passagePoster(B, info, I, f, a, b, L, inward, walls, pip);
      }
      // 踢脚线
      const kick = holes.length ? subtractIntervals(0, L, holes.filter(h => h[2] <= f.y0 + 0.02).map(h => [h[0], h[1]])) : [[0, L]];
      for (const [t0, t1] of kick) { const pa = [a[0] + (b[0] - a[0]) * t0 / L + inward[0] * 0.02, a[1] + (b[1] - a[1]) * t0 / L + inward[1] * 0.02], pb = [a[0] + (b[0] - a[0]) * t1 / L + inward[0] * 0.02, a[1] + (b[1] - a[1]) * t1 / L + inward[1] * 0.02]; B.misc.wall(pa[0], pa[1], pb[0], pb[1], f.y0, f.y0 + 0.12, C_DSTEEL, inward); }
    }
  });
}
function pip(P, x, z) { let A2 = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; A2 += p[0] * q[1] - q[0] * p[1]; } const s = A2 > 0 ? 1 : -1; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if (((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) * s < 0) return false; } return true; }
// 线段 → 通道矩形（两端各延伸 ext）
function corridorRect(a, b, hw, extA, extB) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, fx = dx / L, fz = dz / L, rx = -fz, rz = fx;
  const A = [a[0] - fx * extA, a[1] - fz * extA], Bq = [b[0] + fx * extB, b[1] + fz * extB];
  return [[A[0] + rx * hw, A[1] + rz * hw], [Bq[0] + rx * hw, Bq[1] + rz * hw], [Bq[0] - rx * hw, Bq[1] - rz * hw], [A[0] - rx * hw, A[1] - rz * hw]];
}

// ---------------- 竖向交通 ----------------
// 楼梯：top/bot 为踏步中心线两端（世界坐标，y 为楼面），w 宽，landing 中间平台
export function buildStairs(B, top, bot, w, landing, opt = {}) {
  const d = [bot.x - top.x, 0, bot.z - top.z], Lr = Math.hypot(d[0], d[2]), f = [d[0] / Lr, 0, d[2] / Lr], r = [-f[2], 0, f[0]];
  const { N, rise, landL, n1, go } = stairSpec(top.y - bot.y, Lr, landing);
  const P = (t, y, lat) => [top.x + f[0] * t + r[0] * lat, y, top.z + f[2] * t + r[2] * lat];
  let t = 0, y = top.y; const hw = w / 2, nose = [];
  const back = [-f[0], 0, -f[2]];
  for (let i = 0; i < N; i++) {
    if (landing && i === n1) { B.floor.quad(P(t, y, -hw), P(t, y, hw), P(t + landL, y, hw), P(t + landL, y, -hw), C_FLOOR2, UP, 0, [[0, 0], [w / 2.4, 0], [w / 2.4, landL / 2.4], [0, landL / 2.4]]); nose.push([t, y]); t += landL; }
    // 防滑条压在踏步前缘并折到立面。否则从下方平视只看得见同色踢面，像一整块斜板。
    B.misc.quad(P(t, y, -hw), P(t, y, hw), P(t, y - .023, hw), P(t, y - .023, -hw), C_YEL, f);
    B.misc.quad(P(t, y - .023, -hw), P(t, y - .023, hw), P(t, y - rise, hw), P(t, y - rise, -hw), C_FLOOR2, f);
    B.misc.quad(P(t, y + .002, -hw), P(t, y + .002, hw), P(t - .05, y + .002, hw), P(t - .05, y + .002, -hw), C_YEL, UP);
    y -= rise;
    B.floor.quad(P(t, y, -hw), P(t, y, hw), P(t + go, y, hw), P(t + go, y, -hw), [1, 1, 1], UP, 0, [[0, 0], [w / 2.4, 0], [w / 2.4, go / 2.4], [0, go / 2.4]]);
    nose.push([t, y + rise]); t += go;
  }
  nose.push([t, y]);
  // 底面（斜板）与两侧挡板
  const soff = (q) => [q[0], q[1] - STAIR_SLAB];
  for (let i = 0; i + 1 < nose.length; i++) {
    const a = soff(nose[i]), b = soff(nose[i + 1]);
    B.misc.quad(P(a[0], a[1], -hw), P(b[0], b[1], -hw), P(b[0], b[1], hw), P(a[0], a[1], hw), C_CONC, [0, -1, 0]);
    for (const sd of [-1, 1]) {
      B.misc.quad(P(nose[i][0], nose[i][1] + 0.05, sd * hw), P(nose[i + 1][0], nose[i + 1][1] + 0.05, sd * hw), P(b[0], b[1], sd * hw), P(a[0], a[1], sd * hw), C_DSTEEL, scale(r, sd));
      if (!opt.noRail) {
        // 扶手 + 栏板（玻璃）
        const ha = P(nose[i][0], nose[i][1] + 0.95, sd * (hw - 0.05)), hb = P(nose[i + 1][0], nose[i + 1][1] + 0.95, sd * (hw - 0.05));
        B.misc.beam(ha, hb, 0.05, 0.05, C_STEEL);
        B.glass.quad(P(nose[i][0], nose[i][1] + 0.05, sd * (hw - 0.05)), P(nose[i + 1][0], nose[i + 1][1] + 0.05, sd * (hw - 0.05)), hb, ha, [1, 1, 1], scale(r, -sd));
      }
    }
  }
  return { f, r, Lr };
}
// 自动扶梯：两端各 1.2 m 水平段，台阶带贴图滚动（dir: 'up'|'down' 决定材质）
export function buildEscalator(B, from, to, w, dir) {
  const top = from.y > to.y ? from : to, bot = from.y > to.y ? to : from;
  const d = [bot.x - top.x, 0, bot.z - top.z], Lr = Math.hypot(d[0], d[2]), f = [d[0] / Lr, 0, d[2] / Lr], r = [-f[2], 0, f[0]];
  const flat = ESC_FLAT;
  const prof = [[0, top.y], [flat, top.y], [Lr - flat, bot.y], [Lr, bot.y]];
  const P = (t, y, lat) => [top.x + f[0] * t + r[0] * lat, y, top.z + f[2] * t + r[2] * lat];
  const hw = Math.min(0.5, w / 2), SB = dir === 'up' ? B.stepsUp : B.stepsDown;
  let acc = 0;
  for (let i = 0; i + 1 < prof.length; i++) {
    const a = prof[i], b = prof[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    SB.quad(P(a[0], a[1] + 0.01, -hw + 0.06), P(a[0], a[1] + 0.01, hw - 0.06), P(b[0], b[1] + 0.01, hw - 0.06), P(b[0], b[1] + 0.01, -hw + 0.06), [1, 1, 1], UP, 0, [[0, acc / 1.6], [1, acc / 1.6], [1, (acc + L) / 1.6], [0, (acc + L) / 1.6]]);
    acc += L;
    for (const sd of [-1, 1]) {
      // 裙板、外侧围板（不锈钢）、底面
      B.misc.quad(P(a[0], a[1], sd * (hw - 0.06)), P(b[0], b[1], sd * (hw - 0.06)), P(b[0], b[1] + 0.12, sd * (hw - 0.06)), P(a[0], a[1] + 0.12, sd * (hw - 0.06)), C_STEEL, scale(r, -sd));
      B.misc.quad(P(a[0], a[1] + 0.12, sd * (hw - 0.06)), P(b[0], b[1] + 0.12, sd * (hw - 0.06)), P(b[0], b[1] + 0.12, sd * (hw + 0.08)), P(a[0], a[1] + 0.12, sd * (hw + 0.08)), C_DSTEEL, UP);
      B.misc.quad(P(a[0], a[1] - ESC_SLAB, sd * (hw + 0.08)), P(b[0], b[1] - ESC_SLAB, sd * (hw + 0.08)), P(b[0], b[1] + 0.12, sd * (hw + 0.08)), P(a[0], a[1] + 0.12, sd * (hw + 0.08)), C_STEEL, scale(r, sd));
      B.glass.quad(P(a[0], a[1] + 0.12, sd * (hw + 0.0)), P(b[0], b[1] + 0.12, sd * (hw + 0.0)), P(b[0], b[1] + 1.0, sd * hw), P(a[0], a[1] + 1.0, sd * hw), [1, 1, 1], scale(r, -sd));
      B.misc.beam(P(a[0], a[1] + 1.02, sd * hw), P(b[0], b[1] + 1.02, sd * hw), 0.08, 0.05, C_RUBBER);
    }
    B.misc.quad(P(a[0], a[1] - ESC_SLAB, -hw - 0.08), P(a[0], a[1] - ESC_SLAB, hw + 0.08), P(b[0], b[1] - ESC_SLAB, hw + 0.08), P(b[0], b[1] - ESC_SLAB, -hw - 0.08), C_STEEL, [0, -1, 0]);
  }
  // 两端梳齿板 + 扶手回转端
  for (const [t, y] of [[0, top.y], [Lr, bot.y]]) {
    B.misc.obox(P(t + (t ? -0.3 : 0.3), y + 0.012, 0), r, UP, f, hw, 0.006, 0.3, col('#c7a23a'));
    for (const sd of [-1, 1]) B.misc.obox(P(t + (t ? 0.15 : -0.15), y + 0.5, sd * hw), r, UP, f, 0.05, 0.5, 0.12, C_STEEL);
  }
  return { f, r, Lr, top, bot };
}
// 竖井围护（楼板开孔四周的墙，从下层吊顶到上层楼面）
function shaftWalls(B, poly, y0, y1) {
  if (y1 - y0 < 0.02) return;
  let A2 = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; A2 += p[0] * q[1] - q[0] * p[1]; } const s = A2 > 0 ? 1 : -1;
  for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); B.wall.wall(a[0], a[1], b[0], b[1], y0, y1, [0.92, 0.92, 0.92], [-(b[1] - a[1]) / L * s, (b[0] - a[0]) / L * s], 0, 2.4); }
}
// 开孔周边栏杆（玻璃 + 不锈钢扶手），skipEdge: 不设栏杆的边（楼梯入口端）
function railingAround(B, poly, y, skip = new Set()) {
  for (let k = 0; k < poly.length; k++) {
    if (skip.has(k)) continue;
    const a = poly[k], b = poly[(k + 1) % poly.length];
    B.glass.quad([a[0], y + 0.08, a[1]], [b[0], y + 0.08, b[1]], [b[0], y + 1.05, b[1]], [a[0], y + 1.05, a[1]], [1, 1, 1], [b[1] - a[1], 0, a[0] - b[0]]);
    B.misc.beam([a[0], y + 1.08, a[1]], [b[0], y + 1.08, b[1]], 0.06, 0.05, C_STEEL);
    B.misc.beam([a[0], y, a[1]], [b[0], y, b[1]], 0.06, 0.16, C_DSTEEL);
  }
}
// 吊牌（两面）：center 世界坐标，h 朝向（面法线 = (sin h, cos h)），w×hh 米，uvA/uvB 两面贴图
function hangSign(B, c, h, w, hh, uvA, uvB, ceilY) {
  const fx = Math.sin(h), fz = Math.cos(h), ux = Math.cos(h), uz = -Math.sin(h);
  const P = (a, b, o) => [c[0] + ux * a + fx * o, c[1] + b, c[2] + uz * a + fz * o];
  const t = 0.06;
  B.misc.obox(c, [ux, 0, uz], UP, [fx, 0, fz], w / 2 + 0.03, hh / 2 + 0.03, t, C_DSTEEL);
  const q = (uv, sg) => { const uu = uv; B.sign.quad(P(-w / 2 * sg, -hh / 2, sg * (t + 0.004)), P(w / 2 * sg, -hh / 2, sg * (t + 0.004)), P(w / 2 * sg, hh / 2, sg * (t + 0.004)), P(-w / 2 * sg, hh / 2, sg * (t + 0.004)), [1, 1, 1], [fx * sg, 0, fz * sg], 1, [[uu[0], uu[1]], [uu[2], uu[1]], [uu[2], uu[3]], [uu[0], uu[3]]]); };
  if (uvA) q(uvA, 1); if (uvB) q(uvB, -1);
  if (ceilY != null) for (const sd of [-1, 1]) B.misc.beam(P(sd * w * 0.4, hh / 2, 0), [P(sd * w * 0.4, 0, 0)[0], ceilY, P(sd * w * 0.4, 0, 0)[2]], 0.03, 0.03, C_DSTEEL);
}
// 墙面贴图板（单面）：沿 a→b，y0..y1，向 inward 偏移 o
function wallPanel(B, a, b, y0, y1, uv, inward, o = 0.02, lit = 1, mb = null) {
  const P = (p, y) => [p[0] + inward[0] * o, y, p[1] + inward[1] * o];
  (mb || B.sign).quad(P(a, y0), P(b, y0), P(b, y1), P(a, y1), [1, 1, 1], [inward[0], 0, inward[1]], lit, [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
}

// 与列车共用客运路径。不把到达终点后的尾轨/回库当作下一站：两条股道都可能换端折返。
function platformSign(LA, P, hanging) {
  const L = LA.lines.get(P.lineId), track = L.tracks[P.track];
  let dir = 0, toward, next, fastNext;
  for (const run of [track.dir, -track.dir]) {
    const path = LA.tripPath(L.id, run, P.track, run > 0 ? '+' : '-');
    const i = path.stops.findIndex(s => s.stationId === P.stationId && s.track === P.track);
    if (i < 0 || !path.stops[i + 1]) continue;
    dir = path.pieceAt(path.stops[i].d).dirS;
    toward = LA.M.stations[path.stops[path.stops.length - 1].stationId].name;
    next = LA.M.stations[path.stops[i + 1].stationId].name;
    // 在共用站台上，固定门楣不能把普通车的下一站当成快车下一站。
    if (L.fastStops?.has(P.stationId)) {
      const following = path.stops.slice(i+1).find(s => L.fastStops.has(s.stationId));
      if (following) fastNext = LA.M.stations[following.stationId].name;
    }
    break;
  }
  // 指向列车在牌面纹理 +U（观看者右手）上的投影。折返两股道目的地相同，箭头仍可能相反。
  const cache = new Map();
  return (tangent, right) => {
    const dot = dir * (tangent[0] * right[0] + tangent[2] * right[2]);
    const arrow = Math.abs(dot) < 1e-6 ? null : dot > 0 ? 'right' : 'left';
    if (!cache.has(arrow)) {
      const items = dir ? [
        { text: `开往 ${toward}`, sub: `To ${pinyin(toward)}`, arrow },
        { text: `下一站  ${next}`, sub: `Next  ${pinyin(next)}` },
      ] : [{ text: '只下不上', sub: 'Alighting only' }];
      const split = fastNext && fastNext !== next;
      if (split) {
        items[1] = { text: `普通车下一站  ${next}`, sub: `Local next  ${pinyin(next)}` };
        items[2] = { text: `快车下一站  ${fastNext}`, sub: `Express next  ${pinyin(fastNext)}` };
      }
      items[0].badge = String(L.id); items[0].badgeCol = L.color;
      cache.set(arrow, hanging(`train:${L.id}:${P.track}:${arrow}`, items, L.color, split ? 1056 : 768));
    }
    return cache.get(arrow);
  };
}

// 站台板、盲道和安全线跟随两侧实际股道。否则弯道门外会露出轨行区，或站台板伸入车内。
function islandSlab(B, plat, F, rail, yP, holes) {
  const edges = ['-', '+'].map(track => plat.tracks[track].edge.map(p => F.L(p.x, p.z)));
  const flat = edges.every(edge => edge.every(p => Math.abs(p.v - edge[0].v) < .002));
  const [left, right] = edges.map(edge => {
    const a = edge[0], b = edge[edge.length - 1];
    return [{ u: -HALL, v: a.v }, ...(flat ? [a, b] : edge), { u: HALL, v: b.v }];
  });
  const at = (p, dv = 0) => F.P(p.u, p.v + dv);
  for (let i = 1; i < left.length; i++) {
    const slab = [at(left[i - 1]), at(left[i]), at(right[i]), at(right[i - 1])];
    for (const p of polyMinusMany(slab, holes)) B.floor.floor(p, yP, [1, 1, 1], true, 0, 2.4);
    for (const sd of [-1, 1]) {
      const edge = sd > 0 ? right : left, a = edge[i - 1], b = edge[i];
      const pa = at(a), pb = at(b), n = [F.rx * sd, 0, F.rz * sd];
      B.misc.wall(pa[0], pa[1], pb[0], pb[1], rail - 0.2, yP - 0.06, C_CONC, n);
      B.misc.wall(pa[0], pa[1], pb[0], pb[1], yP - 0.06, yP, C_YEL, n);
      if (i > 1 && i < left.length - 1) {
        for (const [lo, hi] of [[0.55, 0.95], [0.18, 0.28]]) B.tact.floor(
          [at(a, -sd * lo), at(b, -sd * lo), at(b, -sd * hi), at(a, -sd * hi)], yP + 0.004, [1, 1, 1], true, 0, 0.4);
      }
    }
  }
  for (const end of [-1, 1]) {
    const i = end < 0 ? 0 : left.length - 1, a = at(left[i]), b = at(right[i]);
    B.misc.wall(a[0], a[1], b[0], b[1], rail - 0.2, yP, C_CONC, [F.fx * end, 0, F.fz * end]);
  }
}

// 候车地贴与真实门中心、曲线切线一一对齐。绿箭头分列两侧，橙色通道留给下车客流。
// 最靠门侧距 1.10m，避开盲道和门槛；只绘 9 个三角形，不额外加贴图和碰撞。
const BOARD_INK = col('#00775d'), ALIGHT_INK = col('#ce6a0e');
function queueArrows(m, c, yP, walk) {
  const p = (a,d) => [c.x+c.t[0]*a-c.n[0]*d,yP+.012,c.z+c.t[2]*a-c.n[2]*d];
  const arrow = (a, direction, ink, width) => {
    const w = width*.32, y = 1.38;
    // 有些门紧邻换乘斜井，若地贴越界就去掉这一枚，不能悬在开孔上。
    for (const [u, v] of [[a,y],[a,y-.29],[a,y+.29],[a-width,y],[a+width,y]]) {
      const x = c.x+c.t[0]*u-c.n[0]*v, z = c.z+c.t[2]*u-c.n[2]*v;
      if (walk.sample(x, z, yP)?.cell?.level !== 'platform') return 0;
    }
    m.tri(p(a-width,y),p(a+width,y),p(a,y+direction*.28),ink,UP);
    m.quad(p(a-w,y),p(a+w,y),p(a+w,y-direction*.28),p(a-w,y-direction*.28),ink,UP);
    return 1;
  };
  return arrow(-.87,-1,BOARD_INK,.19) | (arrow(0,1,ALIGHT_INK,.235) << 1) | (arrow(.87,-1,BOARD_INK,.19) << 2);
}

// ---------------- 屏蔽门 ----------------
// 返回门扇实例数据 [{door:{x,y,z}, t:[..], n:[..], idx}]；固定扇与门头进 misc/glass
function buildPSD(B, P, yP, full, lampKind, atlasNum, L, sign, walk) {
  const psd = P.psd, out = [];
  const T = (d) => { const p = L.tracks[P.track].pointAtD(d); return p; };
  // 与步行系统的实际门心一致；给车体塞拉门留出外摆空间。
  const lat = P.side * PLAT.edge;
  const pos = (d) => { const p = T(d), h = p.h, rx = -Math.cos(h), rz = Math.sin(h); return { x: p.x + rx * lat, z: p.z + rz * lat, t: [Math.sin(h), 0, Math.cos(h)], n: [-rx * P.side, 0, -rz * P.side] }; };
  // 注：n 指向轨道侧（活动扇在固定扇的站台侧滑动）；站台侧法线 = -n
  const H = full ? 2.5 : 1.5, top = full ? HEAD : 1.7;
  const doors = psd.map(q => q.d).sort((a, b) => a - b);
  const ends = [P.dLo, P.dHi];
  // 固定扇区段：门洞之间
  const segs = []; let prev = ends[0];
  for (const d of doors) { segs.push([prev, d - 0.7]); prev = d + 0.7; }
  segs.push([prev, ends[1]]);
  for (const [d0, d1] of segs) {
    if (d1 - d0 < 0.05) continue;
    const n = Math.max(1, Math.round((d1 - d0) / 1.25));
    for (let k = 0; k < n; k++) {
      const a = pos(d0 + (d1 - d0) * k / n), b = pos(d0 + (d1 - d0) * (k + 1) / n);
      B.glass.quad([a.x, yP + 0.08, a.z], [b.x, yP + 0.08, b.z], [b.x, yP + H, b.z], [a.x, yP + H, a.z], [1, 1, 1], a.n);
      B.misc.beam([a.x, yP, a.z], [a.x, yP + H, a.z], 0.07, 0.07, C_STEEL);
    }
    const a = pos(d1); B.misc.beam([a.x, yP, a.z], [a.x, yP + H, a.z], 0.09, 0.09, C_STEEL);
    const a0 = pos(d0); B.misc.beam([a0.x, yP, a0.z], [a0.x, yP + H, a0.z], 0.09, 0.09, C_STEEL);
    // 相邻两门共用一块固定扇上的方向牌。原来两块相压 20 cm，会盖住后一块的箭头。
    const w = Math.min(2.4, d1 - d0 - 0.24), hh = w / 8;
    if (w < 1.4) continue;
    const c = pos((d0 + d1) / 2), face = scale(c.n, -1), right = cross(UP, face);
    const uv = sign(c.t, right);
    const center = [c.x, yP + (full ? 2.75 : H + 0.09 + hh / 2), c.z];
    // 半高门将牌座落到顶栏上；全高门贴住门楣，留出曲线段的弦高余量。
    const depth = full ? 0.02 : 0.055;
    const base = add(center, scale(face, full ? 0.375 : 0));
    B.misc.obox(base, right, UP, face, w / 2 + 0.015, hh / 2 + 0.013, depth, C_DARK);
    const o = add(base, scale(face, depth + 0.003));
    const corner = (x, y) => add(add(o, scale(right, x * w / 2)), [0, y * hh / 2, 0]);
    B.sign.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), [1, 1, 1], face, 1,
      [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
  }
  // 底槛、门头（连续）
  const nS = Math.ceil((ends[1] - ends[0]) / 5);
  for (let k = 0; k < nS; k++) {
    const a = pos(ends[0] + (ends[1] - ends[0]) * k / nS), b = pos(ends[0] + (ends[1] - ends[0]) * (k + 1) / nS);
    B.misc.beam([a.x, yP + 0.03, a.z], [b.x, yP + 0.03, b.z], 0.16, 0.06, C_DSTEEL);
    if (full) {
      // 门头盒：yP+2.5 .. 3.0，向站台侧凸出 0.3
      const m = scale(a.n, -0.12), mb = scale(b.n, -0.12);
      B.misc.beam(add([a.x, yP + 2.75, a.z], m), add([b.x, yP + 2.75, b.z], mb), 0.5, 0.36, col('#b9c0c6'));
    } else B.misc.beam([a.x, yP + H + 0.04, a.z], [b.x, yP + H + 0.04, b.z], 0.1, 0.08, C_STEEL);
  }
  psd.forEach((q, j) => {
    const c = pos(q.d);
    const queue = queueArrows(B.misc, c, yP, walk);
    out.push({ x: c.x, y: yP, z: c.z, t: c.t, n: c.n, idx: j, H, queue });
    if (full) {
      // 门头灯 + 门号（站台侧）
      const f = scale(c.n, -0.375);
      B.misc.obox(add([c.x, yP + 2.88, c.z], f), c.t, UP, c.n, 0.1, 0.04, 0.012, C_RED, lampKind);
      const uv = atlasNum(q.idx + 1);
      if (uv) { const o = add([c.x, yP + 2.62, c.z], scale(c.n, -0.378)); const t = P.side > 0 ? scale(c.t, -1) : c.t, w = 0.22, hh = 0.14; B.sign.quad(add(o, scale(t, w / 2)), add(o, scale(t, -w / 2)), add(add(o, scale(t, -w / 2)), [0, hh, 0]), add(add(o, scale(t, w / 2)), [0, hh, 0]), [1, 1, 1], scale(c.n, -1), 1, [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]); }
    } else {
      B.misc.obox([c.x, yP + H + 0.12, c.z], c.t, UP, c.n, 0.08, 0.03, 0.03, C_RED, lampKind);
    }
    // 门洞两侧立柱
    for (const sd of [-1, 1]) { const p = add([c.x, yP, c.z], scale(c.t, sd * 0.72)); B.misc.beam(p, add(p, [0, H, 0]), 0.08, 0.1, C_STEEL); }
  });
  return { leaves: out, H, top };
}

// ---------------- 地下站 ----------------
function stationLines(LA, st) { return st.lines.map(lid => LA.lines.get(lid)); }
// 分步执行：MetroView 按每帧时间预算推进（yield 处可暂停），同步调用用 buildUndergroundStation
export function buildUndergroundStation(LA, st, opt = {}) { return runSteps(buildUndergroundStationSteps(LA, st, opt)); }
export function runSteps(gen) { for (;;) { const r = gen.next(); if (r.done) return r.value; } }
export function* buildUndergroundStationSteps(LA, st, opt = {}) {
  const M = LA.M, S = M.stations[st.id];
  const B = { floor: new MB(4096), wall: new MB(4096), ceil: new MB(2048), misc: new MB(8192), glass: new MB(2048), sign: new MB(1024), stepsUp: new MB(256), stepsDown: new MB(256), tact: new MB(512), conc: new MB(1024) };
  const atlas = opt.atlas ?? new SignAtlas();
  const lineCol = (lid) => M.lines.find(l => l.id === lid).color;
  const py = pinyin(S.name);
  const nameUV = atlas.add(1024, 160, (g, w, h) => drawNamePlate(g, w, h, S.name, py, lineCol(S.lines[0])));
  const posters = posterSet(atlas, S);
  const numUV = {}; const atlasNum = (n) => numUV[n] || (numUV[n] = atlas.add(56, 36, (g, w, h) => { g.fillStyle = '#1b1f23'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = `700 ${h * 0.7}px ${FONT_NUM}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), w / 2, h / 2 + 1); }));
  const signCache = new Map();
  const hanging = (key, items, color = '#1e88e5', w = 1024) => { if (!signCache.has(key)) signCache.set(key, atlas.add(w, 96, (g, W, H) => drawHanging(g, W, H, items, color))); return signCache.get(key); };
  const exitLabels = st.entrances.filter(e => !e.closed).map(e => e.label.replace('口', ''));
  yield 'atlas';
  const info = { atlas, pis: [], psd: [], gates: [], escalators: [], station: st.id, kind: 'underground', bounds: [], posters, adPanels: [] };
  const per = {}, I = prepareStation(B, info, S, LA);
  const lids = st.lines.slice().sort((a, b) => LA.lines.get(b).stations.find(q => q.id === st.id).rail - LA.lines.get(a).stations.find(q => q.id === st.id).rail);
  const shafts = entranceShafts(st);
  const concFps = [], concFloorHoles = [], concCeilHoles = shafts.map(s => s.opening);
  for (const lid of lids) {
    const LL = LA.lines.get(lid), q = LL.stations.find(t => t.id === st.id), box = st.boxes.find(b => b.kind === 'main' && b.lineId === lid);
    const F = frameOf(box.cx, box.cz, box.h), rail = q.rail, yP = rail + PLAT.floor, yC = CONC_Y;
    const plat = st.platforms.find(p => p.lineId === lid), conc = st.concourses.find(c => c.lineId === lid);
    const Wp = plat.width / 2, offP = Math.abs(LL.tracks['+'].at(q.s).off), Wh = boxHalf(offP);
    per[lid] = { LL, q, F, rail, yP, yC, Wp, Wh, plat, conc, box };
    info.bounds.push({ F, u: BOXLEN / 2, v: box.wid / 2, y0: box.yBot, y1: 0.5 });
    const lc = col(lineCol(lid));
    // ---- 站台层大厅 ----
    const yCeilS = rail + HALL_CEIL;
    const openings = plat.openings, nReg = 2;
    const wellPolys = openings.slice(0, nReg).map(o => rectPoly(F, o.u0, o.u1, o.v0, o.v1));
    const elev = st.vertical.find(v => v.type === 'elevator' && v.lineId === lid && v.purpose === 'platform');
    const elevPoly = elev ? (() => { const l = F.L(elev.from.x, elev.from.z); return rectPoly(F, l.u - 1.1, l.u + 1.1, l.v - 1.1, l.v + 1.1); })() : null;
    per[lid].wellPolys = wellPolys; per[lid].elevPoly = elevPoly;
    // 侧墙（轨行区）：站名牌 + 广告灯箱
    for (const sd of [-1, 1]) {
      const a = F.P(-HALL, sd * Wh), b = F.P(HALL, sd * Wh), inward = [-F.rx * sd, -F.rz * sd];
      B.wall.wall(a[0], a[1], b[0], b[1], rail - 0.2, yCeilS, [0.95, 0.95, 0.95], inward, 0, 2.4);
      // 普车站的外墙同时也是越行隧道内壁。补上面向快车的背面，防止从
      // 越行线直接透视站台广告、楼梯和墙后空洞。复用结构材质，不增加绘制批次。
      if (LL.fastStops && !LL.fastStops.has(S.id)) {
        B.conc.wall(a[0], a[1], b[0], b[1], rail - 0.2, yCeilS, [0.27, 0.27, 0.26], [-inward[0],-inward[1]], 0, 4.8);
      }
      for (let u = -54, k = 0; u <= 54; u += 18, k++) {
        if (k % 2) trackPoster(B, info, F, u, sd * Wh, yP, lid, k);
        else {
          const pa = F.P(u - 2.6, sd * Wh), pb = F.P(u + 2.6, sd * Wh);
          wallPanel(B, sd>0 ? pb : pa, sd>0 ? pa : pb, yP+1.2, yP+2.0, nameUV, inward, .03, .6);
        }
      }
      // 墙脚线路色带
      const ca = F.P(-HALL, sd * (Wh - 0.01)), cb = F.P(HALL, sd * (Wh - 0.01));
      B.misc.wall(ca[0], ca[1], cb[0], cb[1], yP + 2.7, yP + 2.95, lc, inward, 9);
    }
    yield 'sideWalls';
    // 端墙（每股道一个轨行开口，中部站台以上封闭）
    for (const ue of [-1, 1]) {
      const s = q.s + ue * HALL, c = LL.C.at(s), l = F.L(c.x, c.z), dv = l.v, offS = Math.abs(LL.tracks['+'].at(s).off), Ws = boxHalf(offS);
      const ext = Math.abs(dv) + 0.6;
      const a = F.P(ue * HALL, -(Wh + ext)), b = F.P(ue * HALL, Wh + ext);
      const holes = [];
      // 洞：沿墙参数（从 -Wh-ext 起），股道 '+' 在 +v 侧
      for (const sd of [-1, 1]) { const v0 = sd > 0 ? dv + (offS - PLAT.edge) : dv - Ws, v1 = sd > 0 ? dv + Ws : dv - (offS - PLAT.edge); holes.push([v0 + Wh + ext, v1 + Wh + ext, rail - 0.21, rail + 5.0]); }
      // 站台端面以下（站台板端面另画）
      holes.push([dv - (offS - PLAT.edge) + Wh + ext, dv + (offS - PLAT.edge) + Wh + ext, rail - 0.21, yP]);
      for (const dir of [1, -1]) wallWithHoles(B.wall, a, b, rail - 0.2, yCeilS, holes, [0.93, 0.93, 0.93], [-F.fx * ue * dir, -F.fz * ue * dir]);
      // 端墙上的“非工作人员禁止入内”门
      const da = F.P(ue * (HALL - 0.03), -0.8), db = F.P(ue * (HALL - 0.03), 0.8);
      B.misc.wall(da[0], da[1], db[0], db[1], yP, yP + 2.2, col('#7d8790'), [-F.fx * ue, -F.fz * ue]);
    }
    // 结构顶（轨行区）
    for (const sd of [-1, 1]) B.conc.floor(rectPoly(F, -HALL, HALL, sd > 0 ? Wp - 0.05 : -Wh, sd > 0 ? Wh : -Wp + 0.05), yCeilS, [0.55, 0.56, 0.58], false, 0, 4.8);
    yield;
    // ---- 站台板 ----
    const transferHoles = openings.slice(nReg).map(o => o.poly || rectPoly(F, o.u0, o.u1, o.v0, o.v1));
    // 深层站：换乘斜井落地范围（立柱/座椅避让）与吊顶开孔
    const runs = st.transferRuns && st.transfer && st.transfer.deep === lid ? st.transferRuns : [];
    const ceilP0 = yP + CEIL_P;
    const tFoot = runs.map(R => rectPoly(F, Math.min(R.u0 - R.k * 0.3, R.u0 + R.k * (R.stairs + 1)), Math.max(R.u0 - R.k * 0.3, R.u0 + R.k * (R.stairs + 1)), Math.min(R.v0, R.v1), Math.max(R.v0, R.v1)));
    const tHoles = runs.map(R => { const sl = (R.yTop - R.yBot) / R.stairs, d0 = Math.min((R.yTop - ceilP0) / Math.tan(Math.PI / 6), (R.yTop - ceilP0) / sl) - 0.3, d1 = (R.yTop + 2.6 - ceilP0) / sl; R.dHole = [d0, d1]; return rectPoly(F, Math.min(R.u0 + R.k * d0, R.u0 + R.k * d1), Math.max(R.u0 + R.k * d0, R.u0 + R.k * d1), Math.min(R.v0, R.v1), Math.max(R.v0, R.v1)); });
    per[lid].transferHoles = transferHoles;
    islandSlab(B, plat, F, rail, yP, [...transferHoles, ...(elevPoly ? [elevPoly] : [])]);
    yield;
    // ---- 屏蔽门（全高）----
    const trainSigns = {};
    ['+', '-'].forEach((tr, ti) => {
      const P = LA.platformOf(lid, st.id, tr);
      trainSigns[tr] = platformSign(LA, P, hanging);
      const r = buildPSD(B, P, yP, true, 12 + (lids.indexOf(lid) * 2 + ti), atlasNum, LL, trainSigns[tr], I.walk);
      info.psd.push({ lineId: lid, track: tr, leaves: r.leaves, H: r.H, lamp: 12 + (lids.indexOf(lid) * 2 + ti) });
      // 门头以上封板（至结构顶）
      const sd = tr === '+' ? 1 : -1, v = sd * (Wp - 0.05) + 0;
      const a = F.P(-60, sd * (offP - PLAT.edge + 0.05)), b = F.P(60, sd * (offP - PLAT.edge + 0.05));
      for (const dir of [1, -1]) B.wall.wall(a[0], a[1], b[0], b[1], yP + HEAD, yCeilS, [0.9, 0.9, 0.9], [F.rx * sd * dir, F.rz * sd * dir], 0, 2.4);
    });
    yield;
    // ---- 站台吊顶 + 灯带 + 立柱 ----
    const ceilP = yP + CEIL_P, ceilHolesP = [...wellPolys, ...(elevPoly ? [elevPoly] : []), ...tHoles];
    per[lid].ceilHolesP = ceilHolesP;
    const cPoly = rectPoly(F, -HALL, HALL, -(offP - PLAT.edge + 0.05), offP - PLAT.edge + 0.05);
    for (const p of polyMinusMany(cPoly, ceilHolesP)) B.ceil.floor(p, ceilP, I.roof || [1, 1, 1], false, 0, 2.4);
    for (const sd of [-1, 1]) {
      const a = F.P(-HALL, sd * (offP - PLAT.edge + 0.05)), b = F.P(HALL, sd * (offP - PLAT.edge + 0.05));
      B.wall.wall(a[0], a[1], b[0], b[1], ceilP, yP + HEAD + 0.01, [0.9, 0.9, 0.9], [-F.rx * sd, -F.rz * sd], 0, 2.4);
      for (let u = -58; u <= 58; u += 2.4) {
        const pc = F.P(u, sd * 2.6); if (ceilHolesP.some(h => pip(h, pc[0], pc[1]))) continue;
        B.misc.floor(rectPoly(F, u - 1.0, u + 1.0, sd * 2.6 - 0.07, sd * 2.6 + 0.07), ceilP - 0.015, I.lamp || C_LIGHT, false, 6);
      }
      for (let u = -58; u <= 58; u += 2.4) { const pc = F.P(u, sd * (Wp - 1.25)); if (ceilHolesP.some(h => pip(h, pc[0], pc[1]))) continue; B.misc.floor(rectPoly(F, u - 0.9, u + 0.9, sd * (Wp - 1.25) - 0.05, sd * (Wp - 1.25) + 0.05), ceilP - 0.015, I.lamp || C_LIGHT, false, 6); }
    }
    const colOk = (u, v, y) => { const pc = F.P(u, v); return ![...wellPolys, ...transferHoles, ...tFoot, ...(elevPoly ? [elevPoly] : [])].some(h => pip(h, pc[0], pc[1]) || polyOverlap(h, rectPoly(F, u - 1.2, u + 1.2, v - 1.0, v + 1.0)) && minDist(h, pc) < 1.2); };
    for (let u = -58.5; u <= 58.6; u += 9) for (const sd of [-1, 1]) {
      if (!colOk(u, sd * 3.6)) continue;
      fbox(B.misc, F, u - 0.35, u + 0.35, sd * 3.6 - 0.35, sd * 3.6 + 0.35, yP, ceilP, I.body || C_COLM, 0, 12);
      if (I.body) {
        dressColumn(B, I, F, u, sd * 3.6, yP, ceilP);
        if (sd > 0 && colOk(u, -3.6) && !ceilHolesP.some(h => segInConvex(F.P(u, -3.6), F.P(u, 3.6), h))) crossbeam(B, I, F, u, ceilP);
      }
      if (!I.body) fbox(B.misc, F, u - 0.37, u + 0.37, sd * 3.6 - 0.37, sd * 3.6 + 0.37, yP, yP + 0.15, C_DSTEEL, 0, 12);
      per[lid].cols = per[lid].cols || []; per[lid].cols.push([u, sd * 3.6]);
    }
    yield;
    // 座椅（站台中部柱间）
    for (let u = -49.5; u <= 49.6; u += 18) for (const sd of [-1, 1]) {
      if (!colOk(u + 4.5, sd * 3.6)) continue;
      const c0 = u + 2.6, c1 = u + 6.4;
      fbox(B.misc, F, c0, c1, sd * 3.6 - 0.22, sd * 3.6 + 0.22, yP + 0.42, yP + 0.47, C_STEEL);
      for (const uu of [c0 + 0.2, c1 - 0.2]) fbox(B.misc, F, uu - 0.04, uu + 0.04, sd * 3.6 - 0.15, sd * 3.6 + 0.15, yP, yP + 0.42, C_DSTEEL);
    }
    // 10 号线：屏幕改为沿站台两侧的通道双面吊挂，不再藏在中央扶梯/电梯井里。
    // 同一股道的所有屏共用一张动态纹理，正反面均从观看者左侧读起。
    info.pis.push({ lineId: lid, track: '+', quads: new MB(64) }, { lineId: lid, track: '-', quads: new MB(64) });
    const pisP = info.pis[info.pis.length - 2], pisM = info.pis[info.pis.length - 1];
    if (lid === 10) {
      for (const [mb, sd] of [[pisP.quads, 1], [pisM.quads, -1]]) {
        const y = ceilP - 0.65, edge = plat.tracks[sd > 0 ? '+' : '-'].edge.map(p => F.L(p.x,p.z));
        // 西江等弯道的实测站台边缘会偏离名义宽度。两个观看方向各检查 5 m，
        // 屏幕半宽 1.06 m，另为门楣、方向牌和吊架预留 0.80 m。
        for (const u of [-49.5, -13.5, 13.5, 49.5]) {
          let reach = Wp;
          for (const e of edge) if (Math.abs(e.u-u)<=5) reach = Math.min(reach,sd*e.v);
          const v = sd * (reach - 1.86);
          if (ceilHolesP.some(h => segInConvex(F.P(u, v - 1.1), F.P(u, v + 1.1), h))) continue;
          B.misc.obox(F.W(u, v, y), F.F, UP, F.R, 0.06, 0.35, 1.06, C_BLACK);
          for (const k of [-1, 1]) {
            B.misc.beam(F.W(u, v+k*0.76, y+0.34), F.W(u, v+k*0.76, ceilP), 0.035, 0.035, C_DSTEEL);
            const n = scale(F.F,k), right = cross(UP,n), o = F.W(u+k*0.065,v,y);
            const P = (x,z) => [o[0]+right[0]*x, y+z, o[2]+right[2]*x];
            mb.quad(P(-1.024,-0.32),P(1.024,-0.32),P(1.024,0.32),P(-1.024,0.32),[1,1,1],n,7,[[0,0],[1,0],[1,1],[0,1]]);
          }
        }
      }
    } else for (const u of [-40, -14, 14, 40]) {
      const pc = F.W(u, 0, ceilP - 0.75); if (ceilHolesP.some(h => pip(h, pc[0], pc[2]))) continue;
      B.misc.obox(pc, F.F, UP, F.R, 0.82, 0.27, 0.07, C_BLACK);
      for (const sd of [-1, 1]) B.misc.beam(F.W(u + sd * 0.6, 0, ceilP - 0.5), F.W(u + sd * 0.6, 0, ceilP), 0.03, 0.03, C_DSTEEL);
      for (const [mb, sd] of [[pisP.quads, 1], [pisM.quads, -1]]) {
        const o = F.W(u, sd * 0.075, ceilP - 0.75), t = scale(F.F, sd), n = scale(F.R, sd);   // t = 观看者右手方向（文字正读）
        const P = (a, b) => [o[0] + t[0] * a, o[1] + b, o[2] + t[2] * a];
        mb.quad(P(-0.78, -0.24), P(0.78, -0.24), P(0.78, 0.24), P(-0.78, 0.24), [1, 1, 1], n, 7, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
    }
    // 吊牌：开往方向（两侧）、出口、换乘
    for (const u of [-27, 27]) {
      const c = F.W(u, 0, ceilP - 0.35);
      if (ceilHolesP.some(h => pip(h, c[0], c[2]))) continue;
      // A 面朝向 +v 股道、B 面朝向 -v 股道，分别与同侧 PIS 一致；两面的 +U 互为反向。
      const face = (tr, right) => {
        const h = LL.tracks[tr].at(q.s + u).h;
        return trainSigns[tr]([Math.sin(h), 0, Math.cos(h)], right);
      };
      hangSign(B, c, F.h - Math.PI / 2, 2.4, 0.3, face('+', F.F), face('-', scale(F.F, -1)), ceilP);
    }
    for (const o of openings.slice(0, nReg)) {
      const uc = (o.u0 + o.u1) / 2, ue = Math.sign(uc), uS = ue * (Math.max(Math.abs(o.u0), Math.abs(o.u1)) + 3.5);
      const c = F.W(uS, 0, ceilP - 0.35);
      const xfer = st.lines.filter(l => l !== lid);
      const exitSub = exitLabels.length ? `Exit ${exitLabels.join(' · ')}` : 'Concourse / Exit';
      const items = [{ text: '站厅 / 出口', sub: exitSub, arrow: 'up' }, ...xfer.map(x => ({ text: `换乘 ${lineName(x)}`, sub: `Line ${x}`, badge: String(x), badgeCol: lineCol(x) }))];
      const uv = hanging('pexit' + lid + xfer.join() + exitLabels.join(), items, '#2e7d32', 1024);
      hangSign(B, c, F.h + (ue > 0 ? Math.PI : 0), 3.0, 0.3, uv, uv, ceilP);
    }
    yield;
    // ---- 站厅层：房间 + 墙/地/顶由并集统一处理 ----
    const cr = rectPoly(F, conc.u0, conc.u1, conc.v0, conc.v1);
    concFps.push({ poly: cr, y0: yC, y1: yC + st.hall.height, light: true, lid, tint: lc, paid: conc.paid.u1, roof: I.roof, lamp: I.lamp, wallCol: I.wall });
    concFloorHoles.push(...wellPolys, ...(elevPoly ? [elevPoly] : []));
    // 站厅竖井（站台吊顶 → 站厅地面）
    for (const w of wellPolys) shaftWalls(B, w, ceilP, yC);
    if (elevPoly) shaftWalls(B, elevPoly, ceilP, yC);
    // 站厅：开孔栏杆（楼梯顶端一边不设）
    wellPolys.forEach((w, k) => { const o = openings[k], topEdge = Math.abs(o.u0) < Math.abs(o.u1) ? (o.u0 < 0 ? 1 : 3) : (o.u1 > 0 ? 3 : 1); railingAround(B, w, yC, new Set([o.u0 < 0 ? 1 : 3])); });
    // 站厅立柱
    const keepClear = [...wellPolys, ...(elevPoly ? [elevPoly] : []), ...shafts.map(s => s.keepClear)];
    for (const u of hallColumns(conc)) for (const sd of [-1, 1]) {
      const pc = F.P(u, sd * 3.6); if (keepClear.some(h => minDist(h, pc) < 1.0 || pip(h, pc[0], pc[1]))) continue;
      fbox(B.misc, F, u - 0.35, u + 0.35, sd * 3.6 - 0.35, sd * 3.6 + 0.35, yC, yC + st.hall.height, I.body || C_COLM, 0, 12);
      if (I.body) {
        dressColumn(B, I, F, u, sd * 3.6, yC, yC + st.hall.height);
        if (sd > 0 && !keepClear.some(h => segInConvex(F.P(u, -4.5), F.P(u, 4.5), h))) crossbeam(B, I, F, u, yC + st.hall.height);
      } else {
        // 普通站用本线色包柱，脚线不超出实际碰撞范围、不开新材质。
        const band = (lo, hi, color) => fbox(B.misc, F, u - .364, u + .364, sd * 3.6 - .364, sd * 3.6 + .364, yC + lo, yC + hi, color, 0, 12);
        band(0, .22, C_DSTEEL); band(.22, .28, lc); band(st.hall.height - .39, st.hall.height - .16, lc);
        if (sd > 0 && st.hall.height >= 4 && !keepClear.some(h => segInConvex(F.P(u, -3.95), F.P(u, 3.95), h))) {
          const top = yC + st.hall.height;
          fbox(B.misc, F, u - .18, u + .18, -3.96, 3.96, top - .25, top, C_DSTEEL);
          fbox(B.misc, F, u - .075, u + .075, -3.1, 3.1, top - .27, top - .25, C_LIGHT, 6);
        }
      }
    }
    yield;
    // 闸机阵列 + 付费区栏杆 + 客服中心 + 售票机 + 安检
    for (const g of st.gates.filter(g => g.lineId === lid && g.u != null)) buildGateLine(B, F, g, conc, yC, info, lid, hanging, shafts);

  }
  yield;
  // ---- 竖向交通（楼梯/扶梯/电梯） ----
  for (const v of st.vertical) {
    const P = per[v.lineId]; if (!P) continue;
    if (v.type === 'stairs') buildStairs(B, v.from.y > v.to.y ? v.from : v.to, v.from.y > v.to.y ? v.to : v.from, v.width, v.landing);
    else if (v.type === 'escalator') info.escalators.push(buildEscalator(B, v.from, v.to, 1.2, v.dir));
    else if (v.type === 'elevator') { buildLiftShaft(B, v, atlas); liftBoards(B, info, I, v); }
    yield;
  }
  // ---- 换乘节点：上层站台开孔 → 深层站台吊顶 竖井 ----
  if (st.transfer && st.transferRuns) {
    const U = per[st.transfer.upper], D = per[st.transfer.deep];
    for (const h of U.transferHoles) railingAround(B, h, U.yP, new Set([3]));
    for (const R of st.transferRuns) transferRun(B, R, U, D);
  }
  // ---- 出入口：楼梯斜井 + 通道（并入站厅层并集） ----
  let gIdx = info.gates.length;
  for (let i = 0; i < st.entrances.length; i++) {
    const E = st.entrances[i];
    yield;
    if (E.kind !== 'kiosk' || E.closed) continue;   // 暂停使用的出入口：只保留亭内开口段（围栏 + 深处盖板）
    const shaft = shafts.find(s => s.idx === i), FK = shaft.F, e = S.entrances[i];
    buildEntrance(B, E, e, concFps, hanging, M, st, shaft);
    // 整个斜井贯通站厅墙面及吊顶，不能只在斜井底抠 6 m 或让整片灯带悬在梯级上。
    concFps.push({ poly: shaft.opening, y0: CONC_Y, y1: CONC_Y + st.hall.height, noFloor: true, noCeil: true, walls: [false, false, false, false] });
    if (!E.joins.inside) continue;
    // 斜接站厅时，补齐墙外缺失的落地平台和侧墙，避免闸机一侧悬空。
    const { aB } = entranceProfile();
    concFps.push({ poly: rectPoly(FK, aB - ENT.apron, aB, -ENT.w, ENT.w), y0: CONC_Y, y1: CONC_Y + st.hall.height, corridor: true, walls: [true, false, true, true] });
    // 楼梯直接落入付费区：斜井口外一组 4 通道闸机 + 两侧玻璃栏板（与 walk.js 的碰撞一致）
    const g = st.gates.find(q => q.entrance === e.label && q.u == null); if (!g) continue;
    const G = entranceGateGeom(), yC = CONC_Y;
    for (const b of G.cab) {
      fbox(B.misc, FK, G.a - 0.75, G.a + 0.75, b - 0.1, b + 0.1, yC, yC + 0.95, col('#c9cdd1'));
      fbox(B.misc, FK, G.a - 0.77, G.a + 0.77, b - 0.11, b + 0.11, yC + 0.95, yC + 1.0, C_DSTEEL);
      for (const k of [-1, 1]) fbox(B.misc, FK, G.a + k * 0.6 - 0.08, G.a + k * 0.6 + 0.08, b - 0.08, b + 0.08, yC + 1.0, yC + 1.02, col('#1d3a5a'), 1);
    }
    for (const sd of [-1, 1]) {
      const pa = FK.P(G.a0, sd * G.side), pb = FK.P(G.a1 + 0.3, sd * G.side);
      B.glass.quad([pa[0], yC + 0.1, pa[1]], [pb[0], yC + 0.1, pb[1]], [pb[0], yC + 1.1, pb[1]], [pa[0], yC + 1.1, pa[1]], [1, 1, 1], [FK.rx * sd, 0, FK.rz * sd]);
      B.misc.beam([pa[0], yC + 1.12, pa[1]], [pb[0], yC + 1.12, pb[1]], 0.05, 0.05, C_STEEL);
      for (const a of [G.a0, (G.a0 + G.a1) / 2, G.a1 + 0.3]) { const q = FK.P(a, sd * G.side); B.misc.beam([q[0], yC, q[1]], [q[0], yC + 1.12, q[1]], 0.05, 0.05, C_STEEL); }
      const qa = FK.P(G.a, G.wing(sd)), qb = FK.P(G.a, sd * G.side);
      B.glass.quad([qa[0], yC + 0.1, qa[1]], [qb[0], yC + 0.1, qb[1]], [qb[0], yC + 1.1, qb[1]], [qa[0], yC + 1.1, qa[1]], [1, 1, 1], [FK.fx, 0, FK.fz]);
    }
    for (const b of G.lanes) info.gates.push({ u: G.a, v: b, F: FK, y: yC, idx: gIdx++, open: 0, target: 0, lid: g.lineId, entrance: e.label });
  }
  yield;
  buildHallSigns(B, st, info, lineCol, CONC_Y + st.hall.height);
  yield;
  renderUnion(B, concFps, concFloorHoles, concCeilHoles, info, I, nameUV);
  // 换乘站深层吊顶开孔（上面统一画了吊顶，深层站在 per 循环中已画；这里补竖井处的洞：简化为在竖井内补墙，吊顶面与竖井重叠部分用竖井墙遮挡）
  // 等图箱、壁画等最后一批面片贴完再按新高度归一化，避免三线大站扩容时 UV 错行。
  atlas.fit(B.sign);
  I.walk = null;
  return { B, info, atlas, per };
}
const BOXLEN = 250;
// 换乘斜井：沿深层站台纵向，自上层站台开孔下穿至深层站台吊顶以下（墙 + 顶，墙脚截于深层吊顶）
function transferRun(B, R, U, D) {
  const F = D.F, k = R.k, sl = (R.yTop - R.yBot) / R.stairs, tE = Math.tan(Math.PI / 6);
  const stairY = (d) => R.yTop - clamp(d, 0, R.stairs) * sl, escY = (d) => R.yTop - clamp(d, 0, R.esc) * tE;
  const deepCeil = D.yP + CEIL_P, open1 = 6.3;
  const ceil = (d) => Math.min(U.yP - 0.4, stairY(d) + 2.6);
  const W = (d, v, y) => F.W(R.u0 + k * d, v, y);
  const dEnd = R.dHole[1];
  const step = 1.0, n = Math.ceil((dEnd + 0.3) / step);
  for (let i = 0; i < n; i++) {
    const d0 = -0.3 + i * step, d1 = Math.min(dEnd, d0 + step);
    const t0 = d0 < open1 ? U.yP : ceil(d0), t1 = d1 <= open1 ? U.yP : ceil(d1);
    const b0 = Math.max(Math.min(stairY(d0), escY(d0)) - 1.0, deepCeil), b1 = Math.max(Math.min(stairY(d1), escY(d1)) - 1.0, deepCeil);
    for (const v of [R.v0, R.v1]) {
      const inward = Math.sign(R.v0 + R.v1) * (v === R.v0 ? 1 : -1);
      if (t0 > b0 + 0.01 || t1 > b1 + 0.01) B.wall.quad(W(d0, v, b0), W(d1, v, b1), W(d1, v, Math.max(t1, b1)), W(d0, v, Math.max(t0, b0)), [0.95, 0.95, 0.95], scale(F.R, inward), 0, [[d0 / 2.4, b0 / 2.4], [d1 / 2.4, b1 / 2.4], [d1 / 2.4, t1 / 2.4], [d0 / 2.4, t0 / 2.4]]);
    }
    if (d0 >= open1 - 1e-6 && t0 > deepCeil + 0.01) B.ceil.quad(W(d0, R.v0, t0), W(d0, R.v1, t0), W(d1, R.v1, t1), W(d1, R.v0, t1), [1, 1, 1], [0, -1, 0], 0, [[0, d0 / 2.4], [2, d0 / 2.4], [2, d1 / 2.4], [0, d1 / 2.4]]);
    if (d0 >= open1 - 1e-6 && i % 2 === 0 && t0 > deepCeil + 0.4) B.misc.quad(W(d0 + 0.2, (R.v0 + R.v1) / 2 - 0.1, t0 - 0.02), W(d0 + 0.2, (R.v0 + R.v1) / 2 + 0.1, t0 - 0.02), W(d0 + 0.8, (R.v0 + R.v1) / 2 + 0.1, t1 - 0.02), W(d0 + 0.8, (R.v0 + R.v1) / 2 - 0.1, t1 - 0.02), C_LIGHT, [0, -1, 0], 6);
  }
  // 开孔端：顶端立面（上层楼板 → 深层吊顶）、开孔尾端（上层楼板下沿至斜井顶）
  B.wall.quad(W(-0.3, R.v0, deepCeil), W(-0.3, R.v1, deepCeil), W(-0.3, R.v1, U.yP), W(-0.3, R.v0, U.yP), [0.9, 0.9, 0.9], scale(F.F, k), 0);
  B.wall.quad(W(open1, R.v0, ceil(open1)), W(open1, R.v1, ceil(open1)), W(open1, R.v1, U.yP), W(open1, R.v0, U.yP), [0.9, 0.9, 0.9], scale(F.F, -k), 0);
  // 楼扶梯之间的隔墙
  const vm = k * 3.1;
  for (let i = 0; i < n; i++) {
    const d0 = -0.3 + i * step, d1 = Math.min(dEnd, d0 + step);
    B.misc.quad(W(d0, vm, Math.min(stairY(d0), escY(d0)) + 1.1), W(d1, vm, Math.min(stairY(d1), escY(d1)) + 1.1), W(d1, vm, Math.max(stairY(d1), escY(d1)) - 0.4), W(d0, vm, Math.max(stairY(d0), escY(d0)) - 0.4), C_DSTEEL, scale(F.R, 1));
    B.misc.quad(W(d0, vm, Math.min(stairY(d0), escY(d0)) + 1.1), W(d1, vm, Math.min(stairY(d1), escY(d1)) + 1.1), W(d1, vm, Math.max(stairY(d1), escY(d1)) - 0.4), W(d0, vm, Math.max(stairY(d0), escY(d0)) - 0.4), C_DSTEEL, scale(F.R, -1));
  }
}
function minDist(P, p) { let m = Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2, 0, 1); m = Math.min(m, Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1])); } return m; }

// 闸机组：gate {x,z,u,width,count}；中部为闸机，其余为栏杆；一端设客服中心，非付费区设售票机
function buildGateLine(B, F, g, conc, yC, info, lid, hanging, shafts) {
  const {u, ue, v0, v1, nG, pitch, vA, svc, vs, tvm, walls} = gateLinePlan(F, g, conc, shafts);
  const gates = [];
  // 栏杆（玻璃 + 不锈钢），留出闸机段、客服中心和实体井壁
  for (const [a, b] of subtractIntervals(v0 + 0.2, v1 - 0.2, [[vA - 0.15, vA + nG * pitch + 0.15], svc, ...walls])) {
    const pa = F.P(u, a), pb = F.P(u, b);
    B.glass.quad([pa[0], yC + 0.1, pa[1]], [pb[0], yC + 0.1, pb[1]], [pb[0], yC + 1.1, pb[1]], [pa[0], yC + 1.1, pa[1]], [1, 1, 1], [F.fx, 0, F.fz]);
    B.misc.beam([pa[0], yC + 1.12, pa[1]], [pb[0], yC + 1.12, pb[1]], 0.05, 0.05, C_STEEL);
    for (let v = a; v <= b + 0.01; v += 1.5) { const p = F.P(u, Math.min(v, b)); B.misc.beam([p[0], yC, p[1]], [p[0], yC + 1.12, p[1]], 0.05, 0.05, C_STEEL); }
  }
  // 闸机机柜（nG+1 个）
  for (let k = 0; k <= nG; k++) {
    const v = vA + k * pitch;
    fbox(B.misc, F, u - 0.75, u + 0.75, v - 0.11, v + 0.11, yC, yC + 0.95, col('#c9cdd1'));
    fbox(B.misc, F, u - 0.77, u + 0.77, v - 0.12, v + 0.12, yC + 0.95, yC + 1.0, C_DSTEEL);
    for (const e of [-1, 1]) {
      fbox(B.misc, F, u + e * 0.6 - 0.08, u + e * 0.6 + 0.08, v - 0.08, v + 0.08, yC + 1.0, yC + 1.02, col('#1d3a5a'), 1);   // 刷卡区
      fbox(B.misc, F, u + e * 0.77, u + e * 0.775, v - 0.08, v + 0.08, yC + 0.75, yC + 0.9, k % 3 === 2 ? C_RED : C_GREEN, 1);   // 通行指示
    }
  }
  for (let k = 0; k < nG; k++) gates.push({ u, v: vA + (k + 0.5) * pitch, F, y: yC, idx: info.gates.length + k, open: 0, target: 0, lid });
  info.gates.push(...gates);
  // 客服中心（跨付费区/非付费区）
  fbox(B.misc, F, u - 2.4, u + 2.4, svc[0], svc[1], yC, yC + 1.05, col('#e7e3da'));
  fbox(B.misc, F, u - 2.45, u + 2.45, svc[0] - 0.05, svc[1], yC + 1.05, yC + 1.1, C_WOOD);
  fbox(B.glass, F, u - 2.4, u + 2.4, svc[0], svc[0] + 0.04, yC + 1.1, yC + 2.4, [1, 1, 1]);
  fbox(B.misc, F, u - 2.4, u + 2.4, svc[0] - 0.02, svc[1], yC + 2.4, yC + 2.85, col('#e7e3da'));
  const uvS = hanging('svc', [{ text: '客服中心', sub: 'Service Center' }], '#1e88e5', 512);
  // 客服中心标识：两面各朝外（t 取 −e·R 时 u 轴指向观看者右手，文字正读）
  for (const e of [-1, 1]) { const o = F.W(u + e * 2.47, (svc[0] + svc[1]) / 2, yC + 2.62); const t = scale(F.R, -e), n = scale(F.F, e); const P = (a, b) => [o[0] + t[0] * a, o[1] + b, o[2] + t[2] * a]; B.sign.quad(P(-1.6, -0.18), P(1.6, -0.18), P(1.6, 0.18), P(-1.6, 0.18), [1, 1, 1], n, 1, [[uvS[0], uvS[1]], [uvS[2], uvS[1]], [uvS[2], uvS[3]], [uvS[0], uvS[3]]]); }
  // 售票机（非付费区侧墙前）
  for (let k = 0; tvm != null && k < 4; k++) {
    const uu = u + ue * (tvm + k * 1.2), v = v0 + 0.5;
    fbox(B.misc, F, uu - .45, uu + .45, v - .35, v + .35, yC, yC + 1.75, col('#315576'));
    const panel = (left, right, lo, hi, color, lit = 0) => B.misc.wall(...F.P(uu + left, v + (lo < .7 ? .36 : .38)), ...F.P(uu + right, v + (lo < .7 ? .36 : .38)),
      yC + lo, yC + hi, color, [F.rx, F.rz], lit);
    panel(-.45, .45, .01, .14, C_DARK); panel(-.4, .4, .67, 1.65, C_DARK);
    panel(-.32, .19, 1.06, 1.48, col('#bce5ff'), 1); panel(.24, .34, 1.15, 1.25, C_GREEN, 1);
    panel(-.27, .27, .79, .87, C_STEEL);
    fbox(B.misc, F, uu - .45, uu + .45, v - .35, v + .4, yC + 1.75, yC + 1.94, col('#e6edf2'), 1);
  }
  // 安检（非付费区，靠通道一侧）
  const us = u + ue * 9;
  fbox(B.misc, F, us - 1.2, us + 1.2, vs - 0.45, vs + 0.45, yC, yC + 0.75, col('#3d4a57'));
  fbox(B.misc, F, us - 0.55, us + 0.55, vs - 0.47, vs + 0.47, yC + 0.3, yC + 1.25, col('#56636f'));
  fbox(B.misc, F, us - 0.5, us + 0.5, vs - 0.48, vs + 0.48, yC + 0.32, yC + 0.75, C_BLACK);
  for (const e of [-1, 1]) fbox(B.misc, F, us + ue * 2.2 - 0.06, us + ue * 2.2 + 0.06, vs + e * 0.5 - 0.05, vs + e * 0.5 + 0.05, yC, yC + 2.1, col('#b9c0c6'));
  fbox(B.misc, F, us + ue * 2.2 - 0.06, us + ue * 2.2 + 0.06, vs - 0.55, vs + 0.55, yC + 2.1, yC + 2.25, col('#b9c0c6'));
}

// ---------------- 出入口（亭内楼梯斜井 + 通道） ----------------
// 站厅能看见斜井外侧，不能只贴朝里的单面墙。窗台随梯面升高，背后确实是
// 站厅的区段才开玻璃窗；出站厅后的部分仍是封闭隧道，不能从窗中看到虚空。
function entranceFlank(B, F, halls, pr, sd, a, b, ta, tb) {
  const wall = sd * ENT.w, outer = sd * ENT.shell, mid = (wall + outer) / 2;
  const face = (v, y0, y1, z0, z1, sign) => {
    B.wall.quad(F.W(a, v, y0), F.W(b, v, y1), F.W(b, v, z1), F.W(a, v, z0),
      [0.95, 0.95, 0.95], scale(F.R, sign), 0, [[a / 2.4, y0 / 2.4], [b / 2.4, y1 / 2.4], [b / 2.4, z1 / 2.4], [a / 2.4, z0 / 2.4]]);
  };
  const ceiling = halls[0].y1, head = ceiling - .58;
  const sill = u => Math.max(CONC_Y + .62, (sd > 0 ? pr.escY(u) : pr.stairY(u)) + .32);
  const sa = sill(a), sb = sill(b);
  const glass = Math.max(sa, sb) < head - .3 && halls.some(h => [a,b].every(u => pip(h.poly, ...F.P(u, outer))));
  if (glass) {
    face(wall, CONC_Y, CONC_Y, sa, sb, -sd);
    face(outer, CONC_Y, CONC_Y, sa, sb, sd);
    B.glass.quad(F.W(a, mid, sa), F.W(b, mid, sb), F.W(b, mid, head), F.W(a, mid, head), [1, 1, 1], scale(F.R, sd));
    for (const [y0, y1] of [[sa, sb], [head, head]]) B.misc.beam(F.W(a, mid, y0), F.W(b, mid, y1), .28, .06, C_DSTEEL);
    for (const [u, y] of [[a, sa], [b, sb]]) fbox(B.misc, F, u - .024, u + .024, wall - sd * .01, outer + sd * .01, y, head, C_DSTEEL);
  }
  const base = glass ? head : CONC_Y;
  face(wall, base, base, ta, tb, -sd);
  face(outer, base, base, ceiling, ceiling, sd);
}

// part: 'upper'（亭内开口段，常驻）| 'lower'（斜井以下，随车站流式）| 'all'
export function buildEntranceStair(B, e, part = 'all', opt = {}) {
  const fx = Math.sin(e.h), fz = Math.cos(e.h), rx = -fz, rz = fx;
  const W = (a, b, y) => [e.x + fx * a + rx * b, y, e.z + fz * a + rz * b];
  const pr = entranceProfile(), w = ENT.w;
  const up = part !== 'lower', lo = part !== 'upper';
  const aCut = KIOSK.f0;   // 开口终点（亭后墙）
  // 楼梯：自顶 a=3.5 起
  const steps = []; { let a = KIOSK.f1, y = pr.top; for (let i = 0; i < pr.N; i++) { if (i === pr.n1) { steps.push({ land: true, a, y }); a -= ENT.landL; } steps.push({ a, y }); a -= ENT.go; y -= pr.rise; } steps.push({ a, y, end: true }); }
  const fwd = [fx, 0, fz], bk = [-fx, 0, -fz];
  for (let i = 0; i + 1 < steps.length; i++) {
    const s = steps[i], n = steps[i + 1];
    const mid = (s.a + n.a) / 2, isUp = mid > aCut; if ((isUp && !up) || (!isUp && !lo)) continue;
    if (s.land) { B.floor.quad(W(s.a, ENT.stB0, s.y), W(s.a, ENT.stB1, s.y), W(s.a - ENT.landL, ENT.stB1, s.y), W(s.a - ENT.landL, ENT.stB0, s.y), [1, 1, 1], UP, 0, [[0, 0], [1, 0], [1, 0.8], [0, 0.8]]); continue; }
    const y1 = s.y - pr.rise;
    B.misc.quad(W(s.a, ENT.stB0, s.y), W(s.a, ENT.stB1, s.y), W(s.a, ENT.stB1, s.y - .023), W(s.a, ENT.stB0, s.y - .023), C_YEL, bk);
    B.misc.quad(W(s.a, ENT.stB0, s.y - .023), W(s.a, ENT.stB1, s.y - .023), W(s.a, ENT.stB1, y1), W(s.a, ENT.stB0, y1), C_FLOOR2, bk);
    B.floor.quad(W(s.a, ENT.stB0, y1), W(s.a, ENT.stB1, y1), W(s.a - ENT.go, ENT.stB1, y1), W(s.a - ENT.go, ENT.stB0, y1), [1, 1, 1], UP, 0, [[0, 0], [1, 0], [1, 0.125], [0, 0.125]]);
    B.misc.quad(W(s.a, ENT.stB0, s.y + .002), W(s.a, ENT.stB1, s.y + .002), W(s.a + .05, ENT.stB1, s.y + .002), W(s.a + .05, ENT.stB0, s.y + .002), C_YEL, UP);
  }
  // 扶梯（上行）
  const E = pr.esc, ep = [[E.a0, pr.top], [E.a1, pr.top], [E.a2, CONC_Y], [E.a3, CONC_Y]];
  let acc = 0; const eb0 = ENT.escB0 + 0.08, eb1 = ENT.escB1 - 0.08;
  for (let i = 0; i + 1 < ep.length; i++) {
    let [a0, y0] = ep[i], [a1, y1] = ep[i + 1];
    const L = Math.hypot(a1 - a0, y1 - y0);
    // 按开口切分
    const parts = [];
    if (a0 > aCut && a1 < aCut) { const t = (a0 - aCut) / (a0 - a1), ym = y0 + (y1 - y0) * t; parts.push([a0, y0, aCut, ym, true, 0, t]); parts.push([aCut, ym, a1, y1, false, t, 1]); } else parts.push([a0, y0, a1, y1, (a0 + a1) / 2 > aCut, 0, 1]);
    for (const [pa, ya, pb, yb, isUp, t0, t1] of parts) {
      if ((isUp && !up) || (!isUp && !lo)) continue;
      const va = (acc + L * t0) / 1.6, vb = (acc + L * t1) / 1.6;
      B.stepsUp.quad(W(pa, eb0, ya + 0.01), W(pa, eb1, ya + 0.01), W(pb, eb1, yb + 0.01), W(pb, eb0, yb + 0.01), [1, 1, 1], UP, 0, [[0, va], [1, va], [1, vb], [0, vb]]);
      for (const [lo, hi] of [[ENT.escB0, eb0], [eb1, w]]) {
        B.misc.quad(W(pa, lo, ya), W(pa, hi, ya), W(pb, hi, yb), W(pb, lo, yb), C_STEEL, UP);
      }
      for (const [b, sd] of [[ENT.escB0, -1], [ENT.escB1, 1]]) {
        const rv = [rx * sd, 0, rz * sd];
        B.misc.quad(W(pa, b, ya), W(pb, b, yb), W(pb, b, yb + 0.12), W(pa, b, ya + 0.12), C_STEEL, scale(rv, -1));
        B.glass.quad(W(pa, b, ya + 0.12), W(pb, b, yb + 0.12), W(pb, b, yb + 1.0), W(pa, b, ya + 1.0), [1, 1, 1], rv);
        B.misc.beam(W(pa, b, ya + 1.02), W(pb, b, yb + 1.02), 0.08, 0.05, C_RUBBER);
      }
    }
    acc += L;
  }
  // 楼梯与扶梯之间的隔板（b∈[stB1, escB0]）：盖住两者之间的缝（否则从亭内能看穿到地下 / 天空）
  {
    const n2 = 40, aTop = KIOSK.f1, aBot = pr.aB;
    for (let k = 0; k < n2; k++) {
      const a0 = aTop - (aTop - aBot) * k / n2, a1 = aTop - (aTop - aBot) * (k + 1) / n2, mid = (a0 + a1) / 2, isUp = mid > aCut; if ((isUp && !up) || (!isUp && !lo)) continue;
      const y0 = Math.max(pr.stairY(a0), pr.escY(a0)) + 0.12, y1 = Math.max(pr.stairY(a1), pr.escY(a1)) + 0.12, f0 = Math.min(pr.stairY(a0), pr.escY(a0)) - 0.5, f1 = Math.min(pr.stairY(a1), pr.escY(a1)) - 0.5;
      B.misc.quad(W(a0, ENT.stB1, y0), W(a0, ENT.escB0, y0), W(a1, ENT.escB0, y1), W(a1, ENT.stB1, y1), C_DSTEEL, UP);
      for (const [b, sd] of [[ENT.stB1, -1], [ENT.escB0, 1]]) B.misc.quad(W(a0, b, f0), W(a1, b, f1), W(a1, b, y1), W(a0, b, y0), C_DSTEEL, [rx * sd, 0, rz * sd]);
    }
  }
  // 楼梯扶手（两侧）
  for (let i = 0; i + 1 < steps.length; i++) {
    const s = steps[i], n = steps[i + 1]; const mid = (s.a + n.a) / 2, isUp = mid > aCut; if ((isUp && !up) || (!isUp && !lo)) continue;
    const ya = (s.land ? s.y : s.y) + 0.9, yb = (s.land ? s.y : n.y) + 0.9;
    for (const b of [ENT.stB0 + 0.06]) B.misc.beam(W(s.a, b, ya), W(n.a, b, yb), 0.05, 0.05, C_STEEL);
    // 缝边压条从楼梯外缘接至井壁，不能从踏步两侧看穿地下。
    B.misc.quad(W(s.a, -w, s.y + .05), W(n.a, -w, n.y + .05), W(n.a, ENT.stB0, n.y + .05), W(s.a, ENT.stB0, s.y + .05), C_DSTEEL, UP);
  }
  // 中间隔板（楼梯 / 扶梯之间）
  // 侧墙 / 顶
  const amin = lo ? pr.aB : aCut, amax = up ? KIOSK.f1 : aCut;
  const n = Math.ceil((amax - amin) / 1.0);
  for (let k = 0; k < n; k++) {
    const a0 = amax - (amax - amin) * k / n, a1 = amax - (amax - amin) * (k + 1) / n;
    const open0 = a0 > aCut + 1e-6, open1 = a1 > aCut - 1e-6;
    const fl0 = Math.min(pr.stairY(a0), pr.escY(a0)) - 0.6, fl1 = Math.min(pr.stairY(a1), pr.escY(a1)) - 0.6;
    const t0 = open0 && open1 ? 0.25 : pr.ceilY(a0), t1 = open0 && open1 ? 0.25 : pr.ceilY(a1);
    for (const sd of [-1, 1]) {
      if (opt.halls?.length && !up) {
        entranceFlank(B, opt.F, opt.halls, pr, sd, a0, a1, t0, t1);
        continue;
      }
      const b = sd * w, inward = [-rx * sd, 0, -rz * sd];
      B.wall.quad(W(a0, b, fl0), W(a1, b, fl1), W(a1, b, t1), W(a0, b, t0), [0.95, 0.95, 0.95], inward, 0, [[a0 / 2.4, fl0 / 2.4], [a1 / 2.4, fl1 / 2.4], [a1 / 2.4, t1 / 2.4], [a0 / 2.4, t0 / 2.4]]);
    }
    if (!(open0 && open1)) {
      B.ceil.quad(W(a0, -w, t0), W(a0, w, t0), W(a1, w, t1), W(a1, -w, t1), [1, 1, 1], [0, -1, 0], 0, [[0, a0 / 2.4], [w / 1.2, a0 / 2.4], [w / 1.2, a1 / 2.4], [0, a1 / 2.4]]);
      if (k % 3 === 0) B.misc.quad(W(a0, -.1, t0 - .025), W(a0, .1, t0 - .025), W(a1, .1, t1 - .025), W(a1, -.1, t1 - .025), C_LIGHT, [0, -1, 0], 6);
    }
  }
  if (up) {
    // 开口后端面（亭后墙下，至斜井顶）
    const yC0 = pr.ceilY(aCut);
    B.wall.quad(W(aCut, -w, yC0), W(aCut, w, yC0), W(aCut, w, 0.25), W(aCut, -w, 0.25), [0.9, 0.9, 0.9], fwd, 0, [[0, 0], [1, 0], [1, 0.3], [0, 0.3]]);
    // 开口前端面（楼梯顶下方，遮住楼梯底面）
    B.wall.quad(W(KIOSK.f1, -w, 0.25), W(KIOSK.f1, w, 0.25), W(KIOSK.f1, w, -1.2), W(KIOSK.f1, -w, -1.2), [0.9, 0.9, 0.9], bk);
    // 开口压边（不锈钢）
    for (const sd of [-1, 1]) B.misc.beam(W(KIOSK.f1, sd * w, 0.26), W(aCut, sd * w, 0.26), 0.1, 0.02, C_STEEL);
  }
  if (up && opt.closed) {
    // 暂停使用：楼梯口黄黑围栏 + 告示
    for (const y of [0.55, 1.0]) B.misc.beam(W(KIOSK.f1 + 0.05, -w + 0.05, 0.25 + y), W(KIOSK.f1 + 0.05, w - 0.05, 0.25 + y), 0.06, 0.08, col('#e2b21a'));
    for (const b of [-w + 0.1, -0.7, 0.7, w - 0.1]) B.misc.beam(W(KIOSK.f1 + 0.05, b, 0.25), W(KIOSK.f1 + 0.05, b, 1.35), 0.06, 0.06, C_DARK);
    B.misc.quad(W(KIOSK.f1 + 0.1, -0.6, 0.55), W(KIOSK.f1 + 0.1, 0.6, 0.55), W(KIOSK.f1 + 0.1, 0.6, 1.0), W(KIOSK.f1 + 0.1, -0.6, 1.0), C_RED, fwd, 1);
  }
  if (lo) {
    if (opt.halls?.length) {
      const F = opt.F, top = opt.halls[0].y1;
      // 顶板与斜井相交的两端收口。站厅天花高于斜井口，补上门楣及底部灯带。
      fbox(B.misc, F, pr.aB - .01, pr.aB + .06, -ENT.shell, ENT.shell, pr.ceilY(pr.aB) - .04, top, C_DSTEEL);
      fbox(B.misc, F, pr.aB - .02, pr.aB + .12, -w + .1, w - .1, pr.ceilY(pr.aB) - .055, pr.ceilY(pr.aB) - .04, C_LIGHT, 6);
      fbox(B.wall, F, aCut, aCut + .2, -ENT.shell, ENT.shell, CONC_Y, top, [1,1,1], 0, 12, 2.4);
      for (const sd of [-1, 1]) {
        fbox(B.misc, F, pr.aB, aCut, sd * ENT.shell, sd * (ENT.shell + .02), CONC_Y, CONC_Y + .12, C_DSTEEL);
        fbox(B.misc, F, pr.aB, aCut, sd * ENT.shell, sd * (ENT.shell + .02), top - .32, top, C_DSTEEL);
      }
    }
    // 扶梯末端 → 斜井口之间的地坪（扶梯一侧）
    B.floor.quad(W(pr.esc.a3 + 0.4, ENT.stB1, CONC_Y + 0.002), W(pr.esc.a3 + 0.4, w, CONC_Y + 0.002), W(pr.aB - 0.1, w, CONC_Y + 0.002), W(pr.aB - 0.1, ENT.stB1, CONC_Y + 0.002), [1, 1, 1], UP, 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    // 斜井底部：与通道衔接的门框（通道半宽 CORR_W 大于斜井半宽时补墙）
    for (const sd of [-1, 1]) { const a = W(pr.aB, sd * w, 0), b = W(pr.aB, sd * (CORR_W + 0.02), 0); B.wall.wall(a[0], a[2], b[0], b[2], CONC_Y, CONC_Y + CORR_H, [0.95, 0.95, 0.95], [-fx, -fz], 0, 2.4); }
  }
  return pr;
}
// 出入口在亭外的“盖板”：深处封堵（远处看下去不透空），近处由着色器丢弃
export function entrancePlug(mb, e) {
  const fx = Math.sin(e.h), fz = Math.cos(e.h), rx = -fz, rz = fx, pr = entranceProfile();
  const W = (a, b, y) => [e.x + fx * a + rx * b, y, e.z + fz * a + rz * b];
  const a = KIOSK.f0 - 0.3, y0 = Math.min(pr.stairY(a), pr.escY(a)) - 0.3, y1 = pr.ceilY(a);
  mb.quad(W(a, -ENT.w, y0), W(a, ENT.w, y0), W(a, ENT.w, y1), W(a, -ENT.w, y1), [0.05, 0.05, 0.06], [fx, 0, fz]);
}
function buildEntrance(B, E, e, concFps, hanging, M, st, shaft) {
  const halls = concFps.filter(f => f.lid != null && polyOverlap(f.poly, shaft.keepClear));
  buildEntranceStair(B, e, 'lower', { F: shaft.F, halls });
  // 通道：起点 = 斜井底（亭局部 a=aB），沿 passage 折线，末端伸入站厅 1.3 m
  const P = E.passage.map(p => [p.x, p.z]);
  if (P.length >= 2) {
    const yC = CONC_Y;
    for (let i = 0; i + 1 < P.length; i++) {
      const last = i + 2 === P.length;
      const poly = corridorRect(P[i], P[i + 1], CORR_W, i === 0 ? 0 : CORR_W, last ? 1.3 : CORR_W);
      // 非末段通道若与站厅矩形重叠（贴着车站侧墙走），裁掉重叠部分：站厅墙保持完整，只在末段接入处开洞（与 walk.js 一致）
      let cp = poly;
      if (!last) for (const f of concFps) {
        if (f.corridor || f.noFloor || !polyOverlap(f.poly, cp) || !cp.some(q => pip(f.poly, q[0], q[1]))) continue;
        // 选中线中点所在的站厅外侧半平面，保留外侧部分（单个凸多边形）
        const m = [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2], H = f.poly; let A2 = 0; for (let k = 0; k < H.length; k++) { const p = H[k], q = H[(k + 1) % H.length]; A2 += p[0] * q[1] - q[0] * p[1]; } const sg = A2 > 0 ? 1 : -1;
        let best = null, bd = -Infinity;
        for (let k = 0; k < H.length; k++) { const a = H[k], b = H[(k + 1) % H.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); const nx = (b[1] - a[1]) * sg / L, nz = -(b[0] - a[0]) * sg / L, d = nx * (m[0] - a[0]) + nz * (m[1] - a[1]); if (d > bd) { bd = d; best = { nx, nz, c: -(nx * a[0] + nz * a[1]) }; } }
        if (best && bd > 0) { const q = clipHalf(cp, best.nx, best.nz, best.c); if (q.length >= 3) cp = q; }
      }
      concFps.push({ poly: cp, mouth: last, route: E.joins.lineId, exit: E.label, y0: yC, y1: yC + CORR_H, light: true, walls: cp === poly ? [true, true, true, i !== 0] : cp.map((a, k) => { if (i !== 0) return true; const b = cp[(k + 1) % cp.length], dx = P[1][0] - P[0][0], dz = P[1][1] - P[0][1], L = Math.hypot(dx, dz) || 1, pa = ((a[0] - P[0][0]) * dx + (a[1] - P[0][1]) * dz) / L, pb = ((b[0] - P[0][0]) * dx + (b[1] - P[0][1]) * dz) / L; return !(Math.abs(pa) < 0.01 && Math.abs(pb) < 0.01); }), corridor: true });
    }

  }
}

// ---------------- 高架站（站台层细节 + 桥下站厅） ----------------
export function buildElevatedStation(LA, st) { return runSteps(buildElevatedStationSteps(LA, st)); }
export function* buildElevatedStationSteps(LA, st, opt = {}) {
  const M = LA.M, S = M.stations[st.id], lid = st.lines[0], LL = LA.lines.get(lid), q = LL.stations.find(t => t.id === st.id);
  const B = { floor: new MB(2048), wall: new MB(1024), ceil: new MB(1024), misc: new MB(4096), glass: new MB(1024), sign: new MB(512), stepsUp: new MB(256), stepsDown: new MB(256), tact: new MB(256), conc: new MB(256) };
  const atlas = opt.atlas ?? new SignAtlas(2048, 512);
  const box = st.boxes[0], F = frameOf(box.cx, box.cz, box.h), rail = q.rail, yP = rail + PLAT.floor, yC = box.levels.concourse;
  const lcHex = M.lines.find(l => l.id === lid).color, lc = col(lcHex);
  const info = { atlas, pis: [], psd: [], gates: [], escalators: [], station: st.id, kind: 'elevated', bounds: [], posters: posterSet(atlas, S), adPanels: [] };
  const I = prepareStation(B, info, S, LA);
  const nameUV = atlas.add(1024, 160, (g, w, h) => drawNamePlate(g, w, h, S.name, pinyin(S.name), lcHex));
  const numUV = {}; const atlasNum = (n) => numUV[n] || (numUV[n] = atlas.add(56, 36, (g, w, h) => { g.fillStyle = '#1b1f23'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = `700 ${h * 0.7}px ${FONT_NUM}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), w / 2, h / 2 + 1); }));
  const cache = new Map(); const hanging = (key, items, color, w = 768) => { if (!cache.has(key)) cache.set(key, atlas.add(w, 96, (g, W, H) => drawHanging(g, W, H, items, color))); return cache.get(key); };
  ['+', '-'].forEach((tr, ti) => {
    const P = LA.platformOf(lid, st.id, tr), sd = P.side, plat = st.platforms.find(p => p.track === tr);
    const r = buildPSD(B, P, yP, false, 12 + ti, atlasNum, LL, platformSign(LA, P, hanging), I.walk);
    info.psd.push({ lineId: lid, track: tr, leaves: r.leaves, H: r.H, lamp: 12 + ti });
    const vIn = Math.min(Math.abs(plat.v0), Math.abs(plat.v1)) * Math.sign(plat.v0 + plat.v1), vOut = Math.max(Math.abs(plat.v0), Math.abs(plat.v1)) * Math.sign(plat.v0 + plat.v1);
    const s2 = Math.sign(vIn);
    // 安全线
    B.tact.floor(rectPoly(F, -60, 60, s2 > 0 ? vIn + 0.25 : vIn - 0.65, s2 > 0 ? vIn + 0.65 : vIn - 0.25), yP + 0.004, [1, 1, 1], true, 0, 0.4);
    // 站台花岗岩铺装（覆盖地面瓦片的素色站台板；开孔处留空）
    for (const pq of polyMinusMany(rectPoly(F, -60, 60, Math.min(vIn, vOut), Math.max(vIn, vOut)), plat.openings.map(o => rectPoly(F, o.u0, o.u1, o.v0, o.v1)))) B.floor.floor(pq, yP + 0.002, [1, 1, 1], true, 0, 2.4);
    // 站名牌（雨棚柱间，面向股道）+ PIS + 方向吊牌
    for (const u of [-45, -15, 15, 45]) {
      const c = F.W(u, s2 * 10.9, yP + 2.2);
      const n = scale(F.R, -s2), t = cross(UP, n);
      B.misc.obox(c, F.F, UP, F.R, 1.25, 0.32, 0.04, C_DSTEEL);
      const o = add(c, scale(n, 0.045)), P2 = (a, b) => [o[0] + t[0] * a, o[1] + b, o[2] + t[2] * a];
      B.sign.quad(P2(-1.2, -0.28), P2(1.2, -0.28), P2(1.2, 0.28), P2(-1.2, 0.28), [1, 1, 1], n, 0.4, [[nameUV[0], nameUV[1]], [nameUV[2], nameUV[1]], [nameUV[2], nameUV[3]], [nameUV[0], nameUV[3]]]);
      for (const e of [-1, 1]) B.misc.beam(F.W(u + e * 1.2, s2 * 10.95, yP), F.W(u + e * 1.2, s2 * 10.95, yP + 2.55), 0.06, 0.06, C_DSTEEL);
    }
    const pis = { lineId: lid, track: tr, quads: new MB(64) }; info.pis.push(pis);
    for (const u of [-30, 0, 30]) {
      const c = F.W(u, s2 * 7.5, yP + 3.4);
      B.misc.obox(c, F.F, UP, F.R, 0.82, 0.27, 0.07, C_BLACK);
      B.misc.beam(F.W(u, s2 * 7.5, yP + 3.65), F.W(u, s2 * 7.5, rail + 6.4), 0.05, 0.05, C_DSTEEL);
      const o = F.W(u, s2 * 7.5 - s2 * 0.075, yP + 3.4), t = scale(F.F, -s2), n = scale(F.R, -s2);   // t = 观看者右手方向
      const P2 = (a, b) => [o[0] + t[0] * a, o[1] + b, o[2] + t[2] * a];
      pis.quads.quad(P2(-0.78, -0.24), P2(0.78, -0.24), P2(0.78, 0.24), P2(-0.78, 0.24), [1, 1, 1], n, 7, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    // 雨棚下灯带
    for (let u = -57.6; u <= 57.6; u += 2.4) B.misc.floor(rectPoly(F, u - 1.0, u + 1.0, s2 * 7.5 - 0.06, s2 * 7.5 + 0.06), rail + 6.38, C_LIGHT, false, 6);
    // 座椅
    for (const u of [-37, -7, 23]) { fbox(B.misc, F, u, u + 3.5, s2 * 10.0 - 0.22, s2 * 10.0 + 0.22, yP + 0.42, yP + 0.47, C_STEEL); }
    // 开孔栏杆
    for (const o of plat.openings) if (!o.lift) railingAround(B, rectPoly(F, o.u0, o.u1, o.v0, o.v1), yP, new Set([o.u0 < 0 ? 1 : 3]));
  });
  yield;
  // 雨棚底面吊顶（略自发光，避免背光面发黑）
  B.misc.floor(rectPoly(F, -62, 62, -12.9, 12.9), rail + 6.395, col('#d9dde1'), false, 9);
  yield;
  // 竖向交通
  for (const v of st.vertical) {
    if (v.type === 'stairs') buildStairs(B, v.from.y > v.to.y ? v.from : v.to, v.from.y > v.to.y ? v.to : v.from, v.width, false);
    else if (v.type === 'escalator') info.escalators.push(buildEscalator(B, v.from, v.to, 1.0, v.dir));
    else if (v.type === 'elevator') { buildLiftShaft(B, v, atlas, liftToward(LA, st.id, v)); liftBoards(B, info, I, v); }
  }
  yield;
  // 桥下站厅：u ±40，v ±12，地坪 yC，顶 = 站台层梁底
  const cc = st.concourses[0], yTop = rail - 2.0;
  const room = rectPoly(F, cc.u0, cc.u1, cc.v0, cc.v1);
  const holesC = st.platforms.flatMap(p => p.openings.map(o => rectPoly(F, o.u0, o.u1, o.v0, o.v1)));
  for (const p of polyMinusMany(room, [])) { B.floor.floor(p, yC, [1, 1, 1], true, 0, 2.4); B.conc.floor(p, yC - 0.6, [0.8, 0.8, 0.8], false, 0, 4.8); }
  for (const p of polyMinusMany(room, holesC)) B.ceil.floor(p, yTop - 0.4, I.roof || [1, 1, 1], false, 0, 2.4);
  for (const h of holesC) shaftWalls(B, h, yTop - 0.4, yP - 1.28);
  // 楼板边与玻璃幕墙
  // 楼梯塔与站厅相接处：玻璃幕墙按塔宽断开（塔的内侧墙带门洞，作为站厅的这段外墙）
  const towers = st.entrances.map((E, i) => E.kind === 'tower' ? { E, e: S.entrances[i], T: towerPlan(E, S.entrances[i], S) } : null).filter(Boolean);
  const wallGaps = (a, b) => { const out = []; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (const t of towers) { for (const sd of [-1, 1]) { const q = t.T.F.P(TOWER.a1 - 0.6, sd * TOWER.hb); const d = ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / L, off = Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / L; if (off < 1.5) out.push(d); } } if (out.length < 2) return []; return [[Math.min(...out), Math.max(...out)]]; };
  for (let k = 0; k < 4; k++) {
    const a = room[k], b = room[(k + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
    for (const [t0, t1] of subtractIntervals(0, L, wallGaps(a, b))) { const A = [a[0] + (b[0] - a[0]) * t0 / L, a[1] + (b[1] - a[1]) * t0 / L], Bq = [a[0] + (b[0] - a[0]) * t1 / L, a[1] + (b[1] - a[1]) * t1 / L]; B.glass.quad([A[0], yC, A[1]], [Bq[0], yC, Bq[1]], [Bq[0], yTop - 0.4, Bq[1]], [A[0], yTop - 0.4, A[1]], [1, 1, 1], [nx, 0, nz]); }
    B.conc.wall(a[0], a[1], b[0], b[1], yC - 0.6, yC, C_CONC, [-nx, -nz], 0, 4.8);
    const n = Math.ceil(L / 4); for (let i = 0; i <= n; i++) { const t = i / n; B.misc.beam([a[0] + (b[0] - a[0]) * t, yC, a[1] + (b[1] - a[1]) * t], [a[0] + (b[0] - a[0]) * t, yTop - 0.4, a[1] + (b[1] - a[1]) * t], 0.08, 0.12, C_DSTEEL); }
  }
  yield;
  for (const g of st.gates) buildGateLine(B, F, g, { v0: cc.v0, v1: cc.v1 }, yC, info, lid, hanging);
  yield;
  for (const t of towers) buildTowerInterior(B, t.T, F, cc);
  buildHallSigns(B, st, info, () => lcHex, yTop - .4, towers);
  yield;
  // 高架站厅两边幕墙：与楼梯塔错开，展板只占中央两根窗框之间。
  for (const sd of [-1, 1]) {
    const [x, z] = F.P(0, sd * (cc.v1 - .09));
    hallGallery(B, info, I, frameOf(x, z, F.h + sd * Math.PI / 2), yC, lid, nameUV);
    const gaps = wallGaps(F.P(cc.u0, sd * cc.v1), F.P(cc.u1, sd * cc.v1)).map(([p,q])=>[p+cc.u0,q+cc.u0]);
    skyPoster(B, info, I, F, yC, lid, cc, sd, gaps);
  }
  if (I.kind === 'air') {
    // 航站楼雨棚下的通长分色梁，与轨道平行，不穿过站台开孔。
    for (const sd of [-1, 1]) {
      for (const v of [5.3, 10.6]) {
        fbox(B.misc, F, -60, 60, sd * v - .23, sd * v + .23, rail + 6.10, rail + 6.39, I.base);
        fbox(B.misc, F, -60, 60, sd * v - .11, sd * v + .11, rail + 6.06, rail + 6.10, I.lamp, 6);
      }
    }
    for (let u = -30; u <= 30; u += 10) if (!holesC.some(h => segInConvex(F.P(u, -11), F.P(u, 11), h))) crossbeam(B, I, F, u, yTop - .4, 11);
  }
  // 站厅灯带
  for (let u = cc.u0 + 2; u < cc.u1 - 1; u += 2.4) for (const v of [-6, 0, 6]) B.misc.floor(rectPoly(F, u - 1, u + 1, v - 0.07, v + 0.07), yTop - 0.42, C_LIGHT, false, 6);
  // 等图箱、壁画等最后一批面片贴完再按新高度归一化，避免三线大站扩容时 UV 错行。
  atlas.fit(B.sign);
  I.walk = null;
  return { B, info, atlas, per: { [lid]: { F, yP, yC, rail } } };
}

// 高架站楼梯塔内部（与 walk.js towerPlan 一致）：地面门厅、两跑折返楼梯、休息平台、二层楼板与栏杆、灯具
function buildTowerInterior(B, T, Fs, cc) {
  const F = frameOf(T.F.x, T.F.z, T.F.h), y0 = T.y0, y1 = T.y1, ym = T.ym, inA = T.a0 + T.wall, inB = T.hb - T.wall;
  const W = (a, b, y) => F.W(a, b, y), Pt = (a, b, y) => { const q = F.P(a, b); return { x: q[0], y, z: q[1] }; };
  // 站厅外墙在塔坐标中的位置（塔伸入站厅时，二层楼板只铺到站厅墙为止，避免与站厅地面重叠闪烁）
  const c0 = F.P(T.a1, 0), l0 = Fs.L(c0[0], c0[1]), dWall = Math.abs(l0.v) - Math.abs(Math.sign(l0.v) > 0 ? cc.v1 : cc.v0), aCut = dWall < 0 ? T.a1 + dWall : T.a1 - T.wall;
  B.floor.floor(rectPoly(F, inA, T.a1 - T.wall, -inB, inB), y0 + 0.003, [1, 1, 1], true, 0, 2.4);
  for (const f of [T.flight1, T.flight2]) {
    const bc = (f.b0 + f.b1) / 2;
    buildStairs(B, Pt(f.top.a, bc, f.top.y), Pt(f.bot.a, bc, f.bot.y), f.b1 - f.b0, false);
  }
  fbox(B.misc, F, T.land[0], T.land[1], T.f1.b0, T.f2.b1, ym - 0.3, ym, col('#c8c5bd'));
  B.floor.floor(rectPoly(F, T.land[0], T.land[1], T.f1.b0, T.f2.b1), ym + 0.002, [1, 1, 1], true, 0, 2.4);
  // 二层楼板（L 形）
  const { towerA: la, towerB: lb, shaft: r } = LIFT;
  for (const [a0, a1, b0, b1] of [[inA, T.fa0, -inB, inB],
    [T.fa0, la - r, T.upB, inB], [la + r, aCut, T.upB, inB],
    [la - r, la + r, T.upB, lb - r], [la - r, la + r, lb + r, inB]]) {
    if (a1 - a0 < 0.05) continue;
    fbox(B.misc, F, a0, a1, b0, b1, y1 - 0.3, y1 - 0.01, col('#c8c5bd'));
    B.floor.floor(rectPoly(F, a0, a1, b0, b1), y1, [1, 1, 1], true, 0, 2.4);
  }
  // 栏杆：二层楼板临空边（楼梯井一侧）
  const rail = (a0, b0, a1, b1, y) => { const pa = W(a0, b0, 0), pb = W(a1, b1, 0); B.glass.quad([pa[0], y + 0.08, pa[2]], [pb[0], y + 0.08, pb[2]], [pb[0], y + 1.05, pb[2]], [pa[0], y + 1.05, pa[2]], [1, 1, 1], [F.fx, 0, F.fz]); B.misc.beam([pa[0], y + 1.08, pa[2]], [pb[0], y + 1.08, pb[2]], 0.05, 0.05, C_STEEL); };
  rail(T.fa0, T.upB, aCut, T.upB, y1); rail(T.fa0, -inB, T.fa0, T.f2.b0, y1);
  // 灯具（二层顶 + 一层顶）
  for (const [a, y] of [[-1.5, y1 + 3.6], [1.5, y1 + 3.6], [-4.4, y1 - 0.32], [-2, y1 - 0.32], [2.5, y1 - 0.32]]) B.misc.floor(rectPoly(F, a - 0.5, a + 0.5, 1.2, 1.4), y, C_LIGHT, false, 6);
  // 门框（地面外门 / 二层内门）
  for (const [a, b0, b1, y, h] of [[T.a0, T.doorOut[0], T.doorOut[1], y0, 2.5], [T.a1, T.doorIn[0], T.doorIn[1], y1, 2.4]]) {
    for (const b of [b0, b1]) { const p = W(a, b, y); B.misc.beam(p, [p[0], y + h, p[2]], 0.1, 0.1, C_DSTEEL); }
    const pa = W(a, b0, y + h), pb = W(a, b1, y + h); B.misc.beam(pa, pb, 0.12, 0.12, C_DSTEEL);
  }
}
