// 普通 AI 公交的驾驶效率与横向运动辅助（纯逻辑，不依赖交通系统或随机数状态）。

const LEVELS = Object.freeze(['low', 'medium', 'high', 'extreme']);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;

/** 默认分布：高效 + 极高效合计 80%，且每一辆车的档位只由 ID 决定。 */
export const BUS_EFFICIENCY_WEIGHTS = Object.freeze({
  low: 0.08,
  medium: 0.12,
  high: 0.48,
  extreme: 0.32,
});

/** 参数安全包线；速度系数不超过道路限速，紧急制动仍由交通系统统一处理。 */
export const BUS_DRIVING_LIMITS = Object.freeze({
  speedFactor: Object.freeze([0.80, 1.00]),
  a: Object.freeze([0.70, 1.50]),       // IDM 最大加速度 m/s²
  b: Object.freeze([1.20, 2.00]),       // IDM 舒适减速度 m/s²
  T: Object.freeze([1.10, 1.80]),       // 跟车车头时距 s
  s0: Object.freeze([2.40, 3.20]),      // 静止净间距 m
  stopDecel: Object.freeze([1.00, 1.60]),
  turnV: Object.freeze([4.60, 6.20]),   // 弯道目标速度 m/s
});

const profile = (level, label, speedFactor, a, b, T, s0, stopDecel, turnV) =>
  Object.freeze({ level, label, speedFactor, a, b, T, s0, stopDecel, turnV });

/** 字段可直接映射到公交的 speedFactor / stopDecel / turnV / P。 */
export const BUS_DRIVING_PROFILES = Object.freeze({
  low: profile('low', '低', 0.82, 0.75, 1.25, 1.75, 3.20, 1.00, 4.60),
  medium: profile('medium', '中', 0.90, 1.00, 1.50, 1.50, 2.90, 1.25, 5.20),
  high: profile('high', '高', 0.97, 1.25, 1.75, 1.30, 2.60, 1.45, 5.80),
  extreme: profile('extreme', '极高', 1.00, 1.45, 2.00, 1.15, 2.40, 1.60, 6.20),
});

// FNV-1a + Murmur3 最终混合：短顺序 ID（如 ai1..ai400）也均匀分布，不消耗 traffic.js 的 rnd 序列。
function hashId(id) {
  const text = String(id ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * 稳定按 ID 选择 low / medium / high / extreme。
 * weights 可提供部分或全部非负权重；会自动归一化，至少一项必须大于零。
 */
export function getBusEfficiency(id, weights = BUS_EFFICIENCY_WEIGHTS) {
  let total = 0;
  for (const level of LEVELS) {
    const w = weights[level] ?? 0;
    if (!Number.isFinite(w) || w < 0) throw new RangeError(`Invalid bus efficiency weight: ${level}`);
    total += w;
  }
  if (!(total > 0)) throw new RangeError('At least one bus efficiency weight must be positive');
  let r = hashId(id) * total;
  for (const level of LEVELS) {
    r -= weights[level] ?? 0;
    if (r < 0) return level;
  }
  // 仅用于浮点求和舍入的兜底。
  for (let i = LEVELS.length - 1; i >= 0; i--) if ((weights[LEVELS[i]] ?? 0) > 0) return LEVELS[i];
  return 'high';
}

/** 返回冻结的驾驶参数；同一 ID 在重载、生成顺序变化后仍保持不变。 */
export function getBusDrivingProfile(id, weights = BUS_EFFICIENCY_WEIGHTS) {
  return BUS_DRIVING_PROFILES[getBusEfficiency(id, weights)];
}

/**
 * 将普通 AI 公交参数写入 bus，并保留 P 中其他行为字段。
 * 返回所选冻结 profile；模拟乘坐专用公交可在之后覆盖这些字段。
 */
export function applyBusDrivingProfile(bus, weights = BUS_EFFICIENCY_WEIGHTS) {
  if (!bus || typeof bus !== 'object') throw new TypeError('A bus object is required');
  const p = getBusDrivingProfile(bus.id, weights);
  bus.efficiency = p.level;
  bus.speedFactor = p.speedFactor;
  bus.stopDecel = p.stopDecel;
  bus.turnV = p.turnV;
  bus.P = { ...(bus.P || {}), a: p.a, b: p.b, T: p.T, s0: p.s0 };
  return p;
}

/**
 * 当前车速下允许的横向速度：兼顾变道时长和低速稳定性，单位 m/s。
 * 与现有公交 0.3 * v 的低速约束一致。
 */
export function getLateralRate(speed, laneWidth = 3.5, duration = 2.6) {
  const v = Math.max(0, finite(speed, 0));
  const width = Math.max(0, finite(laneWidth, 3.5));
  const seconds = Math.max(0.1, finite(duration, 2.6));
  return Math.min(width / seconds, 0.3 * v);
}

// 进入靠中线的车道前渐收方向。为前悬和偏航滞后留量，避免长车车头先扫过中线。
export function medianRate(bus,e,offset,target,velocity,dt,rate) {
  if(!e||e.oneway||e.gradeSep||e.ramp||e.roundaboutRole||e.lanes<2||
     target>-(e.lanes-1)*e.laneWidth+.02||offset<=target||bus.v<3||!rate)return rate;
  const margin=Math.max(.14,(e.laneWidth-bus.wid)*.5-.08);
  const limit=(offset-target+margin)*bus.v/(bus.len*.5+.16*bus.v);
  return Math.min(rate,Math.max(limit,Math.abs(velocity)-2*dt));
}

/**
 * 横向位置的一步积分，带速度/加速度限制并提前制动；正常制动轨迹不越过目标。
 * 输入输出均为米和 m/s；不修改输入。dt <= 0 时保持原状态。
 * 调用方可将返回 velocity 存到 b._latV，下一帧继续传入。
 */
export function stepLateral(offset, target, velocity, dt, options = {}) {
  if (![offset, target, velocity].every(Number.isFinite)) {
    throw new TypeError('Lateral offset, target and velocity must be finite');
  }
  if (!(dt > 0) || !Number.isFinite(dt)) return { offset, velocity };

  const maxRate = Math.max(0, finite(options.maxRate, 1.35));
  const maxAccel = Math.max(0, finite(options.maxAccel, 2.2));
  const maxDv = maxAccel * dt;
  if (maxRate === 0 || maxAccel === 0) return { offset, velocity: 0 };
  if (offset === target && Math.abs(velocity) <= maxDv + 1e-12) return { offset: target, velocity: 0 };

  const error = target - offset;
  const direction = Math.sign(error);
  const toward = velocity * direction;
  let nextVelocity;
  // 半隐式欧拉积分的停车距离比连续公式多约 v*dt/2，再预留一帧
  // 行驶距离，避免到目标点时被迫把较大的横向速度瞬间清零。
  if (toward > 0 && toward * toward / (2 * maxAccel) + toward * dt * 1.5 >= Math.abs(error)) {
    nextVelocity = direction * Math.max(0, toward - maxDv);
  } else {
    const desired = direction * Math.min(maxRate, Math.sqrt(2 * maxAccel * Math.abs(error)));
    nextVelocity = velocity + clamp(desired - velocity, -maxDv, maxDv);
  }
  nextVelocity = clamp(nextVelocity, -maxRate, maxRate);
  let nextOffset = offset + nextVelocity * dt;
  const remaining = target - nextOffset;
  const crossed = (error > 0 && remaining <= 0) || (error < 0 && remaining >= 0);

  // 正常制动轨迹不会越过目标。若目标突然插到制动距离内，则保持加速度
  // 连续并允许物理上不可避免的越界，再由下一帧反向制动，而非瞬移清零。
  if (crossed && Math.abs(velocity) <= maxDv + 1e-12) {
    nextOffset = target;
    return { offset: nextOffset, velocity: 0 };
  }
  return { offset: nextOffset, velocity: nextVelocity };
}

/** 横向速度对应的车头偏航修正（rad），使用 h -= 返回值；最大 0.2 rad。 */
export function getLateralYaw(velocity, speed) {
  const v = finite(velocity, 0);
  const forward = Math.max(2, finite(speed, 0));
  return clamp(v / forward, -0.2, 0.2);
}
