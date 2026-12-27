// 路网生成：手工骨架 + 片区填充街网 → 平面图（交点建节点）→ 清理（短边/近距/锐角/断头/平行重叠/连通）
import { SKELETON, DISTRICTS, RIVERS, LANDMARKS, PARKS, STREET_WORDS, STREET_SUFFIX, BOUNDS, RING_NAME } from './city_plan.js';
import { smoothPolyline, offsetPolyline, Water } from './city_water.js';

const HW = { highway: 16.5, expressway: 12.8, arterial: 13.5, secondary: 8.3, branch: 4.3 };   // 半宽（含非机动车道近似）
const SWD = { highway: 3, expressway: 3, arterial: 7, secondary: 6, branch: 4.5 };
const RANK = { highway: 9, expressway: 8, arterial: 6, secondary: 5, branch: 4 };
const CLOSED = (c) => c === 'expressway' || c === 'highway';

// ---------------- 水系 ----------------
export function buildWater() {
  return new Water(RIVERS.map(r => ({ id: r.id, name: r.name, half: r.half, pts: smoothPolyline(r.ctrl, 20) })));
}

// ---------------- 片区栅格 ----------------
export function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function buildRaster(water, cell = 50) {
  const { minX, minZ, maxX, maxZ } = BOUNDS;
  const W = Math.ceil((maxX - minX) / cell), H = Math.ceil((maxZ - minZ) / cell);
  const id = new Int16Array(W * H).fill(-1);
  const bb = DISTRICTS.map(d => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of d.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, x1, z0, z1]; });
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = minX + (i + 0.5) * cell, z = minZ + (j + 0.5) * cell;
    if (water.dist(x, z) < 0) { id[j * W + i] = -2; continue; }
    for (let k = 0; k < DISTRICTS.length; k++) {
      const b = bb[k]; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      if (pointInPoly(x, z, DISTRICTS[k].poly)) { id[j * W + i] = k; break; }
    }
  }
  // 旧核心内（中环高架，即原绕城高速以内）未被任何片区覆盖的空隙：按最近片区填充（多源 BFS）
  {
    const ring = SKELETON.find(r => r.name === RING_NAME).pts;
    const q = [];
    for (let k = 0; k < id.length; k++) if (id[k] >= 0) q.push(k);
    const inside = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = minX + (i + 0.5) * cell, z = minZ + (j + 0.5) * cell; if (id[j * W + i] === -1 && pointInPoly(x, z, ring)) inside[j * W + i] = 1; }
    for (let h = 0; h < q.length; h++) {
      const k = q[h], i = k % W, j = (k - i) / W;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
        const kk = jj * W + ii; if (inside[kk] && id[kk] === -1) { id[kk] = id[k]; q.push(kk); }
      }
    }
  }
  const at = (x, z) => {
    const i = Math.floor((x - minX) / cell), j = Math.floor((z - minZ) / cell);
    if (i < 0 || j < 0 || i >= W || j >= H) return -1;
    return id[j * W + i];
  };
  return { at, ch: (x, z) => { const k = at(x, z); return k === -2 ? 'W' : k < 0 ? 'X' : DISTRICTS[k].ch; }, district: (x, z) => { const k = at(x, z); return k >= 0 ? DISTRICTS[k] : null; } };
}

// ---------------- 工具 ----------------
const resample = (pts, seg) => {
  const out = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; acc += Math.hypot(b.x - a.x, b.z - a.z);
    if (acc >= seg || i === pts.length - 1) { out.push(b); acc = 0; }
  }
  // 末段过短则并入
  if (out.length > 2) { const p = out[out.length - 2], q = out[out.length - 1]; if (Math.hypot(q.x - p.x, q.z - p.z) < seg * 0.35) out.splice(out.length - 2, 1); }
  return out;
};
const smoothClosed = (ctrl, step) => {
  const n = ctrl.length, ext = [ctrl[n - 2], ctrl[n - 1], ...ctrl, ctrl[0], ctrl[1], ctrl[2]];
  const sm = smoothPolyline(ext, step);
  // 取对应 ctrl[0]..ctrl[0]（第二圈开始）一段
  const L = []; let s = 0; for (let i = 0; i < sm.length; i++) { if (i) s += Math.hypot(sm[i].x - sm[i - 1].x, sm[i].z - sm[i - 1].z); L.push(s); }
  // 粗略：按控制点索引比例截取
  const seglen = []; let tot = 0; for (let i = 0; i < ext.length - 1; i++) { const d = Math.hypot(ext[i + 1][0] - ext[i][0], ext[i + 1][1] - ext[i][1]); seglen.push(d); tot += d; }
  let a = 0; for (let i = 0; i < 2; i++) a += seglen[i];
  let b = a; for (let i = 2; i < 2 + n; i++) b += seglen[i];
  const sa = a / tot * L[L.length - 1], sb = b / tot * L[L.length - 1];
  const out = sm.filter((p, i) => L[i] >= sa - 1e-6 && L[i] < sb - step * 0.5);
  return out;
};
function segInter(ax, az, bx, bz, cx, cz, dx, dz) {
  const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz, den = rX * sZ - rZ * sX;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sZ - (cz - az) * sX) / den, u = ((cx - ax) * rZ - (cz - az) * rX) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { t, u, x: ax + rX * t, z: az + rZ * t };
}
const ptSeg = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return { d: Math.hypot(x - ax - dx * t, z - az - dz * t), t };
};
function segSegDist(a, b, c, d) {
  if (segInter(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z)) return 0;
  return Math.min(ptSeg(a.x, a.z, c.x, c.z, d.x, d.z).d, ptSeg(b.x, b.z, c.x, c.z, d.x, d.z).d, ptSeg(c.x, c.z, a.x, a.z, b.x, b.z).d, ptSeg(d.x, d.z, a.x, a.z, b.x, b.z).d);
}
class SegHash {
  constructor(cell = 150) { this.cell = cell; this.m = new Map(); }
  _k(i, j) { return i * 100003 + j; }
  add(item, ax, az, bx, bz, pad = 0) {
    const c = this.cell;
    for (let i = Math.floor((Math.min(ax, bx) - pad) / c); i <= Math.floor((Math.max(ax, bx) + pad) / c); i++)
      for (let j = Math.floor((Math.min(az, bz) - pad) / c); j <= Math.floor((Math.max(az, bz) + pad) / c); j++) {
        const k = this._k(i, j); let l = this.m.get(k); if (!l) this.m.set(k, l = []); l.push(item);
      }
  }
  query(x0, z0, x1, z1) {
    const c = this.cell, out = new Set();
    for (let i = Math.floor(Math.min(x0, x1) / c); i <= Math.floor(Math.max(x0, x1) / c); i++)
      for (let j = Math.floor(Math.min(z0, z1) / c); j <= Math.floor(Math.max(z0, z1) / c); j++) {
        const l = this.m.get(this._k(i, j)); if (l) for (const it of l) out.add(it);
      }
    return out;
  }
}

// 地标保留区（旋转矩形）
export function landmarkRects() {
  return LANDMARKS.filter(l => l.res).map(l => {
    const c = Math.cos(l.rot || 0), s = Math.sin(l.rot || 0);
    return { id: l.id, lm: l, x: l.x, z: l.z, c, s, a0: l.res[0][0], a1: l.res[0][1], b0: l.res[1][0], b1: l.res[1][1], onRoad: l.onRoad || null };
  });
}
// 世界 → 局部 (a,b)：P(a,b) = [x + c a + s b, z - s a + c b]
export const inRect = (R, x, z, pad = 0) => {
  const dx = x - R.x, dz = z - R.z, a = dx * R.c - dz * R.s, b = dx * R.s + dz * R.c;
  return a > R.a0 - pad && a < R.a1 + pad && b > R.b0 - pad && b < R.b1 + pad;
};

// ---------------- 主流程 ----------------
export function buildNetwork(rnd, water, raster) {
  const DBG = typeof process !== 'undefined' && process.env && process.env.GEN_DEBUG; let _t = Date.now(); const T = (l) => { if (DBG) { console.log('[gen]', l, Date.now() - _t, 'ms'); } _t = Date.now(); };
  const rects = landmarkRects();
  const inPark = (x, z, pad) => PARKS.some(p => Math.hypot(p.x - x, p.z - z) < p.r + pad);
  const inRes = (x, z, pad, road) => rects.some(R => (!road || R.onRoad !== road) && inRect(R, x, z, pad));
  const polys = [];   // {pts, cls, name, rank, kind, ...}
  const usedNames = new Set();

  // ---- 1. 骨架 ----
  for (const S of SKELETON) {
    let pts;
    if (S.river) {
      const R = water.rivers.find(r => r.id === S.river.river);
      let off = offsetPolyline(R.pts, S.river.off);
      if (S.river.x0 != null) off = off.filter(p => p.x >= S.river.x0 && p.x <= S.river.x1);
      if (S.river.z0 != null) off = off.filter(p => p.z >= S.river.z0 && p.z <= S.river.z1);
      pts = resample(off, S.seg || 150);
    } else if (S.ring) {
      pts = resample(S.smooth ? smoothClosed(S.pts, 10) : S.pts.map(([x, z]) => ({ x, z })), S.seg || 150);
      pts.push({ ...pts[0] });
    } else {
      const raw = S.smooth ? smoothPolyline(S.pts, 10) : densify(S.pts.map(([x, z]) => ({ x, z })), 10);
      pts = resample(raw, S.seg || 150);
    }
    // 跨水：以岸外 28m 处为桥头，水中段改为直线
    const br = (S.bridges || []).slice();
    const out = [], runs = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (out.length) {
        const a = out[out.length - 1];
        const span = water.wetSpan(a.x, a.z, p.x, p.z, 28, 3);
        if (span) {
          // 找出离开水面的位置（继续向后找干点）
          let j = i; while (j < pts.length - 1 && water.dist(pts[j].x, pts[j].z) < 28) j++;
          const q = pts[j];
          const sp1 = water.wetSpan(a.x, a.z, q.x, q.z, 28, 2);
          if (!sp1) { out.push(p); continue; }
          const e0 = { x: a.x + (q.x - a.x) * Math.max(0, sp1[0] - 0.002), z: a.z + (q.z - a.z) * Math.max(0, sp1[0] - 0.002) };
          const e1 = { x: a.x + (q.x - a.x) * Math.min(1, sp1[1] + 0.002), z: a.z + (q.z - a.z) * Math.min(1, sp1[1] + 0.002) };
          const info = br.shift() || [S.name.replace(/(路|大道|街)$/, '') + '桥', 'beam'];
          if (Math.hypot(e0.x - a.x, e0.z - a.z) > 3) out.push(e0);
          runs.push({ i: out.length - 1, name: info[0], type: info[1] });
          out.push(e1);
          if (Math.hypot(q.x - e1.x, q.z - e1.z) > 3) out.push(q);
          i = j;
          continue;
        }
      }
      out.push(p);
    }
    const P = { pts: out, cls: S.cls, name: S.name, rank: RANK[S.cls] + (S.cls === 'arterial' ? 0 : 0), kind: 'skel', outer: !!S.outer, style: S.style || null,
      boulevard: !!S.boulevard, rough: !!S.rough, bridgeRuns: runs };
    polys.push(P); usedNames.add(S.name);
  }

  // ---- 2. 片区填充 ----
  const nameFor = (ch) => {
    const W = STREET_WORDS[ch] || STREET_WORDS.R, Sx = STREET_SUFFIX[ch] || ['路'];
    for (let k = 0; k < 60; k++) {
      const n = W[Math.floor(rnd() * W.length)] + Sx[Math.floor(rnd() * Sx.length)];
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
    for (const dir of ['东', '西', '南', '北', '中', '前', '后', '新']) for (const w of W) { const n = w + dir + Sx[0]; if (!usedNames.has(n)) { usedNames.add(n); return n; } }
    return W[0] + '路';
  };
  DISTRICTS.forEach((D, di) => {
    if (D.none) return;
    const th = (D.ang || 0) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
    let cx = 0, cz = 0; for (const [x, z] of D.poly) { cx += x; cz += z; } cx /= D.poly.length; cz /= D.poly.length;
    // 局部 (u,v)：u 轴 = (c, s)，v 轴 = (-s, c)
    const toL = (x, z) => [(x - cx) * c + (z - cz) * s, -(x - cx) * s + (z - cz) * c];
    const toW = (u, v) => ({ x: cx + u * c - v * s, z: cz + u * s + v * c });
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of D.poly) { const [u, v] = toL(x, z); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const sub = D.sub || 1;
    const ok = (p) => raster.at(p.x, p.z) === di && water.dist(p.x, p.z) > 32 && !inPark(p.x, p.z, 12) && !inRes(p.x, p.z, 18);
    const okExt = (p) => water.dist(p.x, p.z) > 32 && !inPark(p.x, p.z, 12) && !inRes(p.x, p.z, 18) && raster.at(p.x, p.z) !== -1;
    for (const axis of [0, 1]) {
      const sp = D.sp[axis] / sub, a0 = axis === 0 ? u0 : v0, a1 = axis === 0 ? u1 : v1, b0 = axis === 0 ? v0 : u0, b1 = axis === 0 ? v1 : u1;
      const ph = rnd() * sp;
      let k = 0;
      for (let a = a0 + ph; a < a1; a += sp, k++) {
        const main = k % (2 * sub) === 0;
        const cls = main ? D.cls[0] : D.cls[1];
        const amp = (D.wave && D.wave[0]) || 0, wl = (D.wave && D.wave[1]) || 1, wph = rnd() * 6.28;
        const jph = rnd() * 6.28, jit = D.jitter || 0;
        const off = (rnd() - 0.5) * (jit * 1.2);
        const line = [];
        for (let b = b0 - 60; b <= b1 + 60; b += 25) {
          const da = off + amp * Math.sin(b / wl * 6.283 + wph) + jit * 0.6 * Math.sin(b / 97 + jph) + jit * 0.4 * Math.sin(b / 43 + jph * 1.7);
          line.push(axis === 0 ? toW(a + da, b) : toW(b, a + da));
        }
        // 按片区/水面/公园/地标裁剪为多段
        let run = [];
        const flush = () => {
          if (run.length >= 2) {
            // 两端各外延 ≤35m（越过边界道路后由断头清理裁掉）
            const ext = (p, q) => { const dx = p.x - q.x, dz = p.z - q.z, L = Math.hypot(dx, dz) || 1; const e = { x: p.x + dx / L * 35, z: p.z + dz / L * 35 }; return okExt(e) ? e : null; };
            const e0 = ext(run[0], run[1]), e1 = ext(run[run.length - 1], run[run.length - 2]);
            if (e0) run.unshift(e0); if (e1) run.push(e1);
            let L = 0; for (let i = 1; i < run.length; i++) L += Math.hypot(run[i].x - run[i - 1].x, run[i].z - run[i - 1].z);
            if (L > 70) polys.push({ pts: resample(run, D.ch === 'O' ? 50 : 75), cls, name: nameFor(D.ch), rank: cls === 'secondary' ? 2 : 1, kind: 'infill', ch: D.ch, dist: D, main });
          }
          run = [];
        };
        for (const p of line) { if (ok(p)) run.push(p); else flush(); }
        flush();
      }
    }
  });

  T('polys ' + polys.length);
  // ---- 3. 平面化 ----
  const pts = [];          // 全局点 {x,z}
  const P2 = [];           // 每条折线的顶点序列：[{pid, t(累计参数)}]
  const segs = [];         // {poly, i, a:{x,z}, b:{x,z}}
  const H = new SegHash(150);
  polys.forEach((P, pi) => {
    for (let i = 0; i < P.pts.length - 1; i++) {
      const a = P.pts[i], b = P.pts[i + 1];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.5) continue;
      const sg = { poly: pi, i, a, b, cuts: [] };
      segs.push(sg); H.add(sg, a.x, a.z, b.x, b.z, 30);
    }
  });
  // 交点
  const underpass = [];
  for (const s1 of segs) {
    for (const s2 of H.query(s1.a.x - 30, s1.a.z - 30, s1.b.x + 30, s1.b.z + 30)) {
      if (s2 === s1 || (s2.poly === s1.poly && Math.abs(s2.i - s1.i) <= 1) || s2.poly < s1.poly || (s2.poly === s1.poly && s2.i < s1.i)) continue;
      const P1 = polys[s1.poly], Q = polys[s2.poly];
      let X = segInter(s1.a.x, s1.a.z, s1.b.x, s1.b.z, s2.a.x, s2.a.z, s2.b.x, s2.b.z);
      if (!X) {
        // 端点贴近（T 接）：端点距另一线段 < 18m
        const tryEnd = (S, T, isA) => {
          const p = isA ? S.a : S.b, isEnd = isA ? S.i === 0 : S.i === polys[S.poly].pts.length - 2;
          if (!isEnd) return null;
          const r = ptSeg(p.x, p.z, T.a.x, T.a.z, T.b.x, T.b.z);
          if (r.d > 18) return null;
          return { s: isA ? 0 : 1, u: r.t, x: T.a.x + (T.b.x - T.a.x) * r.t, z: T.a.z + (T.b.z - T.a.z) * r.t };
        };
        let r = tryEnd(s1, s2, true) || tryEnd(s1, s2, false);
        if (r) X = { t: r.s, u: r.u, x: r.x, z: r.z };
        else { r = tryEnd(s2, s1, true) || tryEnd(s2, s1, false); if (r) X = { t: r.u, u: r.s, x: r.x, z: r.z }; }
        if (!X) continue;
      }
      const c1 = CLOSED(P1.cls), c2 = CLOSED(Q.cls);
      // 封闭道路与填充街道不平交：不建节点（相交的填充边在 clearance 中删除）
      // 例外：片区次干路可与高架下的地面辅路平交（见下方 underpass 处理），避免高架沿线数公里无法穿越
      if ((c1 && Q.kind === 'infill') || (c2 && P1.kind === 'infill')) {
        const inf = c1 ? Q : P1; if (inf.cls === 'secondary') underpass.push({ s1, s2, X, closedPoly: c1 ? s1.poly : s2.poly });
        continue;
      }
      // 两条填充街道或骨架—填充交叉：正常建节点
      const id = pts.length; pts.push({ x: X.x, z: X.z, rank: Math.max(P1.rank, Q.rank), skel: P1.kind === 'skel' && Q.kind === 'skel', closed: c1 || c2 });
      s1.cuts.push({ t: X.t, id }); s2.cuts.push({ t: X.u, id });
    }
  }
  // 高架下穿：片区次干路与地面辅路的平交口，沿辅路间距 ≥ UNDERPASS_GAP，且不贴近已有骨架路口
  {
    const UNDERPASS_GAP = 150, taken = new Map();
    const near = (pi, x, z) => (taken.get(pi) || []).some(q => Math.hypot(q.x - x, q.z - z) < UNDERPASS_GAP);
    for (const sg of segs) if (CLOSED(polys[sg.poly].cls)) { if (!taken.has(sg.poly)) taken.set(sg.poly, []); for (const c of sg.cuts) taken.get(sg.poly).push(pts[c.id]); }
    for (const u of underpass) {
      if (near(u.closedPoly, u.X.x, u.X.z)) continue;
      const id = pts.length; pts.push({ x: u.X.x, z: u.X.z, rank: Math.max(polys[u.s1.poly].rank, polys[u.s2.poly].rank), skel: false, closed: true });
      u.s1.cuts.push({ t: u.X.t, id }); u.s2.cuts.push({ t: u.X.u, id }); taken.get(u.closedPoly).push(pts[id]);
    }
  }
  T('intersections ' + pts.length);
  // 折线顶点 → 全局点
  const polyVerts = polys.map(() => []);
  const vid = new Map();
  const ptId = (p, rank) => { const k = p; if (vid.has(k)) return vid.get(k); const id = pts.length; pts.push({ x: p.x, z: p.z, rank, skel: false }); vid.set(k, id); return id; };
  for (const sg of segs) {
    const P = polys[sg.poly], list = polyVerts[sg.poly];
    const ia = ptId(sg.a, P.rank), ib = ptId(sg.b, P.rank);
    const L = Math.hypot(sg.b.x - sg.a.x, sg.b.z - sg.a.z);
    const cuts = sg.cuts.slice().sort((p, q) => p.t - q.t);
    const seq = [{ id: ia, t: 0 }, ...cuts.map(c => ({ id: c.id, t: c.t })), { id: ib, t: 1 }];
    for (const q of seq) {
      const prev = list[list.length - 1];
      q.seg = sg.i;
      if (prev && prev.id === q.id) continue;
      list.push(q);
    }
    void L;
  }
  // 合并近点（< 7m）
  const parent = pts.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  {
    const G = new Map(), C = 10;
    pts.forEach((p, i) => { const k = Math.floor(p.x / C) * 100003 + Math.floor(p.z / C); let l = G.get(k); if (!l) G.set(k, l = []); l.push(i); });
    pts.forEach((p, i) => {
      const gx = Math.floor(p.x / C), gz = Math.floor(p.z / C);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of G.get((gx + a) * 100003 + gz + b) || []) {
        if (j <= i) continue;
        const q = pts[j]; if (Math.hypot(p.x - q.x, p.z - q.z) < 7) { const ri = find(i), rj = find(j); if (ri !== rj) { if (pts[ri].rank >= pts[rj].rank) parent[rj] = ri; else parent[ri] = rj; } }
      }
    });
  }
  // ---- 4. 图 ----
  const nodes = [], nmap = new Map();
  const nodeOf = (pid) => { const r = find(pid); if (nmap.has(r)) return nmap.get(r); const p = pts[r]; const n = { id: nodes.length, x: p.x, z: p.z, alive: true, adj: new Set(), rank: p.rank }; nodes.push(n); nmap.set(r, n.id); return n.id; };
  const edges = [];
  const ekey = new Map();
  const addE = (a, b, attr) => {
    if (a === b) return null;
    const k = a < b ? a + '_' + b : b + '_' + a;
    const ex = ekey.get(k);
    if (ex != null) { const e = edges[ex]; if (e.alive) { if (attr.rank > e.rank) Object.assign(e, attr, { a: e.a, b: e.b }); return e; } }
    const e = { ...attr, id: edges.length, a, b, alive: true };
    edges.push(e); ekey.set(k, e.id); nodes[a].adj.add(e.id); nodes[b].adj.add(e.id);
    return e;
  };
  polys.forEach((P, pi) => {
    const list = polyVerts[pi];
    for (let k = 0; k + 1 < list.length; k++) {
      const p = list[k], q = list[k + 1];
      const a = nodeOf(p.id), b = nodeOf(q.id);
      const run = (P.bridgeRuns || []).find(r => r.i === q.seg);
      addE(a, b, { cls: P.cls, name: P.name, rank: P.rank, kind: P.kind, outer: P.outer, style: P.style, boulevard: P.boulevard, rough: P.rough, ch: P.ch || null,
        dist: P.dist || null, poly: pi, bridgeInfo: run ? { name: run.name, type: run.type } : null });
    }
  });

  T('graph ' + edges.length);
  // ---- 5. 清理 ----
  const N = (i) => nodes[i];
  const other = (e, n) => (e.a === n ? e.b : e.a);
  const len = (e) => Math.hypot(nodes[e.a].x - nodes[e.b].x, nodes[e.a].z - nodes[e.b].z);
  const killE = (e) => { if (!e.alive) return; e.alive = false; nodes[e.a].adj.delete(e.id); nodes[e.b].adj.delete(e.id); };
  const aliveE = () => edges.filter(e => e.alive);
  const nodeRankOf = (n) => { let m = 0; for (const id of N(n).adj) m = Math.max(m, edges[id].rank); return m; };
  const maxCls = (n) => { let m = 'branch'; for (const id of N(n).adj) { const c = edges[id].cls; if (RANK[c] > RANK[m]) m = c; } return m; };
  // 合并节点 b → a
  const mergeNodes = (a, b, pos) => {
    if (a === b) return;
    const A = N(a), B = N(b);
    if (pos) { A.x = pos.x; A.z = pos.z; }
    for (const id of [...B.adj]) {
      const e = edges[id]; if (!e.alive) continue;
      const o = other(e, b);
      killE(e);
      if (o === a) continue;
      const k = a < o ? a + '_' + o : o + '_' + a, ex = ekey.get(k);
      if (ex != null && edges[ex].alive) { if (e.rank > edges[ex].rank) { const E2 = edges[ex]; Object.assign(E2, { cls: e.cls, name: e.name, rank: e.rank, kind: e.kind, outer: e.outer, style: e.style, boulevard: e.boulevard, bridgeInfo: e.bridgeInfo || E2.bridgeInfo }); } continue; }
      const ne = { ...e, id: edges.length, alive: true, a: e.a === b ? a : e.a, b: e.b === b ? a : e.b };
      edges.push(ne); ekey.set(k, ne.id); A.adj.add(ne.id); nodes[o].adj.add(ne.id);
    }
    B.alive = false;
  };
  // 估算路口退让距离（与 city.nodeRadius 同式）
  const estR = (n) => {
    const nd = N(n), L = [...nd.adj].map(id => { const e = edges[id], o = N(other(e, n)); return { a: Math.atan2(o.z - nd.z, o.x - nd.x), hw: HW[e.cls] + (e.boulevard ? 2.5 : 0), sw: CLOSED(e.cls) || e.outer ? 0 : SWD[e.cls] }; }).sort((p, q) => p.a - q.a);
    let m = 0; for (const q of L) m = Math.max(m, q.hw);
    let r = L.length <= 1 ? 3 : L.length === 2 ? m + 3 : m + 6.5;
    for (let k = 0; k < L.length && L.length >= 2; k++) {
      const p = L[k], q = L[(k + 1) % L.length]; let d = q.a - p.a; if (d <= 0) d += Math.PI * 2;
      if (L.length === 2 && k === 1) continue; if (L.length === 2 && d > Math.PI) d = Math.PI * 2 - d;
      if (d > Math.PI - 0.05) continue;
      const sd = Math.max(0.2, Math.sin(d)), cd = Math.cos(d);
      r = Math.max(r, (q.hw + (p.hw + p.sw) * cd) / sd + 1, (p.hw + (q.hw + q.sw) * cd) / sd + 1);
      if (L.length >= 3 || d < 2.6) r = Math.max(r, Math.max(p.hw + p.sw, q.hw + q.sw) + 1);
    }
    return Math.min(r, 75);
  };
  const isBridge = (e) => !!e.bridgeInfo || water.segmentWet(N(e.a).x, N(e.a).z, N(e.b).x, N(e.b).z, 0, 10);
  const contractShort = () => {
    let changed = false;
    const list = aliveE().sort((p, q) => len(p) - len(q));
    for (const e of list) {
      if (!e.alive) continue;
      const L = len(e);
      const ca = maxCls(e.a), cb = maxCls(e.b), top = RANK[ca] > RANK[cb] ? ca : cb;
      const minL = top === 'expressway' || top === 'highway' ? 70 : top === 'arterial' ? 48 : top === 'secondary' ? 38 : 28;
      if (L >= 160) break;
      if (L >= minL && L >= estR(e.a) + estR(e.b) + 6) continue;
      if (isBridge(e) && L > 20) continue;
      // 保留等级高 / 度数高的节点位置
      const ra = nodeRankOf(e.a) * 10 + N(e.a).adj.size, rb = nodeRankOf(e.b) * 10 + N(e.b).adj.size;
      const keep = ra >= rb ? e.a : e.b, drop = keep === e.a ? e.b : e.a;
      const pos = Math.abs(ra - rb) < 5 ? { x: (N(e.a).x + N(e.b).x) / 2, z: (N(e.a).z + N(e.b).z) / 2 } : null;
      // 合并后不能让其他边进入水面
      mergeNodes(keep, drop, pos); changed = true;
    }
    return changed;
  };
  const nodeHash = () => { const G = new Map(), C = 60; for (const n of nodes) if (n.alive && n.adj.size) { const k = Math.floor(n.x / C) * 100003 + Math.floor(n.z / C); let l = G.get(k); if (!l) G.set(k, l = []); l.push(n.id); } return { G, C }; };
  const mergeNear = () => {
    let changed = false;
    const { G, C } = nodeHash();
    for (const n of nodes) {
      if (!n.alive || !n.adj.size) continue;
      const gx = Math.floor(n.x / C), gz = Math.floor(n.z / C);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of G.get((gx + a) * 100003 + gz + b) || []) {
        if (j === n.id || !n.alive || !nodes[j].alive) continue;
        const m = nodes[j]; const d = Math.hypot(n.x - m.x, n.z - m.z);
        const lim = RANK[maxCls(n.id)] >= 6 || RANK[maxCls(j)] >= 6 ? 42 : 30;
        if (d < lim) {
          const ra = nodeRankOf(n.id) * 10 + n.adj.size, rb = nodeRankOf(j) * 10 + m.adj.size;
          if (ra >= rb) mergeNodes(n.id, j); else mergeNodes(j, n.id);
          changed = true;
        }
      }
    }
    return changed;
  };
  const edgeHash = () => { const Hh = new SegHash(120); for (const e of edges) if (e.alive) { const A = N(e.a), B = N(e.b); Hh.add(e, A.x, A.z, B.x, B.z, 40); } return Hh; };
  // 节点贴近非邻接边：拆分该边并合并为 T 接
  const snapNodeEdge = () => {
    let changed = false;
    const Hh = edgeHash();
    for (const n of nodes) {
      if (!n.alive || !n.adj.size) continue;
      for (const e of Hh.query(n.x - 30, n.z - 30, n.x + 30, n.z + 30)) {
        if (!e.alive || e.a === n.id || e.b === n.id) continue;
        const A = N(e.a), B = N(e.b), r = ptSeg(n.x, n.z, A.x, A.z, B.x, B.z), L = len(e);
        const lim = HW[e.cls] + 12;
        if (r.d > lim || r.t * L < 25 || (1 - r.t) * L < 25) continue;
        if (isBridge(e) || CLOSED(e.cls)) {
          // 封闭/桥梁：若节点的边都是填充街道，删除这些边
          if (nodeRankOf(n.id) <= 2) { for (const id of [...n.adj]) killE(edges[id]); changed = true; }
          continue;
        }
        // 在投影处拆分 e
        const px = A.x + (B.x - A.x) * r.t, pz = A.z + (B.z - A.z) * r.t;
        const m = { id: nodes.length, x: px, z: pz, alive: true, adj: new Set(), rank: e.rank }; nodes.push(m);
        const attr = { ...e }; delete attr.id; killE(e);
        addE(e.a, m.id, { ...attr }); addE(m.id, e.b, { ...attr });
        mergeNodes(m.id, n.id, nodeRankOf(n.id) > e.rank ? { x: n.x, z: n.z } : null);
        changed = true;
        break;
      }
    }
    return changed;
  };
  const angOf = (n, e) => { const o = N(other(e, n)), p = N(n); return Math.atan2(o.z - p.z, o.x - p.x); };
  const fixAcute = (lim = 36 * Math.PI / 180) => {
    let changed = false;
    for (const n of nodes) {
      if (!n.alive || n.adj.size < 2) continue;
      const L = [...n.adj].map(id => edges[id]).map(e => ({ e, a: angOf(n.id, e) })).sort((p, q) => p.a - q.a);
      for (let k = 0; k < L.length; k++) {
        const p = L[k], q = L[(k + 1) % L.length];
        let d = q.a - p.a; if (d <= 0) d += Math.PI * 2;
        if (L.length === 2 && d > Math.PI) d = Math.PI * 2 - d;
        if (d >= lim || !p.e.alive || !q.e.alive) continue;
        // 删等级低者（同级删短者）；两条都是骨架则合并为共线（跳过）
        const cand = [p.e, q.e].filter(e => e.kind === 'infill').sort((x, y) => x.rank - y.rank || len(x) - len(y));
        if (cand.length) { killE(cand[0]); changed = true; }
        else if (L.length > 2) {
          // 骨架锐角：把较短一条的远端节点合并过来不可行，记录
          n.acute = true;
        }
        break;
      }
    }
    return changed;
  };
  // 断头链（断头点 → 第一个度≥3 的节点）：过短或所在片区不允许断头则整链删除
  const pruneDangling = () => {
    let changed = true, any = false;
    while (changed) {
      changed = false;
      for (const n of nodes) {
        if (!n.alive) continue;
        if (n.adj.size === 0) { n.alive = false; continue; }
        if (n.adj.size !== 1) continue;
        const chain = []; let cur = n.id, prevE = null, Lc = 0;
        for (let g = 0; g < 50; g++) {
          const ids = [...nodes[cur].adj].filter(id => id !== prevE);
          if (nodes[cur].adj.size > 2 || !ids.length) break;
          const e = edges[ids[0]]; chain.push(e); Lc += len(e); prevE = e.id; cur = other(e, cur);
          if (nodes[cur].adj.size !== 2) break;
        }
        const skel = chain.some(e => e.kind === 'skel');
        const deadOK = chain.every(e => e.dist && e.dist.deadOK);
        const keep = skel ? Lc >= 60 || chain.some(e => e.outer) : deadOK && Lc >= 110 && ((n.id * 2654435761) >>> 0) % 100 < 55;
        if (keep) continue;
        for (const e of chain) killE(e);
        changed = true; any = true;
      }
    }
    return any;
  };
  // 断头路向前延伸，接上前方道路
  const extendDeadEnds = () => {
    const Hh = edgeHash();
    let added = 0;
    for (const n of nodes) {
      if (!n.alive || n.adj.size !== 1) continue;
      const e = edges[[...n.adj][0]]; if (e.kind !== 'infill') continue;
      const o = N(other(e, n.id)), dx = n.x - o.x, dz = n.z - o.z, L0 = Math.hypot(dx, dz) || 1, ux = dx / L0, uz = dz / L0;
      const R = 170, ex = n.x + ux * R, ez = n.z + uz * R;
      let best = null;
      for (const f of Hh.query(n.x, n.z, ex, ez)) {
        if (!f.alive || f.a === n.id || f.b === n.id || CLOSED(f.cls) || isBridge(f)) continue;
        const A = N(f.a), B = N(f.b), X = segInter(n.x, n.z, ex, ez, A.x, A.z, B.x, B.z);
        if (X && X.t * R > 4 && (!best || X.t < best.X.t)) best = { f, X };
      }
      if (!best) continue;
      const { f, X } = best, dist = X.t * R;
      // 夹角检查
      const A = N(f.a), B = N(f.b), fx = B.x - A.x, fz = B.z - A.z, fl = Math.hypot(fx, fz) || 1;
      const ang = Math.acos(Math.min(1, Math.abs((fx * ux + fz * uz) / fl)));
      if (ang < 40 * Math.PI / 180) continue;
      // 不能穿水/公园/地标
      let bad = false;
      for (let t = 0; t <= 1.0001; t += 0.1) { const x = n.x + ux * dist * t, z = n.z + uz * dist * t; if (water.dist(x, z) < 30 || inPark(x, z, 8) || inRes(x, z, 12)) { bad = true; break; } }
      if (bad) continue;
      const m = { id: nodes.length, x: X.x, z: X.z, alive: true, adj: new Set(), rank: f.rank }; nodes.push(m);
      const attr = { ...f }; delete attr.id; killE(f);
      addE(f.a, m.id, { ...attr }); addE(m.id, f.b, { ...attr });
      const ea = { ...e }; delete ea.id;
      addE(n.id, m.id, ea);
      added++;
    }
    return added > 0;
  };
  // 平行过近的非邻接边：删除等级低者
  const clearance = () => {
    let changed = false;
    const Hh = edgeHash();
    const list = aliveE().sort((p, q) => p.rank - q.rank);
    for (const e of list) {
      if (!e.alive) continue;
      const A = N(e.a), B = N(e.b);
      for (const f of Hh.query(Math.min(A.x, B.x) - 40, Math.min(A.z, B.z) - 40, Math.max(A.x, B.x) + 40, Math.max(A.z, B.z) + 40)) {
        if (f === e || !f.alive || f.a === e.a || f.a === e.b || f.b === e.a || f.b === e.b) continue;
        const C = N(f.a), D = N(f.b);
        const d = segSegDist(A, B, C, D);
        const need = HW[e.cls] + HW[f.cls] + Math.min(SWD[e.cls], SWD[f.cls]) * 2 + 4;
        if (d >= need) continue;
        if (d === 0) {
          // 真相交但未建节点（如封闭道路与骨架交叉被剪）：若一方是填充街道则删
          const lo = e.rank <= f.rank ? e : f;
          if (lo.kind === 'infill') { killE(lo); changed = true; }
          continue;
        }
        const lo = e.rank < f.rank ? e : f.rank < e.rank ? f : (len(e) < len(f) ? e : f);
        if (lo.kind === 'infill') { killE(lo); changed = true; }
        if (!e.alive) break;
      }
    }
    return changed;
  };
  const mergeDeg2 = () => {
    let changed = false;
    for (const n of nodes) {
      if (!n.alive || n.adj.size !== 2) continue;
      const [e1, e2] = [...n.adj].map(id => edges[id]);
      if (e1.name !== e2.name || e1.cls !== e2.cls || e1.kind !== e2.kind || !!e1.bridgeInfo !== !!e2.bridgeInfo || e1.bridgeInfo || e2.bridgeInfo || e1.outer !== e2.outer) continue;
      const a = other(e1, n.id), b = other(e2, n.id);
      if (a === b) continue;
      const A = N(a), B = N(b);
      const r = ptSeg(n.x, n.z, A.x, A.z, B.x, B.z);
      const Lt = Math.hypot(B.x - A.x, B.z - A.z);
      const maxL = e1.kind === 'skel' ? 420 : 380;
      if (r.d > 1.2 || Lt > maxL) continue;
      const k = a < b ? a + '_' + b : b + '_' + a; if (ekey.has(k) && edges[ekey.get(k)].alive) continue;
      if (isBridge({ a, b, bridgeInfo: null })) continue;
      const attr = { ...e1 }; delete attr.id;
      killE(e1); killE(e2); n.alive = false;
      addE(a, b, attr); changed = true;
    }
    return changed;
  };
  const largestComponent = () => {
    const comp = new Int32Array(nodes.length).fill(-1); let best = -1, bestN = 0, c = 0;
    for (const n of nodes) {
      if (!n.alive || comp[n.id] >= 0 || !n.adj.size) continue;
      const st = [n.id]; comp[n.id] = c; let cnt = 0;
      while (st.length) { const i = st.pop(); cnt++; for (const id of nodes[i].adj) { const o = other(edges[id], i); if (comp[o] < 0) { comp[o] = c; st.push(o); } } }
      if (cnt > bestN) { bestN = cnt; best = c; } c++;
    }
    for (const n of nodes) if (n.alive && comp[n.id] !== best) { for (const id of [...n.adj]) killE(edges[id]); n.alive = false; }
  };
  // 保持连通的随机删路（形成错位/断头）
  const randomDrop = () => {
    const cand = aliveE().filter(e => e.kind === 'infill' && e.dist && e.dist.drop > 0);
    // 同一 seed 不依赖浏览器的 sort 算法（随机比较器不是有效排序关系）。
    for (let i = cand.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [cand[i], cand[j]] = [cand[j], cand[i]];
    }
    for (const e of cand) {
      if (!e.alive || rnd() > e.dist.drop) continue;
      if (N(e.a).adj.size <= 1 || N(e.b).adj.size <= 1) continue;
      killE(e);
      // 连通性：BFS e.a → e.b（限深）
      const seen = new Set([e.a]), q = [e.a]; let ok = false, steps = 0;
      while (q.length && steps < 4000) { const i = q.shift(); steps++; if (i === e.b) { ok = true; break; } for (const id of nodes[i].adj) { const o = other(edges[id], i); if (!seen.has(o)) { seen.add(o); q.push(o); } } }
      if (!ok) { e.alive = true; nodes[e.a].adj.add(e.id); nodes[e.b].adj.add(e.id); }
    }
  };

  for (let it = 0; it < 4; it++) { const c1 = contractShort(), c2 = mergeNear(); if (!c1 && !c2) break; }
  T('contract');
  clearance(); T('clearance'); fixAcute(); T('acute'); pruneDangling(); T('prune');
  for (let it = 0; it < 2; it++) { snapNodeEdge(); contractShort(); mergeNear(); }
  T('snap');
  extendDeadEnds(); T('extend');
  for (let it = 0; it < 3; it++) { contractShort(); mergeNear(); snapNodeEdge(); }
  T('snap2');
  for (let it = 0; it < 4; it++) { const a = clearance(), b = fixAcute(); pruneDangling(); if (!a && !b) break; }
  T('clear2');
  randomDrop(); T('drop');
  pruneDangling(); T('prune3');
  for (let it = 0; it < 3; it++) { const a = mergeDeg2(); T('m2'); contractShort(); T('c'); fixAcute(); T('a'); pruneDangling(); T('p'); if (!a) break; }
  T('deg2');
  for (let it = 0; it < 3; it++) { const a = clearance(); const b = fixAcute(42 * Math.PI / 180); pruneDangling(); if (!a && !b) break; }
  // 地标保留区内的填充街道删除
  const clearLm = () => { let ch = false; for (const e of edges) { if (!e.alive || e.kind !== 'infill') continue; const A = N(e.a), B = N(e.b), L = len(e); for (let t = 0; t <= L; t += 5) { const x = A.x + (B.x - A.x) * t / L, z = A.z + (B.z - A.z) * t / L; if (inRes(x, z, 10)) { killE(e); ch = true; break; } } } return ch; };
  if (clearLm()) pruneDangling();
  for (let it = 0; it < 2; it++) { if (!contractShort()) break; fixAcute(); pruneDangling(); }
  largestComponent(); T('final');

  // ---- 6. 输出（重新编号） ----
  const outN = [], outE = [], remap = new Map();
  for (const n of nodes) if (n.alive && n.adj.size) { remap.set(n.id, outN.length); outN.push({ x: n.x, z: n.z, acute: !!n.acute }); }
  for (const e of edges) if (e.alive && remap.has(e.a) && remap.has(e.b)) {
    const A = nodes[e.a], B = nodes[e.b];
    const wet = water.segmentWet(A.x, A.z, B.x, B.z, 0, 6);
    outE.push({ a: remap.get(e.a), b: remap.get(e.b), cls: e.cls, name: e.name, kind: e.kind, outer: !!e.outer, style: e.style, boulevard: !!e.boulevard, rough: !!e.rough,
      bridge: wet ? (e.bridgeInfo || { name: e.name.replace(/(路|大道|街)$/, '') + '桥', type: 'beam' }) : null, distId: e.dist ? e.dist.id : null, distBoulevard: !!(e.dist && e.dist.boulevard), main: !!e.main });
  }
  return { nodes: outN, edges: outE };
}

function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n });
  }
  return out;
}
