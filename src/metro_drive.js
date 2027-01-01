import { trackSound, doorSound } from './metro/sound.js';
// 地铁驾驶模式：玩家驾驶 B 型 6 辆编组列车（CM 人工驾驶 + ATP 防护，可切 ATO / RM），AI 列车按移动闭塞正常运营。
// 结构与 Game / ExploreGame 一致：constructor(opts) 自建 scene/camera/World；frame()（setAnimationLoop）；resize()；applyRenderSettings()；dispose()。
import * as THREE from 'three';
import { pacedLoop } from './frame_pacing.js';
import { FrameBuildBudget } from './frame_build_budget.js';
import { World, renderWorld } from './world.js';
import { SignalSystem } from './signals.js';
import { Traffic } from './traffic.js';
import { Announcer } from './audio.js';
import { useTouchUI, METRO_DEFAULTS, METRO_ATO_LABELS } from './settings.js';
import { MetroOps } from './metro/ops.js';
import { activeMetroNotice } from './metro/passenger_info.js';
import { metroDriveCap } from './metro/headway.js';
import { MetroView } from './metro/render.js';
import { getMetroLayout } from './metro/layout.js';
import { trainGeos } from './metro/render_train.js';
import { CONSIST } from './metro/train.js';
import { DriveSession, PERIODS, MODE_LABEL, EB_TEXT } from './metro/drive_core.js';
import { DriveHUD } from './metro/drive_hud.js';
import { DriveInput, KEYMAP, driveKey } from './metro/drive_input.js';
import { MetroAudio, MetroAnn } from './metro/drive_audio.js';
import { metroGuide, pendingSight, updateSight } from './metro/destination_pa.js';
import { drawCabScreens } from './metro/drive_dmi.js';

import { startQuality, applyGfx, autoQualityStep, resizeScene } from './gfx.js';
const CAMS = ['cab', 'platform', 'chase', 'free'];
const CAM_LABEL = { cab: '司机室', platform: '站台', chase: '车外', free: '自由' };
const TL = CONSIST.length;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class MetroDriveGame {
  /** opts: {renderer, container, ui, settings, city, audio, config, onExit, onRestart} */
  constructor(opts, staged = false) {
    Object.assign(this, opts);
    if (!staged) {
      for (const _ of this.prepare()) { /* 兼容同步调用 */ }
      this.begin();
    }
  }

  *prepare() {
    const S = this.settings, city = this.city, cfg = this.config = { ...METRO_DEFAULTS, ...(this.config || {}) };
    this.line = city.metro.lines.find(l => l.id === cfg.lineId) || city.metro.lines[0];
    this.weather = cfg.weather || 'clear';
    this.tod = PERIODS[cfg.period]?.hour ?? 8;
    // ---------- 渲染 ----------
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.08, 2000);
    this.quality = startQuality(S);
    this.world = new World(this.scene, city, this.quality, true);
    yield* this.world.buildSteps();
    yield [55, '正在准备运营线路与列车…'];
    this.applyRenderSettings();
    // ---------- 运营 ----------
    this.LA = getMetroLayout(city);
    // 列车上限和设置页用同一个函数（B03 / S15）：全网调度和上限一致，避免新线开通挤占既有线配车
    const maxTrains = metroDriveCap(cfg.period);
    this.ops = new MetroOps(city, { layout: this.LA, timeOfDay: this.tod, maxTrains });
    this.session = new DriveSession(this.ops, { lineId: this.line.id, dir: cfg.dir, startStationId: cfg.startStationId, express:cfg.express, mode: cfg.mode, atoEfficiency: cfg.atoEfficiency, vigilance: cfg.vigilance, assist: cfg.assist, stopAssist: cfg.stopAssist });
    this.train = this.session.train;
    this.view = new MetroView(this.scene, city, this.LA, this.ops, this.world, { maxViews: 4, noStationCrowd: false });
    yield [61, '正在调度站台客流与路面交通…'];
    this.signals = new SignalSystem(city);
    this.world.configureSignals(this.signals);
    try { this.traffic = new Traffic(this.scene, city, this.signals, { ...S, timeScale:1, maxCars: 70, maxBikes: 16, maxPeds: 50 }); this.traffic.setDensity(0.6); this.traffic.gfx = this.gfx; } catch (e) { console.warn('[metro drive traffic]', e); this.traffic = null; if(this.cityFlow?.physicalTram)throw e; }
    this.traffic?.bindTramFlow(this.cityFlow,this.tod);
    yield [66, '正在装配列车驾驶室…'];
    this.cab = trainGeos(this.line.color).Tc.cab;
    // 头灯（常驻一盏聚光灯：避免运行中增减灯光导致着色器重编译）
    this.headLight = new THREE.SpotLight(0xfff4e0, 0, 140, 0.42, 0.55, 1.4); this.headLight.layers.enableAll(); this.headLight.castShadow = false;
    this.scene.add(this.headLight, this.headLight.target);
    this.lights = { on: true, high: false }; this.wiper = this.weather === 'rain';
    // ---------- 音频 / 报站 ----------
    this.maudio = new MetroAudio(this.audio, {trainFirst: true});
    this.ann = new Announcer(this.audio); this.ann.setVoice(S.voiceAnnounce !== false);
    // ---------- HUD / 输入 ----------
    yield [70, '正在连接驾驶仪表与控制台…'];
    this.hud = new DriveHUD({ root: this.ui.root, touch: useTouchUI(S), onAction: (a, p) => this.action(a, p), showDMI: true, showCurve: !!cfg.assist });
    this.ann.onSubtitle = (t) => this.hud.subtitle(t);
    this.input = new DriveInput(this.renderer.domElement, (a, p) => this.action(a, p), () => this.camMode === 'free');
    this.session.on((type, e) => this._onSession(type, e));
    // ---------- 相机 ----------
    this.camMode = 'cab'; this.look = { yaw: 0, pitch: -0.04 }; this.chase = { yaw: 2.6, pitch: 0.2, dist: 30 }; this.free = null; this.camLabel = CAM_LABEL.cab;
    this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._m = new THREE.Matrix4(); this._v = new THREE.Vector3(); this._v2 = new THREE.Vector3(); this._s1 = new THREE.Vector3(1, 1, 1);
    this._rotPi = new THREE.Matrix4().makeRotationY(Math.PI);
    this._camPos = new THREE.Vector3(); this._side = null;
    // 道岔位置（路径距离），用于“咔哒”声
    this._buildSwitchMarks();
    // ---------- 状态 ----------
    this.paused = false; this.ended = false; this.simT = 0; this.fps = 60; this.fpsAcc = 0; this.fpsN = 0; this.lowFpsT = 0; this.qT = 0;
    this.showFps = !!S.showFps; this.drawCalls = 0; this.perf = { update: 0, render: 0, upd: [], n: 0 };
    this.fx = null; this._lastAutoNotice = null; this._doorPrev = { left: 'closed', right: 'closed' }; this._dmiLast = 0;
    // 首帧：相机就位、地表与地铁结构预构建
    this.updateCamera(0);
    const p0 = this.train.path.pointAt(this.train.d);
    yield* this.world.entrySteps(new THREE.Vector3(p0.x, 0, p0.z), 460);
    yield [90, '正在准备站台与轨道…'];
    this.view.prime(this.camera.position);
    this.view.update(0, this.camera, this.tod, true);
    this._hookCab();
    this.clock = new THREE.Clock();
  }

  begin() {
    const cfg = this.config;
    this.audio.playRain?.(this.weather === 'rain');
    const atoTier = cfg.mode === 'ATO' ? ` · 效率 ${METRO_ATO_LABELS[this.train.atoEfficiency] || '中'}` : '';
    this.hud.toast(`${this.line.name} · 开往 ${this.train.dmi?.dest || this._destName()} · ${MODE_LABEL[cfg.mode] || cfg.mode}${atoTier}`, 'info', 3500);
    setTimeout(() => !this.ended && !this.session.prep.done && this.hud.toast(this.hud.o.touch ? '出车前检查：点“方向”把手柄置向前 → 点“确认”确认模式（右上角“帮助”看全部操作）' : `出车前检查：${driveKey('R')} 方向手柄向前 → ${driveKey('F')} 确认模式（${driveKey('F1')} 查看全部按键）`, 'info', 5000), 1500);
    this.clock.start();
    this.renderer.setAnimationLoop(pacedLoop(this));
  }
  _destName() { const ps = this.train.path.stops; return this.city.metro.stations[ps[ps.length - 1].stationId].name; }

  // ================= 设置 / 画质 =================
  applyRenderSettings() { applyGfx(this); }
  onSettingsChanged(k, v) {
    if (this.hud && (k === 'controlMode' || k === 'keyBinds')) {
      const old = this.hud, touch = useTouchUI(this.settings);
      if (old.o.touch !== touch) {
        this.hud = new DriveHUD({ ...old.o, touch, showDMI:old.showDMI, showCurve:old.showCurve });
        old.dispose();
      } else old._buildHelp();
      const help = this.ui.layers?.pause?.querySelector('.pause-help');
      if (help) help.innerHTML = this._pauseHelp();
    }
    if (k === 'quality') { this.quality = v === 'auto' ? this.quality : v; this.applyRenderSettings(); }
    else if (['resolution', 'shadows', 'viewScale', 'shadowQuality', 'reflections', 'clouds'].includes(k)) this.applyRenderSettings();
    else if (k === 'voiceAnnounce') this.ann.setVoice(!!v);
    else if (k === 'showFps') this.showFps = !!v;
  }
  resize(pixelRatio) { resizeScene(this, pixelRatio); }
  autoQuality(dt) { autoQualityStep(this, this.fps, dt, (t) => this.hud.toast(t, 'info', 1500)); }

  // ================= 输入动作 =================
  action(a, p = {}) {
    const S = this.session, t = this.train;
    if (this.ended) return;
    if (this.ui.layers?.settings || (p.down === false && a !== 'horn')) return;
    if (a === 'pause') { this.togglePause(); return; }
    if (this.paused) return;
    if (a === 'help') { this.hud.toggleHelp(); return; }
    if (a === 'horn') { this.maudio.setHorn(!!p.down); this.session.horn = !!p.down; if (p.down) S.vigilance(); return; }
    if (!p.down && a !== 'horn') return;
    const snd = () => this.maudio.notch();
    switch (a) {
      case 'notchUp': S.notchUp(); snd(); break;
      case 'notchDown': S.notchDown(); snd(); break;
      case 'notch0': S.setNotch(0); snd(); break;
      case 'notchB7': S.setNotch(-7); snd(); break;
      case 'notchFB': S.setNotch(-8); snd(); break;
      case 'setNotch': if (p.n !== S.notch) { S.setNotch(p.n); snd(); } break;
      case 'eb': { const on = S.emergency(); this.maudio.button(); this.hud.toast(on ? '紧急停车按钮已拍下' : '紧急停车按钮已复位', on ? 'warn' : 'info', 1800); break; }
      case 'ack': { const r = S.ack(); this.maudio.button(); if (r === 'release') this.hud.toast('紧急制动已缓解', 'ok', 1600); else if (r === 'mode') this.maudio.confirm(); break; }
      case 'vigilance': S.vigilance(); this.maudio.button(); break;
      case 'reverser': if (S.reverserCycle()) { snd(); this.hud.toast(`方向手柄：${S.reverser === 1 ? '向前' : S.reverser === -1 ? '向后' : '零位'}`, 'info', 1200); } break;
      case 'mode': { const m = S.selectMode(); this.maudio.button(); this.hud.toast(`模式预选：${MODE_LABEL[m]}`, 'info', 1500); break; }
      case 'atoStart': this.maudio.button(); if (S.atoStart()) this.hud.toast('ATO 发车', 'ok', 1400); break;
      case 'doorL': this.maudio.button(); S.doorOpen('left'); break;
      case 'doorR': this.maudio.button(); S.doorOpen('right'); break;
      case 'doorPlatform': { const en = t.dmi && t.dmi.doorEnable; this.maudio.button(); S.doorOpen(en && en.right ? 'right' : 'left'); break; }
      case 'doorClose': this.maudio.button(); S.doorClose(); if (t.doors.anyOpen) this.ann.say(MetroAnn.closing(), { priority: 2 }); break;
      case 'announce': this._announce(true); break;
      case 'lights': this.lights.high = !this.lights.high; this.hud.toast(this.lights.high ? '前照灯：远光' : '前照灯：近光', 'info', 1200); break;
      case 'wiper': this.wiper = !this.wiper; this.hud.toast(this.wiper ? '刮雨器：开' : '刮雨器：关', 'info', 1200); break;
      case 'turnback': this._turnback(); break;
      case 'end': this.end(); break;
      case 'camera': this.setCamera(CAMS[(CAMS.indexOf(this.camMode) + 1) % CAMS.length]); break;
      case 'dmi': this.hud.toggleDMI(); break;
      case 'curve': this.hud.toggleCurve(); break;
    }
  }
  setCamera(m) {
    this.camMode = m; this.camLabel = CAM_LABEL[m]; this._side = null;
    if (m === 'free') this.free = { pos: this.camera.position.clone(), yaw: Math.atan2(-this._fwdTmp().x, -this._fwdTmp().z), pitch: 0 };
    if (m === 'cab') { this.look.yaw = 0; this.look.pitch = -0.04; }
    this.camera.fov = m === 'cab' ? 58 : 55; this.camera.near = m === 'cab' ? 0.05 : 0.15; this.camera.updateProjectionMatrix();
    this.hud.toast(`视角：${CAM_LABEL[m]}`, 'info', 1000);
  }
  _fwdTmp() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); }
  _turnback() {
    const S = this.session;
    if (this.fx) return;
    if (!S.requestTurnback()) return;
    this.hud.fadeTo(true, 900);
    this.fx = { t: 0, done: false };
    this.hud.toast('换端：前往另一端司机室…', 'info', 2200);
  }
  _announce(manual) {
    const S = this.session, t = this.train, st = S.stop, M = this.city.metro;
    if (!st) return;
    const tr = (sid) => M.stations[sid].lines.filter(l => l !== t.lineId).map(l => `${l}号线`);
    if (st.kind === 'dwell') this.ann.say(st.terminal ? MetroAnn.terminal(st.name, tr(st.stationId)) : MetroAnn.arrive(st.name, st.doorSide, tr(st.stationId)), { priority: 2, chime: true });
    else if (st.D < 600) this.ann.say(MetroAnn.approach(st.name, st.doorSide, tr(st.stationId),
      metroGuide(this.city, M.stations[st.stationId]), st.terminal), { priority: 2, chime: true });
    else this.ann.say(MetroAnn.depart(t.lineId, this._destName(), st.name, st.doorSide, tr(st.stationId)), { priority: 2, chime: true });
    if (manual) this.session.vigilance();
  }
  _watchPassengerInfo() {
    const t = this.train;
    const pa = activeMetroNotice(t, this.ops.time);
    if (pa && pa !== this._lastAutoNotice) {
      this._lastAutoNotice = pa;
      const st = this.city.metro.stations[pa.stop.stationId];
      const transfers = st.lines.filter(l => l !== t.lineId).map(l => `${l}号线`);
      const guide = metroGuide(this.city, st, t.dir);
      this._sight = pendingSight(pa, guide);
      const msg = pa.kind === 'depart' ? MetroAnn.depart(t.lineId, this._destName(), st.name, pa.stop.doorSide, transfers)
        : MetroAnn.approach(st.name, pa.stop.doorSide, transfers, guide, pa.stop.terminal);
      this.ann.say(msg, { priority:2, chime:true });
    }
    if (this._sight) this._sight = updateSight(this._sight, t, this.ops.time, this.ann.busy,
      text => this.ann.say(text, { priority:1 }));
  }
  /** 只改暂停状态（声音、时钟），不动界面。暂停页上的“继续”按钮走这里 */
  setPaused(v) {
    if (this.ended) return;
    this.paused = !!v;
    if (this.paused) {
      this.input.held.clear();
      this.maudio.setHorn(false);
      this.session.horn = false;
    } else this.clock.getDelta();
    this.audio.setPaused?.(this.paused);   // 暂停时挂起音频（U16）：牵引声、广播、提示音都停
  }
  togglePause(force) {
    if (this.ended) return;
    this.setPaused(force ?? !this.paused);
    if (this.paused) this.ui.showPause({ resume: '继续驾驶', quit: '结束运行', help: this._pauseHelp() });
    else this.ui.hidePause(false);
  }
  /** 暂停页上的操作说明：地铁自己的键位（以前显示的是公交驾驶的键位） */
  _pauseHelp() {
    if (this.hud.o.touch) return '<b>主控手柄</b>（屏幕滑杆）向上牵引、向下制动；旁边三个键是加级、减级、回零<br><b>按钮区</b> 开左门 / 开右门 / 关门 / ATO 发车 / 方向 / 模式 / 确认 / 警惕 / 风笛 / 报站 / 换端 / 视角<br>右上角“帮助”里有完整的出车、进站、折返流程';
    const labels = { 'W / ↑':'牵引', 'S / ↓':'制动', 0:'零位', 1:'最大常用制动', Space:'紧急停车',
      F:'确认 / 缓解', R:'方向手柄', M:'驾驶模式', 'Q / E':'开左 / 右门', Z:'关门', T:'换端', 'C / V':'视角', F1:'全部按键和流程' };
    return KEYMAP.filter(([k]) => labels[k]).map(([k]) => this.hud.K(k) + ' ' + labels[k]).join(' ');
  }
  end() {
    if (this.ended) return;
    this.ended = true; this.paused = false;
    this.audio.setPaused?.(false);
    this.ui.hidePause?.(false);
    this.maudio.setHorn(false);
    this.maudio.dispose(); this.audio.playRain?.(false);
    const sum = this.session.endRun();
    this.lastSummary = sum;
    this.hud.showSummary(sum, { menu: () => this.onExit?.(), again: () => this.onRestart?.(this.config) });
  }

  // ================= 会话事件 → 报站 / 音效 / 提示 =================
  _onSession(type, e) {
    const M = this.city.metro, t = this.train;
    if (type === 'score') { this.hud.scoreFloat(e.text, e.pts); return; }
    if (type === 'arrive') { setTimeout(() => !this.ended && this._announce(false), 600); this.maudio.airRelease(0.18); }
    else if (type === 'depart') this.maudio.airRelease(0.25);
    else if (type === 'skip') { const st = t.path.stops[t.stopIdx]; this.ann.say(MetroAnn.skip(M.stations[e.station].name, st ? M.stations[st.stationId].name : ''), { priority: 3, chime: true }); this.hud.toast(`本站跳停：${M.stations[e.station].name}`, 'warn', 3500); }
    else if (type === 'doorReject') this.maudio.reject();
    else if (type === 'eb') this.hud.toast(`紧急制动：${EB_TEXT[e.reason] || e.reason}`, 'warn', 3000);
    else if (type === 'prep' && e.step === 'done') { this.hud.toast(this.session.prep.turnback ? '换端完成，出车检查通过' : '出车检查完成：开门上客', 'ok', 2500); this.maudio.confirm(); }
    else if (type === 'terminal') this.hud.toast('终点站：开门清客，关门后按 T 换端折返', 'info', 4500);
    else if (type === 'turnback') this.hud.toast(`换端完成：开往 ${this._destName()}`, 'ok', 3000);
    else if (type === 'vigAlarm') this.hud.toast('警惕报警：按 Shift 确认', 'warn', 2500);
    else if (type === 'modeChange' && e.why === 'lever') this.hud.toast('ATO 退出：转 CM 人工驾驶', 'warn', 2500);
  }

  // ================= 司机室屏幕 / 手柄 =================
  _hookCab() {
    const v = this.view.trainMesh(this.train);
    if (!v || v === this._cabView) return;
    this._cabView = v;
    v.setDMICanvasDrawer((g, w, h, dmi, t) => {
      const now = performance.now();
      if (now - this._dmiLast < 100) return false;      // 10 Hz；返回 false：未重绘，不上传纹理
      this._dmiLast = now;
      drawCabScreens(g, w, h, this.session.dmi, t, { assist: this.config.assist, time: now / 1000 });
    });
  }
  _cabControls() {
    const v = this._cabView; if (!v || !v.train) return;
    const S = this.session, D = S.dmi || {}, t = this.train, blink = (performance.now() % 800) < 420;
    v.setHandle(S.notch > 0 ? S.notch / 4 : S.notch / 8);
    v.setReverser(S.reverser);
    const en = D.doorEnable || {};
    v.setButtonLit('doorOpenL', !!en.left && (blink || t.doors.side.left.state !== 'closed'));
    v.setButtonLit('doorOpenR', !!en.right && (blink || t.doors.side.right.state !== 'closed'));
    v.setButtonLit('doorCloseL', t.doors.side.left.state !== 'closed'); v.setButtonLit('doorCloseR', t.doors.side.right.state !== 'closed');
    v.setButtonLit('atoStart', !!D.atoReady && blink);
    v.setButtonLit('modeSel', S.preMode !== t.mode && blink);
    v.setButtonLit('vigilance', S.vig.alarm && blink);
    v.setButtonLit('eb', S.ebLatched);
    v.setButtonLit('ack', t.eb && t.v === 0 && blink);
    v.setButtonLit('lights', this.lights.on);
    v.setButtonLit('horn', !!S.horn);
    v.setButtonLit('pantoUp', true);
  }

  // ================= 相机 =================
  _carMatrix(ci, out) {
    const P = this.ops.carPose(this.train, ci);
    this._e.set(-P.pitch, P.heading, P.roll, 'YXZ'); this._q.setFromEuler(this._e); this._v.set(P.x, P.y, P.z);
    out.compose(this._v, this._q, this._s1);
    if (ci === 5) out.multiply(this._rotPi);
    return out;
  }
  updateCamera(dt, look = { dx: 0, dy: 0, wheel: 0 }) {
    const cam = this.camera, t = this.train;
    if (this.camMode === 'cab') {
      const ci = t.aEnd ? 0 : 5, m = this._carMatrix(ci, this._m);
      this.look.yaw = clamp(this.look.yaw - look.dx * 0.004, -1.35, 1.35); this.look.pitch = clamp(this.look.pitch - look.dy * 0.003, -0.5, 0.35);
      // 头部随加速度轻微前后（惯性）+ 轻微振动
      const a = this.session.af || 0, vib = Math.min(1, Math.abs(t.v) / 22) * 0.0035;
      const e = this.cab.eye, tt = performance.now() / 1000;
      this._v2.set(e[0] + Math.sin(tt * 13.1) * vib * 0.5, e[1] + Math.sin(tt * 17.3) * vib, e[2] - clamp(a, -1.2, 1.2) * 0.035);
      cam.position.copy(this._v2.applyMatrix4(m));
      this._q.setFromRotationMatrix(m);
      const qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.look.pitch, Math.PI + this.look.yaw, 0, 'YXZ'));
      cam.quaternion.copy(this._q).multiply(qq);
    } else if (this.camMode === 'chase') {
      const P = t.path, head = P.pointAt(t.d), mid = P.pointAt(t.d - 14), under = head.y < -5;
      this.chase.dist = clamp(this.chase.dist * (1 + look.wheel * 0.1), 10, 120);
      if (under) {
        // 隧道内：车头前方轨道上方回望（盾构内径 5.5 m，相机不出洞壁）
        const ahead = P.pointAt(Math.min(P.length - 1, t.d + clamp(this.chase.dist * 0.7, 12, 45)));
        const r = { x: -Math.cos(ahead.h), z: Math.sin(ahead.h) };
        cam.position.set(ahead.x + r.x * 0.7, ahead.y + 2.7, ahead.z + r.z * 0.7);
        cam.lookAt(head.x, head.y + 2.0, head.z);
      } else {
        this.chase.yaw -= look.dx * 0.005; this.chase.pitch = clamp(this.chase.pitch + look.dy * 0.003, 0.03, 1.2);
        const yaw = mid.h + this.chase.yaw, D = this.chase.dist;
        const tx = mid.x, ty = mid.y + 2.4, tz = mid.z;
        const want = new THREE.Vector3(tx + Math.sin(yaw) * Math.cos(this.chase.pitch) * D, Math.max(ty + Math.sin(this.chase.pitch) * D, 1.5), tz + Math.cos(yaw) * Math.cos(this.chase.pitch) * D);
        cam.position.lerp(want, dt > 0 ? Math.min(1, dt * 6) : 1);
        cam.lookAt(tx, ty, tz);
      }
    } else if (this.camMode === 'platform') this._sideCam(dt, look);
    else if (this.camMode === 'free') {
      const F = this.free; F.yaw -= look.dx * 0.004; F.pitch = clamp(F.pitch - look.dy * 0.003, -1.4, 1.4);
      const I = this.input.free, sp = (I.fast ? 40 : 10) * dt;
      const fw = new THREE.Vector3(Math.sin(F.yaw) * -1, 0, Math.cos(F.yaw) * -1), rt = new THREE.Vector3(-fw.z, 0, fw.x);
      F.pos.addScaledVector(fw, (I.f - I.b) * sp).addScaledVector(rt, (I.r - I.l) * sp); F.pos.y += (I.u - I.d) * sp;
      cam.position.copy(F.pos); cam.quaternion.setFromEuler(new THREE.Euler(F.pitch, F.yaw, 0, 'YXZ'));
    }
    cam.updateMatrixWorld();
  }
  // 站台侧方相机：停站/进站时在站台上（车头端，回望车门与屏蔽门）；区间内为线路旁定点“过车”机位
  _sideCam(dt, look) {
    const t = this.train, cam = this.camera, P = t.path, st = t.path.stops[t.stopIdx];
    const nearSt = st && Math.abs(st.d - t.d) < 260;
    const key = nearSt ? `st${st.stationId}:${t.stopIdx}:${t.dir}` : 'track';
    if (!this._side || this._side.key !== key || (key === 'track' && this._side.dEnd < t.d - 30)) {
      if (nearSt) {
        const Pl = st.platform, T = this.LA.lines.get(t.lineId).tracks[st.track];
        // 车头停车点附近的屏蔽门 a、最远一樘 far（站台另一端）
        const sp = Pl.stopPoint[t.dir > 0 ? 'plus' : 'minus'] || Pl.psd[0], ps = Pl.psd, dist = (q, o) => Math.hypot(q.x - o.x, q.z - o.z);
        const a = ps.reduce((b, q) => (dist(q, sp) < dist(b, sp) ? q : b), ps[0]);
        const far = ps.reduce((b, q) => (dist(q, a) > dist(b, a) ? q : b), ps[0]);
        const c = T.pointAtD(a.d); let nx = a.x - c.x, nz = a.z - c.z; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        const ux = far.x - a.x, uz = far.z - a.z, ul = Math.hypot(ux, uz) || 1;
        const pos = new THREE.Vector3(a.x + nx * 2.6 - ux / ul * 3, a.y + 1.65, a.z + nz * 2.6 - uz / ul * 3);
        const tgt = new THREE.Vector3(a.x + ux / ul * 20 - nx * 1.0, a.y + 1.2, a.z + uz / ul * 20 - nz * 1.0);
        this._side = { key, pos, tgt };
      } else {
        const d = Math.min(P.length - 2, t.d + 160), p = P.pointAt(d), under = p.y < -5, r = { x: -Math.cos(p.h), z: Math.sin(p.h) };
        const lat = under ? 1.25 : 7.5, up = under ? 2.6 : 3.2;
        this._side = { key, dEnd: d, pos: new THREE.Vector3(p.x + r.x * lat, p.y + up, p.z + r.z * lat), tgt: null };
      }
    }
    cam.position.copy(this._side.pos);
    if (this._side.tgt) cam.lookAt(this._side.tgt);
    else { const h = P.pointAt(t.d - 20); cam.lookAt(h.x, h.y + 2, h.z); }
  }

  // ================= 每帧 =================
  frame() {
    const raw = this.clock.getDelta(), dt = Math.min(raw, 0.1);
    // 帧率用没有钳制过的帧间隔（B09）：以前钳到 0.1 s 再算，读数最低只能是 10
    this.fpsAcc += raw; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; if (!this.paused) this.autoQuality(0.5); }
    const t0 = performance.now();
    const buildBudget=new FrameBuildBudget().share(this);
    // _streamAhead() can request surface geometry before World.update() asks
    // again. Share their frame quota without changing sky/update ordering.
    this.world?.beginBuildFrame?.(buildBudget);
    this.view?.beginVisualFrame?.(buildBudget);
    try {
      if (!this.paused && !this.ended) this.update(dt*(this._inspectRate??1));
      else if (this.ended) this.view.update(0, this.camera, this.tod);
      else this.input.pollPause();
    } finally {
      this.world?.finishBuildFrame?.();
      this.view?.finishVisualFrame?.();
    }
    const t1 = performance.now();
    renderWorld(this, this._inspectCamera?.()??this.camera);
    this.drawCalls = this.renderer.info.render.calls;
    const t2 = performance.now();
    this.perf.update = this.perf.update * 0.95 + (t1 - t0) * 0.05; this.perf.render = this.perf.render * 0.95 + (t2 - t1) * 0.05;
  }
  update(dt) {
    const session = this.session,
      train = this.train,
      look = this.input.update(dt);
    if (this.paused || this.ended) return;
    this.simT += dt;
    this.tod = (this.tod + dt / 3600) % 24;
    if (this.fx) {
      this.fx.t += dt;
      if (!this.fx.done && this.fx.t > 1) {
        this.fx.done = true;
        session.completeTurnback();
        this.look.yaw = 0;
        this._side = null;
      }
      if (this.fx.t > 2) {
        this.hud.fadeTo(false, 900);
        this.fx = null;
      }
    }
    session.update(dt, {
      clockOwner: !this.traffic?.trams?.passengers,
      timeOfDay: this.tod,
      wet: this.weather === 'rain',
    });
    this._watchPassengerInfo();
    for (const side of ['left', 'right']) {
      const A = train.doors.side[side].state,
        y = this._doorPrev[side];
      if (A === 'opening' && y !== 'opening') {
        this.maudio.doorChime();
      }
      this._doorPrev[side] = A;
    }
    this.updateCamera(dt, look);
    const cp = this.camera.position;
    this._streamAhead(cp);
    this.signals.update(dt);
    this.world.update(dt, {
      timeOfDay: this.tod,
      weather: this.weather,
      signals: this.signals,
    });
    const under = this.view.mode === 'under';
    if(under&&this.traffic?.trams?.passengers)this.traffic.updateUnderground(dt,this.tod);
    if (this.traffic && !under) {
      this.traffic.update(dt, {
        player: {
          x: cp.x,
          z: cp.z,
          h: 0,
          speed: 0,
          len: 0,
          wid: 0,
          noHash: true,
        },
        timeOfDay: this.tod,
        weather: this.weather,
        grip: 1,
      });
    }
    this.view.update(dt, this.camera, this.tod);
    this._hookCab();
    this._cabControls();
    this._headlight(under);
    const r = train.path.pointAt(train.d - TL / 2),
      inside = this.camMode === 'cab',
      c = Math.abs(r.curvature),
      rainOnRoof = this.weather === 'rain' && r.y >= -5;
    if (this.audio._rainOn !== rainOnRoof) {
      this.audio.playRain?.(rainOnRoof);
    }
    if (['platform', 'free'].includes(this.camMode)) {
      this._swPrevD = train.d;
    } else {
      this._switchClicks(dt);
    }
    const d = this.camMode === 'platform' || this.camMode === 'free';
    if (this._railInterior !== inside) {
      this._railInterior = inside;
      this.audio.view?.frequency.setTargetAtTime(inside ? 2500 : 9e3, this.audio.ctx.currentTime, 0.1);
    }
    const f = d
      ? trackSound(
          train,
          cp,
          Math.atan2(-this.camera.matrixWorld.elements[8], -this.camera.matrixWorld.elements[10])
        )
      : null;
    if (this.audio.ctx && this.maudio.ctx !== this.audio.ctx) {
      this.maudio.dispose();
      this.maudio = new MetroAudio(this.audio, {trainFirst: true});
    }
    this.maudio.update({
      ...f,
      platform: d,
      cab: inside,
      sourceId: train.id,
      ...doorSound(train.doors),
      v: train.v,
      Ftr: train.dyn.Ftr,
      Fe: train.dyn.Fe,
      Fair: train.dyn.Fair,
      tunnel: r.y < -5,
      inside,
      curvR: c > 1e-5 ? 1 / c : 1 / 0,
      warn: !!(train.atp && train.atp.warn) && train.mode !== 'ATO',
      eb: train.eb,
      vig: session.vig.alarm,
      buzzer: train.doors.buzzer,
      brake: train.dyn.Fair / 3e5 + train.dyn.Fe / 3e5,
      wiper: this.wiper && r.y > 0,
      dt,
    });
    this.hud.update(dt, session, this);
  }
  _streamAhead(cp) {
    const t = this.train, W = this.world;
    this._streamT = (this._streamT || 0) - 1;
    if (this.view.mode === 'surface') { W.setCameraTarget(this._v.set(cp.x, 0, cp.z)); return; }
    // 地下：找到前方 1100 m 内第一个地面段，按每帧 1 个区块提前构建
    if (this._streamT <= 0) {
      this._streamT = 15; this._ahead = null;
      for (let x = 0; x <= 1100; x += 25) { const q = t.path.pointAt(Math.min(t.path.length - 1, t.d + x)); if (q.y > -6) { this._ahead = q; break; } }
    }
    if (this._ahead && typeof W._streamChunks === 'function') { W.setCameraTarget(this._v.set(this._ahead.x, 0, this._ahead.z)); W._streamChunks(1); }
  }
  _headlight(under) {
    const t = this.train, L = this.headLight;
    const night = this.tod < 6.3 || this.tod > 18.4 || this.weather === 'fog' || this.weather === 'rain';
    const on = this.lights.on && (under || night || this.lights.high);
    const ci = t.aEnd ? 0 : 5, m = this._carMatrix(ci, this._m);
    const zf = (CONSIST.cars[ci].len / 2) + 0.3;
    L.position.copy(this._v.set(0, 1.5, zf).applyMatrix4(m));
    L.target.position.copy(this._v2.set(0, 0.8, zf + 80).applyMatrix4(m)); L.target.updateMatrixWorld();
    L.intensity = on ? (this.lights.high ? 900 : 380) : 0;
    L.distance = this.lights.high ? 220 : 120;
  }
  _buildSwitchMarks() {
    const LL = this.LA.lines.get(this.train.lineId);
    const mk = () => {
      const P = this.train.path, out = [];
      for (const z of P.zones) {
        const X = LL.switches.find(x => x.id === z.id); if (!X) continue;
        const ss = [...X.toes.map(q => q.s), ...X.frogs, X.diamond.s];
        for (const sv of ss) { let best = null; for (let i = 0; i < P.n; i++) { if (P.d[i] < z.dIn - 2 || P.d[i] > z.dOut + 2) continue; const e = Math.abs(P.s[i] - sv); if (!best || e < best.e) best = { e, d: P.d[i] }; } if (best && best.e < 3) out.push(best.d); }
      }
      return out.sort((a, b) => a - b);
    };
    this._swPath = this.train.path; this._sw = mk(); this._swMk = mk;
  }
  _switchClicks() {
    const t = this.train;
    if (this._swPath !== t.path) { this._swPath = t.path; this._sw = this._swMk(); this._swPrevD = t.d; }
    const d0 = this._swPrevD ?? t.d, d1 = t.d; this._swPrevD = d1;
    if (Math.abs(d1 - d0) < 1e-3 || !this._sw.length) return;
    // 每个转向架两条轮对（距车头的偏移）
    const axles = []; for (const c of CONSIST.cars) for (const b of c.bogies) for (const o of [-1.1, 1.1]) axles.push(t.aEnd ? b + o : TL - b - o);
    for (const sd of this._sw) for (const ax of axles) { const a = d0 - ax, b = d1 - ax; if ((a - sd) * (b - sd) <= 0 && a !== b) this.maudio.click(Math.min(1.2, 0.4 + Math.abs(t.v) / 15)); }
  }

  dispose() {
    this.ended = true;
    this.renderer.setAnimationLoop(null);
    try { this.maudio.dispose(); this.audio.playRain?.(false); } catch (e) { /* ignore */ }
    try { this.ann.setVoice(false); this.ann.dispose(); } catch (e) { /* ignore */ }
    this.input?.dispose(); this.hud?.dispose();
    this.ops?.dispose();
    try { this.view?.dispose(); } catch (e) { console.warn(e); }
    for (const s of [this.traffic, this.world]) try { s?.dispose?.(); } catch (e) { console.warn(e); }
    this.cityFlow?.stopSession?.();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose?.(); });
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.ui.hidePause?.(false);
  }
}
