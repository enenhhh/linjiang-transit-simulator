import { doorPoint } from './door_geometry.js';
import { SimTickClock, SIM_DT } from './sim_tick_clock.js';
import { depotDisplay } from './depot_boarding.js';
import { continuation, driveAnchor, firstBusPlatform, playerYardRoute, reachedDriveTarget } from './player_bus_duty.js';
import { hasBusReverse, loopDirection } from './bus_directions.js';
// 游戏主逻辑：一次运营会话
import * as THREE from 'three';
import { bumperGap } from './player_artic.js';
import { FrameBuildBudget } from './frame_build_budget.js';
import { pacedLoop } from './frame_pacing.js';
import { playerBusWrap } from './bus_liveries.js';
import { World, renderWorld } from './world.js';
import { setStaticPrefixMemo } from './visible_geometry.js';
import { SignalSystem } from './signals.js';
import { BUS_TYPES, createBusMesh, MIRROR_LAYER, busTypeForLine, setBlobShadows } from './vehicles.js';
import { scaleStep, startQuality, applyGfx, autoQualityStep, resizeScene } from './gfx.js';
import { wireStops, wireShift } from './wire_shift.js';
import { solveTrolleyRouteContact } from './trolley_contact.js';
import { DriverPower } from './driver_power.js';
import { ManualTrolley, trolleyBoardStatus, trolleyBoards } from './trolley_boards.js';
import { BusSafetyWarnings, busSpeedLimit } from './bus_safety_warnings.js';
import { BusTurnGuide } from './bus_turn_guide.js';
import { BusPhysics } from './physics.js';
import { followRoad, heightOverlap, vehiclePoint, roadBarriers } from './road_vehicle.js';
import { Traffic } from './traffic.js';
import { FlowBusPassengers as PassengerSystem } from './flow_bus_passengers.js';
import { Announcer } from './audio.js';
import { TourNarrator, tourProgram } from './tour_guide.js';
import { busTransfers, busApproachDistance, clearedBusStop } from './bus_announcements.js';
import { Input, KB_PEDAL } from './input.js';
import { Scoring, scheduleFor, skipVerdict, dockState, angDiff } from './scoring.js';
import { CameraRig, CAM_LABEL } from './camera.js';
import { Minimap } from './minimap.js';
import { EnergyPack, ENERGY_LABEL, ENERGY_EMPTY } from './energy.js';
import { MetroOps } from './metro/ops.js';
import { MetroView } from './metro/render.js';
import { getMetroLayout } from './metro/layout.js';
import { predictStopArrivals } from './arrival_board.js';
import { resolveDuty, gradeDuty, saveDutyRecord } from './duty_cards.js';

const WEATHERS = ['clear', 'clear', 'cloudy', 'rain', 'fog'];

export { busSpeedLimit };
/** 速度表量程（km/h）：按车型最高车速取整到 20，至少 80 */
export function gaugeMaxFor(type) { return Math.max(80, Math.ceil(((type && type.maxSpeed ? type.maxSpeed * 3.6 : 69) + 8) / 20) * 20); }

export class Game {
  /** opts: {renderer, container, ui, settings, city, audio, config, onEnd} */
  constructor(opts, staged = false) {
    Object.assign(this, opts);
    if (!staged) {
      for (const _ of this.prepare()) { /* 兼容同步调用 */ }
      this.begin();
    }
  }

  *prepare() {
    const S = this.settings, city = this.city, cfg = this.config || {};
    this.line = city.lines.find(l => l.id === (cfg.lineId ?? S.lineId)) || city.lines[0];
    const duty = resolveDuty(city, cfg.dutyId);
    this.duty = duty?.line === this.line && !cfg.rev ? duty : null;
    this.typeKey = BUS_TYPES[cfg.busType] ? cfg.busType : busTypeForLine(this.line);   // 不指定车型时用线路的配车
    this.type = BUS_TYPES[this.typeKey];
    this.audio.selectVehicleSound?.(this.type,0);
    this.difficulty = cfg.difficulty || S.difficulty || 'normal';
    this.weather = (cfg.weather || S.weather) === 'auto' ? 'clear' : (cfg.weather || S.weather);
    this.weatherAuto = (cfg.weather || S.weather) === 'auto';
    this.timeAuto = (cfg.timeMode || S.timeMode) !== 'fixed';
    this.tod = +(cfg.timeOfDay ?? S.timeOfDay ?? 8);
    this.weatherT = 240 + Math.random() * 360;
    this.energy = new EnergyPack(this.type, this.tod);   // 车载能量：电量 / 油量 / 氢量（S25）

    this.driverPower = new DriverPower(this.energy.kind, this.difficulty);

    // ---------- 渲染 ----------
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
    this.quality = startQuality(S);   // 修复轮 3（U02）：手机的“自动”从流畅档起步
    this.world = new World(this.scene, city, this.quality, true);
    yield* this.world.buildSteps();
    yield [55, '正在准备视角与轨道交通…'];
    this.applyRenderSettings();
    this.rig = new CameraRig(this.camera);
    this.rig.bind(this.renderer.domElement);
    // 地铁：AI 列车运营 + 地表可见部分渲染（高架/敞口段/车辆段列车；不建地下车站内饰）
    try {
      // 模拟班距与城市漫游共用全网配车；地表仍只显示附近至多 3 列，渲染上限不随扩线增长。
      this.metroOps = new MetroOps(city, { timeOfDay: this.tod });
      this.metroView = new MetroView(this.scene, city, getMetroLayout(city), this.metroOps, this.world, { surfaceOnly: true, maxViews: 3 });
    } catch (e) { console.warn('[metro]', e); this.metroOps?.dispose(); this.metroOps = null; this.metroView = null; }

    // ---------- 系统 ----------
    yield [60, '正在调度车流与乘客…'];
    this.signals = new SignalSystem(city);
    this.traffic = new Traffic(this.scene, city, this.signals, S); this.traffic.gfx = this.gfx;
    this.traffic.bindTramFlow(this.cityFlow,this.tod);
    this.world.setDepotTraffic(this.traffic);
    this.passengers = new PassengerSystem(this.scene, city, S, undefined, this.cityFlow);
    this.traffic._paxSys = this.passengers; // never prefill a materialized scheduled vehicle with anonymous riders
    this.ann = new Announcer(this.audio);
    this.safetyWarnings = new BusSafetyWarnings(this.audio, this.ann, this.typeKey);
    this.ann.setBusStyle(S.busAnnounceStyle);
    this.ann.onSubtitle = (text, meta) => {
      if (meta && this.ui.setBusAnnouncement) this.ui.setBusAnnouncement(text, meta);
      else if (text) this.ui.toast(text, 'info', 5000);
    };
    this.ann.setVoice(S.voiceAnnounce !== false);
    this.scoring = new Scoring(this.difficulty, (text, pts, kind) => { if (pts === 0 && kind !== 'reward') this.ui.violation(text); else this.ui.penalty(text, pts); });
    this.minimap = new Minimap(city);

    // ---------- 玩家车 ----------
    yield [65, '正在装配' + this.line.name + '公交车…'];
    this.phys = new BusPhysics(this.type);
    this.mesh = createBusMesh(this.typeKey, { color: this.line.color, lineName: this.line.name, wrapId: playerBusWrap(S, this.line, this.type, cfg.coachDraw), lights: true });
    this.scene.add(this.mesh);
    this.trolley = this.mesh.userData.hasPoles ? new ManualTrolley() : null;
    this.doorCount = this.mesh.userData.doors.length;
    // 车内后视镜：256x64、约 8-12Hz 更新，避免每帧额外渲染
    this.camera.layers.enable(MIRROR_LAYER);
    this.mirrorRT = new THREE.WebGLRenderTarget(256, 64, { depthBuffer: true, stencilBuffer: false });
    this.mirrorRT.texture.minFilter = THREE.LinearFilter; this.mirrorRT.texture.magFilter = THREE.LinearFilter;
    this.mirrorCam = new THREE.PerspectiveCamera(30, 4, 0.4, 120);
    const mirrorMesh = this.mesh.userData.mirror;
    if (mirrorMesh) {
      // 镜像：后视相机的画面要左右翻转才是“镜子”（车右侧的东西出现在镜子右侧）
      this.mirrorRT.texture.wrapS = THREE.RepeatWrapping; this.mirrorRT.texture.repeat.x = -1; this.mirrorRT.texture.offset.x = 1;
      mirrorMesh.material.map = this.mirrorRT.texture;
      mirrorMesh.material.color.set(0xffffff);
      mirrorMesh.material.needsUpdate = true;
    }
    // 倒车灯只给玩家车加一盏（AI 车不加，避免夜间多灯拖性能）
    this.revLight = new THREE.SpotLight(0xffffff, 0, 32, 0.85, 0.6, 1.2);
    this.revLight.position.set(0, 1.0, -this.type.length / 2 - 0.25);
    this.revLight.target.position.set(0, 0.1, -this.type.length / 2 - 22);
    this.mesh.add(this.revLight, this.revLight.target);
    this.doorT = this.mesh.userData.doors.map(() => 0);
    this.doorOpen = this.doorT.map(() => false);
    const self = this;
    this.bus = {
      id:'player', line:this.line, typeKey:this.typeKey, lineId: this.line.id, passengers: [], capacity: this.type.maxPassengers, x: 0, z: 0, h: 0,
      rev: false, doorCount: this.doorCount, ai: false, nextStopId: null,
      doorWorldPos(i) { return self.doorWorld(i); },
      onBell() { self.audio.playBell(!!self.type.heritage); self.ui.toast('乘客按铃', 'info', 1600); },
    };
    if (this.type.doors === 1 && this.type.doorAt) this.bus.doorLocalZ = this.mesh.userData.doorLocal.map(p=>p.z);
    this.passengers.registerBus(this.bus);

    yield [70, '正在核对站序与时刻表…'];
    this.trips = 0;
    this.rev = !!cfg.rev && hasBusReverse(this.line);
    this.setRoute(this.rev);
    const first = this.geo.stopAt[0];
    const s0 = first ? Math.max(0, first.s - (cfg.dispatchOrigin==='route' && !this.duty ? 0 : 45)) : 0;
    this.completedServiceLegs = 0; this.transfer = null;
    const departure = !this.duty && cfg.dispatchOrigin === 'depot'
      ? playerYardRoute(city, this.traffic, firstBusPlatform(city,this.line,this.rev), this.type.length, true) : null;
    this._depotStartUnavailable = !this.duty && cfg.dispatchOrigin === 'depot' && !departure;
    const p0 = departure?.bay || this.pointAt(s0);
    this.phys.reset(p0.x, p0.z, p0.h, p0.y, p0.pitch);
    followRoad(city, this.phys);
    this.routeIdx = this.idxAt(s0); this.routeS = s0;

    // ---------- 状态 ----------
    this.simT = 0; this.distance = 0; this.stopsServed = 0; this.stopsTotal = this.geo.stopAt.length + (this.line.loop ? 1 : 0); this.carried = 0; this.trips = 0;
    if (this.duty) this.stopsTotal = this.duty.stops.length;
    this.buildSchedule(30, s0);
    this._indOn = { left: -99, right: -99 };   // 左 / 右转向灯最近一次亮着的时刻（判“打没打灯”用）
    this._lowWarned = ''; this._stranded = false; this._limNote = false;
    this.docked = null; // {stopId, idx, terminal, served}
    this.lastLane = null;
    this.paused = false; this.ended = false;
    this.fpsAcc = 0; this.fpsN = 0; this.fps = 60; this.qT = 0; this.lowFpsT = 0;
    this.dashT = 0; this.honkT = 0; this.offRouteT = 0; this.blinkPrev = false;
    this.autoHold = false; this._ahT = 0; this._ahOn = false; this._ahToast = false;
    this.lightMode = 'auto'; this.lightsOn = false;
    this.radar = null; this._radarT = 0; this._camBeforeRear = null; this.mirrorT = 0; this.mapT = 0;
    this._firstDeparture = true; this._terminalWarned = false; this._departInfo = null;
    if (departure) this.startTransfer('out', departure);

    yield* this.world.entrySteps(new THREE.Vector3(this.phys.x, this.phys.y || 0, this.phys.z));
    yield [90, '正在连接仪表与驾驶控制…'];
    // ---------- 输入 ----------
    this.input = new Input(this.renderer.domElement, S);
    this.input.blocked = () => this.paused || this.ended || !!this.ui.layers?.settings;
    if (!this.driverPower.ready) Object.assign(this.input.state, {gear:'N', handbrake:true});
    this.input.kbBrake = KB_PEDAL.brake[this.difficulty] ?? KB_PEDAL.brake.normal;
    this.input.canShift = (from, to) => this.canShift(from, to);
    this.ui.bindInput(this.input);
    this.bindInput();
    this.updateDisplay();

    this.ui.showHUD();
    this.ui.setTrolleyPanels?.(!!this.trolley);
    this.refreshCab();
    this.ui.bindInput(this.input);
    this.ui.updateHUD({ servicePhase:this.transfer?'出厂空驶':'', lineName: this.line.name, lineColor: this.line.color, capacity: this.bus.capacity, direction: this.dirName(),
      doorCount: this.doorCount, energyLabel: ENERGY_LABEL[this.energy.kind], gaugeMax: gaugeMaxFor(this.type), maxPowerKw: this.type.maxPowerKW || 200 });
    this.rig.mode = 'driver';
    this.clock = new THREE.Clock();
  }

  begin() {
    this.audio.playRain(this.weather === 'rain');
    this.ui.toast(this.duty ? `值班挑战 · ${this.duty.card.title} · 服务至 ${this.stopName(this.duty.stops.at(-1).stopId)}`
      : `${this.line.name} · ${this.type.name} · ${this.line.loop ? '' : '开往 '}${this.dirName()}`, 'info', 3500);
    setTimeout(() => !this.ended && this.ui.toast('拖动画面可环视 · 视角键切换视角', 'info', 3200), 4200);
    if (this._depotStartUnavailable) this.ui.toast('没有可用出场通道，已从线路起点发车', 'warn', 5500);
    else if (this.transfer?.kind==='out') this.ui.toast(this.transfer.depot.name+' · 沿地图空驶至始发站', 'info', 5500);
    this.clock.start();
    this.input.startHistory?.();
    this.renderer.setAnimationLoop(pacedLoop(this));
  }

  // ================= 设置 =================
  applyRenderSettings() {
    const P = applyGfx(this);     // 分辨率、阴影、反射、世界画质（见 gfx.js）
    setBlobShadows(P.blob);
    this._mirrorEvery = P.mirrorT;
    if (this.traffic) this.traffic.gfx = P;
  }
  onSettingsChanged(k, v) {
    const S = this.settings;
    if (this.duty && ['difficulty', 'weather', 'timeMode', 'timeOfDay'].includes(k)) return;
    if (k === 'quality') { this.quality = v === 'auto' ? this.quality : v; this.applyRenderSettings(); }
    else if (['dynamicResolution', 'resolution', 'shadows', 'viewScale', 'shadowQuality', 'reflections', 'clouds'].includes(k)) this.applyRenderSettings();
    else if (k === 'voiceAnnounce') this.ann.setVoice(!!v);
    else if (k === 'busAnnounceStyle') this.ann.setBusStyle(v);
    else if (k === 'driverTurnVoice' && !v) this._turnGuide?.cancel();
    else if (k === 'trafficDensity') this.traffic.setDensity(v);
    else if (k === 'difficulty') { this.difficulty = v; const sc = this.scoring; const n = new Scoring(v, sc.onPenalty); Object.assign(sc, { diff: n.diff, rules: n.rules }); this.input.kbBrake = KB_PEDAL.brake[v] ?? KB_PEDAL.brake.normal; }
    else if (k === 'weather') { this.weatherAuto = v === 'auto'; if (!this.weatherAuto) this.setWeather(v); }
    else if (k === 'timeMode') this.timeAuto = v !== 'fixed';
    else if (k === 'timeOfDay') this.tod = +v;
    else if (k === 'passengerRate') this.passengers.setDemandScale(v);
    void S;
  }
  resize(pixelRatio) { resizeScene(this, pixelRatio); }
  setWeather(w) { this.weather = w; this.audio.playRain(w === 'rain'); }

  // ================= 线路 =================
  setRoute(rev) {
    this._turnGuide?.cancel(); this._turnGuide = null; this._turnOffset = 0;
    this.rev = rev; this.bus.rev = rev;
    if (this.traffic) this.traffic.playerRoute = { lineId: this.line.id, rev };   // 时刻表里“玩家这一班”前后不再放同线路的车
    this.geo = this.city.routeGeometry(this.line, rev); this._wireStops = null;
    this.trolley?.reset();
    this._polesUp = false;
    this._trolleyStatus = null;
    this._trolleyBoards = this.trolley && this.line.trolley ? trolleyBoards(this.geo) : [];
    this.stopIdx = 0;
    this.seqNames = this.geo.stopAt.map(a => this.stopName(a.stopId));
    this.tourNarrator = tourProgram(this.line) ? new TourNarrator(this.city, this.line, this.geo) : null;
    this.bus.nextStopId = this.nextStopId();
  }
  stopName(id) { return id == null ? '' : this.city.stops[id]?.name || ''; }
  nextStopId() { const a = this.geo.stopAt[this.stopIdx]; return a ? a.stopId : null; }
  // 环线：跑完一圈回到首站就是终点（以前环线没有终点，过了最后一站以后每一帧都判一次“漏站”，分被扣光）
  isTerminalIdx(i) { return !this.transfer && (this.line.loop ? (this.trips >= 1 && i === 0) : i === this.geo.stopAt.length - 1); }
  dirName() {
    if (this.transfer) return this.transfer.kind==='in' ? this.transfer.depot.name : this.transfer.target.name;
    return loopDirection(this.line, this.rev) || this.stopName(this.geo.stopAt.at(-1)?.stopId) || this.line.name; }
  trolleyPose() {
    const P = this.phys;
    return { x:P.x, y:(P.y || 0) + (P.bump || 0)*.03, z:P.z, h:P.h,
      pitch:-(P.pitch || 0) + (this._dip || 0), roll:this._roll || 0 };
  }
  trolleyContact(pose) {
    if (!this.line.trolley || this.transfer || this._turnOffset > 9) return null;
    const cfg = this.mesh.userData.poleConfig;
    return solveTrolleyRouteContact(pose, this.geo, this.routeS, { ...cfg, stops:[],
      previousConnected:this.trolley.powered, attachTolerance:.45, releaseTolerance:.85 });
  }
  powerConditions() {
    const i=this.input.state; return {gear:i.gear, park:i.handbrake,speed:this.phys.speed,
      source:!!this.trolley?.powered || this.energy.powerScale>0, throttle:i.throttle};
  }
  cabAction(which) {
    if (this.paused || this.ended) return;
    if (which==='lv' && this.driverPower.phase==='aux' && this.trolley && this.trolley.mode!=='down') {
      this.ui.toast('集电杆未收妥','warn',2200); return;
    }
    const reason=this.driverPower.action(which,this.powerConditions());
    if (reason) this.ui.toast(reason,'warn',2200);
    else this.updateDisplay();
    this.refreshCab();
  }
  refreshCab(){
    this.ui.updateDriverPower?.(this.driverPower,this.input.state,this.difficulty);
  }
  toggleTrolleyPoles() {
    if (!this.trolley || this.paused || this.ended) return;
    if (!this.driverPower.lv) { this.ui.toast('低压电源未接通','warn',1900); return; }
    if (this.transfer) { this.ui.toast('空驶段使用车载电池', 'info', 2000); return; }
    if (!this.line.trolley) { this.ui.toast('本线未铺设架空线，使用车载电池', 'warn', 2000); return; }
    const pose = this.trolleyPose(), status = trolleyBoardStatus(this._trolleyBoards, pose, this.routeS);
    if(status.here)this._autoBoard=status.here; // A manual command owns this visit; the helper cannot countermand it.
    const message = this.trolley.command({ stopped:Math.abs(this.phys.speed) < .12, here:status.here,
      aligned:!!(status.here && this.trolleyContact(pose)?.connected) });
    if (message) this.ui.toast(message, 'warn', 2400);
    else this._polesUp = this.trolley.powered;
  }
  updateTrolley(dt, ud) {
    const t = this.trolley;
    if (!t) return;
    const pose = this.trolleyPose(), status = trolleyBoardStatus(this._trolleyBoards, pose, this.routeS);
    this._trolleyStatus = status;
    const stopped=Math.abs(this.phys.speed)<.12;
    // A parked bus can straddle the yellow marking without both heads reaching the wire pair.
    // Cache that expensive solve until the body or board really moves; the U key still verifies afresh.
    if (this.driverPower.lv && t.mode==='down' && stopped && status.here && this.difficulty!=='hard') {
      const old=this._boardContact;
      if (!old || old.board!==status.here || ['x','y','z','h','pitch','roll'].some(k=>Math.abs((old.pose[k]||0)-(pose[k]||0))>.0001))
        this._boardContact={board:status.here,pose,ok:!!this.trolleyContact(pose)?.connected};
      status.aligned=this._boardContact.ok;
    } else this._boardContact=null;
    if (!status.here) this._autoBoard=null;
    const assist=this.difficulty==='easy' && this.driverPower.ready && !this._poleDeparture && !this.transfer &&
      t.mode==='down' && stopped && status.here && this._autoBoard!==status.here && status.aligned &&
      (this.input?.state.throttle||0)<.03;
    if (assist) {
      if (this._assistAt!==status.here) { this._assistAt=status.here; this._assistDwell=0; }
      if ((this._assistDwell+=dt)>=1.0) {
        t.command({stopped:true,here:status.here,aligned:true}); this._autoBoard=status.here;
      }
    } else { this._assistAt=null; this._assistDwell=0; }
    const contact = (t.powered || t.mode === 'raising') ? this.trolleyContact(pose) : null;
    const event = t.step(dt, { stopped:Math.abs(this.phys.speed)<.15, here:status.here, contact });
    this._polesUp = t.powered;
    if (event === 'wired') this.ui.toast('双杆已搭线 · 线网供电', 'ok', 1900);
    if (event === 'dewired') this.ui.toast(this.difficulty==='hard'?'集电杆脱线 · 车载电池供电':'集电杆脱线 · 已切换车载电池，需到集电板重新升杆', 'warn', 3000);
    if (event === 'aborted') this.ui.toast(this.difficulty==='hard'?'升杆中止 · 停稳或对线条件未满足':'升杆中止 · 请在标线内停稳', 'warn', 2000);
    const u = t.progress * t.progress * (3 - 2*t.progress);
    const poles = t.held?.poles.map(p => ({pitch:.035 + (p.pitch-.035)*u, yaw:p.yaw*u}));
    ud.setPolePoses(poles, !!poles && t.progress > 0);
    if (this._poleDeparture && t.mode==='down') {
      const {kind,path}=this._poleDeparture; this._poleDeparture=null; this.startTransfer(kind,path);
    }
  }
  /** 架空线（线路车道中心上方）相对车身的横向偏移，车身左侧（局部 +x）为正 */
  wireLateral() {
    const P = this.geo.points, i = Math.min(P.length - 2, Math.max(0, this.routeIdx)), a = P[i], b = P[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
    // 线路右法向 (-dz/L, dx/L)；车在中心线右侧时，接触线位于车身左侧（局部 +x）
    return (this.phys.x - a.x) * (-dz / L) + (this.phys.z - a.z) * (dx / L);
  }
  /** 与 HUD 同步，约 4 Hz。偏航或倒车时不继续引导；停站后再开启转弯语音。 */
  turnAhead(inp = this.input?.state ?? this.input, lane = this.lane) {
    if (this._turnGuide?.geo !== this.geo) {
      this._turnGuide?.cancel();
      this._turnGuide = new BusTurnGuide(this.city, this.geo, !this.transfer && !!this.line.loop);
    }
    const p = this.geo.points[this.routeIdx], P = this.phys;
    const onLink = p?.node == null && lane?.inJunction == null;
    const wrongLink = onLink && p && lane && (lane.edge !== p.edge || lane.dirSign !== p.dirSign);
    const offRoute = this._turnOffset > 24 || (onLink && lane?.onRoad === false) ||
      (wrongLink && this._turnOffset > 5) || (onLink && p && Math.cos(P.h - p.h) < .1);
    const hidden = this.ended || this.paused || this.docked || this.doorOpen.some(Boolean) ||
      this.doorT.some(t => t > .02) || inp?.gear === 'R' || P.speed < -.15 || offRoute;
    let stopS = this.geo.stopAt[this.stopIdx]?.s;
    const { length, stopAt } = this.geo;
    if (!this.transfer && this.line.loop && this.routeS - stopS > length / 2) stopS += length;
    // 挑战只引导至该班最后一站；环线跨过接缝后也不能再显示第二圈的转弯。
    const limit = this.transfer ? this.geo.length : this.duty?.stops.at(-1)?.s ?? (!this.line.loop ? stopAt.at(-1)?.s :
      stopAt[0]?.s + (this.trips && this.routeS < length / 2 ? 0 : length));
    return this._turnGuide.update({ s: this.routeS, speed: P.speed, now: this.simT, front: (P.length || 0) / 2,
      limit, stopS, hidden, voice: this.settings.driverTurnVoice !== false && this.settings.voiceAnnounce !== false },
      this.ann);
  }
  /** 车辆相对某一站的里程差（>0 已过站）；环线按最短方向折算 */
  stopDelta(sa) {
    let d = this.routeS - sa.s;
    if (this.line.loop) { const L = this.geo.length || 0; if (L > 0) { if (d > L / 2) d -= L; else if (d < -L / 2) d += L; } }
    return d;
  }
  idxAt(s) { const P = this.geo.points; let i = 0; while (i < P.length - 1 && P[i + 1].s <= s) i++; return i; }
  pointAt(s) {
    const P = this.geo.points, i = this.idxAt(s), a = P[i], b = P[Math.min(P.length - 1, i + 1)];
    const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
    return { x: a.x + (b.x - a.x) * t, y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t, z: a.z + (b.z - a.z) * t, h: a.h, pitch: a.pitch || 0 };
  }
  /** 沿线路投影，更新 routeS；返回到线路的距离 */
  trackRoute(x, z, global = false) {
    const P = this.geo.points, n = P.length;
    let best = this.routeIdx, bd = Infinity;
    const scan = (i) => { const p = P[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2 + ((p.y || 0) - (this.phys.y || 0)) ** 2 * 4; if (d < bd) { bd = d; best = i; } };
    if (global) for (let i = 0; i < n; i++) scan(i);
    else for (let k = -15; k <= 40; k++) { let i = this.routeIdx + k; if (!this.transfer && this.line.loop) i = (i + n) % n; if (i >= 0 && i < n) scan(i); }
    if (!this.transfer && best < this.routeIdx - 2 && this.line.loop && this.routeIdx > n - 40 && best < 40) this.lapped = true;
    this.routeIdx = best;
    let segmentDist = Infinity;
    for (const i of [best - 1, best]) {
      if (i < 0 || i + 1 >= n) continue;
      const a = P[i], b = P[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, dy = 2 * ((b.y || 0) - (a.y || 0));
      const ox = x - a.x, oz = z - a.z, oy = 2 * ((this.phys.y || 0) - (a.y || 0));
      const t = Math.max(0, Math.min(1, (ox * dx + oz * dz + oy * dy) / (dx * dx + dz * dz + dy * dy || 1)));
      const d = (ox - t * dx) ** 2 + (oz - t * dz) ** 2 + (oy - t * dy) ** 2;
      if (d < segmentDist) { segmentDist = d; this.routeS = a.s + t * (b.s - a.s); }
    }
    this._turnOffset = Math.sqrt(segmentDist);
    return Math.sqrt(bd);
  }
  doorWorld(i) {
    const v = this.mesh.userData.doorLocal[i] || this.mesh.userData.doorLocal[0];
    return doorPoint(this.phys,this.type,i,v.z,this.phys.artAngle,v.x,v.y);
  }
  setRearCam(on) {
    if (on) {
      if (this.rig.mode !== 'rear') this._camBeforeRear = this.rig.mode;
      this.rig.mode = 'rear'; this.rig.lookYaw = 0; this.rig.lookPitch = 0; this.rig._init = false;
    } else if (this.rig.mode === 'rear') {
      this.rig.mode = this._camBeforeRear || 'driver'; this._camBeforeRear = null;
      this.rig.lookYaw = 0; this.rig.lookPitch = 0; this.rig._init = false;
    }
  }
  updateMirror(dt) {
    const mm = this.mesh.userData.mirror; if (!mm) return;
    const on = !!this.rig.inside;   // 低画质也保留后视镜（只是刷新更慢），否则镜框里是一块黑板
    mm.visible = on;
    if (on && this.camera) this.camera.layers.enable(MIRROR_LAYER);   // 地铁视图切换会改写相机层掩码，这里每帧保证镜面层开着
    if (!on) return;
    const plane=mm.geometry?.parameters;
    if(mm.isObject3D && mm.isMesh && mm.geometry?.type==='PlaneGeometry' && plane?.width===1 && plane.height===1
      && this.camera?.isPerspectiveCamera && !this.camera.isArrayCamera && !this.renderer.xr?.isPresenting){
      this.camera.updateWorldMatrix(true,false);mm.updateWorldMatrix(true,false);
      const vp=this._mirrorVP??=new THREE.Matrix4(),corner=this._mirrorPt??=new THREE.Vector4();
      vp.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse).multiply(mm.matrixWorld);
      let outside=127;
      for(let i=0;i<4;i++){
        const {x,y,z,w}=corner.set((i&1)?.5:-.5,(i&2)?.5:-.5,0,1).applyMatrix4(vp);
        if(!Number.isFinite(x+y+z+w)){outside=0;break;}
        outside&=(x<-w?1:0)|(x>w?2:0)|(y<-w?4:0)|(y>w?8:0)|(w<=0?16:0)|(z<-w?32:0)|(z>w?64:0);
      }
      if(outside){this.mirrorT=0;return false;}
    }
    this.mirrorT -= dt; if (this.mirrorT > 0) return;
    this.mirrorT = this._mirrorEvery ?? 0.14;
    const P = this.phys, back = P.length / 2 + 0.9;
    const eye = vehiclePoint(P, 0, 3.0, -back), target = vehiclePoint(P, 0, 0.8, -back - 28);
    this.mirrorCam.position.set(eye.x, eye.y, eye.z);
    this.mirrorCam.lookAt(target.x, target.y, target.z);
    const old = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.mirrorRT);
    try { renderWorld(this, this.mirrorCam); }
    finally { this.renderer.setRenderTarget(old); }
    return true;
  }
  updateRadar(obs, gear, dt) {
    const P = this.phys, fx = Math.sin(P.h), fz = Math.cos(P.h), rx = -fz, rz = fx;
    let front = null, rear = null, body;
    const parts=P.articulatedBodies();
    for (const o of obs) {
      if(parts){
        if(o.kind==='player')continue;
        const fd=heightOverlap(parts[0],o)?bumperGap(parts[0],o,1):Infinity;
        const rd=heightOverlap(parts[1],o)?bumperGap(parts[1],o,-1):Infinity;
        if(fd<Infinity)front=Math.min(front??Infinity,fd);
        if(rd<Infinity)rear=Math.min(rear??Infinity,rd);
        continue;
      }
      if (o.kind === 'player' || !heightOverlap(body ??= P.getOBB(), o)) continue;
      const dx = o.x - P.x, dz = o.z - P.z;
      const along = dx * fx + dz * fz, lat = dx * rx + dz * rz;
      if (Math.abs(lat) > P.width * 0.5 + (o.wid || 1) * 0.5 + 0.55) continue;
      const d = Math.max(0, Math.abs(along) - (P.length + (o.len || 2)) * 0.5);
      if (d > 12) continue;
      if (along >= 0) front = front == null ? d : Math.min(front, d);
      else rear = rear == null ? d : Math.min(rear, d);
    }
    const show = gear === 'R' || (front != null && front < 4.5) || (rear != null && rear < 4.5);
    this.radar = { front: front == null ? null : +front.toFixed(1), rear: rear == null ? null : +rear.toFixed(1), show };
    this._radarT -= dt;
    const minD = Math.min(front ?? 99, rear ?? 99);
    if (show && this._radarT <= 0 && minD < 2.6 && (gear === 'R' || Math.abs(P.speed) > 1)) {
      this.audio.playRadar?.(Math.max(0.12, 1 - minD / 2.6));
      this._radarT = minD < 1.2 ? 0.22 : minD < 1.9 ? 0.4 : 0.7;
    }
  }
  // 手动驾驶：NPC 按铃短暂打断屏幕轮播。司机的提示灯、乘客请求和实体铃状态不变。
  cabinBellNotice(nextId) {
    const id = nextId != null && this.passengers.bellStopOf(this.bus) === nextId ? nextId : null;
    if (this._cabinBellId !== id) { this._cabinBellId = id; this._cabinBellAt = this.simT; }
    return id != null && this.simT - this._cabinBellAt < 4;
  }
  updateDisplay() {
    if (!this.driverPower.lv) { this.mesh.userData.setDisplay({off:true}); this.mesh.userData.setInnerDisplay?.(''); return; }
    if (this.transfer) {
      this.mesh.userData.setDisplay(this.transfer.kind==='out' ? depotDisplay(this.line,null,!!this.transfer.boarding) : {off:true});
      this.mesh.userData.setInnerDisplay?.('空驶 · 暂停载客');
      return;
    }
    const at = this.geo.stopAt, ns = this.nextStopId();
    const info = {
      lineName: this.line.name,
      origin: this.stopName(at[0]?.stopId) || '始发站',
      destination: this.dirName(),
      loop: !!this.line.loop,
    };
    this.mesh.userData.setDisplay(info);
    if (!this.mesh.userData.updateCabin) this.mesh.userData.setInnerDisplay?.(ns != null ? `下一站：${this.stopName(ns)}` : '本线路服务已结束');
  }

  // ================= 输入 =================
  bindInput() {
    const I = this.input;
    I.on('cabPower', () => this.cabAction('lv'));
    I.on('cabStart', () => this.cabAction('start'));
    I.on('handbrake', () => this.refreshCab());
    I.on('trolleyPoles', () => this.toggleTrolleyPoles());
    I.on('frontDoor', () => this.toggleDoor(0));
    I.on('rearDoor', () => this.toggleDoor(this.doorCount > 1 ? 1 : 0));
    I.on('horn', (on) => {
      this.audio.playHorn(!!on);
      if (on && this.traffic && this.traffic.onPlayerHorn) {
        this.traffic.onPlayerHorn({ x: this.phys.x, y: this.phys.y || 0, z: this.phys.z, h: this.phys.h, speed: this.phys.speed, len: this.type.length, wid: this.type.width });
      }
    });
    I.on('camera', () => { const m = this.rig.next(); this.ui.toast(CAM_LABEL[m], 'info', 1200); });
    I.on('map', () => this.ui.toggleMap());
    // Esc：大地图开着时先关地图，否则暂停 / 继续
    I.on('pause', () => { if (this.ui.cockpitOpen || this.ui.layers?.settings) return; if (!this.paused && this.ui.mapBig) { this.ui.toggleMap(false); return; } this.togglePause(); });
    I.on('indicatorL', (v) => { if (v === 'left') this._indOn.left = this.simT; });
    I.on('indicatorR', (v) => { if (v === 'right') this._indOn.right = this.simT; });
    // 换挡已经过了联锁（canShift）才会走到这里；被拒绝的走 gearDenied
    I.on('gear', (g) => {
      this.refreshCab();
      if (g === 'R') { this._turnGuide?.cancel(); this.setRearCam(true); }
      else if (this.rig.mode === 'rear' && this._camBeforeRear) this.setRearCam(false);
    });
    I.on('gearDenied', (why) => this.ui.toast(why, 'warn', 1500));
    I.on('zoom', (d) => this.rig.zoomBy(d));
    I.on('help', () => this.ui.toggleKeyHelp?.());
    I.on('lights', (m) => { this.lightMode = m; this.ui.toast({ auto: '车灯：自动', on: '车灯：开', off: '车灯：关' }[m], 'info', 1200); });
    I.on('rearCam', () => {
      if (this.rig.mode === 'rear') { this.setRearCam(false); this.ui.toast('退出倒车影像', 'info', 1100); }
      else { this.setRearCam(true); this.ui.toast('倒车影像', 'info', 1100); }
    });
  }
  /**
   * 换挡联锁（修复轮 2 · B01）。D ↔ R 要停稳（车速不超过 0.5 m/s）；空挡随时能挂。
   * 返回 true 允许，否则返回提示文字。键盘、触屏、手柄都经过 Input.shift() 走到这里。
   */
  canShift(from, to) {
    if (this.paused || this.ended) return '暂停中不能换挡';
    if (this.driverPower && !this.driverPower.ready && to !== 'N') return '牵引系统未就绪';
    const v = this.phys.speed;
    if (to === 'R' && v > 0.5) return '停稳后再挂倒挡';
    if (to === 'D' && v < -0.5) return '停稳后再挂前进挡';
    return true;
  }
  /** 时刻表：从 startT（秒）起算，s0 为发车位置的里程。每一趟都重建，所以环线第二圈、折返后的回程同样考核准点（S28） */
  buildSchedule(startT, s0 = 0) {
    const sa = this.geo.stopAt;
    this.schedule = scheduleFor(sa.map(a => ({ s: Math.max(0, a.s - s0) })), startT);
    // 环线跑完一圈回到首站的计划时刻
    this.scheduleLoopEnd = this.line.loop ? startT + Math.max(0, (this.geo.length || 0) - s0) / 7 + sa.length * 20 : null;
  }
  toggleDoor(i) {
    if (this.paused || this.ended) return;
    if (this.transfer) {
      const t=this.transfer, p=t.depot?.boarding, P=this.phys;
      if (t.kind==='out' && p && i===0 && (t.boarding || !t.boarded && this.type.length<=12.3 &&
        Math.abs(P.speed)<.35 && Math.hypot(P.x-p.x,P.z-p.z)<1.25 && Math.cos(P.h-p.h)>.97)) {
        t.boarding=!t.boarding; this.doorOpen[0]=t.boarding;
        if (t.boarding) {
          this.passengers.beginDepotBoarding(this.bus,t.target.id,p);
          this.audio.playDoorOpen();
        } else {
          t.boarded=true;
          this.passengers.endDepotBoarding(this.bus); this.audio.playDoorClose(true);
        }
        this.updateDisplay(); return;
      }
      this.ui.toast(t.kind==='out' && p ? '可在场站候车区标线内停稳，开前门上客' : '空驶中，暂不开放车门', 'info', 2000);
      return;
    }
    const open = !this.doorOpen[i];
    // A door request is not a brake application. Discard a moving open request before
    // changing any leaf, playing a cue, or starting a stop; it is never replayed later.
    if (open && Math.abs(this.phys.speed) > 0.5) {
      this.ui.toast('请停稳后再开门', 'info', 1400);
      return;
    }
    this.doorOpen[i] = open;
    // 三门车（铰接）：后门键同时控制中门和后门
    if (i === 1) for (let k = 2; k < this.doorCount; k++) this.doorOpen[k] = open;
    if (open) {
      this.audio.playDoorOpen();
      this.onDoorsOpened();
    } else {
      this.audio.playDoorClose(!this.doorOpen.some(Boolean));
      if (!this.doorOpen.some(Boolean)) {
        if (this.docked?.arrived && !this.docked.terminal) this.ann.announceDoorClosing(this.line, this.city.stops[this.docked.stopId]);
        this.passengers.busDoors(this.bus, false);
      }
    }
  }
  anyDoorOpen() { return this.doorOpen.some(Boolean) || this.doorT.some(t => t > 0.02); }
  onDoorsOpened() {
    const sa = this.geo.stopAt[this.stopIdx];
    if (this.dockOk && sa && (!this.docked || this.docked.stopId !== sa.stopId)) {
      const terminal = this.isTerminalIdx(this.stopIdx);
      const stop = this.city.stops[sa.stopId], nextSlot = this.geo.stopAt[this.stopIdx + 1];
      const nextName = this.stopName(nextSlot ? nextSlot.stopId : (this.line.loop ? this.geo.stopAt[0]?.stopId : null));
      this.docked = { stopId: sa.stopId, idx: this.stopIdx, terminal, arrived: true, dwellDone: false, dockX:this.phys.x, dockZ:this.phys.z };
      this.passengers.busArrive(this.bus, sa.stopId, this.line.id);
      // 一次停靠只选一个广播声场：车外说线路方向，车内说站名与换乘。
      const transfers = this.transfersOf(sa.stopId);
      if (terminal) this.ann.announceTerminalDetailed(stop?.name || '', this.line.name, this.line, stop, transfers);
      else if (this.rig?.inside === false) this.ann.announceArriveExterior(this.line.name, this.dirName(), this.line, stop, { rev: this.rev });
      else this.ann.announceArriveInterior(stop?.name || '', this.line.name, nextName, transfers, stop, this.line);
      // 准点：每一趟都考核；环线回到首站用“跑完一圈”的计划时刻
      const plan = terminal && this.line.loop ? this.scheduleLoopEnd : this.schedule[this.stopIdx];
      if (plan != null) {
        this.onTimeDelta = this.simT - plan;
        this.scoring.arrival(this.onTimeDelta);
      }
      // 开门只记录到站时间；实际服务要等上下客完成、关门离站再结算。
    } else if (!this.docked && sa && Math.abs(this.stopDelta(sa)) < 30) {
      // 停稳但没停在站台旁：同一次进站只扣一次。
      const gate = this.stopIdx + ':' + this.trips;
      if (this._dockFarGate !== gate) { this._dockFarGate = gate; this.scoring.penalize('dockFar', '停靠距站台过远', 2, 5); }
    }
    if (this.docked) {
      if (this.docked.terminal) {
        // 终点站：全体乘客从各车门依次下车（以前是开门瞬间清空）
        this.passengers.busTerminalAlight(this.bus);
        this.docked.dwellDone = false;
        if (this.bus.passengers.length) this.ui.toast('终点站 · 等待乘客全部下车', 'info', 2600);
      }
    }
  }
  transfersOf(stopId) {
    const minute = Math.floor(this.tod * 60);
    const cache = this._transferCache;
    if (cache?.stopId === stopId && cache.minute === minute) return cache.names;
    const names = busTransfers(this.city, stopId, this.line.id, this.tod).slice(0, 4);
    this._transferCache = { stopId, minute, names };
    return names;
  }
  /** 只改暂停状态（声音、时钟），不动界面。界面上的“继续”按钮走这里 */
  setPaused(v) {
    if (this.ended || this._serviceChoice && !v) return;
    const wasPaused=!!this.paused, next=!!v;
    // An input-triggered pause between presented frames owns all active
    // wall time up to that point. Keep it as ordinary fixed-step debt, and
    // put the control release at that frontier, not at the start of debt.
    if(next&&!wasPaused&&this.input?.history&&!this._inputFrameScope){
      const raw=this.clock.getDelta(),now=performance.now(),sim=this.simClock??=new SimTickClock();
      const scale=this._inspectRate??1,front=sim.ticks*SIM_DT+sim.pendingSeconds;
      this.input.admitHistory(raw,now,scale,front,sim.ticks*SIM_DT);
      sim.advance(raw*scale,()=>false);
    }
    this.paused = next;
    if (this.paused) {
      if(!wasPaused)this.input.pauseHistory?.();
      this.input.releaseControls({pause:true}); this._turnGuide?.cancel();
    }
    if (this.paused) this.audio.playHorn(false);
    else { this.clock.getDelta();if(wasPaused)this.input.resumeHistory?.(); }
    this.ann.setPaused?.(this.paused);
    if (this.paused) this.safetyWarnings.stop();
    this.audio.setPaused?.(this.paused);   // 暂停时挂起音频（U16）：以前只关喇叭，电机声、雨声、报站都还在响
  }
  togglePause(force) {
    if (this.ended || this._serviceChoice) return;
    this.setPaused(force ?? !this.paused);
    if (this.paused) this.ui.showPause(); else this.ui.hidePause(false);
  }

  // ================= 每帧 =================
  frame() {
    const raw = this.clock.getDelta(), inputNow=performance.now(), dt = Math.min(raw, 0.1);
    // FPS：用没有钳制过的帧间隔。以前用钳到 0.1 s 的 dt 算，读数最低只能是 10，自动画质在 10 fps 以下也分不出快慢（B09）
    this.fpsAcc += raw; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; if (!this.paused) {scaleStep(this,this.fps);this.autoQuality(0.5);} }
    const buildBudget=new FrameBuildBudget().share(this);
    this.world?.beginVisualFrame?.(buildBudget);
    this.metroView?.beginVisualFrame?.(buildBudget);
    this.traffic?.beginVisualFrame?.(buildBudget);
    this.passengers?.beginVisualFrame?.();
    const sim = this.simClock ??= new SimTickClock(), wasActive=!this.paused && !this.ended && !this._serviceChoice;
    const rate=this._inspectRate??1;
    // Map queued input to the real active timeline, before any historical
    // physics tick is repaid. The pad sample taken below is at the current
    // frontier, never the oldest pending frame.
    if(wasActive&&this.input?.history)this.input.admitHistory(raw,inputNow,rate,sim.ticks*SIM_DT+sim.pendingSeconds,sim.ticks*SIM_DT);
    this._inputFrameScope=true;let active=wasActive;
    try{
      if (!this.ended && !this._serviceChoice) this.input.pollPad(dt);   // pad can resume; never replay paused wall time
      active = !this.paused && !this.ended && !this._serviceChoice;
      this.input.history?.mapWaiting();
      if (wasActive && active) sim.advance(raw*rate, tick => {
        if (this.paused || this.ended || this._serviceChoice) return false;
        try{
          this.input.beginHistoryStep?.(sim.ticks*SIM_DT);
          this.update(tick);
        }finally{this.input.endHistoryStep?.();}
        if (this.metroView && !this.paused && !this.ended)
          this.metroOps.update(tick, { clockOwner:false, timeOfDay:this.tod, focus:{x:this.phys.x,z:this.phys.z}, wet:this.weather==='rain' });
      });
      // A pad Start press can pause inside this presentation before the
      // callback runs. The admitted active interval is still real debt.
      else if(wasActive&&this.input?.history)sim.advance(raw*rate,()=>false);
    }finally{this._inputFrameScope=false;}
    this.world?.finishVisualFrame?.();
    this.traffic?.finishVisualFrame?.();
    this.passengers?.finishVisualFrame?.();
    sim.display(this,!active || this.paused || this.ended);
    this.rig.update(this.paused ? 0 : dt, this.phys, this.mesh, this.phys.steerAngle);
    try { if (this.metroView && !this.paused && !this.ended) this.metroView.update(dt,this.camera,this.tod); }
    finally { this.metroView?.finishVisualFrame?.(); }
    // 等地铁与相机更新完再画镜面，两次渲染间没有物体运动。仅当场景层一致
    // （不投影的镜面层除外）时，主镜头可直接复用本帧刚算出的太阳阴影。
    this.world?.updateMobileShadows?.(dt);
    // A stationary driver alternates the same main, rear and shadow views.
    // Never retain / compute alternate prefixes during moving or exterior
    // views, and never leak the opt-in across a render error or mode switch.
    const prefixScope = setStaticPrefixMemo(!this._inspectCamera && !!this.rig.inside && !!this.mesh.userData.mirror && Math.abs(this.phys.speed) <= .05);
    try {
      const mirrored = active && !this._inspectCamera && this.updateMirror(dt);
      const r = this.renderer, scene = this.scene;
      if(this._inspectCamera){renderWorld(this,this._inspectCamera());return;}
      if (!mirrored) { renderWorld(this, this.camera); return; }
      const oldMatrices = scene.matrixWorldAutoUpdate, oldShadows = r.shadowMap.autoUpdate;
      scene.matrixWorldAutoUpdate = false;
      if ((this.camera.layers.mask & ~(1 << MIRROR_LAYER)) === this.mirrorCam.layers.mask) r.shadowMap.autoUpdate = false;
      try { renderWorld(this, this.camera); }
      finally { scene.matrixWorldAutoUpdate = oldMatrices; r.shadowMap.autoUpdate = oldShadows; }
    } finally { setStaticPrefixMemo(prefixScope); }
  }
  autoQuality(dt) { autoQualityStep(this, this.fps, dt, (t) => this.ui.toast(t, 'info', 1500)); }

  update(dt) {
    const S = this.settings, city = this.city, P = this.phys;
    this.simT += dt;
    this.scoring.tick(dt);
    // 时间/天气
    if (this.timeAuto) this.tod = (this.tod + dt * (S.timeScale || 4) / 3600) % 24;
    if (this.weatherAuto && (this.weatherT -= dt) < 0) {
      this.weatherT = 240 + Math.random() * 480;
      const w = WEATHERS[Math.floor(Math.random() * WEATHERS.length)];
      if (w !== this.weather) { this.setWeather(w); this.ui.toast({ clear: '天气转晴', cloudy: '转阴', rain: '开始下雨，路面湿滑', fog: '起雾了，注意视距' }[w], 'info'); }
    }
    const grip = this.weather === 'rain' ? 0.7 : 1;
    // 输入
    const inp = this.input.update(dt);
    { const lk = this.input.consumePadLook(); if (lk.x || lk.y) this.rig.lookBy(lk.x * 620, lk.y * 420); }   // 手柄右摇杆环视
    if (inp.indicator === 'left' || inp.indicator === 'right') this._indOn[inp.indicator] = this.simT;
    const powerMsg=this.driverPower.phase==='check' && this.driverPower.step(dt,this.powerConditions());
    if (powerMsg) this.ui.toast(powerMsg,'warn',2100);
    const doorsOpen = this.anyDoorOpen();
    // 自动驻车：停稳后自动拉手刹，踩油门立即释放
    if (this.settings.autoHold !== false && inp.gear !== 'N' && inp.throttle < 0.03) {
      if (Math.abs(P.speed) < 0.25) { this._ahT += dt; if (this._ahT > 0.35) this._ahOn = true; }
      else { this._ahT = 0; this._ahOn = false; }
    } else { this._ahT = 0; this._ahOn = false; }
    this.autoHold = this._ahOn;
    if (this.autoHold && !this._ahToast) { this._ahToast = true; this.ui.toast('自动手刹', 'info', 1400); }
    const ctrl = { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, handbrake: inp.handbrake || this.autoHold, gear: inp.gear };
    if (doorsOpen) { ctrl.throttle = 0; ctrl.brake = Math.max(ctrl.brake, 0.3); } // 车门联锁
    if (!this.driverPower.ready) { ctrl.throttle=0; ctrl.gear='N'; }
    if (this._poleDeparture || this.trolley?.mode === 'raising') { ctrl.throttle = 0; ctrl.handbrake = true; }
    const ln0 = followRoad(city, P);
    const e0 = city.edges[ln0.edge];
    P.step(dt, ctrl, { grip, loadMass: this.bus.passengers.length * 65, rough: !!e0.rough, pitch: P.pitch, powerScale: doorsOpen || !this.driverPower.ready ? 0 : this.trolley?.powered ? 1 : this.energy.powerScale * (this.trolley ? .72 : 1) });
    followRoad(city, P);
    // 撞到高架 / 匝道边缘的护栏（S26）：有提示和声音，不另扣分（掉速已经是惩罚）
    if (P.railHit) { P.railHit = false; if (this.simT - (this._railT ?? -99) > 1.5) { this._railT = this.simT; this.ui.violation('撞到护栏', 1500); this.audio.playCollision(0.6); } }
    this.distance += Math.abs(P.speed) * dt;
    this.updateEnergy(dt);
    // 碰撞
    const obs = this.traffic.obstaclesNear(P.x, P.z, P.def.artic?32:20);
    this.world.busDepots?.addObstacles(P.x,P.z,P.def.artic?26:14,obs);
    obs.push(...roadBarriers(city, P.x, P.z, 24, P.y));
    const hit = P.collideWith(obs);
    this.updateRadar(obs, inp.gear, dt);
    if (hit > 0.6) {
      this.audio.playCollision(Math.min(1, hit / 8));
      // 行人类型不代表违法。信号控制的行人只在获准时起步，过街中途变灯也不能倒推闯灯。
      const col = P.lastCollision;
      const ref = col && col.obb && col.obb.ref;
      if(ref && 'panic' in ref){ref.panic=Math.max(ref.panic||0,1.4);ref._impactAt=this.traffic.time;}
      const pedestrian = ref?.kind === 'ped' || col?.kind === 'ped';
      const aiFault = !pedestrian && col && this.traffic.isAiFault(col.obb, { x: P.x, z: P.z, h: P.h, speed: P.speed, wid: P.width });
      if (aiFault) {
        if (this.simT - (this._faultToastT ?? -99) > 5) { this._faultToastT = this.simT; this.ui.toast('对方全责', 'ok', 1800); }
      } else this.scoring.collision(hit);
    }
    const ln = followRoad(city, P), e = city.edges[ln.edge];
    this.lane = ln;
    // 同步 bus 对象 / mesh
    Object.assign(this.bus, { x: P.x, y: P.y, z: P.z, h: P.h, pitch: P.pitch });
    this.mesh.position.set(P.x, (P.y || 0) + (P.bump || 0) * 0.03, P.z);
    this.mesh.rotation.order = 'YXZ';
    // 车身悬挂姿态（仅视觉）：转弯外倾、制动点头、起步后仰，二阶弹簧带一点回弹（停稳时的“点头”）
    {
      const sdt = Math.min(0.05, Math.max(0.001, dt || 0.016));
      const bodyFlex = P.ride?.comfort ?? 1;
      const tgtR = Math.max(-0.046, Math.min(0.046, (P.latAccel || 0) * 0.011 * bodyFlex));
      const tgtP = Math.max(-0.022, Math.min(0.022, -(P.accel || 0) * 0.0065 * bodyFlex));
      const K = 34, C = 6.5;   // 固有频率约 0.93 Hz，阻尼比约 0.56
      this._rollV = (this._rollV || 0) + (K * (tgtR - (this._roll || 0)) - C * (this._rollV || 0)) * sdt; this._roll = (this._roll || 0) + this._rollV * sdt;
      this._dipV = (this._dipV || 0) + (K * (tgtP - (this._dip || 0)) - C * (this._dipV || 0)) * sdt; this._dip = (this._dip || 0) + this._dipV * sdt;
      if (!Number.isFinite(this._roll) || !Number.isFinite(this._dip)) { this._roll = this._dip = this._rollV = this._dipV = 0; }
    }
    this.mesh.rotation.set(-(P.pitch || 0) + (this._dip || 0), P.h, this._roll || 0);
    const ud = this.mesh.userData;
    ud.setWheels(P.steerAngle, P.rollDist);
    if (ud.setArticulation) ud.setArticulation(P.artAngle);
    this.trackRoute(P.x, P.z);
    if (this.transfer && this._turnOffset > 22 && this.simT >= (this._retrackT||0)) {
      this.trackRoute(P.x, P.z, true); this._retrackT=this.simT+.5;
    }
    this.updateTrolley(dt, ud);
    ud.stopBell?.update(this.doorT[1]<.01 && this.passengers.bellStopOf(this.bus) != null, dt);
    if (ud.setPassengers) ud.setPassengers(this.bus.passengers.length - (this.bus.cabinLeaving || 0), (this.line.id + 1) * 19, this.bus);
    const dk = this.docked, sa2 = this.geo.stopAt[this.stopIdx], open = this.doorOpen.some(Boolean);
    if (ud.updateCabin) {
      let mode = 'run';
      const term = this.isTerminalIdx(this.stopIdx) || (dk && dk.terminal);
      if (open && dk) mode = term ? 'terminal' : 'dwell';
      else if (!open && this.doorT.some(v => v > .03)) mode = 'doors';
      else if (dk) mode = term ? 'terminal' : 'dwell';
      else if (sa2) { const dd = -this.stopDelta(sa2); if (dd < 100 && dd > -12) mode = term ? 'terminal' : 'arrive'; }
      ud.updateCabin({ line: this.line.name, color: this.line.color, dest: this.dirName(), loop: !!this.line.loop,
        next: sa2 ? this.stopName(sa2.stopId) : '', cur: dk ? this.stopName(dk.stopId) : '', mode: this.transfer || !this.driverPower.lv ? 'off' : mode,
        bell: this.cabinBellNotice(sa2?.stopId),
        routeStops: this.seqNames, routeIndex: this.stopIdx,
        date: this.traffic.screenCalendar.date(this.tod, this.timeAuto), tod: this.tod, weather: this.weather,
        load: this.bus.passengers.length / Math.max(1, this.bus.capacity), doorsOpen: open }, dt, this.rig.inside);
    }
    for (let i = 0; i < this.doorCount; i++) {
      const tgt = this.doorOpen[i] ? 1 : 0;
      const t = this.doorT[i] + Math.sign(tgt - this.doorT[i]) * Math.min(Math.abs(tgt - this.doorT[i]), dt * 1.4);
      if (t !== this.doorT[i]) { this.doorT[i] = t; ud.setDoor(i, t); }
    }
    this.updateLights(inp, ctrl);
    ud.updateDisplays?.(dt);
    this.world.setCameraTarget(this.mesh.position);

    if (this.docked) this.passengers.busDoors(this.bus, this.doorT.map((t, i) => this.doorOpen[i] && t >= 0.85));
    if (this.transfer?.boarding) this.passengers.busDoors(this.bus,[this.doorT[0]>=.88]);
    if (this.transfer) this.updateTransfer(ln);
    else if (!this._poleDeparture) this.operations(dt, ln, doorsOpen);
    if (this.ended || this._serviceChoice) return;
    if (!this.transfer?.depot || ln.onRoad || ln.inJunction != null) this.violations(dt, ln, e, inp);
    else { this.lastLane=null; this.junctionIn=null; this.curLimit=10; }
    this.scoring.comfort(dt, P.accel, P.latAccel, this.bus.passengers.length);
    // 先结算离站这一帧的违章及舒适度，再保存任务成绩。
    if (this._dutyFinishPending) { this.end(); return; }

    // 世界与系统：红灯快速模式下，信号相位、倒计时与车辆通行一起加速
    if (S.signalFast) {
      const sig = this.signalAhead(ln, e);
      const f = sig && sig.color === 'red' ? (sig.remain > 30 ? 3 : sig.remain > 10 ? 2 : 1) : 1;
      this.signals.setTimeScale(f);
    } else this.signals.setTimeScale(1);
    // 公交信号优先：每 0.5 秒检查一次前方 200m 内的路口，严格条件见 traffic._tspTry
    this._tspT = (this._tspT || 0) - dt;
    if (!this.transfer && this._tspT <= 0 && ln.inJunction == null) {
      this._tspT = 0.5;
      const node = ln.dirSign > 0 ? e.b : e.a;
      if (this.signals.isSignalized(node)) {
        const dLine = this.city.usableLength(e) - ln.s - 0.5 * (this.type.length || 12) - 0.3;
        if (dLine > 8 && dLine <= 200) {
          const ext = this.traffic.playerBusPriority({ speed: P.speed, len: this.type.length || 12, h: P.h }, node, e.id, dLine);
          if (ext > 0) this._tspToast = this.simT;
        }
      }
    }
    this.signals.update(dt);
    const env = { timeOfDay: this.tod, weather: this.weather, signals: this.signals };
    this.world.update(dt, env);
    const player = { x: P.x, y: P.y, pitch: P.pitch, height: P.height, z: P.z, h: P.h, speed: P.speed, lateralVel: P.lateralVel, len: P.length, wid: P.width, indicator: inp.indicator };
    if(P.def.artic)player.bodyParts=P.articulatedBodies();
    this.traffic.update(dt, { player, depotBoarding:true, timeOfDay: this.tod, weather: this.weather, grip, audio: this.audio, passengers: this.passengers, onEvent: (ev) => this.onTrafficEvent(ev) });
    this.world.syncDepotVisuals(dt);
    this.world.syncPlatformGates(this.traffic.buses,this.bus,this.docked?.stopId,this.doorT);
    this.passengers.update(dt, { timeOfDay: this.tod, weather: this.weather, player, buses: [this.bus, ...this.traffic.getBuses()], onEvent: (ev) => this.onPaxEvent(ev) });
    this._arrivalBoardT = (this._arrivalBoardT || 0) - dt;
    if (this._arrivalBoardT <= 0) {
      this._arrivalBoardT = 3;
      // 驾驶模式在末站离站时就重置站序，车辆里程则要到环线接缝才重置。
      const nextLap = !this.transfer && this.line.loop && this.stopIdx === 0 && this.routeS - this.geo.stopAt[0].s > this.geo.length / 2;
      const playerBus = { id: 'player', line: this.line, lineId: this.line.id, geo: this.geo, s: this.routeS, stopIdx: nextLap ? this.geo.stopAt.length : this.stopIdx,
        state: this.docked ? 'dwell' : 'drive', curStop: this.docked?.stopId ?? null, doorT: Math.max(0, ...this.doorT), v: Math.abs(P.speed), rev: this.rev };
      this.world.updateArrivalBoards({ arrivals: predictStopArrivals(city, this.transfer ? this.traffic.getBuses() : [...this.traffic.getBuses(), playerBus]),
        tod: this.tod, weather: this.weather, simT: this.simT, timeScale: S.timeScale || 4 });
    }
    this.audio.update({ speed: P.speed, motorLoad: P.motorLoad, motorRpm: P.motorRpm, regen: P.regen, inside: this.rig.inside, rough: !!e.rough, bump: P.bump, latAccel: P.latAccel, indicator: inp.indicator, indicatorBlink: this.blink, bus: this.driverPower.lv, ready:this.driverPower.ready, drive: this.type && this.type.drive, soundProfile:this.type?.soundProfile, tractionEffort:ctrl.throttle, brakeEffort:ctrl.brake, doorProgress:this.doorT[0], doorDt:dt, poles: this._polesUp !== false, doorsMoving: this.doorT.some((v, i) => v > 0.02 && v < 0.98) });
    this.audio.updateScene?.(dt, { mode: 'busDriver', listener: P, camera: this.camera, cabin: this.rig.inside,
      trams: this.traffic.trams, buses: this.traffic.buses, occupied: this.bus, cars: this.traffic.cars.length, hour: this.tod, wet: this.weather === 'rain' });
    this.safetyWarnings.update(dt, { speed: P.speed, indicator: inp.indicator, reversing: inp.gear === 'R', inside: this.rig.inside,
      limit: this.curLimit || busSpeedLimit(e.speedLimit, this.type),
      service: !this.transfer && !this.docked && this._turnOffset < 15 ? this : null, buses: this.traffic.buses });
    ud.setInteriorVisible(this.rig.mode !== 'top');

    // HUD（低频部分）
    this.dashT -= dt;
    if (this.dashT < 0) { this.dashT = 0.25; this.hud(inp, ln, e); }
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.1; this.ui.drawMinimap(this._mapFn || (this._mapFn = (ctx, w, h, big, view) => this.drawMap(ctx, w, h, big, view))); }
  }

  // ================= 能量 =================
  /** 电量 / 油量 / 氢量（S25）：低于 15% 报警，低于 8% 限功率，耗尽断牵引，停下后按“抛锚”结算 */
  updateEnergy(dt) {
    const E = this.energy, P = this.phys;
    const changed = E.step(dt, P.energyKWh, { auxOn:this.driverPower.lv, weather: this.weather, timeOfDay: this.tod, onWire: !!(this.line.trolley && this._polesUp), lights: this.lightsOn });
    if (changed && E.level !== 'ok' && this._lowWarned !== E.level) {
      this._lowWarned = E.level;
      const nm = ENERGY_LABEL[E.kind];
      if (E.level === 'low') this.ui.toast(`${nm}不足 15%，请尽快完成本趟`, 'warn', 4000);
      else if (E.level === 'limp') this.ui.toast(`${nm}不足 8%，动力已受限`, 'warn', 4500);
      else if (E.level === 'empty') this.ui.toast(`${ENERGY_EMPTY[E.kind]}，动力中断`, 'error', 5000);
    }
    if (E.level === 'empty' && !this._stranded && Math.abs(P.speed) < 0.3 &&
        !this._polesUp && this.trolley?.mode !== 'raising' && !this._trolleyStatus?.here) {
      this._stranded = true;
      this.scoring.penalize('stranded', `${ENERGY_EMPTY[E.kind]}，车辆抛锚`, 20, 0);
      this.scoring.satisfaction = Math.max(0, this.scoring.satisfaction - 30);
      setTimeout(() => { if (!this.ended) this.end(); }, 2600);
    }
  }

  // ================= 运营 =================
  /** 按当前车速提前预报；刚载入、空车未到始发站时不叫人按铃。 */
  preAnnounce() {
    if (this.ended || this.docked || (this._firstDeparture && !this.trips && this.stopIdx === 0)) return;
    const sa = this.geo.stopAt[this.stopIdx]; if (!sa) return;
    const key = this.trips + ':' + this.stopIdx;
    if (this._preAnnKey === key) return;
    const d = -this.stopDelta(sa);
    if (d > 0 && d <= busApproachDistance(this.phys.speed)) {
      this._preAnnKey = key; this._departPending = false;
      const nm = this.stopName(sa.stopId);
      this.ann.announceNext(nm, this.line.name, this.dirName(), this.isTerminalIdx(this.stopIdx), this.line);
    }
  }
  /** 出站报站：离开站点 28m 后播报 */
  departAnnounceCheck() {
    if (!this._departPending) return;
    if (clearedBusStop(this._departRouteS, this.routeS, this.line.loop, this.geo.length)) {
      this._departPending = false;
      const info = this._departInfo || {};
      if (info.first) this.ann.announceFirstDepart(info.next, this.line.name, info.origin, info.dest, this.line);
      else this.ann.announceDepartDetailed(info.next, this.line.name, this.line);
    }
  }
  operations(dt, ln, doorsOpen) {
    const P = this.phys, sa = this.geo.stopAt[this.stopIdx];
    const speed = Math.abs(P.speed);
    this.preAnnounce();
    this.departAnnounceCheck();
    if (this.tourNarrator && sa && !this.docked && !doorsOpen && !this._departPending && !this._firstDeparture &&
        !this.ended && this._preAnnKey !== this.trips + ':' + this.stopIdx && this._turnOffset < 15 &&
        !this.safetyWarnings?.kind && this.input?.state?.gear !== 'R') {
      this.tourNarrator.update(this.ann, this.stopIdx, this.trips, -this.stopDelta(sa), P.speed, this.simT, busApproachDistance(P.speed));
    }
    this.dockOk = false;
    if (sa) {
      const st = this.city.stops[sa.stopId], e = this.city.edges[st.edge];
      const d = this.stopDelta(sa);
      // 复用 scoring.dockState：按难度与车长适当放宽，同时允许在前方有 AI 公交停站时顺次停入后方泊位
      let berthOffset = 0;
      if (this.traffic && this.traffic.stopBerthOffsetFor) {
        berthOffset = this.traffic.stopBerthOffsetFor(sa.stopId, { id: 'player', lineId: this.line.id, front: this.bus.doorLocalZ?.[0] ?? this.type.length / 2 - 1.2, s: this.routeS, stopS: sa.s, length: this.type.length || 12 });
      }
      const dk0 = dockState({ routeS: sa.s + d, stopS: sa.s, speed, lateral: ln.lateral, laneIdx: ln.laneIdx, lanes: e.lanes, busLength: this.type.length, difficulty: this.difficulty });
      const dkB = berthOffset ? dockState({ routeS: sa.s + d, stopS: sa.s, speed, lateral: ln.lateral, laneIdx: ln.laneIdx, lanes: e.lanes, busLength: this.type.length, berthOffset, difficulty: this.difficulty }) : null;
      const laneH = Math.atan2(e.dir.x * st.dirSign, e.dir.z * st.dirSign);
      const sameSide = ln.onRoad && ln.edge === st.edge && ln.dirSign === st.dirSign &&
        Math.abs(angDiff(P.h, laneH)) < Math.PI / 3;
      this.dockOk = sameSide && (dk0.ok || !!(dkB && dkB.ok));
      const missDist = Math.max(20, (this.difficulty === 'easy' ? 22 : this.difficulty === 'hard' ? 18 : 20) + Math.max(0, (this.type.length || 12) - 12) * 0.5);
      // 飞站 / 漏站；终点站错过时不强行折返/刷漏站，允许倒车回站
      if (!this.docked && d > missDist) {
        if (this.isTerminalIdx(this.stopIdx)) {
          if (!this._terminalWarned) { this._terminalWarned = true; this.ui.toast('已过终点站，请倒车回站', 'warn', 3500); }
          return;
        }
        const waiting = this.passengers.waitingAt(sa.stopId, this.line.id);
        const ob = this.passengers.onboardStats(this.bus, sa.stopId);
        // 防刷：正常行驶不可能 4 秒内连漏两站，那是线路定位跳变，只同步站序不扣分
        const flood = this.simT - (this._lastMissT ?? -99) < 4;
        this._lastMissT = this.simT;
        if (flood) { /* 只同步 */ }
        else if (skipVerdict(waiting, ob.wantStop, ob) === 'ok') {
          const full = ob.count >= ob.capacity && waiting > 0;
          this.ui.toast(full ? `${st.name}：车已满员且无人下车，直接通过` : `${st.name}：无人上下`, 'info', 1800);
        } else { this.scoring.penalize('miss' + this.stopIdx + '_' + this.trips, '漏站：' + st.name, 6, 0); this.scoring.satisfaction = Math.max(0, this.scoring.satisfaction - 5); }
        const next = this.geo.stopAt[this.stopIdx + 1] ?? (this.line.loop ? this.geo.stopAt[0] : null);
        this.passengers.missedAlighters(this.bus, sa.stopId, next?.stopId);
        if (this.finishDutySection(false)) return;
        this.advanceStop(false);
        // 飞站 / 越站后照常预报下一站
        const nx = this.geo.stopAt[this.stopIdx];
        if (!flood && nx && !this.ended) { this._departPending = false; this.ann.announceDepartDetailed(this.stopName(nx.stopId), this.line.name, this.line); }
        return;
      }
    }
    // 开门行驶
    if (doorsOpen && speed > 1) this.scoring.penalize('doorDriving', '开门行驶', 8, 4);
    const dk = this.docked;
    if (dk) {
      // 门仍在开启时重新核对（下客后可能腾出了位置）；关门动画不能清除已完成标记。
      if (doorsOpen && this.passengers.hasOpenDoors(this.bus)) {
        const done = this.passengers.busDwellDone(this.bus);
        if (!done && !this.doorOpen[0] && !dk.frontPrompt && this.passengers.needsFrontDoor(this.bus)) {
          this.ui.toast('还有乘客候车，请打开前门', 'warn', 2400);
          dk.frontPrompt = true;
        }
        if (done && !dk.dwellDone) {
          if (dk.terminal) this.ui.toast(this.duty ? '终点站 · 乘客已全部下车，关门结束运营' : '终点站 · 乘客已全部下车，请关门并停稳', 'info', 3000);
          else this.ui.toast('可以关门', 'info', 1400);
        }
        dk.dwellDone = done;
      }
      if (dk.terminal && !this.duty && !doorsOpen) {
        if (!dk.dwellDone || this.bus.passengers.length || speed >= .5) {
          if (!dk.dwellDone && speed > 1 && !dk.reopenPrompt) {
            dk.reopenPrompt=true;
            this.ui.toast('请在终点停稳开门，等乘客下完再关门', 'warn', 3600);
          }
          return;
        }
        // Never stage a transfer from a different street or block if the driver
        // pulled away and only then came to a stop.
        if (!this.dockOk && !(Math.hypot(P.x-dk.dockX,P.z-dk.dockZ)<4 &&
            ln.edge===this.city.stops[dk.stopId].edge && ln.dirSign===this.city.stops[dk.stopId].dirSign)) {
          if (!dk.terminalStopPrompt) {
            dk.terminalStopPrompt=true;
            this.ui.toast('请回到终点停靠位置，再选择后续运营', 'warn', 3600);
          }
          return;
        }
      }
      if (!doorsOpen && (speed > 1 || dk.terminal && dk.dwellDone)) {
        if (dk.dwellDone) {
          this.stopsServed++;
          this.scoring.reward('平稳进站', 1);
        } else {
          this.scoring.satisfaction = Math.max(0, this.scoring.satisfaction - 2);
          if (!dk.terminal) this.scoring.penalize('incomplete' + dk.idx + '_' + this.trips, '未完成上下客：' + this.stopName(dk.stopId), 3, 0);
        }
        if (dk.terminal) {
          if (!dk.dwellDone && this.bus.passengers.length) this.scoring.penalize('terminalLeft', '终点站未清客就离站', 5, 0);
          this.passengers.busDepart(this.bus);
          this.docked = null; this._departPending = false;
          this.ann?.cancelDriverTurn?.();
          if (this.duty) this.end();
          else this.offerAfterTerminal(ln, dk.stopId);
          return;
        }
        const nextSlot = this.geo.stopAt[this.stopIdx + 1];
        const nextName = this.stopName(nextSlot ? nextSlot.stopId : (this.line.loop ? this.geo.stopAt[0]?.stopId : null));
        this._departInfo = {
          first: this._firstDeparture && this.stopIdx === 0,
          next: nextName,
          origin: this.stopName(this.geo.stopAt[0]?.stopId),
          dest: this.dirName(),
        };
        this._firstDeparture = false;
        this.passengers.busDepart(this.bus);
        this.docked = null;
        if (this.finishDutySection(dk.dwellDone)) return;
        this._departPending = true; this._departRouteS = this.routeS;
        this.advanceStop(true);
      }
    }
  }
  offerAfterTerminal(lane, stopId) {
    this.completedServiceLegs++;
    const from=driveAnchor(this.city,lane);
    const onward=continuation(this.city,this.line,this.rev,from,this.completedServiceLegs);
    const yard=playerYardRoute(this.city,this.traffic,from,this.type.length);
    const choices=[];
    if (onward) {
      const name=this.line.loop ? loopDirection(this.line,onward.rev) : (onward.rev ? '下行' : '上行');
      choices.push({ key:'continue', label:'继续'+name, detail:'空驶至 '+onward.target.name+'，再载客运营' });
    }
    if (yard) choices.push({ key:'return', label:'继续回厂', detail:yard.depot.name+' · 停进指定车位后结算' });
    choices.push({ key:'finish', label:'立即结束', detail:'在终点站结算本次运营' });
    this._serviceChoice=true;
    // setPaused places the release on the active input timeline.
    if (this.ui.mapBig) this.ui.toggleMap(false);
    this.setPaused(true);
    this.ui.showBusServiceChoice(this.stopName(stopId), choices, key => {
      this._serviceChoice=false;
      this.setPaused(false);
      if (key==='continue' && onward) this.startTransfer('turn',onward);
      else if (key==='return' && yard) this.startTransfer('in',yard);
      else this.end();
    });
  }
  startTransfer(kind, path) {
    if (this.trolley && this.trolley.mode!=='down') {
      this._poleDeparture={kind,path};
      if (this.difficulty==='easy') this.trolley.lower();
      this.ui.toast(this.difficulty==='normal'?'空驶段无线网，请收杆后出发':'空驶段无架空线 · 集电杆未收妥','info',3600);
      return;
    }
    this.transfer={...path,kind};
    if (kind==='in') {
      // A minimap pin alone cannot distinguish two adjacent parking spaces.
      const b=path.bay, w=this.type.width/2+.46, l=this.type.length/2+.38;
      const outline=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-w,0,-l),new THREE.Vector3(w,0,-l),
        new THREE.Vector3(w,0,l),new THREE.Vector3(-w,0,l),
      ]),new THREE.LineBasicMaterial({color:0xffcc55,depthWrite:false}));
      outline.position.set(b.x,(b.y||0)+.035,b.z);
      outline.rotation.y=b.h; outline.renderOrder=9;
      this.scene.add(outline); this._returnParkingOutline=outline;
    }
    this.geo=path.geo;
    this.seqNames=[kind==='in' ? path.depot.name : path.target.name];
    this.stopIdx=0; this.routeIdx=0; this.routeS=0;
    this._turnGuide?.cancel(); this._turnGuide=null; this._routePts={};
    this._wireStops=null; this._trolleyBoards=[]; this.trolley?.reset(); this._polesUp=false; this._trolleyStatus=null;
    this._departInfo=null; this._departPending=false; this.dockOk=false; this.bus.nextStopId=null;
    this._arrivalBoardT=0; this.traffic.playerRoute=null;
    this.trackRoute(this.phys.x,this.phys.z,true);
    this.updateDisplay();
    if (this.input) {
      this.ui.updateHUD({direction:this.dirName(), servicePhase:kind==='in'?'回厂':kind==='out'?'出厂空驶':'折返空驶'});
      this.ui.toast(kind==='in' ? '按地图回厂，停进标记车位后结算' : '按地图空驶，在始发站靠站停稳', 'info', 4800);
    }
  }
  updateTransfer(lane) {
    const t=this.transfer, P=this.phys;
    if (!reachedDriveTarget(P,t.target,t.kind==='in'?.88:.8,t.kind==='in'?3.2:4.5)) return;
    if (t.kind==='in') {
      this.ui.toast('已回厂停稳 · 运营结束', 'ok', 2200);
      this.end();
      return;
    }
    if (!lane.onRoad || lane.edge!==t.target.edge || lane.dirSign!==t.target.dirSign || lane.laneIdx!==this.city.edges[lane.edge].lanes-1) return;
    this.transfer=null; this._routePts={};
    if (t.kind==='turn') this.stopsTotal += this.city.routeGeometry(this.line,t.rev).stopAt.length + (this.line.loop?1:0);
    this.trips=0; this.setRoute(t.kind==='turn'?t.rev:this.rev);
    this.trackRoute(P.x,P.z,true);
    this.buildSchedule(this.simT,this.routeS);
    this._firstDeparture=true; this._preAnnKey=null; this._terminalWarned=false;
    this._dockFarGate=null; this._lastMissT=-99; this._cabinBellId=null;
    this._arrivalBoardT=0;
    this.updateDisplay();
    this.ui.updateHUD({direction:this.dirName(),servicePhase:''});
    this.ui.toast('已到始发站 · 请开前门上客', 'info', 3500);
  }
  finishDutySection(servedLast) {
    if (!this.duty || this.stopIdx !== this.duty.stops.length - 1) return false;
    this.dutyCompleted = !!servedLast;
    this._dutyFinishPending = true;
    return true;
  }
  advanceStop(announce) {
    this.stopIdx++;
    if (this.stopIdx >= this.geo.stopAt.length) {
      if (this.line.loop) { this.stopIdx = 0; this.trips++; }      // 环线：回到首站的计划时刻在 buildSchedule 里已经算好（scheduleLoopEnd）
      else { this.turnAround(); return; }
    }
    this.bus.nextStopId = this.nextStopId();
    this.updateDisplay();
    void announce;
  }
  turnAround() {
    this.trips++;
    this.setRoute(this.line.loop ? this.rev : !this.rev);
    const first = this.geo.stopAt[0];
    const s0 = first ? Math.max(0, first.s - 45) : 0;
    const p = this.pointAt(s0);
    this.phys.reset(p.x, p.z, p.h, p.y, p.pitch);
    this.energy.rebaseMeter();
    followRoad(this.city, this.phys);
    this.routeIdx = this.idxAt(s0); this.routeS = s0;
    this.buildSchedule(this.simT + 30, s0);          // 回程重新排点，照常考核准点
    // This is the same cab, not a fresh dispatch: keep its gear and parking brake.
    this.rig._init = false;
    this.updateDisplay();
    this.ui.updateHUD({ direction: this.dirName() });
    this._preAnnKey = null; this._departPending = false; this._terminalWarned = false;
    this.ui.toast(`折返：开往 ${this.dirName()}`, 'info', 3000);
  }

  // ================= 违章 =================
  violations(dt, ln, e, inp) {
    const P = this.phys, city = this.city, sc = this.scoring, prev = this.lastLane;
    const speed = Math.abs(P.speed);
    if (!ln.inJunction) {
      this.curLimit = busSpeedLimit(e.speedLimit, this.type);
      if (this.curLimit < e.speedLimit && !this._limNote) { this._limNote = true; this.ui.toast(`快速路限速 ${e.speedLimit}，公交车按 ${this.curLimit} km/h 行驶`, 'info', 4200); }
    }
    sc.checkSpeed(dt, P.speed, this.curLimit || busSpeedLimit(e.speedLimit, this.type));
    if (ln.crossedSolid && speed > 1.5 && ln.onRoad) sc.solidLine();
    // 逆行
    const laneH = Math.atan2(e.dir.x * ln.dirSign, e.dir.z * ln.dirSign);
    if (ln.onRoad && ln.inJunction == null && speed > 2 && P.speed > 0 && Math.abs(angDiff(P.h, laneH)) > 2.2) {
      this.wrongT = (this.wrongT || 0) + dt;
      if (this.wrongT > 1.5) sc.penalize('wrong', '逆行 / 占用对向车道', 8, 5);
    } else this.wrongT = 0;
    // 修复轮 2（S28）：要打“对应方向”的灯，5 秒内亮过才算；双闪不算（以前开着双闪就能规避全部打灯扣分）
    const indOK = (side) => this.simT - this._indOn[side] < 5;
    if (prev) {
      // 以越线帧的相位为准，慢速挪进路口后再加速也要判定；压线停住时暂不扣分。
      if (prev.inJunction == null && ln.inJunction != null && P.speed >= 0) {
        const pe = city.edges[prev.edge];
        const node = prev.dirSign > 0 ? pe.b : pe.a;
        const peH = Math.atan2(pe.dir.x * prev.dirSign, pe.dir.z * prev.dirSign);
        if (node === ln.inJunction && Math.abs(angDiff(P.h, peH)) < 1.2) {
          const s = this.signals.getState(node, pe.id);
          // 国内规则：右转弯遇红灯可在不妨碍行人和放行车辆的前提下通行，所以红灯判定推迟到出路口、确认不是右转之后
          const split=this.signals.tramLocks?.has(node) ? Object.fromEntries(
            ['straight','left','right','uturn'].map(turn=>[turn,this.signals.rawState(node,pe.id,turn)?.color==='red'])) : null;
          this.junctionIn = { node, edge: pe.id, dir: prev.dirSign, split, red: !!(s && s.color === 'red') };
        }
      }
      // 出路口：判断转弯打灯
      if (prev.inJunction != null && ln.inJunction == null && this.junctionIn) {
        const j = this.junctionIn; this.junctionIn = null;
        let t = null;
        if (ln.edge !== j.edge) t = city.turnType(j.node, j.edge, j.dir, 0, ln.edge, ln.dirSign);
        const backedOut = ln.edge === j.edge && P.speed < 0;
        if (!backedOut && (j.split ? j.split[t||'uturn'] : j.red && t !== 'right')) sc.redLight();
        if (ln.edge !== j.edge) {
          if ((t === 'left' || t === 'right') && !indOK(t)) sc.noIndicator('turn');
          if (t === 'left' || t === 'right') this.input.cancelIndicator();
        }
      }
      // 变道
      if (prev.inJunction == null && ln.inJunction == null && prev.edge === ln.edge && prev.dirSign === ln.dirSign && prev.laneIdx !== ln.laneIdx && speed > 2) {
        // 车道序号越大越靠右（最右一条是靠站车道）
        if (!indOK(ln.laneIdx > prev.laneIdx ? 'right' : 'left')) sc.noIndicator('lane');
      }
    }
    this.lastLane = ln;
  }

  updateLights(inp, ctrl) {
    const night = this.tod < 6.3 || this.tod > 18.3 || this.weather === 'fog' || this.weather === 'rain';
    const ind = inp.indicator;
    const mode = inp.lightMode || this.lightMode || 'auto';
    const lightsOn = this.driverPower.lv && (mode === 'on' || (mode === 'auto' && night));
    this.lightsOn = lightsOn;
    if (this.revLight) this.revLight.intensity = ctrl.gear === 'R' ? (night ? 1600 : 800) : 0;
    // 灯态不变时仍按原时钟刷新转向闪烁；昼夜切换会改变手动开灯的光晕。
    const ud = this.mesh.userData, brake = ctrl.brake > 0.1 || ctrl.handbrake;
    const turnL = ind === 'left', turnR = ind === 'right', hazard = ind === 'hazard';
    const headBeam = !!inp.highBeam && lightsOn, reverse = ctrl.gear === 'R';
    const key = (lightsOn ? (night ? 2 : 1) : 0) | (headBeam ? 4 : 0) | (brake ? 8 : 0) |
      (turnL ? 16 : 0) | (turnR ? 32 : 0) | (hazard ? 64 : 0) | (reverse ? 128 : 0);
    let blink;
    if (this._cabLightKey !== key || this._cabLightUnit !== ud) {
      blink = ud.setLights({ head: lightsOn, headBeam, glow: lightsOn ? (night ? 1 : 0.45) : 0,
        brake, turnL, turnR, hazard, interior: lightsOn, reverse });
      ud.setRearStatus?.(turnL || turnR ? ind : null, brake);
      this._cabLightKey = key; this._cabLightUnit = ud;
    } else blink = (turnL || turnR || hazard) && ud.updateLights(true); // 铰接车沿用 setLights 的前节优先顺序
    this.blinkPrev = blink; this.blink = blink;
  }

  // ================= HUD / 地图 =================
  signalAhead(ln, e) {
    if (ln.inJunction != null) return null;
    const node = ln.dirSign > 0 ? e.b : e.a;
    if (!this.signals.isSignalized(node)) return null;
    const dist = this.city.usableLength(e) - ln.s;
    if (dist > 150 || dist < -2) return null;
    const turn=this.signals.tramLocks?.has(node) ? this.geo?.lines?.find(l=>l.node===node&&l.edge===e.id)?.tt : undefined;
    const s = this.signals.getState(node, e.id,turn);
    return s ? { color: s.color, remain: s.remain, dist: Math.max(0, dist) } : null;
  }
  hud(inp, ln, e) {
    const P = this.phys, sa = this.geo.stopAt[this.stopIdx];
    const soc = this.energy.soc;
    // 实际功率：牵引为正、回收为负（B08：以前 HUD 一律按“负载 × 200 kW”显示，18 米车 360 kW 也只显示到 200）
    const powerKw = (P.driveForce * P.speed - (P.regenPower || 0)) / 1000;
    const ob = this.passengers.onboardStats(this.bus);
    const nsId = sa?.stopId;
    this.ui.updateHUD({
      stopReady: !!this.dockOk && Math.abs(P.speed)<.12,
      speed: P.speed, speedLimit: this.curLimit || busSpeedLimit(e.speedLimit, this.type), gear: inp.gear, handbrake: inp.handbrake || this.autoHold, battery: soc, autoHold: this.autoHold,
      batteryLevel: this.energy.level, charging: this.energy.charging, rangeKm: this.energy.rangeKm(this.distance > 800 ? Math.max(0.4, this.energy.used / (this.distance / 1000)) : 1.2),
      motorLoad: P.motorLoad, powerKw, timeOfDay: this.tod, weather: this.weather, score: this.scoring.score,
      onTime: this.onTimeDelta ?? 0, passengers: ob.count, capacity: this.bus.capacity,
      nextStop: this.transfer ? {name:this.dirName(), dist:Math.max(this.geo.length-this.routeS,
        Math.hypot(P.x-this.transfer.target.x,P.z-this.transfer.target.z)),
        activity: this.transfer.kind==='in' && this.geo.length-this.routeS<32 ? '低速倒入车位，停稳结算'
        : this.transfer.kind==='out' && !this.transfer.boarded && this.transfer.depot?.boarding &&
          Math.hypot(P.x-this.transfer.depot.boarding.x,P.z-this.transfer.depot.boarding.z)<38
          ? '场站候车区 · 可停稳开前门' : '空驶 · 途中不停站'} : sa ? { name: this.stopName(nsId), short: this.city.stops[nsId]?.short, dist: Math.max(0, -this.stopDelta(sa)), waiting: this.passengers.waitingAt(nsId, this.line.id), bell: ob.wantStop, transfers: this.transfersOf(nsId), terminal: this.isTerminalIdx(this.stopIdx) } : null,
      route: { stops: this.seqNames, current: this.stopIdx },
      signal: this.signalAhead(ln, e), turn: this.turnAhead(inp, ln), indicator: inp.indicator, blink: this.blink,
      doors: this.doorT, highBeam: !!inp.highBeam && this.lightsOn, lightMode: this.lightMode, lightsOn: this.lightsOn,
      radar: this.radar, camera: this.rig.mode,
      throttle: inp.throttle, brake: inp.brake, fps: this.fps,
    });
    this.refreshCab();
    if (this.trolley) this.ui.updateTrolleyPanel?.(this.trolley.mode, this._trolleyStatus, Math.abs(P.speed) < .12,
      this.line.trolley && !this.transfer, this.difficulty, this.driverPower.lv, !!this._poleDeparture);
    this.mesh.userData.updateDash({
      cabPhase:this.driverPower.phase, speed: Math.abs(P.speed) * 3.6, soc, gear: inp.gear, indicator: inp.indicator, blink: this.blink,
      doors: this.doorT, handbrake: inp.handbrake || this.autoHold, highBeam: !!inp.highBeam && this.lightsOn,
      powerKw, distance: this.distance, onWire: !!(this.line.trolley && this._polesUp), charging: this.energy.charging,
    });
  }
  drawMap(ctx, w, h, big, view) {
    const P = this.phys;
    if (!this._routePts) this._routePts = {};
    const key = this.transfer ? 'transfer' : this.rev ? 'b' : 'a';
    if (!this._routePts[key]) this._routePts[key] = this.transfer ? this.geo.points : this.geo.points.filter((_, i) => i % 2 === 0);
    const stops = this.geo.stopAt.map((a, i) => { const st = this.city.stops[a.stopId]; return { x: st.x, z: st.z, next: i === this.stopIdx, done: i < this.stopIdx, name: st.name }; });
    if (this.transfer) stops.push({x:this.transfer.target.x,z:this.transfer.target.z,next:true,name:this.dirName()});
    if (this.transfer?.kind==='out' && !this.transfer.boarded && this.transfer.depot?.boarding && this.type.length<=12.3) {
      const b=this.transfer.depot.boarding;
      stops.push({x:b.x,z:b.z,done:false,name:'场站上车区'});
    }
    const ai = [];
    if (!big) for (const o of this.traffic.getObstacles()) if (o.kind !== 'ped' && o.kind !== 'player') ai.push({ x: o.x, z: o.z, bus: o.kind === 'bus' });
    this.minimap.draw(ctx, w, h, big, { player: { x: P.x, z: P.z, h: P.h, speed: P.speed }, route: this._routePts[key], color: this.line.color, stops, ai, view });
  }

  // ================= 事件 =================
  onTrafficEvent(ev) {
    if (ev.type === 'honk' && ev.atPlayer && this.simT - this.honkT > 4) {
      this.honkT = this.simT;
      this.ui.toast('后车鸣笛/闪灯：' + ({ blocking: '请勿长时间占道', slow: '车速过慢', cutin: '加塞' }[ev.reason] || '请注意'), 'warn', 2000);
    }
  }
  onPaxEvent(ev) {
    if (ev.busId !== 'player') return;
    if (ev.type === 'board') { this.carried++; this.audio.playCardBeep(); }
  }

  // ================= 结束 =================
  end() {
    if (this.ended) return;
    this.ended = true;
    this._serviceChoice = false; this.ui.closeBusServiceChoice?.();
    if (this.paused) this.audio.setPaused?.(false);
    this._turnGuide?.cancel();
    this.safetyWarnings?.stop();
    this.audio.clearScene?.();
    this.ann?.cancelBus?.();
    this.ann?.cancelDriverTurn?.();
    this.audio.playHorn(false);
    try { this.audio.update({ speed: 0, motorLoad: 0, motorRpm: 0, regen: 0, inside: false, raining: false }); } catch (e) { /* ignore */ }   // 结算页不留行驶中的电机声
    const f = this.scoring.final();
    let dutyResult;
    if (this.duty) {
      const incidents = f.violations.filter(v => v.text === '碰撞' || v.text === '闯红灯').reduce((sum, v) => sum + v.count, 0);
      dutyResult = gradeDuty({ title: this.duty.card.title, completed: !!this.dutyCompleted, served: this.stopsServed,
        required: this.stopsTotal, score: f.score, comfort: f.comfort, incidents, stranded: !!this._stranded });
      dutyResult.newRecord = saveDutyRecord(this.duty.card.id, dutyResult);
    }
    this.ui.showResult({
      dutyResult, lineName: this.line.name, ...f, onTimeRate: this.scoring.onTimeN ? f.onTimeRate : null, duration: this.simT, distance: this.distance,
      stopsServed: this.stopsServed, stopsTotal: this.stopsTotal, passengersCarried: this.carried,
      energyKwh: Math.max(0, this.energy.used), energyLabel: ENERGY_LABEL[this.energy.kind], socStart: this.energy.soc0, socEnd: this.energy.soc, stranded: this._stranded,
    });
  }
  dispose() {
    this.ended = true;
    this.simClock?.dispose();
    this.renderer.setAnimationLoop(null);
    this.safetyWarnings?.stop();
    this.ui.closeBusServiceChoice?.();
    this.audio.clearScene?.();
    try { this.audio.setPaused?.(false); this.audio.playHorn(false); this.audio.playRain(false); this.audio.update({ speed: 0, motorLoad: 0 }); } catch (e) { /* ignore */ }
    this.input?.dispose(); this.rig?.dispose();
    this.mesh?.traverse(o => { if(o.isInstancedMesh) o.dispose(); });
    this._returnParkingOutline?.geometry.dispose();
    this._returnParkingOutline?.material.dispose();
    try { this.ann.dispose(); } catch (e) { /* ignore */ }   // 停掉没念完的报站，摘掉全局监听
    this.ui.releaseGame?.();   // UI 跨局共用，放掉它手里的 Input 和小地图回调，否则整局对象回收不了
    try { this.mirrorRT?.dispose(); } catch (e) { /* ignore */ }
    this.metroOps?.dispose();
    try { this.metroView?.dispose(); } catch (e) { console.warn(e); }
    for (const s of [this.traffic, this.passengers, this.world]) try { s?.dispose?.(); } catch (e) { console.warn(e); }
    this.scene.traverse(o => {
      if (o.geometry) o.geometry.dispose?.();
      const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { for (const k in x) if (x[k] && x[k].isTexture) x[k].dispose(); x.dispose?.(); });
    });
    this.scene.clear();
    this.renderer.renderLists.dispose();
  }
}
