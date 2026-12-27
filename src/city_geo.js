// 合并几何构建器（非索引 BufferGeometry），自动校正三角形朝向
import * as THREE from 'three';

export class GeoBuilder {
  constructor(cap = 384) { this.cap = 0; this.nv = 0; this._grow(cap); }
  _grow(n) {
    const cap = Math.max(n, this.cap * 2.5 | 0), P = new Float32Array(cap * 3), N = new Float32Array(cap * 3), U = new Float32Array(cap * 2), C = new Float32Array(cap * 3);
    if (this.cap) { P.set(this.p); N.set(this.n); U.set(this.u); C.set(this.c); }
    this.p = P; this.n = N; this.u = U; this.c = C; this.cap = cap;
  }
  _v(v, uv, nx, ny, nz, col) {
    const i = this.nv++, i3 = i * 3, i2 = i * 2;
    this.p[i3] = v[0]; this.p[i3 + 1] = v[1]; this.p[i3 + 2] = v[2];
    this.n[i3] = nx; this.n[i3 + 1] = ny; this.n[i3 + 2] = nz;
    this.u[i2] = uv[0]; this.u[i2 + 1] = uv[1];
    this.c[i3] = col[0]; this.c[i3 + 1] = col[1]; this.c[i3 + 2] = col[2];
  }
  tri(a, b, c, ua, ub, uc, col, hint) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { const t = b; b = c; c = t; const tu = ub; ub = uc; uc = tu; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
    if (this.nv + 3 > this.cap) this._grow(this.nv + 3);
    this._v(a, ua, nx, ny, nz, col); this._v(b, ub, nx, ny, nz, col); this._v(c, uc, nx, ny, nz, col);
  }
  quad(a, b, c, d, ua, ub, uc, ud, col, hint) { this.tri(a, b, c, ua, ub, uc, col, hint); this.tri(a, c, d, ua, uc, ud, col, hint); }
  // 平面四边形（地面标线等）：沿 (x0,z0)->(x1,z1)，宽 w，世界坐标 UV/uvs
  strip(x0, z0, x1, z1, w, y, col, uvs = 0) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 1e-4) return;
    const nx = -dz / L * w / 2, nz = dx / L * w / 2;
    const A = [x0 + nx, y, z0 + nz], B = [x1 + nx, y, z1 + nz], C = [x1 - nx, y, z1 - nz], D = [x0 - nx, y, z0 - nz];
    const uv = (v) => uvs ? [v[0] / uvs, v[2] / uvs] : [0, 0];
    this.quad(A, B, C, D, uv(A), uv(B), uv(C), uv(D), col, [0, 1, 0]);
  }
  // 平面多边形（扇形三角化，凸）
  fan(cx, cz, pts, y, col, uvs = 0) {
    const uv = (x, z) => uvs ? [x / uvs, z / uvs] : [0, 0];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      this.tri([cx, y, cz], [p[0], y, p[1]], [q[0], y, q[1]], uv(cx, cz), uv(p[0], p[1]), uv(q[0], q[1]), col, [0, 1, 0]);
    }
  }
  // 带贴图坐标的平面四边形（贴花）：中心 cx,cz，朝向 h（长度方向沿前向），uv 矩形 [u0,v0,u1,v1]
  decal(cx, cz, h, len, wid, y, uvr, col = [1, 1, 1]) {
    const fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
    const P = (a, b) => [cx + fx * a * len / 2 + rx * b * wid / 2, y, cz + fz * a * len / 2 + rz * b * wid / 2];
    // 文字底部朝向驾驶者（a=-1 为近端）；右侧 b=+1 对应 u1
    this.quad(P(-1, -1), P(-1, 1), P(1, 1), P(1, -1), [uvr[0], uvr[1]], [uvr[2], uvr[1]], [uvr[2], uvr[3]], [uvr[0], uvr[3]], col, [0, 1, 0]);
  }
  // 旋转长方体：底面中心 (cx,y0,cz)，rot 同 Three rotation.y；uvU/uvV>0 时墙面世界尺度 UV
  box(cx, y0, cz, w, h, d, rot, col, opt = {}) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const W = (lx, ly, lz) => [cx + lx * c + lz * s, y0 + ly, cz - lx * s + lz * c];
    const hw = w / 2, hd = d / 2, uU = opt.uvU || 0, uV = opt.uvV || 0, uo = opt.uOff || 0;
    const ctr = [cx, y0 + h / 2, cz];
    const face = (a, b, cc, dd, fw, top) => {
      const hint = [0, 0, 0];
      const m = [(a[0] + cc[0]) / 2 - ctr[0], (a[1] + cc[1]) / 2 - ctr[1], (a[2] + cc[2]) / 2 - ctr[2]];
      hint[0] = m[0]; hint[1] = m[1]; hint[2] = m[2];
      let ua = [0, 0], ub = [0, 0], uc = [0, 0], ud = [0, 0];
      if (!top && uU) { ua = [uo, 0]; ub = [uo + fw / uU, 0]; uc = [uo + fw / uU, h / uV]; ud = [uo, h / uV]; }
      if (top && opt.topWorld) { const s = opt.topWorld; ua = [a[0] / s, a[2] / s]; ub = [b[0] / s, b[2] / s]; uc = [cc[0] / s, cc[2] / s]; ud = [dd[0] / s, dd[2] / s]; }
      if (top && opt.roofUV) { ua = [0, 0]; ub = [1, 0]; uc = [1, 1]; ud = [0, 1]; }
      this.quad(a, b, cc, dd, ua, ub, uc, ud, opt.topCol && top ? opt.topCol : col, hint);
    };
    face(W(-hw, 0, hd), W(hw, 0, hd), W(hw, h, hd), W(-hw, h, hd), w);       // 前 +z
    face(W(hw, 0, -hd), W(-hw, 0, -hd), W(-hw, h, -hd), W(hw, h, -hd), w);   // 后
    face(W(hw, 0, hd), W(hw, 0, -hd), W(hw, h, -hd), W(hw, h, hd), d);       // +x
    face(W(-hw, 0, -hd), W(-hw, 0, hd), W(-hw, h, hd), W(-hw, h, -hd), d);   // -x
    if (!opt.noTop) face(W(-hw, h, hd), W(hw, h, hd), W(hw, h, -hd), W(-hw, h, -hd), w, true);
    if (opt.bottom) face(W(-hw, 0, -hd), W(hw, 0, -hd), W(hw, 0, hd), W(-hw, 0, hd), w, true);
  }
  // 竖直贴图面板：底边中心 (cx,y0,cz)，法线朝 (sin h, cos h)，uvr=[u0,v0,u1,v1]
  panel(cx, y0, cz, h, w, hh, uvr, col = [1, 1, 1]) {
    const ux = Math.cos(h) * w / 2, uz = -Math.sin(h) * w / 2;
    const a = [cx - ux, y0, cz - uz], b = [cx + ux, y0, cz + uz], c = [cx + ux, y0 + hh, cz + uz], d = [cx - ux, y0 + hh, cz - uz];
    this.quad(a, b, c, d, [uvr[0], uvr[1]], [uvr[2], uvr[1]], [uvr[2], uvr[3]], [uvr[0], uvr[3]], col, [Math.sin(h), 0, Math.cos(h)]);
  }
  // 追加一个非索引几何（{p:Float32Array,n:Float32Array}，见 prepGeo），按 (x,y,z, 旋转 h, 缩放 sx,sy,sz) 变换
  addGeo(G, x, y, z, h, sx, sy, sz, col) {
    const c = Math.cos(h), s = Math.sin(h), P = G.p, N = G.n, n = P.length / 3;
    if (this.nv + n > this.cap) this._grow(this.nv + n);
    for (let i = 0; i < n; i++) {
      const lx = P[i * 3] * sx, ly = P[i * 3 + 1] * sy, lz = P[i * 3 + 2] * sz;
      const nx = N[i * 3] / sx, ny = N[i * 3 + 1] / sy, nz = N[i * 3 + 2] / sz, nl = Math.hypot(nx, ny, nz) || 1;
      const k = this.nv++, k3 = k * 3;
      this.p[k3] = x + lx * c + lz * s; this.p[k3 + 1] = y + ly; this.p[k3 + 2] = z - lx * s + lz * c;
      this.n[k3] = (nx * c + nz * s) / nl; this.n[k3 + 1] = ny / nl; this.n[k3 + 2] = (-nx * s + nz * c) / nl;
      this.u[k * 2] = 0; this.u[k * 2 + 1] = 0;
      this.c[k3] = col[0]; this.c[k3 + 1] = col[1]; this.c[k3 + 2] = col[2];
    }
  }
  // 竖直圆柱/棱柱（n 边），底心 (x,y0,z)，半径 r0→r1
  cyl(x, y0, z, r0, r1, h, n, col, cap = true) {
    for (let i = 0; i < n; i++) {
      const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
      const A = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0], B = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
      const C = [x + Math.cos(a1) * r1, y0 + h, z + Math.sin(a1) * r1], D = [x + Math.cos(a0) * r1, y0 + h, z + Math.sin(a0) * r1];
      const am = (a0 + a1) / 2;
      this.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], col, [Math.cos(am), 0, Math.sin(am)]);
      if (cap && r1 > 0) this.tri([x, y0 + h, z], D, C, [0, 0], [0, 0], [0, 0], col, [0, 1, 0]);
    }
  }
  // 球（经纬细分）
  sphere(x, y, z, r, seg, col, sy = 1) {
    const P = (i, j) => { const t = i / seg * Math.PI, p = j / seg * Math.PI * 2; return [x + Math.sin(t) * Math.cos(p) * r, y + Math.cos(t) * r * sy, z + Math.sin(t) * Math.sin(p) * r]; };
    for (let i = 0; i < seg; i++) for (let j = 0; j < seg; j++) {
      const a = P(i, j), b = P(i, j + 1), c = P(i + 1, j + 1), d = P(i + 1, j), m = P(i + 0.5, j + 0.5);
      this.quad(a, b, c, d, [0, 0], [0, 0], [0, 0], [0, 0], col, [m[0] - x, m[1] - y, m[2] - z]);
    }
  }
  // 两点之间的方截面杆件（任意方向）
  beam(a, b, w, col) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz); if (L < 1e-4) return;
    let ux = -dz, uz = dx, ul = Math.hypot(ux, uz); if (ul < 1e-4) { ux = 1; uz = 0; ul = 1; }
    ux = ux / ul * w / 2; uz = uz / ul * w / 2;
    const vx = (dy * uz) / L, vy = (dz * ux - dx * uz) / L, vz = (-dy * ux) / L; // v = d × u（归一化近似）
    const vl = Math.hypot(vx, vy, vz) || 1, k = w / 2 / vl;
    const V = [vx * k, vy * k, vz * k], U = [ux, 0, uz];
    const c = (p, su, sv) => [p[0] + U[0] * su + V[0] * sv, p[1] + U[1] * su + V[1] * sv, p[2] + U[2] * su + V[2] * sv];
    const ring = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let i = 0; i < 4; i++) {
      const [s0, t0] = ring[i], [s1, t1] = ring[(i + 1) % 4];
      const A = c(a, s0, t0), B = c(a, s1, t1), C = c(b, s1, t1), D = c(b, s0, t0);
      const hint = [U[0] * (s0 + s1) + V[0] * (t0 + t1), U[1] * (s0 + s1) + V[1] * (t0 + t1), U[2] * (s0 + s1) + V[2] * (t0 + t1)];
      this.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], col, hint);
    }
  }
  addRaw(o) {
    const n = o.nv; if (this.nv + n > this.cap) this._grow(this.nv + n);
    this.p.set(o.p.subarray(0, n * 3), this.nv * 3); this.n.set(o.n.subarray(0, n * 3), this.nv * 3);
    this.u.set(o.u.subarray(0, n * 2), this.nv * 2); this.c.set(o.c.subarray(0, n * 3), this.nv * 3); this.nv += n;
  }
  get count() { return this.nv; }
  *buildSteps() {
    const g=new THREE.BufferGeometry(), n=this.nv;let done=false;
    try {
      for (const [key,source,size] of [['position',this.p,3],['normal',this.n,3],['uv',this.u,2],['color',this.c,3]]) {
        const len=n*size, arr=new Float32Array(len), step=32768;
        for(let i=0;i<len;i+=step){
          arr.set(source.subarray(i,Math.min(len,i+step)),i);
          if(i+step<len)yield;
        }
        g.setAttribute(key,new THREE.BufferAttribute(arr,size));
        if(len>=step)yield;
      }
      this.p=this.n=this.u=this.c=null;this.cap=0;
      g.computeBoundingSphere();
      done=true;return g;
    } finally { if(!done)g.dispose(); }
  }
  build() {
    const g = new THREE.BufferGeometry(), n = this.nv;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, n * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, n * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, n * 3), 3));
    this.p = this.n = this.u = this.c = null; this.cap = 0;
    g.computeBoundingSphere();
    return g;
  }
}

export function prepGeo(g) { const n = g.index ? g.toNonIndexed() : g; return { p: n.attributes.position.array, n: n.attributes.normal.array }; }
export const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
