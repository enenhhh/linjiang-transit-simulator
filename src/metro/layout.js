import { checkPlan } from '../startup_checks.js';
// 地铁双线轨道布置 + 道岔/渡线 + 站台/屏蔽门 + 车站结构布局 + 步行连通图（纯数据，无 three，可在 node 中运行）
// 坐标：x 向东、z 向南、y 向上（米）。航向 h = atan2(dx, dz)：h=0 朝 +z；前向 f=(sin h, cos h)，右向 r=(-cos h, sin h)。
// 右侧行车：dir=+1 列车沿 s 增大方向运行在 '+' 股道（中心线右侧，off>0）；dir=-1 沿 s 减小运行在 '-' 股道（off<0）。
import { CONSIST } from './train.js';
import { AIRPORT_LINE, AIRPORT_FAST_NAMES, BYPASS_FAN, bypassRanges, bypassGap } from './airport10.js';
import { LIFT, towerLift } from './lift.js';

export const PLAT = { len: 120, floor: 1.08, edge: 1.6, stopGap: 1.0 };      // 站台长、站台面高于轨面、轨道中心→站台边缘、车头距出站端
export const OFF = { viaduct: 2.1, tunnel: 7.0, xoverUG: 2.5 };                // 横向偏移（线路中心 → 股道中心）
export const LT = 120;                                                        // 地下 S 形过渡长度
export const XO = { frogNo: 9, R: 200, divergingSpeed: 35 / 3.6 };            // 9 号道岔：导曲线半径约 200 m，侧向 35 km/h
export const CONC_Y = -8;                                                     // 地下站站厅层地坪
export const TUNNEL = { od: 6.2, center: 1.55 };                              // 盾构外径、隧道中心高于轨面
const EL_CONC_Y = 6.0;                                                        // 高架站站厅层地坪
const ESC_TAN = Math.tan(30 * Math.PI / 180), STAIR_TAN = 0.5;
const SC = (t) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, t)))) / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const ub = (arr, v, lo = 0, hi = arr.length) => { while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return lo; };

// ---------------- 中心线 ----------------
class Center {
  constructor(track) {
    const n = track.length;
    this.n = n; this.s = new Float64Array(n); this.x = new Float64Array(n); this.y = new Float64Array(n); this.z = new Float64Array(n); this.h = new Float64Array(n);
    track.forEach((p, i) => { this.s[i] = p.s; this.x[i] = p.x; this.y[i] = p.y; this.z[i] = p.z; this.h[i] = p.h; });
    this.length = this.s[n - 1];
  }
  idx(s) { const i = Math.max(0, Math.min(this.n - 2, ub(this.s, s) - 1)); return [i, Math.max(0, Math.min(1, (s - this.s[i]) / (this.s[i + 1] - this.s[i] || 1)))]; }
  at(s) {
    const [i, t] = this.idx(s);
    const dx = this.x[i + 1] - this.x[i], dz = this.z[i + 1] - this.z[i], h = Math.atan2(dx, dz);
    return { x: lerp(this.x[i], this.x[i + 1], t), y: lerp(this.y[i], this.y[i + 1], t), z: lerp(this.z[i], this.z[i + 1], t), h, fx: Math.sin(h), fz: Math.cos(h), rx: -Math.cos(h), rz: Math.sin(h) };
  }
}

// ---------------- 股道 ----------------
// 沿线路中心线 s 参数化；d 为本股道弧长（沿 +s 方向累计）
export class Track {
  constructor(line, id, C, off, vmax) {
    this.lineId = line.id; this.id = id; this.elem = `${line.id}:${id}`; this.dir = id === '+' ? 1 : -1;
    const n = C.n; this.n = n; this.C = C;
    this.s = C.s; this.off = off;
    this.x = new Float64Array(n); this.y = new Float64Array(n); this.z = new Float64Array(n); this.d = new Float64Array(n);
    this.k = new Float64Array(n); this.cant = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = C.x[Math.max(0, i - 1)], b = C.x[Math.min(n - 1, i + 1)], c = C.z[Math.max(0, i - 1)], e = C.z[Math.min(n - 1, i + 1)];
      const h = Math.atan2(b - a, e - c);
      this.x[i] = C.x[i] - Math.cos(h) * off[i]; this.z[i] = C.z[i] + Math.sin(h) * off[i]; this.y[i] = C.y[i];
      if (i) this.d[i] = this.d[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.y[i] - this.y[i - 1], this.z[i] - this.z[i - 1]);
    }
    // 曲率（dh/dd，>0 左转）与超高（cant，米，0.12 封顶；按该点限速 11.8V²/R）
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 3), i1 = Math.min(n - 1, i + 3);
      if (i1 - i0 < 2) continue;
      const h0 = Math.atan2(this.x[i0 + 1] - this.x[i0], this.z[i0 + 1] - this.z[i0]), h1 = Math.atan2(this.x[i1] - this.x[i1 - 1], this.z[i1] - this.z[i1 - 1]);
      let dh = h1 - h0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
      const dd = (this.d[i1] + this.d[i1 - 1]) / 2 - (this.d[i0] + this.d[i0 + 1]) / 2;
      this.k[i] = dd > 0 ? dh / dd : 0;
      const R = 1 / Math.max(1e-6, Math.abs(this.k[i])), V = Math.min(vmax, Math.sqrt(0.6 * R)) * 3.6;
      this.cant[i] = R > 4000 ? 0 : Math.min(0.12, 11.8 * V * V / R / 1000);
    }
    this.length = this.d[n - 1];
  }
  // 中心线 s → 股道点
  at(s) {
    const [i, t] = this.C.idx(s), j = i + 1;
    const x = lerp(this.x[i], this.x[j], t), z = lerp(this.z[i], this.z[j], t), y = lerp(this.y[i], this.y[j], t);
    const dd = this.d[j] - this.d[i] || 1, h = Math.atan2(this.x[j] - this.x[i], this.z[j] - this.z[i]);
    return { x, y, z, h, grade: (this.y[j] - this.y[i]) / dd, curvature: lerp(this.k[i], this.k[j], t), cant: lerp(this.cant[i], this.cant[j], t), off: lerp(this.off[i], this.off[j], t), d: lerp(this.d[i], this.d[j], t), s };
  }
  dAtS(s) { const [i, t] = this.C.idx(s); return lerp(this.d[i], this.d[i + 1], t); }
  sAtD(d) { const i = Math.max(0, Math.min(this.n - 2, ub(this.d, d) - 1)); return lerp(this.s[i], this.s[i + 1], Math.max(0, Math.min(1, (d - this.d[i]) / (this.d[i + 1] - this.d[i] || 1)))); }
  pointAtD(d) { return this.at(this.sAtD(d)); }
}

// ---------------- 列车行进路径（可跨渡线） ----------------
// 由若干 piece 组成：{elem, kind:'main'|'diag', track?, xo?, i0, i1, d0, d1, s0, s1, dirS(+1/-1 沿 s 方向)}
// 仅给整条路径为单段、且 distOf 沿行进方向单调的不可变几何做标记。
// 段内插值单调；再检查 t=1 时的浮点结果不越过下一顶点，保证跨段也单调。
const orderedSinglePaths = new WeakSet();
function hasOrderedInverse({ pieces, n, d, s }) {
  const p = pieces[0];
  if (pieces.length !== 1 || n < 2 || p.i0 !== 0 || p.i1 !== n - 1 ||
      (p.dirS !== 1 && p.dirS !== -1) || !Number.isFinite(d[n - 1])) return false;
  for (let i = 1; i < n; i++) {
    const ds = (s[i] - s[i - 1]) * p.dirS;
    if (!(ds > 0 && Number.isFinite(ds) && d[i] > d[i - 1]) ||
        lerp(d[i - 1], d[i], 1) !== d[i]) return false;
  }
  return true;
}

export class TrackPath {
  constructor(lineId, pts, pieces, meta = {}) {
    this.lineId = lineId; this.meta = meta;
    const n = pts.length; this.n = n;
    this.x = new Float64Array(n); this.y = new Float64Array(n); this.z = new Float64Array(n); this.s = new Float64Array(n);
    this.k = new Float64Array(n); this.cant = new Float64Array(n); this.d = new Float64Array(n); this.piece = new Int32Array(n);
    pts.forEach((p, i) => { this.x[i] = p.x; this.y[i] = p.y; this.z[i] = p.z; this.s[i] = p.s; this.k[i] = p.k; this.cant[i] = p.cant; this.piece[i] = p.piece; if (i) this.d[i] = this.d[i - 1] + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y, p.z - pts[i - 1].z); });
    this.pieces = pieces; this.byElement = new Map();
    for (const P of pieces) {
      P.d0 = this.d[P.i0]; P.d1 = this.d[P.i1];
      const same=this.byElement.get(P.elem);
      if(same)same.push(P);else this.byElement.set(P.elem,[P]);
    }
    this.length = this.d[n - 1];
    if (hasOrderedInverse(this)) orderedSinglePaths.add(this);
    // Immutable geometry. A 16 m bucket identifies the preceding sample;
    // always resolve against actual arc lengths, including repeated stations
    // and unevenly spaced curve vertices. No rounding of the queried pose.
    const size = Math.floor(this.length / 16) + 1;
    const bins = this._arcBins = new (n <= 65536 ? Uint16Array : Uint32Array)(size);
    for (let b = 0, i = 0; b < size; b++) {
      while (i < n - 2 && this.d[i + 1] <= b * 16) i++;
      bins[b] = i;
    }
  }
  get orderedSinglePiece() {
    return orderedSinglePaths.has(this) && this.distOf === TrackPath.prototype.distOf ? this.pieces[0] : null;
  }
  _i(d) {
    if (!(d >= 0)) return 0; // covers NaN as in upper_bound
    const end = this.n - 2;
    if (d >= this.length) return end;
    let i = this._arcBins[Math.floor(d / 16)];
    while (i < end && this.d[i + 1] <= d) i++;
    return i;
  }
  // Dynamics need only the original interpolated curvature and altitude at
  // the train centre. Avoid synthesising yaw, cant and pitch for these probes.
  dynamicsAt(d,out,referenceGrade=false) {
    const i=this._i(d), j=i+1, u=(d-this.d[i])/(this.d[j]-this.d[i]||1);
    out.curvature=lerp(this.k[i],this.k[j],u);out.y=lerp(this.y[i],this.y[j],u);
    // The offline reference ATO also needs the exact local gradient; live
    // dynamics still use the train-length averaged grade. No full yaw/pitch/pose.
    if(referenceGrade)out.grade=(this.y[j]-this.y[i])/(Math.hypot(this.x[j]-this.x[i],this.z[j]-this.z[i])||1);
    return out;
  }
  // 车体坡度、轨道占用等只需要一个标量。和 pointAt 完全相同的端点外推，
  // 不生成整个位姿，也不用为每个车头/车尾各算两次 atan2。
  _scalarAt(values, d) {
    const i = this._i(d), t = (d - this.d[i]) / (this.d[i + 1] - this.d[i] || 1);
    return lerp(values[i], values[i + 1], t);
  }
  yAt(d) { return this._scalarAt(this.y, d); }
  sAtPath(d) { return this._scalarAt(this.s, d); }
  // One monotone pass builds a speed profile every 2.5 m. No freshly allocated
  // full xyz/cant/atan2 pose or binary search for each sample. Read the exact
  // same interval/u/piece as pointAt, including duplicate/end point handling.
  profileSampleAt(d,out) {
    let i=out.i??0;
    if(d<this.d[i])i=this._i(d);
    else while(i<this.n-2 && d>=this.d[i+1])i++;
    const j=i+1,t=(d-this.d[i])/(this.d[j]-this.d[i]||1);
    out.i=i;out.curvature=lerp(this.k[i],this.k[j],t);out.s=lerp(this.s[i],this.s[j],t);
    out.piece=this.pieces[this.piece[j]];return out;
  }
  // Position-only probe, identical interpolation and end extrapolation to
  // pointAt(). Distance culling does not need heading, pitch, grade or cant.
  positionAt(d,out) {
    const i=this._i(d), j=i+1, t=(d-this.d[i])/(this.d[j]-this.d[i]||1);
    out.x=this.x[i]+(this.x[j]-this.x[i])*t;
    out.y=this.y[i]+(this.y[j]-this.y[i])*t;
    out.z=this.z[i]+(this.z[j]-this.z[i])*t; return out;
  }
  // 路径距离 d → 位置/航向（行进方向）/俯仰/坡度/曲率（行进方向，>0 左转）/超高/所在元素
  pointAt(d) {
    let i = this._i(d); const j = i + 1, L = this.d[j] - this.d[i] || 1, t = (d - this.d[i]) / L;
    const dx = this.x[j] - this.x[i], dy = this.y[j] - this.y[i], dz = this.z[j] - this.z[i], hz = Math.hypot(dx, dz) || 1;
    const P = this.pieces[this.piece[j]];
    return { x: this.x[i] + dx * t, y: this.y[i] + dy * t, z: this.z[i] + dz * t, h: Math.atan2(dx, dz), pitch: Math.atan2(dy, hz), grade: dy / hz,
      curvature: lerp(this.k[i], this.k[j], t), cant: lerp(this.cant[i], this.cant[j], t), s: lerp(this.s[i], this.s[j], t), elem: P.elem, piece: P };
  }
  pieceAt(d) { return this.pieces[this.piece[this._i(d) + 1]]; }
  // 元素 elem 上中心线里程 s 对应的路径距离（从 fromD 起向前找第一个），找不到返回 null
  distOf(elem, s, fromD = -Infinity) {
    const candidates=this.byElement.get(elem); if(!candidates)return null;
    for (const P of candidates) {
      if (P.d1 < fromD) continue;
      const lo = Math.min(P.s0, P.s1), hi = Math.max(P.s0, P.s1);
      if (s < lo - 1e-6 || s > hi + 1e-6) continue;
      // 在 piece 内按 s 单调查找
      let a = P.i0, b = P.i1;
      while (b - a > 1) { const m = (a + b) >> 1; if ((this.s[m] - s) * P.dirS <= 0) a = m; else b = m; }
      const t = Math.max(0, Math.min(1, (s - this.s[a]) / (this.s[b] - this.s[a] || 1)));
      const d = lerp(this.d[a], this.d[b], t);
      if (d >= fromD - 1e-6) return d;
    }
    return null;
  }
  // 区间 [d0,d1] 占用的元素：[{elem, sMin, sMax}]
  occupancy(d0, d1) {
    const out = [];
    for (const P of this.pieces) {
      if (P.d1 < d0 || P.d0 > d1) continue;
      const a = Math.max(d0, P.d0), b = Math.min(d1, P.d1);
      const sa = this._scalarAt(this.s, a), sb = this._scalarAt(this.s, b);
      out.push({ elem: P.elem, sMin: Math.min(sa, sb), sMax: Math.max(sa, sb) });
    }
    return out;
  }
}

// 9 号道岔渡线的横向位移曲线：u∈[0,Lx] → lat∈[0,D]（圆曲线 + 直线 + 圆曲线）
function xoverShape(D, R = XO.R, N = XO.frogNo) {
  const a = Math.atan(1 / N), u1 = R * Math.sin(a), l1 = R * (1 - Math.cos(a)), us = Math.max(0, D - 2 * l1) / Math.tan(a), Lx = 2 * u1 + us;
  const f = (u) => u <= u1 ? R - Math.sqrt(R * R - u * u) : u <= u1 + us ? l1 + (u - u1) * Math.tan(a) : D - (R - Math.sqrt(Math.max(0, R * R - (Lx - u) ** 2)));
  // 辙叉（股道中心线横移达到一个轨距处）
  let uf = 0; for (let u = 0; u <= Lx; u += 0.1) if (f(u) >= 1.435) { uf = u; break; }
  return { Lx, f, frog: uf };
}

// ---------------- 线路布置 ----------------
function buildLine(city, line, M) {
  const C = new Center(line.track);
  const vmax = (line.maxSpeed || (line.express ? 100 : 80)) / 3.6;
  const isTransfer = (S) => S.lines.length > 1;
  const sts = line.stations.map((q, k) => ({ ...q, S: M.stations[q.station], k }));
  const first = sts[0], last = sts[sts.length - 1];
  const holds = [];   // {s0, s1, v}
  const platHalf = (S) => S.kind === 'elevated' ? OFF.viaduct : (isTransfer(S) ? 14 : 12) / 2 + PLAT.edge;
  for (const q of sts) {
    const v = platHalf(q.S);
    let s0 = q.s - PLAT.len / 2 - 5, s1 = q.s + PLAT.len / 2 + 5;
    if (q === first && line.tail.start) s0 = -1;
    if (q === last && line.tail.end) s1 = C.length + 1;
    holds.push({ s0, s1, v, station: q.S.id });
  }
  // 终点站站前交叉渡线（剪刀渡线）
  const switches = [];
  const term = (q, end) => {
    const el = q.S.kind === 'elevated', D = el ? 2 * OFF.viaduct : 2 * OFF.xoverUG, sh = xoverShape(D);
    const sg = end === 'A' ? 1 : -1;   // 区间方向
    const gap = el ? 10 : 5 + LT + 5;   // 站台端 → 渡线
    const sNear = q.s + sg * (PLAT.len / 2 + gap), sFar = sNear + sg * sh.Lx;
    const s0 = Math.min(sNear, sFar), s1 = Math.max(sNear, sFar);
    if (!el) holds.push({ s0: s0 - 5, s1: s1 + 5, v: D / 2 });
    switches.push({ id: `${line.id}:X${end}`, lineId: line.id, kind: 'scissors', end, station: q.S.id, s0, s1, Lx: sh.Lx, D, shape: sh, frogNo: XO.frogNo, divergingSpeed: XO.divergingSpeed, elevated: el });
  };
  term(first, 'A'); term(last, 'B');
  // 基础偏移：盾构 ±7.0，敞口/高架/车辆段 ±2.1；洞口内侧 LT 过渡
  const n = C.n, base = new Float64Array(n), off = new Float64Array(n);
  let lastOpen = -1e9; const dOpen = new Float64Array(n).fill(1e9);
  for (let i = 0; i < n; i++) { if (C.y[i] > -6) lastOpen = C.s[i]; dOpen[i] = C.s[i] - lastOpen; }
  lastOpen = 1e9; for (let i = n - 1; i >= 0; i--) { if (C.y[i] > -6) lastOpen = C.s[i]; dOpen[i] = Math.min(dOpen[i], lastOpen - C.s[i]); }
  for (let i = 0; i < n; i++) base[i] = C.y[i] > -6 ? OFF.viaduct : lerp(OFF.viaduct, OFF.tunnel, SC(dOpen[i] / LT));
  for (let i = 0; i < n; i++) {
    let o = base[i];
    const s = C.s[i];
    for (const H of holds) {
      const d = s < H.s0 ? H.s0 - s : s > H.s1 ? s - H.s1 : 0;
      if (d >= LT) continue;
      const w = d === 0 ? 1 : SC(1 - d / LT);
      o = w * H.v + (1 - w) * o;
    }
    off[i] = o;
  }
  const offP = off, offM = off.map(v => -v);
  const tracks = { '+': new Track(line, '+', C, offP, vmax), '-': new Track(line, '-', C, offM, vmax) };
  // 曲线站的屏蔽门和站台面都是竖直/水平的。站区前后多留一节车长，
  // 让整节车的两个转向架先回正，再驶过屏蔽门；区间用余弦曲线恢复超高。
  // 只改主线的超高，不改曲率、限速和越行线，也不对正在停靠的列车强行改姿态。
  const levelHalf = PLAT.len / 2 + 22, ramp = 85;
  for (const q of sts) {
    const first = C.idx(q.s - levelHalf - ramp)[0], last = C.idx(q.s + levelHalf + ramp)[0] + 1;
    for (let i = first; i <= last; i++) {
      const scale = SC((Math.abs(C.s[i] - q.s) - levelHalf) / ramp);
      tracks['+'].cant[i] *= scale;
      tracks['-'].cant[i] *= scale;
    }
  }
  const fastStops = line.id === AIRPORT_LINE ? new Set(sts.filter(q => AIRPORT_FAST_NAMES.includes(q.S.name)).map(q => q.S.id)) : null;
  const bypass = fastStops ? bypassRanges(sts) : [];
  if (bypass.length) for (const id of ['+', '-']) {
    const offsets = tracks[id].off.map((v,i) => v + (id === '+' ? 1 : -1) * Math.max(0,...bypass.map(r => bypassGap(C.s[i],r))));
    tracks['E'+id] = new Track(line, 'E'+id, C, offsets, vmax);
  }
  // 渡线几何（股道中心线采样，1 m）
  for (const X of switches) {
    const sg = X.end === 'A' ? 1 : -1, sStart = X.end === 'A' ? X.s0 : X.s1;
    X.diagonals = [];
    for (const [from, to] of [['+', '-'], ['-', '+']]) {
      const pts = [], o0 = from === '+' ? X.D / 2 : -X.D / 2, o1 = -o0;
      for (let u = 0; u <= X.Lx + 1e-6; u += 1) {
        const s = sStart + sg * u, c = C.at(s), lat = o0 + (o1 - o0) * X.shape.f(Math.min(u, X.Lx)) / X.D;
        pts.push({ x: c.x + c.rx * lat, y: c.y, z: c.z + c.rz * lat, s, lat });
      }
      // 名称按“从站台侧股道 → 区间侧股道”
      X.diagonals.push({ id: `${X.id}:${from}${to}`, elem: `${X.id}:${from}${to}`, near: from, far: to, pts });
    }
    const cMid = C.at(sStart + sg * X.Lx / 2);
    X.diamond = { x: cMid.x, y: cMid.y, z: cMid.z, s: sStart + sg * X.Lx / 2 };
    X.toes = [{ s: sStart, tracks: ['+', '-'] }, { s: sStart + sg * X.Lx, tracks: ['+', '-'] }];
    X.frogs = [sStart + sg * X.shape.frog, sStart + sg * (X.Lx - X.shape.frog)];
    X.sNear = sStart; X.sFar = sStart + sg * X.Lx;   // 靠站台端 / 靠区间端
    delete X.shape;
  }
  // 站台
  const platforms = [];
  for (const q of sts) {
    const S = q.S, side = S.kind === 'elevated';
    for (const id of ['+', '-']) {
      const T = tracks[id], sgn = id === '+' ? 1 : -1;
      const pSide = side ? sgn : -sgn;   // 站台位于股道 +s 右向量的哪一侧
      const dC = T.dAtS(q.s), dHi = T.dAtS(q.s + PLAT.len / 2), dLo = T.dAtS(q.s - PLAT.len / 2);
      const dMid = (dLo + dHi) / 2, stopPlus = dMid + CONSIST.length / 2, stopMinus = dMid - CONSIST.length / 2;   // 车头停车标（沿股道弧长；列车居中于站台，两端各留约 1 m）
      const pAt = (d, lat) => { const p = T.pointAtD(d); return { x: p.x - Math.cos(p.h) * lat, y: p.y, z: p.z + Math.sin(p.h) * lat, h: p.h }; };
      const yFloor = C.at(q.s).y + PLAT.floor;
      // 弧线站台两端也必须采到；门洞、可走边界与铺装共用同一条边线。
      const edge = [];
      for (let i = 0; i <= 30; i++) {
        const p = pAt(lerp(dLo, dHi, i / 30), pSide * PLAT.edge);
        edge.push({ x: p.x, y: yFloor, z: p.z });
      }
      // 屏蔽门：以 +s 方向停车为准（编组对称，两向停车车门位置相同）
      const psd = [];
      CONSIST.doorOffsets.forEach((o, j) => {
        const p = pAt(stopPlus - o.fromHead, pSide * PLAT.edge);
        psd.push({ car: o.car, door: o.door, idx: j, x: p.x, y: yFloor, z: p.z, h: p.h, width: 1.4, d: stopPlus - o.fromHead });
      });
      platforms.push({ stationId: S.id, lineId: line.id, track: id, s: q.s, side: pSide, kind: side ? 'side' : 'island', y: yFloor, rail: C.at(q.s).y,
        dCenter: dC, dLo, dHi, stop: { plus: stopPlus, minus: stopMinus }, edge, psd,
        stopPoint: { plus: (() => { const p = T.pointAtD(stopPlus); return { x: p.x, y: p.y, z: p.z }; })(), minus: (() => { const p = T.pointAtD(stopMinus); return { x: p.x, y: p.y, z: p.z }; })() } });
    }
  }
  // 车辆段与出入段线（简化：双线正线延伸至车辆段咽喉）
  let depotLink = null;
  if (line.depot) depotLink = { s0: last.s + PLAT.len / 2 + 5, s1: C.length, throat: { x: C.x[n - 1], y: C.y[n - 1], z: C.z[n - 1] }, speed: 25 / 3.6, tracks: ['+', '-'] };
  return { id: line.id, line, name: line.name, color: line.color, C, tracks, switches, platforms, holds, depotLink, fastStops, bypass, vmax, stations: sts.map(q => ({ id: q.S.id, s: q.s, rail: q.y })), first: first.S.id, last: last.S.id };
}

// ---------------- 路径构建 ----------------
// legs: [{elem:'+'|'-', s0, s1}] 或 [{diag: switchDiag, from:'near'|'far'}] —— 按顺序连接
function buildPath(LL, legs, meta) {
  const pts = [], pieces = [];
  // 相邻 piece 共用连接点：连接点归前一 piece，新 piece 的 i0 指向它
  const add = (p, pi) => { const q = pts[pts.length - 1]; if (q && Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 0.05) return; p.piece = pi; pts.push(p); };
  for (const g of legs) {
    const pi = pieces.length, i0 = Math.max(0, pts.length - 1);
    let P;
    if (g.track) {
      const T = LL.tracks[g.track], dirS = g.s1 >= g.s0 ? 1 : -1;
      P = { elem: T.elem, kind: 'main', track: g.track, s0: g.s0, s1: g.s1, dirS };
      const ss = [g.s0];
      if (dirS > 0) { for (let i = ub(T.s, g.s0); i < T.n && T.s[i] < g.s1; i++) ss.push(T.s[i]); }
      else { for (let i = ub(T.s, g.s0) - 1; i >= 0 && T.s[i] > g.s1; i--) if (T.s[i] < g.s0) ss.push(T.s[i]); }
      ss.push(g.s1);
      for (const s of ss) { const a = T.at(s); add({ x: a.x, y: a.y, z: a.z, s, k: a.curvature * dirS, cant: a.cant }, pi); }
    } else {
      const D = g.diag, list = g.from === 'near' ? D.pts : D.pts.slice().reverse();
      P = { elem: D.elem, kind: 'diag', xo: g.xo, s0: list[0].s, s1: list[list.length - 1].s, dirS: list[list.length - 1].s >= list[0].s ? 1 : -1 };
      for (const q of list) add({ x: q.x, y: q.y, z: q.z, s: q.s, k: 0, cant: 0 }, pi);
    }
    P.i0 = i0; P.i1 = pts.length - 1;
    pieces.push(P);
  }
  // 渡线曲率（数值）
  for (let i = 1; i < pts.length - 1; i++) {
    if (pieces[pts[i].piece].kind !== 'diag') continue;
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const h0 = Math.atan2(b.x - a.x, b.z - a.z), h1 = Math.atan2(c.x - b.x, c.z - b.z);
    let dh = h1 - h0; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    b.k = dh / ((Math.hypot(b.x - a.x, b.z - a.z) + Math.hypot(c.x - b.x, c.z - b.z)) / 2 || 1);
  }
  return new TrackPath(LL.id, pts, pieces, meta);
}

// ---------------- 车站结构布局 ----------------
class Graph {
  constructor() { this.nodes = []; this.edges = []; this.adj = []; }
  node(p) { const id = this.nodes.length; this.nodes.push({ id, ...p }); this.adj.push([]); return id; }
  edge(a, b, type, opt = {}) {
    const A = this.nodes[a], B = this.nodes[b];
    const len = opt.len != null ? opt.len : Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z);
    const e = { id: this.edges.length, a, b, type, len: +len.toFixed(2), oneway: !!opt.oneway };
    this.edges.push(e); this.adj[a].push(e.id); if (!e.oneway) this.adj[b].push(e.id);
    return e.id;
  }
  // 步行耗时（秒）：步行 1.3 m/s、楼梯 0.6 m/s（斜长）、扶梯 0.75 m/s + 站立、闸机 +3 s、电梯 +25 s
  cost(e) { const t = e.type; return t === 'walk' || t === 'platformEdge' ? e.len / 1.3 : t === 'stairs' ? e.len / 0.6 : t === 'escalator' ? e.len / 0.75 : t === 'gate' ? e.len / 1.3 + 3 : t === 'elevator' ? 25 + e.len / 1.0 : e.len / 1.3; }
  // Dijkstra：返回 {nodes:[...], edges:[...], time}
  findPath(from, to, opt = {}) {
    const N = this.nodes.length, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    dist[from] = 0;
    const heap = [[0, from]];
    const pop = () => { let bi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i; const r = heap[bi]; heap[bi] = heap[heap.length - 1]; heap.pop(); return r; };
    while (heap.length) {
      const [d, u] = pop(); if (done[u]) continue; done[u] = 1; if (u === to) break;
      for (const eid of this.adj[u]) {
        const e = this.edges[eid]; if (opt.noElevator && e.type === 'elevator') continue; if (opt.stepFree && (e.type === 'stairs' || e.type === 'escalator')) continue;
        const v = e.a === u ? e.b : e.a; const nd = d + this.cost(e);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = eid; heap.push([nd, v]); }
      }
    }
    if (!isFinite(dist[to])) return null;
    const edges = [], nodes = [to]; let u = to;
    while (u !== from) { const e = this.edges[prev[u]]; edges.push(e.id); u = e.a === u ? e.b : e.a; nodes.push(u); }
    return { nodes: nodes.reverse(), edges: edges.reverse(), time: dist[to] };
  }
  // 从 from 出发可达集合
  reach(from) { const seen = new Uint8Array(this.nodes.length), st = [from]; seen[from] = 1; while (st.length) { const u = st.pop(); for (const eid of this.adj[u]) { const e = this.edges[eid]; const v = e.a === u ? e.b : e.a; if (!seen[v]) { seen[v] = 1; st.push(v); } } } return seen; }
}

// 车站局部坐标（u 沿线路前进 +s，v 向右）
const frame = (c) => ({ c, W: (u, v, y) => ({ x: c.x + c.fx * u + c.rx * v, y, z: c.z + c.fz * u + c.rz * v }), L: (x, z) => ({ u: (x - c.x) * c.fx + (z - c.z) * c.fz, v: (x - c.x) * c.rx + (z - c.z) * c.rz }), h: c.h });
const groupLen = (dy) => { const st = dy / STAIR_TAN + (dy > 8 ? 2 : 0), es = dy / ESC_TAN; return { stairs: st, esc: es, total: Math.max(st, es) + 4 }; };

// 两线交叉时各线共用同一站厅标高和吊顶。按车站功能改变净高和柱网，保持承台、站台边线、
// 付费区边界及各线高差不变；一站一套剖面，渲染、碰撞和导向牌都从同一份几何读取。
function hallProfile(S) {
  if (S.name === '机场航站楼') return { style: 'terminal', height: 4.75, bay: 12 };
  if (S.lines.length >= 3 || S.entrances.some(e => e.railName) || S.name === '高铁站') return { style: 'hub', height: 4.55, bay: 12 };
  if (S.lines.length > 1) return { style: 'transfer', height: 4.18, bay: 10.5 };
  if (['西门','南门','东门','鼓楼'].includes(S.name)) return { style: 'heritage', height: 3.78, bay: 8.4 };
  if (Math.hypot(S.x, S.z) < 5200) return { style: 'urban', height: 3.92, bay: 9.6 };
  return { style: 'local', height: 3.6, bay: 9 };
}
function stationLayoutOf(LA, S, G) {
  const M = LA.M, out = { id: S.id, name: S.name, kind: S.kind, streetTransfer:S.streetTransfer, lines: S.lines.slice(), boxes: [], concourses: [], platforms: [], vertical: [], gates: [], entrances: [], waitPoints: [], nodes: [], checks: [] };
  const N0 = G.nodes.length, banks = [];
  if (S.kind !== 'elevated') out.hall = hallProfile(S);
  const add = (p) => G.node({ station: S.id, ...p });
  const fr = {}, info = {};
  for (const lid of S.lines) {
    const LL = LA.lines.get(lid), q = LL.stations.find(t => t.id === S.id);
    const c = LL.C.at(q.s); fr[lid] = frame(c);
    info[lid] = { LL, s: q.s, rail: q.rail };
  }
  const lids = S.lines.slice().sort((a, b) => info[b].rail - info[a].rail);   // 浅 → 深
  // 三线站保留既有两线的站台直连楼梯；新线经共用付费站厅和无障碍电梯换乘。
  const pair = lids.length > 2 ? lids.filter(l => l !== 10) : lids;
  const upper = pair[0], deep = pair.length > 1 ? pair[pair.length - 1] : null;
  const angle = deep ? (() => { let d = Math.abs(fr[upper].h - fr[deep].h) % Math.PI; if (d > Math.PI / 2) d = Math.PI - d; return d; })() : 0;
  const per = {};
  if (S.kind === 'elevated') {
    // ---- 高架站（与 city_metro_geo.js 一致）：站台层 124×24（轨面 y），侧式站台 v∈±[3.7,11.4]，站厅层 y=6（桥下二层），楼梯塔出入口 ----
    const lid = S.lines[0], F = fr[lid], rail = info[lid].rail, yP = rail + PLAT.floor, yC = EL_CONC_Y;
    out.boxes.push({ lineId: lid, kind: 'elevated', cx: F.c.x, cz: F.c.z, h: F.h, len: 124, wid: 24, yBot: yC - 0.6, yTop: rail + 6.8, levels: { concourse: yC, platform: yP, rail } });
    const paidHalf = 25;   // 楼梯底端在 u≈±20，闸机线外移留出 5 m 落地空间（原 20 与楼梯底重合）
    out.concourses.push({ lineId: lid, y: yC, u0: -40, u1: 40, v0: -12, v1: 12, paid: { u0: -paidHalf, u1: paidHalf }, center: F.W(0, 0, yC), h: F.h });
    const conc = { lanes: {} };
    for (const sd of [-1, 1]) conc.lanes[sd] = [-16, -8, 0, 8, 16].map(u => add({ ...F.W(u, sd * 8, yC), level: 'concourse', paid: true, line: lid }));
    for (const sd of [-1, 1]) for (let k = 1; k < 5; k++) G.edge(conc.lanes[sd][k - 1], conc.lanes[sd][k], 'walk');
    G.edge(conc.lanes[-1][2], conc.lanes[1][2], 'walk');
    const unpaid = {};
    for (const ue of [-1, 1]) {
      const gate = add({ ...F.W(ue * paidHalf, 0, yC), level: 'concourse', paid: false, kind: 'gate', line: lid });
      const pin = add({ ...F.W(ue * (paidHalf - 2), 0, yC), level: 'concourse', paid: true, line: lid });
      unpaid[ue] = add({ ...F.W(ue * 30, 0, yC), level: 'concourse', paid: false, line: lid });
      banks.push({ gate, unpaid: unpaid[ue], edge: G.edge(gate, pin, 'gate') }); G.edge(gate, unpaid[ue], 'walk');
      for (const sd of [-1, 1]) G.edge(pin, conc.lanes[sd][ue < 0 ? 0 : 4], 'walk');
      out.gates.push({ lineId: lid, ...F.W(ue * paidHalf, 0, yC), h: F.h, width: 16, count: 8, u: ue * paidHalf });
    }
    for (const id of ['+', '-']) {
      const sd = id === '+' ? 1 : -1, P = LA.platformOf(lid, S.id, id);
      const lanes = { inner: [], outer: [] }, us = []; for (let u = -56; u <= 56.01; u += 8) us.push(u);
      for (const u of us) { lanes.inner.push(add({ ...F.W(u, sd * 4.6, yP), level: 'platform', paid: true, line: lid, track: id })); lanes.outer.push(add({ ...F.W(u, sd * 10.4, yP), level: 'platform', paid: true, line: lid, track: id })); }
      for (let k = 1; k < us.length; k++) { G.edge(lanes.inner[k - 1], lanes.inner[k], 'walk'); G.edge(lanes.outer[k - 1], lanes.outer[k], 'walk'); }
      // 楼扶梯：站厅 u=∓19.5 → 站台 u=∓0.3（'+' 侧向 -u 端，'-' 侧向 +u 端），宽 3.6 m，v∈±[5.6,9.4]
      const g = groupLen(yP - yC), ue = -sd, uBot = ue * (g.total + 1.8), uTop = ue * 1.8;
      const bot = add({ ...F.W(uBot + ue * 1.5, sd * 7.5, yC), level: 'concourse', paid: true, line: lid });
      const top = add({ ...F.W(uTop - ue * 1.5, sd * 7.5, yP), level: 'platform', paid: true, line: lid, track: id });
      G.edge(bot, top, 'stairs'); G.edge(bot, top, 'escalator', { oneway: true }); G.edge(top, bot, 'escalator', { oneway: true });
      G.edge(bot, conc.lanes[sd][ue < 0 ? 0 : 4], 'walk');
      for (const k of [6, 7, 8]) { G.edge(top, lanes.inner[k], 'walk'); G.edge(top, lanes.outer[k], 'walk'); }
      for (const k of [0, us.length - 1]) G.edge(lanes.inner[k], lanes.outer[k], 'walk');
      out.vertical.push({ type: 'stairs', purpose: 'platform', lineId: lid, track: id, from: F.W(uBot, sd * 6.6, yC), to: F.W(uTop, sd * 6.6, yP), width: 2.0, dir: 'both' });
      out.vertical.push({ type: 'escalator', purpose: 'platform', lineId: lid, track: id, from: F.W(ue * (g.esc + 1.8 + 2), sd * 8.6, yC), to: F.W(uTop, sd * 8.6, yP), width: 1.0, dir: 'up' });
      // 无障碍电梯（每侧站台一部）
      const ue2 = sd * 12, waitU = ue2 - sd * LIFT.stop, eB = add({ ...F.W(waitU, sd * 7.5, yC), level: 'concourse', paid: true, line: lid }), eT = add({ ...F.W(waitU, sd * 7.5, yP), level: 'platform', paid: true, line: lid, track: id });
      G.edge(eB, eT, 'elevator'); G.edge(eB, conc.lanes[sd][sd > 0 ? 3 : 1], 'walk'); G.edge(eT, lanes.inner[ub(us, ue2) - 1], 'walk'); G.edge(eT, lanes.outer[ub(us, ue2) - 1], 'walk');
      out.vertical.push({ type: 'elevator', purpose: 'platform', lineId: lid, track: id, h: F.h + (sd > 0 ? Math.PI : 0), from: F.W(ue2, sd * 7.5, yC), to: F.W(ue2, sd * 7.5, yP), width: 2.0, dir: 'both' });
      out.platforms.push({ lineId: lid, track: id, kind: 'side', y: yP, u0: -60, u1: 60, v0: sd > 0 ? 3.7 : -11.4, v1: sd > 0 ? 11.4 : -3.7, center: F.W(0, sd * 7.55, yP), h: F.h, edge: P.edge, psd: P.psd, openings: [
        { u0: Math.min(uBot, uTop), u1: Math.max(uBot, uTop), v0: Math.min(sd * 5.6, sd * 9.4), v1: Math.max(sd * 5.6, sd * 9.4) },
        { lift: true, u0: ue2 - LIFT.shaft, u1: ue2 + LIFT.shaft, v0: sd * 7.5 - LIFT.shaft, v1: sd * 7.5 + LIFT.shaft },
      ] });
      P.psd.forEach(d => {
        const l = F.L(d.x, d.z), w = add({ ...F.W(l.u, l.v + sd * 0.75, yP), level: 'platform', paid: true, line: lid, track: id, kind: 'wait', car: d.car, door: d.door });
        G.edge(w, lanes.inner[Math.max(0, Math.min(us.length - 1, Math.round((l.u + 56) / 8)))], 'platformEdge');
        out.waitPoints.push({ node: w, lineId: lid, track: id, car: d.car, door: d.door, ...G.nodes[w] });
      });
    }
    per[lid] = { F, unpaid, yC, kind: 'elevated', paidHalf };
  } else {
    // ---- 地下站（岛式）；换乘站：浅层线 + 深埋线叠层十字换乘 ----
    for (const lid of lids) {
      const F = fr[lid], rail = info[lid].rail, yP = rail + PLAT.floor, yC = CONC_Y;
      const W = S.lines.length > 1 ? 14 : 12, hw = W / 2 + 4.4, dy = yC - yP, g = groupLen(dy);
      const isUpperX = deep && lid === upper, isDeepX = deep && lid === deep;
      const tg = isUpperX ? groupLen(info[upper].rail - info[deep].rail) : null;
      const nodeClear = isDeepX ? (OFF.tunnel + 4.4) / Math.sin(angle) + 2.6 / Math.tan(angle) + 1.5 : 0;
      const g0 = lid === 10 ? 3 : isUpperX ? tg.total + 2 : isDeepX ? Math.max(nodeClear, 19.5) : 8, gEnd = g0 + g.total, uElev = gEnd + 3, paidHalf = Math.max(38, uElev + 3, S.minPaidHalf?.[lid] || 0);
      const box = { lineId: lid, kind: 'main', cx: F.c.x, cz: F.c.z, h: F.h, len: 250, wid: 2 * hw, yTop: yC + 5.5, yBot: rail - 1.8, levels: { concourse: yC, platform: yP, rail }, layers: dy > 10 ? 3 : 2 };
      out.boxes.push(box);
      out.concourses.push({ lineId: lid, y: yC, hall: out.hall, u0: -(paidHalf + 30), u1: paidHalf + 30, v0: -hw + 0.8, v1: hw - 0.8, paid: { u0: -paidHalf, u1: paidHalf }, center: F.W(0, 0, yC), h: F.h });
      // 站台走行线（靠两侧屏蔽门）
      const us = []; for (let u = -58; u <= 58.01; u += 7.25) us.push(u);
      const lv = W / 2 - 1.2, lanes = { 1: [], [-1]: [] };
      for (const sd of [-1, 1]) for (const u of us) lanes[sd].push(add({ ...F.W(u, sd * lv, yP), level: 'platform', paid: true, line: lid }));
      for (const sd of [-1, 1]) for (let k = 1; k < us.length; k++) G.edge(lanes[sd][k - 1], lanes[sd][k], 'walk');
      for (const k of [0, us.length - 1]) G.edge(lanes[1][k], lanes[-1][k], 'walk');
      const nearLane = (sd, u) => lanes[sd][Math.max(0, Math.min(us.length - 1, Math.round((u + 58) / 7.25)))];
      // 站厅付费区走行线
      const cu = []; for (let u = -(paidHalf - 3); u <= paidHalf - 3 + 0.01; u += (2 * paidHalf - 6) / 8) cu.push(u);
      const cv = hw - 3.2, cl = { 1: [], [-1]: [] };
      for (const sd of [-1, 1]) for (const u of cu) cl[sd].push(add({ ...F.W(u, sd * cv, yC), level: 'concourse', paid: true, line: lid }));
      for (const sd of [-1, 1]) for (let k = 1; k < cu.length; k++) G.edge(cl[sd][k - 1], cl[sd][k], 'walk');
      const nearCL = (sd, u) => cl[sd][Math.max(0, Math.min(cu.length - 1, Math.round((u + paidHalf - 3) / ((2 * paidHalf - 6) / 8))))];
      const pc = add({ ...F.W(0, 0, yC), level: 'concourse', paid: true, line: lid, kind: 'paidCenter' });
      G.edge(pc, nearCL(1, 0), 'walk'); G.edge(pc, nearCL(-1, 0), 'walk');
      // 楼扶梯两组：顶端 u=±g0（站厅），向外下行至 u=±gEnd（站台）；楼梯 v∈[-1.2,1.2]，上/下行扶梯 v=±2.1
      const openings = [];
      for (const k of [-1, 1]) {
        const T = add({ ...F.W(k * (g0 - 1.5), 0, yC), level: 'concourse', paid: true, line: lid });
        const B = add({ ...F.W(k * (gEnd + 1.5), 0, yP), level: 'platform', paid: true, line: lid });
        G.edge(T, B, 'stairs'); G.edge(B, T, 'escalator', { oneway: true }); G.edge(T, B, 'escalator', { oneway: true });
        G.edge(T, nearCL(1, k * (g0 - 2)), 'walk'); G.edge(T, nearCL(-1, k * (g0 - 2)), 'walk');
        G.edge(B, nearLane(1, k * (gEnd + 2)), 'walk'); G.edge(B, nearLane(-1, k * (gEnd + 2)), 'walk');
        const u0 = k * (g0 + 2), u1 = k * (gEnd - 2);
        out.vertical.push({ type: 'stairs', purpose: 'platform', lineId: lid, from: F.W(k * (g0 + 2), 0, yC), to: F.W(k * (g0 + 2 + g.stairs), 0, yP), width: 2.4, dir: 'both', landing: dy > 8 });
        out.vertical.push({ type: 'escalator', purpose: 'platform', lineId: lid, from: F.W(k * (g0 + 2), -k * 2.1, yC), to: F.W(k * (g0 + 2 + g.esc), -k * 2.1, yP), width: 1.0, dir: 'down' });
        out.vertical.push({ type: 'escalator', purpose: 'platform', lineId: lid, from: F.W(k * (g0 + 2 + g.esc), k * 2.1, yP), to: F.W(k * (g0 + 2), k * 2.1, yC), width: 1.0, dir: 'up' });
        openings.push({ u0: Math.min(u0, u1), u1: Math.max(u0, u1), v0: -2.9, v1: 2.9 });
      }
      // 最深的站台（滨江南 5 号线）按楼梯全长外推会把井道放在端墙外，改在井口旁靠岛内布置。
      // 步行图在门口候梯，不把井道中心误作步行节点。
      const eu = uElev > 64 ? 62.5 : uElev, ev = uElev > 64 ? 4.25 : 0, waitU = eu - LIFT.stop;
      const eT = add({ ...F.W(waitU, ev, yC), level: 'concourse', paid: true, line: lid }), eB = add({ ...F.W(waitU, ev, yP), level: 'platform', paid: true, line: lid });
      G.edge(eT, eB, 'elevator');
      for (const sd of ev ? [1] : [-1, 1]) { G.edge(eT, nearCL(sd, waitU), 'walk'); G.edge(eB, nearLane(sd, waitU), 'walk'); }
      out.vertical.push({ type: 'elevator', purpose: 'platform', lineId: lid, h: F.h + Math.PI, from: F.W(eu, ev, yC), to: F.W(eu, ev, yP), width: 2.0, dir: 'both' });
      // 闸机与非付费区
      const unpaid = {};
      for (const ue of [-1, 1]) {
        const gate = add({ ...F.W(ue * paidHalf, 0, yC), level: 'concourse', paid: false, kind: 'gate', line: lid });
        const pin = add({ ...F.W(ue * (paidHalf - 2), 0, yC), level: 'concourse', paid: true, line: lid });
        unpaid[ue] = add({ ...F.W(ue * (paidHalf + 14), 0, yC), level: 'concourse', paid: false, line: lid, kind: 'unpaid' });
        banks.push({ gate, unpaid: unpaid[ue], edge: G.edge(gate, pin, 'gate') }); G.edge(gate, unpaid[ue], 'walk');
        G.edge(pin, cl[1][ue < 0 ? 0 : cu.length - 1], 'walk'); G.edge(pin, cl[-1][ue < 0 ? 0 : cu.length - 1], 'walk');
        out.gates.push({ lineId: lid, ...F.W(ue * paidHalf, 0, yC), h: F.h, width: 2 * hw - 4, count: Math.round((2 * hw - 4) / 0.9), u: ue * paidHalf });
      }
      const platRec = { lineId: lid, kind: 'island', y: yP, width: W, u0: -60, u1: 60, v0: -W / 2, v1: W / 2, center: F.W(0, 0, yP), h: F.h, openings, tracks: {} };
      for (const id of ['+', '-']) {
        const sd = id === '+' ? 1 : -1, P = LA.platformOf(lid, S.id, id);
        platRec.tracks[id] = { edge: P.edge, psd: P.psd };
        P.psd.forEach(d => {
          const l = F.L(d.x, d.z), w = add({ ...F.W(l.u, l.v - sd * 0.75, yP), level: 'platform', paid: true, line: lid, track: id, kind: 'wait', car: d.car, door: d.door });
          G.edge(w, nearLane(sd, l.u), 'platformEdge');
          out.waitPoints.push({ node: w, lineId: lid, track: id, car: d.car, door: d.door, ...G.nodes[w] });
        });
      }
      out.platforms.push(platRec);
      per[lid] = { F, unpaid, yC, yP, hw, lanes, nearLane, nearCL, pc, kind: 'ug', paidHalf, g0, gEnd, box, us };
    }
    // 换乘：上层站台中部两组楼扶梯直下下层站台（叠层十字/T 形）
    if (deep) {
      const U = per[upper], D = per[deep], Fu = U.F, yPu = U.yP, yPd = D.yP, tg = groupLen(yPu - yPd);
      const nodeBox = { lineId: null, kind: 'node', cx: Fu.c.x, cz: Fu.c.z, h: Fu.h, len: 2 * (tg.total + 2), wid: 14, yTop: info[upper].rail - 1.8, yBot: yPd + 4.6 + 0.8, angle };
      out.boxes.push(nodeBox);
      // 换乘楼扶梯沿深层站台纵向布置：顶端位于上层岛式站台中部（上层站台开孔），斜向下穿过上层轨行区底板之下，落到深层站台中部两侧
      // （避免楼梯跨越深层轨行区 / 屏蔽门；两组镜像，各含 1 部楼梯 + 1 部扶梯）
      const Fd = D.F;
      for (const k of [-1, 1]) {
        // 斜交时换乘井角可能伸到屏蔽门前（中央公园等）。整体内移楼梯和围栏，
        // 保留至少 1.2 m 的门前通道，不能靠关掉井口的碰撞来放人通行。
        let reach = 5.5;
        const landingClear = r => [0.3, 4.6].every(v => {
          const pt = Fd.W(-k * (r + 0.3), k * v, yPu);
          return Math.abs(Fu.L(pt.x, pt.z).v) <= nodeBox.wid / 2 - 1.2;
        });
        while (reach > 3.5 && !landingClear(reach)) reach -= 0.1;
        const u0 = -k * reach, vS = k * 1.7, vE = k * 3.9;
        const top = add({ ...Fd.W(u0 - k * 0.8, k * 2.6, yPu), level: 'platform', paid: true, line: upper, kind: 'transfer' });
        const bot = add({ ...Fd.W(u0 + k * (tg.stairs + 1.2), k * 2.6, yPd), level: 'platform', paid: true, line: deep, kind: 'transfer' });
        G.edge(top, bot, 'stairs');
        if (k > 0) G.edge(bot, top, 'escalator', { oneway: true }); else G.edge(top, bot, 'escalator', { oneway: true });
        const lt = Fu.L(G.nodes[top].x, G.nodes[top].z), lb = Fd.L(G.nodes[bot].x, G.nodes[bot].z);
        G.edge(top, U.nearLane(1, lt.u), 'walk'); G.edge(top, U.nearLane(-1, lt.u), 'walk');
        G.edge(bot, D.nearLane(1, lb.u), 'walk'); G.edge(bot, D.nearLane(-1, lb.u), 'walk');
        out.vertical.push({ type: 'stairs', purpose: 'transfer', lineId: upper, toLine: deep, from: Fd.W(u0, vS, yPu), to: Fd.W(u0 + k * tg.stairs, vS, yPd), width: 2.4, dir: 'both', landing: true });
        const eTop = Fd.W(u0, vE, yPu), eBot = Fd.W(u0 + k * tg.esc, vE, yPd);
        out.vertical.push({ type: 'escalator', purpose: 'transfer', lineId: upper, toLine: deep, from: k > 0 ? eBot : eTop, to: k > 0 ? eTop : eBot, width: 1.0, dir: k > 0 ? 'up' : 'down' });
        // 上层站台开孔：深层局部 u∈[u0-0.3k, u0+6.3k]、v∈[0.3k, 4.6k]（poly 为世界坐标，u0..v1 为上层局部包围盒）
        const cs = [[u0 - k * 0.3, k * 0.3], [u0 + k * 6.3, k * 0.3], [u0 + k * 6.3, k * 4.6], [u0 - k * 0.3, k * 4.6]].map(([u, v]) => { const q = Fd.W(u, v, 0); return [q.x, q.z]; });
        const ls = cs.map(([x, z]) => Fu.L(x, z));
        out.platforms.find(p => p.lineId === upper).openings.push({ u0: Math.min(...ls.map(l => l.u)), u1: Math.max(...ls.map(l => l.u)), v0: Math.min(...ls.map(l => l.v)), v1: Math.max(...ls.map(l => l.v)), poly: cs, transfer: true });
        (out.transferRuns = out.transferRuns || []).push({ k, lineId: deep, u0, v0: k * 0.3, v1: k * 4.6, stairs: tg.stairs, esc: tg.esc, yTop: yPu, yBot: yPd });
      }
      // 站厅层两线付费区连通
      G.edge(U.pc, D.pc, 'walk');
      for (const lid of lids) if (lid !== upper && lid !== deep) G.edge(U.pc, per[lid].pc, 'walk');
      out.transfer = { upper, deep, angle: +(angle * 180 / Math.PI).toFixed(1), node: { x: Fu.c.x, z: Fu.c.z }, stairsLen: +tg.stairs.toFixed(1) };
    }
  }
  // ---- 出入口通道 ----
  const boxes2D = out.boxes.filter(b => b.kind !== 'node');
  // 第 11 轮：先给每个出入口各自选最近的站厅端，再检查有没有哪一端闸机外面一个出口都没有（以前有 18 处这样的“死胡同”）。
  // 有的话，从出口富余（≥ 2 个）的那一端挑一个改接过来：通道必须不穿别的结构、能正常开通、长度不超过 420 m，取最短的。
  const kPlans = new Map();
  for (const e of S.entrances) if (!e.stair) kPlans.set(e, planKiosk(LA, S, e, per, out));
  if (S.kind !== 'elevated') {
    const endKey = (q) => (q.closed ? null : q.best.inside ? (Math.abs(q.best.b.u) < per[q.best.lid].paidHalf ? null : +q.best.lid + ':' + (q.best.b.u < 0 ? -1 : 1)) : +q.best.lid + ':' + q.best.ue);
    const cnt = new Map(); for (const q of kPlans.values()) { const k = endKey(q); if (k) cnt.set(k, (cnt.get(k) || 0) + 1); }
    for (const lid of S.lines) for (const ue of [-1, 1]) {
      if (cnt.get(lid + ':' + ue) || !per[lid]) continue;
      let pick = null;
      for (const [e, q] of kPlans) {
        const k = endKey(q); if (!k || q.best.inside || (cnt.get(k) || 0) < 2) continue;
        let r = null; try { r = planKiosk(LA, S, e, per, out, { lid: +lid, ue }); } catch (err) { r = null; }
        if (!r || r.closed || r.best.bad || r.best.inside || r.best.len > 420) continue;
        if (!pick || r.best.len < pick.r.best.len) pick = { e, r, k };
      }
      if (pick) { kPlans.set(pick.e, pick.r); cnt.set(pick.k, cnt.get(pick.k) - 1); cnt.set(lid + ':' + ue, 1); }
    }
  }
  for (const e of S.entrances) {
    const fx = Math.sin(e.h), fz = Math.cos(e.h);
    if (e.stair) {
      // 高架站楼梯塔：地面 → 站厅层（塔内楼梯 + 上行扶梯 + 电梯）→ 连廊 → 站厅非付费区
      const P0 = per[S.lines[0]], F = P0.F, l = F.L(e.x, e.z), sd = Math.sign(l.v) || 1, ue = Math.sign(l.u) || 1;
      const g0 = add({ x: e.x + (e.x - F.c.x) / Math.hypot(e.x - F.c.x, e.z - F.c.z) * 4.5, y: 0.15, z: e.z + (e.z - F.c.z) / Math.hypot(e.x - F.c.x, e.z - F.c.z) * 4.5, level: 'ground', paid: false, kind: 'entrance', label: e.label });
      const t0 = add({ x: e.x, y: 0.15, z: e.z, level: 'tower', paid: false });
      const t1 = add({ x: e.x, y: P0.yC, z: e.z, level: 'tower', paid: false });
      const br = add({ ...F.W(l.u, sd * 12.5, P0.yC), level: 'concourse', paid: false });
      G.edge(g0, t0, 'walk'); G.edge(t0, t1, 'stairs', { len: (P0.yC - 0.15) / STAIR_TAN * 1.118 + 4 }); G.edge(t0, t1, 'escalator', { oneway: true, len: (P0.yC - 0.15) / ESC_TAN / Math.cos(Math.PI / 6) });
      const lift = towerLift(e, S, P0.yC, out.entrances.length);
      out.vertical.push(lift);
      const door = (level, side) => add({ ...level, x: level.x + Math.sin(lift.h) * side * LIFT.stop,
        z: level.z + Math.cos(lift.h) * side * LIFT.stop, level: 'tower', paid: false });
      const lower = door(lift.from, 1), upper = door(lift.to, -1);
      G.edge(g0, lower, 'walk'); G.edge(lower, upper, 'elevator'); G.edge(upper, br, 'walk');
      G.edge(t1, br, 'walk'); G.edge(br, P0.unpaid[ue], 'walk');
      out.entrances.push({ label: e.label, kind: 'tower', ground: { x: G.nodes[g0].x, y: 0.15, z: G.nodes[g0].z }, tower: { x: e.x, z: e.z, h: e.h, y0: 0.15, y1: P0.yC }, bridge: [{ x: e.x, y: P0.yC, z: e.z }, { x: G.nodes[br].x, y: P0.yC, z: G.nodes[br].z }], groundNode: g0, len: Math.hypot(G.nodes[br].x - e.x, G.nodes[br].z - e.z) });
      continue;
    }
    const { closed, best, P, yC, stL, esL, top, bot, ground } = kPlans.get(e);
    const gN = add({ ...ground, level: 'ground', paid: false, kind: 'entrance', label: e.label });
    const tN = add({ ...top, level: 'entrance', paid: false });
    const bN = add({ ...bot, level: 'passage', paid: false });
    G.edge(gN, tN, 'walk');
    if (closed) {
      out.entrances.push({ label: e.label, kind: 'kiosk', closed, kiosk: { x: e.x, z: e.z, h: e.h, face: e.face }, ground, stair: { top, bottom: bot, stairsLen: +stL.toFixed(1), escLen: +esL.toFixed(1), width: 4.2 }, passage: [bot], joins: { lineId: +best.lid, end: best.inside ? (best.b.u < 0 ? -1 : 1) : best.ue, inside: best.inside, paid: !!(best.inside && Math.abs(best.b.u) < P.paidHalf) }, groundNode: gN, len: 0, crossings: 0 });
      continue;
    }
    G.edge(tN, bN, 'stairs'); G.edge(bN, tN, 'escalator', { oneway: true });
    let prev = bN;
    const passage = [bot];
    for (let i = 1; i < best.wpts.length; i++) { const w = add({ ...best.wpts[i], level: 'passage', paid: false }); G.edge(prev, w, 'walk'); prev = w; passage.push(best.wpts[i]); }
    if (best.inside) {
      // 楼梯直接落入站厅：若落在付费区内，设出入口闸机组
      const inPaid = Math.abs(best.b.u) < P.paidHalf;
      if (inPaid) { const gt = add({ ...bot, level: 'concourse', paid: false, kind: 'gate' }); const pin = add({ ...P.F.W(best.b.u, Math.sign(best.b.v || 1) * Math.max(0, Math.abs(best.b.v) - 2), yC), level: 'concourse', paid: true, line: +best.lid }); G.edge(bN, gt, 'walk'); G.edge(gt, pin, 'gate'); G.edge(pin, P.nearCL(Math.sign(best.b.v) || 1, best.b.u), 'walk'); out.gates.push({ lineId: +best.lid, ...bot, h: P.F.h, width: 4, count: 4, entrance: e.label }); }
      else G.edge(bN, P.unpaid[best.b.u < 0 ? -1 : 1], 'walk');
    } else G.edge(prev, P.unpaid[best.ue], 'walk');
    out.entrances.push({ label: e.label, kind: 'kiosk', kiosk: { x: e.x, z: e.z, h: e.h, face: e.face }, ground, stair: { top, bottom: bot, stairsLen: +stL.toFixed(1), escLen: +esL.toFixed(1), width: 4.2 }, passage, joins: { lineId: +best.lid, end: best.inside ? (best.b.u < 0 ? -1 : 1) : best.ue, inside: best.inside, paid: !!(best.inside && Math.abs(best.b.u) < P.paidHalf) }, groundNode: gN, len: +best.len.toFixed(1), crossings: best.bad });
  }
  // 先按真实出口的梯底、通道和独立闸机分组。站厅两端并不一定都能通街面：
  // 未接任何出口的一端仍是付费站厅，不能生成让乘客刷卡后无处可去的闸机。
  // 同时更新步行图，避免导航或自动寻路把这里当作一次进出站。
  out.gates = out.gates.filter((bank, i) => {
    if (bank.entrance) { bank.exitLabels = [bank.entrance]; return true; }
    const end = Math.sign(bank.u);
    bank.exitLabels = out.entrances.filter(e => {
      if (e.closed) return false;
      if (e.kind === 'tower') return (Math.sign(fr[bank.lineId].L(e.tower.x, e.tower.z).u) || 1) === end;
      return !e.joins.paid && e.joins.lineId === bank.lineId && e.joins.end === end;
    }).map(e => e.label);
    if (bank.exitLabels.length) return true;
    const { gate, unpaid, edge } = banks[i];
    G.edges[edge].type = 'walk';
    for (const id of [gate, unpaid]) { G.nodes[id].paid = true; delete G.nodes[id].kind; }
    return false;
  });
  for (let i = N0; i < G.nodes.length; i++) out.nodes.push(i);
  Object.defineProperty(out, '_per', { value: per, enumerable: false });
  return out;
}

// 地下站出入口亭规划（无副作用）：返回楼梯/通道几何与暂停原因 closed（null = 可用）。resolveEntrances 用它筛选候选位置
function planKiosk(LA, S, e, per, out, only = null) {
  const fx = Math.sin(e.h), fz = Math.cos(e.h);
  // 地下站出入口亭：开口在亭的 +f 端，楼梯/扶梯向 -f 下行至站厅层标高 → 水平通道 → 车站主体侧墙非付费区
  const yC = CONC_Y, drop = 0.25 - yC, stL = drop / STAIR_TAN + 2, esL = drop / ESC_TAN;
  const top = { x: e.x + fx * 3.5, y: 0.25, z: e.z + fz * 3.5 }, botA = 3.5 - stL;
  const bot = { x: e.x + fx * botA, y: yC, z: e.z + fz * botA };
  const ground = { x: e.x + fx * 6.5, y: 0.15, z: e.z + fz * 6.5 };
  // 候选：每个主体 × 两端非付费区 × 两侧墙
  let best = null;
  for (const lid of Object.keys(per)) {
    const P = per[lid], F = P.F, b = F.L(bot.x, bot.z), hw = P.hw;
    for (const ue of [-1, 1]) for (const sd of [-1, 1]) {
      if (only && (+lid !== only.lid || ue !== only.ue)) continue;
      const uT = ue * (P.paidHalf + 14), uWall = uT;
      const route = [];
      // 楼梯落在车站主体内：站厅范围内 → 直接进站厅；主体端部（设备区，站厅以外）→ 沿主体内通道接到站厅端部
      const concU = P.paidHalf + 30, inBox = Math.abs(b.v) < hw && Math.abs(b.u) < P.box.len / 2;
      const inside = inBox && Math.abs(b.u) < concU - 2.5;
      if (inside) { route.push({ u: b.u, v: b.v }); }
      else if (inBox) {
        if (ue !== (Math.sign(b.u) || 1) || sd !== (Math.sign(b.v) || 1)) continue;
        route.push({ u: b.u, v: b.v }); route.push({ u: ue * (concU - 1), v: Math.max(-(hw - 3.2), Math.min(hw - 3.2, b.v)) });
      }
      else {
        route.push({ u: b.u, v: b.v });
        if (Math.abs(b.v) < hw + 3 && Math.sign(b.v) !== sd) continue;
        if (Math.abs(b.v) < hw + 3) route.push({ u: b.u, v: sd * (hw + 4) });
        const vr = Math.abs(b.v) >= hw + 3 && Math.sign(b.v) === sd ? b.v : sd * (hw + 4);
        if (Math.abs(b.v) >= hw + 3 && Math.sign(b.v) !== sd) { route.push({ u: b.u, v: b.v }); continue; }
        route.push({ u: uWall, v: vr });
        route.push({ u: uWall, v: sd * hw });
      }
      const wpts = route.map(r => F.W(r.u, r.v, yC));
      let len = 0; for (let i = 1; i < wpts.length; i++) len += Math.hypot(wpts[i].x - wpts[i - 1].x, wpts[i].z - wpts[i - 1].z);
      // 通道不得穿越本站其它主体（换乘站）或他站
      let bad = 0;
      for (let i = 1; i < wpts.length; i++) for (const B of LA.boxesNear(wpts[i].x, wpts[i].z, 400)) {
        if (B.station === S.id && B.lineId === +lid) continue;
        if (B.station === S.id && inside) continue;
        if (B.yBot > yC + 3.5 || B.yTop < yC - 0.6) continue;
        if (segHitsBox(wpts[i - 1], wpts[i], B, 0.5)) bad++;
      }
      const cost = len + bad * 1000 + (inside ? 0 : 0);
      if (!best || cost < best.cost) best = { cost, bad, lid, ue, wpts, inside, len, b };
    }
  }
  if (!best) return null;
  const P = per[best.lid];
  // 楼梯落地后先沿下行方向设 6 m 落地平台；首段通道若折回楼梯斜井下方，改为从侧面绕行（避免通道与楼梯斜井相交）
  if (!best.inside) { best.wpts = detourPassage(e, botA, best.wpts, yC); best.wpts = avoidShafts(LA, S, e, botA, best.wpts, yC, P); best.len = 0; for (let i = 1; i < best.wpts.length; i++) best.len += Math.hypot(best.wpts[i].x - best.wpts[i - 1].x, best.wpts[i].z - best.wpts[i - 1].z); }
  // 楼梯直接落在站厅内时，落地区（斜井口前 4 m）必须在站厅范围内、且不压在站台楼扶梯开孔 / 电梯上；否则该出入口不可用（暂停使用）
  let closed = null;
  if (!best.inside) {
    // 通道（落地平台之后）折回本出入口斜井下方：无法布置 → 暂停使用
    const sh = [shaftOBB(e, botA)];
    for (let i = 2; i < best.wpts.length && !closed; i++) if (!segClear(best.wpts[i - 1], best.wpts[i], sh, 2.3)) closed = 'loop';
  }
  if (!best.inside && !closed) {
    // 楼梯落地平台（斜井底向前 6 m，通道宽）伸进车站主体：通道无法从侧面绕开 → 该出入口暂停使用
    for (let a = botA; a >= botA - 6 && !closed; a -= 0.5) for (const bb of [-1.2, 0, 1.2]) {
      const x = e.x + fx * a - fz * bb, z = e.z + fz * a + fx * bb;
      for (const lid2 of Object.keys(per)) { const l2 = per[lid2].F.L(x, z); if (Math.abs(l2.u) < per[lid2].box.len / 2 && Math.abs(l2.v) < per[lid2].hw - 1.2) { closed = 'landing'; break; } }
      if (closed) break;
    }
  }
  if (best.inside) {
    // 斜井在站厅层的投影不能压在站台楼扶梯开孔上
    for (let a = -4.4; a >= botA - 0.2 && !closed; a -= 0.5) for (let bb = -2.0; bb <= 2.01 && !closed; bb += 0.5) {
      const x = e.x + fx * a - fz * bb, z = e.z + fz * a + fx * bb;
      for (const lid2 of Object.keys(per)) { const Q = per[lid2], l2 = Q.F.L(x, z), pl = out.platforms.find(p => p.lineId === +lid2); if (pl && pl.openings.slice(0, 2).some(o => l2.u > o.u0 - 0.4 && l2.u < o.u1 + 0.4 && l2.v > o.v0 - 0.4 && l2.v < o.v1 + 0.4)) { closed = 'well'; break; } }
    }
    for (let a = botA - 0.3; a >= botA - 1.5 && !closed; a -= 0.4) for (let bb = -1.2; bb <= 1.21 && !closed; bb += 0.6) {
      const x = e.x + fx * a - fz * bb, z = e.z + fz * a + fx * bb;
      let okP = false;
      for (const lid2 of Object.keys(per)) {
        const Q = per[lid2], l2 = Q.F.L(x, z), cc = out.concourses.find(c => c.lineId === +lid2);
        if (!cc || Math.abs(l2.u) > cc.u1 - 0.3 || Math.abs(l2.v) > cc.v1 - 0.3) continue;
        const pl = out.platforms.find(p => p.lineId === +lid2);
        if (pl && pl.openings.slice(0, 2).some(o => l2.u > o.u0 - 0.3 && l2.u < o.u1 + 0.3 && l2.v > o.v0 - 0.3 && l2.v < o.v1 + 0.3)) { closed = 'well'; break; }
        const ev = out.vertical.find(v => v.type === 'elevator' && v.lineId === +lid2); if (ev) { const le = Q.F.L(ev.from.x, ev.from.z); if (Math.abs(l2.u - le.u) < 1.6 && Math.abs(l2.v - le.v) < 1.6) { closed = 'elevator'; break; } }
        okP = true;
      }
      if (!okP && !closed && Math.abs(bb) < 0.3) closed = 'outside';   // 斜井口中线落在站厅外
    }
  }
  return { closed, best, P, yC, stL, esL, top, bot, ground };
}

// 出入口通道起点绕行：楼梯斜井（亭局部 a∈[botA,3.5]、|b|<2.1）及其两侧通道宽度范围视为禁区
function detourPassage(e, botA, wpts, yC) {
  const fx = Math.sin(e.h), fz = Math.cos(e.h), rx = -fz, rz = fx;
  const L = (p) => ({ a: (p.x - e.x) * fx + (p.z - e.z) * fz, b: (p.x - e.x) * rx + (p.z - e.z) * rz });
  const W = (a, b) => ({ x: e.x + fx * a + rx * b, y: yC, z: e.z + fz * a + rz * b });
  const A0 = botA - 6, inSh = (q) => q.a > A0 + 0.5 && q.a < 4.5 && Math.abs(q.b) < 5.2;
  const hits = (p, q) => { const n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.5) + 1; for (let k = 0; k <= n; k++) { const t = k / n; if (inSh(L({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t }))) return true; } return false; };
  const out = [wpts[0], W(A0, 0)];
  let k = 1; while (k < wpts.length - 1 && inSh(L(wpts[k]))) k++;
  const tgt = wpts[k];
  if (hits(out[1], tgt)) { const q = L(tgt), sd = Math.sign(q.b) || 1, L2 = W(A0, sd * 7); out.push(L2); if (hits(L2, tgt)) out.push(W(q.a, sd * 7)); }
  return out.concat(wpts.slice(k));
}

// 通道避让其它出入口的楼梯斜井（同站多个出入口在同一侧时，原折线会从别的斜井下方穿过）：
// 检测到穿越时，在 1 m 栅格上做 A* 绕行（障碍 = 各斜井 + 车站主体，按通道半宽外扩），再拉直成折线。
const SHAFT_PAD = 2.4 + 0.35;
// 斜井在站厅层（标高 −8 ~ −4.5）的占位：a < −4.4 处扶梯/楼梯底板已低于通道顶板
function shaftOBB(e, botA) { const a0 = botA - 0.2, a1 = -4.4, c = (a0 + a1) / 2; return { cx: e.x + Math.sin(e.h) * c, cz: e.z + Math.cos(e.h) * c, h: e.h, hl: (a1 - a0) / 2, hw: 2.4 }; }
function obbHit(o, x, z, pad) { if (o.box) pad = Math.min(pad, 2.6); const dx = x - o.cx, dz = z - o.cz, s = Math.sin(o.h), c = Math.cos(o.h), u = dx * s + dz * c, v = -dx * c + dz * s; return Math.abs(u) < o.hl + pad && Math.abs(v) < o.hw + pad; }
function segClear(a, b, obs, pad) {
  // Same half-metre samples and strict OBB test. Precompute each obstacle's
  // rotation/clearance and exclude only disjoint axis-aligned envelopes.
  // The small roundoff margin keeps borderline samples in the exact test.
  const dx = b.x - a.x, dz = b.z - a.z;
  const minX = Math.min(a.x,b.x), maxX = Math.max(a.x,b.x), minZ = Math.min(a.z,b.z), maxZ = Math.max(a.z,b.z);
  const near = [];
  for (const o of obs) {
    const p = o.box ? Math.min(pad,2.6) : pad, hl = o.hl+p, hw = o.hw+p;
    const s = Math.sin(o.h), c = Math.cos(o.h);
    const rx = Math.abs(s)*hl+Math.abs(c)*hw+1e-7, rz = Math.abs(c)*hl+Math.abs(s)*hw+1e-7;
    if (o.cx+rx < minX || o.cx-rx > maxX || o.cz+rz < minZ || o.cz-rz > maxZ) continue;
    near.push({cx:o.cx,cz:o.cz,s,c,hl,hw});
  }
  if (!near.length) return true;
  const n = Math.max(1, Math.ceil(Math.hypot(dx,dz)/0.5));
  for (let k=0;k<=n;k++) {
    const x=a.x+dx*k/n,z=a.z+dz*k/n;
    for (const o of near) {
      const dx=x-o.cx,dz=z-o.cz;
      if (Math.abs(dx*o.s+dz*o.c)<o.hl && Math.abs(-dx*o.c+dz*o.s)<o.hw) return false;
    }
  }
  return true;
}
function avoidShafts(LA, S, e, botA, wpts, yC, P) {
  const others = [];
  for (const T of LA.M.stations) { if (Math.abs(T.x - S.x) > 500 || Math.abs(T.z - S.z) > 500) continue; for (const q of T.entrances) if (!q.stair && q !== e) others.push(shaftOBB(q, botA)); }
  let hit = false;
  for (let i = 1; i < wpts.length && !hit; i++) if (!segClear(wpts[i - 1], wpts[i], others, SHAFT_PAD - 0.05)) hit = true;
  // 非末段通道穿入本站主体（绕行折线折回车站内部）：同样重新寻路（否则通道会从站厅内部穿过 / 绕过闸机）
  const own = { cx: P.box.cx, cz: P.box.cz, h: P.box.h, hl: P.box.len / 2, hw: P.box.wid / 2 };
  for (let i = 1; i < wpts.length - 1 && !hit; i++) if (!segClear(wpts[i - 1], wpts[i], [own], 2.0)) hit = true;
  if (!hit) return wpts;
  const fx = Math.sin(e.h), fz = Math.cos(e.h);
  const s0 = { x: e.x + fx * (botA - 6), y: yC, z: e.z + fz * (botA - 6) };
  const last = wpts[wpts.length - 1], l = P.F.L(last.x, last.z), sd = Math.sign(l.v) || 1;
  const tOut = { ...P.F.W(l.u, sd * (P.hw + 3.2), yC) };
  const obs = [...others, shaftOBB(e, botA)];
  for (const B of LA.boxesNear(S.x, S.z, 500)) { if (B.yBot > yC + 3.5 || B.yTop < yC - 0.6) continue; obs.push({ cx: B.cx, cz: B.cz, h: B.h, hl: B.len / 2 - 0.3, hw: B.wid / 2 - 0.3, box: true }); }
  const x0 = Math.min(s0.x, tOut.x) - 60, z0 = Math.min(s0.z, tOut.z) - 60, x1 = Math.max(s0.x, tOut.x) + 60, z1 = Math.max(s0.z, tOut.z) + 60;
  const C = 1, nx = Math.ceil((x1 - x0) / C), nz = Math.ceil((z1 - z0) / C), N = nx * nz;
  const near = obs.filter(o => o.cx > x0 - 200 && o.cx < x1 + 200 && o.cz > z0 - 200 && o.cz < z1 + 200);
  const blocked = new Uint8Array(N);
  // 按障碍物包围盒逐个栅格化（比逐格遍历全部障碍快一个量级）
  for (const o of near) {
    // 旋转矩形在 X、Z 轴的投影给出更紧的保守范围；狭长站体不用扫外接正方形。
    // 仍以原 obbHit 的同一中心、同一阈值逐格判定。每个障碍只求一次正弦、余弦。
    const pad = o.box ? Math.min(SHAFT_PAD, 2.6) : SHAFT_PAD, hl = o.hl + pad, hw = o.hw + pad;
    const s = Math.sin(o.h), c = Math.cos(o.h);
    const rx = Math.abs(s) * hl + Math.abs(c) * hw, rz = Math.abs(c) * hl + Math.abs(s) * hw;
    const i0 = Math.max(0, Math.floor((o.cx - rx - x0) / C)), i1 = Math.min(nx - 1, Math.ceil((o.cx + rx - x0) / C));
    const j0 = Math.max(0, Math.floor((o.cz - rz - z0) / C)), j1 = Math.min(nz - 1, Math.ceil((o.cz + rz - z0) / C));
    for (let j = j0; j <= j1; j++) {
      const dz = z0 + (j + 0.5) * C - o.cz;
      for (let i = i0; i <= i1; i++) {
        const k = j * nx + i, dx = x0 + (i + 0.5) * C - o.cx;
        if (!blocked[k] && Math.abs(dx * s + dz * c) < hl && Math.abs(-dx * c + dz * s) < hw) blocked[k] = 1;
      }
    }
  }
  const idx = (p) => Math.floor((p.z - z0) / C) * nx + Math.floor((p.x - x0) / C);
  // 起终点在障碍外扩区内（贴着车站侧墙/斜井）：取 6 m 内最近的空格
  const free = (k0) => { if (!blocked[k0]) return k0; const i0 = k0 % nx, j0 = Math.floor(k0 / nx); let bk = -1, bd = 1e9; for (let dj = -6; dj <= 6; dj++) for (let di = -6; di <= 6; di++) { const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= nx || j >= nz || blocked[j * nx + i]) continue; const d = di * di + dj * dj; if (d < bd) { bd = d; bk = j * nx + i; } } return bk; };
  const si = free(idx(s0)), ti = free(idx(tOut));
  if (si < 0 || ti < 0) return wpts;
  const g = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const tiX=ti%nx, tiZ=Math.floor(ti/nx);
  const H = k => Math.hypot(k%nx-tiX,Math.floor(k/nx)-tiZ);
  // Parallel numeric heaps avoid allocating a [cost,key] tuple and temporary
  // swap arrays for every relaxation; preserve the original tie ordering.
  const costs=[H(si)], keys=[si]; g[si]=0;
  const push=(cost,key)=>{
    let i=costs.length;costs.push(cost);keys.push(key);
    while(i>0){const p=(i-1)>>1;if(costs[p]<=cost)break;
      costs[i]=costs[p];keys[i]=keys[p];i=p;
    }
    costs[i]=cost;keys[i]=key;
  };
  const pop=()=>{
    const top=keys[0],cost=costs.pop(),key=keys.pop();
    if(costs.length){let i=0;
      for(;;){const a=2*i+1,b=a+1;let m=i,best=cost;
        if(a<costs.length&&costs[a]<best){m=a;best=costs[a];}
        if(b<costs.length&&costs[b]<best)m=b;
        if(m===i)break;
        costs[i]=costs[m];keys[i]=keys[m];i=m;
      }
      costs[i]=cost;keys[i]=key;
    }
    return top;
  };
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  let found = false;
  while(costs.length){
    const k=pop();if(done[k])continue;done[k]=1;if(k===ti){found=true;break;}
    const i=k%nx,j=Math.floor(k/nx),gk=g[k];
    for(let d=0;d<8;d++){const off=D8[d],ii=i+off[0],jj=j+off[1];if(ii<0||jj<0||ii>=nx||jj>=nz)continue;
      const q=jj*nx+ii;if(blocked[q]||done[q])continue;
      const ng=gk+off[2];if(ng<g[q]){g[q]=ng;prev[q]=k;push(ng+H(q),q);}
    }
  }
  if (!found) return wpts;
  const cells = []; for (let k = ti; k !== -1; k = prev[k]) cells.push({ x: x0 + ((k % nx) + 0.5) * C, y: yC, z: z0 + (Math.floor(k / nx) + 0.5) * C });
  cells.reverse(); cells.unshift(s0); cells.push(tOut);
  // 拉直：从当前点找最远的可直达点
  const out = [wpts[0], s0]; let cur = 0;
  while (cur < cells.length - 1) { let k = cells.length - 1; while (k > cur + 1 && !segClear(cells[cur], cells[k], obs, SHAFT_PAD - 0.1)) k--; out.push(cells[k]); cur = k; }
  out.push(last);
  return out.map(p => ({ x: p.x, y: yC, z: p.z }));
}

// 线段（水平）与盒体相交
function segHitsBox(a, b, B, pad) {
  const c = Math.cos(B.h), s = Math.sin(B.h);
  const L = (p) => { const dx = p.x - B.cx, dz = p.z - B.cz; return { u: dx * s + dz * c, v: -dx * c + dz * s }; };
  const A = L(a), Bp = L(b), n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
  for (let k = 0; k <= n; k++) { const t = k / n, u = A.u + (Bp.u - A.u) * t, v = A.v + (Bp.v - A.v) * t; if (Math.abs(u) < B.len / 2 - pad && Math.abs(v) < B.wid / 2 - pad) return true; }
  return false;
}
const inBox = (B, x, y, z, pad = 0) => { const c = Math.cos(B.h), s = Math.sin(B.h), dx = x - B.cx, dz = z - B.cz, u = dx * s + dz * c, v = -dx * c + dz * s; return Math.abs(u) < B.len / 2 + pad && Math.abs(v) < B.wid / 2 + pad && y > B.yBot - pad && y < B.yTop + pad; };

// ---------------- 总入口 ----------------
export class MetroLayout {
  constructor(city) {
    const M = city.metro; this.city = city; this.M = M;
    // refineEntrances 已构建的线路布置（与出入口无关）直接接管，省去重复构建
    if (M._laLines) { this.lines = M._laLines; delete M._laLines; }
    else { this.lines = new Map(); for (const line of M.lines) this.lines.set(line.id, buildLine(city, line, M)); }
    this._plat = new Map();
    for (const LL of this.lines.values()) for (const P of LL.platforms) this._plat.set(`${P.lineId}:${P.stationId}:${P.track}`, P);
    this._paths = new Map();
    // 车站结构
    this.graph = new Graph();
    this._boxGrid = new Map();
    this.stations = [];
    this._prelimBoxes();
    for (const S of M.stations) this.stations[S.id] = stationLayoutOf(this, S, this.graph);
    // 仅诊断/验收会读取全网隧道净距、通道冲突及步行连通性报告。
    // 保留原检查和结果；游戏只用上面已建好的几何、导航图与站台，不必先做全城审计。
    Object.defineProperty(this, 'checks', {
      enumerable: true, configurable: true,
      get() {
        const value = this.selfCheck();
        Object.defineProperty(this, 'checks', { value, enumerable: true, configurable: true, writable: true });
        return value;
      },
    });
  }
  // 先放置车站主体盒（用于通道避让）
  _prelimBoxes() {
    for (const S of this.M.stations) for (const lid of S.lines) {
      const LL = this.lines.get(lid), q = LL.stations.find(t => t.id === S.id), c = LL.C.at(q.s);
      const W = S.kind === 'elevated' ? 24 : (S.lines.length > 1 ? 14 : 12) + 8.8;
      const B = { station: S.id, lineId: lid, cx: c.x, cz: c.z, h: c.h, len: S.kind === 'elevated' ? 124 : 250, wid: W, yTop: S.kind === 'elevated' ? q.rail + 6.8 : CONC_Y + 5.5, yBot: S.kind === 'elevated' ? EL_CONC_Y - 0.6 : q.rail - 1.8 };
      const k = `${Math.floor(c.x / 400)},${Math.floor(c.z / 400)}`; if (!this._boxGrid.has(k)) this._boxGrid.set(k, []); this._boxGrid.get(k).push(B);
    }
  }
  boxesNear(x, z, r = 400) { const out = []; const gx = Math.floor(x / 400), gz = Math.floor(z / 400), R = Math.ceil(r / 400); for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const l = this._boxGrid.get(`${gx + i},${gz + j}`); if (l) out.push(...l); } return out; }
  platformOf(lineId, stationId, track) { return this._plat.get(`${lineId}:${stationId}:${track}`); }
  trackAt(lineId, trackId, s) { return this.lines.get(lineId).tracks[trackId].at(s); }
  stationLayout(id) { return this.stations[id]; }
  switchesOf(lineId) { return this.lines.get(lineId).switches; }
  allSwitches() { return [...this.lines.values()].flatMap(L => L.switches); }

  // 一次运行路径（终点站 A→B 或 B→A）：depTrack 为始发站台股道，arrTrack 为终到站台股道；返回 TrackPath
  // dir=+1：从 A 端（首站）开往 B 端（末站）。路径起点在始发停车标后方 PRE 米，终点在终到停车标前方（尾轨/车辆段线方向）
  tripPath(lineId, dir, depTrack, arrTrack, opt = {}) {
    const key = `${lineId}:${dir}:${depTrack}:${arrTrack}:${opt.toDepot ? 1 : 0}:${opt.fromStation ?? ''}:${opt.express ? 1 : 0}:${opt.fromDepot ? 1 : 0}`;
    if (this._paths.has(key)) return this._paths.get(key);
    const LL = this.lines.get(lineId), C = LL.C;
    const XA = LL.switches.find(x => x.end === 'A'), XB = LL.switches.find(x => x.end === 'B');
    const sA = LL.stations[0].s, sB = LL.stations[LL.stations.length - 1].s;
    const main = dir > 0 ? '+' : '-';
    const legs = [];
    const PRE = 135;
    const startStation = opt.fromStation != null ? LL.stations.find(q => q.id === opt.fromStation) : null;
    let sStart;
    if (dir > 0) {
      if (startStation && startStation.s > XA.s1 + 5) {   // 中间站始发：不经过始发渡线
        sStart = Math.max(0, startStation.s + PLAT.len / 2 - PLAT.stopGap - PRE); legs.push({ track: '+', s0: sStart, s1: XB.sFar });
      } else {
        sStart = Math.max(0, sA + PLAT.len / 2 - PLAT.stopGap - PRE);
        if (depTrack === '+') legs.push({ track: '+', s0: sStart, s1: XA.sFar });
        else { legs.push({ track: '-', s0: sStart, s1: XA.sNear }); legs.push({ diag: XA.diagonals.find(d => d.near === '-'), from: 'near', xo: XA.id }); }
        legs.push({ track: '+', s0: XA.sFar, s1: XB.sFar });
      }
      // 终到：B 端渡线（sFar 在区间侧，s 较小）
      const sEnd = opt.toDepot && LL.depotLink ? C.length - 1 : Math.min(C.length, sB + PLAT.len / 2 + (LL.line.tail.end ? 55 : 120));
      if (arrTrack === '+') legs.push({ track: '+', s0: XB.sFar, s1: sEnd });
      else { legs.push({ diag: XB.diagonals.find(d => d.near === '-'), from: 'far', xo: XB.id }); legs.push({ track: '-', s0: XB.sNear, s1: sEnd }); }
    } else {
      if (startStation && startStation.s < XB.s0 - 5) {
        sStart = Math.min(C.length, startStation.s - PLAT.len / 2 + PLAT.stopGap + PRE); legs.push({ track: '-', s0: sStart, s1: XA.sFar });
      } else {
        sStart = Math.min(C.length, sB - PLAT.len / 2 + PLAT.stopGap + PRE);
        if (opt.fromDepot && LL.depotLink) sStart = C.length - 1;
        if (depTrack === '-') legs.push({ track: '-', s0: sStart, s1: XB.sFar });
        else { legs.push({ track: '+', s0: sStart, s1: XB.sNear }); legs.push({ diag: XB.diagonals.find(d => d.near === '+'), from: 'near', xo: XB.id }); }
        legs.push({ track: '-', s0: XB.sFar, s1: XA.sFar });
      }
      const sEnd = Math.max(0, sA - PLAT.len / 2 - (LL.line.tail.start ? 55 : 120));
      if (arrTrack === '-') legs.push({ track: '-', s0: XA.sFar, s1: sEnd });
      else { legs.push({ diag: XA.diagonals.find(d => d.near === '+'), from: 'far', xo: XA.id }); legs.push({ track: '+', s0: XA.sNear, s1: sEnd }); }
    }
    // 合并相邻同股道 legs
    const merged = [];
    for (const g of legs) { const p = merged[merged.length - 1]; if (p && p.track && g.track === p.track && Math.abs(p.s1 - g.s0) < 1e-6) p.s1 = g.s1; else if (!(g.track && Math.abs(g.s1 - g.s0) < 1e-6)) merged.push({ ...g }); }
    const express = !!(opt.express && LL.fastStops);
    const parts = [];
    for (const g of merged) {
      if (!express || g.track !== main || (g.s1-g.s0)*dir <= 0) { parts.push(g); continue; }
      const ranges = dir > 0 ? LL.bypass : LL.bypass.slice().reverse();
      let u = g.s0;
      for (const r of ranges) {
        const a = dir > 0 ? r.a : r.b, b = dir > 0 ? r.b : r.a;
        if ((a-u)*dir < 0 || (g.s1-b)*dir < 0) continue;
        if (Math.abs(a-u) > .05) parts.push({ track:main,s0:u,s1:a });
        parts.push({ track:'E'+main,s0:a,s1:b }); u=b;
      }
      if (Math.abs(g.s1-u)>.05) parts.push({ track:main,s0:u,s1:g.s1 });
    }
    const path = buildPath(LL, parts, { lineId, dir, depTrack, arrTrack, express, toDepot: !!opt.toDepot, fromDepot: !!opt.fromDepot, fromStation:opt.fromStation });
    // 停站：每站的车头停车点（路径距离）
    const stops = [];
    const order = dir > 0 ? LL.stations : LL.stations.slice().reverse();
    for (const q of order) {
      if (express && !LL.fastStops.has(q.id)) continue;
      let trk = main;
      if (q.id === LL.first || q.id === LL.last) { const isDep = (dir > 0) === (q.id === LL.first); trk = isDep ? depTrack : arrTrack; }
      const P = this.platformOf(lineId, q.id, trk);
      const T = LL.tracks[trk], dStop = dir > 0 ? P.stop.plus : P.stop.minus;
      const d = path.distOf(T.elem, T.sAtD(dStop), 0);
      if (d == null) continue;
      stops.push({ stationId: q.id, track: trk, d, platform: P, doorSide: P.side * dir > 0 ? 'right' : 'left', terminal: q.id === (dir > 0 ? LL.last : LL.first), origin: q.id === (dir > 0 ? LL.first : LL.last) });
    }
    path.stops = stops.filter(st => st.d >= 0);
    path.startD = path.stops.length ? path.stops[0].d : PRE;
    // 联锁区段（终点站渡线区）在本路径上的进路：{id, dIn, dOut, move:'+'|'-'|'+-'|'-+'}
    path.zones = [];
    for (const X of [XA, XB]) {
      const lo = X.s0 - 1, hi = X.s1 + 1;
      let dIn = null, dOut = null, move = null;
      for (let i = 0; i < path.n; i++) {
        if (path.s[i] < lo || path.s[i] > hi) continue;
        if (dIn == null) dIn = path.d[i]; dOut = path.d[i];
        const P = path.pieces[path.piece[i]];
        if (P.kind === 'diag' && P.xo === X.id) move = P.elem.split(':').pop();
        else if (!move && P.kind === 'main') move = P.track;
      }
      if (dIn != null && dOut > dIn + 1) path.zones.push({ id: X.id, dIn, dOut, move });
    }
    // At each junction both services acquire the same lock until the tail clears the shared clearance.
    for (const r of LL.bypass) for (const [side,s0,s1] of [['A',r.a-15,r.a+BYPASS_FAN],['B',r.b-BYPASS_FAN,r.b+15]]) {
      const ds=[];
      for (const s of [s0,s1]) {
        const d=path.distOf(main === '+' ? '10:+' : '10:-',s) ?? path.distOf('10:E'+main,s);
        if (d!=null) ds.push(d);
      }
      if (ds.length===2) path.zones.push({ id:'10:BY'+r.index+side+main, dIn:Math.min(...ds), dOut:Math.max(...ds), move:main });
    }
    path.zones.sort((a,b)=>a.dIn-b.dIn);
    this._paths.set(key, path);
    return path;
  }
  // 自检
  selfCheck() {
    const R = { platformsOnStraight: 0, platformsChecked: 0, minPlatformRadius: Infinity, platformOffsetVar: 0, tunnelMinDist: Infinity, tunnelConflicts: [], boxTunnelConflicts: [], passageConflicts: [], entrancesMismatch: 0, passageMaxSlope: 0, entranceCount: 0, unreachable: [], stairsOutside: 0, issues: [] };
    for (const LL of this.lines.values()) for (const P of LL.platforms) {
      const T = LL.tracks[P.track]; R.platformsChecked++;
      let maxK = 0, o0 = null, ov = 0;
      for (let s = P.s - PLAT.len / 2; s <= P.s + PLAT.len / 2; s += 2.5) { const a = T.at(s); maxK = Math.max(maxK, Math.abs(a.curvature)); if (o0 == null) o0 = a.off; ov = Math.max(ov, Math.abs(a.off - o0)); }
      const rad = maxK > 0 ? 1 / maxK : Infinity; R.minPlatformRadius = Math.min(R.minPlatformRadius, rad); R.platformOffsetVar = Math.max(R.platformOffsetVar, ov);
      if (rad >= 800 && ov < 0.01) R.platformsOnStraight++; else R.issues.push(`站台不在直线/大半径段或位于过渡段: ${LL.name} ${this.M.stations[P.stationId].name} ${P.track} R=${rad.toFixed(0)} Δoff=${ov.toFixed(3)}`);
    }
    // 隧道净距：盾构段（不在车站主体/敞口内）中心线三维距离 ≥ 7.5 m
    const tun = [];
    for (const LL of this.lines.values()) for (const id of ['+', '-']) {
      const T = LL.tracks[id];
      for (let i = 0; i < T.n; i += 1) {
        if (T.y[i] > -6) continue;
        const inSt = LL.holds.some(H => H.station != null && T.s[i] >= H.s0 - 5 - 125 + 65 && T.s[i] <= H.s1 + 5 + 125 - 65);
        tun.push({ L: LL.id, id, x: T.x[i], y: T.y[i] + TUNNEL.center, z: T.z[i], s: T.s[i], inSt });
      }
    }
    const grid = new Map(), K = (x, z) => `${Math.floor(x / 30)},${Math.floor(z / 30)}`;
    R.transferMinDist = Infinity;
    for (const p of tun) { const k = K(p.x, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
    for (const p of tun) {
      const gx = Math.floor(p.x / 30), gz = Math.floor(p.z / 30);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(`${gx + i},${gz + j}`) || []) {
        if (q.L <= p.L) continue;
        const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
        if (p.inSt && q.inSt) { if (d < R.transferMinDist) R.transferMinDist = d; if (d < TUNNEL.od + 1.3 && R.tunnelConflicts.length < 20) R.tunnelConflicts.push(`换乘节点 ${p.L}${p.id}@${Math.round(p.s)} × ${q.L}${q.id}@${Math.round(q.s)} d=${d.toFixed(1)}`); continue; }
        if (d < R.tunnelMinDist) R.tunnelMinDist = d;
        if (d < TUNNEL.od + 1.3 && R.tunnelConflicts.length < 20) R.tunnelConflicts.push(`${p.L}${p.id}@${Math.round(p.s)} × ${q.L}${q.id}@${Math.round(q.s)} d=${d.toFixed(1)}`);
      }
    }
    // 车站主体与他线隧道
    for (const st of this.stations) for (const B of st.boxes) {
      if (B.kind === 'node') continue;
      for (const LL of this.lines.values()) {
        if (st.lines.includes(LL.id)) continue;
        for (const id of ['+', '-']) { const T = LL.tracks[id]; for (let i = 0; i < T.n; i += 2) { if (Math.abs(T.x[i] - B.cx) > 200 || Math.abs(T.z[i] - B.cz) > 200) continue; if (inBox(B, T.x[i], T.y[i] + TUNNEL.center, T.z[i], TUNNEL.od / 2)) { R.boxTunnelConflicts.push(`${st.name} × ${LL.name}${id}@${Math.round(T.s[i])}`); break; } } }
      }
      // 换乘站：深埋线隧道不得穿越上层站主体
      if (st.transfer && B.lineId === st.transfer.upper) {
        const LL = this.lines.get(st.transfer.deep);
        for (const id of ['+', '-']) { const T = LL.tracks[id]; for (let i = 0; i < T.n; i += 2) { if (Math.abs(T.x[i] - B.cx) > 200 || Math.abs(T.z[i] - B.cz) > 200) continue; const y = T.y[i] + TUNNEL.center; if (inBox({ ...B, yBot: B.yBot }, T.x[i], y + TUNNEL.od / 2, T.z[i], 0) && !inBox(st.boxes.find(b => b.lineId === st.transfer.deep), T.x[i], y, T.z[i], 0)) { R.boxTunnelConflicts.push(`${st.name} 上层主体 × 深埋线 ${LL.name}${id}@${Math.round(T.s[i])}`); break; } } }
      }
    }
    // 出入口与通道
    for (const st of this.stations) {
      const S = this.M.stations[st.id];
      R.entranceCount += st.entrances.length;
      if (st.entrances.length !== S.entrances.length) R.entrancesMismatch++;
      st.entrances.forEach((E, i) => {
        const e = S.entrances[i];
        const gx = E.kind === 'kiosk' ? E.kiosk.x : E.tower.x, gz = E.kind === 'kiosk' ? E.kiosk.z : E.tower.z;
        if (Math.hypot(gx - e.x, gz - e.z) > 0.01) R.entrancesMismatch++;
        if (E.crossings) R.passageConflicts.push(`${st.name} ${E.label} 通道穿越其它车站主体`);
        if (E.passage) {
          for (let k = 1; k < E.passage.length; k++) { const a = E.passage[k - 1], b = E.passage[k], L = Math.hypot(b.x - a.x, b.z - a.z); if (L > 0.1) R.passageMaxSlope = Math.max(R.passageMaxSlope, Math.abs(b.y - a.y) / L); }
          // 通道与隧道（通道底板 -0.6，顶 +3.5）
          for (let k = 1; k < E.passage.length; k++) {
            const a = E.passage[k - 1], b = E.passage[k], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3);
            for (let j = 0; j <= n; j++) {
              const x = a.x + (b.x - a.x) * j / n, z = a.z + (b.z - a.z) * j / n;
              for (const LL of this.lines.values()) for (const id of ['+', '-']) {
                const T = LL.tracks[id];
                for (let i = 0; i < T.n; i += 2) { if (Math.abs(T.x[i] - x) > 8 || Math.abs(T.z[i] - z) > 8) continue; const crown = T.y[i] + TUNNEL.center + TUNNEL.od / 2; if (Math.hypot(T.x[i] - x, T.z[i] - z) < TUNNEL.od / 2 + 3 && crown > CONC_Y - 0.6 - 0.5 && T.y[i] < -6) { R.passageConflicts.push(`${st.name} ${E.label} 通道压隧道 ${LL.name}`); i = T.n; } }
              }
            }
          }
        }
      });
    }
    // 步行连通：每个地面出入口 → 每个站台候车点
    let pairs = 0, ok = 0;
    for (const st of this.stations) {
      for (const E of st.entrances) {
        if (E.closed) { R.closedEntrances = (R.closedEntrances || 0) + 1; continue; }
        const seen = this.graph.reach(E.groundNode);
        for (const w of st.waitPoints) { pairs++; if (seen[w.node]) ok++; else if (R.unreachable.length < 20) R.unreachable.push(`${st.name} ${E.label} → ${w.lineId}${w.track} 车${w.car}门${w.door}`); }
      }
      // 反向：每个候车点 → 每个出入口（出站）
      for (const w of st.waitPoints.filter((_, i) => i % 12 === 0)) { const seen = this.graph.reach(w.node); for (const E of st.entrances.filter(E => !E.closed)) { pairs++; if (seen[E.groundNode]) ok++; else if (R.unreachable.length < 20) R.unreachable.push(`${st.name} 站台 ${w.lineId}${w.track} → ${E.label}`); } }
    }
    R.walkPairs = pairs; R.walkPairsOk = ok;
    R.minPlatformRadius = Math.round(R.minPlatformRadius);
    R.tunnelMinDist = isFinite(R.tunnelMinDist) ? +R.tunnelMinDist.toFixed(2) : '无（各线仅在换乘站相交）';
    R.transferMinDist = +R.transferMinDist.toFixed(2);
    R.ok = R.issues.length === 0 && R.tunnelConflicts.length === 0 && R.boxTunnelConflicts.length === 0 && R.passageConflicts.length === 0 && R.entrancesMismatch === 0 && ok === pairs;
    return R;
  }
}

// ---------------- 出入口选址修正（城市生成阶段，buildLots 之前调用） ----------------
// city_metro.js 按“离车站最近的路边”初选出入口，其中一部分在车站结构上无法布置（斜井压站台楼扶梯开孔、斜井口落在站厅外、
// 落地平台伸进主体、通道折回斜井下方）。这里用 planKiosk 逐个检验：保留可用的，暂停使用的换成候选点（S._cands，路边人行道外侧）
// 中可用、通道短、且尽量分布在车站四个象限的位置；目标 普通站 4 个、换乘站 6 个。随后让开风亭、重建地块保留区。
export function refineEntrances(city) {
  const steps = refineEntranceSteps(city);
  let result;
  while (!(result = steps.next()).done);
  return result.value;
}

export function* refineEntranceSteps(city, selection, record) {
  const M = city.metro, t0 = Date.now();
  const LA = Object.create(MetroLayout.prototype);
  LA.city = city; LA.M = M; LA.lines = new Map();
  for (const line of M.lines) LA.lines.set(line.id, buildLine(city, line, M));
  LA._plat = new Map(); for (const LL of LA.lines.values()) for (const P of LL.platforms) LA._plat.set(`${P.lineId}:${P.stationId}:${P.track}`, P);
  LA._boxGrid = new Map(); LA._prelimBoxes();
  const near = (x, z, r) => { for (const T of M.stations) { if (Math.abs(T.x - x) > 400 || Math.abs(T.z - z) > 400) continue; for (const q of [...T.entrances, ...T.vents]) if (Math.hypot(q.x - x, q.z - z) < r) return q; } return null; };
  const report = { removed: [], added: [], ms: 0 };
  if (selection) {
    checkPlan(selection.stations.length === M.stations.length, '地铁车站数');
    report.removed = selection.removed.slice();
    report.added = selection.added.slice();
  }
  for (const [i, S] of M.stations.entries()) {
    if (i && i % 12 === 0) yield [i / M.stations.length, '地铁出入口 · ' + i + '/' + M.stations.length];
    if (S.kind !== 'underground') continue;
    if (selection) {
      const [name, x, z, entrances, vents] = selection.stations[i];
      checkPlan(S.name === name && Math.abs(S.x - x) < .001 && Math.abs(S.z - z) < .001, '地铁车站位置');
      S.entrances = entrances.map(e => ({ ...e }));
      S.vents = vents.map(v => ({ ...v }));
      continue;
    }
    const out0 = stationLayoutOf(LA, { ...S, entrances: [] }, new Graph()), per = out0._per, F = per[S.lines.slice().sort((a, b) => LA.lines.get(b).stations.find(q => q.id === S.id).rail - LA.lines.get(a).stations.find(q => q.id === S.id).rail)[0]].F;
    const orig = S.entrances, keep = [];
    const nearStop = (x, z) => city.stops.some(st => Math.abs(st.x - x) < 14 && Math.abs(st.z - z) < 14 && Math.hypot(st.x - x, st.z - z) < 12);
    // 新增出入口的楼梯直接落入站厅时：斜井须大致顺站厅纵向（≤ 30°），横跨站厅的斜井会把站厅一端与闸机隔断
    const insideOK = (e, K) => {
      const Q = per[K.best.lid]; let d = Math.abs(e.h - Q.F.h) % Math.PI; if (d > Math.PI / 2) d = Math.PI - d;
      if (d > Math.PI / 6) return false;
      const lb = Q.F.L(K.bot.x, K.bot.z);   // 落地点离闸机线 ≥ 5 m
      return Math.abs(Math.abs(lb.u) - Q.paidHalf) > 5;
    };
    // 斜井（含 6 m 落地平台）之间不得重叠：两个斜井在站厅层相撞会堵死通行
    const shaftRect = (e, stL) => { const a0 = 3.5 - stL - 6, a1 = 3.5, c = (a0 + a1) / 2; return { cx: e.x + Math.sin(e.h) * c, cz: e.z + Math.cos(e.h) * c, h: e.h, hl: (a1 - a0) / 2, hw: 2.4 }; };
    const shaftClash = (e, stL) => {
      const r = shaftRect(e, stL), fx = Math.sin(e.h), fz = Math.cos(e.h);
      const others = keep.filter(q => q !== e && !q.stair).map(q => shaftRect(q, stL));
      for (let a = -r.hl; a <= r.hl + 0.01; a += 1) for (const b of [-2.4, 0, 2.4]) { const x = r.cx + fx * a - fz * b, z = r.cz + fz * a + fx * b; if (others.some(o => obbHit(o, x, z, 1.5))) return true; }
      return false;
    };
    const plan = (e, maxLen = 140) => { if (nearStop(e.x, e.z) || (M._kioskGround && !M._kioskGround(e.x, e.z, e.h))) return null; const K = planKiosk(LA, S, e, per, out0); if (!K.closed && K.best.inside && !e.label && !insideOK(e, K)) return null; if (!K.closed && shaftClash(e, K.stL)) return null; return !K.closed && !K.best.bad && K.best.len < maxLen ? K : null; };
    const quad = (e) => { const l = F.L(e.x, e.z); return (l.u >= 0 ? 2 : 0) + (l.v >= 0 ? 1 : 0); };
    for (const e of orig) { S.entrances = keep.concat(orig.filter(q => q !== e && !keep.includes(q))); if (plan(e, 400)) keep.push(e); else report.removed.push(`${S.name}${e.label}`); }
    S.entrances = keep;
    const target = S.lines.length > 1 ? 6 : 4, need = S.lines.length > 1 ? 4 : 2;
    if (keep.length < target && S._cands) {
      // 候选初评（间距：与全网其它出入口/风亭 ≥ 14 m）
      const pool = [];
      let nEval = 0;
      for (const c of S._cands) {
        if (nEval >= 56 || (c.d > 170 && (keep.length >= need || pool.filter(p => !p.long).length >= 6))) break;
        if (near(c.x, c.z, 14) || keep.some(q => Math.hypot(q.x - c.x, q.z - c.z) < 28)) continue;
        nEval++;
        const K = plan(c, 300); if (K) pool.push({ c, long: K.best.len >= 140, score: K.best.len + 0.5 * c.d + (K.best.inside ? 0 : 6) });
      }
      pool.sort((a, b) => a.score - b.score);
      const pick = (filter) => {
        for (const p of pool) {
          if (p.used || !filter(p.c) || (p.long && keep.length >= need)) continue;
          if (near(p.c.x, p.c.z, 14) || keep.some(q => Math.hypot(q.x - p.c.x, q.z - p.c.z) < 28)) continue;
          if (!plan(p.c, p.long ? 300 : 140)) continue;           // 复核（已选出入口的斜井会影响通道绕行）
          p.used = true; return p.c;
        }
        return null;
      };
      // 先补齐缺少出入口的象限，再按评分补足数量
      for (let pass = 0; pass < 2 && keep.length < target; pass++) {
        for (let q = 0; q < 4 && keep.length < target; q++) {
          if (pass === 0 && keep.some(e => quad(e) === q)) continue;
          const c = pick(c => quad(c) === q); if (c) { keep.push({ ...c }); }
        }
      }
      while (keep.length < target) { const c = pick(() => true); if (!c) break; keep.push({ ...c }); }
    }
    // 标签：保留原标签，新增的按 A–H 顺序补空位
    const used = new Set(keep.filter(e => e.label).map(e => e.label));
    for (const e of keep) {
      if (e.label) continue;
      const L = [...'ABCDEFGH'].find(ch => !used.has(ch + '口')); e.label = L + '口'; used.add(e.label);
      delete e.d; report.added.push(`${S.name}${e.label}`);
    }
    keep.sort((a, b) => a.label.localeCompare(b.label));
    S.entrances = keep;
    // 风亭：与出入口间距 < 14 m 时重新选位（沿用 city_metro 的候选：站两端 ±75 m、横向 34/50/70 m）
    const fx = Math.sin(S.h), fz = Math.cos(S.h), rx = -fz, rz = fx;
    S.vents = S.vents.filter(v => !keep.some(e => Math.hypot(e.x - v.x, e.z - v.z) < 14));
    if (S.vents.length < 2 && M._ventGround) for (const along of [-75, 75]) {
      if (S.vents.some(v => ((v.x - S.x) * fx + (v.z - S.z) * fz) * along > 0)) continue;
      let ok = false;
      for (const side of [1, -1]) { for (const lat of [34, 50, 70, 90]) { const x = S.x + fx * along + rx * side * lat, z = S.z + fz * along + rz * side * lat; if (M._ventGround(x, z) && !near(x, z, 14)) { S.vents.push({ x, z, h: S.h }); ok = true; break; } } if (ok) break; }
    }
    delete S._cands;
  }
  if (record) record.metro = {
    stations: M.stations.map(s => [s.name, s.x, s.z, s.entrances.map(e => ({ ...e })), s.vents.map(v => ({ ...v }))]),
    removed: report.removed, added: report.added,
  };
  // 地块保留区：出入口 r=9、风亭 r=11（由 city_metro 生成的旧记录替换）
  M.reserves = M.reserves.filter(r => !(r.r === 9 || r.r === 11) || r.corridor || r.depot);
  for (const S of M.stations) { for (const e of S.entrances) M.reserves.push({ x: e.x, z: e.z, r: 9 }); for (const v of S.vents) M.reserves.push({ x: v.x, z: v.z, r: 11 }); }
  Object.defineProperty(M, '_laLines', { value: LA.lines, enumerable: false, configurable: true });
  report.ms = Date.now() - t0;
  Object.defineProperty(M, 'entranceRefine', { value: report, enumerable: false, configurable: true });
  return report;
}

let _cache = null;
export function getMetroLayout(city) { if (!_cache || _cache.city !== city) _cache = new MetroLayout(city); return _cache; }
