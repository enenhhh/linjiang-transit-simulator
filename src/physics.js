import { advanceArticulation, fillPlayerBodies } from './player_artic.js';
import { BUS_RIDE_DYNAMICS } from './bus_ride_dynamics.js';
import { heightOverlap } from './road_vehicle.js';
// 玩家公交物理（不依赖 three，可在 node 中测试）
// 约定：h 朝向角，前向 f=(sin h, cos h)，右向 r=(-cos h, sin h)。
// steer 正=右；yawRate 正=向右转（h 减小）；lateralVel 正=向右。

const G = 9.81;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

export class BusPhysics {
  constructor(typeDef) {
    const t = typeDef || {};
    this.def = t;
    this.ride = BUS_RIDE_DYNAMICS[t.key] || null;
    this.length = t.length || 12;
    this.width = t.width || 2.55;
    this.height = t.height || 3.2;
    this.L = t.wheelbase || 5.9;
    this.baseMass = t.mass || 12500;
    this.maxPower = (t.maxPowerKW || 200) * 1000;
    this.maxForce = t.maxDriveForce || 16000; // 恒扭矩段牵引力 N
    this.maxSteer = t.maxSteer || Math.atan(this.L / (t.turnRadius || 11)); // 前轮最大角
    this.steerRate = t.steerRate || 0.55; // rad/s 前轮转角速率
    this.wheelR = t.wheelRadius || 0.5;
    this.gearRatio = t.gearRatio || 12;
    this.maxSpeed = t.maxSpeed || 69 / 3.6;
    this.frontArea = this.width * (t.height || 3.2) * 0.92;
    this.cd = t.cd ?? 0.68;
    this.crr = t.crr ?? 0.0085;
    // 制动：缺省值即公交原参数（小车在 CAR_TYPES 中覆盖）
    this.maxBrakeDecel = t.maxBrakeDecel ?? 6.0; // 含回收的总制动减速度上限 m/s²（踏板踩到底）
    this.tireMu = t.tireMu ?? 0.9;               // 干燥路面轮胎峰值附着系数（乘以 env.grip）
    this.absEff = t.absEff ?? 0.88;              // ABS 工作时可用附着比例（相对峰值）
    // 修复轮 2（S27）：手刹和倒车限速做成车型参数。
    // 手刹：客车的驻车 / 应急制动是弹簧储能气室，只作用在后桥，本来就只有脚刹的一半左右。
    // 国标 GB 7258 对客车应急制动的要求大致是平均减速度不低于 2.5 m/s²（凭记忆引用，没有核对原文），3.0 留了一点余量。
    // 倒车：大客车倒挡速比大，实际十来公里每小时；原来的 5 m/s（18 km/h）偏快。小汽车（漫游模式共用本类）仍按 5 m/s。
    this.handbrakeDecel = t.handbrakeDecel ?? 3.0;
    this.reverseMaxSpeed = t.reverseMaxSpeed ?? (this.baseMass > 5000 ? 3.5 : 5);
    // 重心：略偏后（后桥驱动+电池）
    // 对标明后悬的刚性短车，以车体中心为积分点，低速转弯后轴不横滑。
    const rearArm = !t.artic && t.rearOverhang != null ? this.length / 2 - t.rearOverhang : null;
    this.cgToFront = rearArm == null ? this.L * 0.55 : this.L - rearArm;
    this.cgToRear = rearArm ?? this.L * 0.45;
    this.Cf = t.corneringFront || 9.5; // 侧偏刚度系数：N/rad 每 N 垂直载荷
    this.Cr = t.corneringRear || 11;
    this.reset(0, 0, 0);
  }

  reset(x, z, h, y = 0, pitch = 0) {
    this.x = x; this.z = z; this.h = h; this.y = y; this.pitch = pitch; this.grade = 0; this.edgeHint = null; this._roadPose = null; this._roadLane = null;
    this.artAngle = 0;
    this.speed = 0; this.lateralVel = 0; this.yawRate = 0;
    this.steerAngle = 0; this.accel = 0; this.latAccel = 0;
    this.motorRpm = 0; this.motorLoad = 0; this.regen = 0; this.regenPower = 0;
    this.driveForce = 0; this.brakeForce = 0; this.absActive = false;
    this.mass = this.baseMass; this.rollDist = 0; this.parked = true;
    this.bump = 0; this._bumpT = 0; this._thr = 0; this._brk = 0; this._prevSpeed = 0; this._gearIdx = 0; this._shiftDip = 0;
    this.sliding = false; this.energyKWh = 0;
  }

  get forward() { return { x: Math.sin(this.h), z: Math.cos(this.h) }; }
  get right() { return { x: -Math.cos(this.h), z: Math.sin(this.h) }; }

  step(dt, input = {}, env = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    const v0 = this.speed;
    for (let i = 0; i < n; i++) this._sub(h, input, env);
    // 纵向加速度（滤波），供舒适度评分
    const a = (this.speed - v0) / dt;
    this.accel = lerp(this.accel, a, clamp(dt * 8, 0, 1));
    this.latAccel = lerp(this.latAccel, this.yawRate * this.speed, clamp(dt * 8, 0, 1));
  }

  _sub(dt, input, env) {
    const ride = this.ride;
    const grip = env.grip ?? 1.0;
    const mu = this.tireMu * grip;
    const m = this.baseMass + (env.loadMass || 0);
    this.mass = m;
    const gear = input.gear || 'D';
    let thr = clamp(input.throttle || 0, 0, 1);
    // 气压制动：制动气室充/放气有滞后（约 0.2 s 建压，0.15 s 释放），踩死也不会瞬间抱死
    const brkIn = clamp(input.brake || 0, 0, 1);
    this._brk = (this._brk || 0) + clamp(brkIn - (this._brk || 0), -dt * (ride?.brakeOut ?? 6.5), dt * (ride?.brakeIn ?? 4.8));
    const brk = this._brk;
    const steerIn = clamp(input.steer || 0, -1, 1);
    const v = this.speed;
    const av = Math.abs(v);

    // ---- 转向：速度相关最大角 + 速率限制 ----
    const speedLimitFactor = 1 / (1 + (av * av) / (this.def.steeringSpeedScale ?? 220));
    const target = steerIn * this.maxSteer * speedLimitFactor;
    const rate = this.steerRate * (av < 0.3 ? 0.8 : 1);
    this.steerAngle += clamp(target - this.steerAngle, -rate * dt, rate * dt);

    // ---- 牵引：油门平滑（电机扭矩爬升）----
    this._thr += clamp(thr - this._thr, -dt * (ride?.release ?? 5), dt * (ride?.take ?? 3.4));
    thr = ride ? Math.pow(this._thr, ride.curve) : this._thr;
    // An old hybrid eases off torque during its simulated driveline shifts.
    if (this.def.drive === 'hybrid' && gear === 'D') {
      const bands = [4.0, 7.4, 11.2, 15.6, 19.0], n = this._gearIdx;
      if (n < bands.length && v > bands[n] + 0.45) { this._gearIdx++; this._shiftDip = 0.40; }
      else if (n > 0 && v < bands[n - 1] - 0.8) this._gearIdx--;
      this._shiftDip = Math.max(0, this._shiftDip - dt);
      thr *= 1 - 0.54 * Math.sin(Math.PI * this._shiftDip / .40);
    }
    let Fdrive = 0;
    const powerLimited = this.maxPower / Math.max(av, 0.5);
    // env.powerScale：电量过低时的限功率系数（0 = 断牵引），见 energy.js（修复轮 2 · S25）
    const Favail = Math.min(this.maxForce, powerLimited, ride ? this.baseMass * (ride.accel + .09) : Infinity) * clamp(env.powerScale ?? 1, 0, 1);
    if (gear === 'D' && !input.handbrake) {
      Fdrive = thr * Favail;
      if (this.def.speedGovernor) Fdrive *= clamp((this.maxSpeed-v)/.45,0,1);
      else if (v > this.maxSpeed) Fdrive *= clamp(1 - (v - this.maxSpeed) * 2, 0, 1);
    } else if (gear === 'R' && !input.handbrake) {
      // 修复轮 2（B01）倒挡联锁的第二道：车还在向前走时不给倒车牵引力（等同空挡）。第一道在 Input.shift()。
      if (v <= 0.5) {
        const vr = this.reverseMaxSpeed;
        Fdrive = -thr * Favail * 0.5;
        // 牵引力从 (vr − 0.5) 起线性收到 0：最高倒车速度就是 vr。以前是超过 vr 才开始收，实际能到 vr + 0.5
        if (v < -(vr - 0.5)) Fdrive *= clamp((v + vr) * 2, 0, 1);
        // 超过限速（比如下坡倒车，重力还在加速）：电机反拖，把车速压回限速附近
        if (v < -vr) Fdrive = m * clamp((-v - vr) * 2.5, 0, 1.5);
      }
    }
    // 能量回收：D 档松油门减速 ~0.7 m/s²
    let Fregen = 0;
    if (gear === 'D' && !input.handbrake && v > 1.5) {
      // Light pedal progressively releases lift-off regen. Use actual pedal travel,
      // before the motor torque curve or the hybrid gear-change dip is applied.
      const u = clamp(this._thr / .14, 0, 1);
      const lift = ride ? 1 - u * u * (3 - 2 * u) : (thr < .05 ? 1 : 0);
      Fregen = m * (ride?.regen ?? .7) * clamp((v - 1.5) / 3, 0, 1) * lift;
    }
    // 制动叠加回收
    if (gear === 'D' && brk > 0 && v > 1.5) Fregen = Math.max(Fregen, Math.min(brk * m * 7, m * (ride ? Math.min(1.2, ride.regen * 1.9) : 1.2)));

    // ---- 制动（ABS 简化）----
    const maxBrakeDecel = this.maxBrakeDecel;
    let FbrakeReq = Math.max(0, brk * maxBrakeDecel * m - (brk > 0 ? Fregen : 0)) + (input.handbrake ? m * this.handbrakeDecel : 0);
    if (ride && Fdrive > 0 && Fregen > 0) {
      // Motoring and regeneration are opposite signs of a single shaft torque.
      // Preserve the net wheel force, but never charge and discharge for the same torque.
      const opposing = Math.min(Fdrive, Fregen);
      Fdrive -= opposing; Fregen -= opposing;
    }
    const Fgrip = mu * m * G * Math.cos(env.pitch ?? env.slope ?? 0);
    this.absActive = false;
    if (FbrakeReq + Fregen > Fgrip * 0.95) {
      this.absActive = av > 1;
      // ABS 维持在最大附着附近，略有效率损失
      FbrakeReq = Math.max(0, Fgrip * this.absEff - Fregen);
    }
    // ---- 阻力 ----
    const Faero = 0.5 * 1.2 * this.cd * this.frontArea * v * av;
    const Froll = this.crr * m * G * (env.rough ? 1.6 : 1);
    const Fslope = m * G * Math.sin(env.pitch ?? env.slope ?? 0);

    // 牵引力受附着限制
    Fdrive = clamp(Fdrive, -Fgrip, Fgrip);
    const sgn = Math.sign(v);
    let Fnet = Fdrive - Faero - Fslope;
    const resist = FbrakeReq + Fregen + Froll;
    let newV;
    if (av < 1e-4) {
      // 静止：阻力（静摩擦式）抵消
      const free = Fnet;
      if (Math.abs(free) <= resist) newV = 0;
      else newV = (free - Math.sign(free) * resist) / m * dt;
    } else {
      newV = v + (Fnet - sgn * resist) / m * dt;
      if (Math.sign(newV) !== sgn && Math.abs(Fnet) <= resist) newV = 0; // 不因制动反向
    }
    // 低速停稳
    if ((brk > 0.05 || input.handbrake) && Math.abs(newV) < 0.15 && Math.abs(Fnet) <= resist) newV = 0;
    this.speed = newV;
    this.parked = newV === 0 && (input.handbrake || brk > 0.05);

    this.driveForce = Fdrive; this.brakeForce = FbrakeReq;
    this.regen = Fregen > 0 ? clamp(Fregen / (m * 1.2), 0, 1) : 0;
    this.motorLoad = Fdrive !== 0 ? clamp(Fdrive / this.maxForce, -1, 1) : -this.regen;
    this.regenPower = Fregen * av;
    this.energyKWh += ((Math.max(0, Fdrive * v) / 0.9) - this.regenPower * 0.65) * dt / 3.6e6;
    this.motorRpm = Math.abs(this.speed) / this.wheelR * this.gearRatio * 60 / (2 * Math.PI);

    // ---- 横向：动力学自行车模型 + 低速运动学融合 ----
    const vx = this.speed;
    const delta = this.steerAngle;
    const a = this.cgToFront, b = this.cgToRear;
    const kinYaw = vx * Math.tan(delta) / this.L; // 正=右
    const kinVy = kinYaw * b; // 后轴无侧滑时质心侧向速度
    const blend = clamp((Math.abs(vx) - 3) / 4, 0, 1) * (vx > 0 ? 1 : 0);
    if (blend <= 0) {
      this.yawRate = lerp(this.yawRate, kinYaw, clamp(dt * 20, 0, 1));
      this.lateralVel = lerp(this.lateralVel, kinVy, clamp(dt * 20, 0, 1));
      this.sliding = false;
    } else {
      const Iz = m * (this.length * this.length + this.width * this.width) / 12 * 1.1;
      const Nf = m * G * b / this.L, Nr = m * G * a / this.L;
      let vy = this.lateralVel, r = this.yawRate;
      const alphaF = delta - (vy + a * r) / vx;
      const alphaR = -(vy - b * r) / vx;
      // 饱和轮胎（简化魔术公式形状）
      // Aggregate friction circle: the braking/traction force already delivered
      // at the wheels uses up part of their lateral grip. Air/rolling resistance
      // and gravity do not use tire adhesion. Share by static axle load (no load transfer).
      const longitudinal = Fdrive - Math.sign(v) * (FbrakeReq + Fregen);
      const used = clamp(Math.abs(longitudinal) / Math.max(1, Fgrip), 0, 1);
      const sideMu = mu * Math.sqrt(Math.max(0, 1 - used * used));
      const tire = (alpha, C, N) => {
        const lin = C * N * alpha;
        const max = sideMu * N;
        return max > 0 ? max * Math.tanh(lin / max) : 0;
      };
      const Fyf = tire(alphaF, this.Cf, Nf);
      const Fyr = tire(alphaR, this.Cr, Nr);
      this.sliding = Math.abs(Fyr) > 0.92 * sideMu * Nr || Math.abs(Fyf) > 0.95 * sideMu * Nf;
      const dvy = (Fyf * Math.cos(delta) + Fyr) / m - vx * r;
      const dr = (a * Fyf * Math.cos(delta) - b * Fyr) / Iz;
      vy += dvy * dt; r += dr * dt;
      // 阻尼防止振荡
      vy *= 1 - 0.5 * dt;
      this.yawRate = lerp(kinYaw, r, blend);
      this.lateralVel = lerp(kinVy, vy, blend);
    }

    // ---- 积分位置 ----
    if (this.def.artic) this.artAngle=advanceArticulation(this.artAngle,vx,this.yawRate,this.def.artic,dt);
    this.h -= this.yawRate * dt;
    const sh = Math.sin(this.h), ch = Math.cos(this.h);
    this.x += sh * vx * dt + (-ch) * this.lateralVel * dt;
    this.z += ch * vx * dt + sh * this.lateralVel * dt;
    this.rollDist += vx * dt;

    // 路面颠簸（给相机/车身晃动用）
    this._bumpT += av * dt;
    this.bump = env.rough ? Math.sin(this._bumpT * 2.3) * Math.sin(this._bumpT * 0.71) * clamp(av / 8, 0, 1) : 0;
  }

  // Reuse three small OBB records; never allocate per obstacle in the local SAT loop.
  articulatedBodies() {
    return this.def.artic ? fillPlayerBodies(this, this._artOBBs ??= [{},{},{}]) : null;
  }
  /** Frame-sized OBB for rigid types. For an articulated bus use articulatedBodies(). */
  getOBB() { return { x: this.x, y: this.y, z: this.z, h: this.h, pitch: this.pitch, height: this.height, len: this.length, wid: this.width }; }

  /**
   * OBB 碰撞响应。obbList: [{x,z,h,len,wid, speed?, static?}]
   * 返回最大碰撞强度（相对法向速度 m/s，0=无碰撞）。并设置 this.lastCollision。
   */
  collideWith(obbList) {
    let maxStrength = 0;
    this.lastCollision = null;
    if (!obbList) return 0;
    const parts = this.articulatedBodies();
    let body;
    for (const o of obbList) {
      let part=null, res=null;
      if (parts) {
        // One impulse per obstacle even when it also touches the connector.
        const reach=((o.len||0)+(o.wid||0))*.5;
        for (const candidate of parts) {
          // Cheap conservative world-axis bound (half of length + width).
          // The existing spatial grid returns whole cells, including distant vehicles.
          const r=reach+(candidate.len+candidate.wid)*.5;
          if(Math.abs(candidate.x-o.x)>r || Math.abs(candidate.z-o.z)>r) continue;
          const hit=obbOverlap(candidate,o);
          if (hit && (!res || hit.depth>res.depth)) { res=hit; part=candidate; }
        }
      } else res=obbOverlap(body??=this.getOBB(),o);
      if (!res) continue;
      const { nx, nz, depth } = res; // 推开方向（指向本车）
      // 质量加权：行人/自行车几乎推不动 12 吨公交，只有车/公交才会造成明显偏移
      const otherMass = o.mass ?? (o.kind === 'ped' ? 75 : o.kind === 'bike' ? 110 : o.kind === 'bus' ? 13000 : o.kind === 'truck' ? 7500 : o.kind === 'minibus' ? 5500 : o.kind === 'pickup' ? 2100 : o.kind === 'moto' ? 260 : 1600);
      const share = clamp(otherMass / (otherMass + this.mass), 0.002, 1);
      const shiftX=nx*depth*share,shiftZ=nz*depth*share;
      this.x+=shiftX; this.z+=shiftZ;
      if (parts) for (const box of parts) { box.x+=shiftX;box.z+=shiftZ; }
      else { body.x=this.x;body.z=this.z; }
      // 本车世界速度
      const sh = Math.sin(this.h), ch = Math.cos(this.h);
      const vwx = sh * this.speed - ch * this.lateralVel;
      const vwz = ch * this.speed + sh * this.lateralVel;
      let ox = 0, oz = 0;
      if (o.speed) { ox = Math.sin(o.h) * o.speed; oz = Math.cos(o.h) * o.speed; }
      const vn = (vwx - ox) * nx + (vwz - oz) * nz; // <0 表示靠近
      if (vn < 0) {
        const strength = -vn;
        const e = 0.15;
        const j = -(1 + e) * vn * share;
        const nvx = vwx + j * nx, nvz = vwz + j * nz;
        this.speed = nvx * sh + nvz * ch;
        this.lateralVel = -(nvx * ch) + nvz * sh;
        this.speed *= 1 - 0.15 * share;
        this.yawRate *= 1 - 0.4 * share;
        // 修复轮 3（S26）：偏航冲量。以前碰撞只改平动速度，车头被撞一下车身不会转。
        // 接触点：对方比本车小（小车撞公交）取对方朝本车的那个面 / 角；对方更大（墙、楼）取本车顶进去的那个角。
        // Δ偏航角速度 = (r × Δv) / k²，k² = (长² + 宽²) / 12（均质长方体的回转半径平方）。单次上限 0.6 rad/s。
        if (strength > 0.4) {
          const small = (o.len || 0) * (o.wid || 0) < this.length * this.width;
          const cp = small ? obbSupport(o, nx, nz) : obbSupport(part || body, -nx, -nz);
          const rx = cp.x - this.x, rz = cp.z - this.z;
          const rf = clamp(rx * sh + rz * ch, -this.length / 2, this.length / 2), rr = clamp(-rx * ch + rz * sh, -this.width / 2, this.width / 2);
          const dvf = j * (nx * sh + nz * ch), dvr = j * (-nx * ch + nz * sh);
          const k2 = (this.length * this.length + this.width * this.width) / 12;
          const dYaw = clamp((rf * dvr - rr * dvf) / k2, -0.6, 0.6);
          this.yawRate += dYaw; this.lastYawKick = dYaw;
        }
        if (strength > maxStrength) { maxStrength = strength; this.lastCollision = { obb: o, nx, nz, strength, massShare: share, kind: o.kind }; }
      }
    }
    return maxStrength;
  }
}

/** OBB 在方向 (dx, dz) 上最靠外的点（几个角并列时取平均，即那条边 / 那个面的中点）。修复轮 3（S26）用来估计碰撞接触点 */
export function obbSupport(o, dx, dz) {
  const s = Math.sin(o.h || 0), c = Math.cos(o.h || 0), hl = (o.len || 0) / 2, hw = (o.wid || 0) / 2;
  let best = -Infinity; const pts = [];
  for (const [f, r] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) {
    const x = o.x + s * f - c * r, z = o.z + c * f + s * r, d = x * dx + z * dz;
    if (d > best + 0.05) { best = d; pts.length = 0; pts.push([x, z]); } else if (d > best - 0.05) { pts.push([x, z]); if (d > best) best = d; }
  }
  let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; }
  return { x: x / pts.length, z: z / pts.length };
}

// SAT OBB 重叠，返回最小穿透方向（从 b 指向 a）
export function obbOverlap(a, b) {
  // Conservative axis-aligned upper bound for both rotated rectangles. Keep
  // SAT as the final arbiter, including exact axis order and contact normal.
  const dx = a.x - b.x, dz = a.z - b.z;
  const reach = (a.len + a.wid + b.len + b.wid) / 2;
  if (Math.abs(dx) > reach || Math.abs(dz) > reach) return null;
  if (!heightOverlap(a, b)) return null;
  const as = Math.sin(a.h), ac = Math.cos(a.h), bs = Math.sin(b.h), bc = Math.cos(b.h);
  let best = Infinity, bx = 0, bz = 0;
  for (let i = 0; i < 4; ++i) {
    const x = i === 0 ? as : i === 1 ? -ac : i === 2 ? bs : -bc;
    const z = i === 0 ? ac : i === 1 ? as : i === 2 ? bc : bs;
    const d = dx * x + dz * z;
    const pa = Math.abs(as * x + ac * z) * a.len / 2 + Math.abs(-ac * x + as * z) * a.wid / 2;
    const pb = Math.abs(bs * x + bc * z) * b.len / 2 + Math.abs(-bc * x + bs * z) * b.wid / 2;
    const ov = pa + pb - Math.abs(d);
    if (ov <= 0) return null;
    if (ov < best) { best = ov; const sg = d >= 0 ? 1 : -1; bx = x * sg; bz = z * sg; }
  }
  return { nx: bx, nz: bz, depth: best };
}

// ---------------------------------------------------------------------------
// 自行车（游览模式共享单车）：独立于 BusPhysics 的单人自行车模型
// 纵向：骑手功率 → 驱动力（低速受踏力上限），滚阻 + 风阻 + 坡道；前后闸
// 横向：运动学自行车（车把角 + 轴距），侧倾角 = atan(v²/(gR))，低速摇摆
// 约定同上：steer 正=右，yawRate 正=右转（h 减小）
export class BikePhysics {
  constructor(opt = {}) {
    this.mass = opt.mass ?? 95;              // 骑手 75 kg + 共享单车 20 kg
    this.wheelBase = opt.wheelBase ?? 1.06;
    this.wheelR = opt.wheelR ?? 0.33;
    this.cruiseW = opt.cruiseW ?? 130;       // 巡航功率（普通人骑行）
    this.sprintW = opt.sprintW ?? 240;       // 冲刺功率
    this.maxPedalF = opt.maxPedalF ?? 210;   // 低速时驱动力上限（N）
    this.cdA = opt.cdA ?? 0.6;               // 直立骑姿迎风面积 × 风阻系数
    this.crr = opt.crr ?? 0.007;
    this.brakeDecel = opt.brakeDecel ?? 3.6; // 前后闸同时捏死的减速度
    this.gear = opt.gear ?? 2.3;             // 曲柄 : 后轮 传动比
    this.reset(0, 0, 0);
  }
  reset(x, z, h, y = 0, pitch = 0) {
    this.x = x; this.z = z; this.h = h; this.y = y; this.pitch = pitch; this.grade = 0; this.edgeHint = null; this._roadPose = null; this._roadLane = null;
    this.v = 0; this.steer = 0; this.yawRate = 0; this.lean = 0; this.acc = 0;
    this.crank = 0; this.roll = 0; this.cadence = 0; this.wobT = 0; this.power = 0; this.dist = 0;
  }
  /** 当前速度下车把最大转角：低速可以大角度掉头，高速只能小角度 */
  maxSteer(v = this.v) { return clamp(0.62 / (1 + Math.abs(v) * 0.55), 0.06, 0.62); }
  /** input: {pedal 0..1, sprint bool, brake 0..1, steer -1..1}；env: {slope, grip} */
  step(dt, input = {}, env = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    const v0 = this.v;
    for (let i = 0; i < n; i++) this._sub(h, input, env);
    this.acc = lerp(this.acc, (this.v - v0) / dt, clamp(dt * 6, 0, 1));
  }
  _sub(dt, inp, env) {
    const m = this.mass, v = this.v;
    const pedal = clamp(inp.pedal || 0, 0, 1), brake = clamp(inp.brake || 0, 0, 1);
    // 起步时骑手会更用力（站起来踩），速度上来后回到巡航功率
    const P = pedal * (inp.sprint ? this.sprintW : this.cruiseW) * (1 + 1.5 * Math.max(0, 1 - v / 6));
    this.power = P;
    const Fp = P > 0 ? Math.min(this.maxPedalF * (inp.sprint ? 1.35 : 1), P / Math.max(v, 0.5)) : 0;
    const Faero = 0.5 * 1.2 * this.cdA * v * v;
    const Froll = this.crr * m * G * (env.rough ? 1.8 : 1);
    const Fslope = m * G * Math.sin(env.pitch ?? env.slope ?? 0);
    const mu = 0.7 * (env.grip ?? 1);
    const Fb = Math.min(brake * this.brakeDecel, mu * G) * m;
    let nv = v + (Fp - Faero - Fslope) / m * dt;
    const resist = (Froll + Fb) / m * dt;
    nv = nv > 0 ? Math.max(0, nv - resist) : Math.min(0, nv + resist);
    if (nv < 0) nv = 0;                        // 自行车不倒退
    this.v = nv;
    // 转向：车把角速率受限，最大角随速度减小
    const maxS = this.maxSteer(nv);
    const target = clamp(inp.steer || 0, -1, 1) * maxS;
    this.steer += clamp(target - this.steer, -2.2 * dt, 2.2 * dt);
    this.steer = clamp(this.steer, -maxS, maxS);
    // 低速摇摆（< 2 m/s 时车把有小幅修正）
    this.wobT += dt * (2.2 + nv);
    const wob = nv > 0.2 && nv < 2.2 ? Math.sin(this.wobT * 2.1) * 0.05 * (1 - nv / 2.2) : 0;
    // Steering angle is the rider's input; the actual path cannot demand
    // more lateral force than the tire has left after pedalling/braking.
    const along = clamp(Math.abs(Fp - Fb) / m, 0, mu * G);
    const side = Math.sqrt(Math.max(0, (mu * G) ** 2 - along ** 2));
    const limit = Math.atan2(side * this.wheelBase, Math.max(.001,nv * nv));
    const delta = clamp(this.steer + wob, -limit, limit);
    this.yawRate = nv * Math.tan(delta) / this.wheelBase;
    this.h -= this.yawRate * dt;
    this.x += Math.sin(this.h) * nv * dt; this.z += Math.cos(this.h) * nv * dt;
    this.dist += nv * dt;
    // 侧倾：稳态 atan(v·ω/g) = atan(v²/(gR))，一阶滞后；停车时单脚撑地略倾
    const latA = nv * this.yawRate;
    const leanT = nv < 0.4 ? 0.1 : clamp(Math.atan(latA / G), -0.7, 0.7);
    this.lean += (leanT - this.lean) * clamp(dt * (nv < 0.4 ? 3 : 6), 0, 1);
    // 车轮与曲柄（滑行时曲柄不转）
    this.roll += nv * dt;
    const crankRate = pedal > 0.02 ? nv / this.wheelR / this.gear : 0;
    this.cadence = crankRate * 60 / (2 * Math.PI);
    this.crank += crankRate * dt;
  }
}
