// 无轨电车接触线站区偏移与连续线形。纯数据、无依赖，铺线和杆头检测共用。
const RAMP = 34, FLAT = 13, MAX = 2.6, KEEP = 3.6;
const DEFAULT_HALF = 0.3, DEFAULT_HEIGHT = 5.75;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sm = (t) => t * t * (3 - 2 * t);
const sAt = (pts, cum, k) => Number.isFinite(cum && cum[k]) ? cum[k] : (Number.isFinite(pts[k].s) ? pts[k].s : k);

/**
 * 各站的连续线形数据。off 是接触线在该站向右（站台侧）的偏移量（米）。
 * 除旧有的 { s, off } 外，还返回 stopId 及站址处的中心点/右法向，供车辆和杆头查询共用。
 */
export function wireStops(city, pts, stopAt, cum) {
  const out = [];
  if (!pts || pts.length < 2) return out;
  let i = 0;
  const sOf = (k) => sAt(pts, cum, k);
  const ordered = [...(stopAt || [])].filter(sa => Number.isFinite(sa.s)).sort((a, b) => a.s - b.s);
  for (const sa of ordered) {
    const st = city.stops[sa.stopId]; if (!st) continue;
    while (i < pts.length - 2 && sOf(i + 1) <= sa.s) i++;
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
    if (l < 1e-6) continue;
    const s0 = sOf(i), s1 = sOf(i + 1), t = clamp((sa.s - s0) / (s1 - s0 || 1), 0, 1);
    const x = a.x + dx * t, z = a.z + dz * t, y = (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t;
    const nx = -dz / l, nz = dx / l;
    const lat = (st.x - x) * nx + (st.z - z) * nz;
    out.push({ s: sa.s, off: clamp(lat - KEEP, 0, MAX), stopId: sa.stopId, x, y, z, h: Math.atan2(dx, dz), nx, nz });
  }
  return out;
}

/** 里程 s 处接触线向右的偏移（米）。 */
export function wireShift(stops, s) {
  let v = 0;
  if (!Number.isFinite(s)) return v;
  for (const stop of stops || []) {
    const d = Math.abs(s - stop.s);
    if (d >= RAMP) continue;
    const w = d <= FLAT ? 1 : sm(1 - (d - FLAT) / (RAMP - FLAT));
    if (stop.off * w > v) v = stop.off * w;
  }
  return v;
}

function normalBetween(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
  return l < 1e-6 ? null : { x: -dz / l, z: dx / l };
}

/** 折点两侧共享的 miter 法向；限制尖角放大，且所有相邻段使用完全相同的结果。 */
function vertexNormal(pts, index) {
  let i = index - 1, prev = null, next = null;
  while (i >= 0 && !(prev = normalBetween(pts[i], pts[index]))) i--;
  i = index + 1;
  while (i < pts.length && !(next = normalBetween(pts[index], pts[i]))) i++;
  if (!prev) return next ? { ...next, scale: 1 } : { x: 1, z: 0, scale: 1 };
  if (!next) return { ...prev, scale: 1 };
  let x = prev.x + next.x, z = prev.z + next.z, l = Math.hypot(x, z);
  if (l < 1e-6) return { ...next, scale: 1 };
  x /= l; z /= l;
  const den = x * next.x + z * next.z;
  return { x, z, scale: Math.abs(den) > 1e-6 ? clamp(1 / den, -4, 4) : 1 };
}

/** 单个路线顶点的接触线世界坐标。right/left 名称按车辆行驶方向划分。 */
export function wireVertex(pts, index, stops = [], options = {}) {
  const p = pts[index], half = options.half ?? DEFAULT_HALF, height = options.height ?? DEFAULT_HEIGHT;
  const n = vertexNormal(pts, index), shift = wireShift(stops, sAt(pts, options.cum, index));
  const at = (off) => ({ x: p.x + n.x * off * n.scale, y: (p.y || 0) + height, z: p.z + n.z * off * n.scale });
  const center = at(shift);
  return { s: sAt(pts, options.cum, index), center, right: at(shift + half), left: at(shift - half) };
}

/** 将逐段折线变成共用顶点的连续接触线；相邻段端点不会出现缝隙或各自偏移。 */
export function wirePath(pts, stops = [], options = {}) {
  return (pts || []).map((_, i) => wireVertex(pts, i, stops, options));
}

const lerpPoint = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/**
 * 按里程采样与 wirePath 完全一致的两根接触线。只计算所在段的两个顶点，适合逐帧调用。
 * options.cum 可传 traffic 的累计里程；返回 { left, right, center, index, t, s }。
 */
export function sampleWirePair(pts, stops = [], s = 0, options = {}) {
  if (!pts || pts.length < 2 || !Number.isFinite(s)) return null;
  const cum = options.cum, last = pts.length - 1, end = sAt(pts, cum, last), start = sAt(pts, cum, 0);
  // 首末端按原切线外推，不能 clamp 到首末点：车在线路起点时杆头位于负里程，
  // 钳制会把目标线错误地放到车头前方，造成虚假脱线。
  const target = s;
  let lo = 0, hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (sAt(pts, cum, mid) <= target) lo = mid; else hi = mid;
  }
  // 重复里程时向后找非零段，避免除零并稳定通过重复顶点。
  let i = Math.min(lo, last - 1);
  while (i < last - 1 && sAt(pts, cum, i + 1) <= sAt(pts, cum, i)) i++;
  const s0 = sAt(pts, cum, i), s1 = sAt(pts, cum, i + 1), t = (target - s0) / (s1 - s0 || 1);
  const a = wireVertex(pts, i, stops, options), b = wireVertex(pts, i + 1, stops, options);
  return { left: lerpPoint(a.left, b.left, t), right: lerpPoint(a.right, b.right, t), center: lerpPoint(a.center, b.center, t), index: i, t, s: target };
}
