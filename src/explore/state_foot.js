import { BuildingVisit } from './visit.js';
import { visitHall } from '../hub_layout.js';
import { atDepotPlatform, depotTripLabel } from '../depot_boarding.js';
// 步行：加减速、转身、走/跑/慢走、人行道台阶、车辆碰撞与让行、斑马线、站台候车、上车/扫码/进站/进入驾驶
import { PlayerState } from './states.js';
import { knownSeconds, priorityActive } from './signal_display.js';
import { heightOverlap } from '../road_vehicle.js';
import { clamp, lerpAngle, wrapA, circleObb, esc, TAU } from './util.js';
import { stopPanelHTML, platformRows } from './panels.js';
import { PlatformBusPA } from './platform_bus_pa.js';
import { tramArrivalStatus,tramArrivalLabel } from '../tram/public_info.js';
import { stops as tramStops,endIndex as tramEndIndex } from '../tram/ops.js';

const WALK = 5.0, RUN = 7.0, SLOW = 0.75, RAD = 0.32;

/** 步频（每秒完整步态周期数）：步行约 0.82 Hz（步长 0.85 m），跑步约 1.4 Hz */
export function gaitHz(v) { return v < 0.05 ? 0 : clamp(0.55 + 0.17 * v, 0.6, 1.5); }

export class OnFootState extends PlayerState {
  constructor(G) {
    super(G, 'onFoot');
    this.visit = new BuildingVisit(this);
    this.platformPA = new PlatformBusPA(G);
    this.view = 'third'; this.near = {}; this._scanT = 0; this.idleT = 0; this.accel = 0;
  }
  enter(prev, args = {}) {
    this.lastTram=args.lastTram||null;this.tramRequest=null;
    const G = this.G, p = G.player;
    if (G.avatar.parent !== G.scene) G.scene.add(G.avatar);
    G.avatar.visible = this.view !== 'first';
    G.avatar.userData.setHeadVisible(true);
    p.vy = 0; p.v = p.v || 0;
    if (prev && !args.spawn) G.xcam.blend(args.blend ?? 0.6);
    G.xcam.minDist = 1.4; G.xcam.maxDist = 9;
    if (prev && prev.name !== 'onFoot') G.xcam.yaw = args.yaw ?? G.xcam.yaw;
    this.near = {}; this._scanT = 0;
  }
  exit() {
    this.tramRequest=this.lastTram=null;
    this.visit.clear();
    this.G.traffic.setPlayerCrosswalk(null);
    this.platformPA.leave();
    if (this.G.busWait) this.G.setBusWait(null);
    this.idleT = 0;
  }

  look(dx, dy, zoom) {
    const ride = this.visit.ride;
    if (ride && !this.visit.site.wood && (dx || dy)) {
      ride.pan = true;
    }
    if((dx||dy)&&this.G.taxi)this.G.taxi.face=null;
    super.look(dx, dy, zoom);
  }
  update(dt, phoneOpen) {
    const G = this.G, p = G.player, inp = G.input, cam = G.xcam;
    const visit = this.visit;
    if(visit.ride){ visit.advance(dt); return; }
    let m = phoneOpen || G.hud.helpOpen ? { x: 0, y: 0, mag: 0 } : inp.move();
    if(G.taxi?.walking||G.taxi?.face){
      const tracking=G.taxi.panel.el&&G.taxi.panel.tab==='order';
      m=G.taxi.walkInput(m,dt,(!phoneOpen||tracking)&&!G.hud.helpOpen&&!visit.inside);
    }
    const run = inp.run() && m.y > -0.3, slow = inp.slow();
    let vmax = run ? RUN : slow ? SLOW : WALK;
    let target = 0, wantH = p.h;
    if (m.mag > 0.06) {
      const yaw = cam.yaw;
      const dx = Math.sin(yaw) * m.y - Math.cos(yaw) * m.x, dz = Math.cos(yaw) * m.y + Math.sin(yaw) * m.x;
      wantH = Math.atan2(dx, dz);
      target = vmax * Math.min(1, m.mag / 0.9);
    }
    if (p.stagger > 0) { p.stagger = Math.max(0, p.stagger - dt); target *= 0.25; }
    const v0 = p.v;
    // 起步加速度：步行 ~3 m/s²，跑步 ~5 m/s²；停下 ~7 m/s²
    const a = target > p.v ? (run ? 9 : 8) : 12;
    p.v += clamp(target - p.v, -a * dt, a * dt);
    if (p.v < 0.02 && target === 0) p.v = 0;
    this.accel += ((p.v - v0) / Math.max(dt, 1e-3) - this.accel) * Math.min(1, dt * 6);
    let moveH;
    if (this.view === 'first') {
      p.h = lerpAngle(p.h, cam.yaw, Math.min(1, dt * 12));
      moveH = wantH;
    } else {
      const diff = wrapA(wantH - p.h);
      const turnRate = p.v > 3 ? 6 : 10;           // 跑步时转身慢一些
      if (m.mag > 0.06) p.h += clamp(diff, -turnRate * dt, turnRate * dt);
      if (Math.abs(diff) > 2.0) p.v *= Math.max(0, 1 - dt * 8);   // 急转身先减速
      moveH = p.h;
    }
    const kd = Math.exp(-dt * 4); p.kx *= kd; p.kz *= kd;
    const nx = p.x + Math.sin(moveH) * p.v * dt + p.kx * dt, nz = p.z + Math.cos(moveH) * p.v * dt + p.kz * dt;
    let r;
    if(visit.inside) r=visit.move(nx,nz);
    else {
      r = G.wq.moveCircle(p.x, p.z, nx, nz, RAD, p.y, p.edgeHint);
    const d = G.resolveDynamic(r.x, r.z, RAD, p.v);
    if (d.hit && p.stagger < 0.3) G.knock(d.hit);
    r = G.wq.moveCircle(p.x, p.z, d.x, d.z, RAD, p.y, p.edgeHint);
    }
    const moved = Math.hypot(r.x - p.x, r.z - p.z) / Math.max(dt, 1e-3);
    if (r.blocked && moved < p.v * 0.5) p.v = Math.max(0, Math.min(p.v, moved + 0.3));
    p.x = r.x; p.z = r.z;
    if(!visit.inside) {
    // 走进地铁出入口亭 / 楼梯塔：无缝切换到车站内步行（不传送）
    if (G.metroHook) { const me = G.wq.metroEntryAt(p.x, p.z, p.y); if (me && G.enterMetroStation(me.station.id, me.idx, { walk: true })) return; }
    // 地面：上台阶（路缘 0.15 m）约 0.1 s 抬起，下台阶自由落下
    const surf = G.wq.surface(p.x, p.z, p.y, p.edgeHint);
    this.surf = surf;
    if (surf.e) p.edgeHint = surf.e.id;
    const island=G.traffic.trams?.platform(p);
    const gy = island?.y??surf.y;
    if (gy > p.y + 0.002) { p.y = Math.min(gy, p.y + dt * 1.6); p.vy = 0; }
    else if (gy < p.y - 0.002) { p.vy = (p.vy || 0) - 9.8 * dt; p.y = Math.max(gy, p.y + p.vy * dt); if (p.y <= gy) p.vy = 0; }
    else p.y = gy;
    // 斑马线占用（让 AI 车辆停让）
    const cw = surf.kind === 'road' ? G.wq.crosswalkAt(p.x, p.z, 0.4, p.y) : null;
    G.traffic.setPlayerCrosswalk(cw ? cw.node + ':' + cw.edge : null);
    this.onRoad = surf.kind === 'road' && !cw && !island;
    this.onCw = cw;
    }
    // 动画
    p.phase = (p.phase + TAU * gaitHz(p.v) * dt) % (TAU * 1000);
    const av = G.avatar;
    av.position.set(p.x, p.y, p.z); av.rotation.set(0, p.h, 0);
    av.visible = this.view !== 'first';
    av.userData.animate({ mode: 'walk', speed: p.v, phase: p.phase, accel: this.accel, stagger: p.stagger, time: G.time, dt });
    // 附近可互动对象
    if(visit.inside) return;
    visit.approach();
    this._scanT -= dt;
    if (this._scanT <= 0) { this._scanT = 0.1; this._scan(); }
    this._busWaitLogic(dt);
    if(this.tramRequest&&!phoneOpen&&!G.hud.helpOpen)this._waitForTram();
  }
  _waitForTram(){
    const G=this.G,net=G.traffic.trams,q=this.tramRequest;
    if(net?.platform(G.player)?.i!==q.index){
      this.tramRequest=null;G.hud.toast('已取消电车候车');return;
    }
    // An arriving scheduled train takes precedence. Otherwise wait for
    // real clearance before starting the requested driving or riding mode.
    this.tramCheck=(this.tramCheck||0)-1;
    if(this.tramCheck>0)return;
    this.tramCheck=15;
    const car=net.add(q.index,q.dir,q.role!=='manual',true);
    if(car)G.setState('tram',{...q,car});
  }
  _scan() {
    const G = this.G, p = G.player, n = {};
    // 自己的车：靠近车身 2.2 m 内
    if (G.car && G.car.parked && heightOverlap(p, G.car.phys)) {
      const c = G.car, o = { x: c.phys.x, z: c.phys.z, h: c.phys.h, len: c.T.length, wid: c.T.width };
      if (circleObb(p.x, p.z, 2.0, o)) n.car = c;
    }
    // 公交：停站开门（前门）
    let bb = null, bd = 4.5;
    for (const b of G.traffic.buses) {
      if (!heightOverlap(p,b)) continue;
      const board=b.depotBoarding;
      if (b.inService===false && (!board || board.closing || !atDepotPlatform(board.site.boarding,p,true))) continue;
      if (Math.abs(b.x - p.x) > 16 || Math.abs(b.z - p.z) > 16) continue;
      if (b.state !== 'dwell' && b.state !== 'closing' && !G.traffic.canRecallBus(b)) continue;
      const d0 = b.doorWorldPos(0), dd = Math.hypot(d0.x - p.x, d0.z - p.z);
      if (dd < bd) { bd = dd; bb = b; }
      const dr = b.doorWorldPos((b.doorCount || 2) - 1);
      if (!bb && Math.hypot(dr.x - p.x, dr.z - p.z) < 1.8) n.rearDoorBus = b;
    }
    n.bus = bb;
    n.depot = G.city.busDepots?.find(d=>d.boarding && atDepotPlatform(d.boarding,p));
    if(n.depot) n.depotBus=G.traffic.buses.find(b=>b.opsTrip?.depot===n.depot && b.opsPhase==='yard-out' &&
      b._yard?.boardS!=null && !b._yard.boardDone && !b.depotBoarding?.closing);
    const dk = G.docks.nearest(p.x, p.z, 1.6, p.y); if (dk && dk.dock.n > 0) n.dock = dk.dock; else if (dk) n.emptyDock = dk.dock;
    const sb = G.docks.nearestStray(p.x, p.z, 2.0, p.y); if (sb) n.stray = sb.stray;
    const me = G.wq.nearestMetroEntrance(p.x, p.z, 4.5, p.y); if (me) n.ent = me;
    const st = G.wq.nearestStop(p.x, p.z, 15, p.y); if (st) n.stop = st;
    if (st?.stop.id !== this.zoneTab?.id) this.zoneTab = null;
    const cw = G.wq.nearCrosswalk(p.x, p.z, 6, p.y); n.cw = cw;
    n.hall = visitHall(G.city,p);
    if (!n.hall?.service) this._guide=null;
    this.near = n;
  }
  /** 站台：站定 2 s 自动“等候任意线路”，离开 25 m 取消 */
  _busWaitLogic(dt) {
    const G = this.G, n = this.near, w = G.busWait;
    this.platformPA.update(dt);
    if (w) {
      const st = G.city.stops[w.stopId];
      if (Math.hypot(st.x - G.player.x, st.z - G.player.z) > 25 || n.stop?.stop.id === st.pair && n.stop?.d < 8) { G.setBusWait(null); if (!w.auto) G.hud.toast('已离开站台，取消候车'); return; }
      // 车已进站开门：让司机等玩家（走向车门途中）
      const bus = this._busForWait();
      if(bus&&bus.dwell>=(G.settings.maxDwell??30)-6&&this._warnBus!==bus){
        this._warnBus=bus;G.hud.toast('即将关门，请尽快上车');
      }
      if(!bus)this._warnBus=null;
      G.passengers.setPlayerHold(bus);
      return;
    }
    if (n.stop && n.stop.d < 8 && G.player.v < 0.2) { this.idleT += dt; if (this.idleT > 2) { G.setBusWait(n.stop.stop.id, null, true); this.idleT = 0; } }
    else this.idleT = 0;
  }
  _busForWait() {
    const G = this.G, w = G.busWait; if (!w) return null;
    let nearest = null, distance = 30;
    for (const b of G.traffic.buses) {
      if (b.state !== 'dwell' || b.curStop !== w.stopId || (w.lines && !w.lines.has(b.lineId)) ||
          !heightOverlap(G.player,b) || (b.passengers?.length ?? 0) >= (b.capacity ?? Infinity) ||
          (!b.geo?.loop && b.stopIdx + 1 >= (b.geo?.stopAt?.length ?? 0))) continue;
      const p = b.doorWorldPos(0), d = Math.hypot(p.x-G.player.x,p.z-G.player.z);
      if (d < distance) { nearest = b; distance = d; }
    }
    return nearest;
  }

  updateCamera(dt) {
    if(this.visit.inside) return this.visit.camera(dt);
    const G = this.G, p = G.player;
    if (this.view === 'first') {
      const s = Math.sin(p.h), c = Math.cos(p.h), bob = Math.sin(p.phase * 2) * 0.025 * clamp(p.v / 2, 0, 1);
      G.xcam.firstPerson(dt, { x: p.x + s * 0.1, y: p.y + G.avatar.userData.height * 0.93 + bob, z: p.z + c * 0.1 }, { fov: 72 });
    } else G.xcam.thirdPerson(dt, { x: p.x, y: p.y, z: p.z }, { headY: 1.5, shoulder: 0.38, fov: 60 + clamp((p.v - 2) * 1.2, 0, 5) });
  }
  playerObstacle() { const p = this.G.player; return { x: p.x, y: p.y, height: 1.8, z: p.z, h: p.h, speed: p.v, len: 0.6, wid: 0.6, ped: true }; }
  speed() { return this.G.player.v; }
  mapHeading() { return this.G.xcam.yaw; }

  // ---------------- HUD ----------------
  hudStatus() {
    if(this.visit.inside) return this.visit.status();
    const G = this.G, p = G.player;
    let sub = '';
    if (G.busWait) { const st = G.city.stops[G.busWait.stopId]; sub = `候车中 · ${esc(st?.name || '')}`; }
    else if (G.car) { const d = Math.hypot(G.car.phys.x - p.x, G.car.phys.z - p.z); if (d > 6) sub = `你的车在 ${Math.round(d)} m 外`; }
    if (this.near.hall) sub = this.near.hall.h.name+' · '+this.near.hall.area;
    if (this.near.depot) sub = '场站候车区 · 只在车辆停稳开前门后上车';
    if (this.onRoad) sub = '<span style="color:#ffb74d">⚠ 你在车行道上，注意来车</span>';
    return { mode: p.v > 3 ? '奔跑' : p.v > 0.1 ? '步行' : '站立', icon: 'walk', speed: p.v * 3.6, sub };
  }
  prompts() {
    if(this.visit.inside || this.visit.atDoor) return this.visit.prompts();
    const G = this.G, n = this.near, out = [];
    const net=G.traffic?.trams,idx=net?.nearby(G.player,23);
    if(idx>=0)out.push({key:'T',text:'T1 '+G.city.tram.stops[idx].name+' · 乘车',action:'tramBoard',short:'有轨 T1'});
    if(n.hall?.service) {
      const viewing=this._guide===n.hall.service;
      out.push({key:'E',text:viewing?'收起接驳信息':'查看公交与地铁接驳',action:'interact',short:viewing?'收起':'查换乘',touch:false});
    }
    if (n.car) out.push({ key: 'E', text: '进入驾驶 · ' + G.car.T.name, action: 'interact', short: '上车' });
    if (n.bus) {
      const b = n.bus, line = G.city.lines[b.lineId];
      const term = b.state !== 'drive' && !b.geo.loop && b.stopIdx >= b.geo.stopAt.length - 1;
      if (term) out.push({ text: `${line.name} 终点站，不载客` });
      else if (b.state === 'dwell' && b.doorT >= 1) out.push({ key: 'E', text: b.depotBoarding ? `场站上车 · ${line.name} · 始发站 ${depotTripLabel(b.opsTrip)}` : `刷卡上车 · ${line.name}`, action: 'interact', short: '上车' });
      else if (b.state === 'dwell') out.push({ text: '车门正在打开…' });
      else if (b.state === 'drive') out.push({ key: 'E', text: '招手示意司机停车', action: 'interact', short: '招手' });
      else out.push({ key: 'E', text: '拍门示意司机', action: 'interact', short: '拍门' });
    } else if (n.rearDoorBus) out.push({ text: '请到前门刷卡上车' });
    if (n.dock) out.push({ key: 'E', text: `扫码骑车 · 剩余 ${n.dock.n} 辆`, action: 'interact', short: '扫码' });
    else if (n.stray) out.push({ key: 'E', text: '扫码骑车', action: 'interact', short: '扫码' });
    else if (n.emptyDock) out.push({ text: '这个停放点暂时没有车' });
    if (n.ent) out.push(G.metroHook ? { text: `${n.ent.station.name}站 ${n.ent.ent.label || ''} · 走进出入口即可进站`, dim: true } : { key: 'E', text: `进站 · ${n.ent.station.name}站 ${n.ent.ent.label || ''}`, action: 'interact', short: '进站' });
    if (!G.taxi?.order && !G.taxi?.driver && !out.some(o => o.action) && !G.touch && !n.hall) {
      if (!G.car || Math.hypot(G.car.phys.x - G.player.x, G.car.phys.z - G.player.z) > 60) out.push({ key: 'G', text: '召唤车辆', dim: true });
    }
    if (G.touch && !G.taxi?.order && !G.taxi?.driver && !n.hall) out.push({ text: '召唤', action: 'summon', short: '召唤车辆', touch: false });
    return out;
  }
  rightPanel() {
    if(this.visit.inside) return this.visit.panel();
    const n = this.near;
    if(n.hall?.service && this._guide===n.hall.service) {
      const h=n.hall.h;
      return '<div class="xp-card"><h3>'+esc(h.name)+'<em>地面换乘</em></h3><div>'+
        (h.air?'出门沿雨廊至公交站。地铁 4 号线机场站 B 口，10 号线机场航站楼站 B / C 口。':'从南广场前往公交枢纽或地铁 2 / 4 号线 E 口。')+
        '</div><div>公交 · '+h.hub.busLines.map(esc).join(' / ')+'</div></div>';
    }
    if(n.depot) {
      const b=n.depotBus;
      const detail=b ? esc(b.line.name)+' · 始发站 '+depotTripLabel(b.opsTrip) : '等待下一辆进候车区的出场车辆';
      return `<div class="xp-card"><h3>${esc(n.depot.name)}<em>场站候车区</em></h3><div>${detail}</div></div>`;
    }
    if (n.stop) return stopPanelHTML(this.G, n.stop.stop, n.stop.d);
    return '';
  }
  pedSignal() {
    const G = this.G, n = this.near; if (!n.cw) return null;
    const cw = n.cw.cw, sg = G.signals;
    if (!sg.isSignalized?.(cw.node) && !cw.tramPedAccess && !priorityActive(sg, cw.node)) return null;
    const ps = sg.pedState?.(cw.node, cw.edge); if (!ps) return null;
    // 与行人 AI 同源：放行倒计时不包括清空尾段，清空中仍显示下次可走时间。
    const remain = knownSeconds(ps, ps.displayRemain ?? (ps.walk ? ps.remain : null));
    return { walk: ps.walk, remain: remain == null ? null : remain / Math.max(0.5, sg.timeScale || 1) };
  }

  // ---------------- 动作 ----------------
  action(a, p = {}) {
    if(this.visit.action(a,p)) return true;
    const G = this.G, n = this.near;
    if (a==='tramBoard'||a==='time'||(a==='interact'&&G.traffic.trams?.platform(G.player))) {
      const net=G.traffic?.trams,idx=net?.nearby(G.player,23);
      if(idx>=0){
        if(this.tramRequest){this.tramCheck=0;this._waitForTram();return}
        const open=t=>t.stopped===idx&&t.door>.95&&t.phase==='open'&&!t.finished;
        // Both directions can be boarding at the same island.
        const car=net.live.includes(this.lastTram)&&open(this.lastTram)?this.lastTram:net.live.find(open);
        if(car)return G.setState('tram',{role:'ride',car});
        const rows=[1,-1].map(dir=>({dir,status:tramArrivalStatus(net,idx,dir)})).filter(r=>r.status.kind!=='terminal');
        const available=rows.filter(r=>r.status.kind!=='closed');
        const show=available.length?available:rows;
        const summary=show.map(({dir,status})=>'往'+tramStops[tramEndIndex(dir)].name+'：'+tramArrivalLabel(status)).join('；');
        G.hud.toast(available.length?'T1 '+summary+' · 开门后上车':'T1 已结束运营');return
      }
    }
    if(a==='interact'){
      if(n.hall?.service) {
        this._guide=this._guide===n.hall.service?null:n.hall.service;
        G.hud.setRight(this.rightPanel());
        G._updateHud?.(0);
        return true;
      }
      if (n.car) { G.setState('driving', { enter: true }); return true; }
      if (n.bus) {
        const b = n.bus;
        if (b.inService===false && (!b.depotBoarding || b.depotBoarding.closing || !atDepotPlatform(b.depotBoarding.site.boarding,G.player,true))) return false;
        if (b.state === 'drive') {
          G.hud.toast(G.traffic.recallBus(b) ? '司机正在停车，请稍候' : '车辆已驶离');
          return true;
        }
        if (!b.geo.loop && b.stopIdx >= b.geo.stopAt.length - 1) { G.hud.toast('终点站，车辆不再载客'); return true; }
        if (b.state === 'dwell' && b.doorT >= 1) {
          if (!G.passengers.reservePlayerBoard(b)) { G.hud.toast(b.doorCount===1?'请等中门空出，或等下一班车':'请等前门空出，或等下一班车'); return true; }
          G.setState('busPassenger', { bus: b, board: true }); return true;
        }
        if (b.state === 'closing' && b._knocked !== b.curStop) {
          b._knocked = b.curStop; b.state = 'dwell'; b.dwell = 0; b._reopened = true;
          G.passengers.setPlayerHold(b);
          G.hud.toast('司机看到你了，重新开门'); return true;
        }
        G.hud.toast('车门正在开关，请稍候'); return true;
      }
      if (n.dock) { G.setState('cycling', { dock: n.dock }); return true; }
      if (n.stray) { G.setState('cycling', { stray: n.stray }); return true; }
      if (n.ent && !G.metroHook) { G.enterMetroStation(n.ent.station.id, n.ent.idx); return true; }
      if (n.stop) { this._pick('any'); return true; }
      G.hud.toast(G.touch ? '附近没有可互动的对象' : '附近没有可互动的对象（G 召唤车辆）');
      return true;
    }
    if (a === 'bike') {
      if (n.dock || n.stray) return this.action('interact');
      const d = G.docks.docksNear(G.player.x, G.player.z, 600).sort((x, y) => Math.hypot(x.x - G.player.x, x.z - G.player.z) - Math.hypot(y.x - G.player.x, y.z - G.player.z))[0];
      G.hud.toast(d ? `最近的共享单车停放点约 ${Math.round(Math.hypot(d.x - G.player.x, d.z - G.player.z))} m（小地图黄色方块）` : '附近没有共享单车停放点');
      return true;
    }
    if (a === 'view' || a === 'camera') {
      this.view = this.view === 'third' ? 'first' : 'third';
      G.xcam.blend(0.35);
      if (this.view === 'first') G.xcam.fpPitch = 0;
      return true;
    }
    if (a.startsWith('pick')) { this._pick(a === 'pick0' ? 'any' : Number(a.slice(4)) - 1); return true; }
    if (a === 'zoneTab' && n.stop) {
      this.zoneTab = { id: n.stop.stop.id, index: Number(p.id) };
      G.hud.setRight(this.rightPanel());
      return true;
    }
    if (a === 'waitLine') { this._pickLine(Number(p.id)); return true; }
    return false;
  }
  _pick(i) {
    const G = this.G, n = this.near; if (!n.stop) return;
    if (i === 'any') { G.setBusWait(n.stop.stop.id, null); return; }
    const e = platformRows(G, n.stop.stop).rows[i]; if (!e) return;
    this._pickLine(e.lineId);
  }
  _pickLine(lid) {
    const G = this.G, n = this.near; if (!n.stop) return;
    const w = G.busWait && G.busWait.stopId === n.stop.stop.id ? G.busWait : null;
    let set = w && w.lines ? new Set(w.lines) : new Set();
    if (set.has(lid)) set.delete(lid); else set.add(lid);
    G.setBusWait(n.stop.stop.id, set.size ? [...set] : null);
  }
}
