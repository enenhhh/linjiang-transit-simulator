// 与站内实际行走使用同一套门洞与站立判定。按钮只辅助对正门口，不传送到另一层。
import { LIFT, liftLevel } from '../metro/lift.js';
import { WALK } from '../metro/walk.js';
import { wrapA, clamp, TAU } from './util.js';

export class MetroLifts {
  constructor(ride) { this.m = ride; }
  reset() {
    const m = this.m;
    this.walk = this.riding = this.arrived = null;
    if (!m.sw) return;
    for (const car of m.sw.lifts) car.reset();
    m.G.metroView?.setLifts?.(m.sid, m.sw.lifts);
  }
  // 必须站在同层正门口；隔着后墙、侧墙、楼板或闸机均不能召梯。
  context() {
    const m = this.m;
    if (m.space !== 'station' || !m.cur) return null;
    const p = m.G.player;
    for (const car of m.sw.lifts) {
      const { spec, F } = car;
      const i = m.cur === car.cell ? car.floor : Math.abs(p.y - car.height(0)) < .18 ? 0 : 1;
      const side = car.side(i), { u, v } = F.L(p.x, p.z);
      const inside = m.cur === car.cell && Math.max(Math.abs(u), Math.abs(v)) + WALK.r <= LIFT.cabin;
      if (m.cur !== car.cell && (Math.abs(p.y - car.height(i)) > .18 ||
        m.cur.level !== liftLevel(spec, i) || m.cur.kind !== 'floor' ||
        u * side < 1.08 || u * side > 2.95 || Math.abs(v) > 1.16)) continue;
      // 高架两组电梯在闸机两侧，各自只服务同一票区。从站台异常恢复时仍可返回站厅。
      const denied = liftLevel(spec, i) !== 'concourse' ? '' : spec.purpose === 'platform'
        ? (!m.ticket ? '请先刷卡进站' : '') : (m.ticket ? '请先刷卡出站' : '');
      const to = car.title(1 - i), dir = car.height(1 - i) > car.height(i) ? '↑' : '↓';
      const info = { car, i, u: u * side, v };
      if (this.walk) return { ...info, text: this.walk.out ? '正在走出电梯' : '正在进入电梯' };
      if (this.riding) {
        if (car.phase === 'closing') return { ...info, text: '正在关门，请站稳扶好' };
        if (car.phase === 'opening') return { ...info, text: car.title(i) + '到了，正在开门' };
        const dy = car.height(car.target) - car.y;
        return { ...info, text: (dy > 0 ? '↑ 上行' : '↓ 下行') + ' · ' + car.title(car.target) + ' · 剩余 ' + Math.abs(dy).toFixed(1) + ' m' };
      }
      if (this.arrived === car && m.cur === car.cell) return { ...info, op: 'exit', text: car.title(i) + '到了，向前走出电梯', short: '走出电梯' };
      if (denied) return { ...info, text: denied };
      if (car.phase === 'open' && car.floor === i) return inside
        ? { ...info, op: 'select', text: '前往' + to, short: dir + ' ' + to }
        : { ...info, op: 'enter', text: '门已开，走进轿厢', short: '进入电梯' };
      if (car.phase === 'opening' && car.floor === i) return { ...info, text: '电梯正在开门，请稍候' };
      if (car.phase === 'moving' || (car.phase === 'closing' && car.floor !== i)) return { ...info, text: '已呼叫 · 电梯正在到来' };
      return { ...info, op: 'call', text: '呼叫无障碍电梯 · ' + dir + ' ' + to, short: '呼叫电梯' };
    }
    return null;
  }
  prompt() {
    const c = this.context();
    return c && (c.op ? { key: 'E', text: c.text, action: 'interact', short: c.short } : { text: c.text });
  }
  act() {
    const c = this.context();
    if (!c) return false;
    const { car, op, i } = c, m = this.m;
    if (!op) return true;
    m.setSkip(false);
    if (op === 'call') {
      if (car.call(i)) m.log('liftCall', { station: m.sid, from: i, line: car.spec.lineId });
    } else if (op === 'select') {
      if (car.depart()) {
        this.riding = car;
        this.arrived = null;
        this.turn = car.F.h + (car.side(1 - i) < 0 ? Math.PI : 0);
        m.G.player.v = m.speedNow = 0;
        m.log('liftStart', { station: m.sid, from: i, line: car.spec.lineId });
      }
    } else {
      const out = op === 'exit', pts = [];
      // 先对齐，再穿过门洞。进门从候梯处横移，出门从轿厢中央横移。
      if (Math.abs(c.v) > .12) pts.push(out ? 0 : c.u > LIFT.shaft ? Math.max(c.u, 1.55) : 0);
      pts.push(out ? LIFT.stop : 0);
      this.walk = { car, out, pts };
    }
    return true;
  }
  // 轿厢和乘客用同一个时钟推进。离站、重置时清除缓存的临时开门状态。
  tickCars(dt) {
    const m = this.m, G = m.G, p = G.player;
    if (this.arrived && m.cur !== this.arrived.cell) this.arrived = null;
    for (const car of m.sw.lifts) {
      if (car.phase === 'idle') continue;
      const q = car.F.L(p.x, p.z);
      const sensor = m.cur === car.cell || this.walk?.car === car ||
        (Math.abs(p.y - car.y) < .25 && Math.abs(q.v) < .86 && Math.abs(q.u * car.side() - 1.03) < .46);
      const before = car.phase;
      car.tick(dt, sensor);
      if (before !== 'open' && car.phase === 'open' && Math.abs(p.y - car.y) < 2 && Math.hypot(q.u, q.v) < 6) G.audio?.playBell?.();
    }
    G.metroView?.setLifts?.(m.sid, m.sw.lifts);
  }
  step(dt, inp) {
    this.tickCars(dt);
    const m = this.m, G = m.G, p = G.player;
    const car = this.riding;
    if (car) {
      // 乘客已完全进入，门未重新开启前不接收平移；转身面向到达层门，可自由环视。
      if (car.phase === 'closing' && this.turn != null) {
        G.xcam.yaw += clamp(wrapA(this.turn - G.xcam.yaw), -dt * 4.8, dt * 4.8);
        G.xcam.fpPitch *= Math.max(0, 1 - dt * 6);
        p.h = G.xcam.yaw;
      }
      p.y = car.y;
      p.v = m.speedNow = 0;
      m.cur = car.cell;
      if (car.phase === 'open') {
        this.riding = null;
        this.arrived = car;
        m.log('liftArrive', { station: m.sid, floor: car.floor, line: car.spec.lineId });
      }
      return true;
    }
    if (this.walk && inp.mag > .06) this.walk = null; // 摇杆 / 键盘随时接管
    return this.walk ? this._stepThrough(dt) : false;
  }
  _stepThrough(dt) {
    const m = this.m, p = m.G.player, { car, pts, out } = this.walk;
    const [x, z] = car.F.P(car.side() * pts[0], 0), dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz), step = Math.min(dt * 1.75, d), n = Math.ceil(step / .06);
    for (let j = 0; j < n; j++) {
      const nx = p.x + step * dx / d / n, nz = p.z + step * dz / d / n;
      const next = m.sw.stand(nx, nz, p.y, m.cur);
      if (!next || car.phase !== 'open' || Math.abs(next.y - car.y) > .05 ||
          (next.cell !== car.cell && next.cell.level !== liftLevel(car.spec, car.floor))) {
        this.walk = null;
        m.G.hud?.toast?.('请对准电梯门后再试');
        p.v = m.speedNow = 0;
        return true;
      }
      p.x = nx; p.z = nz; p.y = next.y; m.cur = next.cell;
    }
    if (step > 0) {
      p.h = Math.atan2(dx, dz);
      p.phase += TAU * step / 1.8;
    }
    if (d <= step + .001) pts.shift();
    if (!pts.length) {
      this.walk = null;
      if (out) this.arrived = null;
    }
    p.v = m.speedNow = this.walk ? 1.75 : 0;
    return true;
  }
}
