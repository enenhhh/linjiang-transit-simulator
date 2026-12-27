// 游览模式输入：键盘 + 鼠标拖动/滚轮 + 触屏（摇杆 / 上下文按钮 / 踏板）+ 手柄（Gamepad API）
// 只负责采集：连续量通过 axes()/held() 读取，离散动作通过 onAction(name) 回调
import { keysFor } from '../keymap.js';
import { settings } from '../settings.js';
import { connectSteering, readGamepad } from '../input.js';
import { clamp } from './util.js';

// 键位 → 动作（按下沿触发）。驾驶时部分键含义由状态解释（Q/E 转向灯等）
// 修复轮 3（S33 / U15）：键位表在 ../keymap.js（三个模式共用，含玩家改键）
const keyAction = (code) => keysFor('explore', settings.keyBinds)[code];
const PREVENT = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'AltLeft', 'Tab']);

export class ExploreInput {
  constructor(canvas, onAction) {
    this.canvas = canvas; this.onAction = onAction || (() => {});
    this.keys = new Set();
    this.joy = { x: 0, y: 0, active: false };
    this.touchPedal = { throttle: 0, brake: 0, sprint: 0 };
    this._releaseInputs = [];
    this.lookDX = 0; this.lookDY = 0; this.wheel = 0;
    this.pad = null; this._padPrev = {};
    this.enabled = true;
    this.lastSource = 'keyboard';
    this._kd = (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (PREVENT.has(e.code) || keyAction(e.code)) e.preventDefault();
      this.lastSource = 'keyboard';
      if (e.repeat) return;
      if(this.onMaster && this.onMaster(e.code,keysFor('metro',settings.keyBinds)[e.code],true)){e.preventDefault(); return;}
      this.keys.add(e.code);
      const a = keyAction(e.code);
      // 喇叭键（默认 H）：开车时是喇叭；步行时没有喇叭，同一个键弹按键说明（explore.js 里按状态区分，和以前一样）
      if (a === 'horn') { this.onAction('help', { source: 'key', code: 'KeyH' }); this.onAction('horn', { down: true }); }
      else if (a) this.onAction(a, { source: 'key', code: e.code });
      if (e.code === 'Space') this.onAction('space', { down: true });
    };
    this._ku = (e) => {
      this.keys.delete(e.code);
      this.onMaster?.(e.code,null,false);
      if (e.code === 'Space') this.onAction('space', { down: false });
      if (keyAction(e.code) === 'horn') this.onAction('horn', { down: false });
    };
    this._blur = () => this.resetHeld();
    window.addEventListener('keydown', this._kd); window.addEventListener('keyup', this._ku); window.addEventListener('blur', this._blur);
    // 画布拖动 = 转视角；滚轮 = 缩放
    this._drag = null;
    this._pd = (e) => {
      if (this._drag || (e.pointerType === 'mouse' && e.button > 0)) return;
      this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY,
        x0:e.clientX, y0:e.clientY, start:e.timeStamp, tap:e.isPrimary!==false };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };
    this._pm = (e) => {
      if (!this._drag || e.pointerId !== this._drag.id) return;
      if (Math.hypot(e.clientX-this._drag.x0,e.clientY-this._drag.y0)>8) this._drag.tap = false;
      this.lookDX += e.clientX - this._drag.x; this.lookDY += e.clientY - this._drag.y;
      this._drag.x = e.clientX; this._drag.y = e.clientY;
      if (e.pointerType !== 'mouse') this.lastSource = 'touch';
    };
    this._pu = (e) => {
      const d=this._drag;
      if (!d || e.pointerId!==d.id) return;
      this._drag=null;
      // 只认主指短按。转视角后即便又划回原点、或系统取消触摸，都不触发实物。
      if (!d.tap || e.type!=='pointerup' || e.timeStamp-d.start>550 ||
          Math.hypot(e.clientX-d.x0,e.clientY-d.y0)>8 || !this.onSceneTap) return;
      const r=canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      this.onSceneTap(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height);
    };
    this._wh = (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); };
    canvas.addEventListener('pointerdown', this._pd); canvas.addEventListener('pointermove', this._pm);
    canvas.addEventListener('pointerup', this._pu); canvas.addEventListener('pointercancel', this._pu);
    canvas.addEventListener('wheel', this._wh, { passive: false });
  }
  resetHeld() {
    this.onMaster?.(null,null,false);
    this.keys.clear(); this._drag = null;
    this.lookDX = this.lookDY = this.wheel = this.touchPedal.sprint = 0;
    for (const release of this._releaseInputs) release();
    this.onAction('horn', { down: false });
  }
  held(code) { return this.keys.has(code); }
  /** 绑定 HUD 摇杆元素 */
  bindSteering(el) {
    const axis=this.steering={wheel:null,wheelAngle:0};
    const release=connectSteering(el,axis,240,()=>{this.lastSource='touch'});
    this.resetSteering=()=>{release();axis.wheelAngle=0;el.style.setProperty('--rot','0deg')};
    this._releaseInputs.push(this.resetSteering);
    this.steerElement=el;
  }
  bindJoystick(el, knob) {
    let id = null;
    const set = (e) => {
      const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let x = (e.clientX - cx) / (r.width * 0.42), y = (e.clientY - cy) / (r.height * 0.42);
      const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      this.joy.x = x; this.joy.y = y; this.joy.active = true;
      if (knob) knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
    };
    const reset = () => { id = null; this.joy.x = this.joy.y = 0; this.joy.active = false; if (knob) knob.style.transform = ''; };
    el.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; try { el.setPointerCapture(id); } catch (err) { /* ignore */ } set(e); this.lastSource = 'touch'; e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) { set(e); e.preventDefault(); } });
    const up = (e) => { if (e.pointerId !== id) return; id = null; reset(); };
    this._releaseInputs.push(reset);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  }
  /** 绑定按住型触屏按钮（油门/刹车/喇叭/冲刺） */
  bindHold(el, name) {
    const on = (e) => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } this.touchPedal[name] = 1; el.classList.add('pressed'); if (name === 'horn') this.onAction('horn', { down: true }); };
    const off = () => { this.touchPedal[name] = 0; el.classList.remove('pressed'); if (name === 'horn') this.onAction('horn', { down: false }); };
    this._releaseInputs.push(off);
    el.addEventListener('lostpointercapture', off); el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
  }
  /** 每帧轮询手柄（边沿触发动作） */
  pollPause() {
    const start = !!readGamepad()?.start, pressed = start && !this._padPrev.start;
    this._padPrev.start = start;
    if (pressed) this.onAction('pause', { source:'pad' });
  }
  poll(dt) {
    const p = readGamepad();
    this.pad = p;
    if (!p) return;
    const prev = this._padPrev, edge = (k, a) => { if (p[k] && !prev[k]) { this.lastSource = 'gamepad'; this.onAction(a, { source: 'pad' }); } };
    edge('a', 'interact'); edge('b', 'exit'); edge('x', 'bike'); edge('y', 'camera');
    edge('start', 'pause'); edge('back', 'phone'); edge('lb', 'indicatorL'); edge('rb', 'indicatorR');
    edge('up', 'summon'); edge('r3', 'view'); edge('down', 'hazard');
    if (p.l3 !== prev.l3) this.onAction('horn', { down: !!p.l3 });
    // 右摇杆转视角（像素等效）
    this.lookDX += p.rx * dt * 900; this.lookDY += p.ry * dt * 600;
    if (Math.abs(p.lx) + Math.abs(p.ly) + p.rt + p.lt > 0.1) this.lastSource = 'gamepad';
    for (const k of ['a', 'b', 'x', 'y', 'start', 'back', 'lb', 'rb', 'up', 'r3', 'down', 'l3']) prev[k] = p[k];
  }
  /** 移动轴：x 右为正，y 前为正 */
  move() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (this.joy.active) { x += this.joy.x; y -= this.joy.y; }
    if (this.pad) { x += this.pad.lx; y -= this.pad.ly; }
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    return { x, y, mag: Math.min(1, m) };
  }
  run() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || (this.pad && this.pad.lt > 0.5) || this.touchPedal.sprint > 0; }
  slow() { return this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('AltLeft'); }
  /** 驾驶：油门 / 刹车 / 转向原始量（未平滑） */
  drive(dt=1/60) {
    const k = this.keys;
    let thr = (k.has('KeyW') || k.has('ArrowUp')) ? 1 : 0, brk = (k.has('KeyS') || k.has('ArrowDown')) ? 1 : 0;
    let steerKey = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let steerAxis = 0;
    if(this.steering){
      const a=this.steering;
      if(!a.wheel)a.wheelAngle=Math.sign(a.wheelAngle)*Math.max(0,Math.abs(a.wheelAngle)-540*dt);
      steerAxis=a.wheelAngle/240;
      this.steerElement.style.setProperty('--rot',a.wheelAngle+'deg');
    }
    if (this.pad) { steerAxis += this.pad.lx; thr = Math.max(thr, this.pad.rt); brk = Math.max(brk, this.pad.lt); }
    thr = Math.max(thr, this.touchPedal.throttle); brk = Math.max(brk, this.touchPedal.brake);
    return { throttle: clamp(thr, 0, 1), brake: clamp(brk, 0, 1), steerKey, steerAxis: clamp(steerAxis, -1, 1) };
  }
  consumeLook() { const d = { x: this.lookDX, y: this.lookDY }; this.lookDX = this.lookDY = 0; return d; }
  consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  dispose() {
    window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku); window.removeEventListener('blur', this._blur);
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._pd); c.removeEventListener('pointermove', this._pm);
    c.removeEventListener('pointerup', this._pu); c.removeEventListener('pointercancel', this._pu);
    c.removeEventListener('wheel', this._wh);
  }
}
