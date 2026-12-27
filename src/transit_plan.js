import { OUTSIDE_TRANSFER_PENALTY } from './metro/paid_transfer.js';
import { loopDirection } from './bus_directions.js';
// 城市通（手机）用的地铁线网数据与出行规划：地图线形（地下 / 高架 / 地面段）、车站与出入口信息、
// 公交 + 地铁混合方案（步行 → 进站 → 乘车 / 换乘 → 出站 → 步行 / 公交）。
// 纯 JS（无 DOM / three），node 可测：test/phone_route_check.mjs。
// 地铁实时数据（列车、到站时间、线网最短路）由 MetroOps 提供；没有 ops 时按站间距离估算，方案照样能出。

import { railWalkLeg, airportWalkLeg } from './rail_hubs.js';
import { lineInService, serviceHours } from './bus_fit.js';
import { fleetRunSeconds } from './bus_service.js';
import { stopPredictions } from './transit_live.js';
import { busHeadway, busTimetable } from './bus_service.js';
import { platformAccess } from './platform_access.js';
import { stationLabel, inService, METRO_SERVICE } from './metro/service.js';
export { inService, METRO_SERVICE };

export const WALK_V = 1.3;          // 步行速度 m/s
export const WALK_DETOUR = 1.2;     // 步行绕行系数（直线距离 → 实际走行）
export const ENTER_T = 180;         // 进站：出入口 → 站台（含安检、闸机、楼扶梯）
export const EXIT_T = 180;          // 出站：站台 → 出入口
export const BUS_V = 7;             // 公交平均速度（与 scoring.scheduleFor 一致）
export const BUS_DWELL = 20;        // 公交每站停靠
const METRO_V = 12;                 // 无 ops 时的地铁站间平均速度估算（含加减速）
const METRO_DWELL = 30;
const METRO_HW = 360;               // 无 ops 时的发车间隔估算
const TRANSFER_T = 180;             // 站内换乘走行

const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const DIR8 = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
/** 方位（x 向东、z 向南）：从 (ax,az) 看 (bx,bz) */
export function bearingName(ax, az, bx, bz) {
  const a = Math.atan2(bx - ax, -(bz - az));
  return DIR8[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}
export const walkTime = (straight) => straight * WALK_DETOUR / WALK_V;
export const fmtHM = (h) => { const m = Math.round((((h % 24) + 24) % 24) * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// ---------------------------------------------------------------------------- 线网数据（缓存）
const _netCache = new WeakMap();
/**
 * metroNet(city) → { lines, stations, byId, entrances }
 *  lines: [{id, name, color, express, role, length, segs:[{kind:'under'|'open'|'elev', pts:[{x,z}]}], stations:[{id, s}], firstId, lastId}]
 *  stations: [{id, name, x, z, kind, lines, transfer, entrances:[{x, z, h, label, station}]}]
 */
export function metroNet(city) {
  if (!city || !city.metro) return null;
  if (_netCache.has(city)) return _netCache.get(city);
  const M = city.metro;
  const kindOf = (y) => (y < -5.5 ? 'under' : y > 4 ? 'elev' : 'open');
  const lines = M.lines.map(L => {
    const T = L.track || [], segs = [];
    let cur = null;
    for (let i = 0; i < T.length; i++) {
      const p = T[i];
      if (i % 4 && i !== T.length - 1) { if (!cur || kindOf(p.y) === cur.kind) continue; }
      const k = kindOf(p.y);
      if (!cur || cur.kind !== k) { const prev = cur && cur.pts[cur.pts.length - 1]; cur = { kind: k, pts: prev ? [prev] : [] }; segs.push(cur); }
      cur.pts.push({ x: p.x, z: p.z });
    }
    const st = (L.stations || []).map(q => ({ id: q.station, s: q.s }));
    // 城市通与驾驶页均显示运营里程；线位还包括折返尾轨及出入段线，不能算入乘客行程。
    const length = st.length > 1 ? st[st.length - 1].s - st[0].s : L.length || 0;
    return { id: L.id, name: L.name, color: L.color || '#29d3ff', express: !!L.express, role: L.role || '', length, segs, stations: st,
      firstId: st[0]?.id, lastId: st[st.length - 1]?.id, track: T };
  });
  const stations = M.stations.map(S => ({
    id: S.id, name: S.name, x: S.x, z: S.z, kind: S.kind, lines: S.lines.slice(), transfer: S.lines.length > 1,
    entrances: (S.entrances || []).map(e => ({ x: e.x, z: e.z, h: e.h, label: e.label, station: S.id })),
  }));
  const byId = new Map(stations.map(s => [s.id, s]));
  const lineById = new Map(lines.map(l => [l.id, l]));
  const entrances = stations.flatMap(s => s.entrances);
  const net = { lines, stations, byId, lineById, entrances, airportTransfer:M.airportTransfer };
  _netCache.set(city, net);
  return net;
}

/** 两站之间的轨道线形（用于地图上画导航段），按乘车方向排列 */
export function metroTrackBetween(net, lineId, fromId, toId) {
  const L = net.lineById.get(lineId); if (!L) return [];
  const a = L.stations.find(q => q.id === fromId), b = L.stations.find(q => q.id === toId);
  if (!a || !b) return [];
  const lo = Math.min(a.s, b.s), hi = Math.max(a.s, b.s), out = [];
  for (const p of L.track) if (p.s >= lo - 0.1 && p.s <= hi + 0.1) out.push({ x: p.x, z: p.z });
  return a.s <= b.s ? out : out.reverse();
}

/** 离 (x,z) 最近的出入口：[{e, station, d}]，每站只取最近的一个口 */
export function nearestEntrances(net, x, z, n = 3, maxD = Infinity) {
  if (!net) return [];
  const best = new Map();
  for (const e of net.entrances) {
    const d = hyp(x, z, e.x, e.z);
    if (d > maxD) continue;
    const cur = best.get(e.station);
    if (!cur || d < cur.d) best.set(e.station, { e, station: net.byId.get(e.station), d });
  }
  return [...best.values()].sort((a, b) => a.d - b.d).slice(0, n);
}
/** 车站 sid 中离 (x,z) 最近的出入口 */
export function bestEntrance(net, sid, x, z) {
  const S = net.byId.get(sid); if (!S || !S.entrances.length) return S ? { e: { x: S.x, z: S.z, label: '', station: sid }, d: hyp(x, z, S.x, S.z) } : null;
  let best = null;
  for (const e of S.entrances) { const d = hyp(x, z, e.x, e.z); if (!best || d < best.d) best = { e, d }; }
  return best;
}

// ---------------------------------------------------------------------------- 车站信息（出入口附近地标、公交站）
const _infoCache = new WeakMap();
export function stationInfo(city, sid) {
  const net = metroNet(city); if (!net) return null;
  let cache = _infoCache.get(city); if (!cache) { cache = new Map(); _infoCache.set(city, cache); }
  if (cache.has(sid)) return cache.get(sid);
  const S = net.byId.get(sid); if (!S) return null;
  const stops = (city.stops || []).filter(s => s && s.lines && s.lines.length);
  const marks = (city.landmarks || []).filter(l => l && l.name).map(l =>
    city.railHubs?.find(h => h.id === l.id) || l);
  if (city.airport?.hub) marks.push(city.airport.hub);
  const ents = S.entrances.map(e => {
    let lm = null;
    for (const l of marks) { const d = hyp(e.x, e.z, l.x, l.z); if (d < 650 && (!lm || d < lm.d)) lm = { name: l.name, d, dir: bearingName(e.x, e.z, l.x, l.z) }; }
    const seen = new Set(), bus = [];
    for (const s of stops.map(s => ({ s, d: hyp(e.x, e.z, s.x, s.z) })).filter(q => q.d < 260).sort((a, b) => a.d - b.d)) {
      if (seen.has(s.s.name)) continue; seen.add(s.s.name); bus.push({ stopId: s.s.id, name: s.s.name, d: s.d, lines: s.s.lines.slice() });
      if (bus.length >= 2) break;
    }
    return { label: e.label, x: e.x, z: e.z, landmark: lm, bus, dir: bearingName(S.x, S.z, e.x, e.z) };
  });
  const info = { station: S, entrances: ents };
  cache.set(sid, info);
  return info;
}

// ---------------------------------------------------------------------------- 首末班
/** 某站某方向的首末班时刻（小时，可 > 24 不会出现）。dir=+1 沿线路站序 */
export function firstLastAt(net, ops, lineId, sid, dir) {
  const L = net.lineById.get(lineId); if (!L) return null;
  const ids = dir > 0 ? L.stations.map(q => q.id) : L.stations.map(q => q.id).reverse();
  const i = ids.indexOf(sid); if (i < 0) return null;
  if (i === ids.length - 1) return { first: null, last: null, terminal: true };
  let off = null;
  try { const R = ops?.lines?.get(lineId)?.ref?.[dir]; if (R && R.stopArr && R.stopArr[i] != null) off = R.stopArr[i]; } catch (_) { off = null; }
  if (off == null) {
    const st = dir > 0 ? L.stations : L.stations.slice().reverse();
    off = Math.abs(st[i].s - st[0].s) / METRO_V + i * METRO_DWELL;
  }
  return { first: METRO_SERVICE.first + off / 3600, last: METRO_SERVICE.last + off / 3600, terminal: false };
}

// ---------------------------------------------------------------------------- 地铁线网最短路
/** 有 ops 时用 ops.metroRoute；否则按站间距离估算（同样的分段格式） */
export function metroRoute(city, ops, fromId, toId, cache) {
  const key = fromId * 1000 + toId;
  if (cache && cache.has(key)) return cache.get(key);
  let r = null;
  try { r = ops && ops.metroRoute ? ops.metroRoute(fromId, toId) : null; } catch (_) { r = null; }
  if (!r) r = metroRouteLite(city, fromId, toId);
  if (cache) cache.set(key, r);
  return r;
}
export function metroRouteLite(city, fromId, toId) {
  const net = metroNet(city); if (!net) return null;
  if (fromId === toId) return { time: 0, segments: [] };
  const key = (s, l) => s * 32 + l, adj = new Map(), nodes = new Map();
  const add = (a, b, w, info) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push({ b, w, info }); };
  for (const L of net.lines) {
    for (const dir of [1, -1]) {
      const st = dir > 0 ? L.stations : L.stations.slice().reverse();
      for (let i = 0; i + 1 < st.length; i++) add(key(st[i].id, L.id), key(st[i + 1].id, L.id), Math.abs(st[i + 1].s - st[i].s) / METRO_V + METRO_DWELL, { lineId: L.id, dir });
    }
    for (const q of L.stations) nodes.set(key(q.id, L.id), { s: q.id, l: L.id });
  }
  for (const S of net.stations) for (const a of S.lines) for (const b of S.lines) if (a !== b) add(key(S.id, a), key(S.id, b), TRANSFER_T + METRO_HW / 2, { transfer: true });
  const street=net.airportTransfer;
  if(street)for(const [from,to] of [[street.from,street.to],[street.to,street.from]]) {
    add(key(from.sid,from.line),key(to.sid,to.line),ENTER_T+EXIT_T+street.metres/WALK_V+METRO_HW/2,{outer:true,from,to,metres:street.metres});
  }
  const dist = new Map(), elapsed = new Map(), prev = new Map(), done = new Set(), Q = [];
  for (const l of net.byId.get(fromId)?.lines || []) { const k = key(fromId, l); dist.set(k, METRO_HW / 2); elapsed.set(k,METRO_HW / 2); Q.push(k); }
  while (Q.length) {
    Q.sort((a, b) => dist.get(a) - dist.get(b));
    const u = Q.shift(); if (done.has(u)) continue; done.add(u);
    for (const e of adj.get(u) || []) { const nd = dist.get(u) + e.w + (e.info.outer ? OUTSIDE_TRANSFER_PENALTY : 0); if (nd < (dist.get(e.b) ?? Infinity)) { dist.set(e.b, nd); elapsed.set(e.b,elapsed.get(u)+e.w); prev.set(e.b, { u, e }); Q.push(e.b); } }
  }
  let end = null;
  for (const l of net.byId.get(toId)?.lines || []) { const k = key(toId, l); if (dist.has(k) && (end == null || dist.get(k) < dist.get(end))) end = k; }
  if (end == null) return null;
  const steps = []; let u = end; while (prev.has(u)) { const p = prev.get(u); steps.push({ from: p.u, to: u, e: p.e }); u = p.u; }
  steps.reverse();
  const segs = [];
  for (const s of steps) {
    const a = nodes.get(s.from), b = nodes.get(s.to);
    if(s.e.info.outer) {segs.push({...s.e.info,type:'outer',time:Math.round(s.e.w)}); continue;}
    if (s.e.info.transfer) { segs.push({ type: 'transfer', station: a.s, fromLine: a.l, toLine: b.l, time: Math.round(s.e.w) }); continue; }
    const last = segs[segs.length - 1];
    if (last && last.type === 'ride' && last.lineId === s.e.info.lineId && last.dir === s.e.info.dir) { last.to = b.s; last.stations.push(b.s); last.time += s.e.w; }
    else { const L = net.lineById.get(s.e.info.lineId); segs.push({ type: 'ride', lineId: L.id, dir: s.e.info.dir, from: a.s, to: b.s, stations: [a.s, b.s], time: s.e.w, toward: net.byId.get(s.e.info.dir > 0 ? L.lastId : L.firstId).name }); }
  }
  segs.forEach(s => { s.time = Math.round(s.time); });
  return { time: Math.round(elapsed.get(end)), segments: segs };
}

// 正常规划、乘过站后重算，共用相同的换乘与等车时长。
export function metroLegs(route) {
  const wait = Math.max(0, route.time - route.segments.reduce((sum, s) => sum + s.time, 0));
  let first = true;
  return route.segments.flatMap(s => {
    if (s.type === 'outer') return [
      {type:'metroOut', station:s.from.sid, entrance:s.from.label, time:EXIT_T},
      {type:'walk',from:s.from.point,to:s.to.point,toName:'出站换乘 '+s.to.line+'号线 '+s.to.label, dist:s.metres, time:s.metres/WALK_V},
      {type:'metroIn', station:s.to.sid, entrance:s.to.label, time:Math.max(ENTER_T,s.time-EXIT_T-s.metres/WALK_V)},
    ];
    if (s.type === 'transfer') return { ...s };
    const w = first ? wait : 0; first = false;
    return { ...s, type: 'metro', stations: s.stations.slice(), ride: s.time, wait: w, time: s.time + w };
  });
}

// ---------------------------------------------------------------------------- 公交（直达 / 一次换乘）
export class BusPlanner {
  constructor(city) {
    this.city = city;
    this._dirs = new Map(); this._geo = new Map();
    this.stops = (city.stops || []).filter(s => s && Array.isArray(s.lines) && s.lines.length);
    this._byLineStop = null;
  }
  stopName(id) { return this.city.stops?.[id]?.name || '未知站点'; }
  /** 修复轮 1：这条线此刻是否在运营时间内。getTimeOfDay 由手机设置（没设置时一律算在运营） */
  running(line) { let h = null; try { h = this.getTimeOfDay ? this.getTimeOfDay() : null; } catch (_) { h = null; } return lineInService(line, h); }
  dirsOf(line) {
    if (this._dirs.has(line.id)) return this._dirs.get(line.id);
    const out = [];
    const add = (ids, rev) => {
      if (!Array.isArray(ids) || ids.length < 2) return;
      const index = new Map(); ids.forEach((id, i) => { if (!index.has(id)) index.set(id, i); });
      out.push({ line, rev, stopIds: ids, index, endName: loopDirection(line, rev) || this.stopName(ids[ids.length - 1]) });
    };
    add(line.stops, false);
    if (line.stopsBack?.length) add(line.stopsBack, true);
    this._dirs.set(line.id, out);
    return out;
  }
  geo(line, rev) {
    const k = `${line.id}:${rev ? 1 : 0}`;
    if (this._geo.has(k)) return this._geo.get(k);
    let g = null; try { g = this.city.routeGeometry ? this.city.routeGeometry(line, rev) : null; } catch (_) { g = null; }
    if (!g) g = { points: [], stopAt: [], length: 0 };
    g._sOf = new Map(); for (const a of g.stopAt || []) if (!g._sOf.has(a.stopId)) g._sOf.set(a.stopId, a.s);
    this._geo.set(k, g);
    return g;
  }
  rideInfo(dir, fromId, toId) {
    const i0 = dir.index.get(fromId), i1 = dir.index.get(toId);
    if (i0 == null || i1 == null) return null;
    // 场站排班的环线只再停一次首站，乘客必须在这里下车。
    if (i1 > i0) return { stops:i1-i0, stopIds:dir.stopIds.slice(i0,i1+1) };
    if (!dir.line.loop || i1 !== 0 || !i0) return null;
    const ids = [...dir.stopIds.slice(i0), toId];
    return { stops: ids.length-1, stopIds:ids };
  }
  boarding(dir, stop, elapsed) {
    const { line, rev, index } = dir, i = index.get(stop);
    if (!Number.isFinite(this.now)) return { wait:this.wait(line,rev), waitSource:'班距' };
    const g = this.geo(line,rev), scale = this.timeScale, ready = this.now + elapsed * scale;
    // 远端班次按调度投影计算站点偏移。已出现的实车以本趟位置覆盖对应计划。
    const start = g.stopAt[0]?.s || 0;
    const end = line.loop ? g.length : (g.stopAt.at(-1)?.s || 0) - start;
    const distance = (g._sOf.get(stop) ?? start) - start;
    if (dir.duration==null) {
      const legs = rev ? line.legsBack || line.legs : line.legs;
      const length = (legs||[]).reduce((n,l)=>n+(this.city.edges?.[l.edge]?.length||0),0) || g.length || 0;
      dir.duration = fleetRunSeconds(length,dir.stopIds.length)*1.25;
    }
    const run=dir.duration;
    const offset = i && end>0 ? run * Math.max(0,distance)/end : 0;
    const fleet = this.buses.filter(b=>b.lineId===line.id && !!b.rev===rev);
    const live = fleet.length && stopPredictions(fleet,line,rev,{...g,loop:false},stop).find(a=>
      !a.closing && a.sec>=elapsed && (!a.bus.courseStops ||
      a.bus.courseStops.slice(a.bus.stopIdx||0,-1).some(x=>x.stopId===stop)));
    let best = live ? {wait:live.sec-elapsed,waitSource:'实时'} : null;
    const table = busTimetable(line,rev);
    const target = ready-offset;
    for (const day of [Math.floor(target/86400)-1,Math.floor(target/86400)]) {
      for (const t of table) {
        const dep = day*86400+t, delta=dep-target;
        if(delta < -1e-6) continue;
        // 不能把明早或晚高峰的头班车当作当前运营窗口的续班。
        if (!serviceHours(line).some(([open,close]) =>
          target>=day*86400+open*3600 && dep<day*86400+close*3600)) break;
        if(fleet.some(b=>Number.isFinite(b.departure)&& (b.departure-dep)%86400===0))continue;
        const wait=Math.max(0,delta/scale);
        if(!best || wait<best.wait) best={wait,waitSource:'班表'};
        break;
      }
    }
    return best;
  }
  /** 乘车时间估算：路线距离 / 7 m/s + 每站 20 s；候车 = 发车间隔一半 */
  rideTime(dir, fromId, toId, stops) {
    const g = this.geo(dir.line, dir.rev);
    const a = g._sOf.get(fromId), b = g._sOf.get(toId);
    let dist = a != null && b != null ? b - a : NaN;
    if (dir.line.loop && dist < 0) dist += g.length || 0;
    if (!(dist > 0)) { const A = this.city.stops[fromId], B = this.city.stops[toId]; dist = A && B ? hyp(A.x, A.z, B.x, B.z) * 1.35 : stops * 450; }
    return { ride: dist / BUS_V + stops * BUS_DWELL, dist };
  }
  wait(line, rev) {
    return busHeadway(line, this.getTimeOfDay?.() ?? 12, this.timeScale, rev) / 2;
  }
  seg(dir, fromId, toId, info, elapsed=0) {
    const t = this.rideTime(dir, fromId, toId, info.stops);
    const option = this.boarding(dir,fromId,elapsed);
    if (!option) return null;
    const {wait,waitSource} = option;
    return { type: 'bus', lineId: dir.line.id, rev: dir.rev, fromStopId: fromId, toStopId: toId, stops: info.stops, stopIds: info.stopIds,
      directionName: dir.endName, waitSource, wait, ride: t.ride, dist: t.dist, time: wait + t.ride };
  }
  /** 直达：每条线路取最优方向 → [{legs:[bus], time}] */
  direct(fromId, toId, max = 3, elapsed=0) {
    if (fromId === toId) return [];
    const out = [];
    for (const line of this.city.lines || []) {
      if (!Number.isFinite(this.now) && !this.running(line)) continue;
      let best = null;
      for (const dir of this.dirsOf(line)) {
        const info = this.rideInfo(dir, fromId, toId); if (!info) continue;
        const s = this.seg(dir, fromId, toId, info,elapsed); if(!s)continue;
        if (!best || s.time < best.time) best = s;
      }
      if (best) out.push({ legs: [best], time: best.time });
    }
    return out.sort((a, b) => a.time - b.time).slice(0, max);
  }
  /** 一次换乘（同站换乘），最优 1 个 */
  transfer(fromId, toId, elapsed=0) {
    if (fromId === toId) return null;
    const A = [], B = [];
    for (const line of this.city.lines || []) { if (!Number.isFinite(this.now) && !this.running(line)) continue; for (const dir of this.dirsOf(line)) { if (dir.index.has(fromId)) A.push(dir); if (dir.index.has(toId)) B.push(dir); } }
    let best = null;
    for (const a of A) for (const b of B) {
      if (a.line.id === b.line.id) continue;
      const bSet = b.index;
      for (const cid of a.stopIds) {
        if (!bSet.has(cid) || cid === fromId || cid === toId) continue;
        const r1 = this.rideInfo(a, fromId, cid), r2 = this.rideInfo(b, cid, toId);
        if (!r1 || !r2) continue;
        if (best && r1.stops + r2.stops > best.stopsN + 6) continue;
        const s1 = this.seg(a, fromId, cid, r1,elapsed); if(!s1)continue;
        const s2 = this.seg(b, cid, toId, r2,elapsed+s1.time+60); if(!s2)continue;
        const time = s1.time + s2.time + 60;
        if (!best || time < best.time) best = { legs: [s1, { type: 'busTransfer', stopId: cid, time: 60 }, s2], time, stopsN: r1.stops + r2.stops };
      }
    }
    return best;
  }
  /** 车站各出入口 300 m 内的公交站（缓存）→ [{q:{stop,d}, e}] */
  entranceStops(S) {
    if (!this._entStops) this._entStops = new Map();
    let v = this._entStops.get(S.id);
    if (!v) { v = []; for (const e of S.entrances) for (const q of this.nearStops(e.x, e.z, 2, 300)) v.push({ q, e }); this._entStops.set(S.id, v); }
    return v;
  }
  /** 离点最近的若干站（同名站台合并） */
  nearStops(x, z, n = 3, maxD = 800) {
    const seen = new Set(), out = [];
    for (const it of this.stops.map(s => ({ stop: s, d: hyp(x, z, s.x, s.z) })).filter(q => q.d <= maxD).sort((a, b) => a.d - b.d)) {
      const k = it.stop.name || '#' + it.stop.id; if (seen.has(k)) continue; seen.add(k); out.push(it);
      if (out.length >= n) break;
    }
    return out;
  }
}

// ---------------------------------------------------------------------------- 混合出行规划
const _bpCache = new WeakMap();
export function busPlanner(city) { let b = _bpCache.get(city); if (!b) { b = new BusPlanner(city); _bpCache.set(city, b); } return b; }

export function tripSummary(kind, legs) {
  legs = legs.filter(l => !(l.type === 'walk' && l.dist < 1));
  const time = legs.reduce((t, l) => t + (l.time || 0), 0);
  const walkDist = legs.filter(l => l.type === 'walk').reduce((t, l) => t + l.dist, 0);
  const busLines = legs.filter(l => l.type === 'bus').map(l => l.lineId);
  const metroLines = legs.filter(l => l.type === 'metro').map(l => l.lineId);
  const sig = legs.filter(l => l.type === 'bus' || l.type === 'metro').map(l => (l.type === 'bus' ? 'b' : 'm') + l.lineId).join('>') || 'walk';
  return { kind, legs, time, walkDist, busLines, metroLines, sig, tag: '' };
}

function walkLeg(from, to, toName, note) {
  const straight = hyp(from.x, from.z, to.x, to.z);
  return { type: 'walk', from: { x: from.x, z: from.z }, to: { x: to.x, z: to.z }, toName: toName || '', note: note || '', dist: straight * WALK_DETOUR, time: walkTime(straight) };
}

/**
 * planTrips(city, {from:{x,z}, dest:{x,z,name, stopId?, stationId?}, ops?, max?})
 * → [{kind:'walk'|'bus'|'metro'|'mix', tag, legs, time(s), walkDist(m), busLines:[id], metroLines:[id], sig}]
 * 按总时间排序；同一组合（线路序列）只保留一个；有地铁方案时保证至少列出一个。
 */
export function planTrips(city, o) {
  const from = o.from, dest = o.dest, ops = o.ops || null, max = o.max || 5;
  const net = metroNet(city), bp = busPlanner(city);
  const hour = o.hour ?? ops?.hour;
  bp.timeScale = Math.min(4, Math.max(1,o.timeScale || 4));
  bp.now = o.busNow ?? hour*3600;
  bp.buses = o.buses || [];
  bp.getTimeOfDay = Number.isFinite(hour) ? () => hour : null;      // 修复轮 1：不在运营时间的公交线不参与方案
  const rc = o.routeCache || new Map();
  const all = [];
  const rail = (city.transferHubs || city.railHubs)?.some(h => hyp(h.x, h.z, dest.x, dest.z) < .5 || hyp(h.x, h.z, from.x, from.z) < 4);
  // 过街、铁路出入口、地铁接驳均可能改变抵达站台的时间。逐段复核，避免不同方案互相改写。
  const push = (kind, legs) => {
    const checked = [];
    let elapsed = 0;
    for (let l of legs) {
      l = rail ? railWalkLeg(city,l,WALK_V) : airportWalkLeg(city,l,WALK_V);
      if (l.type === 'bus') {
        const dir=bp.dirsOf(city.lines[l.lineId]).find(d=>d.rev===!!l.rev);
        const info=dir && bp.rideInfo(dir,l.fromStopId,l.toStopId);
        if (!info) return;
        const segment=bp.seg(dir,l.fromStopId,l.toStopId,info,elapsed);
        if (!segment) return;
        l={...l,...segment};
      }
      checked.push(l);
      elapsed+=l.time||0;
    }
    all.push(tripSummary(kind,checked));
  };
  const directD = hyp(from.x, from.z, dest.x, dest.z);
  if (directD < 1) return [];
  // 1) 步行
  if (directD < 4000) push('walk', [walkLeg(from, dest, dest.name)]);

  // 2) 纯公交
  const sStops = bp.nearStops(from.x, from.z, 3, 900);
  let dStops = dest.stopId != null && city.stops[dest.stopId] ? [{ stop: city.stops[dest.stopId], d: hyp(dest.x, dest.z, city.stops[dest.stopId].x, city.stops[dest.stopId].z) }] : bp.nearStops(dest.x, dest.z, 3, 700);
  if (dest.stopId != null) for (const q of bp.nearStops(dest.x, dest.z, 3, 300)) if (!dStops.some(d => d.stop.name === q.stop.name)) dStops.push(q);
  const busChains = (a, b) => { const dt=walkTime(hyp(from.x,from.z,a.x,a.z)); const out = bp.direct(a.id, b.id, 3,dt); const t = bp.transfer(a.id, b.id,dt); if (t) out.push(t); return out; };
  for (const s of sStops) for (const d of dStops) {
    if (s.stop.id === d.stop.id || s.stop.name === d.stop.name) continue;
    for (const ch of busChains(s.stop, d.stop)) {
      push('bus', [walkLeg(from, s.stop, s.stop.name), ...ch.legs, walkLeg(d.stop, dest, dest.name)]);
    }
  }

  // 已在一个站台附近时，对比实际横道绕行；不能把对向同名站画成一条穿过隔离带的直线。
  const start = sStops[0], end = dStops[0];
  if (start?.d <= 8 && end?.d <= 8 && Number.isFinite(hour)) {
    const choice = platformAccess(city).choose(start.stop.id, end.stop.id, bp.now / 3600, {
      timeScale: bp.timeScale, fixed: false, getGeo: (line, rev) => bp.geo(line, rev),
    });
    if (choice && (choice.access || choice.egress)) {
      const crossingLeg = r => ({ type: 'walk', crossing: r, from: r.points[0], to: r.points.at(-1),
        toName: city.stops[r.to].name, dist: r.dist, time: r.time });
      const chain = [walkLeg(from, start.stop, start.stop.name)];
      if (choice.access) chain.push(crossingLeg(choice.access));
      chain.push(choice.bus);
      if (choice.egress) chain.push(crossingLeg(choice.egress));
      chain.push(walkLeg(end.stop, dest, dest.name));
      push('bus', chain);
    }
  }

  // 3) 地铁（含公交接驳）
  const lastTrains = !inService(ops?.hour) && ops?.trains?.some(t => !t.withdraw && !t.closingService && t.stopIdx > 0);
  if (net && (inService(hour) || lastTrains)) {
    // 进站方式：步行到附近车站 / 公交到车站附近（直达，必要时一次换乘）
    const walkEnts = (x, z) => { let r = nearestEntrances(net, x, z, 3, 3200); if (!r.length) r = nearestEntrances(net, x, z, 1); return r; };
    const access = [];
    for (const n of walkEnts(from.x, from.z)) access.push({ sid: n.station.id, legs: [walkLeg(from, n.e, `${stationLabel(n.station.name)} ${n.e.label}`)], ent: n.e, wd: n.d });
    const egress = [];
    const destSid = dest.stationId;
    for (const n of walkEnts(dest.x, dest.z)) egress.push({ sid: n.station.id, ent: n.e, legs: [walkLeg(n.e, dest, dest.name)], wd: n.d });
    if (destSid != null && !egress.some(q => q.sid === destSid)) { const b = bestEntrance(net, destSid, dest.x, dest.z); if (b) egress.push({ sid: destSid, ent: b.e, legs: [walkLeg(b.e, dest, dest.name)], wd: b.d }); }
    // 公交接驳：stopList 中的公交站 ↔ 车站出入口 300 m 内的公交站。toward=true 表示坐公交去车站
    const feed = (stopList, toward, px, pz) => {
      const res = new Map();
      const tryChain = (S, stopIt, q, e, chain) => {
        if (!chain) return;
        const t = chain.time + walkTime(q.d) + walkTime(stopIt.d);
        const cur = res.get(S.id);
        if (!cur || t < cur.t) res.set(S.id, { t, chain, q, e, S, st: stopIt });
      };
      for (const S of net.stations) for (const { q, e } of bp.entranceStops(S)) for (const it of stopList) {
        if (q.stop.id === it.stop.id) continue;
        tryChain(S, it, q, e, toward ? bp.direct(it.stop.id, q.stop.id, 1,walkTime(it.d))[0] : bp.direct(q.stop.id, it.stop.id, 1)[0]);
      }
      // 没有直达接驳：对最近的几座车站试一次换乘
      if (!res.size) {
        const cand = net.stations.map(S => ({ S, d: hyp(px, pz, S.x, S.z) })).sort((a, b) => a.d - b.d).slice(0, 5);
        const it = stopList[0];
        for (const { S } of cand) for (const { q, e } of bp.entranceStops(S).slice(0, 2)) {
          if (q.stop.id === it.stop.id) continue;
          tryChain(S, it, q, e, toward ? bp.transfer(it.stop.id, q.stop.id,walkTime(it.d)) : bp.transfer(q.stop.id, it.stop.id));
        }
      }
      return [...res.values()].sort((a, b) => a.t - b.t);
    };
    if (sStops.length && directD > 2500) {
      const walkSet = new Set(access.map(a => a.sid));
      for (const f of feed(sStops.slice(0, 2), true, from.x, from.z).filter(f => !walkSet.has(f.S.id) || access.find(a => a.sid === f.S.id).wd > 1200).slice(0, 3)) {
        access.push({ sid: f.S.id, ent: f.e, legs: [walkLeg(from, f.st.stop, f.st.stop.name), ...f.chain.legs, walkLeg(f.q.stop, f.e, `${stationLabel(f.S.name)} ${f.e.label}`)], bus: true });
      }
    }
    if (dStops.length && directD > 2500) {
      const walkSet = new Set(egress.map(a => a.sid));
      for (const f of feed(dStops.slice(0, 2), false, dest.x, dest.z).filter(f => !walkSet.has(f.S.id) || egress.find(a => a.sid === f.S.id).wd > 1200).slice(0, 3)) {
        egress.push({ sid: f.S.id, ent: f.e, legs: [walkLeg(f.e, f.q.stop, f.q.stop.name), ...f.chain.legs, walkLeg(f.st.stop, dest, dest.name)], bus: true });
      }
    }
    for (const a of access) for (const g of egress) {
      if (a.sid === g.sid) continue;
      const r = metroRoute(city, ops, a.sid, g.sid, rc);
      if (!r || !r.segments.length) continue;
      const legs = [...a.legs, { type: 'metroIn', station: a.sid, entrance: a.ent.label, time: ENTER_T }, ...metroLegs(r)];
      // 换乘段的时间已含换乘后候车，第一段乘车时间含首次候车
      legs.push({ type: 'metroOut', station: g.sid, entrance: g.ent.label, time: EXIT_T });
      legs.push(...g.legs);
      // 末班窗口：到达站台已过末班时刻时，仅采用实际仍可赶上的在途车；
      // 不用“平均等半个车隔”在停运后虚构列车或换乘。
      let elapsed = 0, possible = true;
      for (const l of legs) {
        if (l.type === 'metro' && Number.isFinite(hour)) {
          const fl = firstLastAt(net, ops, l.lineId, l.from, l.dir);
          if (!inService(hour) || (fl && hour + elapsed / 3600 > fl.last)) {
            const arrivals = ops?.nextArrivals?.(l.from, l.lineId, l.dir) || [];
            const nx = arrivals.find(a => a.eta >= elapsed);
            if (!nx) { possible = false; break; }
            l.wait = nx.eta - elapsed;
            l.time = l.wait + l.ride;
          }
        }
        elapsed += l.time || 0;
      }
      if (possible) push(a.bus || g.bus ? 'mix' : 'metro', legs);
    }
  }

  // 兜底：什么都没有时给出步行方案
  if (!all.length) push('walk', [walkLeg(from, dest, dest.name)]);
  // 排序、去重、保证多样性；明显更慢（> 最优 1.8 倍且多 15 分钟以上）的方案不列出
  all.sort((a, b) => a.time - b.time);
  const tBest = all[0].time;
  for (let i = all.length - 1; i > 0; i--) if (all[i].time > tBest * 1.8 && all[i].time - tBest > 900) all.splice(i, 1);
  const seen = new Set(), out = [];
  for (const p of all) { if (seen.has(p.sig)) continue; seen.add(p.sig); out.push(p); }
  let picked = out.slice(0, max);
  const best = (k) => out.find(p => p.kind === k);
  for (const k of ['metro', 'bus']) {
    const b = best(k);
    if (b && !picked.includes(b) && b.time < picked[0].time * 2.2) {
      if (picked.length < max) picked.push(b); else picked[picked.length - 1] = b;
      picked.sort((a, c) => a.time - c.time);
    }
  }
  // 步行太久的方案不推荐（> 40 分钟且有更快的）
  picked = picked.filter((p, i) => i === 0 || !(p.kind === 'walk' && p.time > 2400));
  for (const p of picked) p.tag = p.kind === 'walk' ? '步行' : p.kind === 'metro' ? '地铁' : p.kind === 'mix' ? '地铁+公交' : p.legs.some(l => l.crossing) ? '过街直达' : p.legs.some(l => l.type === 'busTransfer') ? '换乘' : '直达';
  if (picked[0]) picked[0].fastest = true;
  return picked;
}
