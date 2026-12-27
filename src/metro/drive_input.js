import { keysFor, keyLabel, keyOf } from '../keymap.js';
import { settings } from '../settings.js';
// 地铁驾驶输入：键盘（按住 W/S 连续换级）、鼠标拖动转头/滚轮、可选手柄（标准映射）。触屏按钮由 HUD 直接调用 onAction。
export const KEYMAP = [
  ['W / ↑', '主控手柄推向牵引（按住连续）'], ['S / ↓', '主控手柄拉向制动（按住连续）'], ['0', '零位（惰行）'], ['1', 'B7 最大常用制动'], ['2', 'FB 快速制动'],
  ['Space', '紧急停车按钮（拍下 / 再按复位）'], ['F', '确认 / 紧急制动缓解'], ['Shift', '警惕按钮'],
  ['R', '方向手柄 向前 ↔ 零位 ↔ 向后'], ['M', '驾驶模式预选 CM / ATO / RM'], ['Enter 或 A+D', 'ATO 发车'],
  ['Q / E', '开左 / 右侧车门（门使能侧）'], ['Z', '关门'], ['H / X', '风笛（按住）'], ['B', '手动广播报站'],
  ['L', '前照灯 远/近'], ['K', '刮雨器'], ['T', '终点站换端'], ['C / V', '切换视角'], ['N', '大 DMI 面板'], ['G', '推荐速度曲线'],
  ['F1', '帮助'], ['Esc', '暂停'], ['鼠标拖动', '转头环视（司机室）/ 环绕（车外）'], ['滚轮', '车外视角远近'], ['I J K L U O', '自由相机移动（Shift 加速）'],
];
// 修复轮 3（S33 / U15）：键位表在 ../keymap.js（三个模式共用，含玩家改键）。视角 C（V 仍可用）、帮助 F1、风笛 H（X 仍可用）
// 帮助、出车提示和暂停页共用当前映射，保留仍可用的别名。
const labelActions = {
  R:'reverser', M:'mode', F:'ack', Q:'doorL', E:'doorR', Z:'doorClose',
  B:'announce', L:'lights', K:'wiper', T:'turnback', N:'dmi', G:'curve',
  F1:'help', Esc:'pause', Enter:'atoStart', Space:'eb', W:'notchUp'
};
export function driveKey(label) {
  const binds = settings.keyBinds;
  if (label === 'Q / E') return driveKey('Q')+' / '+driveKey('E');
  if (label === 'Enter 或 A+D') return driveKey('Enter')+' 或 A+D';
  if (label === 'H / X' || label === 'C / V') {
    const action = label === 'H / X' ? 'horn' : 'camera';
    return Object.entries(keysFor('metro',binds)).filter(([,a]) => a === action)
      .map(([code]) => keyLabel(code)).join(' / ') || '未设置';
  }
  if (label === '0' || label === '1' || label === '2') {
    return keyOf('metro', ['notch0','notchB7','notchFB'][+label], binds);
  }
  return labelActions[label] ? keyOf('metro',labelActions[label],binds) : label;
}
const KEYS = new Proxy({}, { get: (_, code) => keysFor('metro', settings.keyBinds)[code] });
const REPEAT = { notchUp: 1, notchDown: 1 };
const FREE = { KeyI: 'f', KeyK: 'b', KeyJ: 'l', KeyL: 'r', KeyU: 'u', KeyO: 'd' };

export class DriveInput {
  /** el: 画布；onAction(name, {down, source})；isFree(): 自由相机时 IJKL 用于移动 */
  constructor(el, onAction, isFree = () => false) {
    this.el = el; this.onAction = onAction; this.isFree = isFree;
    this.held = new Map(); this.down = new Set(); this.look = { dx: 0, dy: 0, wheel: 0 }; this.free = { f: 0, b: 0, l: 0, r: 0, u: 0, d: 0, fast: false };
    this._padPrev = {}; this._padRep = {}; this.lastSource = 'keyboard';
    this._kd = (e) => this._key(e, true); this._ku = (e) => this._key(e, false);
    this._blur = () => { this.held.clear(); this.down.clear(); for (const k in this.free) this.free[k] = typeof this.free[k] === 'boolean' ? false : 0; this.onAction('horn', { down: false }); };
    window.addEventListener('keydown', this._kd); window.addEventListener('keyup', this._ku); window.addEventListener('blur', this._blur);
    // 鼠标拖动
    let drag = null;
    this._pd = (e) => { if (e.button !== 0 && e.pointerType === 'mouse') return; drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; el.setPointerCapture?.(e.pointerId); };
    this._pm = (e) => { if (!drag || drag.id !== e.pointerId) return; this.look.dx += e.clientX - drag.x; this.look.dy += e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; };
    this._pu = (e) => { if (drag && drag.id === e.pointerId) drag = null; };
    this._wh = (e) => { this.look.wheel += Math.sign(e.deltaY); e.preventDefault(); };
    el.addEventListener('pointerdown', this._pd); window.addEventListener('pointermove', this._pm); window.addEventListener('pointerup', this._pu); window.addEventListener('pointercancel', this._pu);
    el.addEventListener('wheel', this._wh, { passive: false });
  }
  _key(e, down) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
    const code = e.code;
    if (down && e.repeat) return;
    if (this.isFree() && FREE[code]) { this.free[FREE[code]] = down ? 1 : 0; this.free.fast = e.shiftKey; e.preventDefault(); return; }
    if (code === 'KeyA' || code === 'KeyD') {   // A+D 同时按下 = ATO 发车（双按钮防误操作）
      e.preventDefault();
      if (down && !this.down.has(code)) { this.down.add(code); if (this.down.has('KeyA') && this.down.has('KeyD')) this.onAction('atoStart', { down: true, source: 'key' }); }
      else if (!down) this.down.delete(code);
      return;
    }
    const a = KEYS[code]; if (!a) return;
    e.preventDefault();
    this.lastSource = 'keyboard';
    if (down) {
      if (this.down.has(code)) return;      // 键盘自动重复：由 update() 统一处理
      this.down.add(code);
      if (REPEAT[a]) this.held.set(a, { t: 0, n: 0 });
      this.onAction(a, { down: true, source: 'key' });
    } else {
      this.down.delete(code);
      if (REPEAT[a] && ![...this.down].some(c => KEYS[c] === a)) this.held.delete(a);
      this.onAction(a, { down: false, source: 'key' });
    }
  }
  update(dt) {
    // 按住连续换级：首次 0.35 s 后每 0.2 s 一级
    for (const [a, h] of this.held) { h.t += dt; const due = h.t > 0.35 ? 1 + Math.floor((h.t - 0.35) / 0.2) : 0; while (h.n < due) { h.n++; this.onAction(a, { down: true, repeat: true, source: 'key' }); } }
    this._pad(dt);
    const l = this.look; const out = { dx: l.dx, dy: l.dy, wheel: l.wheel }; l.dx = l.dy = l.wheel = 0;
    return out;
  }
  pollPause() { this._pad(0, true); }
  _pad(dt, pauseOnly = false) {
    let p;
    try { p = Array.from(globalThis.navigator?.getGamepads?.() || []).find(x => x?.connected); }
    catch { /* 浏览器可禁用手柄接口，键盘和触屏仍可用。 */ }
    if (!p) {
      if (this._padPrev.h) this.onAction('horn', { down:false, source:'pad' });
      this._padPrev = {};
      return;
    }
    const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed), prev = this._padPrev, cur = {};
    if (pauseOnly) {
      const start = b(9);
      if (start && !prev[9]) this.onAction('pause', { down:true, source:'pad' });
      prev[9] = start;
      return;
    }
    const MAP = { 0: 'atoStart', 1: 'eb', 2: 'doorPlatform', 3: 'doorClose', 4: 'camera', 8: 'reverser', 9: 'pause', 12: 'mode', 13: 'ack', 14: 'doorL', 15: 'doorR', 10: 'vigilance', 11: 'announce' };
    for (const [i, a] of Object.entries(MAP)) { cur[i] = b(+i); if (cur[i] && !prev[i]) { this.lastSource = 'gamepad'; this.onAction(a, { down: true, source: 'pad' }); } }
    // RB：风笛（按住）
    cur.h = b(5); if (cur.h !== !!prev.h) this.onAction('horn', { down: cur.h, source: 'pad' });
    // RT/LT、左摇杆 Y：换级（按住连续）
    const ly = p.axes[1] || 0, up = b(7) || ly < -0.6, dn = b(6) || ly > 0.6;
    for (const [k, on, a] of [['u', up, 'notchUp'], ['d', dn, 'notchDown']]) {
      const r = this._padRep[k] || (this._padRep[k] = { t: 0, n: 0 });
      if (on) { if (!prev[k]) { r.t = 0; r.n = 0; this.onAction(a, { down: true, source: 'pad' }); } r.t += dt; const due = r.t > 0.35 ? 1 + Math.floor((r.t - 0.35) / 0.22) : 0; while (r.n < due) { r.n++; this.onAction(a, { down: true, repeat: true, source: 'pad' }); } }
      cur[k] = on;
    }
    // 右摇杆：转头
    const rx = p.axes[2] || 0, ry = p.axes[3] || 0;
    if (Math.abs(rx) > 0.15) this.look.dx += rx * 600 * dt; if (Math.abs(ry) > 0.15) this.look.dy += ry * 400 * dt;
    this._padPrev = cur;
  }
  dispose() {
    window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku); window.removeEventListener('blur', this._blur);
    this.el.removeEventListener('pointerdown', this._pd); window.removeEventListener('pointermove', this._pm); window.removeEventListener('pointerup', this._pu); window.removeEventListener('pointercancel', this._pu);
    this.el.removeEventListener('wheel', this._wh);
  }
}
