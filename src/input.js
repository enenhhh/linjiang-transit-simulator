import { DEFAULT_KEYS, keysFor } from './keymap.js';
import {InputHistory,inputEventTime} from './input_history.js';
// 输入：键盘 + 触屏（方向盘/踏板由 UI 创建 DOM，再通过 bindWheel/bindPedal 绑定）+ 手柄
// 动作事件名：frontDoor, rearDoor, indicatorL, indicatorR, hazard, horn(payload:boolean),
// highBeam, lights, camera, rearCam, zoom(payload:+1|-1), gear(payload:'D'|'N'|'R'), gearDenied(payload:原因),
// handbrake(payload:boolean), map, help, pause
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const immediateActions=new Set(['pause','camera','rearCam','zoom','map','help','horn']);
const analogPad=p=>p?{lx:p.lx||0,rt:p.rt||0,lt:p.lt||0}:null;
const equalPad=(a,b)=>a===b||!!a&&!!b&&a.lx===b.lx&&a.rt===b.rt&&a.lt===b.lt;

/**
 * 修复轮 2（D05）：键盘踏板分两级。
 * 以前键盘只有 0 和 1：刹车一踩就是 6.0 m/s²，而“急刹车”扣分线是 3.2（困难 2.7），键盘玩家几乎每脚都扣分，触屏的模拟量踏板却可以轻踩。
 * 现在：单按 W / S 是“常用”行程，值取在各难度的舒适线以下；同时按住 Shift 才是踩到底（紧急制动 / 地板油）。
 */
export const KB_PEDAL = {
  throttle: 0.75,                                   // 最轻的 8 米车空载全油门是 3.5 m/s²，0.75 行程约 2.6 m/s²
  brake: { easy: 0.52, normal: 0.45, hard: 0.38 },  // × 6.0 m/s² ≈ 3.1 / 2.7 / 2.3，各自低于 3.8 / 3.2 / 2.7 的扣分线
  rise: 3.2,                                        // 行程每秒变化量：约 0.15–0.25 秒到位，短按就是轻点
};

/** 键盘键位（公交驾驶）。帮助面板、设置页的按键说明都从这里生成，避免文案和实际键位对不上。 */
export const BUS_KEYS = DEFAULT_KEYS.bus;   // 修复轮 3（S33）：键位表搬到 keymap.js，三个模式共用；这里留着名字给旧代码用

export class Input {
  constructor(el, settings) {
    this.el = el || window;
    this.settings = settings;
    this.keys = new Set();
    this.handlers = {};
    this.state = {
      throttle: 0, brake: 0, steer: 0, handbrake: false, gear: 'D',
      horn: false, indicator: 'off', // 'off'|'left'|'right'|'hazard'
      highBeam: false, lightMode: 'auto', source: 'keyboard',
    };
    /** 换挡联锁：(from, to) => true 允许；否则返回原因字符串。由 Game 设置（修复轮 2 · B01） */
    this.canShift = null;
    this.kbBrake = KB_PEDAL.brake.normal;   // 键盘常用制动行程，Game 按难度设置
    this._steerRaw = 0;          // 键盘积分的转向
    this._kbT = 0; this._kbB = 0; // 键盘踏板当前行程
    this.touch = { wheel: null, wheelAngle: 0, throttle: 0, brake: 0 };
    this.pad = null; this._padPrev = {}; this.padLook = { x: 0, y: 0 };
    this.pedalEls = {};
    this.maxWheelDeg = 240;      // 触屏方向盘最大转角（单侧），小角度即可打满
    this._onKeyDown = (e) => this._key(e, true);
    this._onKeyUp = (e) => this._key(e, false);
    this._releaseTouch = [];
    this._onBlur = () => this.releaseControls();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);   // 修复轮 2（B11）：存成成员，dispose() 里能移除
  }

  on(action, cb) { (this.handlers[action] ||= []).push(cb); return () => { this.handlers[action] = this.handlers[action].filter(f => f !== cb); }; }

  _emit(action, payload) {
    const s = this.state;
    for (const cb of this.handlers[action] || []) cb(payload, s);
    for (const cb of this.handlers['*'] || []) cb(action, payload, s);
  }

  /**
   * 换挡。先过联锁再改状态；被拒绝时挡位不变，只发 gearDenied。
   * 以前是先改了 state.gear 再通知监听者，监听者里的“停车后挂倒档”只弹提示拦不住。
   */
  shift(to, force = false) {
    const s = this.state, from = s.gear;
    if (to !== 'D' && to !== 'N' && to !== 'R') return false;
    if (to === from) return true;
    if (!force && this.canShift) {
      const r = this.canShift(from, to);
      if (r !== true) { this._emit('gearDenied', typeof r === 'string' ? r : '现在不能换挡'); return false; }
    }
    s.gear = to;
    this._emit('gear', to);
    return true;
  }

  /** 触发动作（UI 按钮也调用它） */
  trigger(action, payload) {
    if (this.blocked?.() && action !== 'pause' && !(action === 'horn' && !payload)) return;
    const s = this.state;
    switch (action) {
      case 'indicatorL': s.indicator = s.indicator === 'left' ? 'off' : 'left'; payload = s.indicator; break;
      case 'indicatorR': s.indicator = s.indicator === 'right' ? 'off' : 'right'; payload = s.indicator; break;
      case 'hazard': s.indicator = s.indicator === 'hazard' ? 'off' : 'hazard'; payload = s.indicator; break;
      case 'horn': s.horn = !!payload; break;
      case 'highBeam': s.highBeam = !s.highBeam; payload = s.highBeam; break;
      case 'lights': s.lightMode = s.lightMode === 'auto' ? 'on' : s.lightMode === 'on' ? 'off' : 'auto'; payload = s.lightMode; break;
      case 'handbrake': s.handbrake = payload === undefined ? !s.handbrake : !!payload; payload = s.handbrake; break;
      case 'gearToggle': this.shift(s.gear === 'R' ? 'D' : 'R'); return;
      case 'gearN': this.shift(s.gear === 'N' ? 'D' : 'N'); return;
      case 'gearCycle': this.shift(s.gear === 'D' ? 'N' : s.gear === 'N' ? 'R' : 'D'); return;
      case 'gear': this.shift(payload); return;
    }
    this._emit(action, payload);
  }

  /** Live renderer path only: preserve raw input history separately from filtered controls. */
  startHistory() { this.history?.dispose();this.history=new InputHistory(this.keys,this.touch,analogPad(this.pad));this._historyActive=true; }
  admitHistory(raw,now,scale,front,completed) { this.history?.admit(raw,now,scale,front,completed); }
  _record(kind,data,event,force=false) {
    if(this.history && this._historyActive && (force||!this.blocked?.()))this.history.record(kind,data,inputEventTime(event));
  }
  triggerAt(action,payload,event) {
    if(!this.history||immediateActions.has(action)||this._processingHistory)return this.trigger(action,payload);
    if(this.blocked?.()) { if(action==='horn'&&!payload)this.trigger(action,payload);return; }
    this._record('action',{action,payload},event);
  }
  _resetFiltered() {
    this._kbT=this._kbB=this._steerRaw=0;
    this.state.throttle=this.state.brake=this.state.steer=0;
    if(this.state.horn)this.trigger('horn',false);
  }
  _applyHistory(e,raw) {
    const d=e.data,T=raw.touch;
    switch(e.kind){
      case 'key':if(d.down)raw.keys.add(d.code);else raw.keys.delete(d.code);break;
      case 'pedal':T[d.which]=d.value;break;
      case 'wheel':if(d.type==='down')T.wheel=true;else if(d.type==='up')T.wheel=null;
        else T.wheelAngle=clamp(T.wheelAngle+d.delta,-this.maxWheelDeg,this.maxWheelDeg);break;
      case 'pad':raw.pad=d;break;
      case 'action':this.trigger(d.action,d.payload);break;
      case 'release':raw.keys.clear();Object.assign(T,{throttle:0,brake:0,wheel:null,wheelAngle:0});raw.pad=null;this._resetFiltered();break;
    }
  }
  beginHistoryStep(time) {
    if(!this.history)return;
    this._processingHistory=true;
    this.history.consume(time,(e,r)=>this._applyHistory(e,r));
  }
  endHistoryStep(){this._processingHistory=false;}
  pauseHistory() {
    if(!this.history)return;
    this.history.atFrontier('release',null);this._historyActive=false;
    this._padRequireNeutral=true;this._lastHistoryPad=null;
  }
  resumeHistory(){if(this.history)this._historyActive=true;}
  /** 转向灯自动回位（由 game 在转弯完成后调用） */
  cancelIndicator() { if (this.state.indicator === 'left' || this.state.indicator === 'right') { this.state.indicator = 'off'; for (const cb of this.handlers.indicatorCancel || []) cb(); } }

  releaseControls({pause=false,event}={}) {
    this.keys.clear();
    this._hornKeys = 0;
    for (const release of this._releaseTouch) release();
    this.touch.throttle = this.touch.brake = this.touch.wheelAngle = 0;
    this.touch.wheel=null;this.padLook.x=this.padLook.y=0;
    if(this.history){
      if(this.state.horn)this.trigger('horn',false);
      if(!pause)this._record('release',null,event,true);
      this._padRequireNeutral=true;this._lastHistoryPad=null;
      // Cosmetic feedback may reset immediately; retain filtered simulation
      // inputs until the actual release boundary is consumed.
      this.pedalEls.throttle?.style.setProperty('--v','0');
      this.pedalEls.brake?.style.setProperty('--v','0');
    }else this._resetFiltered();
  }

  _key(e, down) {
    if (down && e.repeat) return;
    if (down && this.blocked?.() && keysFor('bus',this.settings?.keyBinds)[e.code] !== 'pause') return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const k = e.code;
    const game = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1'];
    if (game.includes(k) || (/^F\d+$/.test(k) && keysFor('bus', this.settings && this.settings.keyBinds)[k])) e.preventDefault();
    if (down) {
      if (this.keys.has(k)) return; // 忽略自动重复
      this.keys.add(k);
      this._record('key',{code:k,down:true},e);
      this.state.source = 'keyboard';
      const a = keysFor('bus', this.settings && this.settings.keyBinds)[k];   // 修复轮 3（S33 / U15）：查共用键位表（含玩家改键）
      if (a === 'horn') { this._hornKeys = (this._hornKeys || 0) + 1; this.triggerAt('horn', true,e); }
      else if (k === 'Equal' || k === 'NumpadAdd') this.triggerAt('zoom',1,e);
      else if (k === 'Minus' || k === 'NumpadSubtract') this.triggerAt('zoom',-1,e);
      else if (a) this.triggerAt(a,undefined,e);
    } else {
      const had = this.keys.delete(k);
      if(had)this._record('key',{code:k,down:false},e);
      if (had && keysFor('bus', this.settings && this.settings.keyBinds)[k] === 'horn') { this._hornKeys = Math.max(0, (this._hornKeys || 0) - 1); if (!this._hornKeys) this.triggerAt('horn',false,e); }
    }
  }

  // ---------- 触屏绑定 ----------
  /** 给 HUD 元素挂监听并记账，dispose() 时统一摘掉。以前不摘：UI 跨局保留着这些元素的引用，元素的监听闭包又抓着 Input，一局的对象就这样被留住。 */
  _listen(el, type, fn, opt) { el.addEventListener(type, fn, opt); (this._domL || (this._domL = [])).push([el, type, fn, opt]); }
  /** 方向盘：拖动绕中心旋转 */
  bindWheel(el) {
    this._releaseTouch.push(connectSteering(el,this.touch,this.maxWheelDeg,()=>{this.state.source='touch'},this._listen.bind(this),(d,e)=>this._record('wheel',d,e),()=>!this.blocked?.()));
    this._wheelEl = el;
  }

  /** 踏板：竖直行程（往上拉到顶 = 1，底部 = 0），按下即定位，可继续拖动微调 */
  bindPedal(el, which) {
    let id = null;
    const depth = (e) => {
      const r = el.getBoundingClientRect();
      return clamp((r.bottom - e.clientY) / Math.max(1, r.height - 6), 0, 1);
    };
    const set = (v,e) => { this.touch[which] = v; this.state.source = 'touch';this._record('pedal',{which,value:v},e); };
    this._listen(el, 'pointerdown', (e) => {
      if (id !== null || this.blocked?.()) return;
      id = e.pointerId; try { el.setPointerCapture(id); } catch (err) { /* ignore */ }
      set(depth(e),e); el.classList.add('pressed');
      e.preventDefault(); e.stopPropagation();
    });
    this._listen(el, 'pointermove', (e) => { if (e.pointerId === id && !this.blocked?.()) { set(depth(e),e); e.preventDefault(); } });
    const up = (e) => { if (e.pointerId !== id) return; id = null; set(0,e); el.classList.remove('pressed'); };
    this._listen(el, 'pointerup', up); this._listen(el, 'pointercancel', up);
    this._listen(el, 'lostpointercapture', up);
    this._releaseTouch.push(() => { id = null; el.classList.remove('pressed'); });
    el._pedalWhich = which;
    this.pedalEls[which] = el;
  }

  /** 普通按钮：data-action；horn 为按住型 */
  bindButton(el, action, payload) {
    if (action === 'horn') {
      this._listen(el, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } this.triggerAt('horn',true,e); });
      const off = e => this.triggerAt('horn',false,e);
      this._listen(el, 'pointerup', off); this._listen(el, 'pointercancel', off); this._listen(el, 'lostpointercapture', off);
    } else {
      this._listen(el, 'pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.state.source = 'touch'; this.triggerAt(action,payload,e); });
    }
  }

  /**
   * 手柄（修复轮 2 · D08）：每帧调用，暂停时也调用（这样 Start 键能解除暂停）。
   * 左摇杆转向，RT 油门，LT 刹车，右摇杆环视；A 手刹，B 喇叭（按住），X 前门，Y 后门，LB / RB 转向灯，
   * 十字键：上 视角、下 双闪、左 D/R、右 空挡；Start 暂停，Back 地图，L3 车灯，R3 远光。
   */
  pollPad(dt = 0) {
    const p = readGamepad();
    this.pad = p;
    const sampled=analogPad(p);
    if(this._padRequireNeutral&&(!sampled||Math.abs(sampled.lx)+sampled.rt+sampled.lt<=.0001))this._padRequireNeutral=false;
    const motion=this._padRequireNeutral?null:sampled;
    if(this.history&&this._historyActive&&!this.blocked?.()&&!equalPad(motion,this._lastHistoryPad)){
      this._record('pad',motion,performance.now());this._lastHistoryPad=motion;
    }
    if (!p) { if (this._padPrev.b) this.triggerAt('horn',false,performance.now()); this._padPrev={};this._padCombo=false;return null; }
    const prev = this._padPrev;
    const edge = (k, a, payload) => { if (p[k] && !prev[k]) { this.state.source = 'gamepad'; this.triggerAt(a,payload,performance.now()); } };
    edge('start', 'pause');
    // Back 单按在松开时打开地图，组合键消费本次 Back，避免同时换挡或切视角。
    if (p.back && (p.up || p.down || p.left)) this._padCombo=true;
    if (prev.back && !p.back) {
      if(!this._padCombo) this.triggerAt('map',undefined,performance.now());
      this._padCombo=false;
    }
    edge('a', 'handbrake'); edge('x', 'frontDoor'); edge('y', 'rearDoor');
    edge('lb', 'indicatorL'); edge('rb', 'indicatorR');
    edge('up', p.back?'cabPower':'camera'); edge('down', p.back?'cabStart':'hazard'); edge('left', p.back?'trolleyPoles':'gearToggle'); edge('right', 'gearN');
    edge('l3', 'lights'); edge('r3', 'highBeam');
    if (!!p.b !== !!prev.b) this.triggerAt('horn',!!p.b,performance.now());
    if (Math.abs(p.lx) + p.rt + p.lt > 0.1) this.state.source = 'gamepad';
    this.padLook.x += p.rx * dt; this.padLook.y += p.ry * dt;
    this._padPrev = { start: p.start, back: p.back, a: p.a, b: p.b, x: p.x, y: p.y, lb: p.lb, rb: p.rb, up: p.up, down: p.down, left: p.left, right: p.right, l3: p.l3, r3: p.r3 };
    return p;
  }
  /** 取走右摇杆累计的环视量（-1..1 × 秒） */
  consumePadLook() { const l = this.padLook, o = { x: l.x, y: l.y }; l.x = l.y = 0; return o; }

  update(dt) {
    if(this.history&&!this._processingHistory)this.history.drainDirect((e,r)=>this._applyHistory(e,r),this.keys,this.touch,analogPad(this.pad));
    const raw=this._processingHistory?this.history?.raw:null;
    const s = this.state, k = raw?.keys??this.keys;
    const sens = this.settings?.steerSensitivity ?? 1;
    const full = k.has('ShiftLeft') || k.has('ShiftRight');
    const thrHeld = k.has('KeyW') || k.has('ArrowUp'), brkHeld = k.has('KeyS') || k.has('ArrowDown');
    // 键盘踏板：向目标行程靠拢（见 KB_PEDAL 的说明）
    const tgtT = thrHeld ? (full ? 1 : KB_PEDAL.throttle) : 0, tgtB = brkHeld ? (full ? 1 : this.kbBrake) : 0;
    const step = KB_PEDAL.rise * dt;
    this._kbT = tgtT > this._kbT ? Math.min(tgtT, this._kbT + step) : tgtT;
    this._kbB = tgtB > this._kbB ? Math.min(tgtB, this._kbB + step * (full ? 3 : 1)) : tgtB;
    const left = k.has('KeyA') || k.has('ArrowLeft'), right = k.has('KeyD') || k.has('ArrowRight');

    // 键盘转向：按住积分，速率受灵敏度影响；松开回中
    const rate = 1.6 * sens, ret = 2.4;
    if (left && !right) this._steerRaw = Math.max(-1, this._steerRaw - rate * dt * (this._steerRaw > 0 ? 2 : 1));
    else if (right && !left) this._steerRaw = Math.min(1, this._steerRaw + rate * dt * (this._steerRaw < 0 ? 2 : 1));
    else { const d = ret * dt; this._steerRaw = Math.abs(this._steerRaw) <= d ? 0 : this._steerRaw - Math.sign(this._steerRaw) * d; }

    // 触屏方向盘：松手自动回中
    const T = raw?.touch??this.touch;
    if (!T.wheel && T.wheelAngle !== 0) {
      const d = 540 * dt; T.wheelAngle = Math.abs(T.wheelAngle) <= d ? 0 : T.wheelAngle - Math.sign(T.wheelAngle) * d;
    }
    const touchSteer = clamp(T.wheelAngle / this.maxWheelDeg * sens, -1, 1);
    if (this._wheelEl) this._wheelEl.style.setProperty('--rot', T.wheelAngle + 'deg');

    // 手柄：左摇杆是位置量（带一点指数曲线，中间更细腻），扳机是模拟量
    const P = raw?raw.pad:this.pad;
    const padSteer = P ? clamp(Math.sign(P.lx) * Math.pow(Math.abs(P.lx), 1.6) * sens, -1, 1) : 0;
    let target = Math.abs(touchSteer) > Math.abs(this._steerRaw) ? touchSteer : this._steerRaw;
    if (Math.abs(padSteer) > Math.abs(target)) target = padSteer;
    // 平滑
    s.steer += (target - s.steer) * Math.min(1, dt * 12);
    if (Math.abs(s.steer) < 1e-4) s.steer = 0;

    const tT = Math.max(this._kbT, T.throttle, P ? P.rt : 0), tB = Math.max(this._kbB, T.brake, P ? P.lt : 0);
    s.throttle += (tT - s.throttle) * Math.min(1, dt * 16);
    s.brake += (tB - s.brake) * Math.min(1, dt * 16);
    if (tT === 0 && s.throttle < 0.01) s.throttle = 0;
    if (tB === 0 && s.brake < 0.01) s.brake = 0;
    s.wheelDeg = T.wheelAngle || s.steer * this.maxWheelDeg;
    if(raw && !this.touch.wheel && !T.wheel && !this.history.waiting.length && !this.history.events.length)this.touch.wheelAngle=T.wheelAngle;
    this.pedalEls.throttle?.style.setProperty('--v', s.throttle.toFixed(3));
    this.pedalEls.brake?.style.setProperty('--v', s.brake.toFixed(3));
    return s;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    for (const [el, type, fn, opt] of this._domL || []) { try { el.removeEventListener(type, fn, opt); } catch (e) { /* ignore */ } }
    this._domL = []; this._wheelEl = null; this.pedalEls = {};
    this.history?.dispose();this.history=null;this.handlers = {}; this.canShift = null;   // canShift 是 Game 给的闭包，不清掉的话 Input 活着 Game 就活着
  }
}

// ---------------------------------------------------------------------------
// 手柄（Gamepad API，标准映射）：读第一个已连接手柄，返回归一化状态；无手柄返回 null
// 按钮索引：0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 10 L3, 11 R3, 12-15 十字键
export function readGamepad(dead = 0.15) {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  let pad = null;
  try { for (const p of navigator.getGamepads()) if (p && p.connected) { pad = p; break; } } catch (e) { return null; }
  if (!pad) return null;
  const ax = (i) => { const v = pad.axes[i] || 0; return Math.abs(v) < dead ? 0 : (v - Math.sign(v) * dead) / (1 - dead); };
  const bt = (i) => { const b = pad.buttons[i]; return b ? (typeof b === 'object' ? (b.pressed ? Math.max(0.5, b.value || 1) : (b.value || 0)) : b) : 0; };
  // 扳机取模拟量。以前和普通按钮共用 bt()：只要浏览器判定“按下”就至少给 0.5，轻扣扳机也是半脚刹车。
  // 有的手柄只报 pressed 不报 value，这种按 1 处理。
  const tr = (i) => { const b = pad.buttons[i]; if (!b) return 0; if (typeof b !== 'object') return +b || 0; const v = b.value || 0; return v > 0.03 ? Math.min(1, v) : (b.pressed ? 1 : 0); };
  return {
    id: pad.id, lx: ax(0), ly: ax(1), rx: ax(2), ry: ax(3),
    a: bt(0) > 0.5, b: bt(1) > 0.5, x: bt(2) > 0.5, y: bt(3) > 0.5, lb: bt(4) > 0.5, rb: bt(5) > 0.5,
    lt: tr(6), rt: tr(7), back: bt(8) > 0.5, start: bt(9) > 0.5, l3: bt(10) > 0.5, r3: bt(11) > 0.5,
    up: bt(12) > 0.5, down: bt(13) > 0.5, left: bt(14) > 0.5, right: bt(15) > 0.5,
  };
}

export function connectSteering(el,touch,limit,onTouch,listen=(node,name,fn)=>node.addEventListener(name,fn),history=null,allow=()=>true) {
    let id = null, lastAng = 0;
    const ang = (e) => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
    listen(el, 'pointerdown', (e) => {
      if (id !== null || !allow()) return; id = e.pointerId; try { el.setPointerCapture(id); } catch (err) { /* ignore */ } lastAng = ang(e);
      touch.wheel = true; onTouch(); history?.({type:'down'},e); e.preventDefault();
    });
    listen(el, 'pointermove', (e) => {
      if (e.pointerId !== id || !allow()) return;
      const a = ang(e); let d = a - lastAng;
      if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      lastAng = a;
      const delta=d*180/Math.PI;touch.wheelAngle = clamp(touch.wheelAngle + delta, -limit, limit);history?.({type:'move',delta},e);
    });
    const up = (e) => { if (e.pointerId !== id) return; id = null; touch.wheel = null; history?.({type:'up'},e); };
    listen(el, 'pointerup', up); listen(el, 'pointercancel', up);
    listen(el, 'lostpointercapture', up);
    return (() => { id = null; touch.wheel = null; });
}
