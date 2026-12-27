import {fareYuan} from './fare.js';
// 车站 / 列车内可行走区域（纯 JS，node 可跑）：按 layout.stationLayout 与 render_station 的同一套尺寸生成
// “地面单元（cell）+ 障碍（blocker）”模型，供游览模式步行乘地铁使用。
//  · cell：局部坐标系中的矩形，带地面高度（常数 / 楼梯踏步函数 / 扶梯纵断面），kind: floor | stairs | esc | exit | portal
//  · blocker：矩形障碍（立柱、闸机机柜、栏杆、楼扶梯开孔、楼梯底下空间…），只作用于同高度的 floor 类单元（楼梯/扶梯本身不受影响）
//  · 角色是半径 r 的圆：圆心与圆周 8 个采样点都要落在“同一高度附近的可行走单元”上才算站得住 → 不穿墙、不掉出结构
// 另含：入口闸机（楼梯直接落在付费区时）与高架站楼梯塔的几何（渲染端 render_station.js 共用），车厢内部可行走区域，计程票价。
import { PLAT, CONC_Y } from './layout.js';
import { KIOSK, HALL } from './render_track.js';
import { CEIL_P } from './render_station.js';
import { ESC_FLAT, rampSoffit, stairSpec } from './ramp_profile.js';
import { ENT, CORR_W, CORR_H, entranceProfile, entranceShafts, entranceGateGeom, gateLinePlan, hallColumns } from './entrance_clearance.js';
export { entranceGateGeom } from './entrance_clearance.js';
import { CONSIST,metroCarPax,metroStandingPose,metroSeatOrder } from './train.js';
import { LIFT, LiftCar, towerHeading } from './lift.js';
export { towerHeading };

export const WALK = { r: 0.22, head: 2, up: 0.42, down: 0.5, rim: 0.32, cell: 6 };   // 台阶容差：圆心可上 0.42 / 下 0.5（含高度平滑滞后），圆周点相对圆心 ±0.32（楼梯侧面不能“跨下去”）
const TL = CONSIST.length;

// ---------------- 小工具 ----------------
export function frame(x, z, h) {
  const fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
  return { x, z, h, fx, fz, rx, rz, P: (u, v) => [x + fx * u + rx * v, z + fz * u + rz * v], W: (u, v, y = 0) => [x + fx * u + rx * v, y, z + fz * u + rz * v],
    L: (px, pz) => ({ u: (px - x) * fx + (pz - z) * fz, v: (px - x) * rx + (pz - z) * rz }) };
}
const area2 = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
function pip(P, x, z) { const s = area2(P) > 0 ? 1 : -1; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if (((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) * s < 0) return false; } return true; }
function minDist(P, p) { let m = Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2)); m = Math.min(m, Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1])); } return m; }
function bboxOverlap(A, B) {
  let ax0 = Infinity, ax1 = -Infinity, az0 = Infinity, az1 = -Infinity, bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (const p of A) { ax0 = Math.min(ax0, p[0]); ax1 = Math.max(ax1, p[0]); az0 = Math.min(az0, p[1]); az1 = Math.max(az1, p[1]); }
  for (const p of B) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); bz0 = Math.min(bz0, p[1]); bz1 = Math.max(bz1, p[1]); }
  return ax0 < bx1 && bx0 < ax1 && az0 < bz1 && bz0 < az1;
}
const rectPoly = (F, u0, u1, v0, v1) => [F.P(u0, v0), F.P(u1, v0), F.P(u1, v1), F.P(u0, v1)];
const subIv = (a, b, gaps) => { let segs = [[a, b]]; for (const [g0, g1] of gaps) { const o = []; for (const [s0, s1] of segs) { if (g1 <= s0 || g0 >= s1) { o.push([s0, s1]); continue; } if (g0 > s0) o.push([s0, g0]); if (g1 < s1) o.push([g1, s1]); } segs = o; } return segs.filter(s => s[1] - s[0] > 0.01); };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const norm = (u0, u1) => (u0 <= u1 ? [u0, u1] : [u1, u0]);

// 楼梯踏步高度（与 render_station.buildStairs 一致）：t 为自顶端沿下行方向的水平距离
export function stairProfile(H, Lr, landing) {
  const { N, rise, landL, n1, go } = stairSpec(H, Lr, landing);
  return (t) => {
    if (t <= 0) return 0;
    if (t >= Lr) return -H;
    let i;
    if (t < n1 * go) i = Math.floor(t / go);
    else if (t < n1 * go + landL) return -n1 * rise;
    else i = n1 + Math.floor((t - n1 * go - landL) / go);
    return -rise * (Math.min(N - 1, i) + 1);
  };
}
// 自动扶梯纵断面（与 render_station.buildEscalator 一致：两端各 1.2 m 水平段）
export function escProfile(H, Lr) { const fl = ESC_FLAT; return (t) => (t <= fl ? 0 : t >= Lr - fl ? -H : -H * (t - fl) / (Lr - 2 * fl)); }

// ---------------- 共享几何：高架站楼梯塔（亭局部坐标：a 指向车站 = e.h，b 向右）----------------
export const TOWER = { a0: -5.5, a1: 3.5, hb: 3.5, wall: 0.15, doorOut: [-1.0, 1.0], doorIn: [0.6, 2.6], f1: { b0: -3.3, b1: -1.75 }, f2: { b0: -1.65, b1: -0.1 }, fa0: -3.6, fa1: 2.4, land: [2.4, 3.35], upB: 0.0 };
// +a 指向车站：取 e.h 或 e.h+π 中更接近“塔 → 车站中心”方向的一个（玻璃塔为正方形，两者外观一致）
export function towerPlan(E, e, S) {
  const T = TOWER, y0 = E.tower.y0, y1 = E.tower.y1, ym = (y0 + y1) / 2, F = frame(e.x, e.z, towerHeading(e, S));
  return { F, y0, y1, ym, ...T,
    flight1: { top: { a: T.fa1, y: ym }, bot: { a: T.fa0, y: y0 }, b0: T.f1.b0, b1: T.f1.b1 },
    flight2: { top: { a: T.fa0, y: y1 }, bot: { a: T.fa1, y: ym }, b0: T.f2.b0, b1: T.f2.b1 } };
}

// ---------------- 车站可行走模型 ----------------
let _id = 0;
class Cell {
  constructor(o) { Object.assign(this, o); this.id = _id++; if (this.kind == null) this.kind = 'floor'; this.poly = rectPoly(this.F, this.u0, this.u1, this.v0, this.v1); }
  local(x, z) {
    const l = this.F.L(x, z);
    if (l.u < this.u0 || l.u > this.u1 || l.v < this.v0 || l.v > this.v1) return null;
    if (this.lift && !this.lift.contains(l)) return null;
    // 站台在弯道上并非矩形。仅站台边沿使用实际铺装边界；楼梯、障碍物等仍按原坐标碰撞。
    if (this.lowEdge && l.v < this.lowEdge(l.u)) return null;
    if (this.highEdge && l.v > this.highEdge(l.u)) return null;
    return l;
  }
  yAt(l) { return this.prof ? this.yTop + this.prof(l.u) : this.y; }
}
export class StationWalk {
  constructor(LA, sid, city, opt = {}) {
    this.LA = LA; this.city = city; this.sid = sid; this.st = LA.stationLayout(sid); this.S = LA.M.stations[sid];
    this.cells = []; this.blockers = []; this.gates = []; this.portals = []; this.exits = []; this.ramps = []; this.towers = []; this.kiosks = [];
    this.groundY = opt.groundY || (() => 0.15);
    if (this.S.kind === 'elevated') this._elevated(); else this._underground();
    this._entrances();
    this.lifts = this.st.vertical.filter(v => v.type === 'elevator').map(v => this._lift(v));
    this._index();
  }
  // 井道始终阻挡普通地面（包括与井口重合的其它楼层），只有随轿厢移动的单元能承载乘客。
  _lift(v) {
    const F = frame(v.from.x, v.from.z, v.h), lift = new LiftCar(v, F), a = LIFT.shaft, b = LIFT.sill;
    this.block(F, -a, a, -a, a, Math.min(v.from.y, v.to.y) - .2, Math.max(v.from.y, v.to.y) + 2.65, { lift });
    lift.cell = this.cell({ F, kind: 'lift', area: 'lift', level: 'lift', lineId: v.lineId, ent: v.ent, zone: v.purpose === 'entrance' ? 'unpaid' : 'paid',
      u0: -b, u1: b, v0: -a, v1: a, y: lift.y, ceil: 2.32, lift });
    return lift;
  }
  // ---------- 构建 ----------
  cell(o) { const c = new Cell(o); this.cells.push(c); return c; }
  block(F, u0, u1, v0, v1, y0, y1, extra = {}) { [u0, u1] = norm(u0, u1); [v0, v1] = norm(v0, v1); const b = { F, u0, u1, v0, v1, y0, y1, on: true, ...extra }; b.poly = rectPoly(F, u0, u1, v0, v1); this.blockers.push(b); return b; }
  ramp(kind, top, bot, w, o = {}) {
    const dx = bot.x - top.x, dz = bot.z - top.z, Lr = Math.hypot(dx, dz), F = frame(top.x, top.z, Math.atan2(dx, dz)), H = top.y - bot.y;
    const prof = kind === 'stairs' ? stairProfile(H, Lr, !!o.landing) : escProfile(H, Lr);
    const c = this.cell({ kind, F, u0: -0.35, u1: Lr + 0.35, v0: -w, v1: w, yTop: top.y, prof, noBlock: true, Lr, H, ceil: 2.6, ...o });
    this.ramps.push(c);
    return c;
  }
  // 自动扶梯：dir 'up' / 'down'；入口在起始端
  escalator(v, w = 1.2) {
    const top = v.from.y > v.to.y ? v.from : v.to, bot = v.from.y > v.to.y ? v.to : v.from, hw = Math.min(0.5, w / 2) - 0.06;
    const c = this.ramp('esc', top, bot, hw + 0.1, { dir: v.dir, lineId: v.lineId, purpose: v.purpose });
    c.esc = { dirU: v.dir === 'up' ? -1 : 1, speed: 0.5, entryU: v.dir === 'up' ? c.Lr : 0 };
    return c;
  }
  stairs(v) { const top = v.from.y > v.to.y ? v.from : v.to, bot = v.from.y > v.to.y ? v.to : v.from; return this.ramp('stairs', top, bot, v.width / 2 + 0.02, { landing: !!v.landing, lineId: v.lineId, purpose: v.purpose }); }
  // 只拦实体底板净空不足 2 m 的梯脚。单调剖面的分界在建站时算一次；
  // 行走时仍用原来的矩形索引和角色圆周 8 点。两侧预留裙板、扶手，宽度相互覆盖，
  // 不再用覆盖整个梯井的额外矩形封住下层。上层井口和下层的开口接驳不变。
  rampFoot(c, uEnd = c.Lr - 0.4, pad = 0.3) {
    const y = c.yTop - c.H;
    c.soffit = rampSoffit(c);
    let lo = 0, hi = uEnd;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (c.soffit(mid) > y + WALK.head) lo = mid; else hi = mid;
    }
    return this.block(c.F, lo, uEnd, c.v0 - pad, c.v1 + pad, y - 0.2, y + 2.6, { foot: true });
  }

  // 闸机组（与 render_station.buildGateLine 一致）
  gateLine(F, g, conc, yC, lid, startIdx, shafts) {
    const {u, ue, v0, v1, nG, pitch, vA, svc, vs, tvm, walls} = gateLinePlan(F, g, conc, shafts);
    const yy = [yC - 0.1, yC + 2.4];
    for (const [a, b] of subIv(v0 - .5, v1 + .5, [[vA - 0.15, vA + nG * pitch + 0.15], svc, ...walls])) this.block(F, u - 0.06, u + 0.06, a, b, ...yy);
    for (let k = 0; k <= nG; k++) { const v = vA + k * pitch; this.block(F, u - 0.77, u + 0.77, v - 0.1, v + 0.1, ...yy, { cabinet: true }); }
    for (let k = 0; k < nG; k++) {
      const v = vA + (k + 0.5) * pitch;
      const flap = this.block(F, u - 0.05, u + 0.05, v - 0.36, v + 0.36, ...yy, { flap: true });
      // paidDir：局部 u 轴上指向付费区的方向（站厅中部为付费区）
      this.gates.push({ idx: startIdx + k, F, u, v, y: yC, lineId: lid, flap, paidDir: -ue, kind: 'line', half: 0.34, exitLabels: g.exitLabels });
    }
    this.block(F, u - 2.45, u + 2.45, svc[0] - 0.05, svc[1] + 0.2, ...yy);   // 客服中心
    if (tvm != null) this.block(F, u + ue * (tvm - .5), u + ue * (tvm + 4.1), v0 - 0.1, v0 + 0.9, ...yy, { tvm: true });   // 售票机
    const us = u + ue * 9;
    this.block(F, us - 1.2, us + 1.2, vs - 0.48, vs + 0.48, ...yy);         // 安检机
    for (const e of [-1, 1]) this.block(F, us + ue * 2.2 - 0.08, us + ue * 2.2 + 0.08, vs + e * 0.5 - 0.07, vs + e * 0.5 + 0.07, ...yy);
    return nG;
  }

  _platformDoors(floor, pl) {
    // 从屏蔽门朝向股道的符号。岛式和侧式相反，与列车 A/B 端无关。
    const tsd = -pl.side, F = floor.F;
    const edge = pl.edge.map(p => F.L(p.x, p.z));
    const vs = edge.map(p => p.v);
    if (tsd > 0) floor.v1 = Math.max(...vs);
    else floor.v0 = Math.min(...vs);
    floor.poly = rectPoly(F, floor.u0, floor.u1, floor.v0, floor.v1);
    floor[tsd > 0 ? 'highEdge' : 'lowEdge'] = u => {
      let lo = 0, hi = edge.length - 1;
      while (hi - lo > 1) { const mid = (hi + lo) >> 1; if (edge[mid].u <= u) lo = mid; else hi = mid; }
      const a = edge[lo], b = edge[hi];
      return a.v + (b.v - a.v) * clamp((u - a.u) / (b.u - a.u), 0, 1) - tsd * 0.02;
    };
    // 每个门洞独立以渲染用的门心和切线为基准，不能将弯道门洞投到车站中心切线上。
    for (const d of pl.psd) {
      this.portals.push(this.cell({ kind: 'portal', F: frame(d.x, d.z, d.h),
        u0: -d.width / 2, u1: d.width / 2, v0: -0.65, v1: 0.65, y: floor.y,
        level: 'platform', lineId: pl.lineId, track: pl.track, psd: d, enabled: false,
        ceil: 2.4, zone: 'paid', cross: tsd * 0.15, tsd }));
    }
  }

  _underground() {
    const LA = this.LA, st = this.st, M = LA.M;
    const lids = st.lines.slice().sort((a, b) => LA.lines.get(b).stations.find(q => q.id === st.id).rail - LA.lines.get(a).stations.find(q => q.id === st.id).rail);
    this.lids = lids; this.per = {};
    const shafts = entranceShafts(st);
    let gateIdx = 0;
    for (const lid of lids) {
      const LL = LA.lines.get(lid), q = LL.stations.find(t => t.id === st.id), box = st.boxes.find(b => b.kind === 'main' && b.lineId === lid);
      const F = frame(box.cx, box.cz, box.h), rail = q.rail, yP = rail + PLAT.floor, yC = CONC_Y;
      const plat = st.platforms.find(p => p.lineId === lid), conc = st.concourses.find(c => c.lineId === lid);
      const Wp = plat.width / 2, offP = Math.abs(LL.tracks['+'].at(q.s).off);
      const P = this.per[lid] = { F, rail, yP, yC, Wp, offP, plat, conc, LL, box };
      // ---- 站台层 ----
      P.platCell = this.cell({ F, u0: -HALL + 0.25, u1: HALL - 0.25, v0: -(Wp - 0.02), v1: Wp - 0.02, y: yP, level: 'platform', lineId: lid, zone: 'paid', ceil: CEIL_P, area: 'platform' });
      // 屏蔽门端部以外：站台边缘无门，留 1 m
      for (const ue of [-1, 1]) for (const sd of [-1, 1]) this.block(F, ue * 60.3, ue * HALL, sd * (Wp - 1.0), sd * (Wp + 0.5), yP - 0.2, yP + 3);
      // 车门过渡区（屏蔽门门洞 → 车厢门口），列车开门时启用
      for (const tr of ['+', '-']) this._platformDoors(P.platCell, LA.platformOf(lid, st.id, tr));
      const openings = plat.openings, wellPolys = openings.slice(0, 2).map(o => rectPoly(F, o.u0, o.u1, o.v0, o.v1));
      const transferHoles = openings.slice(2).map(o => o.poly || rectPoly(F, o.u0, o.u1, o.v0, o.v1));
      const elev = st.vertical.find(v => v.type === 'elevator' && v.lineId === lid && v.purpose === 'platform');
      const elevPoly = elev ? (() => { const l = F.L(elev.from.x, elev.from.z); return rectPoly(F, l.u - 1.1, l.u + 1.1, l.v - 1.1, l.v + 1.1); })() : null;
      if (elev) { const l = F.L(elev.from.x, elev.from.z); P.elev = { F, u: l.u, v: l.v, yP, yC }; }
      const runs = st.transferRuns && st.transfer && st.transfer.deep === lid ? st.transferRuns : [];
      const tFoot = runs.map(R => rectPoly(F, Math.min(R.u0 - R.k * 0.3, R.u0 + R.k * (R.stairs + 1)), Math.max(R.u0 - R.k * 0.3, R.u0 + R.k * (R.stairs + 1)), Math.min(R.v0, R.v1), Math.max(R.v0, R.v1)));
      const colOk = (u, v) => { const pc = F.P(u, v); return ![...wellPolys, ...transferHoles, ...tFoot, ...(elevPoly ? [elevPoly] : [])].some(h => pip(h, pc[0], pc[1]) || bboxOverlap(h, rectPoly(F, u - 1.2, u + 1.2, v - 1.0, v + 1.0)) && minDist(h, pc) < 1.2); };
      const ceilP = yP + CEIL_P;
      for (let u = -58.5; u <= 58.6; u += 9) for (const sd of [-1, 1]) if (colOk(u, sd * 3.6)) this.block(F, u - 0.38, u + 0.38, sd * 3.6 - 0.38, sd * 3.6 + 0.38, yP - 0.2, ceilP, { column: true });
      for (let u = -49.5; u <= 49.6; u += 18) for (const sd of [-1, 1]) { if (!colOk(u + 4.5, sd * 3.6)) continue; this.block(F, u + 2.6, u + 6.4, sd * 3.6 - 0.24, sd * 3.6 + 0.24, yP - 0.2, yP + 0.5, { bench: { u0: u + 2.6, u1: u + 6.4, v: sd * 3.6, sd } }); }
      // 换乘开孔（上层站台）
      for (const o of openings.slice(2)) {
        if (o.poly) this.block(frameFromPoly(o.poly), ...polyUV(o.poly), yP - 0.2, yP + 3, { well: true, transfer: true });
        else this.block(F, o.u0, o.u1, o.v0, o.v1, yP - 0.2, yP + 3, { well: true, transfer: true });
      }
      // ---- 站厅层 ----
      P.concCell = this.cell({ F, u0: conc.u0, u1: conc.u1, v0: conc.v0, v1: conc.v1, y: yC, level: 'concourse', lineId: lid, ceil: st.hall.height, area: 'concourse' });
      for (const o of openings.slice(0, 2)) this.block(F, o.u0, o.u1, o.v0, o.v1, yC - 0.3, yC + 3, { well: true });
      const keepClear = [...wellPolys, ...(elevPoly ? [elevPoly] : []), ...shafts.map(s => s.keepClear)];
      for (const u of hallColumns(conc)) for (const sd of [-1, 1]) {
        const pc = F.P(u, sd * 3.6); if (keepClear.some(h => minDist(h, pc) < 1.0 || pip(h, pc[0], pc[1]))) continue;
        this.block(F, u - 0.37, u + 0.37, sd * 3.6 - 0.37, sd * 3.6 + 0.37, yC - 0.2, yC + st.hall.height, { column: true });
      }
      for (const g of st.gates.filter(g => g.lineId === lid && g.u != null)) gateIdx += this.gateLine(F, g, conc, yC, lid, gateIdx, shafts);
      // ---- 站台楼扶梯 ----
      for (const v of st.vertical.filter(v => v.lineId === lid && v.purpose === 'platform')) {
        if (v.type === 'stairs') { const c = this.stairs(v); this.rampFoot(c); c.lineId = lid; }
        else if (v.type === 'escalator') { const c = this.escalator(v); c.lineId = lid; this.rampFoot(c, c.Lr - 1.0); }
      }
    }
    this.gateCount = gateIdx;
    // ---- 换乘楼扶梯 ----
    if (st.transfer && st.transferRuns) {
      for (const v of st.vertical.filter(v => v.purpose === 'transfer')) {
        if (v.type === 'stairs') { const c = this.stairs(v); this.rampFoot(c); }
        else { const c = this.escalator(v); this.rampFoot(c, c.Lr - 1.0); }
      }
      const D = this.per[st.transfer.deep];
      // 换乘斜井的金属隔板（render_station.transferRun），只留其真实窄边的低矮段。
      for (const R of st.transferRuns) {
        const H = R.yTop - R.yBot, v = R.k * 3.1;
        const start = Math.min((H + 1.1 - WALK.head) * R.esc, (H - .4 - WALK.head) * R.stairs) / H;
        const end = (H + 2.6 - CEIL_P) * R.stairs / H;
        this.block(D.F, R.u0 + R.k * start, R.u0 + R.k * end, v - .06, v + .06, D.yP - .2, D.yP + 2.6, { foot: true });
      }
    }
  }

  _elevated() {
    const LA = this.LA, st = this.st, S = this.S, lid = st.lines[0], LL = LA.lines.get(lid), q = LL.stations.find(t => t.id === st.id);
    const box = st.boxes[0], F = frame(box.cx, box.cz, box.h), rail = q.rail, yP = rail + PLAT.floor, yC = box.levels.concourse;
    const cc = st.concourses[0];
    this.lids = [lid];
    const P = this.per = { [lid]: { F, rail, yP, yC, LL, box } };
    P[lid].concCell = this.cell({ F, u0: cc.u0, u1: cc.u1, v0: cc.v0, v1: cc.v1, y: yC, level: 'concourse', lineId: lid, ceil: rail - 2.4 - yC, area: 'concourse' });
    let gi = 0; for (const g of st.gates) gi += this.gateLine(F, g, { v0: cc.v0, v1: cc.v1 }, yC, lid, gi);
    this.gateCount = gi;
    // 桥墩（与 city_metro_geo.js 一致）
    const FS = frame(S.x, S.z, S.h), cd = (x, z) => (this.city && this.city.carriageDist ? this.city.carriageDist(x, z) : 99);
    for (let a = -55; a <= 55; a += 22) for (const sd of [-1, 1]) { const p = FS.P(a, sd * 10.5); if (cd(p[0], p[1]) < 1.0) continue; this.block(FS, a - 0.85, a + 0.85, sd * 10.5 - 0.85, sd * 10.5 + 0.85, -1, rail - 2, { column: true }); }
    for (const tr of ['+', '-']) {
      const Pl = LA.platformOf(lid, st.id, tr), sd = tr === '+' ? 1 : -1, plat = st.platforms.find(p => p.track === tr);
      const v0 = Math.min(Math.abs(plat.v0), Math.abs(plat.v1)), v1 = Math.max(Math.abs(plat.v0), Math.abs(plat.v1));
      P[lid]['plat' + tr] = this.cell({ F, u0: -59.8, u1: 59.8, v0: sd > 0 ? v0 + 0.02 : -v1 + 0.15, v1: sd > 0 ? v1 - 0.15 : -v0 - 0.02, y: yP, level: 'platform', lineId: lid, track: tr, zone: 'paid', ceil: 5.0, area: 'platform' });
      for (const o of plat.openings) if (!o.lift) this.block(F, o.u0, o.u1, o.v0, o.v1, yP - 0.3, yP + 3, { well: true });
      for (const u of [-37, -7, 23]) this.block(F, u, u + 3.5, sd * 10.0 - 0.24, sd * 10.0 + 0.24, yP - 0.2, yP + 0.5, { bench: { u0: u, u1: u + 3.5, v: sd * 10.0, sd } });
      for (const u of [-45, -15, 15, 45]) this.block(F, u - 1.3, u + 1.3, sd * 10.82, sd * 11.0, yP - 0.2, yP + 2.6);
      this._platformDoors(P[lid]['plat' + tr], Pl);
    }
    for (const v of st.vertical) {
      if (v.type === 'stairs') { const c = this.stairs(v); this.rampFoot(c); }
      else if (v.type === 'escalator') { const c = this.escalator(v, 1.0); this.rampFoot(c, c.Lr - 1.0); }
    }
  }

  _entrances() {
    const st = this.st, S = this.S, pr = entranceProfile();
    st.entrances.forEach((E, i) => {
      const e = S.entrances[i];
      if (E.kind === 'tower') { this._tower(E, e, i); return; }
      const FK = frame(e.x, e.z, e.h);
      const gy = this.groundY(e.x + Math.sin(e.h) * 6.2, e.z + Math.cos(e.h) * 6.2);
      const k = { idx: i, label: e.label, F: FK, e, E };
      k.apron = this.cell({ F: FK, u0: KIOSK.f1 - 0.4, u1: 5.0, v0: -2.02, v1: 2.02, y: 0.25, level: 'ground', zone: 'unpaid', ceil: 2.5, area: 'kiosk', ent: i });
      k.exit = this.cell({ kind: 'exit', F: FK, u0: 4.95, u1: 7.6, v0: -2.7, v1: 2.7, y: gy, level: 'ground', zone: 'unpaid', ceil: 3, area: 'street', ent: i, noBlock: true });
      this.exits.push(k.exit);
      // 楼梯（b∈[stB0,stB1]，扶手内侧）与上行扶梯（b∈[escB0,escB1]）
      k.stairs = this.cell({ kind: 'stairs', F: FK, u0: pr.aB - 0.35, u1: KIOSK.f1 + 0.35, v0: ENT.stB0 + 0.1, v1: ENT.stB1 - 0.02, yTop: 0, prof: (a) => pr.stairY(a), noBlock: true, ceil: 2.6, area: 'entranceStairs', ent: i });
      k.esc = this.cell({ kind: 'esc', F: FK, u0: pr.esc.a3 - 0.3, u1: KIOSK.f1 + 0.3, v0: ENT.escB0 + 0.14, v1: ENT.escB1 - 0.14, yTop: 0, prof: (a) => pr.escY(a), noBlock: true, ceil: 2.6, area: 'entranceEsc', ent: i, dir: 'up' });
      k.esc.esc = { dirU: 1, speed: 0.5, entryU: pr.esc.a3 };
      this.ramps.push(k.stairs, k.esc);
      if (E.closed) {   // 暂停使用：楼梯口拉起围栏
        k.closed = E.closed; k.stairs.enabled = false; k.esc.enabled = false;
        this.block(FK, KIOSK.f1 - 0.2, KIOSK.f1 + 0.25, -2.1, 2.1, -0.5, 2.5, { barrier: true });
      }
      // 斜井底部扶梯一侧的地坪（扶梯末端 → 斜井口）
      k.pad = this.cell({ F: FK, u0: pr.aB - 0.1, u1: pr.esc.a3 + 0.4, v0: ENT.stB1 - 0.02, v1: KIOSK.hw - 0.02, y: CONC_Y, level: 'concourse', zone: 'unpaid', ceil: 3.0, area: 'shaft', ent: i });
      // 斜井外壁：站厅层禁止穿越
      this.block(FK, pr.aB + 0.02, KIOSK.f0 + .2, -ENT.shell, ENT.shell, CONC_Y - 0.3, CONC_Y + st.hall.height, { shaft: true, ent: i });
      if (!E.closed && E.joins.inside) {
        // 斜接站厅的梯底可能只剩半边地面。补全落地平台，但仍受闸机、井口、侧墙等实体约束。
        k.landing = this.cell({ F: FK, u0: pr.aB - ENT.apron, u1: pr.aB + .02, v0: -ENT.w, v1: ENT.w,
          y: CONC_Y, level: 'concourse', ceil: st.hall.height, area: 'concourse', ent: i, lineId: E.joins.lineId });
      }
      // 通道
      const Pp = E.passage.map(p => [p.x, p.z]);
      k.corr = [];
      for (let j = 0; j + 1 < Pp.length; j++) {
        const a = Pp[j], b = Pp[j + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) continue;
        const last = j + 2 === Pp.length, F2 = frame(a[0], a[1], Math.atan2(b[0] - a[0], b[1] - a[1]));
        k.corr.push(this.cell({ F: F2, u0: j === 0 ? -0.02 : -CORR_W, u1: L + (last ? 1.3 : CORR_W), v0: -CORR_W + 0.02, v1: CORR_W - 0.02, y: CONC_Y, level: 'concourse', zone: 'unpaid', ceil: CORR_H, area: 'passage', ent: i }));
      }
      // 楼梯直接落入付费区：入口闸机（4 通道）
      const eg = !E.closed && st.gates.find(g => g.entrance === e.label && g.u == null);
      if (eg) {
        const G = entranceGateGeom(), yy = [CONC_Y - 0.1, CONC_Y + 2.4];
        for (const b of G.cab) this.block(FK, G.a - 0.77, G.a + 0.77, b - 0.1, b + 0.1, ...yy, { cabinet: true });
        for (const sd of [-1, 1]) this.block(FK, G.a0, G.a1 + 0.3, sd * G.side - 0.06, sd * (G.side + 0.06), ...yy);
        for (const sd of [-1, 1]) this.block(FK, G.a - 0.06, G.a + 0.06, G.wing(sd), sd * (G.side + 0.06), ...yy);
        k.gates = [];
        G.lanes.forEach((b) => {
          const flap = this.block(FK, G.a - 0.05, G.a + 0.05, b - 0.36, b + 0.36, ...yy, { flap: true });
          const g = { idx: -1, F: FK, u: G.a, v: b, y: CONC_Y, lineId: eg.lineId, flap, paidDir: -1, kind: 'entrance', half: 0.34, ent: i, exitLabels: eg.exitLabels };
          this.gates.push(g); k.gates.push(g);
        });
      }
      this.kiosks.push(k);
    });
    if (S.kind !== 'elevated') this._concWalls();
    // 入口闸机下标接在线路闸机之后（render_station 按同样顺序生成）
    let n = this.gateCount || 0;
    for (const g of this.gates) if (g.kind === 'entrance') g.idx = n++;
  }

  // 站厅外墙（实心）：只在出入口通道最后一段接入处开洞；换乘站两线站厅相交处不设墙。
  // 防止贴着车站侧墙走的通道（与站厅矩形部分重叠）成为绕过闸机的捷径。
  _concWalls() {
    const st = this.st, concs = this.lids.map(l => ({ lid: l, P: this.per[l], c: this.per[l].conc }));
    const inConc = (x, z, skip) => concs.some(q => { if (q === skip) return false; const l = q.P.F.L(x, z); return l.u > q.c.u0 - 0.05 && l.u < q.c.u1 + 0.05 && l.v > q.c.v0 - 0.05 && l.v < q.c.v1 + 0.05; });
    const lastCorr = this.kiosks.filter(k => k.corr && k.corr.length).map(k => k.corr[k.corr.length - 1]);
    const pr = entranceProfile(), insideK = this.kiosks.filter(k => !k.tower && !k.closed && k.E.joins && k.E.joins.inside);
    const inOpening = (x, z) => lastCorr.some(c => { const l = c.F.L(x, z); return l.u > c.u1 - 6 && l.u < c.u1 + 1 && Math.abs(l.v) < 2.45; }) ||
      insideK.some(k => { const l = k.F.L(x, z); return l.u > pr.aB - ENT.apron - .4 && l.u < KIOSK.f0 + .2 && Math.abs(l.v) < ENT.shell; });
    for (const q of concs) {
      const F = q.P.F, c = q.c, T = 0.3, y0 = c.y ?? CONC_Y;
      const I = 0.35;   // 墙体向站厅内侧也占 0.35 m（> 角色半径，贴墙经过的楼梯/斜井不能从侧面“擦边”进入站厅）
      const walls = [[c.u0, c.u1, c.v1 - I, c.v1 + T, 'u'], [c.u0, c.u1, c.v0 - T, c.v0 + I, 'u'], [c.u1 - I, c.u1 + T, c.v0, c.v1, 'v'], [c.u0 - T, c.u0 + I, c.v0, c.v1, 'v']];
      for (const [u0, u1, v0, v1, ax] of walls) {
        const a0 = ax === 'u' ? u0 : v0, a1 = ax === 'u' ? u1 : v1, step = 0.5;
        let run = null;
        const flush = (aEnd) => { if (run != null && aEnd - run > 0.05) { if (ax === 'u') this.block(F, run, aEnd, v0, v1, CONC_Y - 0.3, CONC_Y + st.hall.height, { concWall: true }); else this.block(F, u0, u1, run, aEnd, CONC_Y - 0.3, CONC_Y + st.hall.height, { concWall: true }); } run = null; };
        for (let a = a0; a <= a1 + 1e-6; a += step) {
          const um = ax === 'u' ? a : (u0 + u1) / 2, vm = ax === 'u' ? (v0 + v1) / 2 : a, p = F.P(um, vm);
          const solid = !inConc(p[0], p[1], q) && !inOpening(p[0], p[1]);
          if (solid && run == null) run = a; else if (!solid) flush(a - step / 2);
        }
        flush(a1);
      }
      void y0;
    }
  }

  _tower(E, e, i) {
    const T = towerPlan(E, e, this.S), F = T.F, y0 = T.y0, y1 = T.y1, ym = T.ym;
    const k = { idx: i, label: e.label, F, e, E, tower: true, plan: T };
    const gy = this.groundY(...F.P(T.a0 - 1.6, 0));
    k.exit = this.cell({ kind: 'exit', F, u0: T.a0 - 2.8, u1: T.a0 - 0.1, v0: -1.6, v1: 1.6, y: gy, level: 'ground', zone: 'unpaid', ceil: 3, area: 'street', ent: i, noBlock: true });
    this.exits.push(k.exit);
    const inA = T.a0 + T.wall, inB = T.hb - T.wall;
    k.door = this.cell({ F, u0: T.a0 - 0.35, u1: inA + 0.4, v0: T.doorOut[0] + 0.02, v1: T.doorOut[1] - 0.02, y: y0, level: 'ground', zone: 'unpaid', ceil: 2.4, area: 'tower', ent: i, noBlock: true });
    k.lobby = [this.cell({ F, u0: inA, u1: T.fa0, v0: -inB, v1: inB, y: y0, level: 'ground', zone: 'unpaid', ceil: 5.5, area: 'tower', ent: i }),
      this.cell({ F, u0: T.fa0 - 0.2, u1: T.a1 - T.wall, v0: T.upB + 0.05, v1: inB, y: y0, level: 'ground', zone: 'unpaid', ceil: 5.5, area: 'tower', ent: i })];
    const fl = (f) => { const top = { x: F.P(f.top.a, 0)[0], z: F.P(f.top.a, 0)[1], y: f.top.y }, bot = { x: F.P(f.bot.a, 0)[0], z: F.P(f.bot.a, 0)[1], y: f.bot.y }; const c = this.ramp('stairs', top, bot, 1, { area: 'towerStairs', ent: i }); const bc = (f.b0 + f.b1) / 2, hw = (f.b1 - f.b0) / 2 - 0.08; c.F = frame(...F.P(f.top.a, bc), c.F.h); c.v0 = -hw; c.v1 = hw; c.poly = rectPoly(c.F, c.u0, c.u1, c.v0, c.v1); return c; };
    k.f1 = fl(T.flight1); k.f2 = fl(T.flight2);
    k.landing = this.cell({ F, u0: T.land[0] - 0.3, u1: T.land[1], v0: T.f1.b0, v1: T.f2.b1, y: ym, level: 'tower', zone: 'unpaid', ceil: 2.4, area: 'tower', ent: i });
    k.upper = [this.cell({ F, u0: inA, u1: T.fa0 + 0.3, v0: -inB, v1: inB, y: y1, level: 'concourse', zone: 'unpaid', ceil: 3.0, area: 'tower', ent: i }),
      this.cell({ F, u0: T.fa0, u1: T.a1 - T.wall + 0.2, v0: T.upB + 0.1, v1: inB, y: y1, level: 'concourse', zone: 'unpaid', ceil: 3.0, area: 'tower', ent: i })];
    // 连廊：塔内门 → 站厅玻璃墙门洞 → 站厅内 1.5 m
    const P0 = this.per[this.lids[0]], Fs = P0.F, cc = this.st.concourses[0];
    const c0 = F.P(T.a1, 0), l0 = Fs.L(c0[0], c0[1]), sd = Math.sign(l0.v) || 1;
    const dWall = Math.abs(l0.v) - Math.abs(sd > 0 ? cc.v1 : cc.v0);   // 塔内墙面 → 站厅墙（沿塔轴）
    k.bridge = this.cell({ F, u0: T.a1 - T.wall - 0.5, u1: T.a1 + Math.max(0, dWall) + 1.6, v0: T.doorIn[0] + 0.02, v1: T.doorIn[1] - 0.02, y: y1, level: 'concourse', zone: 'unpaid', ceil: 2.4, area: 'bridge', ent: i, noBlock: true });
    k.wallDoor = { F, a: T.a1 + Math.max(0, dWall), b0: T.doorIn[0], b1: T.doorIn[1], sd, dWall };
    // 塔壁（门洞以外）
    const yy = [y0 - 0.5, y1 + 3];
    this.block(F, T.a0 - 0.1, T.a0 + T.wall, -T.hb, T.doorOut[0], ...yy); this.block(F, T.a0 - 0.1, T.a0 + T.wall, T.doorOut[1], T.hb, ...yy);
    this.block(F, T.a1 - T.wall, T.a1 + 0.1, -T.hb, T.doorIn[0], ...yy); this.block(F, T.a1 - T.wall, T.a1 + 0.1, T.doorIn[1], T.hb, ...yy); this.block(F, T.a1 - T.wall, T.a1 + 0.1, T.doorIn[0], T.doorIn[1], y0 - 0.5, y1 - 1);
    this.block(F, T.a0, T.a1, -T.hb - 0.1, -T.hb + T.wall, ...yy); this.block(F, T.a0, T.a1, T.hb - T.wall, T.hb + 0.1, ...yy);
    this.kiosks.push(k); this.towers.push(k);
  }

  _index() {
    const C = WALK.cell; this.grid = new Map(); this.bgrid = new Map();
    const put = (G, poly, it) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) { const k = i * 100003 + j; let a = G.get(k); if (!a) G.set(k, a = []); a.push(it); }
    };
    for (const c of this.cells) put(this.grid, c.poly, c);
    for (const b of this.blockers) put(this.bgrid, b.poly, b);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const c of this.cells) for (const p of c.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    this.bounds = { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
  }

  // ---------- 查询 ----------
  _at(G, x, z) { const C = WALK.cell; return G.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) || EMPTY; }
  blocked(x, z, y, cell = null) {
    for (const b of this._at(this.bgrid, x, z)) {
      if (!b.on || y < b.y0 || y > b.y1) continue;
      // 个别出入口间距过近（city_metro 数据），通道与相邻斜井重叠：通道内不再按斜井阻挡
      if (b.shaft && cell && cell.area === 'passage' && cell.ent !== b.ent) continue;
      if (b.shaft && cell && cell.ent === b.ent && cell.area === 'shaft') continue;   // 本出入口斜井底的地坪
      if (b.lift && cell?.lift === b.lift) continue;
      if (cell && cell.noBlock && !b.lift) continue;                                           // 楼梯/扶梯/门洞：不受下层地面障碍约束
      const l = b.F.L(x, z); if (l.u >= b.u0 && l.u <= b.u1 && l.v >= b.v0 && l.v <= b.v1) return b;
    }
    return null;
  }
  /**
   * 点 (x,z) 在参考高度 yRef 附近的地面：返回 {cell, y, l} 或 null。
   * cur：角色当前所在单元（扶梯只能从起始端进入）
   */
  sample(x, z, yRef, cur = null, strictEsc = true, tol = null) {
    let best = null, bd = Infinity;
    const up = tol == null ? WALK.up : tol, down = tol == null ? WALK.down : tol;
    for (const c of this._at(this.grid, x, z)) {
      if (c.enabled === false || (c.lift && cur !== c && c.lift.phase !== 'open')) continue;
      const l = c.local(x, z); if (!l) continue;
      const y = c.yAt(l), dy = y - yRef;
      if (dy > up || dy < -down) continue;
      // 多层换乘站（例如南城）同一水平坐标可有其它线路楼面；
      // 在楼扶梯的中段不换支承面，不能途中被吸附到另一层，也不能从侧面踏入。
      if (cur && c !== cur) {
        if (cur.soffit && yRef < cur.yTop - .5 && yRef > cur.yTop - cur.H + .5) continue;
        if (c.soffit && y < c.yTop - .5 && y > c.yTop - c.H + .5) continue;
      }
      if (strictEsc && c.esc && c !== cur && Math.abs(l.u - c.esc.entryU) > 1.6) continue;
      if (this.blocked(x, z, y, c)) continue;
      const s = Math.abs(dy) + (c === cur ? -0.05 : 0) + (c.prof ? 0.02 : 0);   // 同高时优先平地单元
      if (s < bd) { bd = s; best = { cell: c, y, l }; }
    }
    return best;
  }
  /** 半径 r 的圆能否站在 (x,z)：圆心 + 圆周 8 点 */
  stand(x, z, yRef, cur = null, r = WALK.r) {
    const c = this.sample(x, z, yRef, cur); if (!c) return null;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!this.sample(px, pz, c.y, c.cell, false, WALK.rim)) return null;
    }
    return c;
  }
  /** 从 p 移动到 (nx,nz)：不通过时沿当前单元的两条轴向滑动。返回 {x,z,y,cell,blocked} */
  move(px, pz, py, nx, nz, cur, r = WALK.r) {
    let s = this.stand(nx, nz, py, cur, r);
    if (s) return { x: nx, z: nz, y: s.y, cell: s.cell, blocked: false };
    const dx = nx - px, dz = nz - pz, F = cur ? cur.F : null;
    const axes = F ? [[F.fx, F.fz], [F.rx, F.rz]] : [[1, 0], [0, 1]];
    let bestR = null, bestD = 0;
    for (const [ax, az] of axes) {
      const d = dx * ax + dz * az; if (Math.abs(d) < 1e-5) continue;
      const qx = px + ax * d, qz = pz + az * d, t = this.stand(qx, qz, py, cur, r);
      if (t && Math.abs(d) > bestD) { bestD = Math.abs(d); bestR = { x: qx, z: qz, y: t.y, cell: t.cell, blocked: true }; }
    }
    if (bestR) return bestR;
    // 转角处：把位移向两侧偏转 20°…70° 试探（贴墙绕过凹角 / 柱角）
    const L = Math.hypot(dx, dz);
    if (L > 1e-5) for (const da of [0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      const c = Math.cos(da), s2 = Math.sin(da), k = Math.cos(da), qx = px + (dx * c - dz * s2) * k, qz = pz + (dx * s2 + dz * c) * k, t = this.stand(qx, qz, py, cur, r);
      if (t) return { x: qx, z: qz, y: t.y, cell: t.cell, blocked: true };
    }
    const h = this.stand(px, pz, py, cur, r);
    return { x: px, z: pz, y: h ? h.y : py, cell: h ? h.cell : cur, blocked: true };
  }
  /** 相机用：点是否在某个单元的“室内体积”里（地面 ~ 地面+净高） */
  inside(x, y, z) {
    // 站厅平面与斜井在平面图上重叠，不等于镜头可以钻入柱子、穿过窗框或伸到梯底。
    let shaft = null;
    for (const b of this._at(this.bgrid, x, z)) {
      if (!b.on || !(b.column || b.shaft) || y < b.y0 || y > b.y1) continue;
      const l = b.F.L(x, z);
      if (l.u < b.u0 || l.u > b.u1 || l.v < b.v0 || l.v > b.v1) continue;
      if (b.column || Math.abs(l.v) >= ENT.w || l.u >= KIOSK.f0) return null;
      shaft = b;
    }
    // 角色能从梯底经过时，第三人称镜头仍然不能穿过斜板。
    const here = this._at(this.grid, x, z);
    for (const c of here) {
      if (!c.soffit || y > c.yTop + .08 || y < c.yTop - c.H - .08) continue;
      const l = c.F.L(x, z);
      if (l.u < 0 || l.u > c.Lr || Math.abs(l.v) > c.v1 + .05) continue;
      if (y >= c.soffit(l.u) - .08 && y <= c.yAt(l) + .08) return null;
    }
    for (const c of here) {
      if (c.enabled === false || c.kind === 'exit') continue;
      if (shaft && (c.ent !== shaft.ent || c.area === 'concourse')) continue;
      const l = c.local(x, z); if (!l) continue;
      const fy = c.yAt(l); if (y >= fy - 0.05 && y <= fy + (c.ceil || 2.6) - 0.15) return c;
    }
    return null;
  }
  setPortals(fn) { for (const p of this.portals) p.enabled = !!fn(p); }
  near(x, z, pad = 30) { const B = this.bounds; return x > B.x0 - pad && x < B.x1 + pad && z > B.z0 - pad && z < B.z1 + pad; }
}
const EMPTY = [];
// 换乘开孔：layout 给出 poly（世界坐标矩形）→ 局部框
function frameFromPoly(poly) { const [a, b] = poly; return frame(a[0], a[1], Math.atan2(b[0] - a[0], b[1] - a[1])); }
function polyUV(poly) { const F = frameFromPoly(poly), ls = poly.map(p => F.L(p[0], p[1])); return [Math.min(...ls.map(l => l.u)), Math.max(...ls.map(l => l.u)), Math.min(...ls.map(l => l.v)), Math.max(...ls.map(l => l.v))]; }

const _cache = new WeakMap();
/** 按 (layout, 站) 缓存 */
export function stationWalk(LA, sid, city, opt) {
  let m = _cache.get(LA); if (!m) _cache.set(LA, m = new Map());
  let w = m.get(sid); if (!w) { w = new StationWalk(LA, sid, city, opt); m.set(sid, w); }
  return w;
}

// ---------------- 列车内部（车厢局部：ta = 距 A 端车头的距离，tx = 横向，+ 为物理左侧 / 车 0 朝向的左） ----------------
export const CAR = { aisle: 0.84, door: 1.30, doorOut: 1.95, doorHW: 0.72, openHW: CONSIST.doorWidth / 2 - 0.05, gang: 0.76, cab: 2.25, cross: 1.42 };
const DOOR_HW = 0.65, FLOOR = CONSIST.floor;
// 每节车的座位（与 render_train.buildCar 一致；z 为车体局部坐标，+z 朝 A 端；Tc 司机室在车 0 的 +z / 车 5 的 −z）
function carSeats(ci) {
  const c = CONSIST.cars[ci], L = c.len, zA = L / 2, zB = -L / 2, cabRef = c.type === 'Tc';
  // 几何按“司机室在 +z”的 Tc（front）生成；车 5 绕 y 轴转 180°
  const ref = CONSIST.cars.find(x => x.type === c.type && (c.type !== 'Tc' || x.cab === 'front'));
  const doors = ref.doors.map(f => ref.center - f).sort((a, b) => a - b);
  const zi0 = zB + 0.05, zPart = zA - 2.2, zi1 = cabRef ? zPart : zA - 0.05;
  const benches = [];
  for (let i = 0; i + 1 < doors.length; i++) benches.push([doors[i] + DOOR_HW + 0.12, doors[i + 1] - DOOR_HW - 0.12]);
  benches.push([zi0 + 0.15, doors[0] - DOOR_HW - 0.12]);
  if (!cabRef) benches.push([doors[3] + DOOR_HW + 0.12, zi1 - 0.15]); else benches.push([doors[3] + DOOR_HW + 0.12, zPart - 0.1]);
  const seats = [];
  for (const [z0, z1] of benches) {
    if (z1 - z0 < 0.6) continue;
    const n = Math.floor((z1 - z0) / 0.5);
    for (const sx of [1, -1]) for (let k = 0; k < n; k++) seats.push({ x: sx * 1.02, z: z0 + (z1 - z0) * (k + 0.5) / n, h: sx > 0 ? -Math.PI / 2 : Math.PI / 2 });
  }
  const rot = ci === 5;
  return seats.map(s => rot ? { x: -s.x, z: -s.z, h: s.h + Math.PI } : s);
}
export const TRAIN_SEATS = CONSIST.cars.map((_, i) => carSeats(i));
/** 车厢局部 (z) ↔ 列车坐标 ta */
export const carZ = (ci, ta) => CONSIST.cars[ci].center - ta;
export const carTa = (ci, z) => CONSIST.cars[ci].center - z;
export function carOf(ta) {
  const cs = CONSIST.cars;
  for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (ta <= c.front + c.len + (i < cs.length - 1 ? CONSIST.gap / 2 : 1)) return i; }
  return cs.length - 1;
}
/** 车内某点是否可站：open = {left: 0..1, right: 0..1}（物理左右门开度） */
export function trainPointOk(ta, tx, open) {
  if (ta < CAR.cab || ta > TL - CAR.cab) return false;
  const ci = carOf(ta), c = CONSIST.cars[ci], z = c.center - ta, ax = Math.abs(tx);
  const inCar = ta >= c.front + 0.05 && ta <= c.front + c.len - 0.05;
  if (!inCar) return ax <= CAR.gang;
  if (Math.abs(z) > c.len / 2 - 0.3) return ax <= CAR.gang;
  for (const fromA of c.doors) {
    if (Math.abs(ta - fromA) < CAR.doorHW) { const k = tx > 0 ? open.left : open.right; return ax <= (k > 0.9 && Math.abs(ta - fromA) < CAR.openHW ? CAR.doorOut : CAR.door); }
  }
  return ax <= CAR.aisle;
}
/** 车门立柱（门区中央两根，x=±0.35） */
export function trainPoles(ta) { const ci = carOf(ta), c = CONSIST.cars[ci]; let best = null; for (const fromA of c.doors) if (!best || Math.abs(fromA - ta) < Math.abs(best - ta)) best = fromA; return best == null ? [] : [[best, 0.35], [best, -0.35]]; }
/** 圆形角色在车内能否站：中心 + 6 点 */
export function trainStand(ta, tx, open, r = 0.22) {
  if (!trainPointOk(ta, tx, open)) return false;
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; if (!trainPointOk(ta + Math.cos(a) * r, tx + Math.sin(a) * r, open)) return false; }
  for (const [pa, px] of trainPoles(ta)) if (Math.hypot(pa - ta, px - tx) < r + 0.03) return false;
  return true;
}
// 与渲染共用车厢站位，保证碰撞与站立模型位置一致。
export function standingPax(train) {
  const out = [];
  for (let ci = 0; ci < 6; ci++) {
    const count=metroCarPax(train,ci).visibleStanding;
    for (let i=0; i<count; i++) {
      const {x,z}=metroStandingPose(ci,i);
      out.push({ci,ta:CONSIST.cars[ci].center-z,tx:x});
    }
  }
  return out;
}
/** 已被 AI 乘客占用的座位下标（与 render.js 一致） */
export function seatTaken(train, ci) {
  const seats=TRAIN_SEATS[ci], {seated:nSit}=metroCarPax(train,ci);
  const s = new Set(); for (let i = 0; i < nSit; i++) s.add(metroSeatOrder(i,seats.length)); return s;
}
/** 车厢位姿 → 世界坐标（YXZ 欧拉角：-pitch, heading, roll，与 render.js 一致） */
export function carToWorld(P, lx, ly, lz) {
  const ch = Math.cos(P.heading), sh = Math.sin(P.heading), cp = Math.cos(-P.pitch), sp = Math.sin(-P.pitch), cr = Math.cos(P.roll), sr = Math.sin(P.roll);
  // Rz(roll)
  let x = lx * cr - ly * sr, y = lx * sr + ly * cr, z = lz;
  // Rx(-pitch)
  const y2 = y * cp - z * sp, z2 = y * sp + z * cp; y = y2; z = z2;
  // Ry(heading)
  return { x: P.x + x * ch + z * sh, y: P.y + y, z: P.z - x * sh + z * ch };
}
export function worldToCar(P, wx, wz) {
  const dx = wx - P.x, dz = wz - P.z, ch = Math.cos(P.heading), sh = Math.sin(P.heading);
  return { x: dx * ch - dz * sh, z: dx * sh + dz * ch };
}
export const TRAIN_FLOOR = FLOOR;

// ---------------- 计程票价（参照北京地铁：6 km 内 2 元，6–12 km 3 元，12–22 km 4 元，22–32 km 5 元，其后每 20 km 加 1 元） ----------------
export {fareYuan};
/** 两站之间线网最短里程（km）：按各线中心线里程，换乘不计距离 */
export function routeKm(LA, a, b) {
  if (a === b) return 0;
  const adj = new Map(), add = (p, q, w) => { if (!adj.has(p)) adj.set(p, []); adj.get(p).push([q, w]); };
  for (const LL of LA.lines.values()) for (let i = 0; i + 1 < LL.stations.length; i++) { const p = LL.stations[i], q = LL.stations[i + 1], w = Math.abs(q.s - p.s); add(p.id, q.id, w); add(q.id, p.id, w); }
  const dist = new Map([[a, 0]]), done = new Set(), Q = [a];
  while (Q.length) {
    Q.sort((x, y) => dist.get(x) - dist.get(y)); const u = Q.shift(); if (done.has(u)) continue; done.add(u); if (u === b) break;
    for (const [v, w] of adj.get(u) || []) { const nd = dist.get(u) + w; if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); Q.push(v); } }
  }
  return dist.has(b) ? dist.get(b) / 1000 : Infinity;
}
export function fareBetween(LA, a, b) { if (a === b) return { km: 0, yuan: 2, same: true }; const km = routeKm(LA, a, b); return { km, yuan: fareYuan(km), same: false }; }

// ---------------- 栅格搜索（连通性检查 / 自动寻路）----------------
// 在可行走模型上以 step 米栅格做 BFS（8 邻接），状态 = (栅格点, 高度档)，相邻状态之间只要圆形角色能站住即可通行。
// 闸机扇门视为可通过（玩家刷卡），扶梯默认不走（每组都有楼梯），屏蔽门门洞按当前启用状态。
// isGoal(s) → bool；返回 {pts:[{x,z,y,cell}], n(展开数)} 或 null
export function walkSearch(sw, start, isGoal, opt = {}) {
  const C = opt.step || 0.5, noEsc = opt.noEsc !== false, maxN = opt.maxN || 400000;
  // 闸机扇门保持关闭：只能通过下面的“通道两端一步通过”边穿过闸机（对应玩家刷卡），不会从扇门旁漏过去
  const flaps = sw.blockers.filter(b => b.flap), saved = flaps.map(b => b.on);
  flaps.forEach(b => { b.on = true; });
  try {
    // 斜穿其他楼层的梯段与平面可能同格同高，但可走的下一步不同。
    const K = (i, j, y, cell) => `${i},${j},${Math.round(y * 3)},${cell?.soffit ? cell.id : -1}`;
    const SC = new Map(), stand = (x, z, y, cur) => { const k = `${Math.round(x / C * 2)},${Math.round(z / C * 2)},${Math.round(y * 100)},${cur ? cur.id : -1}`; if (SC.has(k)) return SC.get(k); const r = sw.stand(x, z, y, cur); SC.set(k, r); return r; };
    // 起点：最近的可站栅格点
    let s0 = null;
    const i0 = Math.round(start.x / C), j0 = Math.round(start.z / C);
    for (let rr = 0; rr <= 3 && !s0; rr++) for (let di = -rr; di <= rr && !s0; di++) for (let dj = -rr; dj <= rr && !s0; dj++) {
      const x = (i0 + di) * C, z = (j0 + dj) * C, s = sw.stand(x, z, start.y, null);
      if (s && !(noEsc && s.cell.esc)) s0 = { i: i0 + di, j: j0 + dj, x, z, y: s.y, cell: s.cell };
    }
    if (!s0) return null;
    const seen = new Map(), Q = [s0]; seen.set(K(s0.i, s0.j, s0.y,s0.cell), null);
    // 闸机通道：栅格点很难正好落在 0.66 m 宽的通道中线上，按“通道两端点之间一步通过”处理
    const ends = [];
    for (const g of sw.gates) {
      const A = g.F.P(g.u + 1.25, g.v), B = g.F.P(g.u - 1.25, g.v), sa = sw.stand(A[0], A[1], g.y, null), sb = sw.stand(B[0], B[1], g.y, null);
      if (sa && sb) ends.push({ x: A[0], z: A[1], y: sa.y, cell: sa.cell, to: { x: B[0], z: B[1], y: sb.y, cell: sb.cell }, g }, { x: B[0], z: B[1], y: sb.y, cell: sb.cell, to: { x: A[0], z: A[1], y: sa.y, cell: sa.cell }, g });
    }
    let head = 0, goal = null;
    while (head < Q.length && Q.length < maxN) {
      const a = Q[head++];
      if (isGoal(a)) { goal = a; break; }
      if (!opt.noGates) for (const E of ends) {
        if (Math.abs(E.y - a.y) > 0.5 || Math.hypot(E.x - a.x, E.z - a.z) > C * 0.75) continue;
        const i = Math.round(E.to.x / C), j = Math.round(E.to.z / C), k = K(i, j, E.to.y,E.to.cell); if (seen.has(k)) continue;
        const b = { i, j, x: E.to.x, z: E.to.z, y: E.to.y, cell: E.to.cell, prev: { ...E, prev: a, gate: E.g } }; seen.set(k, a); Q.push(b);
      }
      for (const [di, dj] of D8) {
        const i = a.i + di, j = a.j + dj, x = i * C, z = j * C;
        const s = stand(x, z, a.y, a.cell); if (!s) continue;
        if ((noEsc && s.cell.esc) || (s.cell.kind === 'portal' && !opt.portals && a.cell.kind !== 'portal')) continue;   // 门洞只允许“走出来”
        // 对角移动：两条直角边也要可通行（避免切过柱角）
        if (di && dj && (!stand(a.x + di * C, a.z, a.y, a.cell) || !stand(a.x, a.z + dj * C, a.y, a.cell))) continue;
        // 中点也要能站（不跨越窄于栅格的障碍缝，例如楼梯扶手末端）
        const mid = stand((a.x + x) / 2, (a.z + z) / 2, a.y, a.cell); if (!mid || Math.abs(mid.y - a.y) > 0.5) continue;
        const k = K(i, j, s.y,s.cell); if (seen.has(k)) continue;
        const b = { i, j, x, z, y: s.y, cell: s.cell, prev: a }; seen.set(k, a); Q.push(b);
      }
    }
    if (!goal) return { pts: null, n: Q.length };
    const pts = []; for (let q = goal; q; q = q.prev) pts.push({ x: q.x, z: q.z, y: q.y, cell: q.cell, gate: q.gate || null });
    pts.reverse();
    return { pts, n: Q.length };
  } finally { flaps.forEach((b, k) => { b.on = saved[k]; }); }
}
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
