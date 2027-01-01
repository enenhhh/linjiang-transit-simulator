import { trackSound, doorSound } from '../metro/sound.js';
import { codeOf, keyOf } from '../keymap.js';
// 游览模式：步行乘坐地铁（G.metroHook 的实现）。不依赖 three（相机通过 G.xcam，渲染通过 G.metroView 的公开接口），node 可测。
// 空间：station（车站可行走模型 src/metro/walk.js：出入口亭 → 楼梯/扶梯 → 通道 → 站厅 → 闸机 → 楼扶梯 → 站台 → 屏蔽门）
//       train  （车厢局部坐标 ta/tx：随列车运动，可在各节车厢之间走动、坐下、抓扶手）
// 状态由位置决定：走进出入口亭 → metroPassenger；从出入口走出到街面 → onFoot。车门开启时穿过屏蔽门门洞即进入/离开车厢。
import { stationWalk, walkSearch, WALK, TOWER, trainStand, carOf, carToWorld, worldToCar, TRAIN_SEATS, seatTaken, standingPax, fareBetween, CAR, TRAIN_FLOOR } from '../metro/walk.js';
import { inService, stationLabel, METRO_SERVICE } from '../metro/service.js';
import { fmtHM, metroLegs, metroRoute, tripSummary } from '../transit_plan.js';
import { getMetroLayout } from '../metro/layout.js';
import { CONSIST } from '../metro/train.js';
import { CBTC } from '../metro/signal.js';
import { activeMetroNotice } from '../metro/passenger_info.js';
import { MetroAnnouncer } from '../metro/announce.js';
import { metroGuide, pendingSight, updateSight } from '../metro/destination_pa.js';
import { MetroAudio } from '../metro/drive_audio.js';
import { MetroLifts } from './metro_lifts.js';
import { liftToward } from '../metro/lift.js';
import { pinyin } from '../metro/render_util.js';
import { clamp, wrapA, lerpAngle, esc, TAU } from './util.js';

const TL = CONSIST.length;
const SP = { walk: 5.0, run: 7.0, slow: 0.7, stairs: 2.6, esc: 2.4, train: 2.6, trainRun: 4.0 };
const SKIP = 30;                                       // 快进倍率
const EYE = 1.62;
const lineName = (id) => `${id}号线`;
const serviceName = (t) => t.express ? '快车' : '普通车';
const trainName = (t) => lineName(t.lineId) + (t.lineId === 10 ? ' · ' + serviceName(t) : '');
const fmtMin = (s) => (s < 45 ? '即将进站' : `${Math.max(1, Math.round(s / 60))} 分钟`);

export class MetroRide {
  constructor(G) {
    this.G = G; this.city = G.city; this.LA = (G.metroView && G.metroView.LA) || getMetroLayout(G.city); this.M = G.city.metro;
    this.ops = G.metroOps;
    this.ann = new MetroAnnouncer(G.ann || null, G.audio || null, pinyin);
    this.ann.onCaption = (c) => { this._cap = { ...c, t: c.dur }; G.hud?.setCaption?.(c.zh, c.en); };
    this.lifts = new MetroLifts(this);
    this.balance = 100; this.ticket = null; this.trips = [];
    this.space = 'station'; this.view = 'third'; this.trainView = 'first';
    this.time = 0; this.skip = 1; this.auto = null; this.events = [];
    this._seen = new Map(); this._gates = new Set(); this._navT = 0; this.guide = null;
  }
  // ---------------- 生命周期 ----------------
  enter(G, station, entranceIdx, prev) {
    this.G = G; this.ops = G.metroOps; this._arrived = null; this._left = false;
    if (!this.ops) return false;
    const p = G.player;
    this._setStation(station.id);
    let s = this.sw.stand(p.x, p.z, p.y, null) || this.sw.sample(p.x, p.z, p.y, null);
    if (!s) {   // 兼容：从别处直接进入（例如按 E）→ 放到出入口亭内
      const k = this.sw.kiosks.find(k => k.idx === entranceIdx) || this.sw.kiosks[0];
      const q = k.tower ? k.F.P(TOWER.a0 + 0.8, 0) : k.F.P(4.3, 0);
      p.x = q[0]; p.z = q[1]; p.y = k.tower ? k.plan.y0 : 0.25;
      s = this.sw.sample(p.x, p.z, p.y, null);
    }
    this.space = 'station'; this.cur = s ? s.cell : null; this.train = null; this.seat = null;
    this.view = prev && prev.view === 'first' ? 'first' : 'third';
    this.entIdx = entranceIdx;
    this._hdr = null; this.setSkip(false);
    G.avatar.userData.setHeadVisible?.(true);
    G.xcam.minDist = 0.8; G.xcam.maxDist = 6; if (G.xcam.dist > 4.5) G.xcam.dist = 4.5;
    this.log('enter', { station: station.name, ent: entranceIdx });
    return true;
  }
  exit(G, next, args = {}) {
    this.lifts.reset();
    if (this.train) this.train.rider = false;
    for (const g of this._gates) this._closeGate(g, true);
    this._gates.clear();
    this.setSkip(false);
    try { G.audio?.setMetroAmbience?.({ k: 0 }); if (this.maudio) { this.maudio.dispose(); this.maudio = null; } } catch (e) { /* ignore */ }
    G.hud?.setCaption?.('', ''); G.hud?.setGuide?.(null);
    if (this.view === 'first' || this.space === 'train') G.avatar.visible = true;
    void next; void args;
  }
  log(type, o = {}) { this.events.push({ type, t: +this.time.toFixed(2), ...o }); if (this.events.length > 300) this.events.shift(); }
  _setStation(sid) {
    this.lifts.reset();
    this.setSkip(false);
    this._exitLabel = null; this._outsideGate = null; this._hallPath = this._passTurn = null; this._navT = 0; this.sid = sid; this.S = this.M.stations[sid];
    this.sw = stationWalk(this.LA, sid, this.city, { groundY: (x, z) => this.G.wq ? this.G.wq.groundY(x, z) : 0.15 });
  }

  // ---------------- 输入 ----------------
  _input(phoneOpen) {
    const G = this.G;
    if (this.auto) return this._autoInput();
    if (phoneOpen || G.hud?.helpOpen) return { x: 0, z: 0, mag: 0, run: false, slow: false };
    const m = G.input.move(), yaw = G.xcam.yaw;
    const dx = Math.sin(yaw) * m.y - Math.cos(yaw) * m.x, dz = Math.cos(yaw) * m.y + Math.sin(yaw) * m.x, L = Math.hypot(dx, dz) || 1;
    return { x: dx / L, z: dz / L, mag: m.mag, run: G.input.run() && m.y > -0.3, slow: G.input.slow() };
  }

  // ---------------- 每帧 ----------------
  update(G, dt, phoneOpen) {
    this.time += dt;
    const inp = this._input(phoneOpen);
    if (this.space === 'station') this._stationStep(dt, inp);
    else {
      if (this.sw?.lifts.some(car => car.phase !== 'idle')) this.lifts.tickCars(dt);
      this._trainStep(dt, inp);
    }
    if (this._left) return;
    this._gateTick(dt);
    this._watch(dt);
    this._skipTick(dt);
    this._avatar(dt);
    this._navTick(dt);
    this._audio(dt);
    if (this._cap) { this._cap.t -= dt; if (this._cap.t <= 0) { this._cap = null; G.hud?.setCaption?.('', ''); } }
    if (this.auto) this._autoTick(dt);
  }

  // ---------------- 车站内步行 ----------------
  _portals() {
    // 只让本车、本层、本股道的一组门洞生效，按列车而非按 24 扇门重复做检查。
    const docked = [];
    for (const t of this.ops.trains) {
      if (t.stationId !== this.sid || t.state === 'run' || t.v !== 0) continue;
      const st = t.path.stops[t.stopIdx];
      if (!st || st.stationId !== this.sid || st.doorSide !== t.doorSide || Math.abs(t.d - st.d) > CBTC.window) continue;
      if ((t.closingService || (st.terminal && t.state === 'dwell')) && t !== this.train) continue;
      // 下车不受限制；满员列车不能再从站台走进车厢。
      if (t!==this.train && t.load>=(t.dyn?.spec.capAW3??Infinity)) continue;
      const ds = t.doorState, left = this._doorSx(t) > 0, state = left ? ds.left : ds.right;
      if ((state === 'open' || state === 'opening') && (left ? ds.kLeft : ds.kRight) > 0.9) docked.push(t);
    }
    this.sw.setPortals(P => {
      P.train = docked.find(t => t.lineId === P.lineId && t.path.stops[t.stopIdx].track === P.track) || null;
      return !!P.train;
    });
  }
  _stationStep(dt, inp) {
    const G = this.G, p = G.player, sw = this.sw;
    this._portals();
    if (this.lifts.step(dt, inp)) return;
    let cur = this.cur;
    // 当前位置失效（门关闭时站在门洞里）：推回站台
    if (!cur || cur.enabled === false || !sw.stand(p.x, p.z, p.y, cur)) {
      const fix = this._unstick(p);
      if (fix) { p.x = fix.x; p.z = fix.z; p.y = fix.y; cur = this.cur = fix.cell; }
    }
    const onStairs = cur && cur.kind === 'stairs', onEsc = cur && cur.kind === 'esc';
    let vmax = inp.run ? SP.run : inp.slow ? SP.slow : SP.walk;
    if (onStairs) vmax = Math.min(vmax, SP.stairs * (inp.run ? 1.5 : 1)); else if (onEsc) vmax = Math.min(vmax, SP.esc);
    const target = inp.mag > 0.06 ? vmax * Math.min(1, inp.mag / 0.9) : 0;
    const a = target > p.v ? 9 : 12;
    p.v += clamp(target - p.v, -a * dt, a * dt); if (p.v < 0.02 && !target) p.v = 0;
    if (inp.mag > 0.06) {
      const want = Math.atan2(inp.x, inp.z);
      if (this.view === 'first' && !this.auto) p.h = lerpAngle(p.h, G.xcam.yaw, Math.min(1, dt * 12));
      else if (this.auto) p.h = lerpAngle(p.h, want, Math.min(1, dt * 14));
      else { const d = wrapA(want - p.h); p.h += clamp(d, -9 * dt, 9 * dt); if (Math.abs(d) > 2) p.v *= Math.max(0, 1 - dt * 8); }
    }
    const mh = (this.view === 'first' || this.auto) && inp.mag > 0.06 ? Math.atan2(inp.x, inp.z) : p.h;
    let nx = p.x + Math.sin(mh) * p.v * dt, nz = p.z + Math.cos(mh) * p.v * dt;
    // 闸机通道吸附：在通道内行走时把人往通道中线上带（通道净宽约 0.7 m）
    if (p.v > 0.1) { const n = this._nearGate(); if (n && n.d < 1.1) { const g = n.g, l = g.F.L(nx, nz), dv = g.v - l.v; if (Math.abs(dv) < 0.36) { const k = clamp(dv, -dt * 1.5, dt * 1.5); nx += g.F.rx * k; nz += g.F.rz * k; } } }
    if (onEsc && cur.esc) { const s = cur.esc.dirU * cur.esc.speed * dt; nx += cur.F.fx * s; nz += cur.F.fz * s; }
    const r = sw.move(p.x, p.z, p.y, nx, nz, cur);
    const moved = Math.hypot(r.x - p.x, r.z - p.z) / Math.max(dt, 1e-3);
    if (r.blocked && moved < p.v * 0.5) p.v = Math.max(0, Math.min(p.v, moved + 0.3));
    this._blockedT = r.blocked && target > 0 && moved < 0.2 ? (this._blockedT || 0) + dt : 0;
    p.x = r.x; p.z = r.z; this.cur = r.cell;
    // 高度：上台阶抬起、下台阶落下（楼梯踏步可见）
    if (r.y > p.y) p.y = Math.min(r.y, p.y + dt * 2.4); else p.y = Math.max(r.y, p.y - dt * 3.2);
    if (Math.abs(r.y - p.y) > 0.6) p.y = r.y;
    p.phase = (p.phase + TAU * clamp(0.55 + 0.17 * p.v, 0.6, 1.5) * (p.v > 0.05 ? 1 : 0) * dt) % (TAU * 1000);
    this.speedNow = p.v;
    const c = this.cur;
    if (!c) return;
    // 走出出入口 → 地面步行
    if (c.kind === 'exit') { this._leaveToStreet(); return; }
    // 穿过屏蔽门 → 车厢
    if (c.kind === 'portal' && c.train) {
      const l = c.F.L(p.x, p.z);
      if (l.v * c.tsd > c.cross * c.tsd + 0.1) this._boardFrom(c, c.train);
    }
  }
  _unstick(p) {
    const sw = this.sw;
    for (let rr = 0.1; rr <= 2.0; rr += 0.1) for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8, x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
      const s = sw.stand(x, z, p.y, null); if (s && s.cell.kind !== 'portal') return { x, z, y: s.y, cell: s.cell };
    }
    return null;
  }
  _leaveToStreet() {
    const G = this.G;
    this._left = true;
    this.log('leave', { station: this.S.name });
    const P = this._plan(), out = P?.legs.findIndex(l => l.type === 'metroOut' && l.station === this.sid);
    if (out >= 0) { this._groundFrom = out + 1; this._busTrace = null; this._reenter = null; }
    else if (P?.legs.some(l => l.type === 'metro')) this._reenter = this.sid;
    G.states.metroPassenger.leave(null, { blend: 0.25, yaw: G.xcam.yaw, keepY: true });
  }

  // ---------------- 上车 / 车内 ----------------
  // 屏蔽门沿线路正向编号，车门从物理 A 端编号；换端或反向时反转一次。
  _doorIndex(t, i) { return (t.dir > 0) === t.aEnd ? i : CONSIST.doorOffsets.length - 1 - i; }

  // 只通过同一对已开启的车门与屏蔽门。停车窗内两者不一定正对，取扣除人体半径后的交集。
  _passage(t, cell) {
    if (!cell?.enabled || cell.train !== t) return null;
    const d = CONSIST.doorOffsets[this._doorIndex(t, cell.psd.idx)];
    const P = this.ops.carPose(t, d.car), c = CONSIST.cars[d.car], sx = this._doorSx(t);
    const center = carToWorld(P, sx * CAR.cross, TRAIN_FLOOR, c.center - d.fromHead);
    const door = cell.F.L(center.x, center.z);
    if (Math.abs(center.y - cell.y) > WALK.rim || Math.abs(door.v) > 0.45) return null;
    const half = CAR.openHW - WALK.r - 0.02;
    const lo = Math.max(cell.u0 + WALK.r + 0.02, door.u - half);
    const hi = Math.min(cell.u1 - WALK.r - 0.02, door.u + half);
    if (lo > hi) return null;
    const p = this.G.player, l = cell.F.L(p.x, p.z);
    return { d, P, sx, u: clamp(l.u, lo, hi), lo, hi };
  }
  _boardFrom(cell, t) {
    const G = this.G, p = G.player, gap = this._passage(t, cell);
    if (!gap) return;
    const { d, P, sx, u } = gap;
    const [x, z] = cell.F.P(u, cell.cross + cell.tsd * 0.12);
    if (!this.sw.stand(x, z, p.y, cell)) return;
    const l = worldToCar(P, x, z);
    const ta = CONSIST.cars[d.car].center - l.z, tx = clamp(l.x, -CAR.cross + 0.02, CAR.cross - 0.02);
    if (tx * sx < 0.9 || !trainStand(ta, tx, this._openOf(t))) return;
    this.setSkip(false);
    t.rider = true; this._terminalT = 0;
    this.space = 'train'; this.train = t; this.ta = ta; this.tx = tx; this.vl = { x: 0, z: 0 }; this.seat = null;
    this.lh = wrapA(p.h - P.heading); this._lastH = P.heading; this.cur = null;
    this.drift = 0; this._boardSid = this.sid; this._trainSeen = { notice: t.pis };
    this.prevView = this.view; this.view = this.trainView;
    if (this.view === 'first') { G.xcam.blend(0.35); G.xcam.fpPitch = 0; }
    this.log('board', { train: t.id, line: t.lineId, car: d.car, station: this.S.name });
    G.hud?.toast?.(`已上车 · ${trainName(t)} 开往 ${this._dest(t)}`);
  }
  _openOf(t) { const ds = t.doorState; return { left: ds.left === 'closing' || ds.left === 'warning' ? Math.min(ds.kLeft, 0.5) : ds.kLeft, right: ds.right === 'closing' || ds.right === 'warning' ? Math.min(ds.kRight, 0.5) : ds.kRight }; }
  _dest(t) { const ps = t.path.stops; return ps.length ? this.M.stations[ps[ps.length - 1].stationId].name : ''; }
  _trainStep(dt, inp) {
    const G = this.G, p = G.player, ops = this.ops, t = this.train;
    if (!t || !ops.trains.includes(t)) { this._ejectToPlatform(); return; }
    let ci = carOf(this.ta), P = ops.carPose(t, ci);
    const dH = wrapA(P.heading - this._lastH); this._lastH = P.heading; G.xcam.yaw += dH;
    const open = this._openOf(t);
    // 行进方向（车厢局部 z 上的符号）：aEnd → 朝车 0（+z）
    const travel = t.aEnd ? 1 : -1, acc = t.dyn ? t.dyn.a : 0;
    this.accNow = acc;
    if (this.seat) {
      if (inp.mag > 0.5 && !this.auto) { this._seatHold = (this._seatHold || 0) + dt; if (this._seatHold > 0.35) this._standUp(); }
      else this._seatHold = 0;
    }
    if (!this.seat) {
      const vmax = inp.run ? SP.trainRun : SP.train;
      let wx = 0, wz = 0;
      if (inp.mag > 0.06) { const phi = Math.atan2(inp.x, inp.z) - P.heading; wx = Math.sin(phi) * vmax * Math.min(1, inp.mag / 0.9); wz = Math.cos(phi) * vmax * Math.min(1, inp.mag / 0.9); }
      const k = Math.min(1, dt * 6); this.vl.x += (wx - this.vl.x) * k; this.vl.z += (wz - this.vl.z) * k;
      // 惯性：没抓扶手时，加减速会把人往反方向推
      this.holding = this._nearHold();
      const push = this.holding ? 0 : -acc * travel * 0.16;
      this.drift += (push - this.drift) * Math.min(1, dt * 2);
      if (Math.abs(acc) > 0.55 && !this.holding && inp.mag < 0.06) this.stagger = Math.min(1, (this.stagger || 0) + dt * 0.8); else this.stagger = Math.max(0, (this.stagger || 0) - dt);
      let dz = (this.vl.z + this.drift) * dt, dx = this.vl.x * dt;
      // 车内站立乘客：可以挤过去，但会慢下来（不做硬碰撞，避免高峰时被困）
      if (this._paxHit(this.ta - dz * 4, this.tx + dx * 4)) { dz *= 0.35; dx *= 0.35; this.crowd = true; } else this.crowd = false;
      // 关门过程中站在门口：被门推回车内
      if (Math.abs(this.tx) > 1.0) {
        const side = this.tx > 0 ? 'left' : 'right', st = t.doorState[side];
        if (st === 'warning' || st === 'closing' || st === 'closed') dx += -Math.sign(this.tx) * Math.min(Math.abs(this.tx) - 0.95, dt * 1.2);
      }
      let nta = this.ta - dz, ntx = this.tx + dx;
      // 正对门直走会撞上 x=±0.35 的扶手柱。只在朝开启的门走时沿柱边侧滑，
      // 不扩大门宽，不取消扶手柱碰撞；仍由下方 trainStand 逐步验算。
      const sx = this._doorSx(t);
      if ((sx > 0 ? open.left : open.right) > 0.9 && wx * sx > Math.abs(wz) && dx * sx > 0) {
        const door = CONSIST.cars[ci].doors.find(d => Math.abs(d - this.ta) < CAR.doorHW);
        if (door != null) {
          const off = this.ta - door;
          const target = door + (off < -1e-6 ? -1 : 1) * 0.30;
          const step = Math.abs(dx) * 1.3;
          if (Math.abs(this.tx) < 0.65 || Math.abs(off) > 0.34) nta = this.ta + clamp(target - this.ta, -step, step);
        }
      }
      const ok = (a, x) => trainStand(a, x, open);
      if (!ok(nta, ntx)) { if (ok(nta, this.tx)) ntx = this.tx; else if (ok(this.ta, ntx)) nta = this.ta; else { nta = this.ta; ntx = this.tx; } }
      if (!trainStand(nta, ntx, open)) { const fx = this._trainUnstick(nta, ntx, open); nta = fx[0]; ntx = fx[1]; }
      this.speedNow = Math.hypot(nta - this.ta, ntx - this.tx) / Math.max(dt, 1e-3);
      this.ta = nta; this.tx = ntx;
      if (Math.hypot(this.vl.x, this.vl.z) > 0.15) this.lh = Math.atan2(this.vl.x, this.vl.z);
      if (this.view === 'first' && !this.auto) this.lh = wrapA(G.xcam.yaw - P.heading);
      p.phase = (p.phase + TAU * clamp(0.55 + 0.17 * this.speedNow, 0.6, 1.5) * (this.speedNow > 0.05 ? 1 : 0) * dt) % (TAU * 1000);
    } else this.speedNow = 0;
    ci = carOf(this.ta); P = ops.carPose(t, ci);
    const z = CONSIST.cars[ci].center - this.ta, lx = this.seat ? this.seat.s.x * 0.94 : this.tx, lz = this.seat ? this.seat.s.z : z;
    const w = carToWorld(P, lx, TRAIN_FLOOR, lz);
    p.x = w.x; p.y = w.y; p.z = w.z; p.h = P.heading + (this.seat ? this.seat.s.h : this.lh); p.v = this.speedNow;
    this.ci = ci; this.pose = P;
    // 走出车门 → 站台
    if (!this.seat && Math.abs(this.tx) > CAR.cross && t.state !== 'run' && t.stationId != null) this._alightTo(t);
  }
  _trainUnstick(a, x, open) { for (let r = 0.05; r < 1.5; r += 0.05) for (let k = 0; k < 12; k++) { const aa = a + Math.cos(k * Math.PI / 6) * r, xx = x * 0.9 + Math.sin(k * Math.PI / 6) * r; if (trainStand(aa, xx, open)) return [aa, xx]; } return [clamp(a, CAR.cab + 1, TL - CAR.cab - 1), 0]; }
  _paxHit(ta, tx) {
    const train = this.train,
      n = Math.round(train.displayLoad ?? train.load),
      o = train.id + ':' + Math.min(n, 660);
    if (!this._pax || this._paxT !== o) {
      this._pax = standingPax({
        load: n,
      });
      this._paxT = o;
    }
    for (const r of this._pax) {
      if (Math.abs(r.ta - ta) >= 0.5) continue;
      const l = Math.hypot(r.ta - ta, r.tx - tx);
      if (l < 0.42 && Math.hypot(r.ta - this.ta, r.tx - this.tx) >= l) return true;
    }
    return false;
  }
  _nearHold() {
    const c = CONSIST.cars[carOf(this.ta)];
    for (const d of c.doors) if (Math.abs(d - this.ta) < 0.6 && Math.abs(Math.abs(this.tx) - 0.35) < 0.45) return true;
    const ax = Math.abs(this.tx); return ax > 0.4 && ax < 1.15;
  }
  _alightTo(t) {
    const G = this.G, p = G.player;
    if (t.stationId !== this.sid) this._setStation(t.stationId);
    this._portals();
    const i = CONSIST.doorOffsets.findIndex(d => Math.abs(d.fromHead - this.ta) < CAR.openHW);
    const cell = i < 0 ? null : this.sw.portals.find(c => c.train === t && c.psd.idx === this._doorIndex(t, i));
    const gap = this._passage(t, cell);
    // 交接到屏蔽门的站台侧。落脚点和身体圆周都要可走，不能越过楼梯、围栏或关闭的门。
    let landing = null;
    if (gap && this.tx * gap.sx > CAR.cross && trainStand(this.ta, this.tx, this._openOf(t))) {
      for (const u of [gap.u, gap.lo, gap.hi]) {
        const [x, z] = cell.F.P(u, -cell.tsd * 0.32);
        const stand = this.sw.stand(x, z, p.y);
        if (stand && stand.cell.area === 'platform' && stand.cell.lineId === t.lineId) {
          landing = { x, z, y: stand.y, cell: stand.cell }; break;
        }
      }
    }
    if (!landing) { this.tx = Math.sign(this.tx) * (CAR.cross - 0.03); return; }
    p.x = landing.x; p.z = landing.z; p.y = landing.y;
    t.rider = false;
    this.space = 'station'; this.cur = landing.cell; this.train = null; this.seat = null;
    // 清客时车门只供下车。落脚的同一帧撤下上车提示，不等待下一次站台更新。
    if (t.closingService || t.nextStop?.terminal) this._portals();
    this.view = this.prevView || 'third';
    G.xcam.blend(0.35);
    this.log('alight', { train: t.id, line: t.lineId, station: this.S.name });
    this._arrived = { sid: this.sid, line: t.lineId };
    if (this.auto && this.auto.onAlight) this.auto.onAlight();
  }
  _ejectToPlatform() {
    const G = this.G, p = G.player;
    // 列车被移出（例如回库）：放到最近站台
    const t = this.train, sid = t?.stationId ?? this.sid;
    this._setStation(sid);
    // 岛式站台中央可能是楼梯洞口。优先使用列车同侧、可站立的候车点。
    const track = t?.nextStop?.track;
    const waits = this.sw.st.waitPoints.filter(w => !t || w.lineId === t.lineId);
    waits.sort((a, b) => (b.track === track) - (a.track === track) ||
      Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const point = waits.find(w => this.sw.stand(w.x, w.z, w.y)) || waits[0] || this.sw.st.waitPoints[0];
    if (!point) return;
    const c = this.sw.sample(point.x, point.z, point.y, null)?.cell;
    p.x = point.x; p.z = point.z; p.y = point.y; p.v = 0;
    if (t) t.rider = false;
    this._arrived = { sid, line: t?.lineId };
    this.cur = c; this.space = 'station'; this.train = null; this.seat = null; this.view = this.prevView || 'third';
    if (this.auto?.kind === 'clear') this.auto = null;
    this.log('eject', {});
  }
  _seatNear() {
    const t = this.train; if (!t || this.seat) return null;
    const ci = carOf(this.ta), z = CONSIST.cars[ci].center - this.ta, taken = seatTaken(t, ci);
    let best = null, bd = 0.85;
    TRAIN_SEATS[ci].forEach((s, i) => { if (taken.has(i)) return; const d = Math.hypot(s.x * 0.6 - this.tx, s.z - z); if (d < bd) { bd = d; best = { ci, i, s }; } });
    return best;
  }
  _sit(s) { this.seat = s; this.vl.x = this.vl.z = 0; this.drift = 0; if (this.pose) { this.G.xcam.yaw = this.ops.carPose(this.train, s.ci).heading + s.s.h; this.G.xcam.fpPitch = -0.05; this.G.xcam.blend(0.4); } this.G.hud?.toast?.('已入座'); this.log('sit', { car: s.ci, seat: s.i }); }
  _standUp() { const s = this.seat; if (!s) return; this.seat = null; this.tx = s.s.x * 0.55; this.ta = CONSIST.cars[s.ci].center - s.s.z; this.G.hud?.toast?.('已起身'); }

  // ---------------- 闸机 ----------------
  _nearGate() {
    if (this.space !== 'station') return null;
    const p = this.G.player; let best = null;
    for (const g of this.sw.gates) {
      if (Math.abs(p.y - g.y) > 1) continue;
      const l = g.F.L(p.x, p.z), du = l.u - g.u;
      if (Math.abs(l.v - g.v) > 0.42 || Math.abs(du) > 1.6) continue;
      const side = Math.sign(du || 1) === g.paidDir ? 'paid' : 'unpaid';
      if (!best || Math.abs(du) < best.d) best = { g, side, d: Math.abs(du) };
    }
    return best;
  }
  tapGate(n = this._nearGate()) {
    if (!n || !n.g.flap.on) return false;
    const g = n.g;
    // 刷卡只授权本通道通行。未穿闸超时，既不扣款也不产生进站记录。
    for (const other of this._gates) if (!this._closeGate(other)) return false;
    g.flap.on = false; g.openT = 5; g.passFrom = n.side; this._gates.add(g);
    this.ann.gate(true);
    this.G.hud?.toast?.(n.side === 'unpaid' ? '闸机已开，请通过进站' : '闸机已开，请通过出站');
    try { this.G.metroView?.setGateOpen(this.sid, g.idx, true); } catch (e) { /* ignore */ }
    return true;
  }
  _crossGate(fromSide, gate) {
    const G = this.G;
    this._hallPath = null; this._passTurn = null;
    this._outsideGate = fromSide === 'paid' && gate?.exitLabels?.length ? gate : null;
    this._navT = 0;
    // 经过的是另一端闸机时，不要继续指向必须重新购票才能到达的出口。
    if (this._outsideGate && this._exitLabel && !gate.exitLabels.includes(this._exitLabel)) this._exitLabel = gate.exitLabels[0];
    if (fromSide === 'unpaid') {
      if (!this.ticket) {
        this.ticket = { sid: this.sid, time: this.time, tod: G.tod };
        this.log('tapIn', { station: this.S.name });
      }
      G.hud?.toast?.(`进站 · ${stationLabel(this.S.name)} · 余额 ${this.balance} 元`);
      return;
    }
    // 异常恢复时仍能离开付费区，但不捏造一笔“同站进出”。
    if (!this.ticket) { G.hud?.toast?.('已出站 · 无进站记录，未扣费'); return; }
    const from = this.ticket.sid, f = fareBetween(this.LA, from, this.sid);
    this.ticket = null;
    this.balance = Math.round((this.balance - f.yuan) * 10) / 10;
    this.trips.push({ from: this.M.stations[from].name, to: this.S.name, km: +f.km.toFixed(1), yuan: f.yuan });
    this.lastFare = { ...f, from: this.M.stations[from].name, to: this.S.name };
    G.hud?.toast?.(f.same ? `同站进出 · 扣费 ${f.yuan} 元 · 余额 ${this.balance} 元` : `出站 · ${this.lastFare.from} → ${this.S.name} ${f.km.toFixed(1)} km · 扣费 ${f.yuan} 元 · 余额 ${this.balance} 元`);
    this.log('tapOut', { station: this.S.name, yuan: f.yuan, km: +f.km.toFixed(2) });
  }
  _closeGate(g, force = false) {
    const p = this.G.player, l = g.F.L(p.x, p.z);
    if (!force && Math.abs(l.u - g.u) < 0.45 && Math.abs(l.v - g.v) < 0.6) return false;   // 人还在扇门处
    g.flap.on = true; g.openT = 0; g.passFrom = null; this._gates.delete(g);
    try { this.G.metroView?.setGateOpen(this.sid, g.idx, false); } catch (e) { /* ignore */ }
    return true;
  }
  _gateTick(dt) {
    const p = this.G.player;
    for (const g of [...this._gates]) {
      g.openT -= dt;
      const l = g.F.L(p.x, p.z), du = l.u - g.u, sideNow = Math.sign(du || 1) === g.paidDir ? 'paid' : 'unpaid';
      const left = this.space !== 'station' || Math.abs(p.y - g.y) > 2;
      if (!left && sideNow !== g.passFrom && Math.abs(du) >= 0.45 && Math.abs(l.v - g.v) <= 0.65) {
        this._crossGate(g.passFrom, g);
        this._closeGate(g);
      } else if (left || g.openT <= 0) this._closeGate(g, left);
    }
  }

  // ---------------- 列车事件：进站广播、开关门、报站 ----------------
  _platformCtx() {
    if (this.space !== 'station' || !this.cur) return null;
    const c = this.cur; if (c.level !== 'platform' && c.kind !== 'portal') return null;
    const lid = c.lineId; if (lid == null) return null;
    let track = c.track;
    if (!track) { const P = this.sw.per[lid]; const l = P.F.L(this.G.player.x, this.G.player.z); track = l.v >= 0 ? '+' : '-'; }
    return { lineId: lid, track };
  }
  _watch(dt) {
    const ops = this.ops, M = this.M;
    if (this.space === 'train') {
      const t = this.train, S = this._trainSeen; if (!t) return;
      const st = t.path.stops[t.stopIdx];
      const pa = activeMetroNotice(t, ops.time);
      if (pa && pa !== S.notice) {
        S.notice = pa;
        const station = M.stations[pa.stop.stationId];
        const guide = metroGuide(this.city || ops.city, station, t.dir);
        S.sight = this.ann.muted ? null : pendingSight(pa, guide);
        const o = { guide, next: station.name, side: pa.stop.doorSide, transfers: station.lines.filter(l => l !== t.lineId) };
        if (pa.kind === 'depart') {
          this.ann.depart({ ...o, lineId:t.lineId, express:t.express, dest:this._dest(t),
            first:this._boardSid===t.path.stops[t.stopIdx-1]?.stationId && !S.welcomed });
          S.welcomed = true;
        } else this.ann.approaching({ ...o, terminal:pa.stop.terminal });
      }
      if (S.sight) S.sight = this.ann.muted ? null :
        updateSight(S.sight, t, ops.time, this.ann.busy || !!this._cap, text => this.ann.sight(text));
      const ds = t.doorState, side = t.aEnd ? t.doorSide : (t.doorSide === 'left' ? 'right' : 'left'), dst = side === 'left' ? ds.left : ds.right;
      if (dst !== S.door) {
        if (dst === 'opening') { this.ann._tone('playMetroDoorOpen'); if (st && st.terminal && t.state !== 'layover') { this._terminalT = 0; } }
        if (dst === 'warning') this.ann.doorsClosing(true);
        S.door = dst;
      }
      // 终点站清客：车门开启后提示，关门前自动走向最近车门下车
      if (st && (t.closingService || (st.terminal && t.state === 'dwell')) && t.doors.anyOpen) {
        this._terminalT = (this._terminalT || 0) + dt;
        if (this._terminalT > 12 && !S.cleared) { S.cleared = true; this.ann.clearing(); }
        if ((this._terminalT > 16 || t.closingService || dst === 'warning') && !this.auto) this._clearOut();
        // 个别拥挤门区自动走动受阻时也须完成清客，不能永久占住车与站台。
        if (this._terminalT > 35) { this._ejectToPlatform(); return; }
      }
      return;
    }
    const pc = this._platformCtx(); if (!pc) return;
    for (const t of ops.trains) {
      if (t.lineId !== pc.lineId) continue;
      const k = t.path.stops.findIndex((s, i) => i >= t.stopIdx && s.stationId === this.sid); if (k < 0) continue;
      const st = t.path.stops[k];
      // 岛式站台快慢车可能同时进站，优先播报玩家所在的一侧，不能让对向车盖住本侧。
      if ((this.S.kind === 'elevated' || t.lineId === 10) && st.track !== pc.track) continue;
      let o = this._seen.get(t.id); if (!o || o.k !== k || o.path !== t.path) { o = { k, path: t.path, arr: false, open: false, warn: false }; this._seen.set(t.id, o); }
      if (!o.arr && !(t.lineId === 10 && this.ann.muted) && k === t.stopIdx && t.state === 'run' && st.d - t.d < 420 && st.d - t.d > 0) { o.arr = true; this.ann.arriving(this._dest(t), t.lineId === 10 ? {express:t.express, terminal:st.terminal} : null); this.log('arriving', { train: t.id }); }
      if (k === t.stopIdx && t.state !== 'run') {
        const ds = t.doorState, side = t.aEnd ? t.doorSide : (t.doorSide === 'left' ? 'right' : 'left'), dst = side === 'left' ? ds.left : ds.right;
        if (!o.open && (dst === 'opening' || dst === 'open')) {
          o.open = true;
          if (!t.closingService && (!st.terminal || t.state === 'layover')) {
            const next = t.path.stops[k+1];
            this.ann.platformDoors(this._dest(t), t.lineId === 10 ? {express:t.express, next:next && M.stations[next.stationId].name} : null);
          } else this.ann.terminal(this.S.name, this.S.lines.filter(l => l !== t.lineId));
          this.log('doorsOpen', { train: t.id, track: st.track });
        }
        if (o.open && !o.warn && dst === 'warning') { o.warn = true; this.ann.doorsClosing(false); this.log('doorsWarn', { train: t.id }); }
      }
    }
    if (this._seen.size > 40) for (const id of [...this._seen.keys()]) if (!ops.trains.some(t => t.id === id)) this._seen.delete(id);
  }
  /** 终点站清客：走向最近的开启车门 */
  _clearOut() {
    const t = this.train; if (!t) return;
    if (this.seat) this._standUp();
    const c = CONSIST.cars[carOf(this.ta)], ds = t.doorState, sx = t.doorSide && ((t.aEnd ? t.doorSide : (t.doorSide === 'left' ? 'right' : 'left')) === 'left') ? 1 : -1;
    void ds;
    let best = c.doors[0]; for (const d of c.doors) if (Math.abs(d - this.ta) < Math.abs(best - this.ta)) best = d;
    this.auto = { kind: 'clear', t: 0, pts: null, door: { ta: best, sx }, onAlight: () => { this.auto = null; this.G.hud?.toast?.('已在终点站下车'); } };
  }

  // ---------------- 快进 ----------------
  _skipTick(dt) {
    const G = this.G;
    if (G.phone?.isOpen || G.hud?.helpOpen) { this.setSkip(false); return; }
    const held = (G.input && G.input.held && G.input.held(codeOf('explore','time',G.settings?.keyBinds))) || this._skipHold;
    let s = 1;
    if (held && !this.lifts.context()) {
      if (this.space === 'train' && this.train && this.train.state === 'run') s = SKIP;
      else {
        const pc = this._platformCtx();
        if (pc) {
          const near = this.ops.trains.some(t => t.lineId === pc.lineId && t.stationId === this.sid && t.state !== 'run' && t.doors.anyOpen) ||
            this.ops.nextArrivals(this.sid, pc.lineId).some(a => a.arriving && a.eta < 25);
          s = near ? 1 : SKIP;
        }
      }
    }
    if (this.space === 'train' && this.train && this.train.state === 'run') {
      const st = this.train.path.stops[this.train.stopIdx]; if (st && st.d - this.train.d < 150 && s > 1) s = Math.min(s, 4);
    }
    if (s === 1) this._skipHold = false; // 到站、车门开启或离开站台后不能自行恢复快进
    if(s>1)G.audio?.stopMetroDoorTone?.();
    this.skip = s; G.metroTimeScale = s; this.ann.muted = s > 1;
  }
  /** 外部（触屏按钮）：按住快进 */
  setSkip(on) {
    this._skipHold = !!on;
    // 车流先于乘客每帧更新，松手时立即复位，不能再以 30 倍速跑一帧。
    if (!on) { this.skip = this.G.metroTimeScale = 1; this.ann.muted = false; }
  }

  // ---------------- 导航（城市通方案 → HUD 指引） ----------------
  _plan() {
    const phone = this.G.phone;
    const P = phone?._selectedPlan;
    if (!P?.legs || this.G.roadNav || (phone._navMode && phone._navMode !== 'transit')) return null;
    if (P !== this._planRef) {
      this._planRef = P; this.navLeg = 0; this._groundFrom = 0; this._busTrace = null; this._reenter = null;
    }
    return P;
  }
  /** 从真实下车站重算到原出站口，保留出站后的公交和步行；地图/手机也换成剩余行程。 */
  _recoverMetro(P, out) {
    const route = metroRoute(this.city, this.ops, this.sid, out.station);
    if (!route?.segments.length) return null;
    const legs = [...metroLegs(route), ...P.legs.slice(P.legs.indexOf(out))];
    const remaining = tripSummary(legs.some(l => l.type === 'bus') ? 'mix' : 'metro', legs);
    remaining.lineIds = remaining.busLines; remaining.tag = '已改线';
    const phone = this.G.phone;
    phone._plans = [remaining]; phone._selectedPlan = remaining; phone._selectedLineId = remaining.busLines[0] ?? null;
    phone._updateMapChip?.();
    if (phone.isOpen && phone._tab === 'nav') phone._renderNavResults?.();
    this.G.hud?.toast?.(`已从${stationLabel(this.S.name)}重新规划`);
    return this._plan();
  }
  _availableExits() {
    const bank = !this.ticket && this._outsideGate;
    return this.sw.kiosks.filter(k => !k.closed && (!bank || bank.exitLabels.includes(k.label)));
  }

  // 只在已选出口、出闸后的第一小段做局部避障。通常能直视门洞；若安检台、柱子或井壁
  // 横在中间，则在本侧非付费厅里找一条短折线。按出口缓存折线，远处的长通道沿既有中心线走。
  _hallTurn(g, k, goal) {
    const p = this.G.player, sw = this.sw;
    const clear = (a,b) => {
      const n = Math.max(1, Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.28));
      for (let i = 1; i <= n; i++) {
        const t = i / n, s = sw.stand(a.x+(b.x-a.x)*t, a.z+(b.z-a.z)*t, g.y, null, WALK.r + .1 * Math.min(1, i/3, (n-i)/3));
        if (!s || s.cell.kind !== 'floor') return false;
      }
      return true;
    };
    let nav = this._hallPath;
    if (!(this._blockedT > .16 && !nav?.recovered) && nav?.g === g && nav.k === k && nav.goal.x === goal.x && nav.goal.z === goal.z && Math.hypot(p.x-nav.x,p.z-nav.z) < 6) {
      nav.x = p.x; nav.z = p.z;
      if (!nav.pts.length) return goal;
      while (nav.pts.length > 1 && clear(p,nav.pts[1])) nav.pts.shift();
      if (Math.hypot(nav.pts[0].x-p.x,nav.pts[0].z-p.z) < .28) nav.pts.shift();
      return nav.pts[0] || goal;
    }
    nav = this._hallPath = { g,k,goal,x:p.x,z:p.z,pts:[],recovered:this._blockedT > .16 };
    if (!nav.recovered && clear(p,goal)) return goal;
    // 只在起步时求一次，本侧闸机保持关闭。路径可见化时先拉直到最远可走的拐点。
    const r = walkSearch(sw, p, q => Math.hypot(q.x-goal.x,q.z-goal.z) < .68,
      { step:nav.recovered ? .32 : .68, maxN:2400, noGates:true });
    if (!r?.pts || nav.recovered) {
      // 玩家靠在柱角时，先向空旷侧挪开小半步，不从障碍物表面再画一次相同的直线。
      const dx = goal.x - p.x, dz = goal.z - p.z, dist = Math.hypot(dx,dz)||1;
      for (const a of [.58,1.1,1.56,2.1]) for (const side of [1,-1]) {
        const t = Math.sin(a)*side, u = Math.cos(a);
        const q={ x:p.x+.92*(dx*u-dz*t)/dist, z:p.z+.92*(dx*t+dz*u)/dist };
        if (!clear(p,q)) continue;
        nav.pts = [q,goal];
        return q;
      }
      if (!r?.pts) return goal;
    }
    const pts = r.pts;
    if (clear(pts.at(-1),goal)) pts.push(goal);
    let anchor = p;
    for (let i = 0; i < pts.length - 1;) {
      let j = i + 1, last = j;
      while (j < pts.length && clear(anchor,pts[j])) last = j++;
      nav.pts.push(anchor = pts[last]);
      i = last;
    }
    return nav.pts[0] || goal;
  }

  // 刷卡后用本侧门洞与公共走廊的真实折线导航，不再吸附到隔壁站厅的付费区节点。
  // 只做一次近段投影，不在移动设备每帧跑全站寻路。
  _beyondGate(k) {
    const g = this._outsideGate, p = this.G.player;
    if (!g || this.ticket || !g.exitLabels.includes(k.label) || k.tower || Math.abs(g.y - p.y) > .5) return null;
    const point = (x,z) => ({ x,z });
    const toward = (q, hint) => ({ ang: Math.atan2(q.x - p.x, q.z - p.z), dist: Math.hypot(q.x - p.x, q.z - p.z), hint });
    const a = g.F.L(p.x,p.z), forward = (g.u - a.u) * g.paidDir;
    if (forward < 1.1 && Math.abs(a.v - g.v) < .6 && g.kind === 'line') {
      return toward(point(...g.F.P(g.u - g.paidDir * 1.5,g.v)), '直行通过闸机');
    }
    const path = k.E.passage;
    const front = point(...k.F.P(k.stairs.u0 - .68,-.5));
    // 斜接楼梯时通道中心可能伸到井壁后面；最后一个弯从门前安全落地点进入。
    if (path.length < 2 || (this.cur?.area === 'passage' && Math.hypot(p.x-front.x,p.z-front.z) < 5)) {
      if (Math.hypot(front.x - p.x,front.z - p.z) < 1.45) return toward(point(...k.F.P(k.stairs.u0 + 1,-.5)), '沿楼梯或扶梯上楼');
      return toward(this._hallTurn(g,k,front), '前往出口楼梯');
    }
    // 折线从楼梯底向站厅记录，出站反向走。先对正本侧通道，拐角处再切到下一段。
    const entry = path.at(-1);
    let closest = Infinity, aim = entry;
    const prev = this._passTurn;
    let segment = null;
    for (let i = path.length - 1; i > 0; --i) {
      const a = path[i], b = path[i-1], dx = b.x-a.x, dz = b.z-a.z, len = Math.hypot(dx,dz);
      if (len < .02) continue;
      const t = clamp(((p.x-a.x)*dx + (p.z-a.z)*dz) / (len*len),0,1);
      const dist = Math.hypot(p.x - a.x - t*dx,p.z - a.z - t*dz);
      if (dist > 2.42 || dist >= closest) continue;
      if (prev?.k === k && prev.i < i && closest === Infinity && Math.hypot(p.x-prev.x,p.z-prev.z) < 4) continue;
      segment = i;
      closest = dist;
      aim = (1-t) * len < 1.3 && i > 1 ? path[i-2] : b;
    }
    this._passTurn = segment == null ? null : { k, i:segment, x:p.x, z:p.z };
    if (aim === path[0] && Math.hypot(aim.x-p.x,aim.z-p.z) < 1.7) {
      return toward(point(...k.F.P(k.stairs.u0 + 1,-.5)), '沿楼梯或扶梯上楼');
    }
    // 拐角太靠近侧墙时，按来路方向给门洞留出一段回转距离。
    if (segment > 1 && aim === path[segment-1] && Math.hypot(aim.x-p.x,aim.z-p.z) < 1.95) aim = path[segment-2];
    if (aim === entry) return toward(this._hallTurn(g,k,entry), '前往出口通道');
    if (Math.hypot(p.x-aim.x,p.z-aim.z) < 12) aim = this._hallTurn(g,k,aim);
    return toward(aim, '沿通道前行');
  }
  // 直接落在付费区的出入口有独立闸机。步行图把其门口和楼梯底简化成同一点，
  // 在几米内会反向指回站厅中心，甚至把尚未过闸的乘客当作已经出站。
  _exitWay(label) {
    const k = this.sw.kiosks.find(k => k.label === label && !k.closed);
    if (!k) return null;
    const fallback = () => this.routeTo({ kind: 'exit', label });
    const p = this.G.player, { F, gates } = k, l = F.L(p.x, p.z);
    // 刚过独立闸机或正走在该口楼梯上时，旁边的付费区节点可能比梯底更近。
    // 此时只沿本梯向街面走，不能被最近节点重新引回闸内。
    if (!this.ticket && k.stairs && k.exit) {
      const onWay = this.cur === k.stairs || this.cur === k.esc || this.cur === k.pad || this.cur === k.apron;
      const g = gates?.[0];
      const crossed = g && Math.abs(p.y - g.y) < .5 && l.u > g.u && l.u < k.stairs.u0 + 1 && Math.abs(l.v) < 1.9;
      if (onWay || crossed) return { ang: F.h, dist: Math.max(0, k.exit.u0 - l.u),
        hint: this.cur === k.apron ? '直行至地面' : '沿楼梯或扶梯上楼' };
    }
    if (!this.ticket && this._outsideGate) {
      if (!this._outsideGate.exitLabels.includes(label)) return null;
      const local = this._beyondGate(k);
      if (local) return local;
    }
    if (!this.ticket || !gates?.length || this.cur?.area !== 'concourse') return fallback();
    const gate = gates.reduce((a, b) => Math.abs(l.v - a.v) < Math.abs(l.v - b.v) ? a : b);
    if (Math.hypot(l.u - gate.u, l.v - gate.v) > 13 || Math.abs(gate.y - p.y) > .5) return fallback();
    const guide = (u, v, hint, tail = 0) => {
      const [x, z] = F.P(u, v);
      return { ang: Math.atan2(x - p.x, z - p.z), dist: Math.hypot(x - p.x, z - p.z) + tail, hint };
    };
    const near = this._nearGate();
    if (near && gates.includes(near.g)) {
      const g = near.g;
      return guide(g.u + .65, g.v, g.flap.on ? '刷卡出站' : '请通过闸机');
    }
    // 先对准门道；人在栏板侧面时先绕到正面，不能直接把箭头指穿栏板。
    const front = gate.u - 1.45, edge = Math.sign(l.v) * 2.75;
    const accessible = (u, v) => {
      const steps = Math.ceil(Math.hypot(u - l.u, v - l.v) / .25);
      for (let j = 1; j <= steps; j++) {
        const [x, z] = F.P(l.u + (u - l.u) * j / steps, l.v + (v - l.v) * j / steps);
        const s = this.sw.stand(x, z, gate.y, this.cur);
        if (!s || s.cell.area !== 'concourse') return false;
      }
      return true;
    };
    if (accessible(front, gate.v)) return guide(front, gate.v, '前往专用闸机', gate.u - front);
    if (Math.abs(l.v) > 2.2 && accessible(front, edge)) return guide(front, edge, '绕至闸机正面', Math.abs(edge - gate.v) + gate.u - front);
    return fallback();
  }
  _navTick(dt) {
    this._navT -= dt; if (this._navT > 0) return; this._navT = !this.ticket && this._outsideGate && (this._exitLabel || this.G.phone?._selectedPlan) ? .10 : .5;
    const G = this.G, P = this._plan();
    if (this.space === 'station' && this.cur?.kind === 'lift') { this.guide = null; G.hud?.setGuide?.(null); return; }
    if (this.space === 'station' && this._exitLabel) {
      const r = this._exitWay(this._exitLabel);
      this.guide = r ? { text: `${this._exitLabel} · ${r.hint.startsWith('约') ? '沿出口指示牌走' : r.hint}`, ang: r.ang, dist: r.dist, yaw: G.xcam.yaw }
        : { text: `${this._exitLabel} · 暂无通路，请切换出口`, ang: null, warn: true };
      G.hud?.setGuide?.(this.guide);
      return;
    }
    if (!P) { this.guide = null; G.hud?.setGuide?.(null); return; }
    let legs = P.legs.filter(l => l.type === 'metro');
    const out = P.legs.find(l => l.type === 'metroOut');
    let g = null;
    if (this.space === 'train') {
      const L = legs[this.navLeg], t = this.train;
      const next = t.path.stops[t.stopIdx];
      const correct = L && t.lineId === L.lineId && t.dir === L.dir && (L.lineId!==10 || t.express===!!L.express || t.path.stops.some(q=>q.stationId===L.to));
      const idx = correct ? t.path.stops.findIndex((s, i) => i >= t.stopIdx && s.stationId === L.to) : -1;
      if (idx >= 0) {
        const n = idx - t.stopIdx + (t.state === 'run' ? 1 : 0);
        const here = t.state !== 'run' && t.stationId === L.to;
        const action = legs[this.navLeg + 1] ? '换乘 ' + lineName(legs[this.navLeg + 1].lineId) : '下车';
        g = { text: here ? `本站下车：${this.M.stations[L.to].name}` : `乘坐中 · 在 ${this.M.stations[L.to].name} ${action} · 还有 ${n} 站`, ang: null, hot: here };
        if (here) { const pt = this._doorPoint(t); if (pt) g.ang = Math.atan2(pt.x - G.player.x, pt.z - G.player.z); }
      } else if (L) {
        const where = t.state === 'run' ? `下一站${this.M.stations[next?.stationId]?.name || ''}` : '本站';
        g = { text: `${correct ? '已坐过站' : '线路或方向不对'} · 请在${where}下车，重新规划`, ang: null, warn: true };
      }
    } else {
      if (this._arrived && this._arrived.sid === legs[this.navLeg]?.to) this.navLeg++;
      this._arrived = null;
      let target = null, label = '';
      if (out && this.sid === out.station) {
        this.navLeg = legs.length;
        const bank = !this.ticket && this._outsideGate;
        const via = bank && !bank.exitLabels.includes(out.entrance) ? bank.exitLabels[0] : out.entrance;
        target = { kind: 'exit', label: via }; label = via === out.entrance ? `从 ${via} 出站` : `本侧改走 ${via}`;
      } else if (legs.length) {
        let L = legs[this.navLeg];
        if (out && L?.from !== this.sid) {
          const revised = this._recoverMetro(P, out);
          if (revised) { legs = revised.legs.filter(l => l.type === 'metro'); L = legs[0]; }
        }
        if (L?.from === this.sid) {
          const ended = !inService(G.tod) && !this.ops?.nextArrivals?.(this.sid, L.lineId, L.dir)?.length;
          if (ended) g = { text: `${lineName(L.lineId)}已停运 · 请出站改乘其他交通工具`, ang: null, warn: true };
          else { target = { kind: 'platform', lineId: L.lineId, dir: L.dir }; label = `${lineName(L.lineId)} 开往 ${L.toward}`; }
        } else g = { text: '当前位置不在路线上，请在城市通重新规划', ang: null, warn: true };
      }
      if (target) {
        const r = target.kind === 'exit' ? this._exitWay(target.label) : this.routeTo(target);
        g = r ? { text: `${label} · ${r.hint}`, ang: r.ang, dist: r.dist } : { text: label, ang: null };
      }
    }
    this.guide = g;
    G.hud?.setGuide?.(g ? { ...g, yaw: G.xcam.yaw } : null);
  }
  /** 地面按真实上/下车推进。不能只凭靠近接驳站就跳过公交，或把出站视为全程结束。 */
  footGuide(G) {
    const P = this._plan(); if (!P) return null;
    const p = G.player, legs = P.legs;
    const toward = (to, text) => ({ text, ang: Math.atan2(to.x - p.x, to.z - p.z), dist: Math.hypot(to.x - p.x, to.z - p.z), yaw: G.xcam.yaw });
    if (this._reenter != null) {
      const s = this.M.stations[this._reenter];
      const near = s.entrances.filter(e => !e.closed).sort((a, b) =>
        Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      return near ? toward(near, `返回 ${stationLabel(s.name)} ${near.label} 继续乘车`) : null;
    }
    const bus = G.state?.name === 'busPassenger' ? G.state.bus : G.passengers?.player?.bus;
    if (!bus && this._busTrace) {
      const { index, atDestination } = this._busTrace;
      if (atDestination) this._groundFrom = index + 1;
      this._busTrace = null;
    }
    const walk = legs[this._groundFrom];
    if (!bus && walk?.railPath) {
      if (this._railStep?.leg !== walk) this._railStep = { leg: walk, j: 0 };
      const points = walk.railPath;
      let j = this._railStep.j;
      // 离开地铁亭时先抵达亭口外侧，不能直接折返穿过栏杆。
      const radius = j === 0 && walk.railExit ? .42 : j === 0 ? 1.4 : 1.8;
      if (Math.hypot(points[j].x - p.x, points[j].z - p.z) < radius) {
        if (++j >= points.length) { this._groundFrom++; this._railStep = null; return this.footGuide(G); }
        this._railStep.j = j;
      }
      const crossing = walk.railCrossings?.find(c => j === c.at + 1) ?? walk.railCrossing;
      if (crossing && j === crossing.at + 1) {
        const state = G.signals?.pedState?.(crossing.node, crossing.edge);
        const curb = points[crossing.at];
        if (state && !state.walk && Math.hypot(curb.x - p.x, curb.z - p.z) < 2.5) return { text: '人行红灯 · 请在路边等绿灯', warn: true };
        return toward(points[j], '注意来车 · 沿斑马线过街');
      }
      return toward(points[j], `步行接驳 · ${walk.toName}`);
    }
    const i = legs.findIndex((l, k) => k >= this._groundFrom && (['bus', 'metroIn'].includes(l.type) || (!bus && l.crossing)));
    const L = legs[i];
    if (L?.crossing) {
      const r = L.crossing;
      if (this._crossStep?.leg !== L) this._crossStep = { leg: L, j: 1 };
      let j = this._crossStep.j;
      if (Math.hypot(r.points[j].x - p.x, r.points[j].z - p.z) < (j === r.crossIndex ? 2 : 4)) {
        if (++j >= r.points.length) { this._groundFrom = i + 1; this._crossStep = null; return this.footGuide(G); }
        this._crossStep.j = j;
      }
      if (j === r.crossIndex + 1) {
        const signal = G.signals?.pedState?.(r.cw.node, r.cw.edge);
        const curb = r.points[r.crossIndex];
        const wait = signal && !signal.walk && Math.hypot(curb.x - p.x, curb.z - p.z) < 2.5;
        if (wait) return { text: '人行红灯 · 请在路边等绿灯', warn: true };
        return toward(r.points[j], '注意来车 · 沿斑马线过街');
      }
      return toward(r.points[j], j <= r.crossIndex ? `沿${r.road}前往斑马线` : `步行前往${L.toName}站台`);
    }
    if (L?.type === 'bus') {
      const from = G.city.stops[L.fromStopId], to = G.city.stops[L.toStopId];
      const line = G.city.lines[L.lineId], name = line?.name || '公交';
      if (!from || !to) return null;
      if (bus) {
        const match = bus.lineId === L.lineId && (line?.loop || !!bus.rev === !!L.rev);
        if (!match) return { text: `乘车方向或线路不符 · 应乘${name} 往${L.directionName}`, warn: true };
        const here = bus.curStop === L.toStopId && bus.state === 'dwell';
        this._busTrace = { index: i, atDestination: here };
        if (here) return { text: `本站下车 · ${to.name}`, hot: true };
        const next = bus.geo?.stopAt?.[bus.stopIdx]?.stopId;
        const ring = next === L.toStopId && bus.state === 'drive' && G.passengers?.player?.bellFor !== L.toStopId;
        return { text: `${name} · ${to.name}下车${ring ? ' · 请按铃' : ''}`, hot: ring };
      }
      const g = toward(from, `前往${from.name} · 乘${name}`);
      if (g.dist < 25) g.text = `等候${name} · 往${L.directionName}`;
      return g;
    }
    if (L?.type === 'metroIn') {
      const S = this.M.stations[L.station], e = S.entrances.find(q => q.label === L.entrance) || S.entrances[0];
      if (!e) return null;
      const f = e.stair ? -6.5 : 6.2;
      return toward({ x: e.x + Math.sin(e.h) * f, z: e.z + Math.cos(e.h) * f }, `前往 ${stationLabel(S.name)} ${e.label} 进站`);
    }
    const w = legs[legs.length - 1];
    if (w?.type !== 'walk' || this._groundFrom >= legs.length) return null;
    const g = toward(w.to, `步行前往 ${w.toName || '目的地'}`);
    return g.dist < 25 ? null : g;
  }
  _doorPoint(t) {
    // 车内：最近的开启车门
    const c = CONSIST.cars[carOf(this.ta)], sx = this._doorSx(t); let best = c.doors[0]; for (const d of c.doors) if (Math.abs(d - this.ta) < Math.abs(best - this.ta)) best = d;
    const P = this.ops.carPose(t, carOf(best)); return carToWorld(P, sx * 1.5, TRAIN_FLOOR, CONSIST.cars[carOf(best)].center - best);
  }
  _doorSx(t) { const side = t.aEnd ? t.doorSide : (t.doorSide === 'left' ? 'right' : 'left'); return side === 'left' ? 1 : -1; }

  /** 从当前位置沿步行图前往目标：{kind:'platform', lineId, dir} | {kind:'exit', label}；返回 {pts, ang, dist, hint} */
  routeTo(target) {
    const G = this.G, p = G.player, LA = this.LA, Gr = LA.graph, st = this.sw.st;
    const goals = [];
    if (target.kind === 'platform') {
      const LL = LA.lines.get(target.lineId), term = this.sid === LL.first || this.sid === LL.last;
      const tr = target.dir > 0 ? '+' : '-';
      for (const w of st.waitPoints) if (w.lineId === target.lineId && (term || w.track === tr)) goals.push(w.node);
    } else if (target.kind === 'exit') {
      const E = st.entrances.find(e => e.label === target.label && !e.closed); if (E) goals.push(E.groundNode);
    }
    if (!goals.length) return null;
    const from = this._nearNode(); if (from == null) return null;
    const key = from + ':' + goals[0] + ':' + goals.length;
    let path = this._routeCache && this._routeCache.key === key ? this._routeCache.path : null;
    if (!path) {
      let best = null;
      const gs = goals.length > 6 ? goals.filter((_, i) => i % 4 === 0) : goals;
      for (const gn of gs) { const r = findPath(Gr, from, gn, { noElevator: true, noEsc: !!target.noEsc }); if (r && (!best || r.time < best.time)) best = r; }
      path = best; this._routeCache = { key, path };
    }
    if (!path) return null;
    const pts = path.nodes.map(i => Gr.nodes[i]);
    // 下一个航点：第一个距离 > 3 m（或不同层）的节点
    let k = 0; while (k < pts.length - 1 && Math.hypot(pts[k].x - p.x, pts[k].z - p.z) < 3 && Math.abs(pts[k].y - p.y) < 2) k++;
    const nx = pts[k], ang = Math.atan2(nx.x - p.x, nx.z - p.z);
    let dist = 0; for (let i = k; i < pts.length; i++) dist += i === k ? Math.hypot(pts[i].x - p.x, pts[i].z - p.z) : Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    const types = path.edges.slice(Math.max(0, k - 1), k + 3).map(e => Gr.edges[e].type);
    const up = pts[Math.min(pts.length - 1, k + 2)].y > p.y + 1;
    const hint = types.includes('gate') ? (this.ticket ? '前往闸机出站' : '前往闸机刷卡进站') : types.includes('stairs') || types.includes('escalator') ? (up ? '乘扶梯/走楼梯上楼' : '乘扶梯/走楼梯下楼') : `约 ${Math.round(dist)} m`;
    return { pts, ang, dist, hint, path };
  }
  _nearNode() {
    const p = this.G.player, Gr = this.LA.graph; let best = null, bd = Infinity;
    for (const i of this.sw.st.nodes) { const n = Gr.nodes[i], dy = Math.abs(n.y - p.y); if (dy > 2.2) continue; const d = Math.hypot(n.x - p.x, n.z - p.z) + dy * 3; if (d < bd) { bd = d; best = i; } }
    return best;
  }

  // ---------------- 自动行走（测试 / 截图脚本用；也可作为“自动寻路”） ----------------
  /** goal：{kind:'platform', lineId, dir} | {kind:'exit', label} | {kind:'board'} | {kind:'point', x, z, y} */
  autoTo(goal, opt = {}) {
    if (goal.kind === 'board' || goal.kind === 'alight') { this.auto = { kind: goal.kind, goal, opt, t: 0, onAlight: opt.onAlight }; return true; }
    if (goal.kind === 'point') { this.auto = { kind: 'walk', pts: [{ x: goal.x, y: goal.y ?? this.G.player.y, z: goal.z }], i: 0, goal, opt, t: 0 }; return true; }
    const sw = this.sw, LA = this.LA;
    let isGoal;
    if (goal.kind === 'platform') {
      const LL = LA.lines.get(goal.lineId), term = this.sid === LL.first || this.sid === LL.last, tr = goal.dir > 0 ? '+' : '-';
      isGoal = (s) => {
        const c = s.cell; if (c.area !== 'platform' || c.lineId !== goal.lineId) return false;
        if (this.S.kind === 'elevated') { const l = sw.per[goal.lineId].F.L(s.x, s.z); return (term || c.track === tr) && Math.abs(l.v) < 5.2 && Math.abs(l.u) < 50; }
        // 换乘时最后一级踏步与平站台同高，位置容差不能让人仍停在梯口。
        // 否则站台上下文没有激活，车虽已到站却无法登车。
        for (const r of sw.ramps) if (r.purpose === 'transfer' && r.kind === 'stairs') {
          const a = r.F.L(s.x, s.z);
          if (a.u >= r.u0 - .4 && a.u <= r.u1 + .4 && a.v >= r.v0 - .4 && a.v <= r.v1 + .4) return false;
        }
        const P = sw.per[goal.lineId], l = P.F.L(s.x, s.z);
        return Math.abs(l.v) > P.Wp - 1.6 && Math.abs(l.u) < 50 && (term || Math.sign(l.v) === (tr === '+' ? 1 : -1));
      };
    } else if (goal.kind === 'exit') {
      const k = sw.kiosks.find(k => k.label === goal.label && !k.closed) || sw.kiosks.find(k => !k.closed);
      isGoal = (s) => s.cell.kind === 'exit' && (!k || s.cell.ent === k.idx);
    } else return false;
    // 高架出入口塔的折返梯绕过无障碍电梯后，0.5 m 栅格可能跨过唯一的转角落脚点。
    const towerExit = this.S.kind === 'elevated' && goal.kind === 'exit';
    // 斜接的通道和扶手容易在粗格子里连续切同一个角；卡住时不用原格子重复规划。
    let fine = towerExit || !!opt.fine;
    let r = walkSearch(sw, this.G.player, isGoal, { step: fine ? (opt.tight ? 0.3 : 0.35) : 0.5 });
    // 斜交换乘梯口也可能错过最后一个有效落脚点；只在粗栅格不通时细查。
    if (!r?.pts && !fine) {
      fine = true;
      r = walkSearch(sw, this.G.player, isGoal, { step: 0.35 });
    }
    if (!r || !r.pts) return false;
    const pts = r.pts.map(q => ({ x: q.x, z: q.z, y: q.y, gate: q.gate || null, micro: true }));
    if (goal.kind === 'exit') { const last = pts[pts.length - 1], k = sw.kiosks.find(k => k.exit === last && false) || sw.kiosks.find(k => k.idx === r.pts[r.pts.length - 1].cell.ent); if (k) { const q = k.tower ? k.F.P(TOWER.a0 - 2.0, 0) : k.F.P(6.8, 0); pts.push({ x: q[0], z: q[1], y: k.exit.y }); } }
    this.auto = { kind: 'walk', pts, i: 0, goal, opt, t: 0, stuck: 0, microReach: fine ? 0.12 : 0.32 };
    return true;
  }
  _refine(path) {
    const Gr = this.LA.graph, out = [];
    for (let i = 0; i < path.nodes.length; i++) {
      const n = Gr.nodes[path.nodes[i]], e = i > 0 ? Gr.edges[path.edges[i - 1]] : null;
      if (n.kind === 'gate' && !(e && e.type === 'gate')) continue;   // 闸机节点在闸机线上（可能正好是机柜），由下一条 gate 边生成通道航点
      if (e && e.type === 'gate') {
        // 闸机：取最近的通道，前后各一个点
        const prev = Gr.nodes[path.nodes[Math.max(0, i - 2)]];
        const gates = this.sw.gates.filter(g => Math.abs(g.y - n.y) < 1).map(g => ({ g, d: Math.hypot(...((q) => [q[0] - (prev.x + n.x) / 2, q[1] - (prev.z + n.z) / 2])(g.F.P(g.u, g.v))) })).sort((a, b) => a.d - b.d);
        if (gates.length) {
          const g = gates[0].g, lp = g.F.L(prev.x, prev.z), s = Math.sign(lp.u - g.u) || 1;
          const A = g.F.P(g.u + s * 1.7, g.v), B = g.F.P(g.u - s * 1.5, g.v);
          out.push({ x: A[0], z: A[1], y: g.y, gate: g }, { x: B[0], z: B[1], y: g.y, after: g });
          continue;
        }
      }
      if (e && e.type === 'stairs' && this.sw.towers.length) {
        const T = this.sw.towers.find(k => Math.hypot(k.e.x - n.x, k.e.z - n.z) < 12);
        if (T) { const up = n.y > Gr.nodes[path.nodes[i - 1]].y, F = T.F, pl = T.plan; const seq = [[TOWER.a0 + 0.9, 0, pl.y0], [TOWER.fa0 - 0.4, (TOWER.f1.b0 + TOWER.f1.b1) / 2, pl.y0], [TOWER.fa1 + 0.4, (TOWER.f1.b0 + TOWER.f1.b1) / 2, pl.ym], [TOWER.fa1 + 0.4, (TOWER.f2.b0 + TOWER.f2.b1) / 2, pl.ym], [TOWER.fa0 - 0.5, (TOWER.f2.b0 + TOWER.f2.b1) / 2, pl.y1], [TOWER.fa0 - 0.5, 1.6, pl.y1], [TOWER.a1 + 1.5, 1.6, pl.y1]]; const list = up ? seq : seq.slice().reverse(); for (const [a, b, y] of list) { const q = F.P(a, b); out.push({ x: q[0], z: q[1], y }); } continue; }
      }
      out.push({ x: n.x, z: n.z, y: n.y });
    }
    return out;
  }
  _autoInput() {
    const A = this.auto, G = this.G, p = G.player;
    if (A.kind === 'walk') {
      const q = A.pts[A.i]; if (!q) return { x: 0, z: 0, mag: 0 };
      let dx = q.x - p.x, dz = q.z - p.z; const L = Math.hypot(dx, dz) || 1;
      if (A.side) { dx += A.side[0]; dz += A.side[1]; }
      const M = Math.hypot(dx, dz) || 1;
      return { x: dx / M, z: dz / M, mag: L < 0.3 ? 0.4 : 1, run: false };
    }
    if (A.kind === 'board') {
      const t = this._boardTrain(A.goal.dir ?? null); if (!t) return { x: 0, z: 0, mag: 0 };
      const pt = this._boardPoint(t); const dx = pt.x - p.x, dz = pt.z - p.z, L = Math.hypot(dx, dz) || 1;
      return { x: dx / L, z: dz / L, mag: 1 };
    }
    if (A.kind === 'alight' || A.kind === 'clear') {
      const t = this.train; if (!t) return { x: 0, z: 0, mag: 0 };
      if (this.seat) this._standUp();
      const P = this.ops.carPose(t, carOf(this.ta)), c = CONSIST.cars[carOf(this.ta)], sx = this._doorSx(t);
      let best = c.doors[0]; for (const d of c.doors) if (Math.abs(d - this.ta) < Math.abs(best - this.ta)) best = d;
      // 车厢局部：先对准门中心再横向走出
      // 门区中央有两根立柱（x=±0.35），从立柱旁边（门中心 ±0.3 m）横向走出
      const wantTa = best + (this.ta >= best ? 0.3 : -0.3), wantTx = Math.abs(this.ta - wantTa) < 0.15 ? sx * 2 : clamp(this.tx, -0.6, 0.6);
      const lz = (this.ta - wantTa), lx = wantTx - this.tx; // 局部 z = center - ta → dz_local = -(dta)
      const phi = Math.atan2(lx, lz); const wa = phi + P.heading;
      return { x: Math.sin(wa), z: Math.cos(wa), mag: 1 };
    }
    return { x: 0, z: 0, mag: 0 };
  }
  _autoTick(dt) {
    const A = this.auto, G = this.G, p = G.player; if (!A) return;
    A.t += dt;
    if (A.kind === 'walk') {
      const q = A.pts[A.i];
      if (!q) { this.auto = null; A.opt.done?.(true); return; }
      // 闸机：路径给出的通道（A.pts[k].gate 为通道起点），到达起点附近时刷卡
      const gp = q.gate ? q : (A.i > 0 && A.pts[A.i - 1].gate ? A.pts[A.i - 1] : null);
      if (gp && gp.gate.flap.on && Math.hypot(gp.x - p.x, gp.z - p.z) < 0.5) {
        const g = gp.gate, l = g.F.L(p.x, p.z); this.tapGate({ g, side: Math.sign(l.u - g.u || 1) === g.paidDir ? 'paid' : 'unpaid', d: Math.abs(l.u - g.u) });
      }
      const reach = q.gate ? 0.22 : q.micro ? (A.microReach ?? 0.32) : A.i === A.pts.length - 1 ? 0.45 : 0.75;
      if (Math.hypot(q.x - p.x, q.z - p.z) < reach && Math.abs(q.y - p.y) < 1.4) { A.i++; A.stuck = 0; A.side = null; if (A.i >= A.pts.length) { this.auto = null; A.opt.done?.(true); } return; }
      // 卡住：在当前楼层做小范围栅格搜索绕开障碍（座椅、立柱、闸机机柜…）
      // 斜交站厅转角可能一直滑墙而没有 blocked 标志。按当前目标点量实际进度，
      // 只有连续一秒没有靠近才启用原有的精细重规划，保留闸机和碰撞限制。
      const remaining=Math.hypot(q.x-p.x,q.z-p.z,q.y-p.y);
      if(A.lastPoint!==q || remaining<A.bestRemaining-.06){
        A.lastPoint=q;A.bestRemaining=remaining;A.lastProgress=A.t;
      }
      A.stuck = this._blockedT > 0.4 || A.t-A.lastProgress>.55 ? A.stuck + dt : Math.max(0, A.stuck - dt * 0.5);
      if (A.stuck > 0.6) {
        A.stuck = 0;
        // 先尝试重新规划整条路径（栅格搜索），不行再做局部绕行
        if (A.goal && (A.goal.kind === 'platform' || A.goal.kind === 'exit') && (!A.replanT || A.t - A.replanT > 3)) { A.replanT = A.t; const keep = this.auto; if (this.autoTo(A.goal, { ...A.opt, fine: true, tight: !!A.opt.fine })) { this.auto.t = keep.t; this.auto.replanT = keep.replanT; return; } this.auto = keep; }
        const mp = this._microPath(q); if (mp && mp.length) A.pts.splice(A.i, 0, ...mp);
      }
      if (A.t > (A.opt.timeout || 400)) { this.auto = null; A.opt.done?.(false); }
    } else if (A.kind === 'board') {
      if (this.space === 'train') { this.auto = null; A.opt.done?.(true); return; }
      if (A.t > (A.opt.timeout || 120)) { this.auto = null; A.opt.done?.(false); }
    } else if (A.kind === 'alight' || A.kind === 'clear') {
      if (this.space === 'station') { const f = A.opt && A.opt.done; this.auto = null; f?.(true); return; }
      if (A.t > 20) { this.auto = null; A.opt?.done?.(false); }
    }
  }
  /** 小范围绕行：0.3 m 栅格 BFS（半径 7 m），返回航点列表 */
  _microPath(q) {
    const p = this.G.player, sw = this.sw, C = 0.3, R = 24, N = 2 * R + 1;
    let tx = q.x, tz = q.z; const d = Math.hypot(tx - p.x, tz - p.z); if (d > 6) { tx = p.x + (tx - p.x) / d * 6; tz = p.z + (tz - p.z) / d * 6; }
    const ok = new Int8Array(N * N), prev = new Int32Array(N * N).fill(-1), Q = [];
    const X = (i) => p.x + (i - R) * C, Z = (j) => p.z + (j - R) * C;
    const can = (k) => { if (ok[k] === 0) { const s = sw.stand(X(k % N), Z(Math.floor(k / N)), p.y, this.cur); ok[k] = s && Math.abs(s.y - p.y) < 0.5 ? 1 : -1; } return ok[k] === 1; };
    const start = R * N + R; Q.push(start); prev[start] = start;
    let best = start, bd = Infinity;
    while (Q.length) {
      const k = Q.shift(), i = k % N, j = Math.floor(k / N), dd = Math.hypot(X(i) - tx, Z(j) - tz);
      if (dd < bd) { bd = dd; best = k; } if (dd < 0.3) break;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue; const kk = jj * N + ii; if (prev[kk] !== -1 || !can(kk)) continue; prev[kk] = k; Q.push(kk); }
    }
    if (best === start) return null;
    const out = []; for (let k = best; k !== start; k = prev[k]) out.push({ x: X(k % N), z: Z(Math.floor(k / N)), y: p.y, micro: true });
    out.reverse();
    return out;
  }
  _boardTrain(dir = null) {
    const pc = this._platformCtx(); if (!pc) return null;
    for (const P of this.sw.portals) if (P.enabled && P.train && P.lineId === pc.lineId && (this.S.kind !== 'elevated' || P.track === pc.track) && (dir == null ? pc.lineId !== 10 || P.track === pc.track : P.train.dir === dir)) return P.train;
    return null;
  }
  _boardPoint(t) {
    const p = this.G.player; let best = null, bd = Infinity;
    for (const P of this.sw.portals) { if (!P.enabled || P.train !== t) continue; const q = P.F.P((P.u0 + P.u1) / 2, P.cross + P.tsd * 0.6), d = Math.hypot(q[0] - p.x, q[1] - p.z); if (d < bd) { bd = d; best = { x: q[0], z: q[1], P }; } }
    if (!best) return p;
    // 先走到门洞正前方，再向车内走
    const l = best.P.F.L(p.x, p.z), uc = (best.P.u0 + best.P.u1) / 2;
    if (Math.abs(l.u - uc) > 0.25 && l.v * best.P.tsd < best.P.cross * best.P.tsd - 0.3) { const q = best.P.F.P(uc, best.P.cross - best.P.tsd * 0.9); return { x: q[0], z: q[1] }; }
    return best;
  }

  // ---------------- 化身 / 声音 ----------------
  _avatar(dt) {
    const G = this.G, av = G.avatar, p = G.player;
    if (!av) return;
    if (av.parent !== G.scene && G.scene) G.scene.add(av);
    const fp = this.space === 'train' ? this.view === 'first' : this.view === 'first' || this._autoFP;
    av.visible = !fp && this.cur?.kind !== 'lift';
    if (this.seat) {
      av.position.set(p.x, p.y + 0.47 - 0.965 + 0.06, p.z); av.rotation.set(0, p.h, 0);
      av.userData.animate({ mode: 'sit', time: G.time, dt });
    } else {
      av.position.set(p.x, p.y, p.z); av.rotation.set(0, p.h, 0);
      av.userData.animate({ mode: 'walk', speed: this.speedNow || 0, phase: p.phase, stagger: this.stagger || 0, time: G.time, dt });
    }
  }
  /** 一列车的行驶声：没有驾驶台数据的 AI 列车按加速度估算牵引 / 电制动力 */
  _trainAudio(train, level, inside, tunnel, dt, spatial) {
    const r = this.G.audio;
    if (!r || !r.ctx) return;
    if (!this.maudio || this.maudio.ctx !== r.ctx) {
      this.maudio?.dispose();
      this.maudio = new MetroAudio(r, {trainFirst: true});
    }
    let Ftr = 0,
      Fe = 0;
    if (train.dyn) ((Ftr = train.dyn.Ftr || 0), (Fe = train.dyn.Fe || 0));
    else {
      const pv = this._audPrev && this._audPrev.t === train ? this._audPrev.v : train.v,
        acc = dt > 0 ? (train.v - pv) / dt : 0;
      this._audAcc =
        ((this._audPrev?.t === train && this._audAcc) || 0) * 0.9 + clamp(acc, -1.3, 1.3) * 0.1;
      this._audPrev = {
        t: train,
        v: train.v,
      };
      const y = this._audAcc;
      if (y > 0.04) {
        Ftr = Math.min(1, y / 0.9) * 3e5;
      } else {
        if (y < -0.04 && train.v > 1.5) {
          Fe = Math.min(1, -y / 0.9) * 3e5;
        } else {
          if (train.v > 3) {
            Ftr = 0.12 * 3e5;
          }
        }
      }
    }
    const pp = train.path.pointAt(train.d - TL / 2),
      cv = Math.abs(pp.curvature || 0),
      brake = train.dyn
        ? ((train.dyn.Fair || 0) + Fe) / 3e5
        : train.v < 3 && Fe === 0 && (this._audAcc || 0) < -0.1
          ? 0.5
          : 0,
      u = inside ? CONSIST.cars[this.ci] : null,
      p = !!u && Math.abs(Math.abs(this.ta - u.center) - CONSIST.bogieSpacing / 2) < 2.6;
    this.maudio.update({
      ...spatial,
      ...doorSound(train.doors),
      platform: !inside,
      sourceId: train.id,
      skip: this.G.metroTimeScale > 1,
      motorCar: u?.motor,
      nearBogie: p,
      v: train.v,
      Ftr,
      Fe,
      tunnel,
      inside,
      curvR: cv > 1e-5 ? 1 / cv : 1 / 0,
      brake,
      k: level,
      dt,
    });
  }
  _audio(dt) {
    const e = this.G,
      audio = e.audio;
    if (!audio || !audio.setMetroAmbience) return;
    const ug = this.S.kind !== 'elevated';
    if (this.space === 'train' && this.train) {
      const d = this.train,
        f = d.path.pointAt(d.d - (d.aEnd ? this.ta : TL - this.ta));
      audio.setMetroAmbience({
        k: 0,
      });
      try {
        audio.update({
          speed: 0,
          motorLoad: 0,
          motorRpm: 0,
          regen: 0,
          inside: true,
          doorsMoving: false,
          indicator: false,
          raining: false,
          wind: 0,
        });
      } catch {}
      this._trainAudio(d, 1, true, f.y < -5, dt);
      return;
    }
    let o = 0,
      near = null,
      r = null;
    const l = e.player;
    for (const d of this.ops.trains) {
      if (d.state !== 'run' && d.stationId !== this.sid) continue;
      const f = trackSound(d, l, e.xcam.yaw, true);
      if (!f) continue;
      const u =
        f.k *
        (d.v > 0.4 ? 1 : d.doors.buzzer || !d.doors.closedLocked ? 0.64 : 0.36) *
        (this.maudio?.source === d.id ? 1.12 : 1);
      if (u > o) {
        o = u;
        r = f;
        near = d;
      }
    }
    audio.setMetroAmbience({
      k: 0,
    });
    if (near) {
      this._trainAudio(near, r.k, false, ug, dt, r);
    } else {
      this.maudio?.update({
        v: 0,
        k: 0,
        dt,
      });
    }
    try {
      audio.update({
        speed: 0,
        motorLoad: 0,
        motorRpm: 0,
        regen: 0,
        inside: false,
        doorsMoving: false,
        indicator: false,
        raining: false,
        wind: 0,
      });
    } catch {}
  }

  // ---------------- 相机 ----------------
  look(G, dx, dy, wheel) {
    const c = G.xcam;
    if (dx || dy) { this.lifts.turn = null; c.orbit(dx * 0.0052, dy * 0.0042); }
    if (wheel) c.zoom(1 + wheel * 0.1);
  }
  updateCamera(G, dt) {
    const p = G.player, c = G.xcam;
    if (this.space === 'train' && this.train && this.pose) {
      const P = this.pose, ci = this.ci, z = CONSIST.cars[ci].center - (this.seat ? CONSIST.cars[ci].center - this.seat.s.z : this.ta);
      const lx = this.seat ? this.seat.s.x * 0.94 : this.tx;
      const acc = this.accNow || 0, travel = this.train.aEnd ? 1 : -1;
      this._lag = (this._lag || 0) + ((-acc * travel * (this.seat ? 0.025 : 0.06)) - (this._lag || 0)) * Math.min(1, dt * 5);
      const eyeY = TRAIN_FLOOR + (this.seat ? 1.2 : EYE);
      if (this.view === 'first') {
        const e = carToWorld(P, lx, eyeY, z + this._lag);
        c.firstPerson(dt, e, { fov: 72 });
        return;
      }
      // 第三人称：限制在车厢内部
      const head = carToWorld(P, lx, TRAIN_FLOOR + 1.55, z);
      const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      let d = Math.min(c.dist, 3.2);
      for (let s = 0.15; s <= d; s += 0.1) {
        const qx = head.x - fx * cp * s, qy = head.y + sp * s, qz = head.z - fz * cp * s, l = worldToCar(P, qx, qz), ly = qy - P.y;
        const ta = CONSIST.cars[ci].center - l.z;
        if (Math.abs(l.x) > 1.18 || ly < TRAIN_FLOOR + 0.25 || ly > TRAIN_FLOOR + 2.05 || ta < CAR.cab || ta > TL - CAR.cab) { d = Math.max(0.25, s - 0.15); break; }
      }
      this._cd = d < (this._cd ?? d) ? d : (this._cd ?? d) + (d - (this._cd ?? d)) * Math.min(1, dt * 3);
      const dd = this._cd;
      c._apply(dt, head.x - fx * cp * dd, head.y + sp * dd, head.z - fz * cp * dd, head.x + fx * 2, head.y - 0.1 - sp * 0.6, head.z + fz * 2, 62);
      return;
    }
    if (this.cur?.kind === 'lift') {
      // 第三人称镜头不能隔着井壁跟拍；出厢后沿用原视角。
      this._cd = .2;
      c.firstPerson(dt, { x: p.x, y: p.y + EYE, z: p.z }, { fov: 78 });
      return;
    }
    if (this.view === 'first') {
      const s = Math.sin(p.h), co = Math.cos(p.h), bob = Math.sin(p.phase * 2) * 0.025 * clamp(p.v / 2, 0, 1);
      c.firstPerson(dt, { x: p.x + s * 0.1, y: p.y + (G.avatar?.userData?.height || 1.74) * 0.93 + bob, z: p.z + co * 0.1 }, { fov: 72 });
      return;
    }
    // 室内第三人称：沿视线反向步进，离开室内体积就拉近；太近时自动切到第一人称
    const sh = 0.32, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx, cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const hx = p.x + rx * sh, hy = p.y + 1.52, hz = p.z + rz * sh;
    const want = Math.min(c.dist, 5.5);
    let d = want;
    for (let s = 0.1; s <= want; s += 0.12) {
      const qx = hx - fx * cp * s, qy = hy + sp * s, qz = hz - fz * cp * s;
      if (!this._camFree(qx, qy, qz)) { d = Math.max(0.2, s - 0.3); break; }
    }
    this._cd = d < (this._cd ?? d) ? d : (this._cd ?? d) + (d - (this._cd ?? d)) * Math.min(1, dt * 2.5);
    const dd = this._cd;
    this._autoFP = dd < 0.9;
    if (this._autoFP) { c.firstPerson(dt, { x: p.x + Math.sin(p.h) * 0.1, y: p.y + 1.62, z: p.z + Math.cos(p.h) * 0.1 }, { fov: 70 }); return; }
    c._apply(dt, hx - fx * cp * dd, hy + sp * dd, hz - fz * cp * dd, hx + fx * 2, hy - 0.1 - sp * 0.6, hz + fz * 2, 62);
  }
  /** 相机点是否“空”：室内体积内，或室外露天（地面以上且不在出入口亭/楼梯塔/高架站体内） */
  _camFree(x, y, z) {
    const sw = this.sw;
    for (const car of sw.lifts) {
      if (Math.abs(x - car.F.x) > 1.7 || Math.abs(z - car.F.z) > 1.7) continue;
      const l = car.F.L(x, z);
      if (Math.abs(l.u) < 1.17 && Math.abs(l.v) < 1.17 && y >= Math.min(car.height(0), car.height(1)) && y < Math.max(car.height(0), car.height(1)) + 2.7) return false;
    }
    if (sw.inside(x, y, z)) return true;
    if (y < 0.45) return false;
    for (const k of sw.kiosks) {
      const l = k.F.L(x, z);
      if (k.tower) { if (l.u > TOWER.a0 - 0.3 && l.u < TOWER.a1 + 0.3 && Math.abs(l.v) < TOWER.hb + 0.3 && y < k.plan.y1 + 4) return false; }
      else if (l.u > -5.7 && l.u < 5.3 && Math.abs(l.v) < 3.0 && y < 3.5) return false;
    }
    if (this.S.kind === 'elevated') { const P = sw.per[sw.lids[0]], l = P.F.L(x, z); if (Math.abs(l.u) < 63 && Math.abs(l.v) < 13 && y > P.yC - 1 && y < P.rail + 7.5) return false; }
    return true;
  }

  // ---------------- HUD ----------------
  location(G) { const p = G.player; return { x: p.x, z: p.z, h: p.h }; }
  speed() { return this.space === 'train' && this.train ? Math.abs(this.train.v) : (this.G.player.v || 0); }
  playerObstacle(G) { const p = G.player; return { x: p.x, z: p.z, h: p.h, speed: 0, len: 0.6, wid: 0.6, ped: true, noHash: true }; }
  hudStatus(G) {
    if (this.space === 'train' && this.train) {
      const t = this.train;
      return { mode: this.seat ? '乘车 · 坐' : '乘车', icon: 'metro', hideSpeed: !G.settings.showRideSpeed, speed: Math.abs(t.v) * 3.6, sub: `${trainName(t)} 开往 ${esc(this._dest(t))} · 第 ${carOf(this.ta) + 1} 节车厢${this.skip > 1 ? ' · ⏩ 快进' : ''}` };
    }
    if (this.cur?.lift) {
      const car = this.cur.lift;
      return { mode: '无障碍电梯', icon: 'metro', speed: car.speed * 3.6, sub: esc(stationLabel(this.S.name)) + ' · ' + car.title(0) + ' ↔ ' + car.title(1) };
    }
    const c = this.cur, area = c ? c.area || c.kind : '';
    const where = { kiosk: '出入口', street: '出入口', entranceStairs: '出入口楼梯', entranceEsc: '出入口扶梯', shaft: '出入口', passage: '通道', concourse: '站厅', platform: '站台', tower: '楼梯塔', towerStairs: '楼梯塔', bridge: '连廊' }[area] || (c && c.kind === 'stairs' ? '楼梯' : c && c.kind === 'esc' ? '扶梯' : c && c.kind === 'portal' ? '站台' : '车站');
    const zone = this.ticket ? '付费区' : '';
    return { mode: c && c.kind === 'esc' ? '乘扶梯' : (G.player.v > 2 ? '奔跑' : G.player.v > 0.1 ? '步行' : '站立'), icon: 'metro', speed: G.player.v * 3.6, sub: `${esc(stationLabel(this.S.name))} · ${c?.ent != null ? esc(this.S.entrances[c.ent]?.label || '') + ' ' : ''}${where}${zone ? ' · ' + zone : ''}${this.skip > 1 ? ' · ⏩ 快速等待' : ''}` };
  }
  prompts(G) {
    const out = [];
    if (this.space === 'train' && this.train) {
      const t = this.train;
      const s = this._seatNear();
      if (this.seat) out.push({ key: 'E', text: '起身', action: 'interact', short: '起身' });
      else if (s) out.push({ key: 'E', text: '坐下', action: 'interact', short: '坐下' });
      if (!this.seat && this.holding) out.push({ text: '已扶稳', dim: true });
      else if (!this.seat && Math.abs(this.accNow || 0) > 0.5) out.push({ text: '列车加减速，靠近扶杆可扶稳', dim: true });
      if (t.state === 'run') out.push({ key: keyOf('explore','time',G.settings?.keyBinds), text: '按住 快进到下一站', action: 'skip', short: '快进', hold: true });
      else if (t.doors.anyOpen) out.push({ text: '车门已开 · 走出车门下车', dim: true });
      out.push({ key: 'V', text: this.view === 'first' ? '第三人称' : '第一人称', action: 'view', short: '视角', dim: true });
      return out;
    }
    const lift = this.lifts.prompt();
    if (lift) return [lift];
    const n = this._nearGate();
    if (n) {
      if (n.side === 'unpaid') out.push({ key: 'E', text: n.g.flap.on ? '刷卡进站' : '闸机已开，请通过', action: n.g.flap.on ? 'interact' : null, short: '刷卡' });
      else { const f = this.ticket && fareBetween(this.LA, this.ticket.sid, this.sid); out.push({ key: 'E', text: n.g.flap.on ? (f ? `刷卡出站 · ${f.yuan} 元 · 通往 ${n.g.exitLabels.join(' / ')}` : '出站 · 无进站记录') : '闸机已开，请通过', action: n.g.flap.on ? 'interact' : null, short: '出站' }); }
    }
    const pc = this._platformCtx();
    if (pc) {
      const tb = this._boardTrain();
      if (tb) out.push({ text: `车门已开 · 走进车厢上车（${trainName(tb)} 开往 ${this._dest(tb)}）`, dim: false });
      else if (!inService(G.tod) && !this.ops.stationPlatformInfo(this.sid, pc.lineId).some(i => i.next.length)) {
        out.push({ text: `本站已停运 · 首班车 ${fmtHM(METRO_SERVICE.first)} 从起点发车`, dim: true });
      } else out.push({ key: keyOf('explore','time',G.settings?.keyBinds), text: '按住 快速等待下一班', action: 'skip', short: '快速等待', hold: true });
    }
    const exits = this._availableExits();
    if (exits.length) out.push({ key: 'B', action: 'bike', short: this._exitLabel ? this._exitLabel + ' · 切换' : '找出口',
      text: this._exitLabel ? `切换出口 · ${this._exitLabel}（末项后取消）` : (this._outsideGate && !this.ticket ? '本侧出口 · ' : '出口指引 · ') + exits.map(k => k.label).join(' / ') });
    if (this.cur && this.cur.kind === 'esc') out.push({ text: '扶梯运行中 · 请站稳扶好', dim: true });
    return out;
  }
  touchActions(pr) { return pr.filter(p => p.action).slice(0, 3).map((p, i) => ({ id: p.action, label: p.short || p.text, primary: i === 0, hold: !!p.hold })); }
  topPanel(G) {
    if (this.space !== 'train' || !this.train) return '';
    const t = this.train, st = t.path.stops[t.stopIdx]; if (!st) return '';
    const S = this.M.stations[st.stationId], here = t.state !== 'run';
    const xs = S.lines.filter(l => l !== t.lineId);
    const near = !here && st.d - t.d < 320;
    return `<div class="xp-metro-led" style="--line:${this.LA.lines.get(t.lineId).color}"><strong>${trainName(t)}</strong><b>${here ? '本站' : near ? '即将到站' : '下一站'}</b><span>${esc(S.name)}</span><em>${esc(pinyin(S.name))}</em><i>开${st.doorSide === 'left' ? '左' : '右'}侧门</i>${xs.length ? `<u>换乘 ${xs.map(lineName).join(' ')}</u>` : ''}</div>`;
  }
  rightPanel(G) {
    const M = this.M;
    const card = (h, body) => `<div class="xp-card">${h}${body}</div>`;
    const tk = `<div class="note">一卡通余额 ${this.balance} 元${this.ticket ? ` · 已于 ${esc(stationLabel(M.stations[this.ticket.sid].name))} 进站` : ''}</div>`;
    if (this.space === 'train' && this.train) {
      const t = this.train, LL = this.LA.lines.get(t.lineId), color = LL.color;
      const ids = t.path.stops.map(s => s.stationId), k = t.stopIdx;
      const rows = ids.slice(Math.max(0, k - 1), k + 5).map((sid, i) => { const j = Math.max(0, k - 1) + i; const S = M.stations[sid]; return `<div class="row${j === k ? ' on' : ''}"><i style="--c:${color}"></i><b>${esc(S.name)}</b><span>${j < k ? '已过' : j === k ? (t.state === 'run' ? '下一站' : '本站') : ''}${S.lines.length > 1 ? ' · 换乘' : ''}</span></div>`; }).join('');
      return card(`<h3>🚇 ${lineName(t.lineId)}<em>开往 ${esc(this._dest(t))}${G.settings.showRideSpeed ? ' · ' + Math.round(Math.abs(t.v) * 3.6) + ' km/h' : ''} · 载客 ${Math.round(t.displayLoad ?? t.load)} 人 · ${Math.round((t.displayLoad??t.load)/Math.max(1,t.dyn?.spec.capAW3||1440)*100)}%</em></h3>`, rows + tk);
    }
    const lift = this.lifts.context();
    if (lift) {
      const car = lift.car, a = car.title(0), b = car.title(1);
      const side = car.spec.purpose === 'entrance' ? this.S.entrances[car.spec.ent].label :
        car.spec.track ? '往' + liftToward(this.LA, this.sid, car.spec) : '付费区';
      const pct = Math.round(100 * (car.y - car.height(0)) / (car.height(1) - car.height(0)));
      const status = car.phase === 'moving' ? '运行中' : car.phase === 'opening' ? '开门中' :
        car.phase === 'closing' ? '关门中' : car.phase === 'open' ? '已开门' : '待机';
      return card('<h3>无障碍电梯<em>' + esc(side) + '</em></h3>',
        '<div class="row"><b>' + a + '</b><span>' + status + '</span><b>' + b + '</b></div>' +
        '<div style="position:relative;margin:5px 6px;height:4px;border-radius:2px;background:#45637b">' +
        '<div style="position:absolute;top:-3px;left:' + pct + '%;margin-left:-5px;width:10px;height:10px;border-radius:50%;background:#5ddce8;box-shadow:0 0 7px #5ddce8"></div></div>');
    }
    const pc = this._platformCtx();
    if (pc) {
      let info = []; try { info = this.ops.stationPlatformInfo(this.sid, pc.lineId); } catch (e) { info = []; }
      const color = this.LA.lines.get(pc.lineId).color;
      const sides = this.S.kind === 'elevated' ? info.filter(i => i.track === pc.track) : info;
      const localOnly = pc.lineId === 10 && !this.LA.lines.get(pc.lineId).fastStops.has(this.sid);
      const rows = sides.map(I => {
        const mine = I.track === pc.track;
        const docked = I.train == null ? null : this.ops.trainById(I.train);
        if (docked && (docked.closingService || (docked.nextStop?.terminal && docked.state === 'dwell'))) {
          const side = mine ? '本侧' : '对侧';
          return `<div class="row${mine ? ' on' : ''}"><i style="--c:${color}"></i><b>${side}站台</b><span>${docked.closingService ? '收车清客' : '终到清客'}</span></div><div class="note">本班只下不上，请留意后续发车提示</div>`;
        }
        if (pc.lineId === 10) {
          const next = I.next.slice(0,2).map(a=>{
            const eta = a.atPlatform ? '已到站' : a.arriving || a.eta < 45 ? '进站中' : Math.round(a.eta / 60) + '分';
            return `<b style="color:${a.express ? '#ffdb80' : '#91e8ef'}">${serviceName(a)}</b> ${eta}`;
          }).join('　') || (inService(G.tod) ? '暂无列车' : '已停运');
          return `<div class="row${mine?' on':''}"><i style="--c:${color}"></i><b>${mine?'本侧':'对侧'} · 往${esc(I.toward)}</b><span>约 ${I.waiting} 人</span></div><div class="note">${next}</div>`;
        }
        const nx = I.next.slice(0, 2).map(a => a.atPlatform ? '已到站' : a.arriving ? '即将进站' : fmtMin(a.eta)).join(' / ') || (inService(G.tod) ? '暂无列车' : '已停运');
        return `<div class="row${mine ? ' on' : ''}"><i style="--c:${color}"></i><b>开往 ${esc(I.toward)}</b><span>${nx}</span></div><div class="note">${mine ? '本侧' : '对侧'}站台 · 候车约 ${I.waiting} 人</div>`;
      }).join('');
      const hint = !inService(G.tod) && !sides.some(i => i.next.length) ? '本站已停运，请从出口离站'
        : this.skip > 1 ? '⏩ 快速等待中…' : G.touch ? '按住「快速等待」，松开恢复' : '按住 '+keyOf('explore','time',G.settings?.keyBinds)+' 快速等待下一班列车';
      return card(`<h3>🚇 ${esc(stationLabel(this.S.name))} · ${lineName(pc.lineId)}${localOnly ? '<em>快车不停靠</em>' : ''}</h3>`, rows + tk + `<div class="note">${hint}</div>`);
    }
    if (this.cur && (this.cur.area === 'concourse' || this.cur.area === 'passage')) {
      const lines = this.S.lines.map(l => `<div class="row"><i style="--c:${this.LA.lines.get(l).color}"></i><b>${lineName(l)}</b><span>${esc(this._towards(l))}</span></div>`).join('');
      const exits = this._availableExits().map(k => {
        const dx = k.e.x - this.S.x, dz = k.e.z - this.S.z;
        const dir = ['北','东北','东','东南','南','西南','西','西北'][(Math.round(Math.atan2(dx, -dz) * 4 / Math.PI) + 8) % 8];
        const road = k.e.railName || this.city.edges[k.e.edge]?.name;
        return `${esc(k.label)} · ${dir}${road ? ' ' + esc(road) : ''}`;
      });
      const hint = this._exitLabel ? `跟随黄色 ${esc(this._exitLabel)} 指示牌${this.ticket ? '，刷卡出站' : '前往地面'}`
        : this.ticket ? '已进站：沿导向标识前往站台'
        : this._outsideGate ? '已出闸：沿黄色出口标识前往地面' : G.touch ? '靠近闸机，点「刷卡」进站' : '刷卡进站：走到闸机通道前按 E';
      return card(`<h3>🚇 ${esc(stationLabel(this.S.name))}</h3>`, lines + `<div class="note">${this._outsideGate && !this.ticket ? '本侧出口' : '出口'}　${exits.join('　')}</div>` + tk + `<div class="note">${hint}</div>`);
    }
    return '';
  }
  _towards(l) { const LL = this.LA.lines.get(l); return `${this.M.stations[LL.first].name} ⇄ ${this.M.stations[LL.last].name}`; }
  action(G, a, payload = {}) {
    if (a === 'bike' && this.space === 'station') {
      const exits = this._availableExits();
      const i = exits.findIndex(k => k.label === this._exitLabel);
      this._exitLabel = exits[i + 1]?.label || null;
      this._navT = 0; this._navTick(0);
      G.hud.toast(this._exitLabel ? `前往 ${this._exitLabel}，再次操作切换出口` : '已结束出口指引');
      return true;
    }
    if (a === 'interact') {
      if (this.space === 'train') { if (this.seat) { this._standUp(); return true; } const s = this._seatNear(); if (s) { this._sit(s); return true; } G.hud?.toast?.('附近没有空座位'); return true; }
      if (this.lifts.act()) return true;
      const n = this._nearGate(); if (n && n.g.flap.on) { this.tapGate(n); return true; }
      if (n) return true;
      G.hud?.toast?.(this._platformCtx() ? '列车到站开门后，直接走进车厢即可上车' : '沿导向标识走：闸机前按 E 刷卡');
      return true;
    }
    if (a === 'view' || a === 'camera') {
      if (this.space === 'train') { this.view = this.trainView = this.view === 'first' ? 'third' : 'first'; }
      else this.view = this.view === 'first' ? 'third' : 'first';
      G.xcam.blend(0.3); if (this.view === 'first') G.xcam.fpPitch = 0;
      return true;
    }
    if (a === 'skip') { this.setSkip(payload.down); return true; }
    if (a === 'time') return true;
    if (a === 'exit') return true;
    return false;
  }
}

// 步行图最短路（可排除扶梯/电梯；扶梯单向）
export function findPath(Gr, from, to, opt = {}) {
  const N = Gr.nodes.length, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  dist[from] = 0; const heap = [[0, from]];
  const pop = () => { let bi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[bi][0]) bi = i; const r = heap[bi]; heap[bi] = heap[heap.length - 1]; heap.pop(); return r; };
  while (heap.length) {
    const [d, u] = pop(); if (done[u]) continue; done[u] = 1; if (u === to) break;
    for (const eid of Gr.adj[u]) {
      const e = Gr.edges[eid];
      if (opt.noElevator && e.type === 'elevator') continue; if (opt.noEsc && e.type === 'escalator') continue;
      const v = e.a === u ? e.b : e.a; const nd = d + Gr.cost(e);
      if (nd < dist[v]) { dist[v] = nd; prev[v] = eid; heap.push([nd, v]); }
    }
  }
  if (!isFinite(dist[to])) return null;
  const edges = [], nodes = [to]; let u = to;
  while (u !== from) { const e = Gr.edges[prev[u]]; edges.push(e.id); u = e.a === u ? e.b : e.a; nodes.push(u); }
  return { nodes: nodes.reverse(), edges: edges.reverse(), time: dist[to] };
}
