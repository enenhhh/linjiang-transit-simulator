import { hasBusReverse } from './bus_directions.js';
// 菜单 / 城市通共用的线网地图：Canvas 2D，支持缩放平移、线路高亮、当前位置与导航覆盖
// 地铁层（city.metro 存在时默认显示）：线色线形（地下实线 / 高架白色虚线芯 / 地面与洞口虚线）、车站、换乘站、
// 出入口（放大后）、实时列车（opts.metro.trains）。opts.metro === false 时不画。
import { metroNet } from './transit_plan.js';
const ROAD = { highway: ['#d9a24a', 4.4], expressway: ['#c9b25c', 3.4], arterial: ['#8e9aa4', 3.0], secondary: ['#5f6c78', 2.0], branch: ['#3a4652', 1.1] };
const TAU = Math.PI * 2;
const MAP_FONT = '"Inter Variable", "Noto Sans SC Variable", "Microsoft YaHei", sans-serif';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function bboxOf(points, minSpan = 2200) {
  let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    mnx = Math.min(mnx, p.x); mxx = Math.max(mxx, p.x);
    mnz = Math.min(mnz, p.z); mxz = Math.max(mxz, p.z);
  }
  if (!Number.isFinite(mnx)) return null;
  const span = Math.max(minSpan, mxx - mnx, mxz - mnz) * 1.14;
  const cx = (mnx + mxx) / 2, cz = (mnz + mxz) / 2;
  return { minX: cx - span / 2, maxX: cx + span / 2, minZ: cz - span / 2, maxZ: cz + span / 2 };
}

export class CityMapView {
  /** opt: {maxZoom}（缺省 8） */
  constructor(canvas, city, opt = {}) {
    this.canvas = canvas;
    this.maxZoom = opt.maxZoom || 8;
    this.onTap = null;   // 单击回调 (hit:{x,z,station|null})
    this.city = city || null;
    this.selectedId = null;
    this.selectedIds = null;
    this.hoverId = null;
    this.zoom = 1;
    this.panX = 0;
    this.panZ = 0;
    this.paths = new Map();

    this._fitKey = undefined;
    this._base = null;
    this._lastOpts = {};
    this._pointers = new Map();
    this._drag = null;
    this._pinch = null;
    this._lastTap = null;
    this._raf = 0;
    this._disposed = false;

    this._onWheel = this._onWheel.bind(this);
    this._onDown = this._onDown.bind(this);
    this._onMove = this._onMove.bind(this);
    this._onUp = this._onUp.bind(this);
    this._onDbl = this._onDbl.bind(this);

    // A child map can borrow its live parent’s read-only city geometry.
    // Keep the viewport, selection, paths cache and pointers local to each canvas.
    const parent = opt.baseMap;
    if (this.city && parent?.city === this.city && !parent._disposed && parent.roads) {
      for (const k of ['roads','linePaths','linePathsBack','parks','bounds','water','railByStation','metro']) this[k]=parent[k];
    } else if (this.city) this._build();
    this._bind();
  }

  _bind() {
    const c = this.canvas;
    if (!c) return;
    if (c.style) c.style.touchAction = 'none';
    c.addEventListener('wheel', this._onWheel, { passive: false });
    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onUp);
    c.addEventListener('dblclick', this._onDbl);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    const c = this.canvas;
    if (!c) return;
    c.removeEventListener('wheel', this._onWheel, { passive: false });
    c.removeEventListener('pointerdown', this._onDown);
    c.removeEventListener('pointermove', this._onMove);
    c.removeEventListener('pointerup', this._onUp);
    c.removeEventListener('pointercancel', this._onUp);
    c.removeEventListener('dblclick', this._onDbl);
  }

  _build() {
    const city = this.city;
    this.roads = city.edges.map(e => {
      const A = city.nodes[e.a], B = city.nodes[e.b];
      return A && B ? { A, B, cls: e.cls, closed: e.closed } : null;
    }).filter(Boolean);
    this.linePaths = new Map();
    this.linePathsBack = new Map();
    for (const line of city.lines || []) {
      this.linePaths.set(line.id, this._legPath(line));
      if (hasBusReverse(line)) this.linePathsBack.set(line.id, this._legPath(line, true));
    }
    this.parks = (city.parks || []).map(p => ({ x: p.x, z: p.z, r: p.r }));
    this.bounds = city.bounds;
    this.water = city.water || null;
    this.railByStation = new Map((city.railHubs || []).map(h => [h.sid, h.name]));
    this.metro = city.metro ? metroNet(city) : null;
  }

  _lineLegs(line, reverse = false) {
    if (!reverse || !hasBusReverse(line)) return line.legs || [];
    return line.legsBack?.length ? line.legsBack : (line.legs || []).slice().reverse().map(l => ({ edge: l.edge, dirSign: -l.dirSign }));
  }

  _lineStopIds(line, reverse = false) {
    if (!reverse || !hasBusReverse(line)) return line.stops || [];
    return line.stopsBack?.length ? line.stopsBack : [...(line.stops || [])].reverse();
  }

  _linePath(line, reverse = false) {
    return reverse && hasBusReverse(line) ? (this.linePathsBack.get(line.id) || []) : (this.linePaths.get(line.id) || []);
  }

  _legPath(line, reverse = false) {
    const city = this.city, pts = [];
    for (const leg of this._lineLegs(line, reverse)) {
      const e = city.edges[leg.edge]; if (!e) continue;
      const aId = leg.dirSign > 0 ? e.a : e.b, bId = leg.dirSign > 0 ? e.b : e.a;
      const A = city.nodes[aId], B = city.nodes[bId];
      if (!A || !B) continue;
      const last = pts[pts.length - 1];
      if (!last || Math.abs(last.x - A.x) + Math.abs(last.z - A.z) > 0.5) pts.push({ x: A.x, z: A.z });
      pts.push({ x: B.x, z: B.z });
    }
    if (line.loop && pts.length > 2) pts.push({ ...pts[0] });
    return pts;
  }

  _size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    }
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  _fitKeyOf(opts) {
    if (opts.fitLineId != null) return 'L' + opts.fitLineId + (opts.reverse ? ':R' : ':F');
    const p = opts.fitPoints;
    if (p && p.length) {
      const a = p[0], b = p[p.length - 1];
      return `P${p.length}:${Math.round(a.x)},${Math.round(a.z)},${Math.round(b.x)},${Math.round(b.z)}`;
    }
    return '';
  }

  _fitBounds(opts) {
    // 总览包含外围组团；线路/导航仍使用各自的紧凑视窗。
    let B = this.city.bounds || this.city.core;
    if (opts.fitLineId != null) {
      const line = (this.city.lines || []).find(l => l.id === opts.fitLineId);
      const pts = line ? this._linePath(line, !!opts.reverse).slice() : [];
      if (line) for (const id of this._lineStopIds(line, !!opts.reverse)) { const st = this.city.stops[id]; if (st) pts.push({ x: st.x, z: st.z }); }
      const box = bboxOf(pts);
      if (box) B = box;
    } else if (opts.fitPoints && opts.fitPoints.length) {
      const box = bboxOf(opts.fitPoints, 600);
      if (box) B = box;
    }
    return B;
  }

  _screenPoint(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  _schedule() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.redraw();
    });
  }

  _zoomAt(sx, sy, factor) {
    if (!this._base) this.redraw();
    if (!this._base) return;
    const z = clamp(this.zoom * factor, 0.6, this.maxZoom);
    if (Math.abs(z - this.zoom) < 1e-5) return;
    const { scale, cx, cz, w, h } = this._base;
    const oldScale = scale * this.zoom;
    const wx = cx + this.panX + (sx - w / 2) / oldScale;
    const wz = cz + this.panZ + (sy - h / 2) / oldScale;
    const ns = scale * z;
    this.zoom = z;
    this.panX = wx - cx - (sx - w / 2) / ns;
    this.panZ = wz - cz - (sy - h / 2) / ns;
  }

  _panScreen(dx, dy) {
    if (!this._base) return;
    const sc = this._base.scale * this.zoom;
    this.panX -= dx / sc;
    this.panZ -= dy / sc;
  }

  _pinchState() {
    if (this._pointers.size < 2) return null;
    const it = this._pointers.values();
    const a = it.next().value, b = it.next().value;
    return {
      mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  }

  _onWheel(e) {
    if (!this.city) return;
    e.preventDefault();
    const [sx, sy] = this._screenPoint(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.canvas.clientHeight : 1;
    const factor = Math.exp(-e.deltaY * unit * 0.0014);
    this._zoomAt(sx, sy, factor);
    this._schedule();
  }

  _onDown(e) {
    if (!this.city) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType !== 'mouse') e.preventDefault();
    const [x, y] = this._screenPoint(e);
    try { this.canvas.setPointerCapture?.(e.pointerId); } catch (_) {}
    this._pointers.set(e.pointerId, { x, y, sx: x, sy: y, moved: false, t: performance.now() });
    if (this._pointers.size === 1) {
      this._drag = { id: e.pointerId, x, y };
      this._pinch = null;
    } else if (this._pointers.size === 2) {
      // 双指缩放结束时，即使最后抬起的那根手指没有移动也不算一次选点。
      for (const p of this._pointers.values()) p.moved = true;
      this._drag = null;
      this._pinch = this._pinchState();
    }
  }

  _onMove(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const [x, y] = this._screenPoint(e);
    p.x = x; p.y = y;
    if (Math.hypot(x - p.sx, y - p.sy) > 3) p.moved = true;
    if (this._pointers.size >= 2) {
      const st = this._pinchState();
      if (!st) return;
      if (this._pinch && this._pinch.dist > 4) {
        this._zoomAt(st.mx, st.my, st.dist / this._pinch.dist);
        this._panScreen(st.mx - this._pinch.mx, st.my - this._pinch.my);
      }
      this._pinch = st;
      this._schedule();
    } else if (this._drag && this._drag.id === e.pointerId) {
      const dx = x - this._drag.x, dy = y - this._drag.y;
      if (dx || dy) {
        this._panScreen(dx, dy);
        this._drag.x = x; this._drag.y = y;
        this._schedule();
      }
    }
  }

  _onUp(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    const [x, y] = this._screenPoint(e);
    if (e.type === 'pointerup' && !p.moved && performance.now() - p.t < 300 && this._pointers.size === 1) {
      const now = performance.now();
      if (this._lastTap && now - this._lastTap.t < 320 && Math.hypot(x - this._lastTap.x, y - this._lastTap.y) < 28) {
        this._lastTap = null;
        this.resetView();
      } else {
        this._lastTap = { t: now, x, y };
        if (this.onTap) { try { this.onTap(this.pick(x, y)); } catch (err) { console.warn('[map tap]', err); } }
      }
    }
    try {
      if (this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    } catch (_) {}
    this._pointers.delete(e.pointerId);
    if (this._pointers.size === 1) {
      const [id, q] = this._pointers.entries().next().value;
      this._drag = { id, x: q.x, y: q.y };
    } else {
      this._drag = null;
    }
    if (this._pointers.size < 2) this._pinch = null;
    else this._pinch = this._pinchState();
  }

  _onDbl(e) {
    if (!this.city) return;
    e.preventDefault();
    this.resetView();
  }

  /** 屏幕坐标 → {x, z, station}（14 px 内最近的地铁站） */
  pick(sx, sy) {
    const view = this._view;
    if (!view) return null;
    const n = view.cx + (sx - view.w / 2) / view.scale,
      o = view.cz + (sy - view.h / 2) / view.scale;
    let best = null,
      station = 14;
    if (this.metro && this._metroOn)
      for (const c of this.metro.stations) {
        const h = Math.hypot((c.x - n) * view.scale, (c.z - o) * view.scale);
        if (h < station) {
          station = h;
          best = c;
        }
      }
    if (this._lastOpts?.tram) {
      let c = null;
      for (const h of this._lastOpts.tram.stations) {
        const d = Math.hypot((h.x - n) * view.scale, (h.z - o) * view.scale);
        if (d < station) {
          station = d;
          c = h;
        }
      }
      return {
        x: n,
        z: o,
        station: best,
        tramStation: c,
      };
    }
    return {
      x: n,
      z: o,
      station: best,
    };
  }

  setOpts(opts = {}) {
    const next = { ...this._lastOpts, ...opts };
    if ('selectedIds' in opts && !('selectedId' in opts)) delete next.selectedId;
    this._lastOpts = next;
    this.draw(next);
  }

  redraw() {
    this.draw(this._lastOpts || {});
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panZ = 0;
    this.redraw();
  }

  reset() { this.resetView(); }

  zoomBy(factor) {
    if (!this._base) this.redraw();
    if (!this._base) return;
    this._zoomAt(this._base.w / 2, this._base.h / 2, factor);
    this.redraw();
  }

  focusOn(x, z, zoom = this.zoom) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (!this._base) this.redraw();
    if (!this._base) return;
    this.zoom = clamp(zoom, 0.6, this.maxZoom);
    this.panX = x - this._base.cx;
    this.panZ = z - this._base.cz;
    this.redraw();
  }

  draw(opts = {}) {
    if (!this.city) return;
    this._lastOpts = { ...opts };
    if ('selectedId' in opts) this.selectedId = opts.selectedId;
    else if ('selectedIds' in opts) this.selectedId = null;
    this.selectedIds = Array.isArray(opts.selectedIds) ? opts.selectedIds : null;
    this.hoverId = opts.hoverId ?? null;

    const { ctx, w, h } = this._size();

    const fitKey = this._fitKeyOf(opts);
    if (fitKey !== this._fitKey) {
      this._fitKey = fitKey;
      this.zoom = 1;
      this.panX = 0;
      this.panZ = 0;
    }
    if (opts.resetView) { this.zoom = 1; this.panX = 0; this.panZ = 0; }

    const B = this._fitBounds(opts);
    const pad = 12;
    const spanX = Math.max(1, B.maxX - B.minX), spanZ = Math.max(1, B.maxZ - B.minZ);
    const baseScale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const baseCx = (B.minX + B.maxX) / 2, baseCz = (B.minZ + B.maxZ) / 2;
    this._base = { scale: baseScale, cx: baseCx, cz: baseCz, w, h };

    const scale = baseScale * this.zoom;
    const cx = baseCx + this.panX, cz = baseCz + this.panZ;
    const T = (x, z) => [w / 2 + (x - cx) * scale, h / 2 + (z - cz) * scale];
    this._view = { scale, cx, cz, w, h };
    const view = {
      minX: cx - w / 2 / scale, maxX: cx + w / 2 / scale,
      minZ: cz - h / 2 / scale, maxZ: cz + h / 2 / scale,
    };

    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // 底色
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0a1522'); bg.addColorStop(1, '#07101a');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    // 江面：按河道中心线描粗线（线宽 = 河宽）
    if (this.water) {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      for (const r of this.water.rivers) {
        ctx.beginPath();
        r.pts.forEach((p, i) => { const q = T(p.x, p.z); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
        ctx.strokeStyle = 'rgba(32, 91, 120, .55)'; ctx.lineWidth = Math.max(2, r.half * 2 * scale); ctx.stroke();
      }
    }

    // 公园、绿地
    ctx.fillStyle = 'rgba(56, 104, 70, .32)';
    for (const p of this.parks) {
      if (p.x + p.r < view.minX || p.x - p.r > view.maxX || p.z + p.r < view.minZ || p.z - p.r > view.maxZ) continue;
      const [x, y] = T(p.x, p.z);
      ctx.beginPath(); ctx.arc(x, y, Math.max(2, p.r * scale), 0, TAU); ctx.fill();
    }

    // 道路
    for (const key of ['branch', 'secondary', 'arterial', 'expressway', 'highway']) {
      const [col, lw] = ROAD[key] || ROAD.branch;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(0.7, lw * Math.min(1.4, scale * 3.2));
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const e of this.roads) {
        if (e.cls !== key) continue;
        if (e.A.x < view.minX - 1200 && e.B.x < view.minX - 1200) continue;
        if (e.A.x > view.maxX + 1200 && e.B.x > view.maxX + 1200) continue;
        if (e.A.z < view.minZ - 1200 && e.B.z < view.minZ - 1200) continue;
        if (e.A.z > view.maxZ + 1200 && e.B.z > view.maxZ + 1200) continue;
        const a = T(e.A.x, e.A.z), b = T(e.B.x, e.B.z);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    }

    // 线路：选中的后画，其他淡显
    const lines = opts.tram ? [] : this.city.lines || [];
    const selected = new Set();
    for (const id of this.selectedIds || []) if (id != null) selected.add(id);
    if (this.selectedId != null) selected.add(this.selectedId);
    const hasActive = selected.size > 0 || this.hoverId != null;
    const dimAlpha = hasActive ? 0.17 : 0.42;
    const ordered = lines.slice().sort((a, b) => {
      const aa = selected.has(a.id) || a.id === this.hoverId ? 1 : 0;
      const bb = selected.has(b.id) || b.id === this.hoverId ? 1 : 0;
      return aa - bb;
    });
    for (const line of ordered) {
      const useBack = !!opts.reverse && (selected.has(line.id) || opts.fitLineId === line.id);
      const pts = this._linePath(line, useBack); if (!pts || pts.length < 2) continue;
      const isSel = selected.has(line.id), isHover = line.id === this.hoverId;
      const active = isSel || isHover;
      const col = line.color || '#29d3ff';
      ctx.globalAlpha = active ? 1 : dimAlpha;
      ctx.strokeStyle = col;
      ctx.lineWidth = isSel ? 3.8 : isHover ? 2.6 : 1.1;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (active) { ctx.shadowColor = col; ctx.shadowBlur = isSel ? 12 : 6; }
      ctx.beginPath();
      pts.forEach((p, i) => { const q = T(p.x, p.z); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;

    // 选中线路站点
    if (opts.showStops !== false && selected.size) {
      const seen = new Map();
      for (const line of lines) {
        if (!selected.has(line.id)) continue;
        const ids = this._lineStopIds(line, !!opts.reverse);
        const col = line.color || '#29d3ff';
        for (let i = 0; i < ids.length; i++) {
          const st = this.city.stops[ids[i]];
          if (!st) continue;
          const terminal = i === 0 || (!line.loop && i === ids.length - 1);
          const prev = seen.get(st.id);
          if (!prev || (terminal && !prev.terminal)) seen.set(st.id, { st, col, terminal });
        }
      }
      for (const { st, col, terminal } of seen.values()) {
        const [x, y] = T(st.x, st.z);
        const r = terminal ? 3.8 : 2.6;
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = col; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, terminal ? r * 0.48 : r * 0.44, 0, TAU);
        ctx.fillStyle = '#eaf8ff'; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(3,8,14,.75)'; ctx.stroke();
      }
    }

    // 地铁
    this._metroOn = !!this.metro && opts.metro !== false;
    if (this._metroOn) this._drawMetro(ctx, T, scale, view, opts.metro || {}, hasActive);
    if(opts.tram) this._drawTram(ctx,T,opts.tram);

    // 公交车辆等附加标记
    if (Array.isArray(opts.markers)) {
      for (const m of opts.markers) {
        if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.z)) continue;
        const [x, y] = T(m.x, m.z);
        const col = m.color || '#9be7ff';
        ctx.save();
        ctx.shadowColor = col; ctx.shadowBlur = 6;
        roundRectPath(ctx, x - 2.8, y - 2.8, 5.6, 5.6, 1.8);
        ctx.fillStyle = col; ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(3,8,14,.85)'; ctx.lineWidth = 1; ctx.stroke();
        if (m.label) this._label(ctx, m.label, x, y - 7, { color: '#dff6ff' });
        ctx.restore();
      }
    }

    // 导航覆盖线（最上层虚线）
    if (opts.navRoute && Array.isArray(opts.navRoute.points) && opts.navRoute.points.length > 1) {
      const pts = opts.navRoute.points;
      const col = opts.navRoute.color || '#63e6ff';
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false;
      for (const p of pts) {
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
        const q = T(p.x, p.z);
        if (!started) { ctx.moveTo(q[0], q[1]); started = true; } else ctx.lineTo(q[0], q[1]);
      }
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.22; ctx.lineWidth = 8; ctx.shadowColor = col; ctx.shadowBlur = 12; ctx.stroke();
      ctx.globalAlpha = 1; ctx.setLineDash([7, 6]); ctx.lineWidth = 2.4; ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 分段导航线：[{points, color, dash, width}]（步行虚线、公交 / 地铁用线色）
    if (Array.isArray(opts.navLegs)) {
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      for (const pass of [0, 1]) for (const L of opts.navLegs) {
        const pts = L && L.points; if (!pts || pts.length < 2) continue;
        ctx.beginPath();
        pts.forEach((p, i) => { const q = T(p.x, p.z); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
        const col = L.color || '#63e6ff', lw = L.width || 3.4;
        if (pass === 0) {
          ctx.setLineDash([]); ctx.strokeStyle = 'rgba(3,8,14,.85)'; ctx.lineWidth = lw + (L.dash ? 2 : 3); ctx.globalAlpha = L.dash ? 0.6 : 0.9; ctx.stroke();
        } else {
          ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = lw;
          ctx.setLineDash(L.dash ? [4, 4] : []);
          if (!L.dash) { ctx.shadowColor = col; ctx.shadowBlur = 8; }
          ctx.stroke(); ctx.shadowBlur = 0;
        }
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 导航站点
    if (Array.isArray(opts.navStops)) {
      for (const s of opts.navStops) {
        if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.z)) continue;
        const [x, y] = T(s.x, s.z);
        ctx.beginPath(); ctx.arc(x, y, 4.2, 0, TAU);
        ctx.fillStyle = '#07131f'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#63e6ff'; ctx.stroke();
        if (s.label) this._label(ctx, s.label, x, y - 9, { color: '#dff6ff', bg: 'rgba(4,14,22,.82)' });
      }
    }

    // 当前位置（带朝向箭头）
    if (opts.marker && Number.isFinite(opts.marker.x) && Number.isFinite(opts.marker.z)) {
      this._drawMarker(ctx, T, opts.marker);
    }

    // 指北针
    ctx.fillStyle = 'rgba(232,243,255,.5)';
    ctx.font = `10px ${MAP_FONT}`;
    ctx.textAlign = 'right'; ctx.textBaseline = 'top';
    ctx.fillText('N', w - 10, 8);
    ctx.beginPath(); ctx.moveTo(w - 16, 23); ctx.lineTo(w - 12, 16); ctx.lineTo(w - 8, 23); ctx.closePath(); ctx.fill();
  }

  /** mo: {trains:[{x,z,h,lineId,dir,player}], highlight:[lineId], station:sid, dim:bool} */
  _drawTram(ctx, transform, { points, stations, index, dir }) {
    const { w: width, h: height, scale } = this._view,
      compact = height < 190,
      accent = '#ff6844';
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    points.forEach(({ x: g, z: A }, y) => {
      const [x, M] = transform(g, A);
      if (y) {
        ctx.lineTo(x, M);
      } else {
        ctx.moveTo(x, M);
      }
    });
    ctx.lineWidth = compact ? 5 : 7;
    ctx.strokeStyle = '#141d28';
    ctx.stroke();
    ctx.lineWidth = compact ? 3 : 4;
    ctx.strokeStyle = accent;
    ctx.stroke();
    const f = stations.map(g => transform(g.x, g.z));
    for (const g of [5, 7, 9, 13, 15]) {
      const [A, y] = f[g],
        [x, M] = f[g + 1];
      Math.hypot(x - A, M - y) < 20 ||
        (ctx.save(),
        ctx.translate((A + x) / 2, (y + M) / 2),
        ctx.rotate(Math.atan2(M - y, x - A) + (dir < 0 ? Math.PI : 0)),
        ctx.beginPath(),
        ctx.moveTo(-2, -3),
        ctx.lineTo(2, 0),
        ctx.lineTo(-2, 3),
        (ctx.lineWidth = 2),
        (ctx.strokeStyle = 'white'),
        ctx.stroke(),
        ctx.restore());
    }
    const u = [];
    for (const g of stations) {
      const [A, y] = f[g.i],
        x = g.i === 0 || g.i === stations.length - 1;
      ctx.beginPath();
      ctx.arc(A, y, (compact ? 2.6 : 4) + (x ? 1 : 0), 0, Math.PI * 2);
      ctx.fillStyle = x ? '#fff5d0' : 'white';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#902d19';
      ctx.stroke();
    }
    const [p, m] = f[index];
    ctx.beginPath();
    ctx.arc(p, m, compact ? 5 : 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc348';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p, m, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = '#4e230b';
    ctx.fill();
    for (const g of new Set([
      index,
      0,
      18,
      8,
      3,
      11,
      14,
      ...(scale > 0.065 ? stations.map(A => A.i) : []),
    ])) {
      const [A, y] = f[g];
      if (A < 0 || A > width || y < 0 || y > height) continue;
      const x = g === index,
        M = stations[g].name,
        b = M.length * 5 + 7,
        w = Math.max(b + 1, Math.min(width - b - 1, A));
      for (const [v, S] of [
        [w, y - 19],
        [w, y + 19],
        [A + b + 10, y],
        [A - b - 10, y],
      ])
        if (
          !(v < b || v > width - b || S < 9 || S > height - 9) &&
          !u.some(([k, z, V]) => Math.abs(k - v) < V + b + 2 && Math.abs(S - z) < 19) &&
          !f.some(([k, z]) => Math.abs(k - v) < b + 4 && Math.abs(z - S) < 13)
        ) {
          u.push([v, S, b]);
          this._label(
            ctx,
            M,
            v,
            S + 8.5,
            x
              ? {
                  bg: '#ffbf42',
                  color: '#24160c',
                  border: '#ffe6b2',
                }
              : {
                  bg: '#0d2137ed',
                  color: 'white',
                }
          );
          break;
        }
    }
    ctx.restore();
  }

  _drawMetro(ctx, T, scale, view, mo, busActive) {
    const net = this.metro;
    const hl = new Set((mo.highlight || []).map(Number));
    const anyHl = hl.size > 0;
    const baseA = mo.dim || (busActive && !anyHl) ? 0.38 : 0.92;
    const zk = clamp(scale / 0.03, 0.8, 2.2);           // 随缩放略加粗
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const pathOf = (pts) => { ctx.beginPath(); pts.forEach((p, i) => { const q = T(p.x, p.z); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); };
    const order = net.lines.slice().sort((a, b) => (hl.has(a.id) ? 1 : 0) - (hl.has(b.id) ? 1 : 0));
    for (const L of order) {
      const on = hl.has(L.id);
      const a = anyHl ? (on ? 1 : 0.22) : baseA;
      const lw = (on ? 3.6 : 2.4) * zk;
      // 底衬
      ctx.globalAlpha = a * 0.85; ctx.setLineDash([]); ctx.strokeStyle = 'rgba(3,8,14,.9)'; ctx.lineWidth = lw + 2;
      for (const sg of L.segs) { pathOf(sg.pts); ctx.stroke(); }
      ctx.globalAlpha = a; ctx.strokeStyle = L.color;
      for (const sg of L.segs) {
        ctx.lineWidth = lw;
        ctx.setLineDash(sg.kind === 'open' ? [5 * zk, 3.5 * zk] : []);
        if (on) { ctx.shadowColor = L.color; ctx.shadowBlur = 8; }
        pathOf(sg.pts); ctx.stroke(); ctx.shadowBlur = 0;
        if (sg.kind === 'elev') {   // 高架段：白色虚线芯
          ctx.setLineDash([3 * zk, 3 * zk]); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(0.9, lw * 0.36);
          pathOf(sg.pts); ctx.stroke(); ctx.strokeStyle = L.color;
        }
      }
      ctx.setLineDash([]);
    }
    // 实时列车：箭头指向行进方向；dir=+1 实心，dir=-1 空心
    for (const t of mo.trains || []) {
      if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.z)) continue;
      if (anyHl && !hl.has(t.lineId)) continue;
      if (t.x < view.minX - 50 || t.x > view.maxX + 50 || t.z < view.minZ - 50 || t.z > view.maxZ + 50) continue;
      const [x, y] = T(t.x, t.z);
      const col = net.lineById.get(t.lineId)?.color || '#29d3ff';
      const fx = Math.sin(t.h || 0), fy = Math.cos(t.h || 0), r = 5.2 * Math.min(1.25, zk);
      ctx.beginPath();
      ctx.moveTo(x + fx * r * 1.25, y + fy * r * 1.25);
      ctx.lineTo(x - fx * r * 0.8 - fy * r * 0.75, y - fy * r * 0.8 + fx * r * 0.75);
      ctx.lineTo(x - fx * r * 0.4, y - fy * r * 0.4);
      ctx.lineTo(x - fx * r * 0.8 + fy * r * 0.75, y - fy * r * 0.8 - fx * r * 0.75);
      ctx.closePath();
      if (t.dir > 0) { ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
      else { ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = col; ctx.stroke(); }
      if (t.player) { ctx.beginPath(); ctx.arc(x, y, r + 3, 0, TAU); ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffd54f'; ctx.stroke(); }
    }
    // 出入口（放大后）
    if (scale >= 0.28) {
      const pill = scale >= 0.7;
      ctx.font = `700 ${pill ? 9 : 8}px ${MAP_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const eboxes = [];
      for (const S of net.stations) {
        if (S.x < view.minX - 300 || S.x > view.maxX + 300 || S.z < view.minZ - 300 || S.z > view.maxZ + 300) continue;
        const col = net.lineById.get(S.lines[0])?.color || '#29d3ff';
        const [sx0, sy0] = T(S.x, S.z);
        for (const e of S.entrances) {
          const [x, y] = T(e.x, e.z);
          const text = pill ? e.label : e.label.replace('口', '');
          const bw = pill ? ctx.measureText(text).width + 9 : 11, bh = pill ? 14 : 11;
          ctx.globalAlpha = anyHl && !S.lines.some(l => hl.has(l)) ? 0.4 : 1;
          // 标签沿“站中心 → 出入口”方向外推，与已放置的标签重叠时继续外推
          let ux = x - sx0, uy = y - sy0; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
          let lx = x, ly = y;
          for (let k = 0; k < 6; k++) {
            lx = x + ux * k * 9; ly = y + uy * k * 9;
            if (!eboxes.some(b => Math.abs(b[0] - lx) < (b[2] + bw) / 2 + 1 && Math.abs(b[1] - ly) < (b[3] + bh) / 2 + 1)) break;
          }
          eboxes.push([lx, ly, bw, bh]);
          if (lx !== x || ly !== y) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lx, ly); ctx.lineWidth = 1; ctx.strokeStyle = col; ctx.stroke(); }
          ctx.beginPath(); ctx.arc(x, y, 2.2, 0, TAU); ctx.fillStyle = col; ctx.fill();
          roundRectPath(ctx, lx - bw / 2, ly - bh / 2, bw, bh, 3);
          ctx.fillStyle = '#0b1724'; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = col; ctx.stroke();
          ctx.fillStyle = '#eaf6ff'; ctx.fillText(text, lx, ly + 0.5);
        }
      }
      ctx.globalAlpha = 1;
    }
    // 车站
    const showName = scale >= 0.055;
    const labels = [];
    for (const S of net.stations) {
      if (S.x < view.minX - 200 || S.x > view.maxX + 200 || S.z < view.minZ - 200 || S.z > view.maxZ + 200) continue;
      const on = S.lines.some(l => hl.has(l));
      ctx.globalAlpha = anyHl ? (on ? 1 : 0.35) : Math.max(0.6, baseA);
      const [x, y] = T(S.x, S.z);
      const sel = mo.station === S.id;
      if (S.transfer) {
        const r = (sel ? 5.4 : 3.9) * Math.min(1.35, zk);
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = '#ffffff'; ctx.fill();
        ctx.lineWidth = 1.7; ctx.strokeStyle = '#0a0f14'; ctx.stroke();
      } else {
        const col = net.lineById.get(S.lines[0])?.color || '#29d3ff';
        const r = (sel ? 4.6 : 2.7) * Math.min(1.35, zk);
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = col; ctx.fill();
        ctx.lineWidth = 1.2; ctx.strokeStyle = '#f4fbff'; ctx.stroke();
      }
      if (sel) { ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(94,231,255,.9)'; ctx.stroke(); }
      if (showName || sel || (on && scale >= 0.03)) labels.push({ S, x, y, sel, a: ctx.globalAlpha });
    }
    // 站名（简单避让：与已画标签重叠则跳过，选中站优先）
    ctx.font = `600 9.5px ${MAP_FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const boxes = [];
    labels.sort((a, b) => (b.sel ? 1 : 0) - (a.sel ? 1 : 0) || (b.S.transfer ? 1 : 0) - (a.S.transfer ? 1 : 0));
    for (const L of labels) {
      const railway = this.railByStation.get(L.S.id);
      const name = railway && railway !== L.S.name ? `${L.S.name} · ${railway}` : L.S.name;
      const tw = ctx.measureText(name).width;
      const bx = L.x + 6, by = L.y - 6, bw = tw + 2, bh = 12;
      if (!L.sel && boxes.some(b => bx < b[0] + b[2] && bx + bw > b[0] && by < b[1] + b[3] && by + bh > b[1])) continue;
      boxes.push([bx, by, bw, bh]);
      ctx.globalAlpha = L.a;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(4,10,16,.9)'; ctx.strokeText(name, bx, L.y);
      ctx.fillStyle = L.sel ? '#9ff0ff' : railway ? '#ffdb8b' : '#e6f2fc'; ctx.fillText(name, bx, L.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  _drawMarker(ctx, T, m) {
    const [x, y] = T(m.x, m.z);
    const col = m.color || '#29d3ff';
    const h = Number.isFinite(m.h) ? m.h : 0;
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, 11, 0, TAU);
    ctx.fillStyle = 'rgba(41,211,255,.14)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 7, 0, TAU);
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(4,18,28,.9)'; ctx.stroke();
    ctx.translate(x, y); ctx.rotate(Math.PI - h);
    ctx.beginPath(); ctx.moveTo(0, -6.3); ctx.lineTo(4.5, 5); ctx.lineTo(0, 2.4); ctx.lineTo(-4.5, 5); ctx.closePath();
    ctx.fillStyle = '#04141d'; ctx.fill();
    ctx.restore();
    if (m.label) this._label(ctx, m.label, x, y - 12, { color: '#eaf8ff' });
  }

  _label(ctx, text, x, y, opt = {}) {
    if (!text) return;
    ctx.save();
    ctx.font = `600 10px ${MAP_FONT}`;
    const tw = ctx.measureText(text).width;
    const bw = tw + 12, bh = 17;
    roundRectPath(ctx, x - bw / 2, y - bh, bw, bh, 6);
    ctx.fillStyle = opt.bg || 'rgba(4,12,20,.74)'; ctx.fill();
    ctx.strokeStyle = opt.border || 'rgba(120,200,255,.24)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = opt.color || '#dff6ff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y - bh / 2 + 0.5);
    ctx.restore();
  }
}
