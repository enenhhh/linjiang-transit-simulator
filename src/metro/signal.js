// CBTC（简化）：静态限速剖面、移动闭塞 MA、终点站联锁（渡线进路）、ATP 防护（顶棚/目标速度、报警、常用制动干预、EBI）、ATO（节能曲线 + 精确停车）
// 所有距离均为列车所在 TrackPath 的路径距离（m，沿行进方向增大），速度 m/s。
import { CONSIST } from './train.js';
import { XO } from './layout.js';

const KMH = 1 / 3.6;
const orderedTargets=new WeakSet();
export function upcomingTargetIndex(targets,d) {
  if(!orderedTargets.has(targets)||!Number.isFinite(d)||targets.length<16)return 0;
  let lo=0,hi=targets.length;
  while(lo<hi){const m=(lo+hi)>>>1;if(targets[m].d<=d)lo=m+1;else hi=m;}
  return lo;
}
const floor5 = (v) => Math.floor(v * 3.6 / 5) * 5 * KMH;
export const CBTC = {
  protection: 40,          // 移动闭塞安全防护距离（前车车尾 → MA 终点）
  overlap: 8,              // 联锁进路未排列时，MA 止于道岔区前（信号机）
  aGuaranteed: 1.0,        // ATP 计算用保证紧急制动减速度（平坡）
  tDelay: 1.5,             // 紧急制动触发 → 生效的保守延时（含牵引切除）
  tWarn: 4.0,              // 允许速度曲线相对 EBI 曲线的提前时间
  dEBIceil: 5 * KMH,       // EBI 顶棚裕量 +5 km/h
  dWarn: 1 * KMH,          // 超过允许速度 +1 km/h 报警
  dSBI: 3 * KMH,           // 超过允许速度 +3 km/h 常用制动干预
  rmSpeed: 25 * KMH,       // RM 模式限速
  window: 0.5,             // 停车窗 ±0.5 m（门使能）
  backMax: 5, backSpeed: 5 * KMH,   // 退行对标：≤5 m、≤5 km/h
  latAcc: 0.6,             // 曲线限速：v = sqrt(a·R)
};

// ---------------- 静态限速剖面 ----------------
// 返回 {step, v: Float32Array（车头处限速，已考虑整列通过限速区）, targets:[{d,v}]（限速下降点）}
export function speedProfile(path, LL, opt = {}) {
  if (path._profile) return path._profile;
  const step = 2.5, n = Math.ceil(path.length / step) + 1, vp = new Float32Array(n), L = CONSIST.length;
  const vline = LL.vmax;
  const depot = LL.depotLink;
  const stops = path.stops || [];
  const termStop = stops.length ? stops[stops.length - 1] : null;
  const sample=typeof path.profileSampleAt==='function'?{}:null;
  for (let i = 0; i < n; i++) {
    const d = Math.min(path.length, i * step), p = sample ? path.profileSampleAt(d,sample) : path.pointAt(d);
    let v = vline;
    const R = Math.abs(p.curvature) > 1e-6 ? 1 / Math.abs(p.curvature) : Infinity;
    if (R < 5000) v = Math.min(v, Math.max(25 * KMH, floor5(Math.sqrt(CBTC.latAcc * R))));
    if (p.piece.kind === 'diag') v = Math.min(v, XO.divergingSpeed);
    if (depot && p.s > depot.s0) v = Math.min(v, p.s > depot.s1 - 300 ? 25 * KMH : 45 * KMH);
    if (termStop && d > termStop.d - 220 && !path.meta.toDepot) v = Math.min(v, d > termStop.d + 2 ? 10 * KMH : 45 * KMH);   // 终点站进站与尾轨
    vp[i] = v;
  }
  // 整列通过：车头处限速 = min(车头后方一个车长范围)
  const vh = new Float32Array(n), W = Math.ceil(L / step);
  const dq = [];
  for (let i = 0; i < n; i++) {
    while (dq.length && vp[dq[dq.length - 1]] >= vp[i]) dq.pop();
    dq.push(i);
    while (dq[0] < i - W) dq.shift();
    vh[i] = vp[dq[0]];
  }
  // 限速下降点：限速前沿在车头前（vp 下降处）
  const targets = [];
  for (let i = 1; i < n; i++) if (vp[i] < vh[i - 1] - 0.01 && vp[i] < vp[i - 1] - 0.01) targets.push({ d: i * step, v: vp[i] });
  orderedTargets.add(targets);
  return (path._profile = { step, v: vh, raw: vp, targets });
}
export const limitAt = (prof, d) => prof.v[Math.max(0, Math.min(prof.v.length - 1, Math.floor(d / prof.step)))];

// 制动曲线：在距离 D 内以减速度 a、延时 td 降到 vt 时，当前可允许的最高速度
export function curveV(D, vt, a, td) { if (D <= 0) return vt; const at = a * td; return Math.max(vt, -at + Math.sqrt(at * at + vt * vt + 2 * a * D)); }

// ---------------- 联锁（终点站渡线区） ----------------
// move：'+' / '-'（直股）、'+-' / '-+'（经渡线）。两直股互不冲突，其余均冲突。先到先得（FIFO）
export class Interlocking {
  constructor() { this.zones = new Map(); }
  _z(id) { let z = this.zones.get(id); if (!z) this.zones.set(id, z = { holders: [], queue: [] }); return z; }
  static compatible(a, b) { return (a === '+' && b === '-') || (a === '-' && b === '+'); }
  holds(id, train) {
    for (const h of this._z(id).holders) if (h.train === train) return true;
    return false;
  }
  request(id, train, move, force = false) {
    const z = this._z(id);
    for (const h of z.holders) if (h.train === train) return true;
    // 同车只入队一次。重试仍按原位置，只检查排在本车之前的请求。
    let at = 0;
    while (at < z.queue.length && z.queue[at].train !== train) at++;
    if (at === z.queue.length) z.queue.push({ train, move });
    if (!force) {
      for (const h of z.holders) if (!Interlocking.compatible(h.move, move)) return false;
      for (let i = 0; i < at; i++) {
        const q = z.queue[i];
        if (!Interlocking.compatible(q.move, move) && !q.train.holdNoRoute) return false;
      }
    }
    z.holders.push({ train, move });
    z.queue = z.queue.filter(q => q.train !== train);
    return true;
  }
  cancel(id, train) { const z = this._z(id); z.queue = z.queue.filter(q => q.train !== train); }
  release(id, train) { const z = this._z(id); z.holders = z.holders.filter(h => h.train !== train); z.queue = z.queue.filter(q => q.train !== train); }
  releaseAll(train) { for (const id of this.zones.keys()) this.release(id, train); }
  state() { const o = {}; for (const [id, z] of this.zones) o[id] = { holders: z.holders.map(h => [h.train.id, h.move]), queue: z.queue.map(q => [q.train.id, q.move]) }; return o; }
}

// ---------------- ATP ----------------
/**
 * 防护计算。st: {d（车头路径距离）, v, grade, mode, ma（MA 终点路径距离）, doorsLocked, nextStop:{d}|null, prof}
 * 返回 {vCeil, vPerm, vEBI, vTarget, dTarget, targetKind, warn, sbi, ebTrip, ebReason, tractionCut, preview}
 */
export function atpSupervise(st) {
  const { d, prof, mode } = st, v = Math.abs(st.v);
  const vCeil0 = limitAt(prof, d);
  const aE = Math.max(0.6, CBTC.aGuaranteed + 9.81 * Math.min(0, st.grade || 0));
  let vCeil = vCeil0, vPerm = vCeil0, vEBI = vCeil0 + CBTC.dEBIceil, vTarget = vCeil0, dTarget = 0, kind = 'ceiling', preview = null;
  if (mode === 'RM') { vCeil = Math.min(vCeil, CBTC.rmSpeed); vPerm = vCeil; vEBI = vCeil + 3 * KMH; vTarget = vCeil; }
  const consider = (D, vt, k, dEB = CBTC.dEBIceil) => {
    if (D > 4000) return;
    // curveV never lies below its target speed. A target already above
    // the current envelope cannot change either exact minimum.
    if(vt<vPerm-1e-6){const pe=curveV(D-v*CBTC.tWarn,vt,aE,CBTC.tDelay);
      if(pe<vPerm-1e-6){vPerm=pe;vTarget=vt;dTarget=D;kind=k;}}
    const ebTarget=vt+dEB;
    if(ebTarget<vEBI){const eb=curveV(D,ebTarget,aE,CBTC.tDelay);if(eb<vEBI)vEBI=eb;}
  };
  if (mode !== 'EUM') {
    for (let i=upcomingTargetIndex(prof.targets,d);i<prof.targets.length;i++) { const T=prof.targets[i];if (T.d <= d) continue; if (T.d - d > 4000) break; consider(T.d - d, Math.min(T.v, mode === 'RM' ? CBTC.rmSpeed : T.v), 'limit'); if (!preview && T.v < vCeil0 - 0.1 && T.d - d < 1500) preview = { d: T.d - d, v: T.v }; }
    if (st.ma != null) consider(st.ma - d, 0, 'ma', 0);
  } else { vPerm = vEBI = 120 * KMH; }
  // 无防护目标时，目标距离显示到下一停站点（CM 推荐）
  if (st.nextStop && (kind === 'ceiling' || st.nextStop.d - d < dTarget) && st.nextStop.d - d > -1) { const D = Math.max(0, st.nextStop.d - d); if (kind === 'ceiling' || D < dTarget) { dTarget = D; vTarget = 0; kind = kind === 'ceiling' ? 'stop' : kind; } }
  const r = { vCeil, vPerm: Math.max(0, vPerm), vEBI: Math.max(0, vEBI), vTarget, dTarget, targetKind: kind, warn: false, sbi: false, ebTrip: false, ebReason: null, tractionCut: false, preview };
  if (mode === 'EUM') return r;
  if (v > r.vPerm + CBTC.dWarn) r.warn = true;
  if (v > r.vPerm + CBTC.dSBI) r.sbi = true;
  if (v > r.vEBI + 0.05) { r.ebTrip = true; r.ebReason = 'overspeed'; }
  if (st.ma != null && d > st.ma + 0.3 && v > 0.01) { r.ebTrip = true; r.ebReason = 'ma'; }
  if (!st.doorsLocked) { r.tractionCut = true; if (v > 0.5) { r.ebTrip = true; r.ebReason = 'doors'; } }
  return r;
}

// ---------------- ATO ----------------
// 速度曲线：牵引 → 巡航/惰行（节能带）→ 制动（a_ato）→ 精确停车（v²/2D，含冲击率滞后补偿）
export const ATO_PARAM = { aBrake: 0.7, aAcc: 1.0, coastBand: 7 * KMH, cruiseMargin: 4 * KMH, kp: 0.9, kStop: 1.2, stopZone: 150 };
export class ATO {
  constructor(opt = {}) { this.p = { ...ATO_PARAM, ...opt }; this.coast = false; this.mode = 'run'; }
  /** st: {d, v, a, prof, atp, stopD（下一停车点，null 无）, maD, dyn（TrainDynamics）, grade, energy:0..1}
   *  返回 cmd {traction, brake, hold} */
  control(st) {
    const P = this.p, v = st.v, d = st.d, dyn = st.dyn;
    const atp = st.atp;
    const ceil = Math.min(atp.vCeil, limitAt(st.prof, d));
    const vCruise = Math.max(5 * KMH, ceil - P.cruiseMargin);
    // 参考速度：各目标的 ATO 制动曲线
    let vRef = vCruise;
    const aB = P.aBrake;
    let binding = 'cruise';
    if (atp.vPerm - 3 * KMH < vRef) { vRef = Math.max(0, atp.vPerm - 3 * KMH); binding = 'atp'; }
    for (let i=upcomingTargetIndex(st.prof.targets,d);i<st.prof.targets.length;i++) { const T=st.prof.targets[i];if (T.d <= d) continue; if (T.d - d > 3000) break; const vr = Math.sqrt(Math.max(0, (T.v - P.cruiseMargin) ** 2 + 2 * aB * (T.d - d - 5))); if (vr < vRef) { vRef = vr; binding = 'limit'; } }
    let stopping = false, Dstop = Infinity;
    const stopT = (D) => Math.sqrt(Math.max(0, 2 * aB * Math.max(0, D)));
    if (st.stopD != null) { Dstop = st.stopD - d; const vr = stopT(Dstop); if (vr <= vRef + 0.01 || Dstop < P.stopZone) { vRef = Math.min(vRef, vr); binding = 'stop'; stopping = true; } }
    if (st.maD != null) { const Dm = st.maD - d - 3; if (Dm < Dstop - 0.5) { const vr = stopT(Dm); if (vr < vRef || Dm < P.stopZone) { vRef = Math.min(vRef, vr); binding = 'ma'; stopping = true; Dstop = Dm; } } }
    const cmd = { traction: 0, brake: 0, hold: false };
    const aS = dyn.spec.aService;
    this.vRef = vRef; this.binding = binding; this.stopping = stopping;   // 供 CM 推荐速度显示
    // 停车保持
    if (stopping && Dstop < 0.12 && v < 0.05) { cmd.brake = 0.6; cmd.hold = true; return cmd; }
    if (stopping && Dstop < P.stopZone) {
      // 精确停车：闭环跟踪 v_ref = sqrt(2·a·D)（并受 ATP 允许速度约束），前馈 a + 速度误差反馈
      const vS = Math.min(Math.sqrt(2 * aB * Math.max(0, Dstop - 0.02)), Math.max(0.3, atp.vPerm - 2 * KMH));
      this.vRef = vS;
      if (v < 0.05 && Dstop > 0.12) { cmd.traction = 0.06; return cmd; }        // 欠标：低速蠕行对标
      if (v < vS - 0.6 && Dstop > 2) { cmd.traction = Math.min(0.3, 0.2 * (vS - v)); return cmd; }
      const aCmd = aB * Math.min(1.4, v / Math.max(0.2, vS)) + P.kStop * (v - vS);
      cmd.brake = Math.max(0, Math.min(1, aCmd / aS));
      if (Dstop < 0.6) cmd.brake = Math.max(cmd.brake, Math.min(1, v * v / (2 * Math.max(0.03, Dstop)) / aS));
      return cmd;
    }
    // 速度跟踪（含节能惰行带）
    const err = vRef - v;
    if (binding !== 'cruise' && err < 1.5 * KMH) {
      // 沿制动/限速曲线：前馈 aB × (v/vRef) − 比例修正（连续，无点刹）
      cmd.brake = Math.max(0, Math.min(1, (aB * Math.min(1.3, v / Math.max(0.5, vRef)) - P.kp * err) / aS));
      this.coast = false; return cmd;
    }
    if (v >= vCruise - 0.2) this.coast = true;
    if (this.coast && v < vCruise - Math.min(P.coastBand, 0.15 * vCruise)) this.coast = false;
    if (this.coast && binding === 'cruise') {
      if (v > vRef + 1 * KMH) cmd.brake = Math.min(0.5, 0.3 * (v - vRef));
      return cmd;
    }
    const aDes = Math.min(P.aAcc, P.kp * err + 0.25);
    if (err > 0.05) {
      const need = aDes * dyn.mEff + dyn.resistance(v, { tunnel: true }) + dyn.mass * 9.81 * (st.grade || 0);
      cmd.traction = Math.max(0, Math.min(1, need / Math.min(dyn.tractionAvail(v), 1.08 * dyn.mEff)));
    } else if (err < -0.3) cmd.brake = Math.min(1, P.kp * -err / dyn.spec.aService);
    return cmd;
  }
}
