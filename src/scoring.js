// 评分 / 违章 / 准点（纯逻辑，可在 node 中测试）
import { canSkipStop } from './stop_rules.js';
export { canSkipStop, shouldStopAtStop } from './stop_rules.js';

export const RULES = {
  easy: { speeding: false, speedTol: 0.15, speedTime: 3, redLight: 'warn', solid: false, indicator: false, comfortA: 3.8, collideMin: 3.5, punctual: false, collideScale: 0.5 },
  normal: { speeding: true, speedTol: 0.10, speedTime: 2.5, redLight: 'fine', solid: true, indicator: true, comfortA: 3.2, collideMin: 1.5, punctual: true, collideScale: 1 },
  hard: { speeding: true, speedTol: 0.05, speedTime: 1, redLight: 'fine', solid: true, indicator: true, comfortA: 2.7, collideMin: 0.8, punctual: true, collideScale: 1.5 },
};

export const PTS = {
  speeding: 3, redLight: 10, solid: 4, noIndicatorTurn: 3, noIndicatorLane: 2, wrongWay: 8,
  collision: 5, doorDriving: 8, doorUnstopped: 4, dockFar: 2, missedStop: 6, comfort: 1, late: 2, offRoad: 5,
};

export class Scoring {
  constructor(difficulty = 'normal', onPenalty = null) {
    this.diff = RULES[difficulty] ? difficulty : 'normal';
    this.rules = RULES[this.diff];
    this.onPenalty = onPenalty;
    this.score = 100; this.bonus = 0;
    this.violations = new Map(); // key -> {text, pts, count}
    this.cool = new Map();       // key -> 剩余冷却秒
    this.time = 0;
    this.comfortSum = 0; this.comfortN = 0; this.comfortEvents = 0;
    this.satisfaction = 100;
    this.onTimeOk = 0; this.onTimeN = 0;
    this._overT = 0;
  }
  tick(dt) {
    this.time += dt;
    for (const [k, v] of this.cool) { if (v - dt <= 0) this.cool.delete(k); else this.cool.set(k, v - dt); }
  }
  /** 扣分；cooldown 秒内同 key 不重复。返回是否生效 */
  penalize(key, text, pts, cooldown = 3) {
    if (this.cool.has(key)) return false;
    this.cool.set(key, cooldown);
    this.score = Math.max(0, this.score - pts);
    const v = this.violations.get(text) || { text, pts: 0, count: 0 };
    v.pts -= pts; v.count++; this.violations.set(text, v);
    if (this.onPenalty) this.onPenalty(text, -pts, 'penalty');
    return true;
  }
  warn(key, text, cooldown = 4) {
    if (this.cool.has(key)) return false;
    this.cool.set(key, cooldown);
    if (this.onPenalty) this.onPenalty(text, 0, 'warn');
    return true;
  }
  /**
   * 加分：只能把扣掉的分补回来，补到 100 为止；返回实际加上的分数。
   * 修复轮 2（S28）：以前能加到 150，结算时再钳回 100，行驶中看到的分数和“+1”提示都是虚的。
   * 回调第三个参数是 'reward'，界面据此区分“满分时的 +0 加分提示”和“不扣分的违章提示”。
   */
  reward(text, pts) {
    const gain = Math.max(0, Math.min(pts, 100 - this.score));
    this.score += gain; this.bonus += gain;
    if (this.onPenalty) this.onPenalty(text, gain, 'reward');
    return gain;
  }

  /** 超速：speed m/s, limit km/h。持续超过阈值时间才罚 */
  checkSpeed(dt, speed, limitKmh) {
    const kmh = Math.abs(speed) * 3.6;
    if (!limitKmh) return false;
    if (kmh > limitKmh * (1 + this.rules.speedTol) + 1) this._overT += dt; else this._overT = 0;
    if (this._overT > this.rules.speedTime) {
      if (!this.rules.speeding) return this.warn('speed', `超速 ${Math.round(kmh)}/${limitKmh}`, 8);
      return this.penalize('speed', '超速', PTS.speeding, 6);
    }
    return false;
  }
  redLight() {
    if (this.rules.redLight === 'warn') return this.warn('red', '闯红灯（提示）', 3);
    return this.penalize('red', '闯红灯', PTS.redLight, 3);
  }
  solidLine() {
    if (!this.rules.solid) return this.warn('solid', '压实线（提示）', 5);
    return this.penalize('solid', '压实线', PTS.solid, 4);
  }
  noIndicator(kind) {
    if (!this.rules.indicator) return false;
    return kind === 'turn' ? this.penalize('ind_t', '转弯未打灯', PTS.noIndicatorTurn, 3) : this.penalize('ind_l', '变道未打灯', PTS.noIndicatorLane, 3);
  }
  collision(strength) {
    if (strength < this.rules.collideMin) return false;
    const pts = Math.max(1, Math.round(PTS.collision * this.rules.collideScale * Math.min(3, strength / 3)));
    if (!this.penalize('col', '碰撞', pts, 1.5)) return false;
    this.satisfaction = Math.max(0, this.satisfaction - pts);
    return true;
  }
  /** 舒适度：accel/latAccel m/s² */
  comfort(dt, accel, latAccel, paxCount) {
    const a = Math.hypot(accel, latAccel);
    this.comfortSum += Math.max(0, 100 - Math.max(0, a - 1) * 30) * dt; this.comfortN += dt;
    if (a > this.rules.comfortA && paxCount > 0) {
      if (this.penalize('comfort', Math.abs(latAccel) > Math.abs(accel) ? '急转弯，乘客不适' : (accel < 0 ? '急刹车，乘客不适' : '急加速，乘客不适'), PTS.comfort, 4)) {
        this.comfortEvents++; this.satisfaction = Math.max(0, this.satisfaction - 2); return true;
      }
    }
    return false;
  }
  /** 到站准点记录：delta 秒（+晚 -早） */
  arrival(delta) {
    this.onTimeN++;
    const ok = delta < 120 && delta > -60;
    if (ok) this.onTimeOk++;
    else if (this.rules.punctual) this.penalize('late' + this.onTimeN, delta > 0 ? '晚点' : '早点', PTS.late, 0);
    return ok;
  }
  comfortScore() { return this.comfortN ? this.comfortSum / this.comfortN : 100; }
  violationList() { return [...this.violations.values()]; }
  final() {
    const ot = this.onTimeN ? this.onTimeOk / this.onTimeN : 1;
    const sc = Math.max(0, Math.min(100, this.score * 0.7 + this.comfortScore() * 0.1 + this.satisfaction * 0.1 + ot * 100 * 0.1));
    return { score: sc, onTimeRate: ot, comfort: this.comfortScore(), satisfaction: this.satisfaction, violations: this.violationList() };
  }
}

/** 时刻表：按距离与平均速度估算到站时刻（秒） */
export function scheduleFor(stopAt, startT = 0, avgSpeed = 7, dwell = 20) {
  return stopAt.map((st, i) => startT + st.s / avgSpeed + i * dwell);
}

/**
 * 判断是否在站台停稳贴边。
 * 旧调用保持 ±12m；传入扩展参数后按难度和车长放宽，berthOffset 为相对站点的泊位偏移。
 */
export function dockState({ routeS, stopS, speed, lateral, laneIdx, lanes, busLength, berthOffset = 0, difficulty }) {
  const extended = busLength != null || difficulty != null || berthOffset !== 0;
  const level = RULES[difficulty] ? difficulty : 'normal';
  const baseTol = extended ? (level === 'easy' ? 18 : level === 'hard' ? 13.5 : 15) : 12;
  const length = Number.isFinite(busLength) ? Math.max(0, busLength) : 12;
  const tolerance = baseTol + (extended ? Math.max(0, length - 12) * 0.5 : 0);
  const offset = Number.isFinite(berthOffset) ? berthOffset : 0;
  const d = routeS - stopS - offset;
  const near = Math.abs(d) < Math.max(25, tolerance + 10);
  const ok = Math.abs(d) < tolerance && Math.abs(speed) < 0.5 && laneIdx === lanes - 1 && lateral > -2.6 && lateral < 2.6;
  return { near, ok, d };
}

/**
 * 飞站判定：返回 'ok'（可直接通过）或 'missed'。
 * 旧调用 skipVerdict(waiting, wantStop) 保持原规则；第三参传 onboardStats 后启用满员规则。
 */
export function skipVerdict(waiting, wantStop, onboard = null) {
  if (wantStop && typeof wantStop === 'object') { onboard = wantStop; wantStop = onboard.wantStop; }
  return canSkipStop({ waiting, wantStop, count: onboard?.count, capacity: onboard?.capacity }) ? 'ok' : 'missed';
}

/** 角度差 -π..π */
export function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
