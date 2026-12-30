// 地铁渲染公共工具：合并几何构建器（带 emit 发光类别属性）、发光材质、凸多边形裁剪、程序化纹理、站名拼音
import * as THREE from 'three';
import {exactZeroPBR} from '../local_lights.js';

export const FONT = '"Noto Sans SC Variable","Noto Sans SC","HarmonyOS Sans SC","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
export const FONT_NUM = '"Rajdhani","Bahnschrift","DIN Alternate","Roboto Condensed","Segoe UI",Arial,sans-serif';
export const col = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
export const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const LAYER_UG = 1;            // 地下空间对象所在的相机层（地下模式时相机只看这一层）

// ---------------- 合并几何构建器 ----------------
// 非索引三角形；属性 position/normal/uv/color/emit（emit 为发光类别，见 emitMat）
export class MB {
  constructor(cap = 1024) { this.nv = 0; this.cap = 0; this._grow(cap); }
  // 第 11 轮：缓冲区按 2 的幂分档并回收复用（free()）。以前每建一段区间 / 一座车站都要新分配并丢弃几十 MB 的 TypedArray，
  // 触发整堆垃圾回收（城市数据让堆有几百 MB，一次要 100 ms 以上），走进地铁、列车进出区间时就是一顿一顿的。
  _grow(n) {
    let cap = 256; const want = Math.max(n, (this.cap * 2) | 0, 256); while (cap < want) cap *= 2;
    const bin = MB_POOL.get(cap), old = this.cap ? [this.p, this.n, this.u, this.c, this.e] : null, oc = this.cap, nv = this.nv;
    if (bin && bin.length) MB_POOL_BYTES -= cap * 48;
    const A = bin && bin.length ? bin.pop() : [new Float32Array(cap * 3), new Float32Array(cap * 3), new Float32Array(cap * 2), new Float32Array(cap * 3), new Float32Array(cap)];
    if (old) { A[0].set(old[0].subarray(0, nv * 3)); A[1].set(old[1].subarray(0, nv * 3)); A[2].set(old[2].subarray(0, nv * 2)); A[3].set(old[3].subarray(0, nv * 3)); A[4].set(old[4].subarray(0, nv)); mbRecycle(oc, old); }
    this.p = A[0]; this.n = A[1]; this.u = A[2]; this.c = A[3]; this.e = A[4]; this.cap = cap;
  }
  /** 用完（build 之后）把缓冲区还回池里；之后这个 MB 不能再写入 */
  free() { if (!this.cap) return; mbRecycle(this.cap, [this.p, this.n, this.u, this.c, this.e]); this.p = this.n = this.u = this.c = this.e = EMPTY_F32; this.cap = 0; }
  get count() { return this.nv; }
  vtx(x, y, z, nx, ny, nz, u, v, c, e) {
    if (this.nv >= this.cap) this._grow(this.nv + 1);
    const i = this.nv++, i3 = i * 3;
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z;
    this.n[i3] = nx; this.n[i3 + 1] = ny; this.n[i3 + 2] = nz;
    this.u[i * 2] = u; this.u[i * 2 + 1] = v;
    this.c[i3] = c[0]; this.c[i3 + 1] = c[1]; this.c[i3 + 2] = c[2]; this.e[i] = e;
  }
  // 平面三角形：法线自动朝向 hint 一侧
  tri(a, b, c, col, hint, e = 0, ua = Z2, ub = Z2, uc = Z2) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz); if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { nx = -nx; ny = -ny; nz = -nz; let t = b; b = c; c = t; t = ub; ub = uc; uc = t; }
    this.vtx(a[0], a[1], a[2], nx, ny, nz, ua[0], ua[1], col, e);
    this.vtx(b[0], b[1], b[2], nx, ny, nz, ub[0], ub[1], col, e);
    this.vtx(c[0], c[1], c[2], nx, ny, nz, uc[0], uc[1], col, e);
  }
  quad(a, b, c, d, col, hint, e = 0, uv = null) {
    if (uv) { this.tri(a, b, c, col, hint, e, uv[0], uv[1], uv[2]); this.tri(a, c, d, col, hint, e, uv[0], uv[2], uv[3]); }
    else { this.tri(a, b, c, col, hint, e); this.tri(a, c, d, col, hint, e); }
  }
  // 平滑四边形：逐顶点法线；顶点顺序需从法线一侧看为逆时针
  quadS(a, b, c, d, na, nb, nc, nd, ca, cb, cc, cd, e = 0, uv = null) {
    const U = uv || [Z2, Z2, Z2, Z2];
    const V = (p, n, cl, t) => this.vtx(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], cl, e);
    V(a, na, ca, U[0]); V(b, nb, cb, U[1]); V(c, nc, cc, U[2]);
    V(a, na, ca, U[0]); V(c, nc, cc, U[2]); V(d, nd, cd, U[3]);
  }
  // 定向长方体：中心 c，轴 X/Y/Z（单位向量），半尺寸 hx/hy/hz；skip 位掩码跳过面（1:+X 2:-X 4:+Y 8:-Y 16:+Z 32:-Z）
  obox(c, X, Y, Z, hx, hy, hz, cl, e = 0, skip = 0, uvs = 0) {
    const P = (a, b, d) => [c[0] + X[0] * a * hx + Y[0] * b * hy + Z[0] * d * hz, c[1] + X[1] * a * hx + Y[1] * b * hy + Z[1] * d * hz, c[2] + X[2] * a * hx + Y[2] * b * hy + Z[2] * d * hz];
    const F = (bit, n, A, B, C, D, w, h) => {
      if (skip & bit) return;
      const uv = uvs ? [[0, 0], [w / uvs, 0], [w / uvs, h / uvs], [0, h / uvs]] : null;
      this.quad(A, B, C, D, cl, n, e, uv);
    };
    F(1, X, P(1, -1, -1), P(1, -1, 1), P(1, 1, 1), P(1, 1, -1), 2 * hz, 2 * hy);
    F(2, neg(X), P(-1, -1, 1), P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), 2 * hz, 2 * hy);
    F(4, Y, P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), 2 * hx, 2 * hz);
    F(8, neg(Y), P(-1, -1, 1), P(1, -1, 1), P(1, -1, -1), P(-1, -1, -1), 2 * hx, 2 * hz);
    F(16, Z, P(-1, -1, 1), P(-1, 1, 1), P(1, 1, 1), P(1, -1, 1), 2 * hx, 2 * hy);
    F(32, neg(Z), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), P(-1, -1, -1), 2 * hx, 2 * hy);
  }
  // 轴对齐盒（局部坐标，用于车辆建模）：中心 x,y,z，尺寸 sx,sy,sz
  box(x, y, z, sx, sy, sz, cl, e = 0, skip = 0) { this.obox([x, y, z], AX, AY, AZ, sx / 2, sy / 2, sz / 2, cl, e, skip); }
  // 两点间方截面杆件（up 为截面参考上方向）
  beam(a, b, w, h, cl, e = 0, up = AY) {
    const d = sub(b, a), L = len(d); if (L < 1e-5) return;
    const Z = scale(d, 1 / L); let X = cross(up, Z); if (len(X) < 1e-4) X = cross(AX, Z); X = norm(X); const Y = cross(Z, X);
    this.obox(scale(add(a, b), 0.5), X, Y, Z, w / 2, h / 2, L / 2, cl, e);
  }
  // 两点间圆柱（n 边）
  tube(a, b, r, n, cl, e = 0, caps = true) {
    const d = sub(b, a), L = len(d); if (L < 1e-5) return;
    const Z = scale(d, 1 / L); let X = cross(AY, Z); if (len(X) < 1e-4) X = cross(AX, Z); X = norm(X); const Y = cross(Z, X);
    const ring = (p, k) => { const t = k / n * Math.PI * 2, cx = Math.cos(t), sy = Math.sin(t); return [p[0] + (X[0] * cx + Y[0] * sy) * r, p[1] + (X[1] * cx + Y[1] * sy) * r, p[2] + (X[2] * cx + Y[2] * sy) * r]; };
    const nr = (k) => { const t = k / n * Math.PI * 2; return [X[0] * Math.cos(t) + Y[0] * Math.sin(t), X[1] * Math.cos(t) + Y[1] * Math.sin(t), X[2] * Math.cos(t) + Y[2] * Math.sin(t)]; };
    for (let k = 0; k < n; k++) {
      this.quadS(ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k), nr(k), nr(k + 1), nr(k + 1), nr(k), cl, cl, cl, cl, e);
      if (caps) { this.tri(a, ring(a, k + 1), ring(a, k), cl, neg(Z), e); this.tri(b, ring(b, k), ring(b, k + 1), cl, Z, e); }
    }
  }
  // 水平凸多边形（[[x,z],...]），y 高度，朝上/朝下；uvs>0 时世界坐标 UV
  floor(poly, y, cl, up = true, e = 0, uvs = 0, uo = [0, 0]) {
    const h = up ? AY : NY;
    for (let i = 1; i + 1 < poly.length; i++) {
      const a = poly[0], b = poly[i], c = poly[i + 1];
      const U = (p) => (uvs ? [(p[0] - uo[0]) / uvs, (p[1] - uo[1]) / uvs] : Z2);
      this.tri([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], cl, h, e, U(a), U(b), U(c));
    }
  }
  // 竖直墙面：从 (ax,az) 到 (bx,bz)，y0..y1，法线朝 hint（水平向量 [x,z]）；uvs>0 时 u 沿墙长、v 沿高
  wall(ax, az, bx, bz, y0, y1, cl, hint, e = 0, uvs = 0, u0 = 0) {
    const L = Math.hypot(bx - ax, bz - az); if (L < 1e-4 || y1 - y0 < 1e-4) return;
    const uv = uvs ? [[u0 / uvs, y0 / uvs], [(u0 + L) / uvs, y0 / uvs], [(u0 + L) / uvs, y1 / uvs], [u0 / uvs, y1 / uvs]] : null;
    this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], cl, [hint[0], 0, hint[1]], e, uv);
  }
  addMB(o) { const n = o.nv; if (this.nv + n > this.cap) this._grow(this.nv + n); this.p.set(o.p.subarray(0, n * 3), this.nv * 3); this.n.set(o.n.subarray(0, n * 3), this.nv * 3); this.u.set(o.u.subarray(0, n * 2), this.nv * 2); this.c.set(o.c.subarray(0, n * 3), this.nv * 3); this.e.set(o.e.subarray(0, n), this.nv); this.nv += n; }
  build(extra) {
    const g = new THREE.BufferGeometry(), n = this.nv;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, n * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.u.slice(0, n * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, n * 3), 3));
    g.setAttribute('emit', new THREE.BufferAttribute(this.e.slice(0, n), 1));
    if (extra) for (const k in extra) g.setAttribute(k, extra[k]);
    // MB's own attributes are plain, non-normalized Float32 arrays with no
    // morph targets. Three's two bounding methods both scan the same AABB.
    // Reuse that exact box for the sphere centre, then do the identical
    // maximum-distance scan without per-vertex Vector3/getter calls.
    if (!extra && n > 0) {
      const p = g.attributes.position.array;
      let ax=Infinity,ay=Infinity,az=Infinity,bx=-Infinity,by=-Infinity,bz=-Infinity;
      for(let i=0;i<p.length;i+=3){
        const x=p[i],y=p[i+1],z=p[i+2];
        ax=Math.min(ax,x);ay=Math.min(ay,y);az=Math.min(az,z);
        bx=Math.max(bx,x);by=Math.max(by,y);bz=Math.max(bz,z);
      }
      if(Number.isFinite(ax+ay+az+bx+by+bz)){
        const box=g.boundingBox=new THREE.Box3(new THREE.Vector3(ax,ay,az),new THREE.Vector3(bx,by,bz));
        const center=box.getCenter(new THREE.Vector3());let radiusSq=0;
        for(let i=0;i<p.length;i+=3){
          const dx=center.x-p[i],dy=center.y-p[i+1],dz=center.z-p[i+2];
          radiusSq=Math.max(radiusSq,dx*dx+dy*dy+dz*dz);
        }
        g.boundingSphere=new THREE.Sphere(center,Math.sqrt(radiusSq));
        return g;
      }
    }
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
const Z2 = [0, 0];
const MB_POOL = new Map(), EMPTY_F32 = new Float32Array(0);
let MB_POOL_BYTES = 0;
function mbRecycle(cap, arrs) {
  const bytes = cap * 48;
  if (MB_POOL_BYTES + bytes > 48e6) return;               // 池子最多留约 48 MB，超出的交给 GC
  let bin = MB_POOL.get(cap); if (!bin) MB_POOL.set(cap, bin = []);
  if (bin.length >= 6) return;
  bin.push(arrs); MB_POOL_BYTES += bytes;
}
export const AX = [1, 0, 0], AY = [0, 1, 0], AZ = [0, 0, 1], NY = [0, -1, 0];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const neg = (a) => [-a[0], -a[1], -a[2]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 车站/线路局部坐标系：u 沿前向 f，v 沿右向 r（与 layout.js 一致）
export function frameOf(x, z, h) {
  const fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
  return { x, z, h, fx, fz, rx, rz, W: (u, v, y = 0) => [x + fx * u + rx * v, y, z + fz * u + rz * v], P: (u, v) => [x + fx * u + rx * v, z + fz * u + rz * v],
    L: (px, pz) => ({ u: (px - x) * fx + (pz - z) * fz, v: (px - x) * rx + (pz - z) * rz }), F: [fx, 0, fz], R: [rx, 0, rz] };
}
// 局部坐标系中的盒体 u0..u1 × v0..v1 × y0..y1
export function fbox(mb, F, u0, u1, v0, v1, y0, y1, cl, e = 0, skip = 0, uvs = 0) {
  const c = F.W((u0 + u1) / 2, (v0 + v1) / 2, (y0 + y1) / 2);
  mb.obox(c, F.F, AY, F.R, Math.abs(u1 - u0) / 2, Math.abs(y1 - y0) / 2, Math.abs(v1 - v0) / 2, cl, e, skip, uvs);
}

// ---------------- 凸多边形裁剪（xz 平面） ----------------
const area2 = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
export function clipHalf(P, nx, nz, c) {   // 保留 nx*x+nz*z+c >= 0
  const out = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], da = nx * a[0] + nz * a[1] + c, db = nx * b[0] + nz * b[1] + c;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
// 凸多边形 P 减去凸多边形 H → 若干凸多边形
export function convexMinus(P, H) {
  const s = area2(H) > 0 ? 1 : -1, out = [];
  let rem = P;
  for (let i = 0; i < H.length && rem.length >= 3; i++) {
    const a = H[i], b = H[(i + 1) % H.length];
    // 边 a→b 外法线（CCW 时为右侧）
    let nx = (b[1] - a[1]) * s, nz = -(b[0] - a[0]) * s; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const c = -(nx * a[0] + nz * a[1]);
    const outside = clipHalf(rem, nx, nz, c - 1e-7);
    if (outside.length >= 3 && Math.abs(area2(outside)) > 1e-6) out.push(outside);
    rem = clipHalf(rem, -nx, -nz, -c - 1e-7);
  }
  return out;
}
export function polyMinusMany(P, holes) {
  let list = [P];
  for (const H of holes) { const nx = []; for (const p of list) { if (!polyOverlap(p, H)) { nx.push(p); continue; } nx.push(...convexMinus(p, H)); } list = nx; }
  return list;
}
// 包围盒粗判
export function polyOverlap(A, B) {
  let ax0 = Infinity, ax1 = -Infinity, az0 = Infinity, az1 = -Infinity, bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (const p of A) { ax0 = Math.min(ax0, p[0]); ax1 = Math.max(ax1, p[0]); az0 = Math.min(az0, p[1]); az1 = Math.max(az1, p[1]); }
  for (const p of B) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); bz0 = Math.min(bz0, p[1]); bz1 = Math.max(bz1, p[1]); }
  return ax0 < bx1 && bx0 < ax1 && az0 < bz1 && bz0 < az1;
}
export function pointInConvex(P, x, z) {
  const s = area2(P) > 0 ? 1 : -1;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if (((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) * s < 0) return false; }
  return true;
}
// 局部矩形 → 世界多边形
export const rectPoly = (F, u0, u1, v0, v1) => [F.P(u0, v0), F.P(u1, v0), F.P(u1, v1), F.P(u0, v1)];
// 区间减法：[a,b] 减去若干区间
export function subtractIntervals(a, b, gaps) {
  let segs = [[a, b]];
  for (const [g0, g1] of gaps) { const o = []; for (const [s0, s1] of segs) { if (g1 <= s0 || g0 >= s1) { o.push([s0, s1]); continue; } if (g0 > s0) o.push([s0, g0]); if (g1 < s1) o.push([g1, s1]); } segs = o; }
  return segs.filter(s => s[1] - s[0] > 0.01);
}

// ---------------- 材质 ----------------
// 带发光类别的顶点色材质：emit 属性 k>0 时自发光 = 漫反射色 × uE[k]（每个材质实例一组 uE）
// opt.tint：实例色只作用于 tint=1 的顶点（远景车厢线路色带、乘客衣服）
export function emitMat(params = {}, opt = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05, ...params });
  const uE = new Float32Array(24); uE[1] = 1;
  m.userData.uE = uE;
  const tint = !!opt.tint, riders = !!opt.riders;
  if (riders) m.userData.cabinCount = { value: 0 };
  m.onBeforeCompile = function (sh) {
    sh.uniforms.uE = { value: this.userData.uE };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float emit;\nvarying float vEmit;' + (tint ? '\nattribute float tint;' : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmit = emit;');
    if (riders) {
      // 同一批实例中先写车上乘客、再写站台乘客。车上部分接受客室灯，不拆批、不上传额外属性。
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          float cycle=length(instanceMatrix[1].xyz)-1.0;
          float stepPhase=abs(cycle)<.0095 ? cycle*sign(position.x) : 0.0;
          transformed.z+=stepPhase*(22.0*max(0.0,.84-position.y)-16.0*step(.20,abs(position.x))*max(0.0,1.4-position.y));
        #endif
      `);
      sh.uniforms.uCabinCount = this.userData.cabinCount;
      sh.vertexShader = 'uniform int uCabinCount;\n' + sh.vertexShader.replace('vEmit = emit;', 'vEmit = gl_InstanceID < uCabinCount ? 1.0 : emit;');
    }
    if (tint) sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', 'vColor = vec3(1.0);\nvColor *= color;\n#ifdef USE_INSTANCING_COLOR\nvColor.xyz *= mix(vec3(1.0), instanceColor.xyz, tint);\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vEmit;\nuniform float uE[24];')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{ int ki = int(vEmit + 0.5); if (ki > 0) totalEmissiveRadiance += diffuseColor.rgb * uE[ki]; }');
    // r170's actual linked environment variant, not a user-visible quality setting.
    // No-environment shaders keep the original 2401 code; lighting changes keep Three's existing variant policy.
    if (sh.envMap === true) exactZeroPBR(sh,{emissiveGuard:true});
  };
  m.customProgramCacheKey = () => 'metroEmitZ1' + (tint ? 'T' : '') + (riders ? 'R' : '');
  return m;
}
// 所有对象加入地下层（同时保留默认层）
export function toLayers(o, ugOnly = false) {
  o.traverse(c => { if (ugOnly) c.layers.set(LAYER_UG); else c.layers.enable(LAYER_UG); });
  return o;
}

// ---------------- 程序化纹理 ----------------
const TEX = {};
const rnd = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
function canvasTex(key, w, h, draw, opt = {}) {
  if (TEX[key]) return TEX[key];
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = opt.aniso || 4;
  if (opt.noMip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  return (TEX[key] = t);
}
const speckle = (g, w, h, n, r, cols, seed) => { const R = rnd(seed); for (let i = 0; i < n; i++) { g.fillStyle = cols[(R() * cols.length) | 0]; const s = 0.6 + R() * r; g.fillRect(R() * w, R() * h, s, s); } };
// 花岗岩地砖：纹理 1 张 = 2.4 m × 2.4 m（0.8 m 砖 3×3）
export const texGranite = () => canvasTex('granite', 512, 512, (g, w, h) => {
  g.fillStyle = '#d4d2cc'; g.fillRect(0, 0, w, h);
  const R = rnd(7);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const k = 0.94 + R() * 0.1; g.fillStyle = `rgb(${212 * k | 0},${210 * k | 0},${204 * k | 0})`; g.fillRect(i * w / 3, j * h / 3, w / 3, h / 3); }
  speckle(g, w, h, 9000, 1.6, ['#9b9993', '#b8b6b0', '#efeee9', '#7e7c78', '#c9c2b6'], 3);
  // Satin stone, with a broad, seamless softbox and an edge bevel.
  const glint=g.createLinearGradient(0,0,w,0);
  for(const [u,v] of [[0,0],[.23,.075],[.42,.19],[.49,.31],[.56,.19],[.76,.075],[1,0]])glint.addColorStop(u,'rgba(250,253,255,'+v+')');
  g.fillStyle=glint;g.fillRect(0,0,w,h);
  g.fillStyle='#fff9eb91';
  for(let i=0;i<3;i++){g.fillRect(i*w/3+1,0,2,h);g.fillRect(0,i*h/3+1,w,2)}
  g.strokeStyle = '#878785'; g.lineWidth = 1.65;
  for (let i = 0; i <= 3; i++) { g.beginPath(); g.moveTo(i * w / 3, 0); g.lineTo(i * w / 3, h); g.stroke(); g.beginPath(); g.moveTo(0, i * h / 3); g.lineTo(w, i * h / 3); g.stroke(); }
}, { aniso: 8 });
// 墙面搪瓷钢板：1 张 = 2.4 m × 2.4 m（板 1.2 × 1.2）
export const texWall = () => canvasTex('wallp', 256, 256, (g, w, h) => {
  g.fillStyle = '#f1f0ec'; g.fillRect(0, 0, w, h);
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0.05)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const sheen=g.createLinearGradient(0,0,0,h/2);
  sheen.addColorStop(0,'#2d3d5238');sheen.addColorStop(.04,'#b6c3ce31');
  sheen.addColorStop(.19,'#ffffffc8');sheen.addColorStop(.55,'#fffefa2e');sheen.addColorStop(1,'#50667a20');
  for(const y of [0,h/2]){g.save();g.translate(0,y);g.fillStyle=sheen;g.fillRect(0,0,w,h/2);g.restore()}
  g.strokeStyle = '#a5a7a9'; g.lineWidth = 2.2;
  for (const x of [0, w / 2, w]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (const y of [0, h / 2, h]) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
});
// 铝条形吊顶：1 张 = 2.4 m（条宽 0.15）
export const texCeil = () => canvasTex('ceil', 256, 256, (g, w, h) => {
  g.fillStyle = '#d9dcdf'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#c3c7cb' : '#e4e6e8'; g.fillRect(i * w / 16, 0, w / 16 - 3, h); g.fillStyle = '#4b5157'; g.fillRect(i * w / 16 + w / 16 - 3, 0, 3, h);
    g.fillStyle='#f6f7f7';g.fillRect(i*16,0,2,h);g.fillStyle='#838991';g.fillRect(i*16+11,0,2,h); }
});
// 盾构管片：u 方向 1 张 = 2 环（每环 1.5 m），v 方向 = 整圈；每环 6 块错缝拼装，螺栓手孔
export const texLining = () => canvasTex('lining', 512, 512, (g, w, h) => {
  g.fillStyle = '#9a9890'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 14000, 1.4, ['#8a8880', '#a8a69e', '#7f7d76', '#b2b0a8'], 11);
  const R = rnd(5);
  for (let ring = 0; ring < 2; ring++) {
    const x0 = ring * w / 2;
    for (let k = 0; k < 6; k++) { const k2 = 0.92 + R() * 0.14; g.fillStyle = `rgba(${150 * k2 | 0},${148 * k2 | 0},${140 * k2 | 0},0.35)`; g.fillRect(x0, ((k + ring * 0.5) / 6) * h, w / 2, h / 6); }
    g.fillStyle = '#4f4d48'; g.fillRect(x0, 0, 3, h);
    for (let k = 0; k < 6; k++) {
      const y = (((k + ring * 0.5) / 6) % 1) * h; g.fillRect(x0, y - 1, w / 2, 2);
      for (const yy of [y + h / 24, y + h / 12 + h / 24]) for (const xx of [x0 + 26, x0 + w / 2 - 34]) { g.fillStyle = '#5d5b55'; g.fillRect(xx, yy % h, 9, 14); g.fillStyle = '#4f4d48'; }
    }
  }
  // 渗水痕迹（极淡）
  for (let i = 0; i < 6; i++) { const x = R() * w, y = R() * h * 0.4 + h * 0.5; const gr = g.createLinearGradient(x, y, x, y + 80); gr.addColorStop(0, 'rgba(70,70,60,0.18)'); gr.addColorStop(1, 'rgba(70,70,60,0)'); g.fillStyle = gr; g.fillRect(x, y, 10 + R() * 18, 80); }
}, { aniso: 8 });
// 清水混凝土（模板拼缝 + 对拉螺栓孔）：1 张 = 4.8 m
export const texConcrete = () => canvasTex('conc', 256, 256, (g, w, h) => {
  g.fillStyle = '#a7a59e'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 5000, 1.3, ['#999790', '#b3b1aa', '#8f8d86'], 21);
  g.strokeStyle = 'rgba(70,70,64,0.5)'; g.lineWidth = 1.5;
  for (const x of [0, w / 2]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (const y of [0, h / 4, h / 2, 3 * h / 4]) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  g.fillStyle = 'rgba(60,60,55,0.6)'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(w / 8 + i * w / 4, h / 8 + j * h / 4, 2.2, 0, 7); g.fill(); }
});
// 扶梯踏步（纵向槽 + 黄色边线）：v 方向 1 张 = 4 级（0.4 m/级）
export const texSteps = () => canvasTex('steps', 128, 256, (g, w, h) => {
  g.fillStyle = '#5a5e62'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 4) { g.fillStyle = '#7a7f84'; g.fillRect(x, 0, 2, h); }
  for (let k = 0; k < 4; k++) { const y = k * h / 4; g.fillStyle = '#e8c21a'; g.fillRect(0, y, w, 7); g.fillRect(0, y, 7, h / 4); g.fillRect(w - 7, y, 7, h / 4); g.fillStyle = '#2b2e31'; g.fillRect(0, y + h / 4 - 3, w, 3); }
});
// 黄色盲道 / 安全线（u = 沿站台）
export const texTactile = () => canvasTex('tactileM', 128, 128, (g, w, h) => {
  g.fillStyle = '#e3b318'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#c99c10'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(w / 8 + i * w / 4, h / 8 + j * h / 4, 8, 0, 7); g.fill(); }
  g.fillStyle = '#f2c63a'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(w / 8 + i * w / 4 - 2, h / 8 + j * h / 4 - 2, 5, 0, 7); g.fill(); }
});
// 窗带（远景车厢）
export const texWindowBand = () => canvasTex('winband', 256, 32, (g, w, h) => { g.fillStyle = '#1b2731'; g.fillRect(0, 0, w, h); });

// ---------------- 文字纹理工具 ----------------
export function fontReady() { return typeof document !== 'undefined' && document.fonts ? document.fonts.ready : Promise.resolve(); }
export function fitText(g, text, x, y, maxW, font, size, align = 'center') {
  let s = size; g.font = `${font.replace('SIZE', s)}`; while (g.measureText(text).width > maxW && s > 8) { s -= 2; g.font = `${font.replace('SIZE', s)}`; }
  g.textAlign = align; g.fillText(text, x, y); return s;
}
// 站名拼音（站名用字的小词典；按两字一词连写，首字母大写）
export const PY = {步:'bu',行:'xing',街:'jie',双:'shuang',溪:'xi',兰:'lan',亭:'ting',莲:'lian',怡:'yi',景:'jing',松:'song',融:'rong',财:'cai',富:'fu', 二:'er', 名:'ming',晨:'chen', 辰:'chen', 长:'chang', 泉:'quan', 浣:'huan', 润:'run', 翡:'fei', 翠:'cui', 航:'hang', 苗:'miao', 王: 'wang', 家: 'jia', 镇: 'zhen', 教: 'jiao', 区: 'qu', 湾: 'wan', 岸: 'an', 西: 'xi', 城: 'cheng', 青: 'qing', 年: 'nian', 路: 'lu', 凤: 'feng', 凰: 'huang', 山: 'shan', 和: 'he', 平: 'ping', 门: 'men', 鼓: 'gu', 楼: 'lou', 东: 'dong', 国: 'guo', 贸: 'mao', 环: 'huan', 市: 'shi', 一: 'yi', 医: 'yi', 院: 'yuan', 高: 'gao', 铁: 'tie', 站: 'zhan', 民: 'min', 中: 'zhong', 心: 'xin', 北: 'bei', 南: 'nan', 滨: 'bin', 江: 'jiang', 世: 'shi', 纪: 'ji', 大: 'da', 道: 'dao', 万: 'wan', 象: 'xiang', 央: 'yang', 公: 'gong', 园: 'yuan', 奥: 'ao', 体: 'ti', 郊: 'jiao', 理: 'li', 工: 'gong', 学: 'xue', 府: 'fu', 桥: 'qiao', 文: 'wen', 昌: 'chang', 会: 'hui', 展: 'zhan', 新: 'xin', 华: 'hua', 湖: 'hu', 科: 'ke', 技: 'ji', 港: 'gang', 空: 'kong', 机: 'ji', 场: 'chang', 欢: 'huan', 乐: 'le', 谷: 'gu', 剧: 'ju', 光: 'guang', 明: 'ming', 车: 'che', 辆: 'liang', 段: 'duan',
  书: 'shu', 香: 'xiang', 花: 'hua', 枫: 'feng', 林: 'lin', 丹: 'dan', 桂: 'gui', 小: 'xiao', 桃: 'tao',
  里: 'li', 碧: 'bi', 水: 'shui', 天: 'tian', 元: 'yuan', 百: 'bai', 合: 'he', 庭: 'ting', 创: 'chuang',
  前: 'qian', 广: 'guang', 弘: 'hong', 毅: 'yi', 锦: 'jin', 清: 'qing', 风: 'feng', 村: 'cun', 苑: 'yuan', 仓: 'cang', 储: 'chu', 珠: 'zhu',
  宝: 'bao', 塔: 'ta', 岗: 'gang', 开: 'kai', 发: 'fa', 汽: 'qi', 配: 'pei', 海: 'hai', 德: 'de',
  玉: 'yu', 带: 'dai', 晓: 'xiao', 金: 'jin', 悦: 'yue', 公: 'gong', 馆: 'guan', 李: 'li', 庄: 'zhuang',
  物: 'wu', 流: 'liu', 阳: 'yang', 保: 'bao', 税: 'shui', 安: 'an', 居: 'ju', 后: 'hou', 稻: 'dao' };
export function pinyin(name) {
  const sy = [...name].map(c => PY[c] || '');
  const words = []; for (let i = 0; i < sy.length; i += (sy.length === 3 ? 3 : 2)) words.push(sy.slice(i, i + (sy.length === 3 ? 3 : 2)).join(''));
  return words.filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}
