import {physicalPlatformSide} from './platform_state.js';
import { getCityFlow } from '../flow_system.js';
import { metroStopId, metroServiceId } from '../flow_network.js';
import { OUTSIDE_TRANSFER_PENALTY } from './paid_transfer.js';
// 地铁运营：时刻表/发车间隔、AI 列车（ATO + 移动闭塞跟驰 + 终点站站前折返 + 车辆段出入）、站台客流、玩家列车、查询接口、线网路径规划
// 纯 JS，无 three。时间单位 s；timeOfDay 为游戏时钟小时（0..24）。
import { inService, METRO_SERVICE } from './service.js';
import { getMetroLayout, PLAT } from './layout.js';
import { CONSIST, TrainDynamics, TrainDoors, trainSpec, metroCarPax } from './train.js';
import { speedProfile, atpSupervise, ATO, Interlocking, CBTC, limitAt, ATO_PARAM } from './signal.js';
import { ServiceATO, metroStyle, metroEfficiency } from './service_ato.js';
import { startMetroDepartureNotice, updateMetroPassengerInfo } from './passenger_info.js';
import { headwayAt, effectiveHeadways, METRO_MAX_TRAINS } from './headway.js';
export { headwayAt };   // 发车间隔的定义搬到了 headway.js（纯函数，设置页共用）；这里继续导出，老的 import 不用改

const MAIN = (dir) => (dir > 0 ? '+' : '-');
const KMH = 1 / 3.6;
const TL = CONSIST.length;

const HUB = { 高铁站: 1.8, 机场: 1.5, 国贸: 1.6, 鼓楼: 1.5, 市民中心: 1.3, 会展中心: 1.2, 万象城: 1.3, 东门: 1.2, 西门: 1.2, 理工大学: 1.2, 奥体中心: 1.1, 欢乐谷: 1.1 };
const MIN_TURN = 100;          // 终点站最短折返时间（清客 + 换端）
const DWELL = { min: 14, max: 28, base: 10, flow: 24 * 1.0 };   // 站停时间：基础 + 上下客（24 门 × 1 人/s/门）

let _tid = 1;
// Track geometry/profile and the offline, half-loaded reference run are
// deterministic for the immutable layout. Store one result per path, weakly
// owned by that path; every operating session receives its own arrays.
const referenceRuns=new WeakMap();
const copyRef=r=>({path:r.path,t:r.t.slice(),d:r.d.slice(),stopArr:r.stopArr.slice(),runTime:r.runTime});
class MetroTrain {
  constructor(ops, ln, opt) {
    this.id = _tid++; this.ops = ops; this.lineId = ln.id; this.ln = ln;
    this.isPlayer = !!opt.player; this.mode = opt.mode || 'ATO';
    this.dyn = new TrainDynamics(ln.spec); this.doors = new TrainDoors(); this.ato = null; this.atoStyle = null; this.atoEfficiency = opt.atoEfficiency;
    this.dir = opt.dir; this.path = opt.path; this.d = opt.d; this.aEnd = opt.aEnd ?? true;
    this.stopIdx = opt.stopIdx ?? 0; this.state = opt.state || 'run';
    this.depTime = opt.depTime ?? 0; this.tState = 0; this.dwellTarget = DWELL.min;
    this.stationId = null; this.doorSide = null; this.inWindow = false; this.stopErr = null;
    this.eb = false; this.ebReason = null; this.sbi = false; this.atp = null; this.ma = null; this.maReason = null;
    this.alightLeft = 0; this.boardLeft = 0; this.carLoad = new Float32Array(6);
    this.withdraw = false; this.terminal = null; this.acc = 0; this.ebT = 0;
    this.ctrl = { lever: 0, fastBrake: false, emergency: false, doorOpen: null, doorClose: false, mode: null, ack: false, atoStart: false, reverse: false, turnback: false };
    this.dmi = null; this.occ = [];
    this.backStart = null;
    this.pis = null; this.approachNoticeStop = null;
  }
  get express() { return !!this.path.meta.express; }
  get v() { return this.dyn.v; }
  get a() { return this.dyn.a; }
  get load() { return this.dyn.pax; }
  get displayLoad() {
    return this.flowExchange
      ? Math.max(0, Math.round(this.load + this.alightLeft - this.boardLeft))
      : this.load;
  }
  get seated() { return Math.min(this.load,this.dyn.spec.seats); }
  get standing() { return this.load-this.seated; }
  get loadRatio() { return this.dyn.pax / this.dyn.spec.capAW2; }
  get s() { return this.path.sAtPath(this.d); }
  get nextStop() { return this.path.stops[this.stopIdx] || null; }
  get trackElem() { return this.path.pieceAt(this.d).elem; }
  // 门状态（物理左右：相对 A 端朝向）
  get doorState() { const L = this.doors.side; return this.aEnd ? { left: L.left.state, right: L.right.state, kLeft: L.left.k, kRight: L.right.k } : { left: L.right.state, right: L.left.state, kLeft: L.right.k, kRight: L.left.k }; }
  summary() {
    const p = this.path.pointAt(this.d);
    return { id: this.id, line: this.lineId, express: this.express, dir: this.dir, s: p.s, x: p.x, y: p.y, z: p.z, v: this.v, a: this.a, state: this.state, stationId: this.stationId, nextStation: this.nextStop ? this.nextStop.stationId : null,
      doors: this.doorState, load: Math.round(this.load), seated:this.seated, standing:this.standing, capacity:this.dyn.spec.capAW3, loadRatio: +this.loadRatio.toFixed(2), carLoad: Array.from(this.carLoad, x => +x.toFixed(2)), isPlayer: this.isPlayer, mode: this.mode, track: p.elem, aEnd: this.aEnd, atoStyle: this.atoStyle, atoEfficiency: this.atoEfficiency, atoPhase: this.state !== 'run' ? 'hold' : this.mode === 'ATO' ? this.ato.phase : null };
  }
}

export class MetroOps {
  constructor(city, opts = {}) {
    this.city = city; this.layout = opts.layout || getMetroLayout(city);
    this.M = city.metro; this.time = 0; this.hour = opts.timeOfDay ?? 8;
    this.flow = opts.flow ?? getCityFlow(city, this.hour * 3600);
    this.flowNow = this.flow.now ?? this.hour * 3600;
    this.onEvent = opts.onEvent || null; this.events = []; this.maxTrains = opts.maxTrains || METRO_MAX_TRAINS;
    this._atoSlots = new Set(); this._nextSlot = 0;
    this._atoSeed = opts.atoSeed ?? (Math.random() * 0x100000000 >>> 0);
    this._atoPreset = opts.atoEfficiency;
    this._maDistances=new WeakMap();
    this.interlock = new Interlocking(); this.trains = []; this.frame = 0; this.focus = null; this.wet = false;
    this.lines = new Map();
    this.stats = { updateMs: 0, maxUpdateMs: 0, steps: 0 };
    for (const LL of this.layout.lines.values()) {
      const ln = { id: LL.id, LL, spec: trainSpec(LL.vmax * 3.6), trains: [], term: { A: { station: LL.first, nextSlot: 0, plat: { '+': null, '-': null } }, B: { station: LL.last, nextSlot: 0, plat: { '+': null, '-': null } } }, ref: {} };
      this.lines.set(LL.id, ln);
    }
    // 站台候车：waiting[sid][lineId][dir]
    this.waiting = {};
    for (const S of this.M.stations) {
      const w=this.waiting[S.id]={}; const stop=metroStopId(S.id);
      for (const lid of S.lines) {
        const byDir=w[lid]={};
        for (const dir of [1,-1]) {
          const local=metroServiceId(lid,dir,false), express=lid===10?metroServiceId(lid,dir,true):null;
          Object.defineProperty(byDir,dir,{enumerable:true,get:()=>this.flow.waiting(stop,local)+(express?this.flow.waiting(stop,express):0)});
        }
      }
    }
    for (const ln of this.lines.values()) for (const dir of [1, -1]) ln.ref[dir] = this._simulateRef(ln, dir);
    for (const ln of this.lines.values()) {
      ln.cycle = ln.ref[1].runTime + ln.ref[-1].runTime + 2 * (MIN_TURN + 60);
      if (ln.LL.fastStops?.size && opts.airportExpress !== false) {
        ln.fastRef = Object.fromEntries([1,-1].map(dir => [dir,this._simulateRef(ln,dir,true)]));
        ln.fastCycle = ln.fastRef[1].runTime + ln.fastRef[-1].runTime + 2 * (MIN_TURN + 60);
        for (const term of Object.values(ln.term)) { term.fastSlot = 0; term.localSlot = 0; }
      }
    }
    // 预生成全部运行路径变体与限速剖面（避免运行时卡顿）
    for (const ln of this.lines.values()) for (const dir of [1, -1]) for (const a of ['+', '-']) for (const b of ['+', '-']) {
      speedProfile(this.layout.tripPath(ln.id, dir, a, b), ln.LL);
      if (ln.LL.depotLink && dir > 0) speedProfile(this.layout.tripPath(ln.id, dir, a, b, { toDepot: true }), ln.LL);
    }
    if (this.layout) for (const ln of this.lines.values()) if (ln.LL.depotLink) speedProfile(this.layout.tripPath(ln.id, -1, '-', '-', { fromDepot: true }), ln.LL);
    this.flow.setPhysicalMetro(true);
    this._open = inService(this.hour);
    if (this._open && opts.trains !== false) this._initTrains();
    this.flow.closeWarmMetro?.();
  }
  // 有效发车间隔：总列车数受 maxTrains 限制时按比例放大间隔。算法在 headway.js，设置页用的是同一个函数
  headway(lineId, hour = this.hour) {
    const key = Math.floor(hour * 4);
    if (this._hwKey !== key) {
      this._hwKey = key;
      const cyc = new Map(); for (const ln of this.lines.values()) cyc.set(ln.id, ln.cycle + (ln.fastCycle||0));
      this._hw = effectiveHeadways(cyc, this.maxTrains, hour);
    }
    return this._hw.get(lineId);
  }
  /** 各线运行周期（秒），测试用 */
  cycles() { const o = {}; for (const ln of this.lines.values()) o[ln.id] = ln.cycle + (ln.fastCycle||0); return o; }
  need(ln) { return inService(this.hour) ? (Math.ceil(ln.cycle / this.headway(ln.id) - 0.05) + (ln.fastCycle ? Math.ceil(ln.fastCycle / this.headway(ln.id) - 0.05) : 0)) : 0; }
  emit(type, payload) { const e = { type, t: this.time, ...payload }; this.events.push(e); if (this.events.length > 200) this.events.shift(); if (this.onEvent) this.onEvent(type, e); }
  stationWeight(sid) { const S = this.M.stations[sid]; return (S.railWeight || HUB[S.name] || 1) * (S.lines.length > 1 ? 1.6 : 1); }

  // ---------------- 参考运行（单列 ATO，无干扰）：运行时分、站间时分，用于时刻表/ETA/路径规划 ----------------
  _simulateRef(ln, dir, express = false) {
    const path = this.layout.tripPath(ln.id, dir, MAIN(dir), MAIN(dir), {express});
    const prof=speedProfile(path,ln.LL),dt=.25;
    const cacheable=this._env===MetroOps.prototype._env&&this._grade===MetroOps.prototype._grade;
    const key=cacheable?JSON.stringify([ln.spec,CBTC,ATO_PARAM,this.wet]):null;
    const previous=cacheable?referenceRuns.get(path):null;
    if(previous?.prof===prof&&previous.key===key){
      // The original reference train consumes one ID although not registered.
      // Retain that exact numbering, including deterministic far-train update phases.
      _tid++;
      return copyRef(previous.result);
    }
    const t = new MetroTrain(this, ln, { dir, path, d: path.stops[0].d, state: 'run', stopIdx: 1, mode: 'ATO' });
    t.ato = new ATO();  // 基准运行用于排图，不消耗实车档位
    t.dyn.setPax(ln.spec.capAW2 * 0.5);
    const refProbe={};
    const T = [0], D = [t.d], arr = [0];
    let time = 0, dwell = 0;
    for (let it = 0; it < 4 * 3 * 3600 && t.stopIdx < path.stops.length; it++) {
      const st = path.stops[t.stopIdx];
      if (dwell > 0) { dwell -= dt; if (dwell <= 0) t.stopIdx++; }
      else {
        const mid = typeof path.dynamicsAt==='function' ? path.dynamicsAt(t.d-TL/2,refProbe,true) : path.pointAt(t.d-TL/2), grade=this._grade(t);
        const atp = atpSupervise({ d: t.d, v: t.v, grade: mid.grade, mode: 'ATO', ma: path.length - 3, doorsLocked: true, nextStop: st, prof });
        const cmd = t.ato.control({ d: t.d, v: t.v, prof, atp, stopD: st.d, maD: null, dyn: t.dyn, grade });
        t.d += t.dyn.step(dt, cmd, this._env(t, grade, mid));
        if (Math.abs(t.v) < 0.01 && Math.abs(t.d - st.d) < 0.5) { arr.push(time); dwell = st.terminal ? 0.001 : 16; }
      }
      time += dt;
      if (it % 4 === 0) { T.push(time); D.push(t.d); }
    }
    const result={path,t:Float64Array.from(T),d:Float64Array.from(D),stopArr:arr,runTime:time};
    if(cacheable)referenceRuns.set(path,{prof,key,result:copyRef(result)});
    return result;
  }
  // 参考时刻：路径距离 d → 参考时间（单调）
  refTime(ln, dir, d, express=false) { const R = (express ? ln.fastRef : ln.ref)[dir]; let lo = 0, hi = R.d.length - 1; if (d <= R.d[0]) return 0; if (d >= R.d[hi]) return R.t[hi]; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R.d[m] <= d) lo = m; else hi = m; } return R.t[lo] + (R.t[hi] - R.t[lo]) * (d - R.d[lo]) / (R.d[hi] - R.d[lo] || 1); }
  _grade(t) { return (t.path.yAt(t.d) - t.path.yAt(t.d - TL)) / TL; }
  _env(t, grade = this._grade(t), p = t.path.dynamicsAt(t.d - TL / 2, this._envProbe ||= {})) {
    return { grade, radius: Math.abs(p.curvature) > 1e-6 ? 1 / Math.abs(p.curvature) : Infinity, tunnel: p.y < -5, wet: this.wet && p.y > 0 };
  }

  // ---------------- 初始布车：按发车间隔沿运行周期均匀分布 ----------------
  _initTrains() {
    const elapsed = (this.hour - METRO_SERVICE.first) * 3600;
    for (const ln of this.lines.values()) {
      if (ln.fastRef) { this._initAirport(ln, elapsed); continue; }
      const N = this.need(ln);
      const T1 = ln.ref[1].runTime, T2 = ln.ref[-1].runTime, Lb = (ln.cycle - T1 - T2) / 2;
      for (let k = 0; k < N; k++) {
        let tau = (k + 0.5) * ln.cycle / N;
        const seg = tau < T1 ? [1, tau] : tau < T1 + Lb ? ['B', tau - T1] : tau < T1 + Lb + T2 ? [-1, tau - T1 - Lb] : ['A', tau - T1 - Lb - T2];
        if (typeof seg[0] === 'number') {
          if (seg[1] > elapsed) continue;   // 清晨不预置首班车以前就该发出的车
          const dir = seg[0], R = ln.ref[dir];
          let i = 0; while (i < R.t.length - 1 && R.t[i + 1] < seg[1]) i++;
          const d = R.d[i], path = this.layout.tripPath(ln.id, dir, MAIN(dir), MAIN(dir));
          let si = path.stops.findIndex(s => s.d > d + 0.6); if (si < 0) si = path.stops.length - 1;
          const t = new MetroTrain(this, ln, { dir, path, d, stopIdx: si, state: 'run' });
          const R2 = ln.ref[dir]; const v = i + 1 < R2.d.length ? (R2.d[i + 1] - R2.d[i]) / (R2.t[i + 1] - R2.t[i] || 1) : 0;
          t.dyn.v = Math.min(v, limitAt(speedProfile(path, ln.LL), d));

          // 停在站上的列车：转为站停
          const prev = path.stops[si - 1];
          if (prev && Math.abs(prev.d - d) < 1 && t.v < 0.5) { t.d = prev.d; t.dyn.v = 0; t.stopIdx = si - 1; this._arrive(t, prev, true); }
          // 修复轮 2（S15）：初始位置已经在终到进路区里的列车，先把它要进的站台占上。
          // 否则后面会在同一个站台上再生成一列待发车：进站车拿着渡线区的进路却进不了站，待发车等渡线区出不去，两车顶死，
          // 后面的车全堵在终点站外。1 号线配 15 列（早高峰、列车上限 72）时正好撞上；上限 50 时配 10 列，恰好错开，所以以前没暴露。
          const za = path.zones.find(z => this._isArrivalZone(t, z));
          if (za && d > za.dIn - 1) { const term = ln.term[dir > 0 ? 'B' : 'A'], X = path.meta.arrTrack; if (!term.plat[X]) term.plat[X] = t; }
          this._addTrain(t);
        } else {
          // 待发车优先放在到达侧站台（发车时过渡线）；那个站台已被占（见上：正在进站的车）就放另一侧站台直接发车，
          // 不然这条线会一直少一列车——高峰时终点站永远“有车将到”，调度补不进来，每个周期出现一次双倍间隔
          const E = seg[0], dir = E === 'A' ? 1 : -1, term = ln.term[E];
          const X = !term.plat[MAIN(-dir)] ? MAIN(-dir) : !term.plat[MAIN(dir)] ? MAIN(dir) : null;
          if (!X) continue;
          const t = this._spawnAtTerminal(ln, E, X, this.time + Math.max(20, Lb - seg[1]));
          if (!t) continue;
        }
      }
      for (const E of ['A', 'B']) ln.term[E].nextSlot = this.time;
    }
    if (elapsed < 60) this._firstTrains();
    // 初始位于联锁区内的列车直接授予进路
    for (const t of this.trains) { t.occ = t.path.occupancy(t.d - TL, t.d); for (const z of t.path.zones) if (t.d > z.dIn - 1 && t.d - TL < z.dOut) this.interlock.request(z.id, t, z.move, true); }
  }
  _initAirport(ln, elapsed) {
    const h=this.headway(ln.id), phase=h*.50;
    // Seed only safe in-route locations. Near turnouts/terminals use normal dispatch,
    // never an initial lock override; protect head and tail even on shared portions.
    for (const dir of [1,-1]) {
      for (const express of [false,true]) {
        const R=(express ? ln.fastRef : ln.ref)[dir];
        for (let age=(express ? h-phase : 0)+h*.23; age<Math.min(elapsed,R.runTime-70); age+=h) {
          let i=0; while (i+1<R.t.length && R.t[i+1]<age) i++;
          const d=R.d[i], P=R.path, occ=P.occupancy(d-TL-80,d+80);
          if (d<P.stops[0].d+250 || P.zones.some(z=>d+120>z.dIn && d-TL-100<z.dOut)) continue;
          if (ln.trains.some(t=>t.occ.some(a=>occ.some(b=>a.elem===b.elem && a.sMin<b.sMax && b.sMin<a.sMax)))) continue;
          let si=P.stops.findIndex(q=>q.d>d+.65); if(si<1) continue;
          const t=new MetroTrain(this,ln,{dir,path:P,d,stopIdx:si,state:'run'});
          t.dyn.v=Math.min(limitAt(speedProfile(P,ln.LL),d),(R.d[i+1]-d)/(R.t[i+1]-R.t[i]||1));
          if(Math.abs(P.stops[si-1].d-d)<1 && t.v<.5) {t.stopIdx=si-1;this._arrive(t,P.stops[si-1],true);}
          this._addTrain(t);
        }
      }
    }
    for (const term of Object.values(ln.term)) {term.localSlot=this.time+30;term.fastSlot=this.time+30+phase;}
  }
  _addTrain(t) {
    // 运营上限小于 1000。跨时段增补车组时避开仍在途的档位，换站换端不重置风格。
    let slot;
    do { slot = this._nextSlot; this._nextSlot = (slot + 1) % 1000; }
    while (this._atoSlots.has(slot) && this._atoSlots.size < 1000);
    t._atoSlot = slot; this._atoSlots.add(slot);
    const preset = Number(t.atoEfficiency ?? this._atoPreset);
    t.atoEfficiency = Number.isInteger(preset) && preset >= 1 && preset <= 5
      ? preset : metroEfficiency(slot, this._atoSeed);
    t.atoStyle = metroStyle(slot); t.ato = new ServiceATO(t.atoStyle, t.atoEfficiency);
    // 空车也是运力。不要等到首次开门才把它显示在车辆满载率分母里。
    const vehicle={vehicle:'train:'+t.id,mode:'metro',line:t.lineId,dir:t.dir,service:metroServiceId(t.lineId,t.dir,t.express),
      capacity:t.dyn.spec.capAW3,seats:t.dyn.spec.seats,now:this.flowNow};
    const next=t.path.stops[t.stopIdx],service=this.flow.net?.serviceById.get(vehicle.service);
    const index=next?service?.stops.indexOf(metroStopId(next.stationId)):-1;
    const historical=index>=0 && !(next.origin&&t.state!=='run') && this.flow.adoptWarmMetro?.(vehicle,index-1,t.state==='run'?-100:index);
    const manifest=historical||this.flow.claimVehicle(vehicle);
    if(historical){t.dyn.pax=manifest.onboard;this._carLoads(t);if(t.state!=='run'&&next.terminal)t.alightLeft=t.load;}
    this.trains.push(t); t.ln.trains.push(t); t.prof = speedProfile(t.path, t.ln.LL);
    t.occ = t.path.occupancy(t.d - TL, t.d); return t;
  }
  _removeTrain(t, why = 'withdraw') {
    this._withdrawFlow(t);
    this._atoSlots.delete(t._atoSlot);
    this.interlock.releaseAll(t);
    for (const E of ['A', 'B']) for (const X of ['+', '-']) if (t.ln.term[E].plat[X] === t) t.ln.term[E].plat[X] = null;
    this.trains = this.trains.filter(x => x !== t); t.ln.trains = t.ln.trains.filter(x => x !== t);
    this.emit('withdraw', { train: t.id, line: t.lineId, why });
  }
  // 在终点站 E 的 X 股站台生成一列待发列车（存车线/尽头线出车，简化）
  _spawnAtTerminal(ln, E, X, depTime, express=false) {
    if (!inService(this.hour)) return null;
    const dir = E === 'A' ? 1 : -1, path = this.layout.tripPath(ln.id, dir, X, MAIN(dir), {express});
    const st = path.stops[0];
    if (this.trains.some(o => o.lineId === ln.id && o.occ.some(e => e.elem === `${ln.id}:${X}` && Math.abs((e.sMin + e.sMax) / 2 - st.platform.s) < 200))) return null;
    const t = new MetroTrain(this, ln, { dir, path, d: st.d, stopIdx: 0, state: 'layover', depTime });
    ln.term[E].plat[X] = t;
    this._addTrain(t);
    this._arrive(t, st, true);
    t.state = 'layover'; t.depTime = depTime;
    this.emit('inject', { train: t.id, line: ln.id, station: st.stationId });
    return t;
  }

  _firstTrains() {
    for (const ln of this.lines.values()) for (const E of ['A', 'B']) {
      if (this.trains.length >= this.maxTrains) return;
      const term = ln.term[E], dir = E === 'A' ? 1 : -1;
      term.nextSlot = this.time;
      if (!term.plat['+'] && !term.plat['-']) this._spawnAtTerminal(ln, E, MAIN(dir), this.time + 20);
    }
  }

  // ---------------- 玩家列车 ----------------
  /** {lineId, dir, startStationId, mode:'CM'|'ATO'|'RM'|'EUM'} → MetroTrain（外部每帧写 train.ctrl） */
  addPlayerTrain(o) {
    const ln = this.lines.get(o.lineId), LL = ln.LL, dir = o.dir > 0 ? 1 : -1;
    const sid = o.startStationId ?? (dir > 0 ? LL.first : LL.last);
    const isOrigin = sid === (dir > 0 ? LL.first : LL.last);
    const E = dir > 0 ? 'A' : 'B';
    let depTrack = MAIN(dir);
    if (isOrigin) { const P = ln.term[E].plat; depTrack = !P[MAIN(dir)] ? MAIN(dir) : !P[MAIN(-dir)] ? MAIN(-dir) : MAIN(dir); }
    const path = this.layout.tripPath(ln.id, dir, depTrack, MAIN(dir), { express:!!(o.express && ln.fastRef && ln.LL.fastStops.has(sid)), fromStation: isOrigin ? undefined : sid });
    const si = path.stops.findIndex(s => s.stationId === sid), st = path.stops[si];
    // 清理冲突的 AI 列车（同股道前后 700 m 内、或占用该站台）
    const sCenter = st.platform.s;
    for (const t of this.trains.slice()) {
      if (t.lineId !== ln.id || t.isPlayer) continue;
      if (t.occ.some(e => e.elem === `${ln.id}:${st.track}` && e.sMax > sCenter - 900 && e.sMin < sCenter + 900)) this._removeTrain(t, 'player');
    }
    if (isOrigin) { const P = ln.term[E].plat; if (P[depTrack] && !P[depTrack].isPlayer) this._removeTrain(P[depTrack], 'player'); P[depTrack] = null; }
    const t = new MetroTrain(this, ln, { dir, path, d: st.d, stopIdx: si, state: 'run', mode: o.mode || 'CM', atoEfficiency: o.atoEfficiency, player: true });
    if (isOrigin) ln.term[E].plat[depTrack] = t;

    this._addTrain(t);
    this._arrive(t, st, true);
    t.state = 'dwell';
    this.player = t;
    this.emit('playerSpawn', { train: t.id, line: ln.id, station: sid });
    return t;
  }
  removePlayerTrain() { if (this.player) { this._removeTrain(this.player, 'player-exit'); this.player = null; } }

  // ---------------- 主循环 ----------------
  /** dt：秒；o.timeOfDay：游戏时钟小时；o.focus {x,z}：玩家位置（远处列车降频更新）；o.wet：降雨（高架段湿轨） */
  update(dt, o = {}) {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    dt = Math.min(dt, 0.25);
    this.time += dt; this.frame++;
    if (o.timeOfDay != null) this.hour = o.timeOfDay; else this.hour = (this.hour + dt / 3600) % 24;
    if (o.focus) this.focus = o.focus; if (o.wet != null) this.wet = o.wet;
    const open = inService(this.hour);
    if (open && !this._open) this._firstTrains();
    this._open = open;
    // 停运不再生成新客流；沿途乘客仍可乘坐已开出的末班车。
    this.flowNow = o.clockOwner === false ? this.flow.now : this.flow.syncClock(this.hour * 3600, dt);
    // 占用（上一帧位置）
    // 站停和远处列车在两次物理步之间里程不变。换端、换进路即使里程相同也要重新占用。
    for (const t of this.trains) if (t._occPath !== t.path || t._occD !== t.d) {
      t.occ = t.path.occupancy(t.d - TL, t.d);
      t._occPath = t.path; t._occD = t.d;
    }
    // _removeTrain replaces the array; _addTrain only appends. Keep the
    // original array and its initial length, as in a snapshot, without a copy.
    const trains = this.trains, count = trains.length;
    for (let i = 0; i < count; i++) {
      const t = trains[i];
      t.acc += dt;
      // 远处列车通常可以降频。进站收闸的最后几十米内，所有档位
      // 的控制器可能每半秒才看到一次停车标，重载高档车会来不及减压对标。
      // 仅这段保留正常更新频率，不改停车窗、动力学、实际位置或开门条件。
      if (this.focus && !t.isPlayer && (this.frame + t.id) % 4 !== 0 && t.acc < 0.5) {
        const pos=t._focusPose ||= {};
        if(pos.path!==t.path || pos.d!==t.d){ t.path.positionAt(t.d,pos);pos.path=t.path;pos.d=t.d; }
        const dx = pos.x - this.focus.x, dz = pos.z - this.focus.z;
        // 任一轴已超出半径即可判远；圆周及其余点仍做原距离判定。
        const far = Math.max(Math.abs(dx), Math.abs(dz)) > 2500 || Math.hypot(dx, dz) > 2500;
        if (far) {
          const next = t.state === 'run' && t.nextStop;
          if (!(next && next.d - t.d < 60)) continue;
        }
      }
      const step = t.acc; t.acc = 0;
      this._updateTrain(t, step);
      updateMetroPassengerInfo(t, this.time);
    }
    this._dispatch();
    const ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
    this.stats.updateMs = this.stats.updateMs * 0.95 + ms * 0.05; this.stats.maxUpdateMs = Math.max(this.stats.maxUpdateMs, ms);
  }

  // 移动授权：前车车尾 − 防护距离；联锁进路未排列的道岔区前；路径终点（车挡）前
  _computeMA(t) {
    const P = t.path, head = t.d, v = Math.abs(t.v);
    let ma = P.length - 3, why = 'end', maV = 0;
    const look = head + Math.max(1500, v * v / 1.6 + 600);
    // 单段单调路径：前一个采样点严格早于 head - 0.5，边界所在区间仍精确反查。
    // 只在本次查询内比较有向 s；已命中的等距或更远占用不能胜出（严格 <）。
    const single = P.orderedSinglePiece;
    const i = single && P._i(head - 0.5);
    const passed = i > 0 ? P.s[i - 1] * single.dirS : -Infinity;
    let best = Infinity;
    for (const o of t.ln.trains) {
      if (o === t) continue;
      for (const e of o.occ) {
        if (single && e.elem !== single.elem) continue;
        const candidates = single ? P.pieces : P.byElement.get(e.elem);
        if (!candidates) continue;
        for (const pc of candidates) {
          if (pc.d1 < head - 0.5 || pc.d0 > look) continue;
          const lo = Math.min(pc.s0, pc.s1), hi = Math.max(pc.s0, pc.s1);
          if (e.sMax < lo - 0.01 || e.sMin > hi + 0.01) continue;
          const sNear = pc.dirS > 0 ? Math.max(e.sMin, lo) : Math.min(e.sMax, hi);
          if (single && (sNear * pc.dirS <= passed || sNear * pc.dirS >= best)) continue;
          // Occupancy records are immutable until the original refresh.
          // Multiple trains on a shared path ask the same inverse arc lookup.
          // Cache only the geometric result, never train velocity, authority
          // or route decisions; the original loop order/tie handling is intact.
          // A moving train replaces its occupancy every step. Reuse the cache
          // slots, not the answer: a new occupancy still forces a fresh lookup.
          let byPiece=this._maDistances.get(o);
          if(!byPiece){byPiece=new WeakMap();this._maDistances.set(o,byPiece);}
          let rec=byPiece.get(pc);
          if(!rec){rec={};byPiece.set(pc,rec);}
          if(rec.occ!==e||rec.path!==P||rec.s!==sNear){
            rec.d=P.distOf(e.elem,sNear,pc.d0-.01);rec.occ=e;rec.path=P;rec.s=sNear;
          }
          const dObs=rec.d;
          if (dObs == null || dObs < head - 0.5) continue;
          if (dObs - CBTC.protection < ma) {
            ma = dObs - CBTC.protection; why = 'train';
            if (single) best = sNear * pc.dirS;
            // 只对同向、同轨上的真实车尾用速度前馈。进路边界不可当成移动目标。
            maV = o.dir === t.dir && e === o.occ[0] && sNear === (pc.dirS > 0 ? e.sMin : e.sMax)
              ? Math.max(0, o.v) : 0;
          }
        }
      }
    }
    // 联锁区
    const tail = head - TL;
    let queued = null;
    for (const z of P.zones) {
      if (tail > z.dOut + 1) { if (this.interlock.holds(z.id, t)) { this.interlock.release(z.id, t); this._clearPlat(t, z.id); } continue; }
      if (this.interlock.holds(z.id, t)) continue;
      if (head > z.dIn + 1) { this.interlock.request(z.id, t, z.move, true); continue; }   // 已进入（异常/初始）
      // 越行区提前量覆盖常用制动包络和扭矩回零时间。若等到进入制动
      // 包络才申请，即使进路空闲，列车也会先刹一脚、获批后又立即牵引。
      const approach = z.id.startsWith('10:BY') ? v * v / 1.24 + 7 * v + 85 : v * v / 1.6 + 500;
      // path.zones 按行车顺序排列。尚未取得上游汇入进路时，不可抢先
      // 锁住下游渡线：否则后车占用 XA/XB、前车占用 BY，互相等待。
      const ready = t.state === 'run' && z.dIn - head < approach && z.dIn - CBTC.overlap < ma;
      let granted = false;
      if (ready) {
        const arrival = this._isArrivalZone(t, z);
        if (arrival) granted = this._requestArrival(t, z);
        else granted = this.interlock.request(z.id, t, z.move);
        if (!granted) queued = z.id;
      }
      if (!granted && z.dIn - CBTC.overlap < ma) { ma = z.dIn - CBTC.overlap; why = 'route'; }
    }
    // 若前车改变了可达区间，撤销旧的排队请求，但不释放已获批的进路。
    if (t._queuedRoute && t._queuedRoute !== queued) this.interlock.cancel(t._queuedRoute, t);
    t._queuedRoute = queued;
    // 站停/待发：MA 止于当前停车点
    if ((t.state === 'dwell' || t.state === 'layover') && !t.isPlayer) { const st = t.path.stops[t.stopIdx]; if (st && st.d < ma) { ma = st.d + 0.3; why = 'hold'; } }
    t.ma = ma; t.maReason = why; t.maV = why === 'train' ? maV : 0;
    return ma;
  }
  _isArrivalZone(t, z) { return z.id.endsWith(t.dir > 0 ? 'XB' : 'XA'); }
  _clearPlat(t, zid) {
    // 只有始发端渡线解锁才释放始发站台。越行线汇入区不是 B 端渡线；
    // 误释放会让待发列车占用对向列车已获批的终到站台。
    if (!zid.endsWith(t.dir > 0 ? 'XA' : 'XB')) return;
    const term = t.ln.term[t.dir > 0 ? 'A' : 'B'];
    for (const X of ['+', '-']) if (term.plat[X] === t) term.plat[X] = null;
  }
  // 终到进路：选空闲站台（必要时切换路径变体），再申请进路
  _requestArrival(t, z) {
    const ln = t.ln, E = t.dir > 0 ? 'B' : 'A', term = ln.term[E];
    const cur = t.path.meta.arrTrack;
    if (term.plat[cur] === t) return this.interlock.request(z.id, t, z.move);
    const cands = [MAIN(t.dir), MAIN(-t.dir)].filter(X => !term.plat[X]);
    if (!cands.length) return false;
    const X = cands.includes(cur) ? cur : cands[0];
    if (X !== cur) {
      const np = this.layout.tripPath(ln.id, t.dir, t.path.meta.depTrack, X, { toDepot: t.path.meta.toDepot, fromStation: t.path.meta.fromStation, express: t.express });
      t.path = np; t.prof = speedProfile(np, ln.LL);
      z = np.zones.find(q => q.id === z.id);
    }
    const ok = this.interlock.request(z.id, t, z.move);
    if (ok) term.plat[X] = t;
    return ok;
  }

  _updateTrain(t, dt) {
    if (!t.prof || t.prof !== t.path._profile) t.prof = speedProfile(t.path, t.ln.LL);
    // 玩家指令：模式、确认、换端、关门
    if (t.isPlayer) this._playerInput(t);
    const ma = this._computeMA(t), P = t.path; // 终到进路获批时可能改换站台及路径
    const st = P.stops[t.stopIdx] || null;
    const runStop = t.state === 'run' ? st : null;
    const grade = this._grade(t), env = this._env(t, grade);
    const atp = atpSupervise({ d: t.d, v: t.v, grade, mode: t.mode, ma, doorsLocked: t.doors.closedLocked, nextStop: st, prof: t.prof });
    t.atp = atp;
    if (atp.ebTrip && !t.eb) { t.eb = true; t.ebReason = atp.ebReason; this.emit('atpEB', { train: t.id, line: t.lineId, reason: atp.ebReason, v: t.v }); }
    if (atp.sbi) t.sbi = true; else if (Math.abs(t.v) <= atp.vPerm) t.sbi = false;
    // 指令（玩家紧急停车按钮：任何驾驶模式下都有效）
    if (t.isPlayer && t.ctrl.emergency && !t.eb) { t.eb = true; t.ebReason = t.ctrl.ebReason || 'driver'; this.emit('atpEB', { train: t.id, line: t.lineId, reason: t.ebReason, v: t.v }); }
    let cmd;
    if (t.eb) {
      cmd = { emergency: true };
      if (t.v === 0) { t.ebT += dt; if (!t.isPlayer && t.ebT > 3) { t.eb = false; t.ebT = 0; } }
    } else if (t.state !== 'run' && t.isPlayer && t.mode !== 'ATO' && t.doors.closedLocked && (t.ctrl.lever || 0) > 0) {
      this._depart(t);   // CM：关门后推牵引即发车
      cmd = { traction: t.ctrl.lever };
    } else if (t.state !== 'run') cmd = { brake: 0.7, hold: true };
    else if (t.mode === 'ATO' || !t.isPlayer) {
      if (t.isPlayer && t.atoHold) cmd = { brake: 0.7, hold: true };
      else cmd = t.ato.control({ d: t.d, v: t.v, prof: t.prof, atp, stopD: runStop ? runStop.d : null, maD: ma, maV: t.maV, dyn: t.dyn, grade, env });
    } else {
      const c = t.ctrl, lv = Math.max(-1, Math.min(1, c.lever || 0));
      cmd = { traction: lv > 0 ? lv : 0, brake: lv < 0 ? -lv : 0, fast: !!c.fastBrake, emergency: !!c.emergency, reverse: !!c.reverse, hold: lv < 0 && t.v === 0 };
      // 退行对标：仅 CM，≤ 5 km/h、≤ 5 m
      if (c.reverse) {
        if (t.backStart == null && t.v === 0) t.backStart = t.d;
        if (t.mode !== 'CM' && t.mode !== 'EUM' || (t.backStart != null && t.backStart - t.d > CBTC.backMax) || t.v < -CBTC.backSpeed) { cmd.traction = 0; cmd.brake = Math.max(cmd.brake, 1); }
      } else if (t.v >= 0) t.backStart = null;
    }
    if (t.sbi && t.mode !== 'EUM') { cmd.traction = 0; cmd.brake = Math.max(cmd.brake || 0, 1); }
    if (atp.tractionCut && t.mode !== 'EUM') cmd.traction = 0;
    // 物理（玩家 120 Hz 子步；AI ≤ 0.1 s）
    const h = t.isPlayer ? 1 / 120 : 0.1, n = Math.max(1, Math.ceil(dt / h)), sdt = dt / n;
    for (let k = 0; k < n; k++) t.d += t.dyn.step(sdt, cmd, env);
    if (t.d < 0) { t.d = 0; t.dyn.v = Math.max(0, t.dyn.v); }
    if (t.d > P.length - 0.5) { t.d = P.length - 0.5; t.dyn.v = 0; }
    // 车门
    for (const [ev, side] of t.doors.update(dt)) this.emit(ev === 'open' ? 'doorsOpen' : 'doorsClose', { train: t.id, line: t.lineId, side, station: t.stationId });
    this._paxFlow(t, dt);
    this._stationLogic(t, dt);
    t.dmi = this._dmi(t);
    this._inspectTrain?.(t,cmd,dt);
  }

  _playerInput(t) {
    const c = t.ctrl;
    if (c.mode && c.mode !== t.mode) {
      const ok = c.mode === 'CM' || t.v === 0 || (c.mode === 'ATO' && (c.lever || 0) <= 0);
      if (ok) { this.emit('modeChange', { train: t.id, from: t.mode, to: c.mode }); t.mode = c.mode; t.ato.reset(); }
      c.mode = null;
    }
    if (c.ack) { if (t.eb && t.v === 0) { t.eb = false; t.ebReason = null; t.ebT = 0; this.emit('ebRelease', { train: t.id }); } c.ack = false; }
    if (c.doorOpen) {
      const side = c.doorOpen; c.doorOpen = null;
      if (t.state !== 'run' && t.inWindow && t.v === 0 && side === t.doorSide) { t.doors.open(side); }
      else this.emit('doorReject', { train: t.id, side, reason: !t.inWindow ? 'window' : side !== t.doorSide ? 'side' : 'moving' });
    }
    if (c.doorClose) { c.doorClose = false; if(t.boardLeft<.5 && t.alightLeft<.5)t.doors.close(); }
    if (c.turnback) { c.turnback = false; const st = t.path.stops[t.stopIdx]; if (st && st.terminal && t.v === 0 && t.state !== 'run') this._turnback(t, st, true); }
    if (c.atoStart) { c.atoStart = false; t.atoHold = false; if (t.state !== 'run' && t.doors.closedLocked) this._depart(t); }
  }

  _arrive(t, st, silent = false) {
    t.state = 'dwell'; t.tState = 0; t.stationId = st.stationId; t.doorSide = st.doorSide; t.inWindow = true; t.stopErr = t.d - st.d;
    // 不在到点、开门指令或屏蔽门尚未对位时提前上下客。只在有效站台、正确侧门全开后结算一次。
    this._prepareExchange(t, st);
    if (!t.isPlayer || t.mode === 'ATO') { if (!silent || t.v === 0) t.doors.open(t.doorSide); }
    if (!silent) this.emit('arrive', { train: t.id, line: t.lineId, station: st.stationId, err: +(t.d - st.d).toFixed(3), terminal: st.terminal });
    if (st.terminal && !silent) this.emit('terminal', { train: t.id, line: t.lineId, station: st.stationId });
  }
  _prepareExchange(t, st) {
    t.flowArrivedAt=this.time; t.stopVisit=(t.stopVisit||0)+1; t.flowExchange=null; t.exchangeGroups=null; t.topupSeq=0;
    t.alightLeft=st.terminal?t.load:0; t.boardLeft=0;
    t.dwellTarget=st.terminal?MIN_TURN:DWELL.min;
  }
  _paxFlow(train, dt) {
    if (train.state === 'run' || !train.inWindow || !train.doors.anyOpen || train.stationId == null) return;
    const st = train.path.stops[train.stopIdx];
    if (!st || train.doors.side[train.doorSide]?.state !== 'open') return;
    if (train.flowExchange) {
      if (
        !st.terminal &&
        !train.closingService &&
        !(st.origin && !this._open) &&
        this.time - train.lastBoardCheck >= 4 &&
        train.load < train.dyn.spec.capAW3 - (train.rider ? 1 : 0)
      ) {
        train.lastBoardCheck = this.time;
        const willClose =
            train.isPlayer && train.mode !== 'ATO'
              ? 1 / 0
              : train.state === 'layover'
                ? Math.max(train.depTime - this.time - 9, train.dwellTarget - train.tState)
                : train.dwellTarget - train.tState,
          service = metroServiceId(train.lineId, train.dir, train.express),
          stop = metroStopId(st.stationId);
        if (willClose > 3 && this.flow.waiting(stop, service) > 0) {
          const spec = train.dyn.spec,
            more = this.flow.stopCall({
              vehicle: 'train:' + train.id,
              mode: 'metro',
              service,
              line: train.lineId,
              dir: train.dir,
              stop,
              now: this.flowNow,
              capacity: spec.capAW3,
              seats: spec.seats,
              reserved: train.rider ? 1 : 0,
              doors: CONSIST.doorOffsets.length,
              continuation: true,
              phase: 'board',
              eventId: 'train:' + train.id + ':' + train.stopVisit + ':' + ++train.topupSeq,
            });
          if (more.boarded > 0) {
            train.flowExchange = {
              ...more,
              boarded: train.flowExchange.boarded + more.boarded,
              alighted: train.flowExchange.alighted,
            };
            const f = Math.max(this.time, train.boardStart) + train.boardLeft / DWELL.flow;
            train.exchangeGroups.push({
              out: false,
              from: more.onboard - more.boarded,
              to: more.onboard,
              start: f,
              duration: more.boarded / DWELL.flow,
            });
            train.boardedTotal += more.boarded;
            train.boardLeft += more.boarded;
            train.dyn.setPax(more.onboard);
            this._carLoads(train);
            train.dwellTarget = Math.max(
              train.dwellTarget,
              train.tState + Math.max(0, f - this.time) + more.boarded / DWELL.flow + 2
            );
          }
        }
      }
    } else {
      const r = train.dyn.spec,
        l = metroServiceId(train.lineId, train.dir, train.express),
        c = metroStopId(st.stationId),
        result = this.flow.stopCall({
          vehicle: 'train:' + train.id,
          mode: 'metro',
          line: train.lineId,
          dir: train.dir,
          service: l,
          stop: c,
          now: this.flowNow,
          capacity: r.capAW3,
          seats: r.seats,
          reserved: train.rider ? 1 : 0,
          doors: CONSIST.doorOffsets.length,
          terminal: st.terminal || (!this._open && st.origin),
          eventId: 'train:' + train.id + ':' + train.stopVisit,
        });
      train.lastBoardCheck = this.time;
      train.flowExchange = result;
      train.boardedTotal = (train.boardedTotal || 0) + result.boarded;
      train.alightedTotal = (train.alightedTotal || 0) + result.alighted;
      const d = (train.exchangeBase = result.onboard - result.boarded),
        f = result.alighted / DWELL.flow;
      train.exchangeGroups = [];
      if (result.alighted) {
        train.exchangeGroups.push({
          out: true,
          from: d,
          to: d + result.alighted,
          start: this.time,
          duration: f,
        });
      }
      train.boardStart = this.time + (result.alighted ? f + 3.6 : 0);
      if (result.boarded) {
        train.exchangeGroups.push({
          out: false,
          from: d,
          to: result.onboard,
          start: train.boardStart,
          duration: result.boarded / DWELL.flow,
        });
      }
      train.alightLeft = result.alighted;
      train.boardLeft = result.boarded;
      train.dyn.setPax(result.onboard);
      this._carLoads(train);
      const cross = this.M.stations[st.stationId].lines.length > 1 ? 3 : 0;
      train.dwellTarget = st.terminal
        ? MIN_TURN
        : Math.max(
            DWELL.min,
            DWELL.base + cross + (result.alighted + result.boarded) / DWELL.flow,
            result.dwell || 0
          );
    }
    let cap = DWELL.flow * dt,
      o = Math.min(cap, train.alightLeft);
    train.alightLeft -= o;
    cap -= o;
    if (this.time < train.boardStart) {
      cap = 0;
    }
    train.boardLeft = Math.max(0, train.boardLeft - cap);
  }
  _carLoads(t) { const per=t.dyn.spec.capAW2/6; for(let i=0;i<t.carLoad.length;i++){ const p=metroCarPax(t,i); t.carLoad[i]=(p.seated+p.standing)/per; } }
  // 在始发终点两股道都能发车，不能把同一队旅客显示两遍。局部查询才看实车分股，
  // 以1模拟秒缓存股道（不是人数），普通/快车分别追踪。
  platformWaiting(sid,lid,track) {
    const ln=this.lines.get(lid), ll=ln?.LL;
    if(!ll)return 0;
    const dir=sid===ll.first?1:sid===ll.last?-1:track==='+'?1:-1;
    const stop=metroStopId(sid);
    if(sid!==ll.first && sid!==ll.last)return this.waiting[sid][lid][dir];
    const cache=this._crowdPlats??=new Map(), key=sid+':'+lid;
    let entry=cache.get(key);
    if(!entry || this.time-entry.when>=1) {
      const arr=this.nextArrivals(sid,lid,dir), norm=MAIN(dir);
      entry={when:this.time,local:arr.find(x=>!x.express)?.track||norm,express:arr.find(x=>x.express)?.track||norm}; cache.set(key,entry);
    }
    return (entry.local===track?this.flow.waiting(stop,metroServiceId(lid,dir,false)):0)+
      (lid===10 && entry.express===track?this.flow.waiting(stop,metroServiceId(lid,dir,true)):0);
  }
  _withdrawFlow(t) {
    const ps=t.path.stops, sid=t.stationId??(ps[Math.max(0,t.stopIdx-1)]||ps[0])?.stationId;
    if (sid!=null) this.flow.withdraw('train:'+t.id,metroStopId(sid),this.flowNow);
    t.dyn.setPax(0);
  }
  dispose() {
    if(this.flowDisposed)return;
    this.flowDisposed=true; for (const t of this.trains) this._withdrawFlow(t);
    this.flow.setPhysicalMetro(false);
  }
  _stationLogic(t, dt) {
    const P = t.path, st = P.stops[t.stopIdx];
    t.tState += dt;
    if (t.state === 'run') {
      t.stationId = null;
      if (!st) {   // 回库列车：到达车辆段咽喉
        if (t.withdraw && t.v === 0 && t.d > P.length - 30) this._removeTrain(t, 'depot');
        else if (t.withdraw && t.d > P.length - 6) this._removeTrain(t, 'depot');
        return;
      }
      const err = t.d - st.d;
      t.stopErr = Math.abs(err) < 60 ? err : null;
      t.inWindow = false;
      if (t.v === 0 && Math.abs(err) <= CBTC.window) { t.inWindow = true; this._arrive(t, st); return; }
      if (err > 25 && t.v > 0) { this.emit('skip', { train: t.id, line: t.lineId, station: st.stationId }); t.stopIdx++; }
      return;
    }
    // 在站（dwell / layover）
    t.inWindow = Math.abs(t.d - st.d) <= CBTC.window && t.v === 0;
    if (t.isPlayer) {
      if (t.mode === 'ATO' && !st.terminal && t.tState > t.dwellTarget && t.doors.anyOpen && t.boardLeft<.5 && t.alightLeft<.5 && !this.playerManualDoors) t.doors.close();
      return;
    }
    // 截止后不再从起点发车。未发出的车先清客，不把玩家连车一起删除。
    if (!this._open && t.stopIdx === 0 && (t.state === 'layover' || st.origin)) {
      t.closingService = true;
      t.boardLeft = 0;
      if (t.rider) {
        if (t.doors.closedLocked) t.doors.open(t.doorSide);
      } else {
        t.doors.close();
        if (t.doors.closedLocked) this._removeTrain(t, 'closed');
      }
      return;
    }
    if (st.terminal && t.state === 'dwell') {
      if (t.rider) return;   // 漫游乘客下车后才允许折返或回库
      if (t.alightLeft < 0.5 && t.tState > 20) {
        t.doors.close();
        if (t.doors.closedLocked) this._turnback(t, st);
      }
      return;
    }
    if (t.state === 'layover') {
      if (!t.flowExchange && !t.doors.anyOpen && t.doors.closedLocked && t.tState > 3 && !t.boardOpened) { t.doors.open(t.doorSide); t.boardOpened = true; }
      if (this.time >= t.depTime - 9 && t.tState>=t.dwellTarget && t.doors.anyOpen && t.boardLeft<.5 && t.alightLeft<.5) t.doors.close();
      if (t.flowExchange && this.time >= t.depTime && t.doors.closedLocked) this._depart(t);
      return;
    }
    // 中间站
    if (t.tState >= t.dwellTarget && t.alightLeft < 0.5 && t.boardLeft < 0.5) t.doors.close();
    if (t.tState > 6 && t.doors.closedLocked && !t.doors.anyOpen && t.tState >= t.dwellTarget) this._depart(t);
  }
  _depart(t) { const st = t.path.stops[t.stopIdx]; t.state = 'run'; t.tState = 0; this._leave(t, st); }
  _leave(t, st) {
    if(st && t.flowExchange && Number.isFinite(t.flowArrivedAt))this.flow.recordDwell?.({
      vehicle:'train:'+t.id,visitId:'train:'+t.id+':'+t.stopVisit,service:metroServiceId(t.lineId,t.dir,t.express),
      seconds:Math.max(0,this.time-t.flowArrivedAt),base:20});
    t.flowArrivedAt=null;
    t.stopIdx++; t.ato.reset();
    startMetroDepartureNotice(t, this.time); t.inWindow = false; t.boardOpened = false;
    if (st && st.origin && !t.ln.fastRef) { const E = t.dir > 0 ? 'A' : 'B'; t.ln.term[E].nextSlot = Math.max(t.ln.term[E].nextSlot, this.time + this.headway(t.lineId) * 0.85); }
    this.emit('depart', { train: t.id, line: t.lineId, station: st ? st.stationId : null });
  }
  // 终点站换端折返：新运行路径从当前站台股道出发
  _turnback(t, st, player = false) {
    const ln = t.ln, newDir = -t.dir, X = st.track, E = t.dir > 0 ? 'B' : 'A';
    if (!player && !inService(this.hour)) { this._removeTrain(t, 'closed'); return; }
    // 回库判断：在线列车多于需求
    const need = this.need(ln);
    if (!player && ln.fastRef) {
      // Return this consist to the same service pool. Origin scheduling owns the
      // shared terminal slots; a late arrival cannot hold a whole turnback track.
      this._removeTrain(t,'airportReturn'); return;
    }
    if (!player && ln.trains.filter(x => !x.withdraw).length > need) {
      if (ln.LL.depotLink && E === 'B') {
        const np = this.layout.tripPath(ln.id, t.dir, t.path.meta.depTrack, X, { toDepot: true, fromStation: t.path.meta.fromStation });
        t.path = np; t.prof = speedProfile(np, ln.LL); t.stopIdx = np.stops.length; t.state = 'run'; t.withdraw = true; t.ato.reset();
        ln.term[E].plat[X] = null;
        this.emit('toDepot', { train: t.id, line: ln.id });
        return;
      }
      if (!ln.LL.depotLink || E === 'A') { this._removeTrain(t, 'stabled'); return; }
    }
    const np = this.layout.tripPath(ln.id, newDir, X, MAIN(newDir), {express:t.express});
    const st0 = np.stops[0];
    this.interlock.releaseAll(t);
    t.path = np; t.prof = speedProfile(np, ln.LL); t.dir = newDir; t.d = st0.d; t.aEnd = !t.aEnd; t.stopIdx = 0; t.ato.reset();
    ln.term[E].plat[X] = t;
    t.doorSide = st0.doorSide; t.stationId = st0.stationId;
    const term = ln.term[E], h = this.headway(ln.id);
    t.depTime = Math.max(this.time + 45, term.nextSlot); term.nextSlot = t.depTime + h;
    t.state = player ? 'dwell' : 'layover'; t.tState = 0; t.inWindow = true;
    const arrivalBeforeReversal=t.flowArrivedAt; this._prepareExchange(t, st0);
    if(Number.isFinite(arrivalBeforeReversal))t.flowArrivedAt=arrivalBeforeReversal; t.boardOpened=false;
    this.emit('turnback', { train: t.id, line: ln.id, station: st0.stationId, depTime: t.depTime });
  }
  // 发车调度：终点站无车可发且在线列车不足时补车（车辆段出段 / 存车线出车）
  _dispatch() {
    if (!inService(this.hour) || this.frame % 30 !== 0) return;
    for (const ln of this.lines.values()) {
      const h = this.headway(ln.id), need = this.need(ln);
      if (ln.fastRef) {
        for (const E of ['A','B']) {
          if (this.trains.length>=this.maxTrains || ln.trains.length>=need) break;
          const term=ln.term[E], dir=E==='A'?1:-1;
          if (ln.trains.some(t=>t.dir===dir && t.state==='layover' && t.stopIdx===0)) continue;
          const fast=term.fastSlot<term.localSlot, slot=fast?'fastSlot':'localSlot';
          if (term[slot]>this.time+25) continue;
          const X=!term.plat[MAIN(dir)]?MAIN(dir):!term.plat[MAIN(-dir)]?MAIN(-dir):null;
          if (X && this._spawnAtTerminal(ln,E,X,Math.max(term[slot],this.time+24),fast)) {
            const due=Math.max(term[slot],this.time+24);
            term[slot]=due+h;
            const other=fast?'localSlot':'fastSlot';
            term[other]=Math.max(term[other],due+Math.min(h/2,150));
          }
        }
        continue;
      }
      const active = ln.trains.filter(x => !x.withdraw).length;
      if (active >= need || this.trains.length >= this.maxTrains) continue;
      for (const E of ['A', 'B']) {
        const term = ln.term[E], dir = E === 'A' ? 1 : -1;
        if (this.time < term.nextSlot + h * 0.3) continue;
        // 即将到达的列车（折返后发车）
        const coming = ln.trains.some(x => (x.dir === -dir && !x.withdraw && x.path.stops.length - x.stopIdx <= 2) || (x.dir === dir && x.stopIdx === 0));
        if (coming) continue;
        if (ln.LL.depotLink && E === 'B') {
          const path = this.layout.tripPath(ln.id, -1, '-', '-', { fromDepot: true });
          const d0 = 140;
          if (ln.trains.some(o => o.occ.some(e => e.elem === `${ln.id}:-` && e.sMax > path.sAtPath(d0) - 600))) continue;
          const t = new MetroTrain(this, ln, { dir: -1, path, d: d0, stopIdx: 0, state: 'run' });
          term.plat['-'] = t; this._addTrain(t); this.emit('inject', { train: t.id, line: ln.id, depot: true });
          term.nextSlot = this.time + h;
        } else {
          const X = !term.plat[MAIN(dir)] ? MAIN(dir) : !term.plat[MAIN(-dir)] ? MAIN(-dir) : null;
          if (!X) continue;
          if (this._spawnAtTerminal(ln, E, X, this.time + 60)) term.nextSlot = this.time + 60 + h;
        }
        break;
      }
    }
  }

  // ---------------- DMI ----------------
  _dmi(t) {
    const a = t.atp, st = t.path.stops[t.stopIdx];
    const next = st ? this.M.stations[st.stationId] : null;
    const ps = t.path.stops, term = ps[ps.length - 1];
    return {
      v: t.v * 3.6, vPermit: a.vPerm * 3.6, vEBI: a.vEBI * 3.6, vCeil: a.vCeil * 3.6, vTarget: a.vTarget * 3.6, dTarget: a.dTarget, targetKind: a.targetKind,
      mode: t.mode, warn: a.warn, sbi: t.sbi, eb: t.eb, ebReason: t.ebReason, tractionCut: a.tractionCut,
      doorEnable: t.inWindow && t.v === 0 ? { left: t.doorSide === 'left', right: t.doorSide === 'right' } : { left: false, right: false },
      doors: t.doors.side.left.state === 'closed' && t.doors.side.right.state === 'closed' ? 'closed' : t.doors.buzzer ? 'closing' : 'open',
      inWindow: t.inWindow, stopErr: t.stopErr, nextStation: next ? next.name : null, nextStationId: st ? st.stationId : null, dest: term ? this.M.stations[term.stationId].name : null,
      preview: a.preview ? `前方限速 ${Math.round(a.preview.v * 3.6)} km/h · ${Math.round(a.preview.d)} m` : null,
      ma: t.ma != null ? t.ma - t.d : null, maReason: t.maReason, state: t.state, depIn: t.state === 'layover' ? Math.max(0, t.depTime - this.time) : null,
      traction: t.dyn.Ftr / 1000, brakeE: t.dyn.Fe / 1000, brakeAir: t.dyn.Fair / 1000, current: t.dyn.current, energy: t.dyn.kWh, load: t.loadRatio, slip: t.dyn.slip, slide: t.dyn.slide,
      backAllowed: t.mode === 'CM' && t.state === 'run' && t.stopErr != null && t.stopErr > CBTC.window && t.stopErr <= CBTC.backMax,
    };
  }

  // ---------------- 查询 ----------------
  getTrains() { return this.trains.map(t => t.summary()); }
  trainById(id) { return this.trains.find(t => t.id === id) || null; }
  // 车厢位姿（两转向架法）。carIdx 为物理车号 0..5（0 为 A 端 Tc）。heading 指向车 0 一端；pitch 抬头为正；roll 右侧下沉为正
  carPose(t, carIdx) {
    if (typeof t === 'number') t = this.trainById(t);
    const c = CONSIST.cars[carIdx], fh = (o) => (t.aEnd ? o : TL - o);
    const pA = t.path.pointAt(t.d - fh(c.bogies[0])), pB = t.path.pointAt(t.d - fh(c.bogies[1]));
    const dx = pA.x - pB.x, dz = pA.z - pB.z, hz = Math.hypot(dx, dz) || 1;
    // 反向曲线中两个转向架可处在相反超高上，先分别取方向再平均。
    const cant = (Math.sign(pA.curvature) * pA.cant + Math.sign(pB.curvature) * pB.cant) / 2;
    const roll = -Math.atan(cant / 1.5) * (t.aEnd ? 1 : -1);
    return { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2, z: (pA.z + pB.z) / 2, heading: Math.atan2(dx, dz), pitch: Math.atan2(pA.y - pB.y, hz), roll, bogies: [{ x: pA.x, y: pA.y, z: pA.z }, { x: pB.x, y: pB.y, z: pB.z }], type: c.type, cab: c.cab, len: c.len };
  }
  // 车门中心世界坐标（地板面高度）。side：'left'|'right'（物理，相对车 0 朝向）或 'platform'（当前站台侧）
  doorWorldPos(t, carIdx, doorIdx, side = 'platform') {
    if (typeof t === 'number') t = this.trainById(t);
    if (side === 'platform') side=physicalPlatformSide(t);
    const fromA = CONSIST.cars[carIdx].doors[doorIdx], p = t.path.pointAt(t.d - (t.aEnd ? fromA : TL - fromA));
    const h = p.h + (t.aEnd ? 0 : Math.PI), rx = -Math.cos(h), rz = Math.sin(h), sg = side === 'right' ? 1 : -1;
    const ph = t.doorState;
    return { x: p.x + rx * sg * 1.4, y: p.y + CONSIST.floor, z: p.z + rz * sg * 1.4, h: h + sg * Math.PI / 2, open: side === 'left' ? ph.kLeft : ph.kRight };
  }
  // 站台到站预告：[{trainId, eta(s), dest, load}]
  nextArrivals(stationId, lineId, dir) {
    const out = [];
    for (const t of this.trains) {
      if (lineId != null && t.lineId !== lineId) continue;
      if (dir != null && t.dir !== dir) continue;
      if (t.withdraw || t.closingService || (!t.isPlayer && !inService(this.hour) && t.stopIdx === 0)) continue;
      const k = t.path.stops.findIndex((s, i) => i >= t.stopIdx && s.stationId === stationId);
      if (k < 0) continue;
      const st = t.path.stops[k];
      let eta;
      if (k === t.stopIdx && t.state !== 'run') eta = 0;
      else {
        eta = Math.max(0, this.refTime(t.ln, t.dir, st.d, t.express) - this.refTime(t.ln, t.dir, t.d, t.express));
        if (t.state === 'layover') eta += Math.max(0, t.depTime - this.time);
        else if (t.state === 'dwell') eta += Math.max(0, t.dwellTarget - t.tState);
      }
      const ps = t.path.stops;
      out.push({ trainId: t.id, line: t.lineId, express:t.express, dir: t.dir, eta: Math.round(eta), arriving: k === t.stopIdx && t.state === 'run' && st.d - t.d < 400, atPlatform: k === t.stopIdx && t.state !== 'run', dest: this.M.stations[ps[ps.length - 1].stationId].name, load: +t.loadRatio.toFixed(2), track: st.track });
    }
    return out.sort((a, b) => a.eta - b.eta);
  }
  stationPlatformInfo(stationId, lineId) {
    const S = this.M.stations[stationId], out = [];
    for (const lid of lineId != null ? [lineId] : S.lines) {
      const ln = this.lines.get(lid), LL = ln.LL;
      for (const X of ['+', '-']) {
        const P = this.layout.platformOf(lid, stationId, X);
        // 正常运营方向：'+' 股道 dir=+1；终点站两股道均可始发
        const term = stationId === LL.first || stationId === LL.last;
        const dir = term ? (stationId === LL.first ? 1 : -1) : (X === '+' ? 1 : -1);
        const toward = this.M.stations[dir > 0 ? LL.last : LL.first].name;
        const occupant = this.trains.find(t => t.lineId === lid && t.state !== 'run' && t.stationId === stationId && t.path.stops[t.stopIdx] && t.path.stops[t.stopIdx].track === X);
        out.push({ lineId: lid, track: X, dir, toward, side: P.side, y: P.y, waiting: this.platformWaiting(stationId,lid,X), train: occupant ? occupant.id : null, next: this.nextArrivals(stationId, lid, dir).filter(a => a.track === X || !term).slice(0, 3), stopPoint: P.stopPoint, psd: P.psd });
      }
    }
    return out;
  }

  // ---------------- 线网路径规划 ----------------
  // metroRoute(from, to) → {time, segments:[{type:'ride', lineId, dir, from, to, stations, time, toward} | {type:'transfer', station, fromLine, toLine, time}]}
  metroRoute(fromId, toId, opt = {}) {
    if (fromId === toId) return { time: 0, segments: [] };
    const nodes = new Map(), key = (s,l,fast=false) => s*32+l+(fast?16:0);
    const services = new Map();
    const edges = new Map(), addE = (a, b, w, info) => { if (!edges.has(a)) edges.set(a, []); edges.get(a).push({ b, w, info }); };
    const hour = opt.hour ?? this.hour;
    for (const ln of this.lines.values()) for (const fast of ln.fastRef ? [false,true]:[false]) {
      const refs=fast?ln.fastRef:ln.ref;
      for (const dir of [1,-1]) {
        const R=refs[dir], ids=R.path.stops.map(q=>q.stationId);
        for(let i=0;i+1<ids.length;i++) addE(key(ids[i],ln.id,fast),key(ids[i+1],ln.id,fast),(R.stopArr[i+1]??0)-(R.stopArr[i]??0)||90,{lineId:ln.id,dir,fast});
      }
      for (const {stationId:s} of refs[1].path.stops) {
        const k=key(s,ln.id,fast);
        nodes.set(k,{s,l:ln.id,fast});
        if(!services.has(s))services.set(s,[]);
        services.get(s).push(k);
      }
    }
    for (const [sid,ss] of services) for (const a of ss) for(const b of ss) if(a!==b){
      const A=nodes.get(a), B=nodes.get(b);
      addE(a,b,(A.l===B.l?32:180)+this.headway(B.l,hour)/2,{transfer:true,station:sid,fast:B.fast});
    }
    const street=this.M.airportTransfer;
    if(street)for(const [from,to] of [[street.from,street.to],[street.to,street.from]]) {
      for(const a of services.get(from.sid)||[])for(const b of services.get(to.sid)||[]) {
        if(nodes.get(a).l!==from.line||nodes.get(b).l!==to.line)continue;
        addE(a,b,360+street.metres/1.3+this.headway(to.line,hour)/2,{outer:true,from,to,metres:street.metres});
      }
    }
    const dist = new Map(), elapsed = new Map(), prev = new Map(), Q = [];
    for (const k of services.get(fromId)||[]) { const wait=this.headway(nodes.get(k).l,hour)/2; dist.set(k,wait); elapsed.set(k,wait); Q.push(k); }
    const done = new Set();
    while (Q.length) {
      Q.sort((a, b) => dist.get(a) - dist.get(b));
      const u = Q.shift(); if (done.has(u)) continue; done.add(u);
      if (nodes.get(u).s === toId) break;
      for (const e of edges.get(u) || []) { const nd = dist.get(u) + e.w + (e.info.outer ? OUTSIDE_TRANSFER_PENALTY : 0); if (nd < (dist.get(e.b) ?? Infinity)) { dist.set(e.b, nd); elapsed.set(e.b,elapsed.get(u)+e.w); prev.set(e.b, { u, e }); Q.push(e.b); } }
    }
    let end = null; for (const k of services.get(toId)||[]) { if (dist.has(k) && (end == null || dist.get(k) < dist.get(end))) end = k; }
    if (end == null) return null;
    const steps = []; let u = end; while (prev.has(u)) { const p = prev.get(u); steps.push({ from: p.u, to: u, e: p.e }); u = p.u; }
    steps.reverse();
    const segs = [];
    for (const s of steps) {
      const a = nodes.get(s.from), b = nodes.get(s.to);
      if(s.e.info.outer) {segs.push({...s.e.info,type:'outer',time:Math.round(s.e.w)}); continue;}
    if (s.e.info.transfer) { segs.push({ type: 'transfer', station: a.s, fromLine: a.l, toLine: b.l, express:b.fast, time: Math.round(s.e.w) }); continue; }
      const last = segs[segs.length - 1];
      if (last && last.type === 'ride' && last.lineId === s.e.info.lineId && last.express === s.e.info.fast && last.dir === s.e.info.dir) { last.to = b.s; last.stations.push(b.s); last.time += s.e.w; }
      else { const LL = this.lines.get(s.e.info.lineId).LL; segs.push({ type: 'ride', lineId: s.e.info.lineId, dir: s.e.info.dir, express:s.e.info.fast, from: a.s, to: b.s, stations: [a.s, b.s], time: s.e.w, toward: this.M.stations[s.e.info.dir > 0 ? LL.last : LL.first].name }); }
    }
    segs.forEach(s => { s.time = Math.round(s.time); });
    return { time: Math.round(elapsed.get(end)), segments: segs };
  }
}
