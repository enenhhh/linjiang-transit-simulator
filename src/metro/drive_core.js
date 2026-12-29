// 地铁驾驶会话（纯逻辑，无 three，node 可跑）：主控手柄级位 / 方向手柄 / 模式预选 / 出车检查 / 警惕装置 /
// 时刻表 / 站停对标 / 跳停 / 终点换端 / 评分。玩家列车由 MetroOps.addPlayerTrain 运行，本模块每帧写 train.ctrl 并调用 ops.update。
import { CONSIST } from './train.js';
import { ATO, CBTC, limitAt, curveV } from './signal.js';

const KMH = 1 / 3.6;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const MAIN = (dir) => (dir > 0 ? '+' : '-');

import { NOTCH_MIN, NOTCH_MAX, notchLabel, notchLever } from './notches.js';
export { NOTCH_MIN, NOTCH_MAX, notchLabel, notchLever };
export const MODES = ['CM', 'ATO', 'RM'];
export const MODE_LABEL = { CM: 'CM 人工驾驶', ATO: 'ATO 自动驾驶', RM: 'RM 限制人工', EUM: 'EUM 非限制' };
export const REV_LABEL = { 1: '向前', 0: '零位', [-1]: '向后' };
export const PERIODS = { peak: { label: '早高峰', hour: 8.0 }, offpeak: { label: '平峰', hour: 11.0 }, night: { label: '夜间', hour: 22.8 } };

// ---------------- 评分 ----------------
export const MPTS = {
  warn: 1, sbi: 3, ebOver: 8, ebMA: 15, ebDoors: 10, ebVig: 6, vigAlarm: 1, wrongDoor: 5, doorTraction: 3,
  skip: 10, late: 2, early: 3, comfort: 1, adjust: 1, backMove: 0, earlyDep: 2,
};
export class MetroScore {
  constructor(onMsg = null) {
    this.onMsg = onMsg; this.score = 100; this.bonus = 0; this.items = new Map(); this.cool = new Map(); this.time = 0;
    this.comfortSum = 0; this.comfortN = 0; this.comfortEvents = 0;
    this.stops = [];       // {stationId, name, err, adjust, dev, onTime, skipped}
    this.counts = { warn: 0, sbi: 0, eb: 0, ebDriver: 0, wrongDoor: 0, doorTraction: 0, vigAlarm: 0, overrun: 0, skip: 0 };
  }
  tick(dt) { this.time += dt; for (const [k, v] of this.cool) { if (v - dt <= 0) this.cool.delete(k); else this.cool.set(k, v - dt); } }
  penalize(key, text, pts, cooldown = 3) {
    if (this.cool.has(key)) return false;
    this.cool.set(key, cooldown);
    this.score = Math.max(0, this.score - pts);
    const v = this.items.get(text) || { text, pts: 0, count: 0 }; v.pts -= pts; v.count++; this.items.set(text, v);
    this.onMsg && this.onMsg(text, -pts);
    return true;
  }
  note(text) { const v = this.items.get(text) || { text, pts: 0, count: 0 }; v.count++; this.items.set(text, v); this.onMsg && this.onMsg(text, 0); }
  reward(text, pts) { this.score = Math.min(130, this.score + pts); this.bonus += pts; this.onMsg && this.onMsg(text, pts); }
  comfortSample(dt, a, j) { this.comfortSum += Math.max(0, 100 - 45 * Math.max(0, Math.abs(a) - 0.8) - 35 * Math.max(0, Math.abs(j) - 0.6)) * dt; this.comfortN += dt; }
  comfortScore() { return this.comfortN ? this.comfortSum / this.comfortN : 100; }
  precision() { const s = this.stops.filter(x => !x.skipped && x.err != null); return s.length ? s.reduce((a, x) => a + Math.max(0, 100 - Math.abs(x.err) * 100 - x.adjust * 8), 0) / s.length : 100; }
  onTimeRate() { const s = this.stops.filter(x => x.dev != null); return s.length ? s.filter(x => x.onTime).length / s.length : 1; }
  final() {
    const sc = clamp(this.score * 0.55 + this.comfortScore() * 0.15 + this.onTimeRate() * 100 * 0.15 + this.precision() * 0.15, 0, 100);
    return { score: sc, grade: sc >= 95 ? 'S' : sc >= 85 ? 'A' : sc >= 70 ? 'B' : sc >= 55 ? 'C' : 'D', comfort: this.comfortScore(), onTimeRate: this.onTimeRate(), precision: this.precision(), violations: [...this.items.values()], counts: { ...this.counts }, base: this.score };
  }
}

// ---------------- 会话 ----------------
const DEF = { lineId: 1, dir: 1, startStationId: null, mode: 'CM', vigilance: true, assist: true, stopAssist: true, prepTime: 120, vigT: 30, vigGrace: 5 };

export class DriveSession {
  /** cfg: {lineId, dir, startStationId, mode:'CM'|'ATO'|'RM', atoEfficiency:0|1|2|3|4|5, vigilance, assist, stopAssist, prepTime} */
  constructor(ops, cfg = {}) {
    this.ops = ops; this.cfg = { ...DEF, ...cfg }; this.M = ops.M;
    const prevEv = ops.onEvent; ops.onEvent = (type, e) => { if (prevEv) prevEv(type, e); this._onOps(type, e); };
    this.LL = ops.layout.lines.get(this.cfg.lineId);
    this.line = this.M.lines.find(l => l.id === this.cfg.lineId);
    this.train = ops.addPlayerTrain({ lineId: this.cfg.lineId, dir: this.cfg.dir, startStationId: this.cfg.startStationId ?? undefined, express:this.cfg.express, atoEfficiency:this.cfg.atoEfficiency, mode: 'CM' });
    const t = this.train;
    this.notch = -7; this.reverser = 0; this.preMode = MODES.includes(this.cfg.mode) ? this.cfg.mode : 'CM';
    this.ebLatched = false; this.vig = { t: 0, alarm: false, alarmT: 0, eb: false };
    this.score = new MetroScore((text, pts) => this._emit('score', { text, pts }));
    this.listeners = []; this.msgs = [];           // 报警信息栏：[{key, text, level:'alarm'|'warn'|'info', t}]
    this.af = 0; this.jf = 0; this._aPrev = 0; this._jHi = 0; this._aHi = 0; this._edges = { warn: false, sbi: false };
    this.shadow = new ATO();
    this.phase = 'prep'; this.trip = 0; this.distance0 = t.dyn.distance; this.e0 = { ...t.dyn.kWh }; this.boarded = 0; this.alighted = 0; this._load = t.load;
    this.maxV = 0; this.t0 = ops.time; this.tripStart = ops.time;
    this.prep = { rev: false, mode: false, atp: 0, info: 0, done: false };
    this.trainNo = `${String(this.cfg.lineId).padStart(2, '0')}${String(1 + (this.cfg.dir > 0 ? 0 : 1) + 2 * ((t.id * 7) % 40)).padStart(3, '0')}`;
    this._buildTimetable(ops.time + this.cfg.prepTime);
    this.stop = null;          // 当前停站/进站信息
    this._approach = { idx: -1, adjust: 0, stops: 0, wasMoving: false };
    this._dwell = { idx: -1, tryTraction: false };
    this.turnbackPending = false; this.ended = false;
    this.horn = false;
  }
  on(fn) { this.listeners.push(fn); }
  _emit(type, e = {}) { for (const f of this.listeners) try { f(type, e); } catch (err) { console.warn(err); } }
  msg(key, text, level = 'info', ttl = 4) { const m = this.msgs.find(x => x.key === key); if (m) { m.text = text; m.level = level; m.ttl = ttl; } else this.msgs.push({ key, text, level, ttl }); }
  clearMsg(key) { this.msgs = this.msgs.filter(m => m.key !== key); }
  get mode() { return this.train.mode; }
  openKey() { return `${this.trip}:${this.train.stopIdx}`; }
  get stationName() { const id = this.train.stationId; return id != null ? this.M.stations[id].name : null; }

  // ---------------- 时刻表 ----------------
  // 参考运行（ops.ref：单列 ATO 无干扰、每站 30 s）+ 4 % 运行裕量 + 每区间 5 s；站停：普通站 30 s、换乘/枢纽站 40 s
  _buildTimetable(dep0) {
    const t = this.train, R = (t.express?t.ln.fastRef:t.ln.ref)[t.dir], rs = R.path.stops, arr = R.stopArr;
    const refIdx = (sid) => rs.findIndex(s => s.stationId === sid);
    dep0 = Math.ceil(dep0 / 15) * 15;
    const rows = [], stops = t.path.stops;
    let prevDep = dep0, prevK = refIdx(stops[t.stopIdx].stationId);
    for (let i = t.stopIdx; i < stops.length; i++) {
      const st = stops[i], S = this.M.stations[st.stationId], k = refIdx(st.stationId);
      const row = { idx: i, stationId: st.stationId, name: S.name, planArr: null, planDep: null, actArr: null, actDep: null, err: null, adjust: 0, skipped: false, terminal: st.terminal, doorSide: st.doorSide, dwell: 0 };
      if (i === t.stopIdx) { row.planDep = dep0; }
      else {
        const refDep = prevK > 0 ? (arr[prevK] ?? 0) + 30 : 0;
        let run = arr[k] != null && arr[k] > refDep ? arr[k] - refDep : Math.abs(st.d - stops[i - 1].d) / 14 + 25;
        if (i === t.stopIdx + 1 && t.path.meta.depTrack !== MAIN(t.dir)) run += 12;   // 经渡线出站
        row.planArr = prevDep + Math.round(run * 1.04 + 5);
        row.dwellPlan = st.terminal ? 0 : (S.lines.length > 1 || this.ops.stationWeight(st.stationId) > 1.25 ? 34 : 28);
        row.planDep = st.terminal ? null : row.planArr + row.dwellPlan;
        prevDep = row.planDep ?? row.planArr;
      }
      prevK = k; rows.push(row);
    }
    this.timetable = rows;
    return rows;
  }
  rowOf(stopIdx) { return this.timetable.find(r => r.idx === stopIdx) || null; }
  get curRow() { return this.rowOf(this.train.stopIdx); }
  /** 时刻表偏差（s，+ 晚点 / − 早点）：站停中按计划发车、运行中按下一站计划到达预估 */
  scheduleDev() {
    const t = this.train, r = this.curRow; if (!r) return 0;
    if (t.state !== 'run') return r.planDep != null ? Math.max(0, this.ops.time - r.planDep) : (r.actArr != null && r.planArr != null ? r.actArr - r.planArr : 0);
    if (r.planArr == null) return 0;
    const ref = (t.express?t.ln.fastRef:t.ln.ref)[t.dir], st = t.path.stops[t.stopIdx];
    // 预计到达 = 现在 + 参考剩余运行时分（按距离比例）
    const prev = this.rowOf(t.stopIdx - 1), D = Math.max(0, st.d - t.d), seg = prev ? Math.max(1, st.d - t.path.stops[t.stopIdx - 1].d) : D || 1;
    const runPlan = prev && prev.planDep != null ? r.planArr - prev.planDep : 0;
    return Math.round(this.ops.time + runPlan * D / seg * 0.96 - r.planArr);
    void ref;
  }

  // ---------------- 司机操作 ----------------
  _touch() { this.vig.t = 0; if (this.vig.alarm && !this.vig.eb) { this.vig.alarm = false; this.clearMsg('vig'); } }
  setNotch(n) {
    n = clamp(Math.round(n), NOTCH_MIN, NOTCH_MAX);
    if (n === this.notch) return;
    const t = this.train;
    if (t.mode === 'ATO' && t.state === 'run' && n !== 0) { t.ctrl.mode = 'CM'; this.preMode = 'CM'; this.msg('ato', '主控手柄离开零位：ATO 退出，转 CM', 'warn', 4); this._emit('modeChange', { to: 'CM', why: 'lever' }); }
    this.notch = n; this._touch(); this._emit('notch', { n });
  }
  notchUp() { this.setNotch(this.notch + 1); }
  notchDown() { this.setNotch(this.notch - 1); }
  reverserStep(dirn = 1) {
    const t = this.train;
    if (Math.abs(t.v) > 0.05) { this.msg('rev', '列车未停稳，不能操作方向手柄', 'warn', 2.5); return false; }
    const nv = clamp(this.reverser + dirn, -1, 1);
    if (nv === this.reverser) return false;
    this.reverser = nv; this._touch(); this._emit('reverser', { v: nv });
    return true;
  }
  reverserCycle() { const order = [0, 1, 0, -1], i = ((this._revI ?? (this.reverser === 1 ? 1 : this.reverser === -1 ? 3 : 0)) + 1) % 4; const ok = this.reverserSet(order[i]); if (ok) this._revI = i; return ok; }
  reverserSet(v) { const t = this.train; if (Math.abs(t.v) > 0.05) { this.msg('rev', '列车未停稳，不能操作方向手柄', 'warn', 2.5); return false; } if (v === this.reverser) return false; this.reverser = v; this._revI = v === 1 ? 1 : v === -1 ? 3 : 0; this._touch(); this._emit('reverser', { v }); return true; }
  selectMode(m) {
    const i = MODES.indexOf(this.preMode);
    this.preMode = m && MODES.includes(m) ? m : MODES[(i + 1) % MODES.length];
    this._touch(); this._emit('preMode', { mode: this.preMode });
    if (this.prep.done) this._applyMode();
    return this.preMode;
  }
  _applyMode() {
    const t = this.train, m = this.preMode;
    if (m === t.mode) return true;
    if (m === 'ATO' && t.state === 'run' && this.notch !== 0) { this.msg('mode', '预选 ATO：主控手柄回零位后生效', 'info', 4); return false; }
    if (m === 'RM' && Math.abs(t.v) > 0.05) { this.msg('mode', '预选 RM：需停车后转换', 'info', 4); return false; }
    t.ctrl.mode = m; this.clearMsg('mode');
    return true;
  }
  /** F：确认（出车检查确认模式 / 紧急制动缓解 / 警惕确认） */
  ack() {
    const t = this.train; this._touch();
    if (this.phase === 'prep' && !this.prep.done && this.reverser === 1 && !this.prep.mode) { this.prep.mode = true; this._emit('prep', { step: 'mode' }); return 'mode'; }
    if (t.eb) {
      if (Math.abs(t.v) > 0.01) { this.msg('ack', '紧急制动缓解：需列车停稳', 'warn', 3); return 'moving'; }
      if (this.ebLatched) { this.msg('ack', '请先复位紧急停车按钮（再按 Space）', 'warn', 3); return 'latched'; }
      if (this.notch > -7) { this.msg('ack', '缓解前请将主控手柄置于 B7 或 FB', 'warn', 3); return 'notch'; }
      this.vig.eb = false; this.vig.alarm = false; t.ctrl.ebReason = null; t.ctrl.ack = true; this.clearMsg('eb'); this.clearMsg('vig'); this.clearMsg('ack');
      this._emit('ack', {}); return 'release';
    }
    return null;
  }
  emergency() { this.ebLatched = !this.ebLatched; this._touch(); if (this.ebLatched) this.train.ctrl.ebReason = 'driver'; this._emit('mushroom', { on: this.ebLatched }); return this.ebLatched; }
  vigilance() { this._touch(); }
  doorOpen(side) {
    const t = this.train; this._touch();
    if (!this.prep.done) { this.msg('door', 'ATP 未完成出车检查，车门未使能', 'warn', 3); return false; }
    if (t.state === 'run' && t.v > 0.05) { this.msg('door', '列车运行中，车门未使能', 'warn', 3); t.ctrl.doorOpen = side; return false; }
    t.ctrl.doorOpen = side; return true;
  }
  doorClose() { const t = this.train; this._touch(); t.ctrl.doorClose = true; return true; }
  atoStart() {
    const t = this.train; this._touch();
    if (t.mode !== 'ATO') { this.msg('ato', '非 ATO 模式：ATO 发车按钮无效', 'info', 3); return false; }
    if (!this.prep.done) { this.msg('ato', '出车检查未完成', 'warn', 3); return false; }
    if (!t.doors.closedLocked) { this.msg('ato', '车门未关闭锁紧，不能发车', 'warn', 3); return false; }
    if (this.notch !== 0) { this.msg('ato', 'ATO 发车：主控手柄须在零位', 'warn', 3); return false; }
    if (this.reverser !== 1) { this.msg('ato', 'ATO 发车：方向手柄须置“向前”', 'warn', 3); return false; }
    if (t.state === 'run'||t.eb||t.sbi) return false;
    t.ctrl.atoStart = true; return true;
  }
  /** 终点站换端：条件满足返回 true（调用方淡出后调用 completeTurnback） */
  requestTurnback() {
    const t = this.train, st = t.path.stops[t.stopIdx];
    if (!st || !st.terminal || t.state === 'run') { this.msg('tb', '只能在终点站停车后换端', 'warn', 3); return false; }
    if (Math.abs(t.v) > 0.01) return false;
    if (!t.doors.closedLocked) { this.msg('tb', '换端前请关闭车门', 'warn', 3); return false; }
    if (t.alightLeft > 0.5) { this.msg('tb', '清客未完成：请开门清客后再换端', 'warn', 3); return false; }
    this.turnbackPending = true; return true;
  }
  completeTurnback() {
    if (!this.turnbackPending) return false;
    this.turnbackPending = false;
    const t = this.train; t.ctrl.turnback = true;
    this.reverser = 0; this._revI = 0; this.notch = -7;
    this.prep = { rev: false, mode: true, atp: 0, info: 0, done: false, turnback: true };
    this.phase = 'prep';
    return true;
  }
  endRun() { this.ended = true; this.phase = 'ended'; return this.summary(); }

  // ---------------- 每帧 ----------------
  /** env: {timeOfDay, wet, focus} */
  update(dt, env = {}) {
    const t = this.train, c = t.ctrl, ops = this.ops;
    dt = Math.min(dt, 0.25);
    this.score.tick(dt);
    for (const m of this.msgs) m.ttl -= dt;
    this.msgs = this.msgs.filter(m => m.ttl > 0 || m.level === 'alarm' && m.sticky);
    this._prepUpdate(dt);
    this._vigUpdate(dt);
    if (this.prep.done && this.preMode !== t.mode && !t.ctrl.mode) this._applyMode();
    // ---- 手柄 → 列车指令 ----
    let lever = notchLever(this.notch);
    const fast = this.notch <= -8;
    let reverse = false;
    if (lever > 0) {
      if (!this.prep.done) { lever = 0; this.msg('trac', this.prep.turnback ? '换端后出车检查未完成：牵引封锁' : '出车检查未完成：牵引封锁', 'warn', 1.5); }
      else if (this.reverser === 0) { lever = 0; this.msg('trac', '方向手柄在零位：牵引无效', 'warn', 1.5); }
      else if (this.reverser < 0) {
        const D = t.dmi;
        if (t.state === 'run' && D && D.backAllowed) reverse = true;
        else { lever = 0; this.msg('trac', t.state === 'run' && t.stopErr != null && t.stopErr > CBTC.backMax ? `越过停车点 ${t.stopErr.toFixed(1)} m，超出退行允许距离：禁止退行` : '当前不允许退行', 'warn', 2); }
      }
      if (lever > 0 && !t.doors.closedLocked) {
        if (!this._dwell.tryTraction) { this._dwell.tryTraction = true; this.score.counts.doorTraction++; this.score.penalize('doorTr', '车门未关好时推牵引（牵引封锁）', MPTS.doorTraction, 10); }
        lever = 0; this.msg('trac', '车门未关闭锁紧：牵引封锁', 'alarm', 2);
      }
    }
    if (this.reverser < 0 && t.v > 0.05 && lever > 0) lever = 0;
    c.lever = lever; c.fastBrake = fast; c.reverse = reverse;
    c.emergency = this.ebLatched || this.vig.eb;
    if (this.vig.eb) c.ebReason = 'vigilance';
    // ---- 运营仿真 ----
    const pDoors = t.doors.closedLocked, pState = t.state, pStop = t.stopIdx;
    ops.update(dt, { clockOwner:env.clockOwner, timeOfDay: env.timeOfDay, focus: env.focus || this._focus(), wet: env.wet });
    if (c.mode && c.mode === t.mode) c.mode = null;
    // ---- 采样 ----
    this.maxV = Math.max(this.maxV, t.v);
    const aRaw = t.eb ? this.af : t.dyn.a;
    const k = 1 - Math.exp(-dt / 0.3), af = this.af + (aRaw - this.af) * k;
    const jRaw = (af - this.af) / Math.max(1e-3, dt); this.jf += (jRaw - this.jf) * (1 - Math.exp(-dt / 0.15)); this.af = af;
    if (Math.abs(t.v) > 0.05 || Math.abs(this.af) > 0.05) this.score.comfortSample(dt, this.af, this.jf);
    if (!t.eb && t.load > 5 && (t.mode !== 'ATO')) {
      this._jHi = Math.abs(this.jf) > 1.0 ? this._jHi + dt : 0;
      this._aHi = this.af < -1.1 ? this._aHi + dt : 0;
      if (this._jHi > 0.25 || this._aHi > 0.3) { if (this.score.penalize('comfort', this._aHi > 0.3 ? '制动过猛，乘客不适（减速度 > 1.1 m/s²）' : '列车冲动，乘客不适（冲击率 > 1.0 m/s³）', MPTS.comfort, 5)) this.score.comfortEvents++; this._jHi = this._aHi = 0; }
    }
    const atp = t.atp || {};
    if (atp.warn && !this._edges.warn && t.mode !== 'ATO') { this.score.counts.warn++; this.score.penalize('warn', 'ATP 超速报警', MPTS.warn, 4); }
    if (t.sbi && !this._edges.sbi && t.mode !== 'ATO') { this.score.counts.sbi++; this.score.penalize('sbi', 'ATP 常用制动干预（超速）', MPTS.sbi, 4); }
    this._edges.warn = !!atp.warn; this._edges.sbi = !!t.sbi;
    if (atp.warn) this.msg('overspeed', `超速报警：允许速度 ${Math.round(atp.vPerm * 3.6)} km/h`, 'alarm', 0.6);
    if (t.sbi) this.msg('sbi', 'ATP 常用制动干预', 'alarm', 0.6);
    if (t.eb) this.msg('eb', `紧急制动：${EB_TEXT[t.ebReason] || t.ebReason || ''}${Math.abs(t.v) < 0.01 ? '（停车后：解锁按钮→手柄置 B7→按 F 缓解）' : ''}`, 'alarm', 0.6);
    if (!t.doors.closedLocked && t.state === 'run') this.msg('doors', '车门未关好', 'alarm', 0.6);
    // 载客变化
    this.boarded=t.boardedTotal||0; this.alighted=t.alightedTotal||0;
    // 站停 / 进站
    if (t.stopIdx !== pStop || t.state !== pState) { this._dwell.tryTraction = false; }
    if (t.doors.closedLocked && !pDoors) this._emit('doorsLocked', {});
    this._stationTrack(dt);
    // 推荐速度（CM 驾驶参考）
    this.advice = null;
    if (t.state === 'run' && t.atp && t.prof) {
      const st = t.path.stops[t.stopIdx];
      try { this.shadow.control({ d: t.d, v: Math.max(0, t.v), prof: t.prof, atp: t.atp, stopD: st ? st.d : null, maD: t.ma, dyn: t.dyn, grade: ops._grade(t) }); this.advice = this.shadow.vRef; } catch (e) { this.advice = null; }
    }
    this.dmi = this._dmi();
  }
  _focus() { const p = this.train.path.pointAt(this.train.d); return { x: p.x, z: p.z }; }

  _prepUpdate(dt) {
    const P = this.prep; if (P.done) return;
    P.rev = this.reverser === 1;
    if (!P.rev) { P.atp = 0; P.info = 0; return; }
    if (!P.mode) return;
    if (P.atp < 1) { P.atp = Math.min(1, P.atp + dt / (P.turnback ? 2.5 : 4)); if (P.atp >= 1) this._emit('prep', { step: 'atp' }); return; }
    if (P.info < 1) { P.info = Math.min(1, P.info + dt / 1.5); if (P.info >= 1) { P.done = true; this.phase = 'service'; this._applyMode(); this._emit('prep', { step: 'done' }); } }
  }
  _vigUpdate(dt) {
    const t = this.train, V = this.vig;
    if (!this.cfg.vigilance || t.mode === 'ATO' || Math.abs(t.v) < 0.5) { if (!V.eb) { V.t = 0; if (V.alarm) { V.alarm = false; this.clearMsg('vig'); } } return; }
    V.t += dt;
    if (!V.alarm && V.t > this.cfg.vigT) { V.alarm = true; V.alarmT = 0; this.score.counts.vigAlarm++; this.score.penalize('vigA', '警惕报警（长时间无操作）', MPTS.vigAlarm, 10); this._emit('vigAlarm', {}); }
    if (V.alarm && !V.eb) {
      V.alarmT += dt;
      this.msg('vig', `警惕报警：${Math.max(0, this.cfg.vigGrace - V.alarmT).toFixed(0)} s 内按 Shift 确认`, 'alarm', 0.5);
      if (V.alarmT > this.cfg.vigGrace) { V.eb = true; this.train.ctrl.ebReason = 'vigilance'; this.score.penalize('vigEB', '警惕失效：紧急制动', MPTS.ebVig, 10); }
    }
  }

  // ---------------- 进站 / 站停 ----------------
  _stationTrack(dt) {
    const t = this.train, st = t.path.stops[t.stopIdx], A = this._approach;
    if (!st) { this.stop = null; return; }
    const row = this.rowOf(t.stopIdx);
    const D = st.d - t.d;
    if (t.state === 'run') {
      if (A.idx !== t.stopIdx) { A.idx = t.stopIdx; A.adjust = 0; A.stops = 0; A.wasMoving = true; }
      // 进站段（±60 m）内停车但未进入停车窗：计一次对标
      if (Math.abs(D) < 60) {
        const moving = Math.abs(t.v) > 0.02;
        if (!moving && A.wasMoving && Math.abs(D) > CBTC.window) { A.stops++; if (A.stops > 0) { A.adjust++; } }
        A.wasMoving = moving;
        if (!moving && Math.abs(D) > CBTC.window) {
          const err = -D;
          if (err < 0) this.msg('stop', `欠标 ${(-err).toFixed(2)} m：P1 低速向前对标`, 'info', 0.5);
          else if (err <= CBTC.backMax) this.msg('stop', `过标 ${err.toFixed(2)} m：方向手柄置“向后”，低速退行对标（≤5 km/h）`, 'warn', 0.5);
          else this.msg('stop', `过标 ${err.toFixed(1)} m，超出退行限制：本站跳停，缓解制动继续运行`, 'alarm', 0.5);
        }
      }
      this.stop = { kind: 'approach', stationId: st.stationId, name: this.M.stations[st.stationId].name, D, err: -D, terminal: st.terminal, doorSide: st.doorSide, row };
    } else {
      const S = this.M.stations[st.stationId];
      this.stop = { kind: 'dwell', stationId: st.stationId, name: S.name, D, err: t.d - st.d, terminal: st.terminal, doorSide: st.doorSide, row,
        alight: Math.round(t.alightLeft), board: Math.round(t.boardLeft), waiting: Math.round(this.ops.waiting[st.stationId][t.lineId][t.dir] || 0),
        dwellLeft: Math.max(0, (t.dwellTarget || 0) - t.tState), depIn: row && row.planDep != null ? row.planDep - this.ops.time : null };
      if (row) row.dwell = t.tState;
    }
  }
  _onOps(type, e) {
    const t = this.train; if (!t || e.train !== t.id) return;
    const row = this.rowOf(t.stopIdx);
    if (type === 'arrive') {
      if (row) {
        row.actArr = this.ops.time; row.err = e.err; row.adjust = this._approach.idx === t.stopIdx ? this._approach.adjust : 0;
        const dev = row.planArr != null ? row.actArr - row.planArr : null;
        const onTime = dev == null || Math.abs(dev) <= 30;
        this.score.stops.push({ stationId: row.stationId, name: row.name, err: e.err, adjust: row.adjust, dev, onTime, skipped: false });
        if (dev != null && !onTime) this.score.penalize('tt' + row.idx, dev > 0 ? `晚点 ${Math.round(dev)} s（${row.name}）` : `早点 ${Math.round(-dev)} s（${row.name}）`, dev > 0 ? MPTS.late : MPTS.early, 0);
        if (Math.abs(e.err) <= 0.15 && row.adjust === 0) this.score.reward(`精确对标 ${e.err >= 0 ? '+' : ''}${e.err.toFixed(2)} m`, 1);
        if (row.adjust > 0) this.score.penalize('adj' + row.idx, `二次对标 ×${row.adjust}`, MPTS.adjust * Math.min(3, row.adjust), 0);
      }
      this.clearMsg('stop');
      this._emit('arrive', { row, err: e.err, terminal: e.terminal });
      if (e.terminal) { this.phase = 'terminal'; this._emit('terminal', { row }); }
    } else if (type === 'depart') {
      const r = this.rowOf(t.stopIdx - 1);
      if (r) { r.actDep = this.ops.time; if (r.planDep != null && r.actDep < r.planDep - 10 && !r.terminal) this.score.penalize('ed' + r.idx, `早发车 ${Math.round(r.planDep - r.actDep)} s（${r.name}）`, MPTS.earlyDep, 0); }
      this._emit('depart', { row: r });
    } else if (type === 'skip') {
      const r = this.timetable.find(x => x.stationId === e.station && x.actArr == null && !x.skipped);
      if (r) { r.skipped = true; this.score.stops.push({ stationId: r.stationId, name: r.name, err: null, adjust: 0, dev: null, onTime: false, skipped: true }); }
      this.score.counts.skip++; this.score.penalize('skip' + (r ? r.idx : ''), `跳停（${this.M.stations[e.station].name}）`, MPTS.skip, 0);
      this._emit('skip', { row: r, station: e.station });
    } else if (type === 'doorReject') {
      if (e.reason === 'side') { this.score.counts.wrongDoor++; this.score.penalize('wd', '开错侧车门（门使能拒绝）', MPTS.wrongDoor, 3); this.msg('door', '非站台侧车门未使能：开门被拒绝', 'alarm', 3); }
      else if (e.reason === 'window') this.msg('door', '未停在停车窗内（±0.5 m）：车门未使能', 'warn', 3);
      else this.msg('door', '列车未停稳：车门未使能', 'warn', 3);
      this._emit('doorReject', e);
    } else if (type === 'atpEB') {
      this.score.counts.eb++;
      if (e.reason === 'overspeed') this.score.penalize('ebO', 'ATP 超速紧急制动', MPTS.ebOver, 3);
      else if (e.reason === 'ma') { this.score.counts.overrun++; this.score.penalize('ebM', '冒进：越过移动授权终点，紧急制动', MPTS.ebMA, 3); }
      else if (e.reason === 'doors') this.score.penalize('ebD', '行车中车门打开，紧急制动', MPTS.ebDoors, 3);
      else if (e.reason === 'driver') { this.score.counts.ebDriver++; this.score.note('司机紧急停车'); }
      this._emit('eb', e);
    } else if (type === 'doorsOpen' || type === 'doorsClose') { if (type === 'doorsOpen') this.openedAt = this.openKey(); this._emit(type, e); }
    else if (type === 'turnback') {
      this.trip++; this.tripStart = this.ops.time;
      this._buildTimetable(this.ops.time + Math.max(60, this.cfg.prepTime * 0.75));
      this._emit('turnback', e);
    } else if (type === 'modeChange') this._emit('modeChange', e);
  }

  // ---------------- DMI 数据 ----------------
  _dmi() {
    const t = this.train, D = t.dmi || {}, st = this.stop;
    const tod = this.ops.hour;
    const doorSt = (s) => t.doors.side[s].state;
    return {
      ...D, line: this.cfg.lineId, color: this.line.color, trainNo: this.trainNo, notch: this.notch, notchLabel: notchLabel(this.notch), reverser: this.reverser, preMode: this.preMode,
      clock: tod, dev: this.scheduleDev(), accel: this.af, jerk: this.jf, advice: this.advice != null ? this.advice * 3.6 : null,
      doorL: doorSt('left'), doorR: doorSt('right'), closedLocked: t.doors.closedLocked, buzzer: t.doors.buzzer,
      atoReady: t.mode === 'ATO' && t.state !== 'run' && t.doors.closedLocked && this.prep.done && this.notch===0 && this.reverser===1 && !t.eb && !t.sbi,
      prepDone: this.prep.done, vigAlarm: this.vig.alarm, ebLatched: this.ebLatched, stop: st, msgs: this.msgs.slice().sort((a, b) => LV[b.level] - LV[a.level]),
      vmaxLine: t.ln.spec.vmax * 3.6, inTunnel: t.path.pointAt(t.d).y < -5,
    };
  }

  // ---------------- 推荐速度曲线 / 防护曲线（HUD 曲线图） ----------------
  /** 从车头起前方 L m：[{x, ceil, perm, ato}]（km/h） */
  curve(L = 1500, n = 90) {
    const t = this.train, prof = t.prof; if (!prof) return [];
    const st = t.path.stops[t.stopIdx], stopD = st ? st.d : null, ma = t.ma;
    const p=t.ato?.p, grade=this.ops._grade?.(t)||0, aE=Math.max(.6,CBTC.aGuaranteed+9.81*Math.min(0,grade)), aB=p?.aBrake??.7, margin=p?.cruiseMargin??4*KMH, out=[];
    const guard=Math.min(p?.guardBrake??aB,Math.max(.54,aE-.06)), td=CBTC.tDelay+CBTC.tWarn+.35;
    for (let i = 0; i <= n; i++) {
      const x = t.d + L * i / n; if (x > t.path.length) break;
      const ceil = limitAt(prof, x);
      let perm = ceil, ato = Math.max(5 * KMH, ceil - margin);
      for (const T of prof.targets) { if (T.d <= x) continue; if (T.d - x > 3000) break; perm = Math.min(perm, curveV(T.d-x-Math.max(0,t.v)*CBTC.tWarn,T.v,aE,CBTC.tDelay)); ato = Math.min(ato, curveV(T.d-x,Math.max(0,T.v-margin),guard,td)); }
      if (ma != null && ma > x) perm = Math.min(perm, curveV(ma-x-Math.max(0,t.v)*CBTC.tWarn,0,aE,CBTC.tDelay)); else if (ma != null) perm = 0;
      if(stopD!=null&&stopD>=x-.5){
        const d=Math.max(0,stopD-x-.025), ease=p?.easeMetres??8, u=Math.min(1,d/ease);
        ato=Math.min(ato,Math.sqrt(2*aB*(d-.56*ease*(u-.5*u*u))));
      }
      if(ma!=null)ato=Math.min(ato,Math.max(0,curveV(Math.max(0,ma-3-x),0,guard,td)-.45));
      if(!i&&Number.isFinite(t.atp?.vPerm))perm=t.atp.vPerm;
      if(!i&&t.mode==='ATO'&&t.state==='run'&&Number.isFinite(t.ato?.vRef))ato=t.ato.vRef;
      ato=Math.max(0,Math.min(ato,perm));
      out.push({ x: x - t.d, ceil: ceil * 3.6, perm: perm * 3.6, ato: ato * 3.6 });
    }
    return out;
  }

  // ---------------- 总结 ----------------
  summary() {
    const t = this.train, f = this.score.final(), e = t.dyn.kWh;
    const kwh = { traction: e.traction - this.e0.traction, regen: e.regen - this.e0.regen, aux: e.aux - this.e0.aux }; kwh.net = kwh.traction - kwh.regen + kwh.aux;
    const dist = Math.abs(t.dyn.distance - this.distance0);
    return { ...f, line: this.line.name, color: this.line.color, trainNo: this.trainNo, duration: this.ops.time - this.t0, distance: dist, maxSpeed: this.maxV * 3.6, energy: kwh, kwhPerKm: dist > 100 ? kwh.net / (dist / 1000) : 0,
      boarded: Math.round(this.boarded), alighted: Math.round(this.alighted), stops: this.score.stops.slice(), timetable: this.timetable.map(r => ({ ...r })), trips: this.trip + 1 };
  }
}
const LV = { alarm: 3, warn: 2, info: 1 };
export const EB_TEXT = { overspeed: 'ATP 超速', ma: '越过移动授权（冒进）', doors: '行车中车门打开', driver: '司机紧急停车', vigilance: '警惕失效' };
void CONSIST;
