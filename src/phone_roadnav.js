// 城市通 · 道路导航（第 11 轮）：驾车 / 步行 / 骑行路线规划、地图选点、开始导航。
// 以 mixin 的形式装到 TransitPhone 上，公交地铁方案仍由 transit_phone.js 原有代码负责。
import { railMatches } from './rail_hubs.js';
import { planRoad, stepText, fmtNavDist, turnIcon } from './road_nav.js';

const MODES = [
  { id: 'drive', label: '驾车', color: '#19c37d' },
  { id: 'transit', label: '公交地铁', color: '#5ee7ff' },
  { id: 'walk', label: '步行', color: '#7fd4ff' },
  { id: 'bike', label: '骑行', color: '#29b6f6' },
];
const MODE_IC = {
  drive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16.5V12l1.8-4.6A2 2 0 0 1 8.7 6h6.6a2 2 0 0 1 1.9 1.4L19 12v4.5"/><path d="M4 12h16M7 16.5v2M17 16.5v2M4.5 16.5h15"/><circle cx="8" cy="14.2" r=".6"/><circle cx="16" cy="14.2" r=".6"/></svg>',
  transit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="3.5" width="15" height="14" rx="3"/><path d="M4.5 10.5h15M8 21l1-3M16 21l-1-3"/><circle cx="8.5" cy="14" r=".6"/><circle cx="15.5" cy="14" r=".6"/></svg>',
  walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4.5" r="2"/><path d="m10 21 2.5-5.5-2-4 3.5-2 2.5 4.5 3 1.5M10.5 11.5 7 13.5M12.5 15.5 16 21"/></svg>',
  bike: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="16.5" r="3.5"/><circle cx="18" cy="16.5" r="3.5"/><path d="M6 16.5 10 9h5l3 7.5M10 9l3.5 7.5H6M9 6h3"/></svg>',
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mins = (sec) => Math.max(1, Math.round(sec / 60));
const fmtDur = (sec) => { const m = mins(sec); return m >= 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${m} 分钟`; };
const fmtKm = (d) => { const [v, u] = fmtNavDist(d); return `${v} ${u}`; };

export const NAV_MODE_TABS_HTML = `<div class="tp-modes" data-nav-modes role="tablist" aria-label="出行方式">${MODES.map(m =>
  `<button type="button" class="tp-mode" data-nav-mode="${m.id}" role="tab">${MODE_IC[m.id]}<b>${m.label}</b><small data-mode-time="${m.id}"></small></button>`).join('')}</div>`;

export function installRoadNav(TransitPhone) {
  const P = TransitPhone.prototype;

  P._modeColor = function (m) { return (MODES.find(x => x.id === m) || MODES[0]).color; };

  /** 根据游览模式里当前的出行状态决定默认页签：开车→驾车，骑车→骑行，其余→公交地铁 */
  P._syncNavMode = function () {
    if (this._navModeTouched) return;
    let m = 'transit';
    try { const t = this.opts.getTravelMode?.(); if (t === 'drive' || t === 'bike') m = t; } catch (e) { /* ignore */ }
    this._navMode = m; this._renderModeTabs();
  };

  P._renderModeTabs = function () {
    const wrap = this.el.querySelector('[data-nav-modes]'); if (!wrap) return;
    for (const b of wrap.querySelectorAll('[data-nav-mode]')) {
      const id = b.dataset.navMode, on = id === this._navMode;
      b.classList.toggle('is-active', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
      const t = b.querySelector('[data-mode-time]');
      let txt = '';
      if (id === 'transit') { if (this._plans && this._plans.length) txt = `${mins(this._plans[0].time)} 分钟`; }
      else if (this._road && this._road[id]) txt = fmtDur(this._road[id].time).replace(' 分钟', ' 分钟');
      if (t) t.textContent = txt;
    }
  };

  P._setNavMode = function (m) {
    if (!MODES.some(x => x.id === m)) return;
    this._navMode = m; this._navModeTouched = true;
    this._renderModeTabs();
    if (this._plans.length || this._road) this._renderNavResults(); else this._renderNavEmpty();
    this._drawNavPreview();
    this._updateMapChip();
  };

  /** 三种道路方式一次算完（平均 40 ms 一条），页签上直接显示各自用时 */
  P._planRoads = function (dest) {
    const loc = this._startPoint(), out = { dest };
    for (const m of ['drive', 'bike', 'walk']) {
      // 仅实时驾车定位有车所在桥面和道路提示。手选起点、步行与骑行沿用原来的投影。
      const from = m === 'drive' && !this._origin ? loc :
        { x: loc.x, z: loc.z, y: this._origin ? loc.y : undefined, h: m === 'walk' ? undefined : loc.h };
      try { out[m] = planRoad(this.city, from, dest, { mode: m, destName: dest.name || '' }); }
      catch (e) { console.warn('[phone road]', m, e); out[m] = null; }
    }
    this._road = out;
  };

  /** 当前应该画在地图上的道路路线：优先正在预览的方案，其次是进行中的导航 */
  P._roadSel = function () {
    if (this._navMode !== 'transit' && this._road && this._road[this._navMode]) return { route: this._road[this._navMode], mode: this._navMode, dest: this._road.dest };
    let N = null; try { N = this.opts.getRoadNav?.(); } catch (e) { N = null; }
    if (N && !(this._navMode === 'transit' && this._selectedPlan)) return { route: N.route, mode: N.mode, dest: N.dest, live: true };
    return null;
  };

  P._roadMapData = function (R) {
    if (R.route._mapPts === undefined) { const P0 = R.route.points, a = []; for (let i = 0; i < P0.length; i += 2) a.push(P0[i]); a.push(P0[P0.length - 1]); R.route._mapPts = a; }
    const L = R.route.points[R.route.points.length - 1];
    return { legs: [{ points: R.route._mapPts, color: this._modeColor(R.mode), width: 4.2 }], navStops: [{ x: L.x, z: L.z, label: R.dest?.name || '目的地' }] };
  };

  P._roadCardHTML = function () {
    const m = this._navMode, r = this._road && this._road[m], dest = this._road?.dest;
    let live = null; try { live = this.opts.getRoadNav?.(); } catch (e) { live = null; }
    const liveHere = live && dest && Math.hypot(live.dest.x - dest.x, live.dest.z - dest.z) < 2 && live.mode === m;
    if (!r) return `<div class="tp-empty tp-empty-nav"><span class="tp-empty-ico">${MODE_IC[m]}</span><b>没有找到可行的${MODES.find(x => x.id === m).label}路线</b><small>换一种出行方式，或者换一个目的地试试</small></div>`;
    const turns = r.steps.filter(s => s.type !== 'continue' && s.type !== 'arrive').length, lights = r.steps.filter(s => s.signal).length;
    const via = (r.via || []).filter(Boolean).slice(0, 4).map(esc).join(' → ');
    const canGo = !!this.opts.onStartNav && !this._origin;
    let prev = 0;
    const steps = r.steps.slice(0, 40).map((s) => {
      const seg = s.s - prev; prev = s.s;
      return `<li class="tp-rstep"><span class="tp-rstep-ic">${turnIcon(s.type)}</span><span class="tp-rstep-tx">${esc(stepText(s))}</span><em>${fmtKm(seg)}</em></li>`;
    }).join('');
    return `<article class="tp-road-card" style="--mc:${this._modeColor(m)}">
      <div class="tp-road-top"><b class="tp-road-time">${fmtDur(r.time)}</b><span class="tp-road-len">${fmtKm(r.length)}</span></div>
      <div class="tp-road-meta">${m === 'drive' ? `途经红绿灯路口 ${lights} 个 · ` : ''}转弯 ${turns} 次${via ? ` · 途经 ${via}` : ''}</div>
      <div class="tp-road-btns">
        ${canGo ? (liveHere ? `<button type="button" class="tp-go-btn is-stop" data-act="road-stop">结束导航</button>` : `<button type="button" class="tp-go-btn" data-act="road-go">${MODE_IC[m]}开始导航</button>`) : ''}
        <button type="button" class="tp-go-btn is-ghost" data-act="road-map">地图预览</button>
      </div>
      <div class="tp-road-sub">路线详情</div>
      <ol class="tp-rsteps"><li class="tp-rstep"><span class="tp-rstep-ic">${turnIcon('depart')}</span><span class="tp-rstep-tx">从 <b>${esc(r.firstRoad || '当前位置')}</b> 出发</span><em></em></li>${steps}</ol>
    </article>`;
  };

  P._liveNavHTML = function () {
    let N = null; try { N = this.opts.getRoadNav?.(); } catch (e) { N = null; }
    if (!N) return '';
    const u = N.guide?.last || null, rem = u ? u.remain : N.route.length;
    return `<div class="tp-live-nav" style="--mc:${this._modeColor(N.mode)}"><span class="tp-live-ic">${MODE_IC[N.mode] || MODE_IC.drive}</span>
      <span class="tp-live-tx"><b>正在导航 · ${esc(N.dest?.name || '目的地')}</b><small>剩余 ${fmtKm(rem)}</small></span>
      <button type="button" class="tp-live-btn" data-act="road-map">地图</button><button type="button" class="tp-live-btn is-stop" data-act="road-stop">结束</button></div>`;
  };

  P._renderRoadResult = function () {
    if (!this._navResultEl) return;
    this._navResultEl.innerHTML = this._liveNavHTML() + this._roadCardHTML();
    this._drawNavPreview();
    this._renderModeTabs();
  };

  P._startRoadNav = function () {
    const m = this._navMode, r = this._road && this._road[m];
    if (!r || !this.opts.onStartNav || this._origin) return;
    let ok = false; try { ok = this.opts.onStartNav(this._road.dest, m, r) !== false; } catch (e) { console.warn('[phone nav]', e); }
    if (ok) this.close();
  };

  P._stopRoadNav = function () {
    try { this.opts.onStopNav?.(); } catch (e) { /* ignore */ }
    if (this._plans.length || this._road) this._renderNavResults(); else this._renderNavEmpty();
    this._updateMapChip(); if (this.isOpen && this._tab === 'map') this._drawMap();
  };

  /** 导航横幅上的“全览”按钮：打开地图并把整条路线放进视野 */
  P.showRoadOverview = function () {
    this._setTab('map');
    const R = this._roadSel(); if (!R || !this._mapView) return;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of R.route.points) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z; }
    const span = Math.max(x1 - x0, z1 - z0, 300);
    requestAnimationFrame(() => {
      try { this._drawMap(); const B = this._mapView._base; if (B) this._mapView.focusOn((x0 + x1) / 2, (z0 + z1) / 2, Math.max(1, Math.min(40, Math.min(B.w, B.h) * 0.74 / span / B.scale))); } catch (e) { /* ignore */ }
      this._drawMap();
    });
  };

  // ---------------- 地图选点 ----------------
  P._nearRoadName = function (x, z) {
    try { const l = this.city.nearestLane?.(x, z, 0); const e = l && (typeof l.edge === 'number' ? this.city.edges[l.edge] : l.edge || l.e); return (e && e.name) || ''; } catch (e) { return ''; }
  };
  P._setPin = function (x, z) {
    const road = this._nearRoadName(x, z);
    this._pin = { x, z, name: road ? `${road}附近` : '地图选点' };
    this._mapStationId = null;
    this._renderNear(); this._drawMap();
  };
  P._pinCardHTML = function () {
    const p = this._pin; if (!p) return '';
    const d = Math.hypot(p.x - this._loc.x, p.z - this._loc.z);
    return `<div class="tp-pin-card"><span class="tp-pin-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/></svg></span>
      <span class="tp-pin-tx"><b>${esc(p.name)}</b><small>直线距离 ${fmtKm(d)}</small></span>
      <button type="button" class="tp-pin-go" data-act="pin-go">到这去</button><button type="button" class="tp-pin-x" data-act="pin-clear" aria-label="取消选点">×</button></div>`;
  };
  P._choosePointDest = function (pt) {
    this._dest = { kind: 'point', x: pt.x, z: pt.z, name: pt.name };
    this._destStopId = null;
    this._destInput.value = pt.name;
    this._hideSuggest(); this._clearPlans(); this._destInput.blur();
  };

  /** 搜索：地标 / 公园 / 道路 */
  P._placeMatches = function (q, max = 5) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return [];
    if (!this._places) {
      const a = [];
      a.push(...(this.city.skyline?.places || []));
      const hubs = this.city.transferHubs || this.city.railHubs || [];
      for (const h of hubs) a.push({ name: h.name, x: h.x, z: h.z, hub: h,
        kind: `${h.role} · ${h.lines.join('/')}号线 ${h.metro} ${h.exit}` });
      for (const l of this.city.landmarks || []) if (l?.name && !hubs.some(h => h.id === l.id)) a.push({ name: l.name, x: l.x, z: l.z, aliases: l.aliases, kind: '地标' });
      for (const p of this.city.parks || []) if (p && p.name) a.push({ name: p.name, x: p.x, z: p.z, kind: '公园' });
      const roads = new Map();
      for (const e of this.city.edges || []) {
        if (!e || !e.name || e.cls === 'ramp') continue;
        let r = roads.get(e.name); if (!r) { r = { name: e.name, es: [] }; roads.set(e.name, r); }
        r.es.push(e);
      }
      this._roadIdx = [...roads.values()];
      this._places = a;
    }
    const origin = this._loc || {x:0,z:0}, dist = p => (p.x-origin.x)**2+(p.z-origin.z)**2;
    const rank = p => p.name === q ? 0 : p.aliases?.includes(q) ? 1 : 2;
    const out = this._places.filter(p => p.hub ? railMatches(p.hub,q) : p.name.toLowerCase().includes(q) || p.aliases?.some(a => a.toLowerCase().includes(q)))
      .sort((a,b) => rank(a)-rank(b) || dist(a)-dist(b)).slice(0,max);
    if (out.length < max) {
      for (const r of this._roadIdx) {
        if (out.length >= max) break;
        if (!r.name.includes(q)) continue;
        // 取这条路上离自己最近的一段的中点
        let best = null, bd = 1e18;
        for (const e of r.es) {
          const A = this.city.nodes[e.a], B = this.city.nodes[e.b]; if (!A || !B) continue;
          const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, d = (mx - this._loc.x) ** 2 + (mz - this._loc.z) ** 2;
          if (d < bd) { bd = d; best = { x: mx, z: mz }; }
        }
        if (best) out.push({ name: r.name, x: best.x, z: best.z, kind: '道路' });
      }
    }
    return out;
  };
  P._placeRowsHTML = function (q) {
    this._placeHits = this._placeMatches(q);
    return this._placeHits.map((p, i) => `<button type="button" class="tp-suggest-row" data-suggest-place="${i}">
      <span class="tp-suggest-m is-place"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/></svg></span>
      <span class="tp-suggest-main"><b>${esc(p.name)}</b><small>${esc(p.kind)}</small></span>
      <span class="tp-suggest-dist">${fmtKm(Math.hypot(p.x - this._loc.x, p.z - this._loc.z))}</span></button>`).join('');
  };
}
