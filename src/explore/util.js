// 游览模式公用小工具
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapA = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
export const lerpAngle = (a, b, t) => a + wrapA(b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** 确定性随机数 */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 前向 / 右向（与全局约定一致：f=(sin h, cos h)，r=(-cos h, sin h)） */
export const fwd = (h) => ({ x: Math.sin(h), z: Math.cos(h) });
export const right = (h) => ({ x: -Math.cos(h), z: Math.sin(h) });
/** 世界点 → 以 (x,z,h) 为原点的局部坐标 {f, r}（前、右） */
export function toLocal(ox, oz, h, x, z) {
  const dx = x - ox, dz = z - oz, s = Math.sin(h), c = Math.cos(h);
  return { f: dx * s + dz * c, r: -dx * c + dz * s };
}
export function fromLocal(ox, oz, h, f, r) {
  const s = Math.sin(h), c = Math.cos(h);
  return { x: ox + s * f - c * r, z: oz + c * f + s * r };
}
/** 圆（玩家）与 OBB 的穿透：返回 {nx,nz,depth} 或 null（n 指向圆心外侧） */
export function circleObb(x, z, rad, o) {
  const l = toLocal(o.x, o.z, o.h, x, z);
  const hl = o.len / 2, hw = o.wid / 2;
  const cf = clamp(l.f, -hl, hl), cr = clamp(l.r, -hw, hw);
  let df = l.f - cf, dr = l.r - cr;
  let d = Math.hypot(df, dr);
  if (d > rad) return null;
  let nf, nr, depth;
  if (d < 1e-6) { // 圆心在盒内：沿最近边推出
    const pf = hl - Math.abs(l.f), pr = hw - Math.abs(l.r);
    if (pf < pr) { nf = Math.sign(l.f) || 1; nr = 0; depth = pf + rad; } else { nf = 0; nr = Math.sign(l.r) || 1; depth = pr + rad; }
  } else { nf = df / d; nr = dr / d; depth = rad - d; }
  const s = Math.sin(o.h), c = Math.cos(o.h);
  return { nx: s * nf - c * nr, nz: c * nf + s * nr, depth };
}
export const fmtMoney = (v) => (Math.round(v * 10) / 10).toFixed(v % 1 ? 1 : 0);
