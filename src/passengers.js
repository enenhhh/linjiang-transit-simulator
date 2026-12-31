import { stopZones } from './stop_zones.js';
// 乘客系统：分时段分区客流、只等特定线路、赶车、错过、久等离开、按铃、上下客
import * as V from './vehicles.js';
import { ACCESS_SPEED, platformAccess } from './platform_access.js';
import { PedLOD } from './traffic.js';
import { shouldStopAtStop, canAcceptEmptyStop } from './stop_rules.js';
import { lineInService } from './bus_fit.js';
import { upcomingBusSlot } from './arrival_board.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const WALK_TO_DOOR = 2.6, DOOR_STEP = 1.5, APPROACH_LIMIT = 6;
const doorCount = bus => Math.max(1, bus.doorCount ?? 2);

function walkToward(p, target, speed, dt) {
  const dx = target.x - p.x, dz = target.z - p.z;
  const dy = (target.y ?? p.y ?? 0) - (p.y ?? 0);
  const d = Math.hypot(dx, dz, dy), step = speed * dt;
  const k = d > step ? step / d : 1;
  p.x += dx * k; p.z += dz * k; p.y = (p.y ?? 0) + dy * k;
  if (Math.hypot(dx, dz) > 1e-4) p.h = Math.atan2(dx, dz);
  p.moving = d > 1e-4;
  return d <= step;
}

// doorWorldPos 的定位点在车身外 0.3 m；门内踏板在车身边线内约 0.6 m。
function doorPath(bus, i) {
  const h = bus.h ?? 0, rx = -Math.cos(h), rz = Math.sin(h);
  const dz = bus.doorLocalZ?.[i] ?? V.BUS_TYPES[bus.typeKey]?.doorAt?.[i] ?? (i === 0 ? (bus.len ?? 12) / 2 - 1.2 : -(bus.len ?? 12) * .1);
  const r = (bus.wid ?? 2.55) / 2 + 0.3;
  const p = bus.doorWorldPos?.(i) ?? { x: bus.x + Math.sin(h) * dz + rx * r, z: bus.z + Math.cos(h) * dz + rz * r, y: bus.y };
  const y = p.y ?? bus.y ?? 0;
  return {
    approach: { x: p.x + rx * 0.45, z: p.z + rz * 0.45 },
    threshold: { x: p.x, z: p.z, y },
    inside: { x: p.x - rx * 0.9, z: p.z - rz * 0.9, y: y + 0.36 },
  };
}
let _s = 24681357;
const rnd = () => { _s = (_s * 1664525 + 1013904223) >>> 0; return _s / 4294967296; };
const gauss = (t, c, w) => { let d = Math.abs(t - c); d = Math.min(d, 24 - d); return Math.exp(-(d * d) / (2 * w * w)); };

/** 时段曲线：返??{gen 本站产生系数, attract 作为目的地吸引系数} */
export function zoneCurve(zone, t, weekend = false) {
  const night = t < 5.5 || t > 23 ? 0.08 : 1;
  const am = gauss(t, 8, 0.8), pm = gauss(t, 18, 0.9), base = 0.25 + 0.15 * gauss(t, 13, 3);
  let gen, att;
  switch (zone) {
    case 'residential': gen = base + 1.6 * am + 0.4 * pm; att = base + 0.3 * am + 1.4 * pm; break;
    case 'cbd': gen = base + 0.3 * am + 1.6 * pm; att = base + 1.6 * am + 0.3 * pm; break;
    case 'industrial': gen = base * 0.6 + 0.2 * am + 1.2 * pm; att = base * 0.6 + 1.3 * am; break;
    case 'school': { const s1 = gauss(t, 7.5, 0.5), s2 = gauss(t, 16.5, 0.6); gen = base * 0.5 + 1.8 * s2; att = base * 0.5 + 1.8 * s1; if (weekend) { gen *= 0.2; att *= 0.2; } break; }
    case 'hospital': { const m = gauss(t, 9.5, 1.5); gen = base + 0.6 * m + 0.4 * gauss(t, 12, 1.5); att = base + 1.3 * m; break; }
    case 'mall': { const e = gauss(t, 19.5, 1.8) + 0.4 * gauss(t, 14, 2); const k = weekend ? 1.8 : 1; gen = base + 1.2 * gauss(t, 21, 1.2) * k; att = base + e * k; break; }
    case 'station': gen = base * 1.5 + 0.6 * am + 0.6 * pm; att = base * 1.5 + 0.6 * am + 0.6 * pm; break;
    case 'park': { const k = weekend ? 1.8 : 1; gen = base + 0.5 * gauss(t, 17, 2) * k; att = base + 0.5 * gauss(t, 9, 2) * k; break; }
    default: gen = base + 0.6 * am + 0.6 * pm; att = gen;
  }
  return { gen: gen * night, attract: att * night };
}

// 远站的等待计时仍按原始 dt 逐人、逐帧相加，不能换成 now - start：
// 时钟精度不同会把刚到耐心上限的离站事件提前一帧，改变后续随机序列。
// 仅将稳定队列的 [已等时间, 耐心] 排在连续的 Float64 里，避免每帧两遍
// 追踪数万个乘客对象。对象是原来的对象，读写 wait 仍能即时看到对应值。
const CLOCK = Symbol('waitingClock');
class PlatformPassenger {
  constructor(data) {
    this[CLOCK] = null; this._slot = 0;
    Object.assign(this, data);
  }
  toJSON() {
    const { _slot, _state, _wait, _patience, ...fields } = this;
    return { ...fields, wait: this.wait, state: this.state, patience: this.patience };
  }
  get wait() { return this[CLOCK] ? this[CLOCK].times[this._slot] : this._wait; }
  set wait(v) { if (this[CLOCK]) this[CLOCK].times[this._slot] = v; else this._wait = v; }
  get state() { return this._state; }
  set state(v) {
    if (this[CLOCK] && v !== this._state) this[CLOCK].dirty = true;
    this._state = v;
  }
  get patience() { return this._patience; }
  set patience(v) {
    if (this[CLOCK]) this[CLOCK].dirty = true;
    this._patience = v;
  }
}

function tickLeaving(q, i, p, dt) {
  p.leaveT -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.h = Math.atan2(p.vx, p.vz); p.moving = true;
  if (p.leaveT <= 0) q.splice(i, 1);
}

class WaitingClocks {
  constructor() {
    this.times = new Float64Array(0);
    this.people = []; this.moves = [];
    this.dirty = false; this.pure = false; this.fixed = false;
  }
  release() {
    for (const p of this.people) { p._wait = this.times[p._slot]; p[CLOCK] = null; }
    this.people.length = this.moves.length = 0;
    this.dirty = false;
  }
  // pure: 全站只有 wait；fixed: 本轮已为所有 wait 分配目标，其他人至多在离站。
  // 只追踪未走到目标的乘客。队列增减、转身赶车、失去耐心后会重新分配。
  bind(q, pure, fixed) {
    if (q.length * 2 > this.times.length) this.times = new Float64Array(Math.max(16, 2 ** Math.ceil(Math.log2(q.length * 2))));
    this.pure = pure; this.fixed = fixed; this.queue = q;
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      // 调试场景允许直接插入普通对象，它们仍走原有逐人逻辑。
      if (!(p instanceof PlatformPassenger) || !Number.isFinite(p.patience)) { this.release(); return; }
      this.people.push(p);
      this.times[i * 2] = p.wait;
      this.times[i * 2 + 1] = p.state === 'leave' ? NaN : p.patience;
      p._slot = i * 2; p[CLOCK] = this;
    }
  }
  tick(sim, id, q, far, dt) {
    const n = this.people.length;
    if (!n) return false;
    const pureFar = far && this.pure;
    // 队列只在 _queueAtPlatform 末尾追加、上车或离开时移除。后两种情况同时
    // 触发 state 标脏 / 长度变化；整个队列替换也会失效。无需每帧解引用首尾对象。
    if (this.dirty || q !== this.queue || n !== q.length ||
        !pureFar && !this.fixed) { this.release(); return false; }
    const t = this.times;
    // 最常见的远站路径不含离站行人；逐一累加，仍按倒序在原时刻发送事件。
    if (pureFar) {
      for (let j = n * 2 - 2; j >= 0; j -= 2) {
        if ((t[j] += dt) > t[j + 1]) sim._leave(q[j / 2], id, 'impatient');
      }
      if (this.dirty) this.release();
      return true;
    }
    // 活动站本帧若有人失去耐心，后续人的排队排名会立刻变化，必须从未修改的状态执行完整逻辑。
    for (let j = n * 2 - 2; j >= 0; j -= 2) if (t[j] + dt > t[j + 1]) {
      this.release(); return false;
    }
    for (let j = n * 2 - 2; j >= 0; j -= 2) {
      const limit = t[j + 1];
      if (Number.isNaN(limit)) tickLeaving(q, j / 2, q[j / 2], dt);
      else t[j] += dt;
    }
    const moves = this.moves;
    for (let i = moves.length - 1; i >= 0; i--) {
      const goal = moves[i], p = goal.p;
      walkToward(p, goal, 1.5, dt);
      if (!p.moving) {
        p.h = sim.city.stops[id].h + Math.PI / 2;
        if (p.x === goal.x && p.y === goal.y && p.z === goal.z) {
          moves[i] = moves[moves.length - 1]; moves.pop();
        }
      }
    }
    if (q.length !== n || this.dirty) this.release();
    return true;
  }
}

export class PassengerSystem {
  constructor(scene, city, settings = {}, factory = V, viewOnly = false) {
    this.scene = scene; this.city = city; this.settings = settings; this.V = factory;
    this.waiting = city.stops.map(() => []);     // hydrated platform visuals only in the routed runtime
    this._zones = city.stops.map(st => stopZones(city, st));
    if (!viewOnly) {
      this._clocks = city.stops.map(() => new WaitingClocks());
      this.access = platformAccess(city);
      this._queueSlots = this._zones.map(m => m.split ? new Uint16Array(m.zones.length) : null);
      this._incoming = new Uint16Array(city.stops.length);
      this._demandLines = city.stops.map(s => (s.lines || []).filter(id => !city.lines?.[id]?.pilotExpress));
      this._curves = new Map(); this._destWeights = [];
    }
    this.accessWalkers = [];
    this._stopY = city.stops.map(st => {
      const e = city.edges?.[st.edge];
      return st.y ?? ((e && city.laneCenter ? city.laneCenter(e, st.dirSign, e.lanes - 1, st.s).y ?? 0 : 0) + 0.15);
    });
    this.walkers = [];                            // 下车/离开/赶车的行人（纯表现）
    this.buses = new Map();                       // bus.id -> 运营状?
    this.time = 0; this._nid = 1; this._acc = viewOnly ? null : city.stops.map(() => rnd());
    this.baseRate = settings.paxBaseRate ?? 1 / 40;  // 每站每秒基础到达（倍率1、系?? 时）
    this.maxPerStop = settings.maxWaitPerStop ?? 30;
    this.lod = new PedLOD(scene, factory, { maxDetailed: settings.paxDetail ?? 40, detailDist: 70, animDist: 45, farDist: 220, maxFar: 600 });
    this.stats = { spawned: 0, boarded: 0, alighted: 0, leftAngry: 0, missed: 0 };
    this._onEvent = null;
    // 游览模式的“玩家乘客”：候车 / 在车上 / 按铃 / 让司机稍等
    this.player = { wait: null, bus: null, pax: null, bellFor: null, hold: null, boarding: null, alighting: null };
  }

  // ---------- 玩家乘客 ----------
  /** 玩家在 stopId 候车；lines 为线路 id 数组/Set，null = 任意线路 */
  setPlayerWait(stopId, lines = null) {
    if (stopId == null) { this.player.wait = null; return; }
    const layout = this._zones[stopId];
    if (layout?.drop.size) {
      lines = [...(lines ?? layout.byLine.keys())].filter(id => layout.byLine.has(id) && !layout.drop.has(id));
      if (!lines.length) { this.clearPlayerWait(); return; }
    }
    this.player.wait = { stop: stopId, lines: lines == null ? null : new Set(lines), t: 0 };
  }
  clearPlayerWait() { this.player.wait = null; this.player.hold = null; }
  /** 玩家是否在等这辆车所在线路 */
  playerWaitsFor(stopId, lineId) {
    const w = this.player.wait;
    return !!w && w.stop === stopId && (lineId == null || !w.lines || w.lines.has(lineId));
  }
  /** 玩家正走向车门：让该车在本站多等（直到上车或最长停站时间） */
  setPlayerHold(bus) { this.player.hold = bus ? bus.id : null; }
  canPlayerBoard(bus) {
    const s = this._bs(bus), P = this.player;
    return !!(!P.bus && (!P.boarding || P.boarding === bus) && s.openDoors[0] && bus.state !== 'closing' &&
      !this._terminal(bus, s) && !s.entering && !s.exiting[0] &&
      (s.openDoors.slice(1).some(Boolean) || !s.alightQ.length) && bus.passengers.length < bus.capacity);
  }
  /** 玩家开始上车动画：预留一个位置并占用前门，但暂不计为车上乘客。 */
  reservePlayerBoard(bus) {
    if (!this.canPlayerBoard(bus)) return false;
    this.player.boarding = bus;
    this.setPlayerHold(bus);
    return true;
  }
  cancelPlayerBoard(bus = this.player.boarding) {
    if (!bus || this.player.boarding !== bus) return;
    this.player.boarding = null;
    if (this.player.hold === bus.id) this.setPlayerHold(null);
  }
  /** 玩家完成入车：计入车上人数，不参与 AI 下车/按铃逻辑。 */
  playerBoard(bus) {
    if (!this.canPlayerBoard(bus)) return false;
    const P = this.player;
    this.cancelPlayerBoard(bus);
    const pax = { id: 'player', player: true, dest: null, lines: new Set([bus.lineId]), state: 'onboard', bus: bus.id, bellDone: false, seed: 0 };
    bus.passengers.push(pax);
    P.bus = bus; P.pax = pax; P.wait = null; P.hold = null; P.bellFor = null;
    this.stats.boarded++;
    // 前门稍停一下，AI 乘客不与玩家同时挤门
    const s = this._bs(bus); s.tF = Math.max(s.tF, 1.2); s.actT = this.time;
    this._emit({ type: 'board', busId: bus.id, stopId: s.stop, count: bus.passengers.length, player: true });
    return true;
  }
  /** 给游览模式：开门等待中玩家正从这个门下车时，允许独占该门。 */
  reservePlayerAlight(bus, door) {
    const s = this._bs(bus);
    if (this.player.bus !== bus || !s.openDoors[door] || s.exiting[door] || door === 0 && s.entering) return false;
    this.player.alighting = { bus, door };
    this.setPlayerHold(bus);
    return true;
  }
  playerAlight(bus) {
    const P = this.player; bus = bus || P.bus; if (!bus || bus !== P.bus) return false;
    const i = bus.passengers.indexOf(P.pax); if (i >= 0) bus.passengers.splice(i, 1);
    const s = this._bs(bus); s.actT = this.time;
    if (s.bellFor != null && s.bellFor === s.stop) s.bellFor = null;
    P.bus = null; P.pax = null; P.bellFor = null; P.hold = null; P.alighting = null;
    this.stats.alighted++;
    this._emit({ type: 'alight', busId: bus.id, stopId: s.stop, count: bus.passengers.length, player: true });
    return true;
  }
  bellStopOf(bus) { return this.buses.get(bus.id)?.bellFor ?? null; }
  /** 玩家按下车铃：请求在下一站停车，返回下一站 id（已按过返回同一站） */
  playerBell(bus) {
    bus = bus || this.player.bus; if (!bus) return null;
    const s = this._bs(bus);
    let ns = s.stop != null ? null : this.nextStopOf(bus);
    if (ns == null) return null;
    // Too late to make a genuine pass-through stop? Request the following
    // real station rather than cancel a committed pass at road speed.
    if (bus.ai && bus.state==='drive' && bus._skip && bus._skipChecked===ns) {
      const slot=upcomingBusSlot(bus);
      if (slot && !canAcceptEmptyStop(bus,slot.s-bus.s)) ns=upcomingBusSlot(bus,1)?.stopId??null;
      if (ns==null) return null;
    }
    if (this.player.bus === bus && this.player.bellFor === ns) return ns;
    s.bellFor = ns; this.player.bellFor = ns;
    if (bus._skipChecked === ns) bus._skip = false;
    const ev = { type: 'bell', busId: bus.id, stopId: ns, stopName: this.city.stops[ns]?.name, player: true, byPlayer: true };
    this._emit(ev);
    return ns;
  }
  /** 碰撞用：玩家附近的候车乘客/下车行人位置 */
  nearPeds(x, z, r, out = []) {
    out.length = 0;
    const c = this._npc;
    if (!c || Math.abs(c.x - x) > 20 || Math.abs(c.z - z) > 20) {
      this._npc = { x, z, list: this.city.stops.filter(st => Math.abs(st.x - x) < r + 60 && Math.abs(st.z - z) < r + 60) };
    }
    for (const st of this._npc.list) {
      if (Math.abs(st.x - x) > r + 30 || Math.abs(st.z - z) > r + 30) continue;
      for (const p of this.waiting[st.id]) if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) out.push(p);
    }
    // 已在横道上的行人由交通层的障碍索引处理，不能对玩家再推一次。
    for (const { p, crossing } of this.accessWalkers) {
      if (crossing?.mode !== 'cross' && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) out.push(p);
    }
    for (const w of this.walkers) if (Math.abs(w.x - x) < r && Math.abs(w.z - z) < r) out.push(w);
    return out;
  }

  // ---------- 线路方向辅助 ----------
  /** 某线路经??stopId 的方向序列（stops ??stopsBack??*/
  _seqFor(line, stopId) {
    if (line.stops.includes(stopId)) return { seq: line.stops, rev: false };
    if (line.stopsBack && line.stopsBack.includes(stopId)) return { seq: line.stopsBack, rev: true };
    return null;
  }
  _zoneCurve(zone, tod, weekend) {
    if (this._curveTime !== tod || this._curveWeekend !== weekend) {
      this._curves.clear(); this._curveTime = tod; this._curveWeekend = weekend;
    }
    let curve = this._curves.get(zone);
    if (!curve) { curve = zoneCurve(zone, tod, weekend); this._curves.set(zone, curve); }
    return curve;
  }
  _pickDest(line, stopId, tod = 12, weekend = false) {
    const sq = this._seqFor(line, stopId); if (!sq) return null;
    const i = sq.seq.indexOf(stopId);
    const n = sq.seq.length;
    const maxK = line.loop ? n - 1 : n - 1 - i;
    if (maxK <= 0) return null;
    const w = this._destWeights;
    let tot = 0;
    for (let k = 1; k <= maxK; k++) {
      const z = this.city.stops[sq.seq[(i + k) % n]].zone;
      const v = (this._zoneCurve(z, tod, weekend).attract + 0.05) * (k <= 2 ? 0.6 : 1);
      w[k] = v; tot += v;
    }
    let r = rnd() * tot;
    for (let k = 1; k <= maxK; k++) if ((r -= w[k]) <= 0) return { dest: sq.seq[(i + k) % n], rev: sq.rev };
    return { dest: sq.seq[(i + maxK) % n], rev: sq.rev };
  }
  /** 站点是否为该线路该方向的终点（终点无人上车） */
  _isTerminal(line, stopId, rev) {
    if (line.loop) return false;
    const seq = rev ? line.stopsBack : line.stops;
    return !!seq?.length && seq[seq.length - 1] === stopId;
  }

  _newPax(stopId, tod, weekend, near = true) {
    const st = this.city.stops[stopId];
    // 只过滤新产生的乘客；不重置已有候车人、已选方向、试点分流或玩家的候车选择。
    const demand = this._demandLines[stopId].filter(id => lineInService(this.city.lines[id], tod));
    if (!demand.length) return null;
    // 目标线路集合：先选主线路，再以一定概率加入同方向可达同一目的站的其他线路
    const li = demand[Math.floor(rnd() * demand.length)];
    const line = this.city.lines[li];
    const d = this._pickDest(line, stopId, tod, weekend); if (!d) return null;
    const lines = new Set([li]);
    for (const l2 of demand) if (l2 !== li && rnd() < 0.5) {
      const L2 = this.city.lines[l2], sq = this._seqFor(L2, stopId);
      if (sq && sq.seq.indexOf(d.dest) > sq.seq.indexOf(stopId)) lines.add(l2);
    }
    const p = new PlatformPassenger({ id: 'x' + (this._nid++), stop: stopId, lines, dest: d.dest, wait: 0,
      patience: 300 + rnd() * 900, missed: 0, seed: Math.floor(rnd() * 1e6), umb: rnd() < 0.85,
      x: st.x, y: this._stopY[stopId], z: st.z, h: st.h, slot: 0, phase: rnd() * 6, state: 'wait', bellDone: false });
    this.stats.spawned++;
    return p;
  }

  // ---------- 保留一份原始需求的过街选站 ----------
  setWalkingTraffic(traffic) { this._walkingTraffic = traffic; }

  _enqueueDemand(p, tod) {
    const traffic = this._walkingTraffic;
    const choice = traffic && this.access.choose(p.stop, p.dest, tod, {
      eligible: p.lines, timeScale: this.settings.timeScale || 4, fixed: this.settings.timeMode === 'fixed',
      getGeo: (l, rev) => traffic.geoCache?.get(l.id * 2 + Number(rev)),
    });
    // 只对具备步行条件、且目标站有余量的需求换边。没有新的一份乘客，也不把在路上的人算作候车。
    if (choice && (!choice.access ||
        this.waiting[choice.bus.fromStopId].length + this._incoming[choice.bus.fromStopId] < this.maxPerStop)) {
      const { access, bus, egress } = choice;
      p.originStop = p.stop; p.goalStop = p.dest;
      p.dest = bus.toStopId; p.lines = new Set([bus.lineId]); p.direction = bus.rev;
      p.egress = egress;
      this._emit({ type: 'paxChoice', paxId: p.id, from: p.originStop, to: p.goalStop,
        board: bus.fromStopId, alight: p.dest, lineId: bus.lineId, rev: bus.rev,
        walk: (access?.dist || 0) + (egress?.dist || 0), expectedSeconds: choice.time });
      if (access) {
        this._incoming[access.to]++;
        this._startAccess(p, access, false);
        return;
      }
    }
    this._queueAtPlatform(p);
  }
  _queueAtPlatform(p) {
    const layout = this._zones[p.stop];
    if (layout?.split) {
      const lineId = p.lines.values().next().value;
      const zone = layout.byLine.get(lineId);
      // 先完成换边选站，再在到达的一侧落位。优先线路决定候车区；只能搭乘
      // 这个站牌下同样能到原目的地的备选车，不追着另一候车区的车辆横穿。
      if (zone) {
        p.zoneIndex = zone.index;
        for (const id of p.lines) if (layout.byLine.get(id) !== zone || layout.drop.has(id)) p.lines.delete(id);
      }
    }
    this.waiting[p.stop].push(p);
  }
  _startAccess(p, route, leaving) {
    p.state = leaving ? 'egress' : 'access';
    // 下车从真实车门位置走回站台，进站始于原站台。
    this.accessWalkers.push({ p, route, leaving, next: leaving ? 0 : 1, crossing: null });
  }
  _tickAccess(dt) {
    for (let i = this.accessWalkers.length - 1; i >= 0; i--) {
      const w = this.accessWalkers[i], { route, p, leaving } = w;
      if (w.next === route.crossIndex + 1) {
        // 与社会行人共用灯相、来车检测和斑马线占用；没过完街时不转入候车队列。
        const traffic = this._walkingTraffic;
        if (!traffic) continue;
        if (!w.crossing) w.crossing = traffic.passengerAtCrosswalk(p, route, ACCESS_SPEED);
        const ped = w.crossing;
        traffic.stepPassengerCrosswalk(ped, dt);
        p.x = ped.x; p.z = ped.z; p.h = ped.h; p.moving = ped.v > .05;
        p.y = Math.abs(ped.off || 0) < route.cw.len / 2 && ped.mode === 'cross' ? 0 : .15;
        if (ped.mode !== 'walk') continue;
        w.crossing = null;
      } else if (!walkToward(p, route.points[w.next], ACCESS_SPEED, dt)) continue;
      if (++w.next < route.points.length) continue;
      this.accessWalkers[i] = this.accessWalkers.at(-1); this.accessWalkers.pop();
      if (leaving) {
        p.state = 'arrived';
        this._emit({ type: 'paxDestination', paxId: p.id, stopId: route.to });
      } else {
        this._incoming[route.to]--;
        p.stop = route.to; p.state = 'wait'; p.h = this.city.stops[p.stop].h;
        this._queueAtPlatform(p);
        this._emit({ type: 'paxPlatform', paxId: p.id, stopId: p.stop });
      }
    }
  }

  // ---------- 接口 ----------
  waitingAt(stopId, lineId) {
    const a = this.waiting[stopId]; if (!a) return 0;
    let n = 0; for (const p of a) if (p.state === 'wait' && (lineId == null || p.lines.has(lineId))) n++;
    if (this.playerWaitsFor(stopId, lineId)) n++;
    return n;
  }
  _bs(bus) {
    let s = this.buses.get(bus.id);
    if (!s) { s = { stop: null, lastStop: null, doors: false, openDoors: [], alightQ: [], approaching: new Set(), entering: null, exiting: [], exitAfter: [], tF: 0, bellFor: null }; this.buses.set(bus.id, s); }
    return s;
  }
  _lineOf(bus) { return this.city.lines[bus.lineId]; }
  /** 下一站：驾驶模式读取显式目标，AI 读取实时站序，其余按线路方向推算。*/
  nextStopOf(bus) {
    if (bus.nextStopId != null) return bus.nextStopId;
    // 跳站不会更新 lastStop，AI 的实际行驶站序才是下车铃的目标。
    if (bus.ai && bus.geo?.stopAt) return upcomingBusSlot(bus)?.stopId ?? null;
    const line = this._lineOf(bus); if (!line) return null;
    const seq = bus.rev ? line.stopsBack : line.stops;
    const s = this._bs(bus);
    if (s.lastStop == null) {
      return seq[0];
    }
    const i = seq.indexOf(s.lastStop);
    if (i < 0) return seq[0];
    if (i + 1 < seq.length) return seq[i + 1];
    return line.loop ? seq[0] : null;
  }
  onboardStats(bus, stopId = this.nextStopOf(bus)) {
    const s = this._bs(bus);
    let off = false; for (const p of bus.passengers) if (p.dest === stopId) { off = true; break; }
    return { count: bus.passengers.length, wantStop: off || s.bellFor === stopId || (this.player.bus === bus && this.player.bellFor === stopId), capacity: bus.capacity, load: bus.passengers.length / Math.max(1, bus.capacity) };
  }
  /** 玩家和 AI 共用：满员且本站无人下车/按铃时，可以越过候车者。 */
  shouldStopAt(stopId, bus, lineId = bus.lineId) {
    return shouldStopAtStop({ waiting: this.waitingAt(stopId, lineId), ...this.onboardStats(bus, stopId) });
  }
  emptyStopDemandUncertain(stopId,bus) {
    return bus.passengers.length<bus.capacity && (this._incoming?.[stopId]||0)>0;
  }
  beginDepotBoarding(bus, origin, platform) {
    const s=this._bs(bus); this.busDoors(bus,false);
    Object.assign(s,{bus,stop:null,lineId:bus.lineId,alightQ:[],exitAfter:[],
      terminal:false,layover:false,depotQueue:[]});
    const seq=bus.rev?bus.line?.stopsBack:bus.line?.stops;
    if (!seq || seq[0]!==origin) return;
    // Independent demand: don't move or consume passengers waiting at the
    // first public stop. A short queue is generated only for a live open bay.
    const count=Math.min(3,Math.round((this.settings.passengerRate??1)*2));
    for(let i=0;i<count;i++){
      const r=2.55+i*.58, z=3.8-i*.66;
      const f=Math.sin(platform.h), c=Math.cos(platform.h);
      s.depotQueue.push({id:'yd'+this._nid++,stop:origin,dest:seq[1+Math.floor(rnd()*(seq.length-1))],
        lines:new Set([bus.lineId]),direction:!!bus.rev,state:'wait',
        x:platform.x+f*z-c*r,z:platform.z+c*z+f*r,y:platform.y,
        h:platform.h+Math.PI/2,phase:0,seed:rnd(),umb:false});
    }
  }
  depotBoardingBusy(bus) {
    const s=this.buses.get(bus.id);
    return !!(s?.depotQueue?.length && bus.passengers.length < bus.capacity);
  }
  endDepotBoarding(bus) {
    const s=this._bs(bus);
    this.busDoors(bus,false);
    if(s.depotQueue) for(const p of s.depotQueue) this.walkers.push({...p,h:bus.depotBoarding?.site?.h+Math.PI/2||0,v:.85,t:2});
    s.depotQueue=null;
  }
  busArrive(bus, stopId, lineId = bus.lineId) {
    const s = this._bs(bus); s.bus = bus;
    this.busDoors(bus, false);
    s.stop = stopId; s.lineId = lineId; s.alightQ = []; s.exitAfter = []; s.terminal = false; s.layover = false;
    if (bus.rev == null) { const L = this._lineOf(bus); if (L) { const sq = this._seqFor(L, stopId); if (sq) bus.rev = sq.rev; } }
    // 赶车：附近一些乘客跑过来（加入候车并标??running?
    const line = this._lineOf(bus);
    const st = this.city.stops[stopId];
    const rate = this.settings.passengerRate ?? 1;
    if (rate > 0 && line && !line.pilotExpress && !this._isTerminal(line, stopId, bus.rev) && rnd() < 0.5 * rate) {
      const n = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const p = this._newPax(stopId, this._tod, this._weekend);
        if (!p) continue;
        p.lines = new Set([lineId]);
        const sq = this._seqFor(line, stopId);
        if (!sq || sq.seq.indexOf(p.dest) <= sq.seq.indexOf(stopId)) { const d = this._pickDest(line, stopId, this._tod, this._weekend); if (!d) continue; p.dest = d.dest; }
        // 沿本站同侧人行道赶车，禁止旧版从道路另一侧或楼中斜穿过来。
        const zone = this._zones[stopId].byLine.get(lineId), edge = this.city.edges?.[st.edge];
        const ahead = rnd() > .5, room = ahead && edge && this.city.usableLength ? this.city.usableLength(edge) - st.s : st.s;
        const t = (ahead ? 1 : -1) * Math.min(st.brt ? 12 : 18 + rnd() * 16, Math.max(3, (room || 20) - 2));
        const fx = Math.sin(st.h), fz = Math.cos(st.h);
        p.x = st.x + fx * t + fz * .38; p.z = st.z + fz * t - fx * .38; p.state = 'run';
        p.runGoal = { x: st.x + fx * (zone?.along || 0), z: st.z + fz * (zone?.along || 0) };
        p.runFor = bus.id;
        this._queueAtPlatform(p);
      }
    }
    this._emit({ type: 'busArrive', busId: bus.id, stopId, waiting: this.waitingAt(stopId, lineId) });
  }
  busDoors(bus, open) {
    const s = this._bs(bus), prev = s.openDoors;
    s.openDoors = Array.from({ length: doorCount(bus) }, (_, i) => Array.isArray(open) ? !!open[i] : !!open);
    const hadDoors = s.doors;
    s.doors = s.openDoors.some(Boolean);
    if (s.openDoors[0] && !prev[0]) {
      // 只开后门下客再开前门时，从前门开启起给候车者完整的上车时间。
      s.actT = this.time; s.tF = 0.48;
    }
    if (s.doors && !hadDoors) {
      const terminal = this._terminal(bus, s);
      if (terminal) s.terminal = true;
      s.alightQ = bus.passengers.filter(p => !p.player && (terminal || s.stop != null && p.dest === s.stop));
    }
    for (let i = 0; i < s.openDoors.length; i++) {
      if (!prev[i] && s.openDoors[i]) s.exitAfter[i] = this.time + (i === 0 ? 0.5 : 0.4);
      if (!s.openDoors[i]) s.exiting[i] = null; // 未跨过门槛的人仍在车上、仍在待下队列。
    }
    if (!s.openDoors[0]) {
      this._releaseBoarders(s);
      this.cancelPlayerBoard(bus);
    }
  }
  _releaseBoarders(s) {
    for (const p of s.approaching) this._releaseBoarder(s, p);
    if (s.entering) this._releaseBoarder(s, s.entering);
  }
  _releaseBoarder(s, p) {
    s.approaching.delete(p);
    if (s.entering === p) {
      s.entering = null;
      p.state = 'return'; p.returnTo = p.entryFrom;
    } else p.state = 'wait';
    p.entryFrom = null; p.target = null; p.run = false;
  }
  _terminal(bus, s) {
    const L = this._lineOf(bus);
    return s.terminal || (s.stop != null && L && this._isTerminal(L, s.stop, bus.rev));
  }
  /** 漏停和过早关门走同一条补救路径：本应下车的人改在下一站下，重新按铃。 */
  missedAlighters(bus, stopId, nextId) {
    const s = this._bs(bus);
    if (s.bellFor === stopId) s.bellFor = null;
    if (s._bellNs === stopId) s._bellNs = null;
    if (nextId == null) return;
    for (const p of bus.passengers) if (!p.player && p.dest === stopId) {
      p.dest = nextId; p.bellDone = false; p.overshot = true;
    }
  }
  busDepart(bus) {
    const s = this._bs(bus);
    const stopId = s.stop;
    this.busDoors(bus, false);
    if (stopId != null) {
      // 不把正在赶另一辆车的人算作本车错过；没跨过门的人仍在站上。
      for (const p of this.waiting[stopId]) if (p.lines.has(bus.lineId) && (p.state === 'wait' || (p.state === 'run' && p.runFor === bus.id))) {
        p.missed++; this.stats.missed++;
        if (p.state === 'run') { p.state = 'wait'; p.run = false; p.runFor = null; }
        if (p.lines.size === 1 && (p.missed >= 2 || rnd() < 0.15)) this._leave(p, stopId, 'missed');
        else p.patience *= 0.8;
      }
      const L = this._lineOf(bus), seq = bus.rev ? L?.stopsBack : L?.stops;
      const i = seq?.indexOf(stopId) ?? -1;
      this.missedAlighters(bus, stopId, i >= 0 ? (seq[i + 1] ?? (L.loop ? seq[0] : null)) : null);
      s.lastStop = stopId;
    }
    const deferred=this.player.bus===bus&&!s.terminal&&this.player.bellFor!=null&&this.player.bellFor!==stopId
      ? this.player.bellFor : null;
    s.stop = null; s.alightQ = []; s.bellFor = deferred; s.terminal = false; s.layover = false;
    if (this.player.bus === bus) this.player.bellFor = deferred;
    if (this.player.hold === bus.id) this.player.hold = null;
    this._emit({ type: 'busDepart', busId: bus.id, stopId });
  }
  /** 未能在最后一站清客的兜底：场站内继续逐个下车，不直接清空。 */
  busTerminal(bus) {
    const s = this._bs(bus); s.bus = bus; s.layover = true;
    s.lastStop = null; s.bellFor = null;
    this.busTerminalAlight(bus);
    this.busDoors(bus, true);
    if (!s.alightQ.length) { this.busDoors(bus, false); s.layover = false; }
  }
  /** 终点站：所有打开的车门逐一完成下客。门状态由 busDoors 管理。 */
  busTerminalAlight(bus) {
    const s = this._bs(bus);
    if (s.terminal) return;
    s.terminal = true;
    s.alightQ = bus.passengers.filter(p => !p.player);
    this._releaseBoarders(s);
    this.cancelPlayerBoard(bus);
  }
  hasOpenDoors(bus) { return this._bs(bus).doors; }
  needsFrontDoor(bus) {
    const s = this._bs(bus);
    if (s.stop == null || s.openDoors[0] || this._terminal(bus, s) || this._boardRoom(s) <= 0) return false;
    return this.waiting[s.stop].some(p => this._canApproach(p, s) || (p.state === 'return' && p.lines.has(s.lineId)));
  }
  /** 上下客是否全部完成（AI 公交据此关门）。 */
  busDwellDone(bus) {
    const s = this._bs(bus);
    if (!s.doors || s.alightQ.length) return false;
    const P = this.player;
    if(P.boarding===bus||P.alighting?.bus===bus||s.entering||s.exiting?.some(Boolean))return false;
    if(bus.ai&&bus.dwell>=(this.settings?.maxDwell??30))return true;
    if (P.hold === bus.id) return false;
    if (P.bus === bus && P.bellFor != null && P.bellFor === s.stop) return false;
    if (this._terminal(bus, s) || bus.passengers.length >= bus.capacity) return true;
    if (s.entering || s.approaching.size) return false;
    if (!s.openDoors[0]) return !this.needsFrontDoor(bus);
    if (this.time - (s.actT ?? 0) > 7) return true;
    return !(this.waiting[s.stop] || []).some(p => this._canApproach(p, s));
  }
  /** 开始本站上下客；实际完成数量通过 update 的 board/alight 事件报告。 */
  boardAt(stop, bus) {
    const stopId = typeof stop === 'object' ? stop.id : stop;
    if (this._bs(bus).stop !== stopId) this.busArrive(bus, stopId);
    if (this._terminal(bus, this._bs(bus))) this.busTerminalAlight(bus);
    this.busDoors(bus, true);
    return { boarded: 0, alighted: 0 };
  }
  _onboard(bus, p) {
    p.state = 'onboard'; p.bus = bus.id; p.bellDone = false;
    const L = this._lineOf(bus);
    // 换乘线路后目的站需在本线路本方向上
    if (L) { const sq = this._seqFor(L, p.stop); if (!sq || !sq.seq.includes(p.dest)) { const d = this._pickDest(L, p.stop, this._tod, this._weekend); if (d) p.dest = d.dest; } }
    bus.passengers.push(p);
  }
  _leave(p, stopId, why) {
    p.state = 'leave'; p.leaveT = 8;
    p.vx = (rnd() - 0.5) * 2; p.vz = (rnd() - 0.5) * 2;
    if (why === 'impatient') this.stats.leftAngry++;
    this._emit({ type: 'paxLeave', stopId, reason: why });
  }
  _canApproach(p, s) {
    return s.bus.state !== 'closing' && (p.direction == null || !!s.bus.rev === p.direction) && p.lines.has(s.lineId ?? s.bus.lineId) && (p.state === 'wait' || p.state === 'run' && p.runFor === s.bus.id);
  }
  _boardRoom(s) {
    return s.bus.capacity - s.bus.passengers.length - (this.player.boarding === s.bus ? 1 : 0);
  }
  _tickBoard(s, q, dt) {
    const bus = s.bus;
    if (!s.openDoors[0] || this._terminal(bus, s)) return;
    if (this._boardRoom(s) <= 0) { this._releaseBoarders(s); return; }
    const path = doorPath(bus, 0);
    const p = s.entering;
    if (p) {
      const arrived = walkToward(p, p.entryStep ? path.inside : path.threshold, DOOR_STEP, dt);
      if (!arrived) return;
      if (!p.entryStep) { p.entryStep = 1; return; }
      s.entering = null; p.target = null; p.entryFrom = null;
      q.splice(q.indexOf(p), 1); this._onboard(bus, p);
      this.stats.boarded++; s.actT = this.time;
      s.tF = 0.32 + rnd() * 0.24;
      this._emit({ type: 'board', busId: bus.id, stopId: s.stop, count: bus.passengers.length });
      if (this._boardRoom(s) <= 0) this._releaseBoarders(s);
      return;
    }
    if(bus.ai&&(bus.state==='closing'||bus.dwell>=(this.settings?.maxDwell??30)))return;
    s.tF -= dt;
    const alighting = this.player.alighting;
    if (s.tF > 0 || this.player.boarding === bus || alighting?.bus === bus && alighting.door === 0 || s.exiting[0] || s.alightQ.length && !s.openDoors.slice(1).some(Boolean)) return;
    // 谁确实到了自己的门口谁先上；不能从另一个泊位拿人。
    for (const next of s.approaching) {
      if (Math.hypot(next.x - path.approach.x, next.z - path.approach.z) > 0.04) continue;
      s.approaching.delete(next); s.entering = next;
      next.state = 'enter'; next.run = false; next.entryStep = 0;
      next.entryFrom = { x: next.x, y: next.y, z: next.z };
      break;
    }
  }
  _assignBoarders(q, active) {
    // 同站开放的各泊位一次选定，按实际步行距离，不依赖公交注册顺序。
    const choices = [];
    for (const s of active) {
      if(s.bus.ai&&(s.bus.state==='closing'||s.bus.dwell>=(this.settings?.maxDwell??30)))continue;
      if (!s.openDoors[0] || this._terminal(s.bus, s) || this.time - (s.actT ?? 0) > 7) continue;
      const room = Math.min(APPROACH_LIMIT, this._boardRoom(s)) - s.approaching.size - (s.entering ? 1 : 0);
      if (room > 0) choices.push({ s, room, door: doorPath(s.bus, 0).approach });
    }
    if (!choices.length) return;
    for (const p of q) {
      let best = null, bd = Infinity;
      for (const c of choices) {
        if (c.room <= 0 || !this._canApproach(p, c.s)) continue;
        const d = Math.hypot(p.x - c.door.x, p.z - c.door.z);
        if (d < bd || d === bd && String(c.s.bus.id) < String(best.s.bus.id)) { best = c; bd = d; }
      }
      if (!best) continue;
      p.run = p.state === 'run'; p.state = 'board'; p.target = best.s.bus;
      best.s.approaching.add(p); best.room--;
    }
  }
  _tickAlight(s, dt) {
    const bus = s.bus, n = doorCount(bus);
    const open = s.openDoors.map((on, i) => on ? i : -1).filter(i => i >= 0);
    // 正常后门优先；仅开前门时仍可下车。终点所有已开的门并行清客。
    const preferred = open.find(i => i > 0) ?? open[0];
    const doors = this._terminal(bus, s) ? open : open.filter(i => i === preferred || s.exiting[i]);
    for (const i of doors) {
      if (i == null) continue;
      const path = doorPath(bus, i);
      let w = s.exiting[i];
      if (!w) {
        const alighting = this.player.alighting;
        if (this.time < (s.exitAfter[i] ?? 0) || alighting?.bus === bus && alighting.door === i || i === 0 && (s.entering || this.player.boarding === bus)) continue;
        const p = s.alightQ.find(p => !s.exiting.some(w => w?.p === p));
        if (!p) continue;
        w = s.exiting[i] = { ...path.inside, p, id: 'w' + (this._nid++), phase: 0, h: (bus.h ?? 0) - Math.PI / 2, step: 0, seed: p.seed, umb: p.umb ?? rnd() < 0.85 };
      }
      w.phase += dt * 5.0;
      const curb = this._stopY[this.city.stops[s.stop]?.id] ?? path.threshold.y;
      if (!walkToward(w, w.step ? { ...path.approach, y: curb } : path.threshold, DOOR_STEP, dt)) continue;
      if (!w.step) { w.step = 1; continue; }
      s.exiting[i] = null;
      s.alightQ.splice(s.alightQ.indexOf(w.p), 1);
      const ix = bus.passengers.indexOf(w.p);
      if (ix < 0) continue;
      const pax = w.p;
      bus.passengers.splice(ix, 1); pax.state = 'alighted'; pax.bus = null; w.p = null;
      w.h += (rnd() - 0.5) * 0.8;
      w.t = 6 + rnd() * 4; w.v = 1.2 + rnd() * 0.4;
      if (pax.egress && !pax.overshot && pax.egress.from === s.stop) {
        Object.assign(pax, { x: w.x, y: w.y, z: w.z, h: w.h, moving: true });
        this._startAccess(pax, pax.egress, true);
      } else this.walkers.push(w);
      this.stats.alighted++; s.actT = this.time;
      s.exitAfter[i] = this.time + (n > 1 ? 0.26 : 0.34) + rnd() * 0.16;
      this._emit({ type: 'alight', busId: bus.id, stopId: s.stop, count: bus.passengers.length });
    }
  }
  _emit(e) { if (this._onEvent) try { this._onEvent(e); } catch (err) { /* ignore */ } }

  // ---------- 主循??----------
  /** ctx = {timeOfDay, weather, weekend?, player:{x,z}, buses?:[bus...], onEvent} */
  update(dt, ctx = {}) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this._onEvent = ctx.onEvent || null;
    const tod = this._tod = ctx.timeOfDay ?? 12;
    const weekend = this._weekend = !!ctx.weekend;
    const rate = (this.settings.passengerRate ?? 1) * this.baseRate * (ctx.weather === 'rain' ? 1.15 : 1);
    const pl = ctx.player || { x: 0, z: 0 };
    const city = this.city;
    // 1) 到达（泊松近似：累加器）
    for (const st of city.stops) {
      const q = this.waiting[st.id];
      const lam = rate * this._zoneCurve(st.zone, tod, weekend).gen * Math.min(2, this._demandLines[st.id].length * 0.6 + 0.4);
      this._acc[st.id] += lam * dt;
      while (this._acc[st.id] >= 1) {
        this._acc[st.id] -= 1;
        if (q.length >= this.maxPerStop) continue;
        const p = this._newPax(st.id, tod, weekend); if (p) this._enqueueDemand(p, tod);
      }
    }
    this._tickAccess(dt);
    // 2) 按站点分配目标；已出发的乘客保持自己的车辆，不会被另一泊位抢走。
    const byStop = new Map(), approaches = new Map();
    for (const s of this.buses.values()) {
      if (!s.bus || s.stop == null || !s.doors) continue;
      let active = byStop.get(s.stop);
      if (!active) byStop.set(s.stop, active = []);
      active.push(s);
    }
    for (const [stop, active] of byStop) {
      this._assignBoarders(this.waiting[stop], active);
      for (const s of active) if (s.approaching.size) approaches.set(s.bus.id, doorPath(s.bus, 0).approach);
    }
    // 候车、沿实际位置走向指定车门、离站。
    for (const st of city.stops) {
      const q = this.waiting[st.id];
      const clock = this._clocks[st.id];
      const far = Math.abs(st.x - pl.x) > 450 || Math.abs(st.z - pl.z) > 450;
      if (clock.tick(this, st.id, q, far, dt) || !q.length) continue;
      clock.moves.length = 0;
      // 远离玩家且全在等待，仍然只结算耐心，不移动队列。
      if (far && q.every(p => p.state === 'wait')) {
        let pure = true;
        for (let i = q.length - 1; i >= 0; i--) {
          const p = q[i]; p.wait += dt;
          if (p.wait > p.patience) { this._leave(p, st.id, 'impatient'); pure = false; }
        }
        if (pure) clock.bind(q, true, false);
        continue;
      }
      let slot = 0, fixed = true, pure = true;
      const slots = this._queueSlots[st.id], layout = this._zones[st.id];
      if (slots) slots.fill(0);
      const fx = Math.sin(st.h), fz = Math.cos(st.h), rx = -fz, rz = fx;
      for (let i = q.length - 1; i >= 0; i--) {
        const p = q[i];
        if (p.state === 'wait') {
          p.wait += dt;
          if (p.wait > p.patience) { this._leave(p, st.id, 'impatient'); fixed = false; continue; }
          // 每个候车区独立排队。三个一排，保留前方安全线与座椅前的通行带。
          const zone = slots && (layout.zones[p.zoneIndex] || layout.byLine.get(p.lines.values().next().value));
          const rank = zone ? slots[zone.index]++ : slot++;
          const col = rank % 3, row = Math.floor(rank / 3);
          const along = (zone?.along || 0) + (row % 2 ? -1 : 1) * Math.ceil(row / 2) * .63;
          const side = col * .57 - (st.brt || layout.hub || slots ? .91 : 1.14);
          const tx = st.x + fx * along + rx * side, tz = st.z + fz * along + rz * side;
          const y = this._stopY[st.id] + (st.brt ? .20 : .08);
          if (p.x === tx && p.y === y && p.z === tz) p.moving = false;
          else {
            const goal = { x: tx, y, z: tz, p };
            walkToward(p, goal, 1.5, dt);
            if (p.moving || p.x !== tx || p.y !== y || p.z !== tz) clock.moves.push(goal);
          }
          if (!p.moving) p.h = st.h + Math.PI / 2; // 静止时面向道路。
        } else if (p.state === 'board') {
          fixed = false;
          const target = approaches.get(p.target.id);
          if (target) walkToward(p, target, p.run ? 3.6 : WALK_TO_DOOR, dt);
        } else if (p.state === 'run') {
          fixed = false;
          const s = this.buses.get(p.runFor);
          p.run = true;
          if (s?.stop !== st.id || walkToward(p, p.runGoal || st, 3.6, dt)) { p.state = 'wait'; p.run = false; p.runFor = null; }
        } else if (p.state === 'return') {
          fixed = false;
          if (walkToward(p, p.returnTo, DOOR_STEP, dt)) { p.state = 'wait'; p.returnTo = null; }
        } else if (p.state === 'leave') {
          tickLeaving(q, i, p, dt);
          if (p.leaveT > 0) pure = false;
        } else fixed = false;
      }
      if (fixed && q.length) clock.bind(q, pure, true);
      else clock.moves.length = 0;
    }
    // 3) 只有完成门槛内外的步行动画才增减车上人数。
    for (const s of this.buses.values()) {
      const bus = s.bus; if (!bus) continue;
      if (s.depotQueue && s.openDoors[0]) {
        this._assignBoarders(s.depotQueue,[s]);
        const to=doorPath(bus,0).approach;
        for (const p of s.approaching) walkToward(p,to,WALK_TO_DOOR,dt);
        this._tickBoard(s,s.depotQueue,dt);
        continue;
      }
      if (!s.doors || s.stop == null && !s.layover) { this._bellTick(bus, s, dt); continue; }
      if (bus.state === 'closing' || s.layover && bus.state && bus.state !== 'layover') {
        this.busDoors(bus, false); s.layover = false;
        continue;
      }
      if (s.alightQ.length) this._tickAlight(s, dt);
      if (s.layover) {
        if (!s.alightQ.length) {
          this.busDoors(bus, false); s.layover = false;
        }
      } else this._tickBoard(s, this.waiting[s.stop], dt);
    }
    // 4) 下车行人散去
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i]; w.t -= dt;
      w.x += Math.sin(w.h) * w.v * dt; w.z += Math.cos(w.h) * w.v * dt; w.phase += w.v * dt * 3.2;
      if (w.t < 3) w.h += dt * 0.3;
      if (w.t <= 0) { this.walkers[i] = this.walkers[this.walkers.length - 1]; this.walkers.pop(); }
    }
    // 5) LOD 渲染
    if (this.scene) {
      const rain = ctx.weather === 'rain';
      const L = this.lod; L.begin();
      for (const st of city.stops) {
        if (Math.abs(st.x - pl.x) > 260 || Math.abs(st.z - pl.z) > 260) continue;
        for (const p of this.waiting[st.id]) {
          if (p.state === 'wait') p.phase += p.moving ? dt * 3 : 0; else p.phase += dt * (p.run ? 9 : 4.5);
          L.add({ id: p.id, x: p.x, y: p.y, z: p.z, h: p.h, moving: !!p.moving, phase: p.phase, run: !!p.run, umbrella: rain && p.umb && p.state !== 'enter', seed: p.seed });
        }
      }
      const addWalker = (w, outside) => L.add({ id: w.id, x: w.x, y: w.y, z: w.z, h: w.h, moving: true, phase: w.phase, umbrella: outside && rain && w.umb, seed: w.seed });
      for (const s of this.buses.values()) for (const w of s.exiting) if (w) addWalker(w, false);
      for (const w of this.walkers) addWalker(w, true);
      for (const s of this.buses.values()) if (s.depotQueue) for (const p of s.depotQueue) {
        p.phase+=p.moving?dt*4.5:0;
        L.add({id:p.id,x:p.x,y:p.y,z:p.z,h:p.h,moving:!!p.moving,phase:p.phase,seed:p.seed});
      }
      for (const { p } of this.accessWalkers) {
        if (Math.abs(p.x - pl.x) > 260 || Math.abs(p.z - pl.z) > 260) continue;
        p.phase += p.moving ? dt * 4.5 : 0;
        L.add({ id: p.id, x: p.x, y: p.y, z: p.z, h: p.h, moving: p.moving, phase: p.phase, umbrella: rain && p.umb, seed: p.seed });
      }
      L.end(pl.x, pl.z);
    }
  }
  /** 行驶中：目的站为下一站的乘客在离开上一站后 3-15s 按铃 */
  _bellTick(bus, s, dt) {
    if (!bus.passengers.length) return;
    const ns = this.nextStopOf(bus); if (ns == null || s.bellFor === ns) return;
    if (s._bellT == null || s._bellNs !== ns) { s._bellNs = ns; s._bellT = 3 + rnd() * 12; }
    s._bellT -= dt;
    if (s._bellT > 0) return;
    if (bus.passengers.some(p => p.dest === ns)) {
      s.bellFor = ns;
      for (const p of bus.passengers) if (p.dest === ns) p.bellDone = true;
      const ev = { type: 'bell', busId: bus.id, stopId: ns, stopName: this.city.stops[ns]?.name, player: !bus.ai };
      this._emit(ev);
      if (bus.onBell) try { bus.onBell(ev); } catch (e) { /* ignore */ }
    }
  }
  /** 注册车辆（玩家公交需调用一次，AI 公交??busArrive 时自动注册）*/
  registerBus(bus) { this._bs(bus).bus = bus; }
  unregisterBus(bus) {
    if (!this.buses.has(bus.id)) return;
    if (this.buses.get(bus.id).depotQueue) this.endDepotBoarding(bus);
    else this.busDoors(bus, false);
    this.buses.delete(bus.id);
  }
  totalWaiting() { let n = 0; for (const q of this.waiting) n += q.length; return n; }
  dispose() { this.lod.dispose(); }
}

// The routed passenger view shares the same physical doorway coordinates and motion.
export {doorPath, walkToward};
