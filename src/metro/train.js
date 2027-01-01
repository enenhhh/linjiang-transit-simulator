// 地铁列车：B 型车 6 辆编组（Tc-Mp-M-M-Mp-Tc，4M2T）参数与纵向动力学（纯 JS，无 three）
// 单位：m、s、kg、N、m/s；速度显示用 km/h。v 为沿行进方向的速度（退行时为负）。
const G = 9.81;

// ---------------- 编组 ----------------
// 车体长：Tc 19.52 m，Mp/M 19.0 m；车钩/贯通道间隙 0.6 m → 全长 118.04 m（站台 120 m）
const ORDER = ['Tc', 'Mp', 'M', 'M', 'Mp', 'Tc'];
export const CAR_TYPES = {
  Tc: { len: 19.52, massT: 32, motor: false, cab: true, panto: false },
  Mp: { len: 19.0, massT: 35, motor: true, cab: false, panto: true },
  M: { len: 19.0, massT: 35, motor: true, cab: false, panto: false },
};
const GAP = 0.6, BOGIE_HALF = 6.3, DOOR_POS = [-6.9, -2.3, 2.3, 6.9], TC_DOOR_SHIFT = 0.26;
function buildConsist() {
  const cars = []; let x = 0;
  ORDER.forEach((type, i) => {
    const T = CAR_TYPES[type];
    const front = x, center = x + T.len / 2;
    // 车门：相对车体中心沿“朝 A 端”方向的偏移（Tc 车门整体向远离司机室一侧偏 0.26 m）
    const shift = type === 'Tc' ? (i === 0 ? -TC_DOOR_SHIFT : TC_DOOR_SHIFT) : 0;
    cars.push({ idx: i, type, len: T.len, width: 2.8, height: 3.8, floor: 1.10, massT: T.massT, motor: T.motor, cab: T.cab ? (i === 0 ? 'front' : 'rear') : null, panto: T.panto,
      front, center, bogies: [center - BOGIE_HALF, center + BOGIE_HALF], doors: DOOR_POS.map(p => center - (p + shift)).sort((a, b) => a - b) });
    x += T.len + (i < ORDER.length - 1 ? GAP : 0);
  });
  const length = x;
  const doorOffsets = [];
  cars.forEach(c => c.doors.forEach((fromHead, j) => doorOffsets.push({ car: c.idx, door: j, fromHead })));
  return { order: ORDER, cars, length, gap: GAP, bogieSpacing: 2 * BOGIE_HALF, doorsPerSide: 4, doorWidth: 1.3, doorOffsets, width: 2.8, height: 3.8, floor: 1.10 };
}
// 所有距离均从 A 端车头（车 0 前端）量起
export const CONSIST = buildConsist();

// 真实长椅位置数（两节Tc各42，四节中间车各48），和建模/步行回归一同校验。
// 逻辑人数取整按累计配额分配，六车厢合计始终等于整列，渲染上限只影响可见站立模型。
export const METRO_SEATS = Object.freeze([42, 48, 48, 48, 48, 42]);
const seatCounts = Array.from(
  {
    length: 6,
  },
  () => new Uint8Array(277)
);
for (let load = 1; load <= 276; load++) {
  let max = -1,
    car = 0;
  for (let s = 0; s < 6; s++) {
    const counts = seatCounts[s],
      delta = (load * METRO_SEATS[s]) / 276 - counts[load - 1];
    counts[load] = counts[load - 1];
    if (delta > max) {
      max = delta;
      car = s;
    }
  }
  seatCounts[car][load]++;
}
export function metroCarPax(train, i) {
  const n=Math.max(0,Math.round(train.load ?? train.dyn?.pax ?? 0)), seated=Math.min(n,276), standing=Math.floor((n-seated+5-i)/6);
  return {seated:seatCounts[i][seated], standing, visibleStanding:Math.min(64,standing)};
}
export function metroStandingPose(car, slot) {
  const spec = CONSIST.cars[car],
    row = slot >> 2,
    center = spec.center - spec.doors[slot % 4],
    o = [-0.71, 0.71, -0.245, 0.245][row % 4],
    a = center + [-0.91, 0.91, -0.32, 0.32][row >> 2];
  return {
    x: o,
    z: a,
    h: (-Math.sign(o) * Math.PI) / 2 + 0.32 * Math.sin(slot * 19 + car),
  };
}
export const metroSeatOrder=(i,n)=>(i*11)%n;
// ---------------- 性能参数 ----------------
export function trainSpec(vmaxKmh = 80) {
  const hi = vmaxKmh > 90;
  return {
    vmax: vmaxKmh / 3.6,
    massAW0: 204e3,                     // 空车 AW0
    paxMass: 60,                        // kg/人
    seats: 276, capAW2: 1240, capAW3: 1440,         // 定员（6 人/m²）/ 超员（9 人/m²），AW3 ≈ 290 t
    rotary: 0.06,                       // 回转质量系数（按 AW0 计）
    // 牵引：恒转矩 0→v1，恒功率 v1→v2，之后自然特性（F ∝ 1/v²）
    Fmax: 310e3, v1: 36 / 3.6, P: 3.1e6, v2: (hi ? 70 : 60) / 3.6,
    // 电制动（再生）：恒力 300 kN、恒功率 4.2 MW；8→3 km/h 线性淡出，空气制动补充
    FEmax: 300e3, PE: 4.2e6, eFadeHi: 8 / 3.6, eFadeLo: 3 / 3.6,
    aService: 1.0, aFast: 1.2, aEmerg: 1.3,    // 最大常用 / 快速 / 紧急制动减速度
    jerk: 0.75,                                // 冲击率限制 m/s³（紧急制动除外）
    airBuild: 0.35,                            // 紧急制动空气建压时间常数（s）
    // Davis 基本阻力（N/kN，V 为 km/h）：w0 = A + B·V + C·V²；隧道内空气阻力项 ×1.3
    davis: { A: 2.25, B: 0.019, C: 0.00032 }, tunnelFactor: 1.3,
    muDry: 0.20, muWet: 0.12,
    etaTr: 0.88, etaRegen: 0.85, Paux: 180e3, lineV: 1500,
    motorFrac: 4 / 6,                          // 动车质量占比（黏着质量）
  };
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------- 列车动力学 ----------------
export class TrainDynamics {
  constructor(spec = trainSpec()) {
    this.spec = spec;
    this.v = 0; this.a = 0;                    // 速度（行进方向）、加速度
    this.aCmd = 0;                             // 冲击率限制后的指令加速度（>0 牵引，<0 制动）
    this.ebLevel = 0;                          // 紧急制动建压 0..1
    this.pax = 0; this.mass = spec.massAW0; this.updateMass();
    this.Ftr = 0; this.Fe = 0; this.Fair = 0; this.Fres = 0;
    this.Etr = 0; this.Eregen = 0; this.Eaux = 0;   // J
    this.current = 0; this.slip = false; this.slide = false;
    this.distance = 0;                         // 累计走行（m，带符号）
  }
  setPax(n) { this.pax = Math.max(0, n); this.updateMass(); }
  updateMass() { const S = this.spec; this.mass = S.massAW0 + this.pax * S.paxMass; this.mEff = this.mass + S.rotary * S.massAW0; }
  // 当前速度下的牵引/电制动能力（N）
  tractionAvail(v = this.v) { const S = this.spec, u = Math.abs(v); return u <= S.v1 ? S.Fmax : u <= S.v2 ? S.P / u : S.P * S.v2 / (u * u); }
  ebrakeAvail(v = this.v) { const S = this.spec, u = Math.abs(v); const f = Math.min(S.FEmax, S.PE / Math.max(u, 0.1)); return u >= S.eFadeHi ? f : u <= S.eFadeLo ? 0 : f * (u - S.eFadeLo) / (S.eFadeHi - S.eFadeLo); }
  // 基本阻力 + 曲线阻力（N，恒为正，方向与运动相反）
  resistance(v, env) {
    const S = this.spec, V = Math.abs(v) * 3.6, W = this.mass * G / 1000;   // kN
    const w0 = S.davis.A + S.davis.B * V + S.davis.C * V * V * (env.tunnel ? S.tunnelFactor : 1);
    const wc = env.radius && env.radius < 3000 ? 600 / env.radius : 0;
    return W * (w0 + wc);
  }
  /**
   * 物理步。cmd: {traction 0..1, brake 0..1（常用制动比例，1 = 1.0 m/s²）, fast, emergency, hold（停车保持制动）, reverse（退行，牵引方向为负）}
   * env: {grade（沿行进方向升坡为正）, radius, tunnel, wet, tractionCut}
   */
  step(dt, cmd = {}, env = {}) {
    const S = this.spec;
    // 1) 目标加速度
    let aT = 0;
    const tr = env.tractionCut ? 0 : clamp(cmd.traction || 0, 0, 1);
    const br = clamp(cmd.brake || 0, 0, 1);
    const emergency = !!cmd.emergency;
    if (cmd.fast) aT = -S.aFast;
    else if (br > 0) aT = -br * S.aService;
    else if (tr > 0) aT = tr * Math.min(this.tractionAvail(), 1.08 * this.mEff) / this.mEff * clamp((S.vmax + 1 / 3.6 - Math.abs(this.v)) / (3 / 3.6), 0, 1);   // AW0 时起动加速度限制约 1.08 m/s²（负载补偿）；接近最高速度时牵引封顶
    // 2) 冲击率限制（紧急制动不受限）
    const dj = S.jerk * dt;
    this.aCmd += clamp(aT - this.aCmd, -dj, dj);
    this.ebLevel += ((emergency ? 1 : 0) - this.ebLevel) * Math.min(1, dt / S.airBuild);
    if (emergency) this.aCmd = Math.min(this.aCmd, 0);
    // 3) 力
    const v = this.v, dirSign = cmd.reverse ? -1 : 1, moving = Math.abs(v) > 1e-3, sgnV = moving ? Math.sign(v) : dirSign;
    const W = this.mass * G, mu = env.wet ? S.muWet : S.muDry;
    let Ftr = 0, Fe = 0, Fair = 0;
    this.slip = false; this.slide = false;
    if (this.aCmd > 0 && !emergency) {
      Ftr = Math.min(this.aCmd * this.mEff, this.tractionAvail());
      const adh = mu * W * S.motorFrac;
      if (Ftr > adh) { Ftr = adh * 0.92; this.slip = true; }
    }
    let Fbrake = 0;
    if (this.aCmd < 0) Fbrake = -this.aCmd * this.mEff;
    if (this.ebLevel > 0.01) Fbrake = Math.max(Fbrake * (1 - this.ebLevel), 0) + this.ebLevel * S.aEmerg * this.mEff;
    if (cmd.hold && !moving) Fbrake = Math.max(Fbrake, 0.3 * this.mEff);
    if (Fbrake > 0) {
      // 电制动优先（紧急制动为纯空气），不足部分空气补充；黏着限制
      if (!emergency && moving) { Fe = Math.min(Fbrake, this.ebrakeAvail(), mu * W * S.motorFrac); }
      Fair = Math.max(0, Fbrake - Fe);
      const adhAll = mu * W;
      if (Fe + Fair > adhAll) { const k = adhAll * 0.9 / (Fe + Fair); Fe *= k; Fair *= k; this.slide = true; }
    }
    const Fres = this.resistance(v, env);
    const Fg = -W * (env.grade || 0);                 // 坡道（沿行进方向）
    // 4) 积分（静止时制动/阻力不产生反向运动）
    const Fdrive = dirSign * Ftr + Fg;
    let vn;
    if (!moving) {
      const hold = Fbrake + Fres;
      if (Math.abs(Fdrive) <= hold) { vn = 0; this.a = 0; }
      else { const F = Fdrive - Math.sign(Fdrive) * hold; this.a = F / this.mEff; vn = v + this.a * dt; }
    } else {
      const F = Fdrive - sgnV * (Fbrake + Fres);
      this.a = F / this.mEff; vn = v + this.a * dt;
      if (Math.sign(vn) !== Math.sign(v) && (Fbrake > 0 || Ftr === 0)) { vn = 0; }
    }
    vn = clamp(vn, -S.vmax * 0.2, S.vmax * 1.08);
    const ds = (v + vn) / 2 * dt;
    this.v = Math.abs(vn) < 1e-4 ? 0 : vn;
    this.distance += ds;
    // 5) 能耗与电流
    const u = Math.abs((v + vn) / 2);
    this.Ftr = Ftr; this.Fe = Fe; this.Fair = Fair; this.Fres = Fres;
    const Pt = Ftr * u / S.etaTr, Pr = Fe * u * S.etaRegen;
    this.Etr += Pt * dt; this.Eregen += Pr * dt; this.Eaux += S.Paux * dt;
    this.current = (Pt - Pr + S.Paux) / S.lineV;
    return ds;
  }
  get kWh() { return { traction: this.Etr / 3.6e6, regen: this.Eregen / 3.6e6, aux: this.Eaux / 3.6e6, net: (this.Etr - this.Eregen + this.Eaux) / 3.6e6 }; }
  get loadRatio() { return this.pax / this.spec.capAW2; }
}

// ---------------- 车门 ----------------
// 每侧整体动作：closed → opening(2.5 s) → open → warning(3 s 蜂鸣) → closing(3 s) → closed；关门中可重开（防夹）
export const DOOR_T = { open: 2.5, warn: 3.0, close: 3.0 };
const DOOR_SIDES = ['left', 'right'];
export class TrainDoors {
  constructor() { this.side = { left: { state: 'closed', t: 0, k: 0 }, right: { state: 'closed', t: 0, k: 0 } }; }
  open(side) { const d = this.side[side]; if (d.state === 'closed' || d.state === 'closing' || d.state === 'warning') { d.state = 'opening'; d.t = 0; return true; } return d.state === 'open' || d.state === 'opening'; }
  close() {
    let any = false;
    for (const name of DOOR_SIDES) {
      const d = this.side[name];
      if (d.state === 'open' || d.state === 'opening') { d.state = 'warning'; d.t = 0; any = true; }
    }
    return any;
  }
  update(dt) {
    const ev = [];
    for (const name of DOOR_SIDES) {
      const d = this.side[name];
      d.t += dt;
      if (d.state === 'opening') { d.k = Math.min(1, d.k + dt / DOOR_T.open); if (d.k >= 1) { d.state = 'open'; ev.push(['open', name]); } }
      else if (d.state === 'warning') { if (d.t >= DOOR_T.warn) { d.state = 'closing'; d.t = 0; } }
      else if (d.state === 'closing') { d.k = Math.max(0, d.k - dt / DOOR_T.close); if (d.k <= 0) { d.state = 'closed'; ev.push(['closed', name]); } }
    }
    return ev;
  }
  get closedLocked() { return this.side.left.state === 'closed' && this.side.right.state === 'closed'; }
  get anyOpen() { return this.side.left.state === 'open' || this.side.right.state === 'open'; }
  get buzzer() { return this.side.left.state === 'warning' || this.side.right.state === 'warning'; }
  state(side) { return this.side[side].state; }
}
