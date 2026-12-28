import { visitSites, entryHeight, entryBlocked } from './visit_sites.js';
// 游览模式的城市空间查询（不依赖 three）：地面高度（车行道 / 人行道 / 桥面）、
// 静态碰撞（建筑地块 / 水域 / 地标 / 桥栏 / 城市边界）、相机射线、斑马线 / 站点 / 地铁口查询
import { publicHalls, hallLocal } from '../hub_layout.js';
import { clamp, toLocal, circleObb } from './util.js';
import { edgeSample, roadBarriers, heightOverlap } from '../road_vehicle.js';
import { KIOSK } from '../metro/render_track.js';
import { TOWER, towerHeading } from '../metro/walk.js';
import {tramPedSurface} from '../tram/ped_access.js';

export const SIDEWALK_Y = 0.15;     // 人行道顶面（city_roads.js walk.box 高 0.15）
export const BRIDGE_WALK_Y = 0.2;   // 桥上人行道（bridgeDeck 高 0.2）

export class WorldQuery {
  constructor(city) {
    this.city = city;
    this._buildLots();
    this._buildEdges();
    this._buildPoints();
  }

  // ---------------- 索引 ----------------
  _grid(cell) { return { cell, map: new Map(), key: (i, j) => i * 100003 + j }; }
  _gadd(G, x0, z0, x1, z1, item) {
    const c = G.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(z0 / c); j <= Math.floor(z1 / c); j++) {
      const k = G.key(i, j); let a = G.map.get(k); if (!a) G.map.set(k, a = []); a.push(item);
    }
  }
  _gget(G, x, z) { return G.map.get(G.key(Math.floor(x / G.cell), Math.floor(z / G.cell))) || EMPTY; }
  _gnear(G, x, z, r, out = []) {
    out.length = 0; const c = G.cell, seen = new Set();
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
      const a = G.map.get(G.key(i, j)); if (a) for (const o of a) if (!seen.has(o)) { seen.add(o); out.push(o); }
    }
    return out;
  }
  _buildLots() {
    this.lots = this._grid(40);
    const index = l => {
      if (!(l.h > 0)) return;
      const rad = Math.hypot(l.w, l.d) / 2 + 1;
      l._c = Math.cos(l.rot || 0); l._s = Math.sin(l.rot || 0);
      this._gadd(this.lots, l.x - rad, l.z - rad, l.x + rad, l.z + rad, l);
    };
    this.publicHalls = publicHalls(this.city);
    const station = l => {
      const hall = this.publicHalls.find(h=>h.shell===l);
      if (!hall) return index(l);
      // Cars and bikes still see the original footprint. Only pedestrians and
      // the camera see the cut-out shell, lintels and individual fixtures.
      index({...l, vehicleOnly:true});
      for (const v of hall.solids) index(v);
    };
    for (const l of this.city.buildingLots || []) index(l);
    for (const hub of this.city.railHubs || []) for (const l of hub.solids) station(l);
    for (const l of this.city.airport?.solids || []) station(l);
    for (const yard of this.city.busDepots || []) for (const l of yard.solids) index(l);
  }
  _buildEdges() {
    const city = this.city;
    this.edges = this._grid(40);
    for (const e of city.edges) {
      if (e.removed) continue;
      const A = city.nodes[e.a], B = city.nodes[e.b];
      const hw = city.edgeHalfWidth(e), sw = this.swOf(e), pad = hw + Math.max(sw, 4) + 2;
      e._hw = hw; e._sw = sw;
      // 沿边分段登记，避免长边的包围盒过大
      const n = Math.max(1, Math.ceil(e.length / 40));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const ax = A.x + (B.x - A.x) * t0, az = A.z + (B.z - A.z) * t0, bx = A.x + (B.x - A.x) * t1, bz = A.z + (B.z - A.z) * t1;
        this._gadd(this.edges, Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad, e);
      }
    }
    this.nodes = this._grid(40);
    for (const n of city.nodes) {
      if (n.edges.length < 2) continue;
      const r = city.nodeRadius(n) + 2;
      this._gadd(this.nodes, n.x - r, n.z - r, n.x + r, n.z + r, n);
    }
  }
  _buildPoints() {
    const city = this.city;
    this.cws = this._grid(40);
    for (const cw of city.crosswalks || []) { const r = cw.len / 2 + 4; this._gadd(this.cws, cw.x - r, cw.z - r, cw.x + r, cw.z + r, cw); }
    this.stops = this._grid(50);
    for (const st of city.stops) this._gadd(this.stops, st.x, st.z, st.x, st.z, st);
    this.ents = this._grid(50);
    for (const S of (city.metro && city.metro.stations) || []) S.entrances.forEach((en, i) => this._gadd(this.ents, en.x, en.z, en.x, en.z, { station: S, idx: i, ent: en }));
    const rail = new Set((city.railHubs || []).map(h => h.id));
    this.visits = visitSites(city);
    this.lms = (city.landmarks || []).filter(l => l.res && !rail.has(l.id)).map(l => ({ l, c: Math.cos(l.rot || 0), s: Math.sin(l.rot || 0) }));
    this._buildMetroSolids();
  }
  // 地铁出入口亭 / 高架站楼梯塔：步行碰撞体 + “走进去即进站”的触发区（亭局部 a 沿亭前向，b 向右）
  _buildMetroSolids() {
    this.msol = this._grid(40); this.mtrig = this._grid(40);
    const obb = (e, a0, a1, b0, b1) => { const h = e._h, ac = (a0 + a1) / 2, bc = (b0 + b1) / 2, fx = Math.sin(h), fz = Math.cos(h); return { x: e.x + fx * ac - fz * bc, z: e.z + fz * ac + fx * bc, h, len: a1 - a0, wid: b1 - b0 }; };
    for (const S of (this.city.metro && this.city.metro.stations) || []) S.entrances.forEach((e0, i) => {
      const list = [], e = { ...e0, _h: e0.stair ? towerHeading(e0, S) : e0.h };
      let trig;
      if (e.stair) {
        const T = TOWER, d = T.doorOut;
        list.push(obb(e, T.a0 + 0.6, T.a1, -T.hb, T.hb), obb(e, T.a0, T.a0 + 0.6, -T.hb, d[0] - 0.05), obb(e, T.a0, T.a0 + 0.6, d[1] + 0.05, T.hb));
        trig = { a0: T.a0 - 0.05, a1: T.a0 + 0.6, b: d[1] - 0.12 };
      } else {
        list.push(obb(e, -5.4, KIOSK.f1 - 0.05, -2.8, 2.8), obb(e, KIOSK.f1 - 0.05, 4.75, -2.8, -2.05), obb(e, KIOSK.f1 - 0.05, 4.75, 2.05, 2.8));
        const sp = -(e.face || 1) * 1.6; list.push(obb(e, 5.45, 5.75, sp - 0.15, sp + 0.15));
        trig = { a0: KIOSK.f1 + 0.05, a1: 4.95, b: 1.95 };
      }
      for (const o of list) { const r = Math.hypot(o.len, o.wid) / 2 + 1; this._gadd(this.msol, o.x - r, o.z - r, o.x + r, o.z + r, o); }
      this._gadd(this.mtrig, e.x - 8, e.z - 8, e.x + 8, e.z + 8, { station: S, idx: i, ent: e0, h: e._h, ...trig });
    });
  }
  /** 推出地铁出入口亭 / 楼梯塔 */
  pushOutMetro(x, z, r = 0.4) {
    let hit = false;
    for (const o of this._gget(this.msol, x, z)) { const c = circleObb(x, z, r, o); if (c) { x += c.nx * c.depth; z += c.nz * c.depth; hit = true; } }
    return { x, z, hit };
  }
  /** 站在出入口亭开口内 / 楼梯塔门内：返回 {station, idx, ent} 或 null */
  metroEntryAt(x, z, y = 0) {
    if (Math.abs(y) > 1.1) return null;
    for (const t of this._gget(this.mtrig, x, z)) {
      const l = toLocal(t.ent.x, t.ent.z, t.h, x, z);
      if (l.f >= t.a0 && l.f <= t.a1 && Math.abs(l.r) <= t.b) return t;
    }
    return null;
  }
  /** 人行道宽度（与 city_roads.js 的绘制规则一致）：封闭路/郊外路无人行道，桥为 3 m */
  swOf(e) {
    if (e.closed) return 0;
    if (e.bridge) return 3;
    if (e.outer) return 0;
    return e.sw || this.city.sidewalk || 6;
  }

  // ---------------- 地面 ----------------
  /**
   * 地面类型与顶面高度。kind: road | walk | bridge | rail | ground
   * road 也包含路口铺装与斑马线；walk 为人行道/路口转角；rail 为桥栏杆（不可通行）
   */
  surface(x, z, y = 0, edgeHint = null) {
    const tramWalk=tramPedSurface(this.city,x,z,y);if(tramWalk)return tramWalk;
    if(y < 3) for(const site of this.visits) {
      if(site.highrise || Math.abs(x-site.x)>160 || Math.abs(z-site.z)>160) continue;
      const local = site.local({x,z}), radius = site.tv ? 60 : site.wood ? 27 : 37;
      if(Math.abs(local.x)<radius && Math.abs(local.z)<radius)
        return {kind:'walk', y:entryHeight(site,local.x,local.z), pitch:0};
    }
    if (Math.abs(y)<1.1) for (const h of this.publicHalls) {
      if(Math.abs(x-h.x)>46 || Math.abs(z-h.z)>46) continue;
      const v=hallLocal(h,{x,z});
      if(Math.abs(v.x)<=32 && v.z>=-h.depth && v.z<=26)
        return {kind:'walk',y:v.z<=2?h.ground:(h.air?.105:.12),pitch:0,hall:h.id};
    }
    const city = this.city, candidates = [];
    const hint = typeof edgeHint === 'object' ? edgeHint?.edge : edgeHint;
    for (const e of this._gget(this.edges, x, z)) {
      const A = city.nodes[e.a], rx = x - A.x, rz = z - A.z;
      const along = rx * e.dir.x + rz * e.dir.z;
      if (along < -1 || along > e.length + 1) continue;
      const lat = -rx * e.dir.z + rz * e.dir.x, alat = Math.abs(lat), hw = e._hw;
      const sample = edgeSample(city, e, along / e.length);
      // Only surfaces reachable by a small vertical step; a projected bridge is not ground.
      if (Math.abs(sample.y - y) > 1.1) continue;
      let kind, offset = 0;
      if (alat <= hw) kind = 'road';
      else if (e.gradeSep || e.elevated || e.ramp) {
        if (alat <= hw + 1.0) {
          const mergeGap = (city.nodes[e.a].edges.length > 2 && along < 16) || (city.nodes[e.b].edges.length > 2 && e.length - along < 16);
          kind = mergeGap ? 'road' : 'rail';
        }
      } else if (e.bridge) {
        if (alat <= hw + 2.75) { kind = 'bridge'; offset = BRIDGE_WALK_Y; }
        else if (alat <= hw + 3.3) kind = 'rail';
      } else if (e._sw > 0 && alat <= hw + e._sw) { kind = 'walk'; offset = SIDEWALK_Y; }
      if (kind) candidates.push({ kind, ...sample, y: sample.y + offset, e, lat, along,
        score: Math.abs(sample.y - y) * 5 + (e.id === hint ? -2 : 0) + (kind === 'road' ? 0 : 0.2) });
    }
    if (candidates.length) { candidates.sort((a,b) => a.score - b.score); return candidates[0]; }
    for (const n of this._gget(this.nodes, x, z)) {
      if (Math.abs((n.y || 0) - y) > 1.1 || n.outer) continue;
      if (Math.hypot(x - n.x, z - n.z) > city.nodeRadius(n)) continue;
      const hasWalk = n.edges.some(id => this.swOf(city.edges[id]) > 0 && !city.edges[id].bridge);
      return { kind: hasWalk ? 'walk' : 'road', y: (n.y || 0) + (hasWalk ? SIDEWALK_Y : 0), pitch: 0, node: n };
    }
    // The airport connector is explicit ground-level pavement, not incidental
    // turf. Citywide fast reject; existing road/deck surfaces always take priority.
    const apron = city.airport?.brtPavement;
    if (Math.abs(y)<.9 && apron && x>=apron.minX && x<=apron.maxX && z>=apron.minZ && z<=apron.maxZ)
      for (const v of apron.segments) {
        const dx=x-v.x,dz=z-v.z,t=Math.max(0,Math.min(1,(dx*v.dx+dz*v.dz)/v.len2));
        if ((dx-v.dx*t)**2+(dz-v.dz*t)**2<=2.25) return {kind:'walk',y:.08,pitch:0};
      }
    // An actor already on a deck must not fall/teleport to a lower projected layer.
    return Math.abs(y) > 1.1 ? { kind: 'void', y, pitch: 0 } : { kind: 'ground', y: 0, pitch: 0 };
  }
  groundY(x, z, y = 0, edgeHint = null) { return this.surface(x, z, y, edgeHint).y; }

  // ---------------- 静态碰撞 ----------------
  /** 把半径 r 的圆推出建筑地块，限制在城市边界内；返回 {x,z,hit} */
  pushOutLots(x, z, r = 0.4, y = 0, vehicle = false) {
    let hit = false;
    for (const l of this._gget(this.lots, x, z)) {
      if (vehicle ? l.walkOnly : l.vehicleOnly) continue;
      if (!heightOverlap({y, height: 1.8}, {y: l.y || 0, height: l.h})) continue;
      const c = l._c, s = l._s;
      const dx = x - l.x, dz = z - l.z;
      let lx = dx * c - dz * s, lz = dx * s + dz * c;
      const hw = l.w / 2 + r, hd = l.d / 2 + r;
      if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) continue;
      const px = hw - Math.abs(lx), pz = hd - Math.abs(lz);
      if (px < pz) lx += Math.sign(lx || 1) * px; else lz += Math.sign(lz || 1) * pz;
      x = l.x + lx * c + lz * s; z = l.z - lx * s + lz * c; hit = true;
    }
    const b = this.city.bounds;
    if (b) { const nx = clamp(x, b.minX + 5, b.maxX - 5), nz = clamp(z, b.minZ + 5, b.maxZ - 5); if (nx !== x || nz !== z) hit = true; x = nx; z = nz; }
    return { x, z, hit };
  }
  /** 是否落在水面（桥面除外） */
  inWater(x, z, pad = 0.6, y = 0, edgeHint = null) {
    const W = this.city.water; if (!W) return false;
    if (W.dist(x, z) >= pad) return false;
    const s = this.surface(x, z, y, edgeHint);
    return !(s.e && (s.e.bridge || s.y > 0.5) && s.kind !== 'void');
  }
  inLandmark(t, e, pad = 0, n = 0, vehicle = false) {
    if (n > 3) return false;
    for (const { l: a, c: r, s: l } of this.lms) {
      const dx = t - a.x,
        dz = e - a.z;
      if (Math.abs(dx) > 320 || Math.abs(dz) > 320) continue;
      const d = dx * r - dz * l,
        f = dx * l + dz * r,
        u = !vehicle && this.visits.find(p => p.lm === a);
      if (u) {
        const p = u.local({
          x: t,
          z: e,
        });
        if (entryBlocked(u, p.x, p.z, pad)) return true;
        continue;
      }
      if (d > a.res[0][0] - pad && d < a.res[0][1] + pad && f > a.res[1][0] - pad && f < a.res[1][1] + pad)
        return true;
    }
    return false;
  }
  /**
   * 角色移动：从 (ox,oz) 移到 (nx,nz)，半径 r。返回最终 {x,z,blocked}。
   * 先推出建筑，再检查水面 / 桥栏 / 地标（这些按“退回原位”处理，沿轴向滑动）。
   */
  moveCircle(ox, oz, nx, nz, r = 0.4, y = 0, edgeHint = null, vehicle = false) {
    let p = this.pushOutLots(nx, nz, r, y, vehicle);
    if (this.msol && y < 3) { const m = this.pushOutMetro(p.x, p.z, r); if (m.hit) p = { x: m.x, z: m.z, hit: true }; }
    const bad = (x, z) => this.inWater(x, z, 0.6, y, edgeHint) || ['rail', 'void'].includes(this.surface(x, z, y, edgeHint).kind) || this.inLandmark(x, z, r, y, vehicle);
    if (!bad(p.x, p.z)) return { x: p.x, z: p.z, blocked: p.hit };
    if (!bad(p.x, oz)) return { x: p.x, z: oz, blocked: true };
    if (!bad(ox, p.z)) return { x: ox, z: p.z, blocked: true };
    return { x: ox, z: oz, blocked: true };
  }
  /** 地块 OBB 列表（给小汽车物理 collideWith 用） */
  lotObbsNear(x, z, r, out = [], y = 0) {
    out.length = 0;
    for (const l of this._gnear(this.lots, x, z, r, this._tmpL || (this._tmpL = []))) {
      if (l.walkOnly) continue;
      if (Math.abs(l.x - x) > r + l.w + l.d || Math.abs(l.z - z) > r + l.w + l.d) continue;
      out.push({ x: l.x, y: l.y || 0, height: l.h, z: l.z, h: l.rot || 0, len: l.d, wid: l.w, mass: 1e9, static: true, kind: 'building' });
    }
    out.push(...roadBarriers(this.city, x, z, r, y));
    return out;
  }
  /**
   * 相机射线：从 a 到 b（三维），返回首次碰到建筑的参数 t∈[0,1]，没碰到返回 1
   */
  rayLots(ax, ay, az, bx, by, bz) {
    let tMin = 1;
    const list = this._gnear(this.lots, (ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 2, this._tmpR || (this._tmpR = []));
    for (const l of list) {
      if(l.vehicleOnly) continue;
      const c = l._c, s = l._s;
      const lx0 = (ax - l.x) * c - (az - l.z) * s, lz0 = (ax - l.x) * s + (az - l.z) * c;
      const lx1 = (bx - l.x) * c - (bz - l.z) * s, lz1 = (bx - l.x) * s + (bz - l.z) * c;
      const dx = lx1 - lx0, dz = lz1 - lz0, hw = l.w / 2 + 0.25, hd = l.d / 2 + 0.25;
      let t0 = 0, t1 = 1;
      const slab = (p, d, h) => {
        if (Math.abs(d) < 1e-9) return Math.abs(p) <= h;
        let u = (-h - p) / d, v = (h - p) / d; if (u > v) { const w = u; u = v; v = w; }
        t0 = Math.max(t0, u); t1 = Math.min(t1, v); return t0 <= t1;
      };
      if (!slab(lx0, dx, hw) || !slab(lz0, dz, hd)) continue;
      if(l.walkOnly) {
        if(!slab(ay-((l.y||0)+l.h*.5),by-ay,l.h*.5+.3)) continue;
      } else {
        const y = ay + (by - ay) * t0;
        if (y > (l.y || 0) + l.h + 0.3 || y < (l.y || 0) - 0.3) continue;
      }
      if (t0 < tMin) tMin = t0;
    }
    return tMin;
  }

  // ---------------- 点查询 ----------------
  /** 玩家所在斑马线（矩形：沿路 width、横跨 len） */
  crosswalkAt(x, z, pad = 0.4, y = 0) {
    for (const cw of this._gget(this.cws, x, z)) {
      if (Math.abs((cw.y || this.city.nodes[cw.node]?.y || 0) - y) > 1) continue;
      const l = toLocal(cw.x, cw.z, cw.h, x, z);
      if (Math.abs(l.f) <= cw.width / 2 + pad && Math.abs(l.r) <= cw.len / 2 + 0.2) return cw;
    }
    return null;
  }
  /** 附近最近的斑马线（带信号的路口优先），用于 HUD 行人信号提示 */
  nearCrosswalk(x, z, r = 10, y = 0) {
    let best = null, bd = r;
    for (const cw of this._gnear(this.cws, x, z, r, this._tmpC || (this._tmpC = []))) {
      if (Math.abs((cw.y || this.city.nodes[cw.node]?.y || 0) - y) > 1) continue;
      const l = toLocal(cw.x, cw.z, cw.h, x, z);
      const df = Math.max(0, Math.abs(l.f) - cw.width / 2), dr = Math.max(0, Math.abs(l.r) - cw.len / 2 - 6);
      const d = Math.hypot(df, dr);
      if (d < bd) { bd = d; best = cw; }
    }
    return best ? { cw: best, d: bd } : null;
  }
  nearestStop(x, z, r = 15, y = 0) {
    let best = null, bd = r;
    for (const st of this._gnear(this.stops, x, z, r, this._tmpS || (this._tmpS = []))) {
      if (!st.lines || !st.lines.length || Math.abs((st.y || 0) - y) > 1) continue;
      const d = Math.hypot(st.x - x, st.z - z); if (d < bd) { bd = d; best = st; }
    }
    return best ? { stop: best, d: bd } : null;
  }
  nearestMetroEntrance(x, z, r = 5, y = 0) {
    if (Math.abs(y) > 1.1) return null;
    let best = null, bd = r;
    for (const o of this._gnear(this.ents, x, z, r, this._tmpE || (this._tmpE = []))) {
      const d = Math.hypot(o.ent.x - x, o.ent.z - z); if (d < bd) { bd = d; best = o; }
    }
    return best ? { ...best, d: bd } : null;
  }
  metroEntrancesNear(x, z, r, out = []) { return this._gnear(this.ents, x, z, r, out); }
}
const EMPTY = [];
