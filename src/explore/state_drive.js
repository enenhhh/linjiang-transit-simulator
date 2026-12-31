// 驾驶召唤的小汽车：上车过渡（开门 → 坐入 → 关门）、BusPhysics（小车参数）、自动挡 P/R/N/D、手刹、
// 转向灯/双闪/喇叭/大灯、碰撞（AI 车辆/公交/行人/建筑）、闯红灯提示、追尾/引擎盖/驾驶位视角
import { PlayerState } from './states.js';
import { followRoad } from '../road_vehicle.js';
import { clamp, lerp, smooth, wrapA } from './util.js';

const VIEWS = ['chase', 'hood', 'cockpit'];
const VIEW_LABEL = { chase: '追尾视角', hood: '引擎盖视角', cockpit: '驾驶位视角' };

export class DrivingState extends PlayerState {
  constructor(G) {
    super(G, 'driving');
    this.view = 'chase'; this.steerRaw = 0; this.steer = 0; this.brake = 0; this.throttle = 0;
    this.ind = 'off'; this.horn = false; this.lights = 'auto'; this.highBeam = false; this.handbrakeKey = false;
  }
  get car() { return this.G.car; }
  /** 车身局部坐标（+x 左、+z 前）→ 世界 */
  _w(lx, lz) { const P = this.car.phys, s = Math.sin(P.h), c = Math.cos(P.h); return { x: P.x + s * lz + c * lx, z: P.z + c * lz - s * lx }; }
  enter(prev, args = {}) {
    const G = this.G, car = this.car, p = G.player;
    car.parked = false; car.hazardT = 0; car.keepHazard = false;
    this.phase = 'enter'; this.t = 0;
    this.from = { x: p.x, z: p.z, h: p.h };
    const ud = car.mesh.userData;
    this.doorW = this._w(ud.doorOutside.x, ud.doorOutside.z);
    this.gear = car.gear || 'P'; this.holdS = 0; this.holdW = 0;
    this.steerRaw = 0; this.steer = 0; this.ind = 'off'; this._indYaw = 0; this._redT = 0; this._lane = null;
    this.lookT = 9; G.xcam.lookYaw = 0; G.xcam.lookPitch = 0; G.xcam._chaseYaw = null;
    G.xcam.blend(1.0);
    G.traffic.setPlayerCrosswalk(null);
    G.passengers.clearPlayerWait(); G.busWait = null;
  }
  exit(next, args = {}) {
    const G = this.G;
    this.stopHorn();
    if (G.avatar.parent !== G.scene) G.scene.add(G.avatar);
    G.avatar.userData.setHeadVisible(true);
    if (this.car && !args.dispose) { this.car.parked = true; this.car.gear = 'P'; }
  }
  look(dx, dy, wheel) {
    const c = this.G.xcam;
    if (dx || dy) { c.lookYaw = clamp(c.lookYaw - dx * 0.005, -2.6, 2.6); c.lookPitch = clamp(c.lookPitch - dy * 0.004, -0.5, 0.4); this.lookT = 0; }
  }
  update(dt, phoneOpen) {
    const G = this.G, car = this.car, P = car.phys, ud = car.mesh.userData, inp = G.input;
    this.lookT += dt;
    if (this.lookT > 1.2) { G.xcam.lookYaw *= Math.exp(-dt * 3); G.xcam.lookPitch *= Math.exp(-dt * 3); }
    if (this.phase === 'enter' || this.phase === 'exit') { this._door(dt); this._sync(dt, 0); return; }
    const occupiedDoor=G.taxi?.duty?.passage||['waiting','drop'].includes(G.taxi?.driver?.current?.state);
    const raw = occupiedDoor || phoneOpen || G.hud.helpOpen ? { throttle: 0, brake: 0, steerKey: 0, steerAxis: 0 } : inp.drive(dt);
    // 键盘转向：按住积分（速度越快打得越慢），松开回正
    const rate = 1.8 / (1 + Math.abs(P.speed) / 22), ret = 2.6;
    if (raw.steerKey) this.steerRaw = clamp(this.steerRaw + raw.steerKey * rate * dt * (Math.sign(this.steerRaw) === -raw.steerKey ? 2 : 1), -1, 1);
    else { const d = ret * dt; this.steerRaw = Math.abs(this.steerRaw) <= d ? 0 : this.steerRaw - Math.sign(this.steerRaw) * d; }
    const target = Math.abs(raw.steerAxis) > Math.abs(this.steerRaw) ? raw.steerAxis : this.steerRaw;
    this.steer += (target - this.steer) * Math.min(1, dt * 12);
    this.throttle += (raw.throttle - this.throttle) * Math.min(1, dt * 10);
    this.brake += (raw.brake - this.brake) * Math.min(1, dt * 14);
    // 自动挡：P 挡踩油门进 D；D 挡停稳按住刹车 0.6 s 进 R；R 挡停稳按住油门进 D
    let thr = this.throttle, brk = this.brake;
    const still = Math.abs(P.speed) < 0.25;
    if (this.gear === 'P' && raw.throttle > 0.2) this._setGear('D');
    if (this.gear === 'D' && still && raw.brake > 0.5 && raw.throttle < 0.1) { this.holdS += dt; if (this.holdS > 0.6) { this._setGear('R'); this.holdS = 0; } } else this.holdS = 0;
    if (this.gear === 'R') {
      [thr, brk] = [this.brake, this.throttle];      // 倒车：S 为油门、W 为刹车
      if (still && raw.throttle > 0.5 && raw.brake < 0.1) { this.holdW += dt; if (this.holdW > 0.4) { this._setGear('D'); this.holdW = 0; } } else this.holdW = 0;
    }
    if (this.gear === 'N') { thr = 0; }
    const handbrake = this.gear === 'P' || inp.held('Space') || inp.pad?.b;
    const ox = P.x, oz = P.z, oh = P.h;
    followRoad(G.city, P);
    P.step(dt, { throttle: thr, brake: brk, steer: this.steer, gear: this.gear === 'R' ? 'R' : this.gear === 'D' ? 'D' : 'N', handbrake }, { grip: G.weather === 'rain' ? 0.72 : 1, rough: false, pitch: P.pitch });
    followRoad(G.city, P);
    // 撞到高架 / 匝道边缘的护栏（S26）：和公交驾驶一样给提示和声音
    if (P.railHit) { P.railHit = false; G.audio.playCollision?.(0.6); if (!this._railT || G.time - this._railT > 1.5) { this._railT = G.time; G.hud.toast('撞到护栏', 'warn'); } }
    // 碰撞：AI 车辆 / 公交 / 行人 / 建筑
    const list = G.traffic.obstaclesNear(P.x, P.z, 14);
    G.world.busDepots?.addObstacles(P.x,P.z,12,list);
    for (const o of G.wq.lotObbsNear(P.x, P.z, 26, this._lots || (this._lots = []), P.y)) list.push(o);
    const s = P.collideWith(list);
    if (s > 0.5) {
      const lc = P.lastCollision, ref = lc && lc.obb && lc.obb.ref;
      if (ref && 'panic' in ref) ref.panic = Math.max(ref.panic || 0, 1.2);
      if (s > 1.5) {
        if(G.taxi?.driver?.current)G.taxi.driver.current.hits++;
        G.xcam.shake = Math.min(1.5, s * 0.25);
        G.audio.playCollision?.(clamp(s / 8, 0.2, 1));
        if (!this._colT || G.time - this._colT > 2.5) { this._colT = G.time; G.hud.toast(lc && lc.kind === 'building' ? '撞到路边建筑' : lc && lc.kind === 'ped' ? '小心行人！' : '发生碰撞，注意车距', 'warn'); }
      }
    }
    // 水面 / 桥栏：退回
    if (G.wq.inWater(P.x, P.z, 1.0, P.y, P.edgeHint) || ['rail', 'void'].includes(G.wq.surface(P.x, P.z, P.y, P.edgeHint).kind)) { P.x = ox; P.z = oz; P.h = oh; P.speed *= -0.15; P.lateralVel = 0; P.yawRate = 0; }
    const pb = G.wq.pushOutLots(P.x, P.z, 0.01, P.y, true); if (pb.hit && G.city.bounds) { P.x = pb.x; P.z = pb.z; }
    // 转向灯自动回位：累计转过 ~50° 且方向盘回正
    if (this.ind === 'left' || this.ind === 'right') {
      this._indYaw += Math.abs(wrapA(P.h - oh));
      if (this._indYaw > 0.85 && Math.abs(this.steer) < 0.08) { this.ind = 'off'; this._indYaw = 0; }
    }
    this._redCheck(dt);
    this._sync(dt, 1);
    const p = G.player; p.x = P.x; p.y = P.y; p.z = P.z; p.h = P.h; p.v = Math.abs(P.speed);
  }
  _setGear(g) {
    if (g === this.gear) return;
    if ((g === 'R' && this.car.phys.speed > 1) || (g === 'D' && this.car.phys.speed < -1) || (g === 'P' && Math.abs(this.car.phys.speed) > 0.5)) { this.G.hud.toast('请先停车再换挡'); return; }
    this.gear = g; this.car.gear = g;
    this.G.hud.toast({ P: 'P 驻车挡', R: 'R 倒挡', N: 'N 空挡', D: 'D 前进挡' }[g]);
  }
  /** 闯红灯提示：车头从车道进入路口时，本进口道是红灯 */
  _redCheck(dt) {
    const G = this.G, P = this.car.phys;
    this._redT -= dt; if (this._redT > 0) return; this._redT = 0.12;
    const fx = Math.sin(P.h), fz = Math.cos(P.h), L = this.car.T.length / 2;
    const ln = G.city.nearestLane(P.x + fx * L, P.z + fz * L, P.y, P.edgeHint);
    const prev = this._lane; this._lane = ln;
    if(this._entryReds && ln.inJunction==null){
      const j=this._entryReds;this._entryReds=null;
      if(prev?.inJunction!==j.node||P.speed<0)return;
      const turn=ln.edge===j.edge?'uturn':G.city.turnType(j.node,j.edge,j.dir,0,ln.edge,ln.dirSign);
      if(j.red[turn])this._redWarning();
      return;
    }
    if (!prev || prev.inJunction != null || ln.inJunction == null || P.speed < 2) return;
    const e = G.city.edges[prev.edge]; if (!e) return;
    const endNode = prev.dirSign > 0 ? e.b : e.a;
    if (endNode !== ln.inJunction) return;
    const head = Math.atan2(e.dir.x * prev.dirSign, e.dir.z * prev.dirSign);
    if (Math.cos(head - P.h) < 0.5) return;
    if(G.signals.tramLocks?.has(endNode)){
      this._entryReds={node:endNode,edge:e.id,dir:prev.dirSign,red:Object.fromEntries(
        ['straight','left','right','uturn'].map(turn=>[turn,G.signals.rawState(endNode,e.id,turn)?.color==='red']))};
      return;
    }
    const st = G.signals.rawState ? G.signals.rawState(endNode, e.id) : null;
    if (st?.color==='red')this._redWarning();
  }
  _redWarning(){
    const G=this.G;
    if(G.taxi?.driver?.current)G.taxi.driver.current.hits++;
    G.hud.banner('⚠ 闯红灯！请遵守交通信号', 3);
    G.audio.playChime?.();
  }
  /** 车门 / 坐入动画；k: 0 = 上车中，1 = 正常 */
  _door(dt) {
    const G = this.G, car = this.car, ud = car.mesh.userData, av = G.avatar, p = G.player;
    this.t += dt;
    const t = this.t;
    const seat = ud.driverSeat;
    if (this.phase === 'enter') {
      // 0-0.45 s 走到车门外；0.3-0.65 开门；0.6-1.0 坐入；0.95-1.3 关门
      const kw = smooth(clamp(t / 0.45, 0, 1));
      ud.setDoor(smooth(clamp((t - 0.3) / 0.35, 0, 1)) * (1 - smooth(clamp((t - 0.95) / 0.35, 0, 1))));
      if (t < 0.6) {
        const x = lerp(this.from.x, this.doorW.x, kw), z = lerp(this.from.z, this.doorW.z, kw);
        if (av.parent !== G.scene) G.scene.add(av);
        av.position.set(x, G.wq.groundY(x, z, car.phys.y, car.phys.edgeHint), z);
        const walkH = Math.hypot(this.doorW.x - this.from.x, this.doorW.z - this.from.z) > 0.2 ? Math.atan2(this.doorW.x - this.from.x, this.doorW.z - this.from.z) : car.phys.h;
        av.rotation.set(0, kw < 1 ? walkH : car.phys.h - Math.PI / 2, 0);
        av.userData.animate({ mode: 'walk', speed: kw < 1 ? 1.3 : 0, phase: (p.phase += dt * 5.5), time: G.time, dt });
      } else {
        if (av.parent !== car.mesh) car.mesh.add(av);
        const k = smooth(clamp((t - 0.6) / 0.4, 0, 1));
        const lo = { x: ud.doorOutside.x, z: ud.doorOutside.z };
        av.position.set(lerp(lo.x, seat.x, k), lerp(0, seat.y - av.userData.hipHeight + 0.08, k), lerp(lo.z, seat.z, k));
        av.rotation.set(0, lerp(-Math.PI / 2, 0, k), 0);
        av.userData.animate({ mode: 'sit', drive: true, time: G.time, dt });
      }
      if (t > 1.3) { this.phase = 'drive'; ud.setDoor(0); G.audio.playDoorClose?.(); this._viewVis(); G.hud.toast(G.touch ? '右侧踏板加速 / 刹车 · 左侧方向盘转向' : 'W 油门 · S 刹车 · A/D 转向 · C 切换视角 · F 下车'); }
      return;
    }
    // 下车：开门 → 移出 → 关门
    ud.setDoor(smooth(clamp(t / 0.3, 0, 1)) * (1 - smooth(clamp((t - 0.85) / 0.3, 0, 1))));
    const k = smooth(clamp((t - 0.2) / 0.45, 0, 1));
    if (av.parent !== car.mesh) car.mesh.add(av);
    av.visible = true; av.userData.setHeadVisible(true);
    const lo = ud.doorOutside;
    av.position.set(lerp(seat.x, lo.x, k), lerp(seat.y - av.userData.hipHeight + 0.08, 0, k), lerp(seat.z, lo.z, k));
    av.rotation.set(0, lerp(0, -Math.PI / 2 + 0.4, k), 0);
    av.userData.animate({ mode: k > 0.6 ? 'walk' : 'sit', speed: 0, drive: true, time: G.time, dt });
    if (t > 0.7 && !this._out) {
      this._out = true;
      const w = this._w(lo.x, lo.z);
      G.scene.add(av);
      const P = car.phys;
      Object.assign(p, { x: w.x, z: w.z, h: P.h + Math.PI / 2 - 0.4, v: 0, y: G.wq.groundY(w.x, w.z, P.y, P.edgeHint) });
      const ok = G.wq.moveCircle(p.x, p.z, p.x, p.z, 0.32, P.y, P.edgeHint); p.x = ok.x; p.z = ok.z;
      av.position.set(p.x, p.y, p.z); av.rotation.set(0, p.h, 0);
    }
    if (t > 1.15) { ud.setDoor(0); G.audio.playDoorClose?.(); this._out = false; G.setState('onFoot', { blend: 0.7, yaw: car.phys.h + Math.PI / 2 }); }
  }
  _viewVis() {
    const G = this.G, av = G.avatar;
    av.visible = this.view !== 'cockpit';
    av.userData.setHeadVisible(this.view !== 'cockpit');
  }
  /** 网格、灯光、仪表 */
  _sync(dt, driving) {
    const G = this.G, car = this.car, P = car.phys, ud = car.mesh.userData, m = car.mesh;
    car.y = P.y || 0;
    m.position.set(P.x, car.y, P.z);
    m.rotation.order = 'YXZ';
    m.rotation.set(-(P.pitch || 0) + clamp(-P.accel * 0.005, -0.035, 0.035), P.h, clamp(-P.latAccel * 0.006, -0.04, 0.04));
    ud.setWheels(P.steerAngle, P.rollDist);
    const night = G.tod < 6.3 || G.tod > 18.3 || G.weather === 'fog' || G.weather === 'rain';
    const head = this.lights === 'on' || (this.lights === 'auto' && night);
    const st = { head, headBeam: head && this.highBeam, brake: driving && (this.brake > 0.1 && this.gear !== 'R' || (this.gear === 'R' && this.throttle > 0.1)), reverse: this.gear === 'R',
      turnL: this.ind === 'left', turnR: this.ind === 'right', hazard: this.ind === 'hazard' };
    const k = (st.head ? 1 : 0) | (st.headBeam ? 2 : 0) | (st.brake ? 4 : 0) | (st.reverse ? 8 : 0) | (st.turnL ? 16 : 0) | (st.turnR ? 32 : 0) | (st.hazard ? 64 : 0);
    if (k !== this._lk) { ud.setLights(st); this._lk = k; } else if (st.turnL || st.turnR || st.hazard) ud.updateLights();
    this._dashT = (this._dashT || 0) - dt;
    if (this._dashT <= 0) { this._dashT = 0.15; ud.updateDash({ speed: Math.abs(P.speed) * 3.6, gear: this.gear, turnL: st.turnL || st.hazard, turnR: st.turnR || st.hazard, handbrake: this.gear === 'P' || G.input.held('Space'), load: Math.abs(P.motorLoad) }); }
    car.obs.y = P.y; car.obs.pitch = P.pitch; car.obs.height = P.height; car.obs.x = P.x; car.obs.z = P.z; car.obs.h = P.h; car.obs.speed = Math.abs(P.speed);
  }
  updateAudio() {
    const G = this.G, P = this.car.phys;
    const blink = this.ind !== 'off' && Math.floor(performance.now() / 380) % 2 === 0;
    G.audio.update({ speed: Math.abs(P.speed), motorLoad: P.motorLoad, motorRpm: P.motorRpm, regen: P.regen, inside: this.view !== 'chase', doorsMoving: false,
      indicator: this.ind !== 'off', raining: G.weather === 'rain', wind: Math.abs(P.speed) / 30, blink });
  }
  updateCamera(dt) {
    const G = this.G, P = this.car.phys, ud = this.car.mesh.userData;
    const v = { x: P.x, y: this.car.y, pitch: P.pitch, z: P.z, h: P.h, speed: P.speed };
    if (this.phase === 'enter' && this.t < 0.6) { G.xcam.chase(dt, v, { back: 6.4, up: 2.2 }); return; }
    if (this.view === 'chase') G.xcam.chase(dt, v, { back: 5.6 + this.car.T.length * 0.15, up: 1.9 });
    else if (this.view === 'hood') G.xcam.mounted(dt, v, ud.hoodEye, { fov: 66, pitch: -0.04 });
    else G.xcam.mounted(dt, v, ud.driverEye, { fov: 70, pitch: -0.08, roll: clamp(-P.latAccel * 0.004, -0.03, 0.03) });
  }
  playerObstacle() {
    const P = this.car.phys, T = this.car.T;
    return { x: P.x, y: P.y, pitch: P.pitch, height: P.height, z: P.z, h: P.h, speed: P.speed, lateralVel: P.lateralVel, len: T.length, wid: T.width, indicator: this.ind === 'hazard' ? 'hazard' : this.ind };
  }
  location() { const P = this.car.phys; return { x: P.x, y: P.y || 0, z: P.z, h: P.h }; }
  speed() { return Math.abs(this.car.phys.speed); }
  mapHeading() { return this.car.phys.h; }
  hudStatus() {
    const P = this.car.phys;
    return { mode: '驾驶 · ' + this.car.T.name, icon: 'car', speed: Math.abs(P.speed) * 3.6, sub: `${VIEW_LABEL[this.view]}${P.absActive ? ' · <b style="color:#ffb74d">ABS</b>' : ''}` };
  }
  driveHud() { return this.phase === 'drive' ? { gear: this.gear, ind: this.ind, handbrake: this.gear === 'P' || this.G.input.held('Space') } : null; }
  prompts() {
    if (this.phase !== 'drive') return [];
    const out = [];
    if (Math.abs(this.car.phys.speed) < 1) out.push({ key: 'F', text: '下车', action: 'exit', short: '下车' });
    if (this.G.touch) {
      out.push({ text: '视角', action: 'camera', short: '视角', touch: false });
      out.push({ text: this.gear === 'R' ? 'D 挡' : 'R 挡', action: 'gearR', short: this.gear === 'R' ? 'D 挡' : 'R 挡', touch: false });
    }
    return out;
  }
  touchActions(pr) {
    const acts = pr.filter(p => p.action).map((p, i) => ({ id: p.action, label: p.short || p.text, primary: i === 0 }));
    acts.push({ id: 'hornTap', label: '喇叭' }, { id: 'hazard', label: '双闪' });
    return acts;
  }
  stopHorn() {
    clearTimeout(this._hornTimer);
    this.horn = false;
    this.G.audio.playHorn(false);
  }
  action(a, p = {}) {
    const G = this.G;
    if (this.phase !== 'drive') return false;
    switch (a) {
      case 'exit':
        if (Math.abs(this.car.phys.speed) > 1) { G.hud.toast('请先停车'); return true; }
        this.stopHorn(); this._setGear('P'); this.gear = 'P'; this.phase = 'exit'; this.t = 0; this._out = false;
        G.audio.playDoorOpen?.(); G.xcam.blend(0.9);
        return true;
      case 'interact':
        if (p.source === 'pad') return this.action('exit');
        this.ind = this.ind === 'right' ? 'off' : 'right'; this._indYaw = 0; return true;
      case 'indicatorR': this.ind = this.ind === 'right' ? 'off' : 'right'; this._indYaw = 0; return true;
      case 'indicatorL': this.ind = this.ind === 'left' ? 'off' : 'left'; this._indYaw = 0; return true;
      case 'hazard': this.ind = this.ind === 'hazard' ? 'off' : 'hazard'; return true;
      case 'lights': this.lights = this.lights === 'auto' ? 'on' : this.lights === 'on' ? 'off' : 'auto'; G.hud.toast('大灯：' + { auto: '自动', on: '常开', off: '关闭' }[this.lights]); return true;
      case 'highBeam': this.highBeam = !this.highBeam; G.hud.toast(this.highBeam ? '远光灯' : '近光灯'); return true;
      case 'gearR': this._setGear(this.gear === 'R' ? 'D' : 'R'); return true;
      case 'gearN': this._setGear('N'); return true;
      case 'gearP': this._setGear('P'); return true;
      case 'horn':
      case 'hornTap': {
        if (a === 'horn' && !p.down) { this.stopHorn(); return true; }
        clearTimeout(this._hornTimer);
        this.horn = true;
        G.audio.playHorn(true);
        // 连点会延长本次短鸣；关声不依赖车流系统正常响应。
        if (a === 'hornTap') this._hornTimer = setTimeout(() => this.stopHorn(), 350);
        G.traffic?.onPlayerHorn?.(this.playerObstacle());
        return true;
      }
      case 'camera': case 'view': {
        const i = VIEWS.indexOf(this.view); this.view = VIEWS[(i + 1) % VIEWS.length];
        G.xcam.blend(0.35); this._viewVis(); G.hud.toast(VIEW_LABEL[this.view]); return true;
      }
    }
    return false;
  }
}
