// 骑共享单车：扫码解锁 → 上车 → 骑行（BikePhysics）→ 停放点还车 / 路边停放
import { PlayerState } from './states.js';
import { BikePhysics } from '../physics.js';
import { createShareBikeMesh } from '../vehicles.js';
import { BIKE_COLORS } from './docks.js';
import { dockName } from './panels.js';
import { clamp, lerp, lerpAngle, fromLocal, smooth, wrapA } from './util.js';

const PRICE = 1.5, PERIOD = 30; // 元 / 分钟

export class CyclingState extends PlayerState {
  constructor(G) { super(G, 'cycling'); this.phys = new BikePhysics(); this.meshes = new Map(); this.view = 'third'; }
  _mesh(color) {
    let m = this.meshes.get(color);
    if (!m) { m = createShareBikeMesh(color); m.traverse(o => { if (o.isMesh) o.castShadow = true; }); this.meshes.set(color, m); }
    return m;
  }
  enter(prev, args = {}) {
    const G = this.G, p = G.player;
    let pos, color, h;
    if (args.dock) {
      const t = G.docks.take(args.dock); pos = t.pos; color = t.color; h = args.dock.h + Math.PI / 2;
      this.fromDock = args.dock;
    } else if (args.stray) {
      const s = args.stray; G.docks.takeStray(s); pos = { x: s.x, z: s.z }; color = s.color; h = s.h;
    } else { pos = { x: p.x, z: p.z }; color = BIKE_COLORS[0]; h = p.h; }
    // 车头朝向玩家面朝的一侧（停放点里车是横着的，推出来再骑）
    if (Math.cos(h - p.h) < 0) h += Math.PI;
    this.color = color;
    this.bike = this._mesh(color);
    G.scene.add(this.bike); this.bike.visible = true;
    this.phys.reset(pos.x, pos.z, h);
    this.bikeY = G.wq.groundY(pos.x, pos.z, p.y); this._lastGy = this.bikeY; this.bump = 0;
    this.bike.position.set(pos.x, this.bikeY, pos.z); this.bike.rotation.set(0, h, 0);
    this.bike.userData.setStand(true); this.bike.userData.setLean(0); this.bike.userData.setSteer(0);
    // 解锁动画：走到车左侧 → 扫码 → 跨上车
    this.phase = 'unlock'; this.t = 0;
    this.walkFrom = { x: p.x, z: p.z, h: p.h };
    this.side = fromLocal(pos.x, pos.z, h, -0.15, -0.55);   // 车身右侧（局部右 = -x）
    if (args.stray || !args.resume) { this.tripStart = G.time; this.fee = 0; }
    this.confirmT = 0; this._lookT = 9; this.nearDock = null; this._scanT = 0;
    G.xcam.blend(0.6);
  }
  exit(next, args = {}) {
    const G = this.G;
    G.input.touchPedal.sprint = 0;
    G.traffic.setPlayerCrosswalk(null);
    if (G.avatar.parent !== G.scene) { G.scene.add(G.avatar); }
    if (args.dispose) return;
  }
  tripMinutes() { return (this.G.time - this.tripStart) / 60; }
  tripFee() { return PRICE * Math.max(1, Math.ceil(this.tripMinutes() / PERIOD)); }
  tripText() { const m = this.tripMinutes(); return `已骑行 ${Math.floor(m)}:${String(Math.floor((m % 1) * 60)).padStart(2, '0')} · ${this.tripFee().toFixed(1)} 元`; }

  look(dx, dy, wheel) { super.look(dx, dy, wheel); if (dx || dy) this._lookT = 0; }
  update(dt, phoneOpen) {
    const G = this.G, p = G.player, B = this.phys, ud = this.bike.userData;
    this._lookT += dt;
    if (this.phase === 'unlock' || this.phase === 'mount') return this._mountAnim(dt);
    if (this.phase === 'park') return this._parkAnim(dt);
    const inp = G.input;
    const m = phoneOpen || G.hud.helpOpen ? { x: 0, y: 0, mag: 0 } : inp.move();
    const brake = Math.max(clamp(-m.y, 0, 1), inp.held('Space') ? 1 : 0, inp.touchPedal.brake);
    const pedal = Math.max(clamp(m.y, 0, 1), inp.touchPedal.throttle) * (brake > 0.1 ? 0 : 1);
    if (p.stagger > 0) p.stagger = Math.max(0, p.stagger - dt);
    const ox = B.x, oz = B.z;
    const before = G.wq.surface(B.x, B.z, this.bikeY, B.edgeHint);
    const pitch = (before.pitch || 0) * Math.cos(B.h - (before.h || 0));
    const pushing = this.phase === 'push';
    if (pushing) {
      // 推车时方向与步行相同，松手即停；沿用下方的路缘、轮胎和车辆碰撞检测。
      const yaw = G.xcam.yaw;
      B.v = p.stagger > 0 || m.mag < 0.06 ? 0 : 1.55 * m.mag;
      if (B.v > 0) {
        const target = yaw - Math.atan2(m.x, m.y);
        const turn = wrapA(target - B.h);
        B.h += clamp(turn, -6 * dt, 6 * dt);
        B.v *= Math.max(0, Math.cos(turn));
        B.x += Math.sin(B.h) * B.v * dt; B.z += Math.cos(B.h) * B.v * dt;
        B.roll += B.v * dt;
      }
    } else B.step(dt, { pedal: p.stagger > 0 ? 0 : pedal, sprint: inp.run(), brake, steer: m.x }, { grip: G.weather === 'rain' ? 0.75 : 1, pitch });
    // 静态碰撞（车身中心 + 前轮）
    const r = G.wq.moveCircle(ox, oz, B.x, B.z, 0.42, this.bikeY, B.edgeHint, true);
    const fx = Math.sin(B.h), fz = Math.cos(B.h);
    const rf = G.wq.moveCircle(ox + fx * 0.5, oz + fz * 0.5, r.x + fx * 0.5, r.z + fz * 0.5, 0.25, this.bikeY, B.edgeHint, true);
    let nx = rf.x - fx * 0.5, nz = rf.z - fz * 0.5;
    if (r.blocked || rf.blocked) { B.v *= 0.4; if (B.v < 0.3) B.v = 0; }
    const d = G.resolveDynamic(nx, nz, 0.45, B.v);
    if (d.hit && p.stagger < 0.3) { G.knock(d.hit); B.v *= 0.2; }
    const r2 = G.wq.moveCircle(ox, oz, d.x, d.z, 0.42, this.bikeY, B.edgeHint, true);
    B.x = r2.x; B.z = r2.z;
    p.x = B.x; p.z = B.z; p.h = B.h; p.v = B.v;
    // 地面与路缘颠簸
    const surf = G.wq.surface(B.x, B.z, this.bikeY, B.edgeHint); this.surf = surf;
    const gy = surf.y;
    if (surf.e) B.edgeHint = surf.e.id;
    B.y = gy; B.pitch = (surf.pitch || 0) * Math.cos(B.h - (surf.h || 0));
    if (Math.abs(gy - this._lastGy) > 0.08 && B.v > 1) { this.bump = 0.25; B.v *= 0.93; G.xcam.shake = Math.max(G.xcam.shake, 0.35); }
    this._lastGy = gy;
    this.bikeY = gy > this.bikeY ? Math.min(gy, this.bikeY + dt * 2.2) : Math.max(gy, this.bikeY - dt * 3);
    p.y = this.bikeY;
    this.onBikeLane = surf.kind === 'road' && surf.e && surf.e.bikeW > 0 && Math.abs(surf.lat) > surf.e._hw - surf.e.bikeW;
    this.onRoad = surf.kind === 'road' && !this.onBikeLane;
    const cw = surf.kind === 'road' ? G.wq.crosswalkAt(B.x, B.z, 0.4, this.bikeY) : null;
    G.traffic.setPlayerCrosswalk(cw ? cw.node + ':' + cw.edge : null);
    this.bump = Math.max(0, this.bump - dt);
    // 网格
    this.bike.position.set(B.x, this.bikeY + Math.sin(this.bump * 40) * 0.02 * (this.bump > 0 ? 1 : 0), B.z);
    this.bike.rotation.order = 'YXZ'; this.bike.rotation.set(-(B.pitch || 0), B.h, 0);
    ud.setLean(B.lean); ud.setSteer(-B.steer * 1.2); ud.setWheels(B.roll); ud.setCrank(B.crank);
    const night = G.tod < 6.3 || G.tod > 18.3;
    if (night !== this._night) { ud.setLights({ head: night }); this._night = night; }
    if (pushing) {
      const side = fromLocal(B.x, B.z, B.h, -0.15, -0.55);
      G.avatar.position.set(side.x, this.bikeY, side.z);
      G.avatar.rotation.set(0, B.h, 0);
      G.avatar.userData.animate({ mode: 'walk', speed: B.v, phase: (p.phase += B.v * dt * 4), time: G.time, dt });
    } else G.avatar.userData.animate({ mode: 'ride', pedal: B.crank, footDown: B.v < 0.3 && pedal < 0.05, stagger: p.stagger, time: G.time, dt });
    this.confirmT = Math.max(0, this.confirmT - dt);
    this._scanT = (this._scanT || 0) - dt;
    if (this._scanT <= 0) { this._scanT = 0.15; this.nearDock = G.docks.nearest(B.x, B.z, 4, this.bikeY); }
  }
  _togglePush() {
    const G = this.G, B = this.phys;
    if (B.v > 2.2) { G.hud.toast('先减速再下车推行'); return; }
    G.input.touchPedal.sprint = 0;
    this.confirmT = this.t = 0;
    B.v = B.steer = B.lean = B.acc = G.player.v = 0;
    this.side = fromLocal(B.x, B.z, B.h, -0.15, -0.55);
    if (this.phase === 'push') {
      this.phase = 'mount'; // 不重新扫码、不重置 tripStart、不重复扣车
    } else {
      this.phase = 'push';
      G.scene.add(G.avatar);
      G.avatar.visible = true;
      G.avatar.position.set(this.side.x, this.bikeY, this.side.z);
      G.avatar.rotation.set(0, B.h, 0);
      G.hud.toast('已下车推行 · 行程仍在计费');
    }
    G.xcam.blend(0.35);
  }
  _seatAvatar() {
    const G = this.G, ud = this.bike.userData, av = G.avatar;
    if (av.parent !== ud.leanGroup) ud.leanGroup.add(av);
    av.position.set(0, ud.saddle.y - av.userData.hipHeight + 0.04, ud.saddle.z + 0.04);
    av.rotation.set(0, 0, 0);
    av.visible = this.view !== 'first';
  }
  _mountAnim(dt) {
    const G = this.G, p = G.player, av = G.avatar, B = this.phys;
    this.t += dt;
    if (this.phase === 'unlock') {
      const k = smooth(clamp(this.t / 0.7, 0, 1));
      const x = lerp(this.walkFrom.x, this.side.x, k), z = lerp(this.walkFrom.z, this.side.z, k);
      const h = k < 0.95 ? Math.atan2(this.side.x - this.walkFrom.x, this.side.z - this.walkFrom.z) || p.h : B.h;
      p.h = lerpAngle(p.h, h, Math.min(1, dt * 10));
      p.x = x; p.z = z;
      av.position.set(x, G.wq.groundY(x, z, this.bikeY), z); av.rotation.set(0, p.h, 0);
      av.userData.animate({ mode: 'walk', speed: k < 1 ? 1.2 : 0, phase: (p.phase += dt * 5), time: G.time, dt });
      if (this.t > 0.75 && !this._beeped) { this._beeped = true; G.audio.playCardBeep?.(); G.hud.banner('滴 — 已解锁 · 1.5 元 / 30 分钟 · 到停放点还车', 4); }
      if (this.t > 1.25) { this.phase = 'mount'; this.t = 0; this._beeped = false; this.bike.userData.setStand(false); }
      return;
    }
    // 跨上车
    const k = smooth(clamp(this.t / 0.45, 0, 1));
    if (k >= 1) { this._seatAvatar(); this.phase = 'ride'; p.x = B.x; p.z = B.z; return; }
    const sx = lerp(this.side.x, B.x, k), sz = lerp(this.side.z, B.z, k);
    av.position.set(sx, this.bikeY + k * 0.25, sz); av.rotation.set(0, B.h, 0);
    av.userData.animate({ mode: k > 0.5 ? 'ride' : 'walk', speed: 0, pedal: 0, footDown: true, time: G.time, dt });
  }
  /** 还车 / 停放：下车 → 推入车位 */
  _park(dock) {
    const G = this.G, B = this.phys;
    const pushing = this.phase === 'push';
    G.input.touchPedal.sprint = 0;
    G.avatar.visible = true;
    this.phase = 'park'; this.t = 0; this.parkDock = dock;
    if (G.avatar.parent !== G.scene) G.scene.add(G.avatar);
    this.parkFrom = pushing ? fromLocal(B.x, B.z, B.h, -0.15, -0.55) : { x: B.x, z: B.z };
    this.parkTo = fromLocal(B.x, B.z, B.h, 0, -0.75);
  }
  _parkAnim(dt) {
    const G = this.G, p = G.player, B = this.phys;
    this.t += dt;
    const k = smooth(clamp(this.t / 0.5, 0, 1));
    const x = lerp(this.parkFrom.x, this.parkTo.x, k), z = lerp(this.parkFrom.z, this.parkTo.z, k);
    G.avatar.position.set(x, G.wq.groundY(x, z, this.bikeY), z); G.avatar.rotation.set(0, B.h, 0);
    G.avatar.userData.animate({ mode: k < 0.5 ? 'ride' : 'walk', speed: 0, time: G.time, dt });
    this.bike.userData.setLean(lerp(B.lean, 0.1, k));
    if (k < 1) return;
    const fee = this.tripFee(), mins = Math.max(1, Math.round(this.tripMinutes()));
    this.bike.visible = false; G.scene.remove(this.bike);
    if (this.parkDock) {
      G.docks.put(this.parkDock);
      G.audio.playCardBeep?.();
      G.hud.banner(`还车成功 · ${dockName(G, this.parkDock)} · 骑行 ${mins} 分钟 · 扣费 ${fee.toFixed(1)} 元`, 5);
    } else {
      G.docks.addStray(B.x, B.z, B.h, this.color, this.bikeY);
      G.hud.banner(`已在路边停放 · 骑行 ${mins} 分钟 · ${fee.toFixed(1)} 元 + 调度费 2.0 元（下次请停到停放点）`, 5);
    }
    p.x = x; p.z = z; p.v = 0; p.h = B.h;
    const ok = G.wq.moveCircle(x, z, x, z, 0.32, this.bikeY); p.x = ok.x; p.z = ok.z;
    p.y = G.wq.groundY(p.x, p.z, this.bikeY);
    G.setState('onFoot', { blend: 0.5 });
  }

  updateCamera(dt) {
    const G = this.G, B = this.phys, c = G.xcam;
    if (this.phase === 'ride' && B.v > 1 && this._lookT > 1.2) c.yaw = lerpAngle(c.yaw, B.h, Math.min(1, dt * 1.6));
    if (this.view === 'first' && this.phase === 'ride') {
      const ud = this.bike.userData, s = Math.sin(B.h), co = Math.cos(B.h);
      c.yaw = lerpAngle(c.yaw, B.h, Math.min(1, dt * 6));
      const y = this.bikeY + ud.saddle.y + 0.72;
      c.firstPerson(dt, { x: B.x + s * 0.05 - Math.cos(B.h) * Math.sin(B.lean) * 0.7, y: y - (1 - Math.cos(B.lean)) * 0.7, z: B.z + co * 0.05 + Math.sin(B.h) * Math.sin(B.lean) * 0.7 }, { fov: 72 + B.v * 0.5 });
      return;
    }
    const v = this.phase === 'ride' ? B.v : 0;
    const p = this.phase === 'ride' ? { x: B.x, y: this.bikeY + 0.2, z: B.z } : { x: this.G.player.x, y: this.bikeY, z: this.G.player.z };
    c.thirdPerson(dt, p, { headY: 1.45, shoulder: 0.25, dist: c.dist * 1.1 + v * 0.18, fov: 62 + v * 0.7 });
  }
  playerObstacle() { const B = this.phys; return { x: B.x, y: this.bikeY, height: 1.8, pitch: B.pitch, z: B.z, h: B.h, speed: B.v, len: 1.8, wid: 0.6, ped: this.phase === 'push' || (!this.onBikeLane && !this.onRoad) }; }
  location() { const B = this.phys; return { x: B.x, y: this.bikeY, z: B.z, h: B.h }; }
  speed() { return this.phys.v; }
  mapHeading() { return this.phase === 'ride' ? this.phys.h : this.G.xcam.yaw; }
  hudStatus() {
    const lane = this.onBikeLane ? '非机动车道' : this.onRoad ? '<span style="color:#ffb74d">机动车道 · 注意安全</span>' : '';
    const mode = { unlock: '扫码中', mount: '上车中', ride: '骑行', push: '推行 · 计费中', park: '还车中' }[this.phase];
    return { mode, icon: 'bike', speed: this.phys.v * 3.6, sub: [this.tripText(), lane].filter(Boolean).join(' · ') };
  }
  prompts() {
    const out = [];
    if (this.phase !== 'ride' && this.phase !== 'push') return out;
    const nd = this.nearDock;
    if (nd) out.push({ key: 'E', text: `还车 · ${dockName(this.G, nd.dock)}`, action: 'interact', short: '还车' });
    else out.push({ key: 'E', text: this.confirmT > 0 ? '再按一次：停在路边' : '停车（请停到停放点）', action: 'interact', short: '停车', dim: !this.confirmT });
    const pushing = this.phase === 'push';
    out.push({ key: 'F', text: pushing ? '继续骑行' : '下车推行', action: 'exit', short: pushing ? '继续骑行' : '推行', touch: false });
    if (this.G.touch && !pushing) out.push({ text: '冲刺', action: 'sprintToggle', short: this.G.input.touchPedal.sprint ? '结束冲刺' : '冲刺', touch: false });
    return out;
  }
  action(a) {
    const G = this.G, B = this.phys;
    if (this.phase !== 'ride' && this.phase !== 'push') return false;
    if (a === 'exit') { this._togglePush(); return true; }
    if (a === 'interact') {
      if (B.v > 2.2) { G.hud.toast('先减速再停车'); return true; }
      const nd = G.docks.nearest(B.x, B.z, 4, this.bikeY);
      if (nd) { if (nd.dock.n >= nd.dock.cap) { G.hud.toast('停放点已满，请换一个停放点'); return true; } this._park(nd.dock); return true; }
      if (this.confirmT > 0) { this._park(null); return true; }
      const d = G.docks.docksNear(B.x, B.z, 800).map(k => Math.hypot(k.x - B.x, k.z - B.z)).sort((x, y) => x - y)[0];
      G.hud.toast(`请停放到停车点${d ? `（最近约 ${Math.round(d)} m）` : ''}，再按一次仍停在此处`);
      this.confirmT = 3; return true;
    }
    if (a === 'bike') { G.audio.playBell?.(); return true; }
    if (this.phase === 'push') return false;
    if (a === 'view' || a === 'camera') { this.view = this.view === 'third' ? 'first' : 'third'; this._seatAvatar(); G.xcam.blend(0.35); return true; }
    if (a === 'sprintToggle') { G.input.touchPedal.sprint = G.input.touchPedal.sprint ? 0 : 1; return true; }
    return false;
  }
}
