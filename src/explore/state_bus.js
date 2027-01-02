import { depotTripLabel } from '../depot_boarding.js';
import { RIDE_DRIVER_LABEL } from '../ride_driver_ui.js';
import { loopDirection } from '../bus_directions.js';
// 乘坐公交（玩家乘客）：前门刷卡上车 → 车厢内走动 / 找座位 → 按铃 → 到站开门后从后门下车
// 站立时车辆加减速/转弯传到玩家身上（会被晃动，急刹会踉跄）；车内报站、车内 LED 显示下一站
import { PlayerState } from './states.js';
import { fastSignalScale, movementState, priorityActive } from './signal_display.js';
import { BUS_TYPES } from '../vehicles.js';
import { upcomingBusSlot } from '../arrival_board.js';
import { busIndicator } from '../bus_safety_warnings.js';
import { TourNarrator, tourProgram } from '../tour_guide.js';
import { busTransfers, busApproachDistance, clearedBusStop } from '../bus_announcements.js';
import { clamp, lerp, smooth, esc, wrapA, fromLocal } from './util.js';

export class BusPassengerState extends PlayerState {
  constructor(G) { super(G, 'busPassenger'); }
  enter(prev, args = {}) {
    const G = this.G, b = args.bus;
    this.frontView=false; this.bus = b; this.phase = 'board'; this.t = 0;
    const T = BUS_TYPES[b.typeKey] || BUS_TYPES.b12;
    this.T = T;
    G.audio.selectVehicleSound?.(T,b.doorT||0);
    this.safetyWarnings = G.safetyWarnings;
    const fAx = T.length / 2 - T.frontOverhang, rAx = fAx - T.wheelbase;
    this.platZ = T.platformZ ?? (T.rearVestibule ? -Infinity : rAx - T.wheelRadius - 0.2);                 // 后桥后抬高平台起点
    this.doorZ = b.doorLocalZ && b.doorLocalZ.length ? b.doorLocalZ.slice() : T.doorAt?.slice() ?? [T.length / 2 - 0.95, -T.length * 0.1];
    this.interior = { x: -T.width / 2 + 0.75, z: this.doorZ[0] - 0.2 };
    this.vel = { x: 0, z: 0 }; this.seated = null; this.seatNear = null; this.eyeY = 0.36 + 1.3;
    // 双层车：deck 0 下层 / 1 上层；楼梯在驾驶位后方（车身左侧 x>0），z 从 stair.z0（下口）到 stair.z1（上口）
    this.deck = 0; this.decks2 = T.decks === 2; this.stair = { z0: T.length / 2 - 1.9, z1: T.length / 2 - 3.4, x: 0.1 };
    this.lagX = 0; this.lagZ = 0; this._prevH = b.h; this._yawRate = 0;
    this.from = { x: G.player.x, y: G.player.y || 0, z: G.player.z };
    const door = b.doorWorldPos(0);
    this.walkTime = Math.hypot(door.x - this.from.x, door.z - this.from.z) / 1.35;
    G.busWait = null;
    G.traffic.setPlayerCrosswalk(null);
    G.xcam.lookYaw = T.rearVestibule ? Math.PI : Math.PI / 2; G.xcam.lookPitch = -0.05;
    if (T.heritage && G.input) G.input.onSceneTap = (nx,ny) => G.action('sceneTap',{nx,ny});
    this._rideDoorT = b.doorT || 0; this._closingSound = false; this._cameraAcc = 0; this._prevState = b.state; this._annKey = null; this._arrKey = null; this._departPending = false;
    this._audioStopIdx = b.stopIdx; this._loopLap = 0; this._audioPrevSlot = null;
    this._shockT = 0; this.bellFor = null;
    this._welcomePending = true;
    const line = G.city.lines[b.lineId];
    this.tourNarrator = tourProgram(line) ? new TourNarrator(G.city, line, b.geo) : null;
  }
  exit(next, args = {}) {
    const G = this.G;
    if (this.T?.heritage && G.input) G.input.onSceneTap = null;
    G.ann?.cancelBus?.();
    G.passengers.cancelPlayerBoard(this.bus);
    if (G.passengers.player.bus) G.passengers.playerAlight(G.passengers.player.bus);
    G.audio.update({ speed: 0, motorLoad: 0, motorRpm: 0, regen: 0, inside: false, doorsMoving: false, indicator: false, raining: G.weather === 'rain', wind: 0 });
  }
  _endName() { const b = this.bus, at = b.geo?.stopAt || []; return loopDirection(b.line, b.rev) || this.G.city.stops[at[at.length - 1]?.stopId]?.name || b.opsTrip?.plan?.end?.name || '终点'; }
  _nextStop() { return this.G.city.stops[upcomingBusSlot(this.bus)?.stopId] ?? null; }
  look(dx, dy) {
    const c = this.G.xcam;
    if (this.frontView) {
      c.lookYaw=clamp(c.lookYaw-dx*.004,-1.1,1.1);
      c.lookPitch=clamp(c.lookPitch-dy*.003,-.48,.46);
      return;
    }
    if (dx || dy) { c.lookYaw = clamp(c.lookYaw - dx * 0.005, -Math.PI, Math.PI * 1.5); c.lookPitch = clamp(c.lookPitch - dy * 0.004, -0.6, 0.55); }
  }
  update(dt, phoneOpen) {
    const G = this.G, b = this.bus, p = G.player;
    p.x = b.x; p.y = b.y || 0; p.z = b.z; p.h = b.h; p.v = b.v;
    let dh = wrapA(b.h - this._prevH); this._prevH = b.h;
    this._yawRate = lerp(this._yawRate, -dh / Math.max(dt, 1e-3), Math.min(1, dt * 6));
    if (this.phase === 'board') return this._boardAnim(dt);
    if (this.phase === 'alight') return this._alightAnim(dt);
    // 终点待班、掉头和空驶均保持玩家在原车内。只在停车开门后清客。
    if(b.state==='dwell'&&G.passengers.player.bellFor===b.curStop&&b.dwell>(G.settings.maxDwell??30)-8&&this._warnVisit!==b._paVisit){
      this._warnVisit=b._paVisit;G.hud.toast(this.T?.doors === 1 ? '即将关门，请到中门下车，或再次按铃取消请求' : '即将关门，请到后门下车，或再次按铃取消请求');
    }
    if(b._missedStop&&b._missedStop!==this._lastMiss){
      this._lastMiss=b._missedStop;G.hud.toast('未能安全靠站，将在下一站补停');
    }
    const drop=this._dropOff();
    if (drop && this._doorsOpen() && b.dwell>=6 && this._startAlight(true)) return;
    const W = b.wid || 2.55, L = b.len || 12;
    const inp = G.input;
    if (!this.seated && !this.frontView) {
      const m = phoneOpen || G.hud.helpOpen ? { x: 0, y: 0, mag: 0 } : inp.move();
      let wx = 0, wz = 0;
      if (m.mag > 0.06) {
        const yaw = G.xcam.lookYaw;            // 车身局部：+z 前，+x 左
        wx = Math.sin(yaw) * m.y - Math.cos(yaw) * m.x; wz = Math.cos(yaw) * m.y + Math.sin(yaw) * m.x;
        const sp = 1.2 * Math.min(1, m.mag);
        wx *= sp; wz *= sp;
      }
      // 惯性：车辆加速度反向作用在站立乘客身上（扶着扶手只有一部分），转弯时被甩向外侧
      const acc = b.acc || 0;
      this.vel.z += (-acc * 0.5) * dt;
      this.vel.x += (this._yawRate * Math.max(0, b.v) * 0.3) * dt;
      const damp = Math.exp(-dt * (m.mag > 0.06 ? 6 : 3));
      this.vel.x *= damp; this.vel.z *= damp;
      if (Math.abs(acc) > 1.7 && this._shockT <= 0) { this._shockT = 4; G.xcam.shake = 0.5; G.hud.toast(acc < 0 ? '车辆刹车，请扶稳站好' : '车辆起步，请扶稳站好'); }
      const px = this.interior.x, pz = this.interior.z;
      this.interior.x = clamp(px + (wx + this.vel.x) * dt, -W / 2 + 0.32, W / 2 - 0.32);
      this.interior.z = clamp(pz + (wz + this.vel.z) * dt, -L / 2 + 0.55, L / 2 - (this.deck ? 1.05 : 1.6));
      // R10 的后桥只抬高座椅，不抬高过道；过轮包时沿中线走，到了车尾才可向右转入门厅。
      if (this.T?.rearVestibule) {
        const i=this.interior;
        i.z=Math.max(i.z,-L/2+.72);
        const edge=i.z < this._rearDoor()+.77 ? -.78 : i.z>2.88 ? -.67 : -.12;
        i.x=clamp(i.x,edge,.105);
      }
      if (this.T?.key === 'city_electric_6m') {
        const i = this.interior;
        i.z = clamp(i.z, -2.05, .96);
        i.x = clamp(i.x, i.z > .15 ? -.64 : -.27, .27);
      }
      // 驾驶区隔离：前门内侧之前只允许在门边
      if (!this.deck && this.interior.z > this.doorZ[0] + 0.3 && this.interior.x > -0.2) this.interior.x = -0.2;
      // 双层车的楼梯间（两层都占着这块地方）：不能横穿，只能用“上 / 下楼”
      if (this.decks2) { const S = this.stair, I = this.interior; if (I.x > S.x - 0.22 && I.z > S.z1 - 0.15 && I.z < S.z0 + 0.15) { if (px <= S.x - 0.22) I.x = S.x - 0.22; else if (pz <= S.z1 - 0.15) I.z = S.z1 - 0.15; else if (pz >= S.z0 + 0.15) I.z = S.z0 + 0.15; else I.x = S.x - 0.22; } }
    }
    this._shockT = Math.max(0, this._shockT - dt);
    // 视高：后部平台抬高 0.42 m
    const floor = this.deck ? 2.37 : 0.36 + (this.interior.z < this.platZ ? 0.42 : 0);
    const eye = this.seated ? this.seated.y + (this.seated.upper ? 1.16 : 1.22) : this.deck ? floor + 1.26 : floor + 1.3 + (G.avatar.userData.height - 1.74) * 0.9;
    this.eyeY = lerp(this.eyeY, eye, Math.min(1, dt * 6));
    this._seatScan();
    this._rideLogic(dt);
  }
  _seatScan() {
    this.seatNear = null;
    const seats = this.bus.mesh?.userData?.seats; if (!seats || this.seated) return;
    let best = null, bd = 1.0;
    for (const s of seats) { if (!!s.upper !== !!this.deck) continue; const d = Math.hypot(s.x - this.interior.x, s.z - this.interior.z); if (d < bd) { bd = d; best = s; } }
    this.seatNear = best;
  }
  _rearDoor() { return this.doorZ[this.doorZ.length - 1]; }
  /** 双层车：站在楼梯口附近（下层 = 楼梯下口周围，上层 = 楼梯上口周围） */
  _nearStair() {
    if (!this.decks2 || this.seated) return false;
    const S = this.stair, I = this.interior;
    return this.deck ? (I.z > S.z1 - 1.3 && I.z < S.z0 + 0.4 && I.x > -0.75) : (I.z > S.z1 - 0.5 && I.z < S.z0 + 0.6 && I.x > -0.9);
  }
  _useStair() {
    const S = this.stair, G = this.G;
    this.deck = this.deck ? 0 : 1; this.vel.x = this.vel.z = 0; this.seatNear = null;
    // 视点高度直接到位，再让相机用 0.6 秒平滑过渡过去（沿着楼梯口的方向走，不会从座椅底下穿过去）
    this.eyeY = this.deck ? 2.37 + 1.26 : 0.36 + 1.3; try { G.xcam.blend(0.6); } catch (e) { /* ignore */ }
    if (this.deck) { this.interior.x = 0; this.interior.z = S.z1 - 0.45; G.xcam.lookYaw = Math.PI; G.hud.toast('已到上层 · 前排视野最好'); }
    else { this.interior.x = -0.3; this.interior.z = S.z0 - 0.5; G.xcam.lookYaw = Math.PI / 2; G.hud.toast('已回到下层'); }
  }
  _nearRear() {
    if (this.deck) return false;
    const dz=Math.abs(this.interior.z-this._rearDoor());
    if (this.T?.rearVestibule) return dz<.65 && this.interior.x<.16;
    return dz<.95 && this.interior.x < -(this.bus.wid||2.55)/2+1;
  }
  _nearBell() {
    const b=this.bus;
    return this.T?.heritage && !this.seated && this.phase==='ride' && b.state==='drive' && b.inService!==false && !b._recalling &&
      !(b.doorT>.01) && b.mesh?.userData?.stopBell?.reach(this.interior.x,this.interior.z);
  }
  _requestStop() {
    const G=this.G,b=this.bus,P=G.passengers;
    if(P.player.bellFor!=null&&!P.player.alighting&&['drive','dwell'].includes(b.state)){
      const s=P._bs(b);if(s.bellFor===P.player.bellFor)s.bellFor=null;
      P.player.bellFor=null;G.hud.toast('已取消下车请求');return true;
    }
    if (b.inService===false || b.state!=='drive' || b._recalling || b.doorT>.01) {
      G.hud.toast(this._doorsOpen() ? (this.T?.doors===1?'车门已开，可以直接从中门下车':'车门已开，可以直接从后门下车') : '车辆停靠中'); return true;
    }
    if (P.player.bellFor!=null) return true;
    const immediate=upcomingBusSlot(b)?.stopId;
    const ns=P.playerBell(b);
    if (ns==null) { G.hud.toast('前方没有可停靠的站'); return true; }
    if(ns!==immediate)G.hud.toast('将在'+(G.city.stops[ns]?.name||'下一站')+'停车');
    // 按键、车内实物和触屏操作共用一个乘客请求。按钮只显示成功入队的结果。
    b.mesh?.userData?.stopBell?.update(true,0);
    G.audio.playBell?.(!!this.T?.heritage);
    // 成功状态只在左下角的乘车状态卡显示；铜铃和车内指示灯给实物反馈。
    G._hudT=0;
    return true;
  }
  _nearFront() { if (this.deck) return false; const W = this.bus.wid || 2.55; return Math.abs(this.interior.z - this.doorZ[0]) < 0.95 && this.interior.x < -W / 2 + 1.0; }
  _dropOff() { return this.bus.opsPhase==='yard-dropoff' || this.bus.opsPhase==='terminal-dropoff'; }
  _terminalStop() {
    const b=this.bus;
    return !b.geo?.loop && b.stopIdx===b.geo?.stopAt.length-1 && b.state==='dwell';
  }
  _doorsOpen() {
    const b=this.bus;
    return (b.state==='dwell' || this._dropOff()) && Math.abs(b.v)<.1 && b.doorT>=1;
  }
  _rideLogic(dt) {
    const G = this.G, b = this.bus;
    const bell = G.passengers.player.bellFor;
    // 已按铃但车认为要跳站：来得及就重新判断
    if (bell != null) {
      const nx = upcomingBusSlot(b);
      if (nx && nx.stopId === bell && b._skipChecked === bell && b._skip) { b._skip = false; }
    }
  }
  _boardAnim(dt) {
    const G = this.G, av = G.avatar, b = this.bus;
    this.t += dt;
    const d0 = b.doorWorldPos(0);
    const inside = fromLocal(b.x, b.z, b.h, this.interior.z, -this.interior.x);
    const walking = this.t < this.walkTime;
    const k = walking ? this.t / this.walkTime : smooth(clamp((this.t - this.walkTime) / 0.75, 0, 1));
    const start = walking ? this.from : d0, end = walking ? d0 : inside;
    const x = lerp(start.x, end.x, k), z = lerp(start.z, end.z, k);
    if (av.parent !== G.scene) G.scene.add(av);
    av.visible = true;
    const outsideY = G.wq.groundY(x, z, b.y || 0), doorY = G.wq.groundY(d0.x, d0.z, b.y || 0);
    av.position.set(x, walking ? outsideY : lerp(doorY, (b.y || 0) + 0.36, k), z);
    av.rotation.set(0, Math.atan2(inside.x - this.from.x, inside.z - this.from.z), 0);
    av.userData.animate({ mode: 'walk', speed: 1.3, phase: (G.player.phase += dt * 5.5), time: G.time, dt });
    if (this.t >= this.walkTime + 0.75) {
      if (!G.passengers.playerBoard(b)) {
        Object.assign(G.player, this.from, { v: 0 });
        G.setState('onFoot', { blend: 0.4 });
        return;
      }
      G.audio.playCardBeep?.();
      G.hud.banner(`滴 — 普通卡 2.00 元 · ${b.line?.name || ''} ${(b.line?.loop ? '' : '开往 ') + this._endName()}`, 4);
      this.phase = 'ride'; av.visible = false; G.xcam.blend(0.5);
    }
  }
  _startAlight(force = false) {
    const G = this.G, b = this.bus;
    const di = b.depotBoarding ? 0 : force ? (b.doorCount || 2) - 1 : (this._nearRear() ? (b.doorCount || 2) - 1 : 0);
    if (!this._doorsOpen() || force && !this._dropOff()) return false;
    if (!G.passengers.reservePlayerAlight(b, di)) {
      if (!force) G.hud.toast('请等车门空出');
      return false;
    }
    this.phase = 'alight'; this.t = 0; this.seated = null;
    const out = b.doorWorldPos(di);
    const s = Math.sin(b.h), c = Math.cos(b.h);
    this.alightFrom = out;
    // 车尾低地板出口：先穿过真实门洞，再走向人行道。出门前不让车身外碰撞查询把人弹走。
    this.alightInside = (this.T?.rearVestibule || this.T?.doors===1 || force) ?
      { x:out.x+c*.9, z:out.z-s*.9, y:(out.y ?? b.y ?? 0)+.36 } : null;
    // 场内相邻车位中心仅隔 4.4 m，不能套用街边跨非机动车道的下车距离。
    const step=b.depotBoarding ? 1.5 : b.opsPhase==='yard-dropoff' ? .65 : 2.6;
    this.alightTo = { x: out.x - c * step, z: out.z + s * step };
    G.xcam.blend(0.6);
    G.xcam.yaw = b.opsPhase==='yard-dropoff' ? b.h : b.h - Math.PI / 2;
    return true;
  }
  _alightAnim(dt) {
    const G = this.G, av = G.avatar, p = G.player;
    this.t += dt;
    const sillTime = this.alightInside ? .48 : 0;
    if (this.t<sillTime) {
      const u=smooth(this.t/sillTime),a=this.alightInside,b=this.alightFrom;
      p.x=lerp(a.x,b.x,u);p.z=lerp(a.z,b.z,u);
      p.y=lerp(a.y,b.y ?? this.bus.y ?? 0,u);p.h=this.bus.h-Math.PI/2;p.v=1.35;
      av.visible=true;av.position.set(p.x,p.y,p.z);av.rotation.set(0,p.h,0);
      av.userData.animate({mode:'walk',speed:p.v,phase:(p.phase+=dt*5.5),time:G.time,dt});
      return;
    }
    const k = smooth(clamp((this.t-sillTime) / .6,0,1));
    const x = lerp(this.alightFrom.x, this.alightTo.x, k), z = lerp(this.alightFrom.z, this.alightTo.z, k);
    const r = G.wq.moveCircle(x, z, x, z, 0.32, this.bus.y || 0);
    p.x = r.x; p.z = r.z; p.h = Math.atan2(this.alightTo.x - this.alightFrom.x, this.alightTo.z - this.alightFrom.z); p.v = 1.2 * (1 - k);
    p.y = G.wq.groundY(p.x, p.z, this.bus.y || 0);
    av.visible = true; av.position.set(p.x, p.y, p.z); av.rotation.set(0, p.h, 0);
    av.userData.animate({ mode: 'walk', speed: 1.2, phase: (p.phase += dt * 5.5), time: G.time, dt });
    if (k >= 1) G.setState('onFoot', { blend: 0.4, yaw: this.bus.opsPhase==='yard-dropoff' ? this.bus.h : p.h });
  }
  updateCamera(dt) {
    const G = this.G, b = this.bus;
    if (this.phase === 'board' || this.phase === 'alight') {
      const p = this.phase === 'alight' ? G.player : { x: G.avatar.position.x, y: G.avatar.position.y, z: G.avatar.position.z };
      G.xcam.thirdPerson(dt, { x: p.x, y: p.y || 0, z: p.z }, { headY: 1.5, shoulder: 0.38 });
      return;
    }
    this._cameraAcc += ((b.acc || 0) - this._cameraAcc) * (1 - Math.exp(-8 * dt));
    const acc = this._cameraAcc;
    if(this.frontView){
      // Observation camera only. Passenger, collision footprint, bell, door
      // selection and driver logic remain in the same physical bus.
      G.xcam.mounted(dt,b,{x:0,y:2.02,z:(b.len||this.T.length)*.5+.20},
        {fov:76,pitch:-.095,roll:0});
      return;
    }
    const tz = clamp(-acc * (this.seated ? 0.04 : 0.1), -0.32, 0.32);
    this.lagZ += (tz - this.lagZ) * Math.min(1, dt * 6);
    const tx = clamp(this._yawRate * Math.max(0, b.v) * (this.seated ? 0.02 : 0.045), -0.22, 0.22);
    this.lagX += (tx - this.lagX) * Math.min(1, dt * 5);
    let lx, lz;
    if (this.seated) { lx = this.seated.x; lz = this.seated.z - 0.08; } else { lx = this.interior.x; lz = this.interior.z; }
    G.xcam.mounted(dt, { x: b.x, y: b.y || 0, pitch: b.pitch || 0, z: b.z, h: b.h }, { x: lx + this.lagX, y: this.eyeY, z: lz + this.lagZ },
      { fov: 68 + clamp(acc * 1.2, -4, 4), pitch: clamp(acc * 0.008, -0.035, 0.035), roll: clamp(this.lagX * 0.12, -0.03, 0.03) });
  }
  signalTimeScale() {
    if (!this.G.settings.signalFast) return 1;
    const b = this.bus, sg = this.G.signals, front = b.s + b.len * 0.5;
    for (const L of b.geo.lines) {
      const d = L.s - front; if (d < -2) continue; if (d > 150) break;
      if (priorityActive(sg, L.node)) return 1;
      const st = movementState(sg, L.node, L.edge, L.tt);
      if (st) return fastSignalScale(st);
    }
    return 1;
  }
  _announceStart() {
    const G = this.G, b = this.bus, at = b.geo?.stopAt || [], line = G.city.lines[b.lineId];
    const next = this._nextStop()?.name || '';
    G.ann.announceFirstDepart(next, line?.name || '公交', G.city.stops[at[0]?.stopId]?.name || '', this._endName(), line);
  }
  updateAudio(dt) {
    const G = this.G, b = this.bus, at = b.geo?.stopAt || [], line = G.city.lines[b.lineId];
    if (this.phase === 'alight') {
      this.safetyWarnings?.stop();
      if (this.T?.soundProfile) this._vehicleAudio(dt,b,false);
      return;
    }
    const loop = (b.geo?.loop ?? line?.loop) && at.length > 0;
    if (loop && this._audioStopIdx >= at.length && b.stopIdx < at.length) this._loopLap++;
    this._audioStopIdx = b.stopIdx;
    // 接近第一站时可能仍在上一圈的尾段；过几何里程零点后保留同一事件键，避免播两遍。
    const lapKey = loop ? ':' + (this._loopLap + Math.floor(b.stopIdx / at.length)) : '';
    const index = loop ? b.stopIdx % at.length : b.stopIdx;
    const next = upcomingBusSlot(b);
    const key = b.id + ':' + (b.rev ? 1 : 0) + lapKey + ':' + index;
    const prevState = this._prevState; this._prevState = b.state;
    if (b.state === 'closing' && prevState === 'dwell' && (loop || index < at.length - 1)) {
      G.ann.announceDoorClosing?.(line, G.city.stops[b.curStop]);
    }
    if (prevState === 'closing' && b.state === 'drive') {
      const servedIdx = b.stopIdx - 1, terminal = !loop && servedIdx >= at.length - 1;
      this._departS = b.s; this._departNextId = next?.stopId; this._departPending = !terminal && !!next;
    }
    // 招手召回、跳站或重新开门后，旧的离站广播不再适用。
    if (b.state !== 'drive' || b._recalling || next?.stopId !== this._departNextId) this._departPending = false;
    if (next && !b._recalling) {
      const d = next.s - b.s;
      if (b.state === 'drive' && d >= -6 && d <= busApproachDistance(b.v) && this._annKey !== key) {
        this._annKey = key; this._departPending = false; this._welcomePending = false;
        const nm = G.city.stops[next.stopId]?.name || '';
        G.ann.announceNext(nm, line?.name || '公交', this._endName(), !loop && b.stopIdx >= at.length - 1, line);
      }
    }
    // 在车内只听本站广播，车外方向播报交给候车者。
    if (prevState === 'drive' && b.state === 'drive' && !b._recalling && this._audioPrevSlot != null &&
        this._audioPrevSlot !== next?.stopId && next && this._annKey !== key) {
      G.ann.announceDepartDetailed?.(G.city.stops[next.stopId]?.name || '', line?.name || '公交', line);
      this._welcomePending = false;
    }
    this._audioPrevSlot = next?.stopId;
    if (b.state === 'dwell' && prevState !== 'dwell' && b.curStop != null) {
      const stop = G.city.stops[b.curStop], idx = index;
      if (this._arrKey !== key) {
        this._arrKey = key;
        const terminal = !loop && idx >= at.length - 1, nextId = at[idx + 1]?.stopId ?? (loop ? at[0]?.stopId : null);
        const nextName = nextId != null ? G.city.stops[nextId]?.name || '' : '';
        const transfers = busTransfers(G.city, b.curStop, b.lineId, G.tod);
        if (terminal) G.ann.announceTerminalDetailed(stop?.name || '', line?.name || '公交', line, stop, transfers);
        else G.ann.announceArriveInterior(stop?.name || '', line?.name || '公交', nextName, transfers, stop, line);
      }
    }
    if (this._departPending && clearedBusStop(this._departS, b.s, loop, b.geo.length)) {
      this._departPending = false;
      if (this._welcomePending) { this._welcomePending = false; this._announceStart(); }
      else G.ann.announceDepartDetailed(G.city.stops[this._departNextId]?.name || '', line?.name || '公交', line);
    }
    if (this.tourNarrator && this.phase === 'ride' && b.state === 'drive' && next && !b._recalling &&
        this._annKey !== key && !this._departPending && !this._welcomePending && !(b.doorT > .01)) {
      this.tourNarrator.update(G.ann, index, this._loopLap + Math.floor(b.stopIdx / at.length),
        next.s - b.s, b.v, G.time, busApproachDistance(b.v));
    }
    const t = b.doorT || 0;
    if (!this.T?.soundProfile && t > 0.01 && this._rideDoorT <= 0.01) G.audio.playDoorOpen();
    // The sample includes the warning and door travel. Trigger it at the
    // start of closing, not at the latch. A genuine reopening re-arms it.
    if (t > this._rideDoorT) this._closingSound = false;
    if (!this._closingSound && this._rideDoorT > 0 &&
        (t < this._rideDoorT || (b.state === 'closing' && prevState === 'dwell'))) {
      if (!this.T?.soundProfile) G.audio.playDoorClose();
      this._closingSound = true;
    }
    this._rideDoorT = t;
    const inside=this.phase==='ride'&&!this.frontView;
    this._vehicleAudio(dt,b,inside);
    if (this.phase === 'ride') this.safetyWarnings?.updateBus(dt, b, inside, 1, undefined, G.traffic);
  }
  _vehicleAudio(dt,b,inside){
    const G=this.G,T=this.T,t=b.doorT||0,acc=b.acc||0;
    G.audio.update({ bus: true, drive: T?.drive || b.mesh?.userData?.type?.drive, soundProfile:T?.soundProfile, vehicleKey:T?.key, vehicleUnit:b.id, wheelRadius:T?.wheelRadius, gearRatio:T?.gearRatio||12,
      // AI has speed/acceleration but no pedal or shaft-force field. Derive a
      // conservative service-brake proxy; dwell retains pressure until dispatch.
      brakeEffort:b.state==='drive'?clamp(-acc/3,0,1):(b.v<.08?.25:0),
      speed: b.v || 0, motorLoad: clamp(acc / 2, -1, 1), motorRpm: Math.abs(b.v || 0) / (T?.wheelRadius||.5) * (T?.gearRatio||12) * 60 / (2 * Math.PI), regen: clamp(-acc / 3, 0, 1),
      inside, latAccel: this._yawRate * (b.v || 0), doorProgress:t, doorDt:dt, doorsMoving: t > .01 && t < .99, indicator: busIndicator(b), raining: G.weather === 'rain', wind: 0 });
  }
  playerObstacle() { const b = this.bus; return { x: b.x, y: b.y || 0, z: b.z, h: b.h, speed: b.v, len: 0.4, wid: 0.4, noHash: true }; }
  location() { const b = this.bus; return { x: b.x, y: b.y || 0, z: b.z, h: b.h }; }
  speed() { return this.bus.v; }
  mapHeading() { return this.bus.h; }
  hudStatus() {
    const G = this.G, b = this.bus, line = G.city.lines[b.lineId], ns = this._nextStop(), bell = G.passengers.player.bellFor;
    const isTestRide = G.rideConfig && G.rideBus === b;
    const eff = isTestRide && G.settings.showRideSpeed ? ` · ${RIDE_DRIVER_LABEL[b.efficiency] || '司机'}` : '';
    let sub = b.opsPhase==='yard-dropoff' ? '已进场 · 请下车' : b.opsPhase==='terminal-dropoff' ? '车辆已停稳 · 请下车'
      : b.opsPhase==='deadhead-in' || b.opsPhase==='yard-in' ? '车辆收班 · 正在回场'
      : b.depotBoarding ? (this.T?.doors===1?'场站停靠 · 中门上下车':'场站停靠 · 前门上下车') : b.opsPhase==='deadhead-out' || b.opsPhase==='yard-out' ? '前往始发站 · 途中不停站'
      : b.opsPhase==='turnaround' ? '车辆折返 · 暂停载客'
      : this._terminalStop() ? `终点 ${esc(G.city.stops[b.curStop]?.name || '')} · 请从${this.T?.doors === 1 ? '中门' : '后门'}下车`
      : b.state === 'dwell' ? `停靠 ${esc(G.city.stops[b.curStop]?.name || '')}` : ns ? `下一站 ${esc(ns.name)}` : '';
    if (bell != null) sub += ' · <b style="color:#ff9100">已按铃</b>';
    sub += ` · 车上 ${b.passengers.length} 人`;
    const fps=G.settings?.showFps && G.aq ? ' · '+Math.round(G.aq.fps)+' FPS' : '';
    return { mode: `${this.frontView?'前视':'乘车'}${fps} · ${line?.name || '公交'}${eff}`, icon: 'bus', hideSpeed: !G.settings.showRideSpeed, speed: b.v * 3.6, sub };
  }
  topPanel() {
    if(this.frontView&&this.phase==='ride')return '';
    const G = this.G, b = this.bus, line = G.city.lines[b.lineId], at = b.geo?.stopAt || [];
    if (b.inService===false) {
      const depot=b.opsTrip?.depot?.name;
      const word=b.opsPhase==='yard-dropoff' ? '已进场 · 停车下客'
        : b.opsPhase==='terminal-dropoff' ? '已停稳 · 请下车'
        : b.opsPhase==='deadhead-in' || b.opsPhase==='yard-in' ? '回场' + (depot ? ' · 前往 ' + depot : '')
        : b.depotBoarding ? '场站上车 · 始发站 '+depotTripLabel(b.opsTrip)
        : b.opsPhase==='yard-out' || b.opsPhase==='deadhead-out' ? '非运营 · 始发站 '+depotTripLabel(b.opsTrip)
        : '车辆折返 · 暂停载客';
      return `<div class="xp-card"><h3 style="color:${line?.color||'#29d3ff'}">${esc(line?.name||'公交')}<em>${esc(word)}</em></h3></div>`;
    }
    const loop = (b.geo?.loop ?? line?.loop) && at.length > 1;
    const start = loop ? b.stopIdx - 1 : Math.max(0, b.stopIdx - 1);
    const visible = loop ? Array.from({ length: Math.min(7, at.length) }, (_, k) => at[(start + k + at.length) % at.length])
      : at.slice(start, start + 7);
    const stops = visible.map((st, k) => {
      const idx = start + k, cls = idx < b.stopIdx ? 'done' : idx === b.stopIdx ? 'cur' : '';
      return `<span class="${cls}">${esc(G.city.stops[st.stopId]?.name || '')}</span>`;
    }).join('');
    const tour = tourProgram(line);
    const sight = this.tourNarrator?.places.get(this._nextStop()?.id);
    const sub = tour ? tour.short + '环线' + (sight ? ' · ' + esc(sight.title) : '') + ' · ' + this._endName() :
      (line?.loop ? '' : '开往 ') + esc(this._endName());
    return `<div class="xp-card"><h3 style="color:${line?.color || '#29d3ff'}">${esc(line?.name || '')}<em>${sub}</em></h3><div class="xp-ride-stops">${stops}</div></div>`;
  }
  prompts() {
    const G = this.G, b = this.bus, out = [];
    if (this.phase !== 'ride') return out;
    const open = this._doorsOpen(), bell = G.passengers.player.bellFor;
    if (b.depotBoarding && open && !b.depotBoarding.closing && this._nearFront() && !this.seated)
      return [{key:'E',text:this.T?.doors===1?'从中门返回场站候车区':'从前门返回场站候车区',action:'interact',short:'下车'}];
    if (b.depotBoarding && open && !this.seated) return [{text:this.T?.doors===1?'场站开放中门':'场站仅开放前门'}];
    if (this._dropOff() && open) return [{key:'E',text:'车辆已停稳 · 下车结束乘坐',action:'interact',short:'下车'}];
    if (bell == null && this._nearBell())
      return [{key:'E',text:'按下车铃 · 下一站停车',action:'interact',short:'按下车铃'}];
    const rearExit = open && this._nearRear();
    const frontOnly = open && this._nearFront() && (b.doorCount || 2) > 1;
    if (this.seated) out.push({ key: 'E', text: '起身', action: 'interact', short: '起身' });
    else if (rearExit) out.push({ key: 'E', text: this.T?.doors === 1 ? '下车（中门）' : '下车（后门）', action: 'interact', short: '下车' });
    else if (frontOnly) out.push({ text: '前门上车，请从后门下车' });
    else if (this.seatNear) out.push({ key: 'E', text: '坐下', action: 'interact', short: '坐下' });
    if (this._nearStair()) out.push({ key: 'F', text: this.deck ? '下楼（回下层）' : '上楼（去上层）', action: 'stair', short: this.deck ? '下楼' : '上楼' });
    else if (this.decks2 && this.deck && open && !this.seated) out.push({ text: '车门已开 · 先下楼再从后门下车', dim: true });
    if (!open && b.inService!==false && b.state === 'drive' && bell == null)
      out.push({ key: 'B', text: '按铃下车', action: 'bike', short: '按铃' });
    else if (open && !rearExit && !frontOnly && !this.seated && !this.deck)
      out.push({ text: this.T?.doors === 1 ? '车门已开 · 走到中门下车' : '车门已开 · 走到后门下车', dim: true });
    if (open && this._terminalStop()) out.push({text:'终点站 · 请带好随身物品下车',dim:true});
    return out;
  }
  action(a, p={}) {
    const G = this.G, b = this.bus;
    if (this.phase !== 'ride') return false;
    if(a==='camera'){
      const c=G.xcam;
      if(!this.frontView){
        this._cabinYaw=c.lookYaw;this._cabinPitch=c.lookPitch;
        c.lookYaw=c.lookPitch=0;this.vel.x=this.vel.z=0;
      }else{c.lookYaw=this._cabinYaw;c.lookPitch=this._cabinPitch;}
      this.frontView=!this.frontView;
      // Cut directly: interpolation would pass through the front screen.
      c._blendT=1;c.cam.fov=this.frontView?76:68;
      this.updateCamera(0);G._hudT=0;
      return true;
    }
    if(this.frontView&&a==='sceneTap')return false;
    if (a==='sceneTap') {
      if (!this._nearBell() || G.phone?.isOpen || G.hud.helpOpen ||
          !b.mesh.userData.stopBell.hit(G.camera,p.nx,p.ny)) return false;
      return this._requestStop();
    }
    if (a === 'interact') {
      if (b.depotBoarding && !this.seated) return this._doorsOpen() && !b.depotBoarding.closing && this._nearFront() && this._startAlight();
      if (this._dropOff() && this._doorsOpen()) return this._startAlight(true);
      if (this.seated) { const s = this.seated; this.seated = null; this.interior.x = clamp(s.x * 0.3, -0.4, 0.4); this.interior.z = s.z; G.hud.toast('已起身'); return true; }
      if (this._doorsOpen() && this._nearRear()) { this._startAlight(); return true; }
      if (G.passengers.player.bellFor == null && this._nearBell()) return this._requestStop();
      if (this.seatNear) { this.seated = this.seatNear; this.vel.x = this.vel.z = 0; G.hud.toast('已入座'); return true; }
      if (this._nearStair()) { this._useStair(); return true; }
      if (this.deck) { G.hud.toast(this._doorsOpen() ? '请先下楼，再从后门下车' : '靠近座位可以坐下；走到楼梯口可以下楼'); return true; }
      if (this._doorsOpen()) { G.hud.toast(this.T?.doors === 1 ? '请走到中门下车' : '请走到后门下车'); return true; }
      if (G.passengers.player.bellFor == null && b.inService!==false) G.hud.toast('靠近座位可以坐下，按 B 按铃下车');
      else if (!this._nearBell()) G.hud.toast('靠近座位可以坐下');
      return true;
    }
    if (a === 'bike' || a === 'bell') return this._requestStop();
    if (a === 'stair' || a === 'enter') { if (this._nearStair()) { this._useStair(); return true; } if (a === 'stair') return true; }
    if (a === 'view') { G.xcam.lookYaw = 0; G.xcam.lookPitch = 0; return true; }
    if (a === 'exit') { if (this._nearStair()) { this._useStair(); return true; } return this.action('interact'); }
    return false;
  }
}
