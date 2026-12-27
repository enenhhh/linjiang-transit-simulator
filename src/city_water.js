// 水系：多条河道（中心线折线 + 半宽），提供距离/判定查询（网格索引）
// 约定：中心线为平滑后的稠密折线（约 20m 一点），dist<0 表示在水面内

// Catmull-Rom 平滑（均匀参数），输出约 step 米一点
export function smoothPolyline(ctrl, step = 20) {
  const P = ctrl.map(p => (Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p.x, z: p.z }));
  if (P.length < 3) return P.slice();
  const out = [];
  const g = (i) => P[Math.max(0, Math.min(P.length - 1, i))];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    const L = Math.hypot(p2.x - p1.x, p2.z - p1.z), n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...P[P.length - 1] });
  return out;
}

// 折线偏移（右法线 (-dz,dx) 方向为正）
export function offsetPolyline(pts, off) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
    out.push({ x: pts[i].x - dz / L * off, z: pts[i].z + dx / L * off });
  }
  return out;
}

export function polylineLength(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); return s; }

const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

export class Water {
  /** rivers: [{name, pts:[{x,z}] (稠密), half, y?}] */
  constructor(rivers, cell = 100, reach = 400) {
    this.rivers = rivers; this.cell = cell; this.reach = reach;
    this.grid = new Map();
    const K = (i, j) => i * 100003 + j;
    this._K = K;
    rivers.forEach((r, ri) => {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1], pad = r.half + reach;
        const x0 = Math.floor((Math.min(a.x, b.x) - pad) / cell), x1 = Math.floor((Math.max(a.x, b.x) + pad) / cell);
        const z0 = Math.floor((Math.min(a.z, b.z) - pad) / cell), z1 = Math.floor((Math.max(a.z, b.z) + pad) / cell);
        for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
          const k = K(gx, gz); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(ri, i);
        }
      }
    });
  }
  /** 到最近水岸的有符号距离（负 = 水中）；远离水系时返回 >= reach */
  dist(x, z) {
    const l = this.grid.get(this._K(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!l) return this.reach;
    let m = this.reach;
    for (let k = 0; k < l.length; k += 2) {
      const r = this.rivers[l[k]], i = l[k + 1], a = r.pts[i], b = r.pts[i + 1];
      const d = segDist(x, z, a.x, a.z, b.x, b.z) - r.half;
      if (d < m) m = d;
    }
    return m;
  }
  /** 最近河道信息 {river, d, i, t, x, z, dir} */
  nearest(x, z) {
    const l = this.grid.get(this._K(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!l) return null;
    let best = null;
    for (let k = 0; k < l.length; k += 2) {
      const r = this.rivers[l[k]], i = l[k + 1], a = r.pts[i], b = r.pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - r.half;
      if (!best || d < best.d) { const L = Math.sqrt(L2); best = { river: r, d, i, t, x: a.x + dx * t, z: a.z + dz * t, dir: { x: dx / L, z: dz / L } }; }
    }
    return best;
  }
  inWater(x, z, pad = 0) { return this.dist(x, z) < pad; }
  /** 线段是否触水（采样） */
  segmentWet(ax, az, bx, bz, pad = 0, step = 8) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(L / step));
    for (let k = 0; k <= n; k++) { const t = k / n; if (this.dist(ax + (bx - ax) * t, az + (bz - az) * t) < pad) return true; }
    return false;
  }
  /** 线段上触水区间 [t0,t1]（参数 0..1），无则 null */
  wetSpan(ax, az, bx, bz, pad = 0, step = 4) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(L / step));
    let t0 = null, t1 = null;
    for (let k = 0; k <= n; k++) { const t = k / n; if (this.dist(ax + (bx - ax) * t, az + (bz - az) * t) < pad) { if (t0 === null) t0 = t; t1 = t; } }
    return t0 === null ? null : [t0, t1];
  }
}
