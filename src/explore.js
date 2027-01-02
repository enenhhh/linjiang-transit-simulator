import {TaxiSession} from './taxi/session.js';
import {TaxiPassenger} from './taxi/ride.js';
import {TramState} from './tram/state.js';
import { stationWalk } from './metro/walk.js';
import { SimTickClock, SIM_DT } from './sim_tick_clock.js';
import { pacedLoop } from './frame_pacing.js';
// 城市游览（重做）：开放世界式的步行 / 骑共享单车 / 召唤并驾驶小汽车 / 乘公交 / （预留）乘地铁
// 对 main.js 的接口保持不变：new ExploreGame({renderer, container, ui, settings, city, audio, ride, onExit})
//   frame() / resize() / applyRenderSettings() / dispose() / exit()
// 具体玩法拆在 src/explore/ 下：状态机（state_*.js）、相机、输入、HUD、共享单车、召唤车辆、空间查询
import { stopZones } from './stop_zones.js';
import * as THREE from 'three';
import { FrameBuildBudget } from './frame_build_budget.js';
import { lineInService, serviceText } from './bus_fit.js';
import { World, renderWorld } from './world.js';
import { SignalSystem } from './signals.js';
import { Traffic } from './traffic.js';
import { nearMapStops } from './minimap.js';
import { FlowBusPassengers as PassengerSystem } from './flow_bus_passengers.js';
import { createPlayerAvatar, createPlayerCarMesh, disposeObject3D, BUS_TYPES, CAR_TYPES } from './vehicles.js';
import { BusPhysics } from './physics.js';
import { followRoad, heightOverlap } from './road_vehicle.js';
import { Announcer } from './audio.js';
import { BusSafetyWarnings } from './bus_safety_warnings.js';
import { useTouchUI } from './settings.js';
import { TransitPhone } from './transit_phone.js';
import { busSnapshot } from './transit_live.js';
import { WorldQuery } from './explore/world_query.js';
import { resolveSpawn, takeSpawnQuery } from './explore/spawn.js';
import { ShareBikeDocks } from './explore/docks.js';
import { ExploreCamera } from './explore/camera.js';
import { ExploreInput } from './explore/input.js';
import { ExploreHUD } from './explore/hud.js';
import { AutoQuality } from './explore/quality.js';
import { startQuality, applyGfx, resizeScene } from './gfx.js';
import { setBlobShadows } from './vehicles.js';
import { findSummonSpot } from './explore/summon.js';
import { OnFootState } from './explore/state_foot.js';
import { CyclingState } from './explore/state_bike.js';
import { DrivingState } from './explore/state_drive.js';
import { BusPassengerState } from './explore/state_bus.js';
import { MetroPassengerState } from './explore/state_metro.js';
import { clamp, esc, circleObb, fromLocal, toLocal } from './explore/util.js';
import { helpHTML, servicesHTML } from './explore/panels.js';
import { MetroOps } from './metro/ops.js';
import { METRO_MAX_TRAINS } from './metro/headway.js';
import { MetroView } from './metro/render.js';
import { getMetroLayout } from './metro/layout.js';
import { toLayers } from './metro/render_util.js';
import { MetroRide } from './explore/metro_ride.js';
import { startMetroRide } from './ride_metro.js';
import { RouteOverlay } from './explore/route_overlay.js';
import { planRoad, RoadGuide, fmtNavDist } from './road_nav.js';
import { predictStopArrivals, upcomingBusSlot } from './arrival_board.js';
import { rideDriverText } from './ride_driver_ui.js';

export class ExploreGame {
  constructor(opts, staged = false) {
    Object.assign(this, opts);
    if (!staged) {
      for (const _ of this.prepare()) { /* 兼容同步调用 */ }
      this.begin();
    }
  }

  *prepare() {
    const S = this.settings, city = this.city;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.08, 2000);
    this.quality = startQuality(S);   // 修复轮 3（U02）：手机的“自动”从流畅档起步
    this.world = new World(this.scene, city, this.quality, true);
    yield* this.world.buildSteps();
    yield [55, '正在分配车辆与场站班次…'];
    this.signals = new SignalSystem(city);
    this.world.configureSignals(this.signals);
    this.traffic = new Traffic(this.scene, city, this.signals, S);
    this.world.setDepotTraffic(this.traffic);
    yield [59, "正在连接站台与乘客…"];
    this.passengers = new PassengerSystem(this.scene, city, S, undefined, this.cityFlow);
    this.traffic._paxSys = this.passengers; // never prefill a materialized scheduled vehicle with anonymous riders
    this.ann = new Announcer(this.audio);
    this.safetyWarnings = new BusSafetyWarnings(this.audio, this.ann);
    this.ann.setVoice(S.voiceAnnounce !== false);
    this.ann.setBusStyle(S.busAnnounceStyle);
    this.ann.onSubtitle = (text, meta) => {
      if (this._exited || !meta) return;
      if (this.hud?.setBusAnnouncement) this.hud.setBusAnnouncement(text, meta);
      else if (text) this.hud?.banner(text, 5);
    };
    this.tod = +(S.timeOfDay ?? 10); this.timeAuto = S.timeMode !== 'fixed'; this.timeScale = S.timeScale || 4;
    this.weather = S.weather === 'auto' ? 'clear' : S.weather;
    this.rideConfig = this.ride || null;
    if (['tram','metro'].includes(this.rideConfig?.mode) && Number.isFinite(this.rideConfig.hour)) this.tod = this.rideConfig.hour;
    this.traffic.bindTramFlow(this.cityFlow,this.tod);
    if (this.rideConfig && this.rideConfig.weather) this.weather = this.rideConfig.weather;
    this.touch = useTouchUI(S);   // 和公交、地铁用同一个判定（D01）：以前这里是“有触摸屏就算”，触屏笔记本上选了键盘也没用
    this.aq = new AutoQuality(this);
    this.applyRenderSettings();

    yield [61, '正在设置步行与骑行区域…'];
    this.wq = takeSpawnQuery(this.spawnRequest,city) || new WorldQuery(city);
    this.docks = new ShareBikeDocks(this.scene, city, this.wq);
    this.xcam = new ExploreCamera(this.camera, this.wq);
    this.time = 0; this.paused = false;
    this.car = null;               // 召唤的车辆 {type, phys, mesh, parked, obs, fadeT}
    this.busWait = null;           // 玩家候车 {stopId, lines:Set|null, auto}
    this.metroHook = null;         // 地铁乘坐接入点（见 src/explore/README.md）

    // 起点：市中心附近、有线路经过的公交站
    const stops = city.stops.filter(s => s.lines && s.lines.length);
    stops.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const st0 = stops[0] || city.stops[0];
    const sp = fromLocal(st0?.x || 0, st0?.z || 0, st0?.h || 0, -3, 0.8);
    this.player = { x: sp.x, z: sp.z, y: 0, h: (st0?.h || 0) - Math.PI / 2, v: 0, kx: 0, kz: 0, stagger: 0, phase: 0 };
    this.player.y = this.wq.groundY(this.player.x, this.player.z);
    this.avatar = createPlayerAvatar(0x5e7d);
    this.avatar.traverse(o => { if (o.isMesh) o.castShadow = true; });
    toLayers(this.avatar);   // 地下模式（相机只看地下层）时仍可见
    this.scene.add(this.avatar);
    yield [66, '正在调度地铁列车…'];
    // 地铁：AI 列车运营 + 渲染（区间/车站流式、地下模式）。乘坐逻辑由 metroHook 接入（下一轮）
    try {
      this.metroOps = new MetroOps(city, { timeOfDay: this.tod, maxTrains: METRO_MAX_TRAINS });   // 与地铁驾驶、设置页共用全网运力上限
      this.metroView = new MetroView(this.scene, city, getMetroLayout(city), this.metroOps, this.world, {});
    } catch (e) { console.warn('[metro]', e); this.metroOps?.dispose(); this.metroOps = null; this.metroView = null; }
    this.metroTimeScale = 1;       // 地铁快进（站台等车 / 车内到下一站），由 MetroRide 设置

    yield [70, this.rideConfig ? '正在安排候车站台与班次…' : '正在定位漫游起点…'];
    this.hud = new ExploreHUD(this.ui.root, city, { touch: this.touch, onAction: (a, p) => this.action(a, p) });
    this.ui.closeMenu?.();
    this.input = new ExploreInput(this.renderer.domElement, (a, p) => this.action(a, p));
    this.input.bindSteering(this.hud.el.querySelector('.xp-wheel'));
    this.input.bindHold(this.hud.el.querySelector('.wheel-horn'),'horn');
    this.input.bindJoystick(this.hud.$.joy, this.hud.$.knob);
    this.input.bindHold(this.hud.$.pedals.querySelector('.throttle'), 'throttle');
    this.input.bindHold(this.hud.$.pedals.querySelector('.brake'), 'brake');
    if(this.cityFlow?.hire)this.taxi=new TaxiSession(this);
    this._initPhone();

    this.states = { taxiPassenger:new TaxiPassenger(this), tram:new TramState(this),
      onFoot: new OnFootState(this), cycling: new CyclingState(this), driving: new DrivingState(this),
      busPassenger: new BusPassengerState(this), metroPassenger: new MetroPassengerState(this),
    };
    this.state = null;
    // 步行乘地铁：走进出入口亭即进入车站（见 src/explore/metro_ride.js）
    if (this.metroOps) { try { this.metroHook = new MetroRide(this); } catch (e) { console.warn('[metroRide]', e); this.metroHook = null; } }
    if (!this.rideConfig && this.spawnRequest) {
      const p = resolveSpawn(this.wq, this.spawnRequest);
      if (p && (p.kind !== 'metro' || this.metroHook)) {
        this.spawnPoint = p;
        Object.assign(this.player, { x:p.x, z:p.z, y:p.y, h:p.h });
        this._arrivalTip = p.name + (p.kind === 'visit' ? ' · 直行到正门，选择进入' : p.kind === 'hall' ? ' · 沿地面色带直行进入大厅' : p.kind === 'metro' ? ' · 向前走进入车站' : ' · 已抵达漫游起点');
      } else this._arrivalTip = '选点不可用，已回到默认起点';
      this.spawnRequest = null;
    }
    this.setState('onFoot', { spawn: true });
    if(this.hireConfig)this.taxi?.startDriver(this.hireConfig);
    this.xcam.yaw = this.player.h; this.xcam._blendT = 1;

    if (this.rideConfig) this._setupRide(this.rideConfig);

    const p = this.player;
    this.world.walking=this.state.name==='onFoot';
    yield* this.world.entrySteps(new THREE.Vector3(p.x, 0, p.z), 460);
    yield [90, '正在准备街景与相机…'];
    this.world.update(0.02, { timeOfDay: this.tod, weather: this.weather, signals: this.signals });
    // Initially the fixed-step clock has no accumulated time. Set the pose
    // before that first render without advancing traffic or a passenger journey.
    if(this.mode==='onFoot' && this.spawnPoint) {
      this.avatar.position.set(p.x,p.y,p.z);
      this.avatar.rotation.set(0,p.h,0);
      if(['visit','hall'].includes(this.spawnPoint.kind))this.xcam.pitch=.088;
      this.state.updateCamera(0);
    }
    this.clock = new THREE.Clock();
    this._hudT = 0;
  }

  begin() {
    this.audio.playRain(this.weather === 'rain');
    this.clock.start();
    this.renderer.setAnimationLoop(pacedLoop(this));
    setTimeout(() => {
      if (this._exited || this.mode==="tram") return;
      this.hud.banner(this._arrivalTip || (this.touch ? '左摇杆走动 · 右侧按钮互动 · 城市通里可召唤车辆、找共享单车' : 'WASD 走动 · Shift 跑 · E 互动 · G 召唤车辆 · M 城市通 · H 按键说明'), 6);
    }, 700);
  }

  // ================= 渲染设置 =================
  applyRenderSettings() { const P = applyGfx(this); setBlobShadows(P.blob); }
  resize(pixelRatio) { resizeScene(this, pixelRatio); }
  onSettingsChanged(k, v) {
    if (k === 'timeMode') {
      this.timeAuto = v !== 'fixed';
      if (this.phone?.opts) this.phone.opts.fixedTime = !this.timeAuto;
    }
    if (k === 'timeScale') this.timeScale = +v;
    if (k === 'timeOfDay') this.tod = +v;
    if (k === 'weather') {
      this.weather = v === 'auto' ? 'clear' : v;
      this.audio?.playRain(this.weather === 'rain');
    }
    if (k === 'passengerRate') this.passengers.setDemandScale(v);
    if (['quality', 'shadows', 'dynamicResolution', 'resolution', 'viewScale', 'shadowQuality', 'reflections', 'clouds'].includes(k)) {
      if (k === 'quality') this.quality = v === 'auto' ? this.quality : v;
      this.applyRenderSettings();
    }
    if (k === 'trafficDensity') this.traffic.setDensity(v);
    if (k === 'voiceAnnounce') this.ann.setVoice(v !== false);
    if (k === 'busAnnounceStyle') this.ann.setBusStyle(v);
    if (k === 'controlMode') { this.hud.releaseHold(); this.input.resetHeld(); this.touch = useTouchUI(this.settings); this.hud.el.classList.toggle('touch', this.touch); }
  }

  // ================= 状态机 =================
  /** 切换玩家状态：onFoot / cycling / driving / busPassenger / metroPassenger */
  setState(name, args = {}) {
    const next = this.states[name]; if (!next) throw new Error('unknown state ' + name);
    this.input.resetSteering?.();
    const prev = this.state;
    this.hud.releaseHold();
    this.input.touchPedal.sprint = 0;
    if (prev) prev.exit(next, args);
    this.safetyWarnings?.stop();
    this.state = next;
    // 步行和骑行没有动力音的逐帧回调，下车时要主动撤掉车辆声，并恢复地面天气。
    if (name === 'onFoot' || name === 'cycling') this.audio.update({ inside:false, raining:this.weather === 'rain' });
    next.enter(prev, args);
    this._hudT = 0;
  }
  get mode() { return this.state ? this.state.name : 'onFoot'; }

  // ================= 动作分发 =================
  action(a, p = {}) {
    if (this._exited) return;
    if (this.ui.layers?.settings) return;
    if (a === 'pause') { if (this.phone?.isOpen) { this.phone.close(); return; } if (this.hud.helpOpen) { this.hud.showHelp(null); return; } this.togglePause(); return; }
    if (a === 'resume') { this.togglePause(false); return; }
    if (a === 'quit') { this.exit(); return; }
    if (a === 'settings') { this.ui.showSettings?.(); return; }
    if (this.paused) return;
    if (this.phone?.isOpen && a !== 'phone' && a !== 'fullscreen' && p.down !== false) {
      // 只放行出行页当前可见的候车命令，地图和导航仍拦住后台操作。
      if ((a === 'time' || a === 'callBus') && this.phone._tab === 'svc' && this.busWait &&
          this.mode === 'onFoot' && this.nearStop(25)?.stop.id === this.busWait.stopId) {
        this.callBus();
        this.phone.refresh();
      }
      return;
    }
    if(this.taxi?.act(a,p))return;
    if(this.mode==='tram' && a!=='fullscreen')return this.state.action(a,p);
    // H 在开车时是喇叭，所以开车时按 H 不弹帮助；F1 在任何状态下都是帮助
    if (a === 'help' && !(this.state && this.state.name === 'driving' && p.code === 'KeyH')) { this.hud.showHelp(this.hud.helpOpen ? null : helpHTML(this.touch)); return; }
    if (a === 'fullscreen') { this.ui.toggleFullscreen?.(); return; }
    if (a === 'phone') { this.togglePhone(); return; }
    if (a === 'navStop') { this.stopRoadNav(); return; }
    if (a === 'navOverview') { if (this.phone) { this.phone.open(); this.phone.showRoadOverview?.(); } return; }
    if (a === 'callBus' || (a === 'time' && this.busWait && this.state?.name === (this.states?.onFoot?.name ?? 'onFoot') && p.down !== false)) { this.callBus(); return; }
    if(this.state.visit?.inside && a==='summon') { this.hud.toast('请先返回街道'); return; }
    if (a === 'summon' && this.state.name !== 'driving') { this.summonCar(); return; }
    if (a === 'phoneSvc') { this.phone?.openTab?.('svc'); return; }
    this.state.action(a, p);
  }
  togglePause(v, note = '') {
    if (this._exited) return;
    // 页面被双指放大着的时候不能继续（见 main.js 的 checkPlayArea）：留在暂停页，提示先缩回去
    if ((v ?? !this.paused) === false && typeof window !== 'undefined' && window.visualViewport && window.visualViewport.scale > 1.02) { this.hud.showPause(true, '页面处于放大状态：先双指捏合缩回原始大小，再继续'); return; }
    if (v ?? !this.paused) {
      this.hud.releaseHold();
      this.input.resetHeld();
      this.metroHook?.setSkip(false);
      this.phone?.close();
      if (this.hud.helpOpen) this.hud.showHelp(null);
    }
    this.paused = v ?? !this.paused;
    this.hud.showPause(this.paused, note);if(this.mode==="tram") this.state.cancelInput();
    if (this.paused) { this.audio.playHorn(false); this.audio.update({ speed: 0, motorLoad: 0, motorRpm: 0, regen: 0, inside: false, doorsMoving: false, indicator: false, raining: this.weather === 'rain', wind: 0 }); }
    else this.clock?.getDelta();
    if (this.paused) this.safetyWarnings?.stop();
    this.ann.setPaused?.(this.paused);
    this.audio.setPaused?.(this.paused);   // 暂停时挂起音频（U16）
  }

  // ================= 手机 =================
  _initPhone() {
    try {
      this.phone = new TransitPhone(this.ui.root, this.city, {
        touch: this.touch,
        getLocation: () => this.location(),
        getBuses: () => this.traffic.getBuses().map(b => busSnapshot(b, BUS_TYPES[b.typeKey]?.name)),
        getBusTimetable: (id, rev) => this.traffic.getBusTimetable?.(id, rev),
        getBusClock: () => this.traffic.busServiceNow,
        services: { render: () => servicesHTML(this), onAction: (a, d) => this.serviceAction(a, d) },
        getMetro: () => (this.metroOps ? { ops: this.metroOps, layout: this.metroOps.layout } : null),
        getTrams: () => this.traffic.trams || null,
        getTimeOfDay: () => this.tod,
        getTimeScale: () => this.timeScale, fixedTime: !this.timeAuto,
        getTravelMode: () => this.travelMode(),
        getRoadNav: () => this.roadNav,
        onStartNav: (dest, mode, route) => this.startRoadNav(dest, mode, route),
        onStopNav: () => this.stopRoadNav(true),
        onClose: () => this.taxi?.panel.close(),
      });
    } catch (e) { console.warn('[phone]', e); this.phone = null; }
  }
  togglePhone() {
    if (!this.phone) { this.hud.toast('城市通暂不可用'); return; }
    if (!this.phone.isOpen) { this.hud.releaseHold(); this.input.resetHeld(); this.metroHook?.setSkip(false); }
    this.phone.toggle();
  }
  serviceAction(a, d = {}) {
    if(this.taxi&&['taxi','taxiHistory','taxiLive'].includes(a)){
      this.taxi.open(a==='taxiHistory'?'history':a==='taxiLive'?'live':null);return;
    }
    if (a === 'summon') this.summonCar(d.type || 'sedan');
    else if (a === 'recall') this.recallCar();
    else if (a === 'wait') {
      if (this.mode !== 'onFoot') { this.hud.toast('请先下车，步行到站台候车'); return; }
      const nearby = this.nearStop(60);
      if (!nearby) { this.hud.toast('请先走到站台附近'); return; }
      const { stop, d: distance } = nearby;
      if (distance > 25) {
        if (this.startRoadNav({ x: stop.x, z: stop.z, name: stop.name }, 'walk')) this.phone?.close();
        return;
      }
      this.setBusWait(stop.id, d.line === 'any' || d.line == null ? null : [Number(d.line)]);
    }
    else if (a === 'unwait') this.setBusWait(null);
    else if (a === 'callBus') this.callBus();
    else if (a === 'close') this.phone?.close();
  }

  // ================= 位置 / 查询 =================
  /** 导航方案在大世界里显示：手机里选中的方案变化时重建路线 */
  travelMode() { const n = this.state?.name; return n === 'driving' ? 'drive' : n === 'cycling' ? 'bike' : 'walk'; }
  /** 开始道路导航（开车 / 骑车 / 步行）。dest：{x, z, name}；route 可传入已算好的路线 */
  startRoadNav(dest, mode, route) {
    const m = mode || this.travelMode(), loc = this.location();
    let r = route || null;
    try { if (!r) r = planRoad(this.city, m === 'drive' ? loc : { x: loc.x, z: loc.z, y: loc.y, h: m === 'walk' ? undefined : loc.h }, dest, { mode: m, destName: dest.name || '' }); } catch (e) { console.warn('[nav]', e); r = null; }
    if (!r) { this.hud.toast('没有找到可行的路线'); return false; }
    this.roadNav = { route: r, guide: new RoadGuide(r), dest, mode: m, t: 0, replanAt: -9, mini: r.points.filter((_, i) => i % 3 === 0) };
    if (this.phone) { this.phone._selectedPlan = null; this.phone._updateMapChip?.(); }
    const [dv, du] = fmtNavDist(r.length);
    this.hud.toast(`开始导航 · ${dv}${du} · 约 ${Math.max(1, Math.round(r.time / 60))} 分钟`);
    try { this.ann.say(`开始导航，全程${dv}${du}，大约需要${Math.max(1, Math.round(r.time / 60))}分钟`, { priority: 1 }); } catch (e) { /* ignore */ }
    return true;
  }
  stopRoadNav(silent) {
    if (!this.roadNav) return;
    this.roadNav = null; this.hud.setNav(null); this._routePlan = undefined;
    if (this.route) this.route.clear();
    if (!silent) this.hud.toast('导航已结束');
  }
  _updateRoadNav(dt) {
    const N = this.roadNav;
    if (this._routePlan !== N.route) {
      this._routePlan = N.route;
      const col = N.mode === 'drive' ? '#19c37d' : N.mode === 'bike' ? '#29b6f6' : '#7fd4ff';
      const L = N.route.points[N.route.points.length - 1];
      try { this.route.set({ keep: true, legs: [{ points: N.route.points, color: col, width: N.mode === 'drive' ? 3.0 : 1.7, useY: true }], navStops: [{ x: L.x, z: L.z, y: L.y, label: N.dest.name || '目的地', last: true }] }, N.route); } catch (e) { console.warn('[nav overlay]', e); }
    }
    N.t -= dt;
    if (N.t > 0) return;
    N.t = 0.2;
    const sn = this.state?.name;
    if (sn === 'metroPassenger' || sn === 'busPassenger') { return; }                       // 坐车 / 在地铁里：暂停引导，不算偏航
    const loc = this.location(), u = N.guide.update(loc.x, loc.z, 0.2);
    if (u.arrived) {
      this.hud.banner(`已到达目的地${N.dest.name ? ' · ' + N.dest.name : ''}`, 4);
      try { this.ann.say('已到达目的地附近，本次导航结束', { priority: 2 }); } catch (e) { /* ignore */ }
      this.stopRoadNav(true); return;
    }
    if (u.lost && this.time - N.replanAt > 4) {
      // 偏航：从当前位置重新规划（交通方式跟着当前状态走，下车步行就改成步行路线）
      N.replanAt = this.time;
      const m = this.travelMode();
      let r = null; try { r = planRoad(this.city, m === 'drive' ? loc : { x: loc.x, z: loc.z, y: loc.y, h: m === 'walk' ? undefined : loc.h }, N.dest, { mode: m, destName: N.dest.name || '' }); } catch (e) { r = null; }
      if (r) { N.route = r; N.guide = new RoadGuide(r); N.mode = m; N.mini = r.points.filter((_, i) => i % 3 === 0); try { this.ann.say('已为您重新规划路线', { priority: 1 }); } catch (e) { /* ignore */ } return; }
    }
    const etaH = this.tod + (this.timeAuto ? u.eta * (this.timeScale || 1) / 3600 : u.eta / 3600), hh = Math.floor(((etaH % 24) + 24) % 24), mm = Math.floor((etaH % 1) * 60);
    this.hud.setNav({ ...u, mode: N.mode, destName: N.dest.name || '', clock: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` });
    if (u.say && !u.lost) { try { this.ann.say(u.say, { priority: 2 }); } catch (e) { /* ignore */ } }
  }
  _updateRoute(dt) {
    if (!this.route) this.route = new RouteOverlay(this.scene, (x, z) => this.wq.groundY(x, z));
    if (this.roadNav) { this._updateRoadNav(dt); this.route.update(dt, this.player); return; }
    this._routeT = (this._routeT || 0) - dt;
    if (this._routeT <= 0) {
      this._routeT = 0.4;
      const P = !this.phone?._origin ? this.phone?._selectedPlan || null : null;
      if (P !== this._routePlan) {
        this._routePlan = P;
        if (!P) this.route.clear();
        else { try { this.route.set(this.phone._planRouteData(P), P); } catch (e) { console.warn('[route]', e); this.route.clear(); } }
      }
    }
    this.route.update(dt, this.player);
  }
  location() { return this.state ? this.state.location() : { x: this.player.x, z: this.player.z, h: this.player.h }; }
  nearStop(r = 15) { const p = this.location(); return this.wq.nearestStop(p.x, p.z, r, p.y); }

  /** 某站各线路实时到站（按 AI 公交在线路几何上的里程估算）：[{line, min, dist, bus, here}] */
  get busHour() {
    if (this.traffic?._ops && this.traffic._ops.clock.value==null) return this.tod;
    const sec = this.traffic?.busServiceNow;
    return Number.isFinite(sec) ? sec / 3600 : this.tod;
  }
  stopEta(stopId) {
    const st = this.city.stops[stopId]; if (!st) return [];
    const out = [];
    for (const lid of st.lines || []) {
      const line = this.city.lines[lid]; if (!line) continue;
      let best = null;
      for (const b of this.traffic.buses) {
        if (b.dead || b.inService === false || b.lineId !== lid || !b.geo) continue;
        const at = b.geo.stopAt;
        const i = at.findIndex((a, j) => a.stopId === stopId && (!b.opsTrip || j >= b.stopIdx));
        let dist, nStops, extra = 0;
        const recall = b._departure?.stopId === stopId && this.traffic.canRecallBus(b);
        const here = i >= 0 && (b.state === 'dwell' || b.state === 'closing') && b.curStop === stopId;
        if (here || recall) { dist = 0; nStops = 0; }
        else if (i >= 0 && i >= b.stopIdx && b.state !== 'layover') { dist = at[i].s - b.s; nStops = i - b.stopIdx; }
        else if (b.geo.loop) { if (i < 0) continue; dist = b.geo.length - b.s + at[i].s; nStops = at.length - b.stopIdx + i; }
        else {
          // 正式排班不推测折返：换向为单独班次，未上线不计到站。
          if (b.opsTrip) continue;
          // 未纳入排班的试乘车辆仍按原有折返方式。
          if (!b.ride && !lineInService(line, this.busHour)) continue; // 收班后不承诺折返
          const og = this.traffic._routeGeo(lid, !b.rev), oi = og.stopAt.findIndex(a => a.stopId === stopId);
          if (oi < 0) continue;
          dist = (b.state === 'layover' ? 0 : b.geo.length - b.s) + og.stopAt[oi].s;
          nStops = (b.state === 'layover' ? 0 : at.length - b.stopIdx) + oi;
          extra = b.state === 'layover' ? Math.max(0, 25 - (b.dwell || 0)) : 25;
        }
        if (dist < -6) continue;
        const sec = Math.max(0, dist) / 7 + nStops * 18 + extra + (b.state === "dwell" && !here ? 10 : 0);
        if (!best || sec < best.sec) best = { line, lineId: lid, sec, min: Math.round(sec / 60), dist: Math.max(0, dist), bus: b, here, recall, called: b.called && b.calledStopId === stopId };
      }
      out.push(best || { line, lineId: lid, sec: Infinity, min: null, dist: Infinity, bus: null, off: !lineInService(line, this.busHour), hours: serviceText(line) });
    }
    out.sort((a, b) => a.sec - b.sec);
    return out;
  }
  /** 只有实际接入道路或开始候客，才向玩家确认派车。 */
  callBus() {
    const w = this.busWait;
    if (!w) { this.hud.toast('先走到站台候车'); return; }
    const notify = (text, ok=false) => {
      w.notice = {text, until:this.time+8};
      this.hud.toast(text, ok ? 'ok' : 'info');
    };
    const etas = this.stopEta(w.stopId).filter(e => !w.lines || w.lines.has(e.lineId));
    // 末班驶出后仍报告已在路上的车，只限制新增派车。排除只下客的回环终点。
    const boardable = etas.filter(({line}) => line.loop || [line.stops,line.stopsBack].some(seq =>
      seq?.includes(w.stopId) && seq.at(-1)!==w.stopId));
    if (!boardable.length) return notify('这个方向是终点，请到返程站台候车');
    const options = boardable.filter(e => {
      const b=e.bus;
      return !b?.opsTrip || e.recall || b.geo.stopAt.slice(b.stopIdx,-1).some(s=>s.stopId===w.stopId);
    });
    const existing = options.find(e => e.bus?.called && e.bus.calledStopId === w.stopId);
    const soon = existing || options.find(e => e.sec < 75 && e.bus && !(e.bus.passengers?.length >= e.bus.capacity));
    if (soon) {
      if (soon.recall) this.traffic.recallBus(soon.bus);
      return notify(soon.line.name + (soon.here ? ' 已到站，请到前门上车' : soon.recall ? ' 正在停车' :
        (existing ? ' 加班车已在途中' : ' 已有来车') + '，约 ' + Math.max(1,Math.ceil(soon.sec)) + ' 秒到站'), true);
    }
    const active = boardable.filter(e => lineInService(e.line,this.busHour));
    if (!active.length) {
      const l = etas.length === 1 ? etas[0].line : null;
      return notify(l ? l.name + ' 现在不运营 · ' + serviceText(l) : '所选线路现在不运营，无法加开');
    }
    for (const e of active) {
      const b = this.traffic.callBus(e.lineId, w.stopId, 110, this.busHour, true);
      if (!b) continue;
      const eta = this.stopEta(w.stopId).find(x => x.lineId === e.lineId);
      const hint = eta?.here ? '已到站，请到前门上车' : Number.isFinite(eta?.sec) ?
        '已派出，预计 ' + Math.max(1,Math.ceil(eta.sec)) + ' 秒到站' : '已派出';
      return notify(e.line.name + ' 加班车' + hint, true);
    }
    notify('暂无可调备用车或站前车道被占用，请稍后重试');
  }
  /** 设置/取消候车。与步行状态的离站判定一致，25 米外不登记，也不会要求司机停车。 */
  setBusWait(stopId, lines = null, auto = false) {
    if (stopId == null) { this.busWait = null; this.passengers.clearPlayerWait(); return; }
    const stop = this.city.stops[stopId];
    if (!stop || Math.hypot(stop.x - this.player.x, stop.z - this.player.z) > 25) {
      if (!auto) this.hud.toast('请走到站台 25 米内再候车');
      return;
    }
    const layout = stopZones(this.city, stop);
    if (lines) lines = [...lines].filter(id => layout.byLine.has(id) && !layout.drop.has(id));
    if (!layout.boardable || lines && !lines.length) {
      if (!auto) this.hud.toast('这个方向只下客，请到返程站台候车');
      return;
    }
    this.busWait = { stopId, lines: lines ? new Set(lines) : null, auto };
    this.passengers.setPlayerWait(stopId, lines);
    for (const b of this.traffic.buses) {
      if (!this.passengers.playerWaitsFor(stopId, b.lineId)) continue;
      if (b._departure?.stopId === stopId) this.traffic.recallBus(b);
      // The traffic step accepts new waiting requests while there is braking room.
    }
    if (!auto) {
      const st = this.city.stops[stopId];
      const names = lines ? lines.map(l => [layout.byLine.get(l)?.label, this.city.lines[l]?.name].filter(Boolean).join(' ')).join('、') : '任意线路';
      this.hud.toast(`在 ${st?.name || ''} 等候 ${names}`);
    }
  }

  // ================= 召唤车辆 =================
  summonCar(type = this.car?.type || 'sedan',hire=null,berth=null) {
    if(this.taxi?.order||this.taxi?.driver){this.hud.toast('营运与叫车期间不能换车');return false;}
    if (this.state.name === 'driving') { this.hud.toast('正在驾驶中'); return false; }
    if (this.state.name === 'busPassenger' || this.state.name === 'metroPassenger') { this.hud.toast('乘车途中无法召唤车辆'); return false; }
    const p = this.location();
    const extra = this.car ? [] : [];
    const spot = berth||findSummonSpot(this.city, this.traffic, p.x, p.z, { len: CAR_TYPES[type].length, wid: CAR_TYPES[type].width, player: p, extra });
    if (!spot) { this.hud.toast('附近没有可以安全停车的路边位置', 'warn'); return false; }
    this.recallCar(true);
    const T = CAR_TYPES[type];
    const phys = new BusPhysics(T);
    phys.cd = T.cd; phys.crr = T.crr; phys.frontArea = T.width * T.height * 0.85;
    phys.reset(spot.x, spot.z, spot.h, spot.y || 0, spot.pitch || 0);
    phys.edgeHint = { edge: spot.edge, dirSign: spot.dir };
    const colors = [0xd8dde3, 0x1d3f7a, 0x8b1a1a, 0x2b2f33, 0xe8e8e8];
    const mesh = createPlayerCarMesh(type, hire?.color??colors[(this._carN = (this._carN || 0) + 1) % colors.length],hire);
    mesh.position.set(spot.x, phys.y, spot.z); mesh.rotation.order = 'YXZ'; mesh.rotation.set(-phys.pitch, spot.h, 0);
    this.scene.add(mesh);
    const obs = { x: spot.x, y: phys.y, pitch: phys.pitch, height: phys.height, z: spot.z, h: spot.h, len: T.length, wid: T.width, speed: 0, kind: 'car', v: 0, playerCar: true };
    this.car = { type, T, phys, mesh, parked: true, obs, fadeT: 0, hazard: true, hazardT: 3.5, gear: 'P', y: phys.y, lightsMode: 'auto' };
    mesh.userData.fadeIn(0.01);
    this.audio.playCardBeep?.();
    if(hire)return true;
    const d = Math.round(spot.dist);
    this.hud.banner(`${T.name}已停在路边 · 距你约 ${d} m · 双闪提示中`, 4);
    return true;
  }
  recallCar(silent = false) {
    if(this.taxi?.driver){if(!silent)this.hud.toast('营运车辆不能收回');return;}
    if (!this.car) return;
    if (this.state.name === 'driving') { if (!silent) this.hud.toast('请先下车'); return; }
    disposeObject3D(this.car.mesh);
    this.car = null;
    if (!silent) this.hud.toast('车辆已收回');
  }
  _updateParkedCar(dt) {
    const c = this.car; if (!c) return;
    if (c.fadeT < 1) { c.fadeT = Math.min(1, c.fadeT + dt / 0.8); c.mesh.userData.fadeIn(c.fadeT); }
    if (!c.parked) return;
    if (c.hazardT > 0) c.hazardT -= dt;
    const ud = c.mesh.userData;
    const st = { head: false, brake: false, turnL: false, turnR: false, hazard: c.hazard && (c.hazardT > 0 || c.keepHazard), reverse: false };
    const k = st.hazard ? 1 : 0;
    if (k !== c._lk) { ud.setLights(st); c._lk = k; } else if (st.hazard) ud.updateLights();
    followRoad(this.city, c.phys); c.y = c.phys.y;
    c.mesh.position.set(c.phys.x, c.y, c.phys.z); c.mesh.rotation.order = 'YXZ'; c.mesh.rotation.set(-(c.phys.pitch || 0), c.phys.h, 0);
    c.obs.y = c.y; c.obs.pitch = c.phys.pitch; c.obs.height = c.phys.height; c.obs.x = c.phys.x; c.obs.z = c.phys.z; c.obs.h = c.phys.h; c.obs.speed = 0;
  }

  // ================= 动态碰撞（步行 / 骑行共用） =================
  /**
   * 圆形角色与车辆 / 行人 / 停放车辆的碰撞：返回修正后的位置与被撞信息。
   * 车辆以 >1.5 m/s 朝角色移动时视为被撞：AI 急刹，角色被推开并踉跄
   */
  resolveDynamic(x, z, r, selfV = 0) {
    let hit = null;
    const list = this.traffic.obstaclesNear(x, z, 9);
    this.world.busDepots?.addObstacles(x,z,6,list);
    if (this.car && this.car.parked) list.push(this.car.obs);
    for (const o of list) {
      if (!heightOverlap({y: this.player.y || 0, height: 1.8}, o)) continue;
      if (o.kind === 'ped') {
        const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), R = r + 0.28;
        if (d < R && d > 1e-4) { x = o.x + dx / d * R; z = o.z + dz / d * R; }
        continue;
      }
      const res = circleObb(x, z, r, o);
      if (!res) continue;
      x += res.nx * res.depth; z += res.nz * res.depth;
      const sp = o.speed || 0;
      if (sp > 1.5) {
        const vx = Math.sin(o.h) * sp, vz = Math.cos(o.h) * sp;
        const closing = -(vx * res.nx + vz * res.nz);
        if (closing < -1.0 && (!hit || sp > hit.speed)) hit = { o, speed: sp, nx: res.nx, nz: res.nz, vx, vz };
      }
    }
    // 站台候车乘客 / 下车人流
    for (const q of this.passengers.nearPeds(x, z, 1.2, this._pedTmp || (this._pedTmp = []))) {
      if (!heightOverlap({y: this.player.y || 0, height: 1.8}, {y: q.y || 0, height: 1.8})) continue;
      const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz), R = r + 0.26;
      if (d < R && d > 1e-4) { x = q.x + dx / d * R; z = q.z + dz / d * R; }
    }
    if (hit) {
      const ref = hit.o.ref;
      if (ref && 'panic' in ref) { ref.panic = Math.max(ref.panic || 0, 1.4);ref._impactAt=this.traffic.time; }
      if (ref && ref.honkCd !== undefined && ref.honkCd <= 0 && this.audio.hornAt) { try { this.audio.hornAt(ref.x, ref.z, { x, z },null,ref.typeKey); } catch (e) { /* ignore */ } ref.honkCd = 6; }
    }
    return { x, z, hit };
  }
  /** 被车碰到：推开 + 踉跄（无伤害） */
  knock(hit) {
    const p = this.player;
    const k = clamp(hit.speed * 0.55, 1.5, 5);
    p.kx = hit.nx * k + hit.vx * 0.25; p.kz = hit.nz * k + hit.vz * 0.25;
    p.stagger = 1.2; this.xcam.shake = 0.8;
    this.audio.playCollision?.(0.35);
    if (!this._knockTo || this.time - this._knockTo > 3) { this.hud.toast('小心来车！司机已紧急刹车', 'warn'); this._knockTo = this.time; }
  }

  // ================= 模拟乘坐（从主菜单进入） =================
  _setupRide(cfg) {
    if(cfg.mode==='tram')return this.setState('tram',cfg);
    if (cfg.mode === 'metro') return startMetroRide(this, cfg);
    const b = this.traffic.addRideBus(cfg.lineId, cfg.efficiency, cfg.busType, cfg.rev, cfg.driverStyle);
    const at = b.geo.stopAt;
    // 使用选定方向的真实站台。非环线末站只下客；无选择时沿用自动挑中途站。
    const isBoardable = i => b.geo.loop || i < at.length - 1;
    let k = cfg.boardStopId == null ? -1 : at.findIndex((a,i) => a.stopId === cfg.boardStopId && isBoardable(i));
    if (k < 0) k = at.findIndex((a, i) => i >= 1 && a.s > 320 && i < at.length - 1);
    if (k < 0) k = Math.min(1, Math.max(0, at.length - (b.geo.loop ? 1 : 2)));
    b.s = Math.max(0, at[k].s - 260); b.pi = 0; b.stopIdx = k; b._skipChecked = null; b._skip = false;
    this.traffic._placeBus(b);
    const st = this.city.stops[at[k].stopId];
    const zone = stopZones(this.city, st).byLine.get(b.lineId);
    const p = fromLocal(st.x, st.z, st.h, (zone?.along || 0) - 1.1, -.48);
    Object.assign(this.player, { x: p.x, z: p.z, h: st.h - Math.PI / 2, v: 0 });
    this.player.y = this.wq.groundY(p.x, p.z);
    this.xcam.yaw = st.h - Math.PI / 2 - 0.6;
    this.rideBus = b;
    this.setBusWait(st.id, [b.lineId], true);
    const line = this.city.lines[b.lineId];
    // 先记下候车信息；在 begin() 的首帧后再展示，慢设备不会把六秒提示耗在加载页。
    this._arrivalTip = `模拟乘坐：已到 ${st.name}${zone?.label || ""}，等候 ${line?.name || ''}${this.settings.showRideSpeed ? '（' + rideDriverText(b) + '）' : ''}`;
  }

  // ================= 每帧 =================
  frame() {
    const raw = this.clock.getDelta(), dt = Math.min(raw, 0.1);
    const buildBudget=new FrameBuildBudget().share(this);
    this.world?.beginVisualFrame?.(buildBudget);
    this.metroView?.beginVisualFrame?.(buildBudget);
    this.traffic?.beginVisualFrame?.(buildBudget);
    this.passengers?.beginVisualFrame?.();
    const sim = this.simClock ??= new SimTickClock();
    this._collectMetroVisual=true;
    this.cityFlow?.beginReceiptFrame?.();
    try { if (!this.paused) {
      if(!this.taxi?.panel.el)this.aq.tick(raw);                      // auto quality uses actual render intervals
      this.input.poll(dt);                    // sample edges even on frames with no simulation tick
      const simTicksBefore=sim.ticks;
      if (!this.paused && !this._exited) sim.advance(raw*(this._inspectRate??1), tick => {
        if (this.paused || this._exited) return false;
        this.update(tick,true);
      });
      if (!this.paused && !this._exited && this.metroView) {
        const dtVisual=(sim.ticks-simTicksBefore)*SIM_DT;
        this._syncMetroVisual(dtVisual);
      }
    } else {
      this.input.pollPause();
      this.state?.updateCamera(0);
    } } finally {
      this.cityFlow?.endReceiptFrame?.();
      this._collectMetroVisual=false;
      this.metroView?.finishVisualFrame?.();
    }
    if(this._exited){this.passengers?.finishVisualFrame?.();return;}
    this.world?.finishVisualFrame?.();
    this.traffic?.finishVisualFrame?.();
    this.passengers?.finishVisualFrame?.();
    sim.display(this,this.paused);
    this.world?.updateMobileShadows?.(dt);
    // The ride map is fully opaque. Keep every simulation step and visual
    // lifecycle callback, skip only the street submission hidden underneath.
    if(!this.taxi?.panel.el)renderWorld(this, this._inspectCamera?.()??this.camera);
  }
  update(dt, inputPolled=false) {
    if (!inputPolled) this.input.poll(dt);
    if (this.paused) return;
    this.time += dt;
    const look = this.input.consumeLook(), wheel = this.input.consumeWheel();
    const phoneOpen = !!this.phone?.isOpen;
    // 地铁运营先于玩家状态更新：车厢内的玩家 / 相机与本帧列车位姿一致（否则高速时车内画面错位一帧）
    if (this.metroOps) {
      const k = this.metroTimeScale || 1, T = dt * k, n = Math.max(1, Math.ceil(T / 0.2)), lp = this.location();
      for (let i = 0; i < n; i++) this.metroOps.update(T / n, { clockOwner:false, timeOfDay: this.tod, focus: this._metroDbg ? this._metroDbg.pos : lp, wet: this.weather === 'rain' });
      if (k > 1 && this.timeAuto) this.tod = (this.tod + (T - dt) * this.timeScale / 3600) % 24;
    }
    this.state.look(look.x, look.y, wheel);
    this.state.update(dt, phoneOpen);
    this._updateRoute(dt);
    if (this.timeAuto) this.tod = (this.tod + dt * this.timeScale / 3600) % 24;
    this.signals.setTimeScale(this.state.signalTimeScale ? this.state.signalTimeScale() : 1);
    this.signals.update(dt);
    const pos = this.location();
    this._wt ||= new THREE.Vector3();
    this._wt.set(pos.x, pos.y ?? this.player.y ?? 0, pos.z);
    this.world.walking=this.state.name==='onFoot';
    this.world.setCameraTarget(this._wt);
    this.world.update(dt, { timeOfDay: this.tod, weather: this.weather, signals: this.signals });
    this.traffic.extraObstacles.length = 0;
    if (this.car && this.car.parked) this.traffic.extraObstacles.push(this.car.obs);
    const pl = this.state.playerObstacle();
    this.traffic.update(dt, { player: pl, depotBoarding:true, timeOfDay: this.tod, weather: this.weather, grip: this.weather === 'rain' ? 0.7 : 1, audio: this.audio, passengers: this.passengers, onEvent: (e) => this.state.onTrafficEvent?.(e) });
    this.taxi?.update(dt);
    this.world.syncDepotVisuals(dt);
    this.world.syncPlatformGates(this.traffic.buses);
    this.passengers.update(dt, { timeOfDay: this.tod, weather: this.weather, player: pos, buses: this.traffic.buses, onEvent: (e) => this.state.onPaxEvent?.(e) });
    this._arrivalBoardT = (this._arrivalBoardT || 0) - dt;
    if (this._arrivalBoardT <= 0) {
      this._arrivalBoardT = 3;
      this.world.updateArrivalBoards({ arrivals: predictStopArrivals(this.city, this.traffic.getBuses()),
        tod: this.tod, weather: this.weather, simT: this.time, timeScale: this.timeScale || 4 });
    }
    this.docks.update(pos.x, pos.z);
    this._updateParkedCar(dt);
    this.state.updateAudio?.(dt);
    if (this.mode === 'onFoot' || this.mode === 'cycling') this.safetyWarnings.nearby(dt, this.traffic.buses, pos, this.camera);
    const metro = this.mode === 'metroPassenger', station = metro && this.state.hook?.space !== 'train';
    this.audio.updateScene?.(dt, {
      mode: this.mode, listener: pos, camera: this.camera, trams: this.traffic.trams, buses: this.traffic.buses, occupied: this.state.bus,
      cabin: (this.mode==='taxiPassenger'&&this.state.inner)||(this.mode==='tram'&&this.state.view!==1)||(this.mode === 'busPassenger' && (!this.state.T?.soundProfile || this.state.phase === 'ride' && !this.state.frontView)) || (this.mode === 'driving' && this.state.view !== 'chase'),
      hour: this.tod, cars: this.traffic.cars.length, wet: this.weather === 'rain' && !this.world.halls?.inside && !this.world.visitInside, metro, station: station || this.world.halls?.inside || this.world.visitInside,
      walker: station || this.mode === 'onFoot' ? this.player : null
    });
    if (this._metroDbg) { this.camera.position.copy(this._metroDbg.pos); this.camera.lookAt(this._metroDbg.look); }
    else this.state.updateCamera(dt);
    // Direct update callers still synchronize normally. In the live frame
    // the final camera/player state is submitted once, not once per tick.
    if (!this._collectMetroVisual && this.metroView) this._syncMetroVisual(dt);
    this._hudT -= dt;
    if (this._hudT <= 0) { this._hudT = 0.12; this._updateHud(0.12); }
    this.hud._mapT -= dt;
    if (this.mode!=="tram" && this.hud._mapT <= 0 && !(this.state.frontView && this.state.phase==='ride')) { this.hud._mapT = 0; this.hud.drawMap(0, this._mapOpt(pos)); }
  }
  _syncMetroVisual(dt) {
    const station=this.mode==='metroPassenger'&&this.state.hook?.space!=='train';
    this.metroView.walker=this._metroDbg?.walk||(station?this.metroHook.sw:null);
    this.metroView.walkFocus=this._metroDbg?.pos||this.player;
    this.metroView.update(dt,this.camera,this.tod);
  }
  _mapOpt(pos) {
    const yaw = this.state.mapHeading ? this.state.mapHeading() : this.xcam.yaw;
    const near = [];
    for (const st of nearMapStops(this.city,pos.x,pos.z,500)) near.push({ x: st.x, z: st.z, next: this.busWait && this.busWait.stopId === st.id });
    const wb = this.state.name === 'busPassenger' ? this.state.bus : null;
    return { x: pos.x, z: pos.z, h: yaw, speed: this.state.speed ? this.state.speed() : 0, stops: near, docks: this.docks.visibleDocks || [], metro: !!this.city.metro,
      car: this.car && this.state.name !== 'driving' ? { x: this.car.phys.x, z: this.car.phys.z } : null,
      wait: this.busWait ? this.city.stops[this.busWait.stopId] : null,
      route: this.roadNav ? this.roadNav.mini : undefined, routeColor: this.roadNav ? '#19c37d' : undefined,
      bus: wb ? { x: wb.x, z: wb.z, color: wb.line?.color } : null };
  }
  _updateHud(dt) {
    if(this.mode==="tram") return;
    const s = this.state;
    this.hud.el?.classList.toggle('xp-riding',s.name==='busPassenger');
    const road=this.hud.$?.roadView;
    if(road){
      const active=s.name==='busPassenger' && s.phase==='ride';
      const front=active&&!!s.frontView;
      road.hidden=!active;
      this.hud.el.classList.toggle('xp-front',front);
      if(road.getAttribute('aria-pressed')!==String(front)){
        road.textContent=front?'回车厢':'前视';
        road.setAttribute('aria-pressed',String(front));
      }
    }
    this.hud.setStatus(s.hudStatus());
    const pr = s.prompts();
    this.taxi?.hud();
    if(this.taxi?.boardable())pr.unshift({key:'E',text:'打开右后门',short:'上车',action:'hireBoard'});
    const actions = s.touchActions ? s.touchActions(pr) : pr.filter(p => p.action).slice(0, 3)
      .map((p, i) => ({ id: p.action, label: p.short || p.text, primary: i === 0 }));
    // 触屏有同样文字的可按按钮时，不再出一条复制品。保留比按钮多的指引，以及电脑键位提示。
    this.hud.setPrompt(this.touch ? pr.filter(p => p.touch !== false &&
      !actions.some(a => a.id === p.action && (a.label === p.text || (s.name==='busPassenger' && p.text==='按铃下车')))).map(p => ({ ...p, key: null })) : pr);
    this.hud.setActions(actions);
    this.hud.setRight(s.rightPanel ? s.rightPanel() : '');
    this.hud.setTop(s.topPanel ? s.topPanel() : '');
    this.hud.setSignal(s.pedSignal ? s.pedSignal() : null);
    this.hud.setDrive(s.driveHud ? s.driveHud() : null);
    // 城市通导航（含地铁）：地面上指向进站口；站内 / 车内由 MetroRide 自己更新
    if (this.metroHook && s.name !== 'metroPassenger') this.hud.setGuide(this.metroHook.footGuide(this));
    if (this.phone?.isOpen&&!this.phone.coveredByCab) this.phone.setLocation?.(this.location());
  }

  // ================= 地铁 =================
  /** 玩家走进出入口亭（或兼容旧的按 E）：进入 metroPassenger，逻辑在 MetroRide */
  enterMetroStation(stationId, entranceIdx, opt = {}) {
    const S = this.city.metro.stations.find(s => s.id === stationId) || this.city.metro.stations[stationId];
    if (!S || (opt.walk && !this.metroHook)) return false;
    this.setState('metroPassenger', { station: S, entranceIdx });
    return true;
  }

  /**
   * 调试：把相机放到地铁任意位置（站台/站厅/通道/隧道/车内/司机室…），地下模式随之切换。
   * o = {stationId, lineId, where:'platform'|'concourse'|'passage'|'stairsTop'|'stairsBottom'|'tunnel'|'crossover'|'portal'|'elevatedTrack'|'transfer'|'depot'|'cabin'|'cab', trainId, ...}
   * 传 null 恢复正常相机。返回 {pos, look}
   */
  debugMetroCam(o) {
    if (!o) { this._metroDbg = null; return null; }
    if (!this.metroView) return null;
    const v = this.metroView.debugView(o); if (!v) return null;
    this._metroDbg = v;
    if(o.stationId!=null && ['concourse','gates','passage','stairsBottom'].includes(o.where)){
      v.walk=stationWalk(this.metroView.LA,o.stationId,this.city,{groundY:(x,z)=>this.wq.groundY(x,z)});
    }
    this.metroView.walker=v.walk||null;this.metroView.walkFocus=v.pos;
    this.world.prime(new THREE.Vector3(v.pos.x, 0, v.pos.z), 320, true);
    this.camera.position.copy(v.pos); this.camera.lookAt(v.look);
    this.metroView.prime(v.pos);
    this.metroView.update(0, this.camera, this.tod, true);
    return v;
  }

  exit() {
    if (this._exited) return;
    this._exited = true;
    const fn = this.onExit; this.dispose(); fn?.();
  }
  dispose() {
    this._exited = true;
    this.simClock?.dispose();
    this.renderer.setAnimationLoop(null);
    try { this.state?.exit(null, { dispose: true }); } catch (e) { /* ignore */ }
    try {
      this.safetyWarnings?.stop();
      this.audio.clearScene?.();
      this.audio.playRain(false); this.audio.playHorn(false); this.ann?.dispose?.();
      this.audio.update({ speed: 0, motorLoad: 0, motorRpm: 0, regen: 0, inside: false, doorsMoving: false, indicator: false, raining: false, wind: 0 });
    } catch (e) { /* ignore */ }
    this.taxi?.dispose();
    if(this.car){disposeObject3D(this.car.mesh);this.car=null;}
    this.input?.dispose();
    try { this.phone?.dispose?.(); } catch (e) { /* ignore */ }
    try { this.route?.dispose(); } catch (e) { /* ignore */ }
    this.hud?.dispose();
    try { this.docks?.dispose(); } catch (e) { /* ignore */ }
    try { this.traffic.dispose?.(); } catch (e) { /* ignore */ }
    try { this.passengers.dispose?.(); } catch (e) { /* ignore */ }
    this.metroOps?.dispose();
    try { this.metroView?.dispose(); } catch (e) { /* ignore */ }
    try { this.world.dispose?.(); } catch (e) { /* ignore */ }
    this.cityFlow?.stopSession?.();
    this.scene.clear();
    this.renderer.renderLists?.dispose();
    this.renderer.setRenderTarget?.(null);
  }
}
export { esc, toLocal };
