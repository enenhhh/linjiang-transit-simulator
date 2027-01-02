import { hasBusReverse, loopDirection, loopArrow } from './bus_directions.js';
import { stopZones } from './stop_zones.js';
import { WEST_AIRPORT_BRAND, WEST_AIRPORT_LINK, WEST_AIRPORT_ACTUAL, metroDisplayStop } from './metro/public_info.js';
// 城市通：公交 + 地铁查询手机面板（地图 / 线路 / 导航 / 出行）
// 地铁数据由宿主注入：opts.getMetro = () => ({ ops, layout }) 或 null（没有时只显示静态线网，方案按估算时间）。
import { railMatches, railHubFor } from './rail_hubs.js';
import { formatBusFrequency } from './bus_service.js';
import { tourProgram, tourItinerary } from './tour_guide.js';
import { displayBusLines, displayStopLines, matchesBusAlias } from './bus_line_order.js';
import { lineInService, serviceText } from './bus_fit.js';
import { isPublicBus, serviceClock, stopPredictions, timetableView } from './transit_live.js';
import { stationLabel } from './metro/service.js';
import { CityMapView } from './menu_map.js';
import { tramStationInfo, tramBusRefs, tramPublicTimes, tramArrivalStatus, tramArrivalLabel, tramPublicMap } from './tram/public_info.js';
import { metroNet, metroTrackBetween, nearestEntrances, stationInfo, firstLastAt, inService, planTrips, bearingName, walkTime, fmtHM, METRO_SERVICE } from './transit_plan.js';
import './phone.css';
import { installRoadNav, NAV_MODE_TABS_HTML } from './phone_roadnav.js';

const TYPE_LABEL = { normal: '普通', express: '快线', night: '夜班', tourist: '旅游', community: '社区', bridge: '高峰', brt: 'BRT' };
const ACCENT = '#5ee7ff';

// 同一次定位的高度和物理道路提示必须一起更新，换乘或手动定位后不沿用旧桥面。
function phoneLocation(p, fallbackHeading) {
  const loc = { x: p.x, z: p.z, h: Number.isFinite(p.h) ? p.h : fallbackHeading };
  if (Number.isFinite(p.y)) loc.y = p.y;
  if (p.edgeHint != null) loc.edgeHint = p.edgeHint;
  return loc;
}

const IC = {
  logo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 17.5V9a4.5 4.5 0 0 1 4.5-4.5h6A4.5 4.5 0 0 1 19.5 9v8.5"/><path d="M4.5 12.5h15"/><path d="M8 20.5l1.2-3M16 20.5l-1.2-3"/><circle cx="8.2" cy="16" r="1"/><circle cx="15.8" cy="16" r="1"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4.5 3.5 6.7v13L9 17.5l6 2.2 5.5-2.2v-13L15 6.7 9 4.5Z"/><path d="M9 4.5v13M15 6.7v13"/></svg>',
  bus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="3.5" width="15" height="14" rx="3"/><path d="M4.5 10.5h15M8 21l1-3M16 21l-1-3"/><circle cx="8.3" cy="14" r=".9"/><circle cx="15.7" cy="14" r=".9"/></svg>',
  nav: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m20 3.5-7.2 17-2.6-7.2L3 10.7 20 3.5Z"/><path d="M10.2 13.3 20 3.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  crosshair: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12h14"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.2 4.5v4.8h4.8"/><path d="m12 8.5 3 3.5-3 3.5"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 9 7 7 7-7"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
  walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4.5" r="2"/><path d="m10 21 2.5-5.5-2-4 3.5-2 2.5 4.5 3 1.5"/><path d="m10.5 11.5-3.5 3M12.5 15.5 16 18"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V4"/><path d="M6 5h10l-2.5 4L16 13H6"/></svg>',
  transfer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  metro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="3" width="13" height="14.5" rx="3.5"/><path d="M5.5 11h13M9 3v8M15 3v8"/><circle cx="9" cy="14.3" r=".9"/><circle cx="15" cy="14.3" r=".9"/><path d="m8 21 1.6-3.5M16 21l-1.6-3.5M8.6 19.5h6.8"/></svg>',
  svc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="16.5" r="3.5"/><circle cx="17.5" cy="16.5" r="3.5"/><path d="M6.5 16.5 10 9h5l2.5 7.5M9 6h3M14 9l-3.5 7.5"/></svg>',
  locate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z"/></svg>',
  signal: '<svg viewBox="0 0 18 12" fill="currentColor" aria-hidden="true"><rect x="0" y="8" width="2.4" height="4" rx=".6"/><rect x="4" y="5.5" width="2.4" height="6.5" rx=".6"/><rect x="8" y="3" width="2.4" height="9" rx=".6"/><rect x="12" y="0.5" width="2.4" height="11.5" rx=".6"/></svg>',
  battery: '<svg viewBox="0 0 26 12" fill="none" aria-hidden="true"><rect x=".8" y="1.2" width="21" height="9.6" rx="2.2" stroke="currentColor" stroke-width="1.3"/><rect x="3" y="3.3" width="15.6" height="5.4" rx="1" fill="currentColor"/><path d="M24 4.2v3.6c1.2-.3 1.9-.9 1.9-1.8s-.7-1.5-1.9-1.8Z" fill="currentColor"/></svg>',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hypot = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const pad2 = (n) => String(n).padStart(2, '0');

// 城市通里的两张观光折页。插画和文字只在查看对应线路时生成，无需贴图或网络请求。
function tourLeaflet(city, line, program, open) {
  const places = tourItinerary(city, line);
  if (!places.length) return '';
  const oldTown = line.name === '游1';
  const skyline = oldTown
    ? `<path stroke="none" fill="#356f67" d="M0 39Q12 21 21 26T46 29T78 26T113 32V46H0Z"/>
      <path stroke="none" fill="#103d3d" d="M5 45V35L15 30L25 35V45M56 45V34H59V29L65 25L70 29V34H76V45M82 45V32L94 26L106 32V45Z"/>
      <path d="M1 37L15 30L28 37M79 33L94 26L109 33M66 43Q81 25 96 43"/>
      <path d="M32 45L36 13H42L46 45Z" fill="#103d3d"/>
      <path d="M39 4V10M32 14Q38 13 39 9Q40 13 46 14Z" fill="#e8ba6c"/>
      ${Array.from({length:6},(_,i)=>`<path d="M${31-i} ${18+i*4}q${8+i} 3 ${16+2*i} 0l-5 3H${36-i}Z" fill="#e8ba6c"/>`).join('')}`
    : `<path stroke="none" fill="#33658c" d="M0 45V35H9V13H16V26H22V19H29V45M54 45V29H61V9L72 5V20H77V45M89 45V29L97 25L102 31H109V45Z"/>
      <path d="M12 17V32M66 12V34M70 10V33M87 33V13M84 16H90"/>
      <path fill="#0d3049" d="M3 43Q7 16 42 17Q31 25 32 43ZM35 43Q49 18 75 22Q67 28 65 43ZM67 43Q77 28 102 35L104 43Z"/>
      <path d="M9 43Q12 28 30 21M44 42Q52 28 65 25M51 43Q55 33 65 28"/>`;
  return `<details class="tp-tour${oldTown ? '' : ' tp-tour-new'}"${open ? ' open' : ''}>
    <summary>
      <span><b>${esc(program.short)} · 沿途导览</b><small>${places.length} 段车窗风景　查看上车点</small></span>
      <svg class="tp-tour-art" viewBox="0 0 110 58" aria-hidden="true" fill="none" stroke="#ffdb92" stroke-width="1.15" stroke-linejoin="round" stroke-linecap="round">
        <circle cx="${oldTown ? 67 : 47}" cy="16" r="9.5" fill="#ffbf68" stroke="none"/>
        ${skyline}
        <path d="M2 45H107M21 49H51M57 49H75M85 49H98M28 53H34M42 53H65M73 53H86" opacity=".85"/>
      </svg>
      ${IC.chevronDown}
    </summary>
    <ol>${places.map((p,i)=>`<li>
      <span>${pad2(i+1)}</span>
      <div><b>${esc(p.title)}</b>
        <small>${esc(p.from)} → ${esc(p.stop)}</small>
        <p>${esc(p.copy)}</p>
        <button type="button" data-act="bus-nav" data-sid="${p.fromId}" aria-label="导航到${esc(p.from)}上车">${IC.nav}去${esc(p.from)}上车</button>
      </div>
    </li>`).join('')}</ol>
  </details>`;
}

function fmtDist(d) {
  if (!Number.isFinite(d)) return '—';
  if (d < 1000) return `${Math.max(0, Math.round(d / 10) * 10)} m`;
  return `${(d / 1000).toFixed(1)} km`;
}

export class TransitPhone {
  constructor(root, city, opts = {}) {
    this.root = root;
    this.city = city || { lines: [], stops: [], edges: [] };
    this.opts = opts || {};
    this.isOpen = false;

    this._tab = 'map';
    this._selectedLineId = null;
    this._detailLineId = null;
    this._watchStopId = null;
    this._vehicleMapId = null;
    this._expandedStopId = null;
    this._destStopId = null;
    this._plans = [];
    this._selectedPlan = null;
    this._loc = { x: 0, z: 0, h: 0 };
    this._buses = [];
    this._geoCache = new Map();
    this._metaCache = new Map();
    this._timer = 0;
    this._resizeTimer = 0;
    this._mapTimer = 0;
    this._lastMapAt = 0;
    this._suggestVisible = false;
    this._disposed = false;

    this._busLines = displayBusLines(this.city.lines || []);
    this._allStops = (this.city.stops || []).filter(s => s && Array.isArray(s.lines) && s.lines.length);
    this._stopNames = new Map();
    for (const st of this._allStops) {
      if (!this._stopNames.has(st.name)) this._stopNames.set(st.name, []);
      this._stopNames.get(st.name).push(st);
    }
    // 地铁
    this._net = metroNet(this.city);
    this._metro = null;             // {ops, layout}（每次刷新从 opts.getMetro 读取）
    this._linesSeg = 'bus';         // 公交 / 地铁 / 有轨电车
    this._tramIndex = 0; this._tramDir = 1; this._tramMap = false; this._trams = null;
    this._metroLineId = null;       // 地铁线路详情
    this._metroStationId = null;    // 地铁车站详情
    this._metroBack = null;         // 车站详情返回到：'line' | 'list'
    this._mapStationId = null;      // 地图页选中的地铁站
    this._dest = null;              // 导航目的地 {kind:'stop'|'metro', id}
    this._routeCache = new Map(); this._routeCacheKey = null;
    this._navMode = 'transit'; this._navModeTouched = false; this._road = null; this._pin = null;

    this._build();
    this._readData();
    this._updateClock();
    this._renderOrigin();
    this._bindWindow();
  }

  // ---------------------------------------------------------------- DOM
  _build() {
    const el = document.createElement('div');
    el.className = 'tp-layer';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `
      <section class="tp-phone" role="dialog" aria-label="城市通公交查询" aria-modal="false">
        <header class="tp-header">
          <div class="tp-brand">
            <span class="tp-brand-mark">${IC.logo}</span>
            <span class="tp-brand-text"><b>城市通</b><small>临江公共出行</small></span>
            <span class="tp-live"><i></i>模拟 <time data-clock>--:--</time></span>
          </div>
          <button type="button" class="tp-icon-btn tp-close" data-act="close" aria-label="关闭城市通">${IC.close}</button>
        </header>
        <nav class="tp-tabs" role="tablist" aria-label="城市通页面">
          <button type="button" class="tp-tab is-active" data-tab="map" role="tab" aria-selected="true">${IC.map}<span>地图</span></button>
          <button type="button" class="tp-tab" data-tab="lines" role="tab" aria-selected="false">${IC.bus}<span>线路</span></button>
          <button type="button" class="tp-tab" data-tab="nav" role="tab" aria-selected="false">${IC.nav}<span>导航</span></button>
          ${this.opts.services ? `<button type="button" class="tp-tab" data-tab="svc" role="tab" aria-selected="false">${IC.svc}<span>出行</span></button>` : ''}
        </nav>
        <div class="tp-body">
          <section class="tp-page tp-page-map is-active" data-page="map">
            <div class="tp-mapwrap">
              <canvas class="tp-map" aria-label="城市公交线网地图"></canvas>
              <div class="tp-map-chip" data-map-chip hidden></div>
              <div class="tp-map-hint"><span></span>${this.opts.touch ? '双指缩放' : '滚轮缩放'} · 拖动平移</div>
              <div class="tp-map-tools">
                <button type="button" class="tp-tool" data-act="locate" aria-label="回到当前位置" title="回到当前位置">${IC.locate}</button>
                <div class="tp-tool-group">
                  <button type="button" class="tp-tool" data-act="zoom-in" aria-label="放大地图">${IC.plus}</button>
                  <button type="button" class="tp-tool" data-act="zoom-out" aria-label="缩小地图">${IC.minus}</button>
                </div>
                <button type="button" class="tp-tool" data-act="map-reset" aria-label="复位地图" title="复位地图">${IC.reset}</button>
              </div>
            </div>
            <div class="tp-section-head"><span>附近站点</span><button class="tp-quick" data-act="search-dest">搜地点、查路线 →</button></div>
            <div class="tp-near" data-near></div>
          </section>

          <section class="tp-page tp-page-lines" data-page="lines">
            ${this._net || this.city.tram ? `<div class="tp-seg${this.city.tram&&this._net?' tp-seg-three':''}" data-seg-wrap role="tablist" aria-label="线路类型"><button type="button" class="tp-seg-btn is-active" data-seg="bus">公交</button>${this._net?'<button type="button" class="tp-seg-btn" data-seg="metro">地铁</button>':''}${this.city.tram?'<button type="button" class="tp-seg-btn" data-seg="tram">有轨电车</button>':''}</div>` : ''}
            <input class="tp-filter" type="search" data-filter placeholder="输入线路号或途经站名" aria-label="搜索线路或站名" autocomplete="off">
            <div class="tp-line-list" data-line-list></div>
            <div class="tp-line-detail" data-line-detail hidden></div>
          </section>

          <section class="tp-page tp-page-nav" data-page="nav">
            <div class="tp-query">
            ${NAV_MODE_TABS_HTML}
            <div class="tp-nav-form">
              <div class="tp-nav-row">
                <span class="tp-nav-dot is-start"></span>
                <span class="tp-nav-field"><small>起点</small><input data-origin type="text" placeholder="我的位置" autocomplete="off" spellcheck="false" aria-label="搜索起点" /></span>
                <button type="button" class="tp-origin-reset" data-act="origin-reset" aria-label="起点改为当前位置" title="起点改为当前位置">${IC.locate}</button>
              </div>
              <div class="tp-nav-row tp-dest-field">
                <span class="tp-nav-dot is-end"></span>
                <span class="tp-nav-field"><small>目的地</small><input type="text" data-dest placeholder="搜索地点 / 道路 / 公交站 / 地铁站" autocomplete="off" spellcheck="false" aria-label="目的地" /></span>
              </div>
              <div class="tp-suggest" data-suggest hidden></div>
              <div class="tp-route-actions">
                <button type="button" class="tp-plan-btn" data-act="plan" aria-label="规划路线">规划</button>
                <button type="button" class="tp-swap-btn" data-act="swap-trip" aria-label="交换起点和终点" title="交换起点和终点">${IC.transfer}</button>
                <button type="button" class="tp-show-map tp-action-ghost" data-act="preview-map" aria-label="展开方案地图" hidden>${IC.map}地图</button>
              </div>
            </div>
            </div>
            <section class="tp-preview" data-route-preview hidden>
              <canvas class="tp-preview-canvas" aria-label="所选出行方案地图"></canvas>
              <div class="tp-preview-caption">出行预览</div>
              <button type="button" class="tp-show-plans tp-action-ghost" data-act="preview-plans">${IC.back}返回方案</button>
            </section>
            <div class="tp-nav-result" data-nav-result></div>
          </section>
          ${this.opts.services ? '<section class="tp-page tp-page-svc" data-page="svc"><div class="tp-svc" data-svc-body></div></section>' : ''}
        </div>
        <div class="tp-grabber" aria-hidden="true"><i></i></div>
      </section>`;
    this.el = el;
    this.panel = el.querySelector('.tp-phone');
    this.mapCanvas = el.querySelector('.tp-map');
    this._clockEl = el.querySelector('[data-clock]');
    this._originInput = el.querySelector('[data-origin]');
    this._navPage = el.querySelector('.tp-page-nav');
    this._showMap = el.querySelector('[data-act="preview-map"]');
    this._preview = el.querySelector('[data-route-preview]');
    this._previewCanvas = el.querySelector('.tp-preview-canvas');
    this._previewCaption = el.querySelector('.tp-preview-caption');
    this._nearEl = el.querySelector('[data-near]');
    this._mapChipEl = el.querySelector('[data-map-chip]');
    this._linePageEl = el.querySelector('.tp-page-lines');
    this._lineListEl = el.querySelector('[data-line-list]');
    this._lineDetailEl = el.querySelector('[data-line-detail]');
    this._filter = el.querySelector('[data-filter]');
    this._filter.addEventListener('input', () => {
      this._renderLinePage();
      this._linePageEl.scrollTop = 0;
    });
    this._destInput = el.querySelector('[data-dest]');
    this._suggestEl = el.querySelector('[data-suggest]');
    this._navResultEl = el.querySelector('[data-nav-result]');
    this._svcEl = el.querySelector('[data-svc-body]');
    this._tabs = [...el.querySelectorAll('.tp-tab')];
    this._pages = [...el.querySelectorAll('.tp-page')];

    this._segWrap = el.querySelector('[data-seg-wrap]');
    this._mapView = new CityMapView(this.mapCanvas, this.city, { maxZoom: 48 });
    this._mapView.onTap = (hit) => {
      if (!hit) return;
      if(this._tramMap){
        if(hit.tramStation){this._tramIndex=hit.tramStation.i;this._renderNear();this._drawMap();}
        return;
      }
      if (hit.station) { this._mapStationId = hit.station.id; this._pin = null; }
      else if (this._mapStationId != null) { this._mapStationId = null; }
      else if (Number.isFinite(hit.x) && Number.isFinite(hit.z)) { this._setPin(hit.x, hit.z); return; }
      else return;
      this._renderNear(); this._drawMap();
    };

    this._onPanelClick = this._onPanelClick.bind(this);
    this._onPanelKey = this._onPanelKey.bind(this);
    this._onDestInput = this._onDestInput.bind(this);
    this._onDestFocus = this._onDestFocus.bind(this);
    this._onDestBlur = this._onDestBlur.bind(this);
    this._onDestKey = this._onDestKey.bind(this);
    this.panel.addEventListener('click', this._onPanelClick);
    this.panel.addEventListener('keydown', this._onPanelKey);
    this.panel.addEventListener('keyup', (e) => e.stopPropagation());
    this._destInput.addEventListener('input', this._onDestInput);
    this._destInput.addEventListener('focus', this._onDestFocus);
    this._destInput.addEventListener('blur', this._onDestBlur);
    this._destInput.addEventListener('keydown', this._onDestKey);
    this._originInput.addEventListener('focus', () => { this._suggestFor = 'origin'; this._renderSuggest(this._originInput.value); });
    this._originInput.addEventListener('input', () => { this._origin = null; this._clearPlans(); this._renderSuggest(this._originInput.value); });
    this._originInput.addEventListener('blur', this._onDestBlur);
    this._originInput.addEventListener('keydown', this._onDestKey);
    this._lineDetailEl.addEventListener('toggle', (e) => {
      if (e.target.matches('[data-timetable]')) this._scheduleOpen = e.target.open;
      if (e.target.matches('[data-vehicle-list]')) this._vehicleListOpen = e.target.open;
    }, true);

    this.root.appendChild(el);
    this._renderNear();
    this._renderLineList();
    this._renderNavEmpty();
  }

  _bindWindow() {
    this._onResize = () => {
      if (!this.isOpen) return;
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => {
        if (this._tab === 'map') this._drawMap();
        if (this._tab === 'nav' && !this._mapSizes) this._drawNavPreview();
      }, 120);
    };
    this._onVisibility = () => {
      if (this.isOpen && !document.hidden) this.refresh();
    };
    // Reflow can change canvas size without a window resize, e.g. keyboard closes or split view returns.
    if (typeof ResizeObserver !== 'undefined') {
      this._mapSizes = new ResizeObserver(changes => {
        if (!this.isOpen) return;
        for (const {target, contentRect} of changes) {
          if (!contentRect.width || !contentRect.height) continue;
          if (target === this._previewCanvas && this._tab === 'nav') this._drawNavPreview();
          if (target === this.mapCanvas && this._tab === 'map') this._scheduleMapDraw();
        }
      });
      this._mapSizes.observe(this.mapCanvas);
      this._mapSizes.observe(this._previewCanvas);
    }
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  // ---------------------------------------------------------------- public API
  open() {
    if (this._disposed || this.isOpen) return;
    this.isOpen = true;
    this.el.classList.add('is-open');
    this.el.setAttribute('aria-hidden', 'false');
    this._readData();
    this._updateClock();
    this._renderOrigin();
    this._syncNavMode();
    this._refreshTab(true);
    this._startTimer();
    requestAnimationFrame(() => {
      if (!this.isOpen) return;
      if (this._tab === 'map') this._drawMap();
    });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('is-open');
    this.el.setAttribute('aria-hidden', 'true');
    this._stopTimer();
    clearTimeout(this._mapTimer);
    this._mapTimer = 0;
    this._hideSuggest();
    try { this.opts.onClose?.(); } catch (_) {}
  }

  toggle() {
    if (this.isOpen) this.close(); else this.open();
  }

  setLocation(pos) {
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    this._loc = phoneLocation(pos, this._loc.h);
    this._renderOrigin();
    this._scheduleMapDraw();
  }

  refresh() {
    if (!this.isOpen || this.coveredByCab || document.hidden) return;
    this._readData();
    this._updateClock();
    this._renderOrigin();
    if (this._tab === 'map') {
      this._renderNear();
      this._drawMap();
    } else if (this._tab === 'lines' && this._linesSeg === 'tram') {
      this._renderTramLine();
    } else if (this._tab === 'lines' && this._linesSeg === 'metro') {
      if (this._metroStationId != null) this._renderMetroStation(true);
      else if (this._metroLineId != null) this._renderMetroLine(true);
      else this._renderMetroList();
    } else if (this._tab === 'lines' && this._detailLineId != null) {
      this._updateEta();
    } else if (this._tab === 'svc') {
      this._renderServices();
    } else if (this._tab === 'nav' && this._navMode === 'transit' && this._selectedPlan) {
      const key=this._serviceKey();
      if (this._plannedAt!==key && this._plannedDest && document.activeElement!==this._originInput && document.activeElement!==this._destInput) {
        const sig=this._selectedPlan.sig, scroll=this._navResultEl.scrollTop;
        this._planTransit(this._plannedDest);
        const next=this._plans.find(p=>p.sig===sig);
        if(next){ this._selectedLineId=next.busLines[0] ?? null; this._selectedPlan=next; this._renderNavResults(); this._navResultEl.scrollTop=scroll; }
      } else this._updateNavLive();
    }
  }

  _serviceKey() {
    return Math.floor(this._busNow()/60)+'/'+this.opts.getTimeScale?.();
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.isOpen = false;
    this.el.classList.remove('is-open');
    this.el.setAttribute('aria-hidden', 'true');
    this._stopTimer();
    clearTimeout(this._resizeTimer);
    clearTimeout(this._mapTimer);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.panel.removeEventListener('click', this._onPanelClick);
    this.panel.removeEventListener('keydown', this._onPanelKey);
    this._destInput.removeEventListener('input', this._onDestInput);
    this._destInput.removeEventListener('focus', this._onDestFocus);
    this._destInput.removeEventListener('blur', this._onDestBlur);
    this._destInput.removeEventListener('keydown', this._onDestKey);
    this._mapSizes?.disconnect();
    if (this._mapView) this._mapView.dispose();
    if (this._previewView) this._previewView.dispose();
    this.el.remove();
  }

  // ---------------------------------------------------------------- data
  _readData() {
    try {
      const p = this.opts.getLocation?.();
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) {
        this._loc = phoneLocation(p, this._loc.h);
      }
    } catch (_) {}
    try {
      const m = this.opts.getMetro?.();
      this._metro = m && (m.ops || m.layout) ? m : null;
    } catch (_) { this._metro = null; }
    try { this._trams = this.opts.getTrams?.() || null; } catch (_) { this._trams = null; }
    try {
      const b = this.opts.getBuses?.();
      this._buses = Array.isArray(b) ? b.filter(x => isPublicBus(x) && Number.isFinite(x.x) && Number.isFinite(x.z)) : [];
    } catch (_) {
      this._buses = [];
    }
  }

  _startTimer() {
    this._stopTimer();
    this._timer = setInterval(() => this.refresh(), 1500);
  }

  _stopTimer() {
    if (this._timer) clearInterval(this._timer);
    this._timer = 0;
  }

  _updateClock() {
    if (this._clockEl) this._clockEl.textContent = serviceClock(this._busNow());
  }

  _lineById(id) {
    return (this.city.lines || []).find(l => String(l.id) === String(id)) || null;
  }

  _stopLines(stop) {
    return displayStopLines(stop, id => this._lineById(id));
  }

  _stopById(id) {
    return (this.city.stops || [])[id] || null;
  }

  _waitingZone(stopId, lineId) {
    const stop = this._stopById(stopId);
    if (!stop || lineId == null) return null;
    const zone = stopZones(this.city, stop).byLine.get(Number(lineId));
    if (!zone) return null;
    const drop = zone.drop.has(Number(lineId));
    return { label: drop ? '只下客' : zone.label, drop };
  }

  _stopName(id) {
    const st = this._stopById(id);
    return st?.name || '未知站点';
  }

  _lineColor(line) {
    return line?.color || '#29d3ff';
  }

  _lineMeta(line) {
    if (!line) return { length: 0, stops: 0 };
    if (this._metaCache.has(line.id)) return this._metaCache.get(line.id);
    let length = 0;
    for (const leg of line.legs || []) length += this.city.edges?.[leg.edge]?.length || 0;
    const m = { length, stops: (line.stops || []).length };
    this._metaCache.set(line.id, m);
    return m;
  }

  _nearestStops(n = 3) {
    const loc = this._loc;
    const sorted = this._allStops
      .map(stop => ({ stop, dist: hypot(loc.x, loc.z, stop.x, stop.z) }))
      .sort((a, b) => a.dist - b.dist);
    // 道路两侧的同名站台只保留最近的一个，避免“附近站点”重复
    const seen = new Set();
    const out = [];
    for (const item of sorted) {
      const key = item.stop.name || `#${item.stop.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= n) break;
    }
    return out;
  }

  _nearestStop() {
    return this._nearestStops(1)[0] || null;
  }

  _renderOrigin() {
    if (!this._originInput || this._origin || document.activeElement === this._originInput) return;
    const near = this._nearestStop();
    this._originInput.placeholder = near ? `我的位置 · ${near.stop.name}附近` : '我的位置';
  }

  _busNow() {
    const sec = this.opts.getBusClock?.();
    return Number.isFinite(sec) ? sec : this._hour() * 3600;
  }

  _startPoint() {
    return this._origin || { ...this._loc, name: '我的位置' };
  }

  // ---------------------------------------------------------------- tabs
  _setTab(tab) {
    if (!tab || tab === this._tab) {
      if (tab === 'map') requestAnimationFrame(() => this._drawMap());
      return;
    }
    this._tab = tab;
    if(tab==='nav'||tab==='svc')this._tramMap=false;
    for (const b of this._tabs) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const p of this._pages) p.classList.toggle('is-active', p.dataset.page === tab);
    this._hideSuggest();
    if (tab === 'map') {
      this._renderNear();
      requestAnimationFrame(() => this._drawMap());
    } else if (tab === 'lines') {
      this._renderLinePage();
    } else if (tab === 'nav') {
      this._renderOrigin();
      if (this._plans.length) this._renderNavResults();
      else this._renderNavEmpty();
      this._drawNavPreview();
    } else if (tab === 'svc') {
      this._renderServices();
    }
  }

  // ---------------------------------------------------------------- 出行服务（游览模式注入：召唤车辆 / 共享单车 / 候车）
  _renderServices() {
    if (!this._svcEl || !this.opts.services) return;
    let html = '';
    try { html = this.opts.services.render?.() || ''; } catch (e) { html = '<div class="tp-empty">出行服务暂不可用</div>'; }
    try { html = this._metroSvcHTML() + html; } catch (e) { console.warn('[phone metro svc]', e); }
    if (html !== this._svcHtml) { const keep = this._svcEl.scrollTop; this._svcEl.innerHTML = html; this._svcEl.scrollTop = keep; this._svcHtml = html; }
  }
  /** 外部：打开手机并切到某一页（map/lines/nav/svc） */
  openTab(tab) { this.open(); this._setTab(tab); }

  _refreshTab() {
    if (this._tab === 'svc') { this._renderServices(); return; }
    if (this._tab === 'map') {
      this._renderNear();
      requestAnimationFrame(() => this._drawMap());
    } else if (this._tab === 'lines') {
      this._renderLinePage();
    } else {
      this._renderNavEmpty();
      this._drawNavPreview();
    }
  }

  // ---------------------------------------------------------------- map
  _highlightLineIds() {
    if (this._roadSel()) return [];
    if (this._selectedPlan) return this._selectedPlan.busLines.slice();
    if (this._linesSeg === 'metro' && this._metroLineId != null) return [];
    if (this._selectedLineId != null) return [this._selectedLineId];
    return [];
  }

  _scheduleMapDraw() {
    if (!this.isOpen || this._tab !== 'map') return;
    const now = performance.now();
    const wait = 180 - (now - this._lastMapAt);
    if (wait <= 0) { this._drawMap(); return; }
    if (this._mapTimer) return;
    this._mapTimer = setTimeout(() => {
      this._mapTimer = 0;
      if (this.isOpen && this._tab === 'map') this._drawMap();
    }, wait);
  }

  _drawMap() {
    if (!this.isOpen || this.coveredByCab || this._tab !== 'map' || !this._mapView) return;
    if (!this.mapCanvas || this.mapCanvas.clientWidth < 2 || this.mapCanvas.clientHeight < 2) return;
    this._lastMapAt = performance.now();
    const loc = this._loc;
    if(this._tramMap&&this.city.tram){
      const tram=tramPublicMap(this.city,this._trams,this._tramIndex,this._tramDir);
      this._mapView.draw({selectedIds:[],showStops:false,fitPoints:tram.points,metro:false,
        tram,marker:{x:loc.x,z:loc.z,h:loc.h,label:'当前位置'},markers:tram.markers});
      this._updateMapChip();return;
    }
    const ids = this._highlightLineIds();
    const lineSet = new Set(ids.map(String));

    const markers = [];
    const lineDetail = !this._selectedPlan && ids[0] === this._detailLineId;
    for (const b of this._buses) {
      if (ids.length && !lineSet.has(String(b.lineId))) continue;
      if (lineDetail && b.rev !== !!this._ringRev) continue;
      if (markers.length >= 12 && !ids.length && b.id !== this._vehicleMapId) continue;
      const line = this._lineById(b.lineId);
      markers.push({ x: b.x, z: b.z, color: this._lineColor(line), label: b.id === this._vehicleMapId ? (b.fleetId ? '车辆 ' + b.fleetId : '运营车辆') : '' });
    }

    let navLegs = null, navStops = null;
    const RS = this._roadSel();
    if (RS) {
      const data = this._roadMapData(RS);
      navLegs = data.legs; navStops = data.navStops;
    } else if (this._selectedPlan) {
      const data = this._planRouteData(this._selectedPlan);
      navLegs = data.legs;
      navStops = data.navStops;
    }
    if (this._pin) navStops = (navStops || []).concat([{ x: this._pin.x, z: this._pin.z, label: '选点' }]);
    const mHl = RS ? [] : this._selectedPlan ? this._selectedPlan.metroLines.slice()
      : this._linesSeg === 'metro' && this._metroLineId != null ? [this._metroLineId] : [];

    this._mapView.draw({
      selectedIds: ids,
      selectedId: ids[0] ?? null,
      reverse: !this._selectedPlan && ids[0] === this._detailLineId && !!this._ringRev,
      hoverId: null,
      showStops: true,
      fitPoints: !!this._selectedPlan && !RS ? navLegs?.flatMap(l => l.points) : null,
      fitLineId: lineDetail && this._vehicleMapId == null ? ids[0] : null,
      marker: { x: loc.x, z: loc.z, h: loc.h, label: '当前位置' },
      markers,
      navLegs,
      navStops,
      metro: { trains: this._metroTrains(mHl), highlight: mHl, station: this._mapStationId },
    });
    this._updateMapChip();
  }

  _updateMapChip() {
    if (!this._mapChipEl) return;
    const RS = this._roadSel();
    const P = RS ? null : this._selectedPlan;
    const chips = [];
    if(this._tramMap&&this.city.tram){
      chips.push('<span class="tp-chip-line"><i style="--c:#ff6844"></i>T1 江南文体线</span>');
    } else if (RS) {
      chips.push(`<span class="tp-chip-line">${RS.live ? '导航中' : '预览'} · ${{ drive: '驾车', bike: '骑行', walk: '步行' }[RS.mode] || ''} ${this._mins(RS.route.time)} 分钟</span>`);
    } else if (P) {
      for (const l of P.legs) {
        if (l.type === 'bus') { const line = this._lineById(l.lineId); chips.push(`<span class="tp-chip-line"><i style="--c:${this._lineColor(line)}"></i>${esc(line?.name || '线路')}</span>`); }
        else if (l.type === 'metro') { const L = this._net?.lineById.get(l.lineId); chips.push(`<span class="tp-chip-line"><i class="is-metro" style="--c:${L?.color || ACCENT}"></i>${esc(L?.name || '地铁')}</span>`); }
      }
      if (!chips.length) chips.push('<span class="tp-chip-line">步行</span>');
    } else if (this._linesSeg === 'metro' && this._metroLineId != null) {
      const L = this._net?.lineById.get(this._metroLineId);
      if (L) chips.push(`<span class="tp-chip-line"><i class="is-metro" style="--c:${L.color}"></i>地铁${esc(L.name)}</span>`);
    } else {
      for (const id of this._highlightLineIds()) { const line = this._lineById(id); chips.push(`<span class="tp-chip-line"><i style="--c:${this._lineColor(line)}"></i>${esc(line?.name || '线路')}</span>`); }
    }
    if (!chips.length) {
      this._mapChipEl.hidden = true;
      this._mapChipEl.innerHTML = '';
      return;
    }
    const names = chips.join('<em>+</em>');
    this._mapChipEl.innerHTML = `${!this._tramMap&&(this._selectedPlan || RS) ? '<b>导航</b>' : ''}${names}`;
    this._mapChipEl.hidden = false;
  }

  _locate() {
    this._loc = this._readLocationOnce();
    this._mapView?.focusOn(this._loc.x, this._loc.z, Math.max(this._mapView.zoom, 3.2));
  }

  _readLocationOnce() {
    try {
      const p = this.opts.getLocation?.();
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) return phoneLocation(p, 0);
    } catch (_) {}
    return this._loc;
  }

  // ---------------------------------------------------------------- nearby stops
  _renderNear() {
    if (!this._nearEl) return;
    const keep = this._nearEl.scrollTop;
    if(this._tramMap&&this.city.tram){
      const head=this.el.querySelector('.tp-page-map .tp-section-head span');if(head)head.textContent='有轨电车站点';
      this._nearEl.innerHTML=this._tramStopCard()+ '<button class="tp-action-ghost" data-act="tram-map-close" type="button">返回综合地图</button>';
      this._nearEl.scrollTop=keep;return;
    }
    if (this._mapStationId != null && this._net) {
      const S = this._net.byId.get(this._mapStationId);
      const head = this.el.querySelector('.tp-page-map .tp-section-head span'); if (head) head.textContent = '地铁站';
      this._nearEl.innerHTML = S ? this._metroStationCardHTML(S, true) : '';
      this._nearEl.scrollTop = keep;
      return;
    }
    { const head = this.el.querySelector('.tp-page-map .tp-section-head span'); if (head) head.textContent = this._pin ? '地图选点' : '附近站点'; }
    const pinHTML = this._pinCardHTML();
    const near = this._nearestStops(3);
    if (!near.length) {
      this._nearEl.innerHTML = '<div class="tp-empty">附近暂无公交站点</div>';
      return;
    }
    this._nearEl.innerHTML = pinHTML + this._nearMetroRowHTML() + near.map(({ stop, dist }, i) => {
      const expanded = this._expandedStopId === stop.id;
      const names = this._stopLines(stop).map(l => l.name);
      const shortNames = names.slice(0, 4).join(' · ') + (names.length > 4 ? ' …' : '');
      return `<div class="tp-stop-block">
        <button type="button" class="tp-stop-row${expanded ? ' is-open' : ''}" data-stop-id="${stop.id}" aria-expanded="${expanded ? 'true' : 'false'}">
          <span class="tp-stop-no">${pad2(i + 1)}</span>
          <span class="tp-stop-main"><b>${esc(this._stopLabel(stop))}${stop.oneWay ? '<i class="tp-oneway" title="对向不设站">单向站</i>' : ''}</b><small>${esc(shortNames)}</small></span>
          <span class="tp-stop-dist">${fmtDist(dist)}</span>
          <span class="tp-stop-chev">${IC.chevronDown}</span>
        </button>
        ${expanded ? this._stationDetailHTML(stop, dist) : ''}
      </div>`;
    }).join('');
    this._nearEl.scrollTop = keep;
  }

  _stationDetailHTML(stop, dist) {
    const lines = this._stopLines(stop);
    return `<div class="tp-stop-expand">
      <button class="tp-line-chip" data-act="bus-nav" data-sid="${stop.id}">导航到这里 →</button>
      <div class="tp-stop-expand-head">途经 ${lines.length} 条线路 · 距离 ${fmtDist(dist)}</div>
      <div class="tp-chip-row">${lines.map(line => `<button type="button" class="tp-line-chip" data-line-jump="${line.id}"><i style="--c:${this._lineColor(line)}"></i>${esc(line.name)}</button>`).join('')}</div>
    </div>`;
  }

  _toggleStop(stopId) {
    this._expandedStopId = this._expandedStopId === stopId ? null : stopId;
    this._renderNear();
  }

  // ---------------------------------------------------------------- lines page
  _renderLinePage() {
    if (!this._lineListEl || !this._lineDetailEl) return;
    if(this._linesSeg==='tram'&&this.city.tram){this._renderTramLine();return;}
    if (this._linesSeg === 'metro' && this._net) {
      if (this._metroStationId != null) this._renderMetroStation(true);
      else if (this._metroLineId != null) this._renderMetroLine(true);
      else this._renderMetroList();
      return;
    }
    if (this._detailLineId != null) {
      this._openLineDetail(this._detailLineId, { keepPlan: true, keepScroll: true });
    } else {
      this._renderLineList();
    }
  }

  _tramStopCard() {
    const norm=tramStationInfo(this.city,this._tramIndex);
    if(!norm)return '';
    const time=this._trams?.seconds??this._hour()*3600, tt=tramPublicTimes(norm.i,this._tramDir,time,this._trams?.serviceScale,this._trams),status=tramArrivalStatus(this._trams,norm.i,this._tramDir,time);
    const tramClock=t=>(t>=86400?'次日 ':'')+serviceClock(t);
    const when=tt.terminal?'终点站 · 仅下客':status.kind==='pending'?'车辆延误 · 始发待发':status.kind==='planned'?tramClock(status.plannedAt)+' 计划到站':status.kind==='closed'?'今日运营结束':tramArrivalLabel(status);
    const pending=status.pendingCount?(status.kind==='pending'?'计划 '+serviceClock(status.pendingDeparture%86400)+' 始发，'+status.pendingCount+' 班待发':'另 '+status.pendingCount+' 班待发'):'';
    const live=tt.terminal?'':pending||(status.kind==='planned'?'暂无实时车辆':status.kind==='closed'?'请留意次日首班':status.kind==='open'?'车门已开，可上车':'实际车辆动态');
    const actual=new Set(norm.walks.map(w=>w.id));
    const connections=tramBusRefs({bus:norm.walks}).map(b=>esc(b.name)+' · '+esc(b.lines.join(' / '))+' · 步行 '+Math.round(b.m)+' m'+(b.count>1?' · '+b.count+'站台':'')).join('<br>');
    const metroConnections=norm.metroWalks.map(m=>esc(m.name+' '+m.label)+' · '+esc(m.lines.join(' / ')+'号线')+' · 步行 '+Math.round(m.m)+' m').join('<br>');
    const bus=tramBusRefs({bus:norm.bus.filter(b=>!actual.has(b.id))}).map(b=>esc(b.name)+' · '+esc(b.lines.join(' / '))+' · '+fmtDist(b.m)+(b.count>1?' · '+b.count+'站台':'')).join('<br>');
    const metro=norm.metro.map(m=>esc(m.name+' '+m.label)+' · '+esc(m.lines.join(' / ')+'号线')+' · '+fmtDist(m.m)).join('<br>');
    return `<article class="tp-tram-card tp-tram-info"><strong>${pad2(norm.id)} · ${esc(norm.name)}</strong><small>往 ${esc(tt.towards)} · ${esc(norm.road)} · ${(norm.chainage/1000).toFixed(2)} km</small>
       <div class="tp-tram-eta"><b>${esc(when)}</b><span>${esc(live)}${tt.terminal?'':' · 首 '+tramClock(tt.first)+' / 末 '+tramClock(tt.last)}</span></div>
       ${connections?`<div class="tp-tram-ref"><b>步行接驳公交</b><span>${connections}</span></div>`:''}
       ${metroConnections?`<div class="tp-tram-ref"><b>步行接驳地铁</b><span>${metroConnections}</span></div>`:''}
       ${bus||metro?`<div class="tp-tram-ref"><b>周边交通 <small>直线距离</small></b>${bus?`<small>公交站</small><span>${bus}</span>`:''}${metro?`<small>地铁出入口</small><span>${metro}</span>`:''}</div>`:''}</article>`;
  }
  _renderTramLine() {
    this._lineListEl.hidden=false;this._lineDetailEl.hidden=true;
    this._detailLineId=this._metroLineId=this._metroStationId=null;this._syncSeg(false);
    const t=this.city.tram,all=t.stops.map((s,i)=>({s,i})),q=this._filter.value.trim().toLowerCase();
    const ordered=this._tramDir===1?all:all.slice().reverse(),rows=ordered.filter(({s})=>!q||('t1 '+t.name+' '+s.name).toLowerCase().includes(q));
    const svc=tramPublicTimes(this._tramDir===1?0:t.stops.length-1,this._tramDir,this._trams?.seconds??this._hour()*3600);
    const tripMinutes=Math.round((this._tramDir===1?t.stops.at(-1).a:t.stops[0].b)*(this._trams?.serviceScale||1)/60);
    const content=`<article class="tp-tram-card" data-tram-page><header><b class="tp-tram-badge">T1</b><div><strong>${esc(t.name)}</strong><small>${t.stops.length}站 · ${(t.len/1000).toFixed(2)}km · 每方向${svc.times.length}班 / 日</small></div></header>
    <div class="tp-tram-actions"><button data-act="tram-dir" type="button" class="tp-action-ghost">${IC.transfer}换向</button><button data-act="tram-map" type="button" class="tp-action-ghost">${IC.map}线路地图</button></div>
    <p>${esc(svc.origin)} → ${esc(svc.towards)}<br><small>始发计划 ${serviceClock(svc.first)}–${serviceClock(svc.last)} · 峰时5分钟，其他8–10分钟<br>全程计划 ${tripMinutes} 运营分钟</small></p>
    </article>${this._tramStopCard()}<div class="tp-tram-stops">${rows.length?rows.map(({s,i})=>`<button type="button" data-act="tram-stop" data-index="${i}" aria-pressed="${this._tramIndex===i}" class="tp-tram-stop${this._tramIndex===i?' is-current':''}"><i>${pad2(s.id)}</i><b>${esc(s.name)}</b><small>${(s.s/1000).toFixed(2)} km</small></button>`).join(''):'<div class="tp-empty">无匹配T1站点</div>'}</div>`;
    if(content!==this._tramRenderHTML||!this._lineListEl.querySelector('[data-tram-page]')){
      const scroll=this._linePageEl.scrollTop;this._lineListEl.innerHTML=content;this._tramRenderHTML=content;this._linePageEl.scrollTop=scroll;
    }
  }

  _renderLineList() {
    if (!this._lineListEl) return;
    this._detailLineId = null;
    this._lineListEl.hidden = false;
    this._lineDetailEl.hidden = true;
    this._syncSeg(false);
    this._lineListEl.innerHTML = this._matchingLines(this._busLines).map(line => {
      const m = this._lineMeta(line);
      const active = this._selectedLineId != null && String(this._selectedLineId) === String(line.id);
      return `<button type="button" class="tp-line-row${active ? ' is-active' : ''}" data-line-id="${line.id}" style="--c:${this._lineColor(line)}">
        <span class="tp-line-dot"></span>
        <span class="tp-line-main">
          <span class="tp-line-name">${esc(line.name)}<em>${esc(tourProgram(line)?.short || TYPE_LABEL[line.type] || line.type || '')}</em></span>
          <span class="tp-line-sub">${m.stops} 站 · ${(m.length / 1000).toFixed(1)} km${line.loop ? hasBusReverse(line) ? ' · 双向环线' : ' · 单向环线' : ''}</span>
        </span>
        <span class="tp-line-arrow">${IC.chevron}</span>
      </button>`;
    }).join('') || '<div class="tp-empty">无匹配线路</div>';
  }

  _openLineDetail(lineId, opts = {}) {
    const line = this._lineById(lineId);
    if (!line || !this._lineDetailEl) return;
    if (this._detailLineId == null) this._busListTop = this._linePageEl.scrollTop;
    if (this._detailLineId !== line.id) {
      this._ringRev = false;
      this._watchStopId = null;
      this._vehicleMapId = null;
      this._scheduleOpen = false;
      this._vehicleListOpen = false;
    }
    this._detailLineId = line.id;
    this._selectedLineId = line.id;
    if (!opts.keepPlan) this._selectedPlan = null;
    this._lineListEl.hidden = true;
    this._lineDetailEl.hidden = false;
    this._syncSeg(true);

    const both = hasBusReverse(line) && !!line.stopsBack?.length;
    const reverse = both && !!this._ringRev;
    const stops = reverse ? line.stopsBack : (line.stops || []);
    if (!stops.includes(this._watchStopId)) {
      this._watchStopId = stops.reduce((best, id) => {
        const p = this._stopById(id), q = this._stopById(best);
        if (!p) return best;
        return !q || hypot(this._loc.x, this._loc.z, p.x, p.z) < hypot(this._loc.x, this._loc.z, q.x, q.z) ? id : best;
      }, stops[0]);
    }
    const schedule = this._timetable(line, reverse);
    const from = this._stopName(stops[0]), to = this._stopName(stops.at(-1));
    const direction = line.loop ? loopDirection(line, reverse) : '往 ' + to;
    const directionSwitch = both ? `<button class="tp-action-ghost" type="button" data-act="ring-dir" data-rev="${+!reverse}" aria-label="切换运营方向">${IC.transfer}换向</button>` : '';
    const tour = tourProgram(line), prevTour = opts.keepScroll && this._lineDetailEl.querySelector('.tp-tour[open]');
    const live = this._lineArrivals(line);
    const zone = this._waitingZone(this._watchStopId, line.id);
    const rail = this._lineDetailEl.querySelector('.tp-stop-rail');
    const offsets = [rail?.scrollLeft || 0, rail?.scrollTop || 0];
    const infoTop = this._lineDetailEl.querySelector('.tp-line-info')?.scrollTop || 0;
    this._lineDetailEl.innerHTML = `
      <div class="tp-bus-split">
      <div class="tp-line-info">
      <div class="tp-detail-head">
        <button type="button" class="tp-icon-btn" data-act="back-lines" aria-label="返回线路列表">${IC.back}</button>
        <span class="tp-detail-title"><i style="--c:${this._lineColor(line)}"></i><b>${esc(line.name)}</b><em>${esc(tour?.short || TYPE_LABEL[line.type] || line.type || '')}</em></span>
        <button type="button" class="tp-icon-btn" data-act="detail-map" aria-label="在地图查看" title="在地图查看">${IC.map}</button>
      </div>
      <section class="tp-line-hero">
        <div class="tp-line-endpoints"><div><span>${esc(from)}</span><i>${line.loop ? loopArrow(line, reverse) : '→'}</i><b>${esc(line.loop ? direction : to)}</b></div>${directionSwitch}</div>
        <div class="tp-line-meta">${schedule.times.length ? '首 ' + serviceClock(schedule.first) + ' · 末 ' + serviceClock(schedule.last) : esc(serviceText(line))} <span> · ${stops.length} 站</span></div>
        ${(line.pilotExpress || tour) ? `<small class="tp-line-service">${lineInService(line, this._busNow() / 3600) ? '运营中' : '当前停运'} · ${esc(formatBusFrequency(line, reverse))}</small>` : ''}
      </section>
      <section class="tp-transit-realtime" style="--c:${this._lineColor(line)}">
        <div class="tp-rt-header"><b><i></i> 到站预报</b><button class="tp-action-ghost" type="button" data-act="refresh-buses" aria-label="刷新运营车辆">${IC.reset}</button></div>
        <div class="tp-waiting-at">${zone?.drop ? '到达站台' : '候车站台'} <strong>${esc(this._stopName(this._watchStopId))}</strong>${zone?.label ? ` <span class="tp-wait-zone">${esc(zone.label)}</span>` : ''}</div>
        <div class="tp-live-vehicles" data-eta>${this._etaInner(line, live)}</div>
      </section>
      <details class="tp-timetable" data-timetable${this._scheduleOpen ? ' open' : ''}>
        <summary><span>${IC.reset} 发车时刻表</span><small data-next-run>${this._scheduleHint(schedule)}</small>${IC.chevronDown}</summary>
        <div class="tp-time-groups" data-time-groups>${this._scheduleGroups(schedule)}</div>
      </details>
      ${tour ? tourLeaflet(this.city, line, tour, prevTour) : ''}
      </div>
      <section class="tp-picker" style="--c:${this._lineColor(line)}">
        <div class="tp-stop-foot"><span>选择候车站</span><button type="button" class="tp-action-ghost" data-act="bus-nav" data-sid="${this._watchStopId}">${IC.nav}${zone?.drop ? '去站台' : '去候车站'}</button></div>
        <div class="tp-stop-rail" aria-label="选择候车站台">${this._stopRail(line, stops, live)}</div>
      </section>
      </div>
    `;
    this._lineDetailEl.querySelector('.tp-line-info').scrollTop = opts.keepScroll && !opts.keepRail ? infoTop : 0;
    const strip = this._lineDetailEl.querySelector('.tp-stop-rail');
    if (opts.keepRail) strip.scrollTo(...offsets);
    else if (strip) {
      const x = strip.querySelector('[aria-pressed="true"]');
      if (x) strip.scrollTo(x.offsetLeft - (strip.clientWidth - x.offsetWidth) / 2, x.offsetTop - (strip.clientHeight - x.offsetHeight) / 2);
    }
    if (!opts.keepScroll) this._linePageEl.scrollTop = this._lineDetailEl.scrollTop = 0;
    this._updateMapChip();
    if (this.isOpen && this._tab === 'map') this._drawMap();
  }

  _closeLineDetail() {
    this._detailLineId = null;
    this._vehicleMapId = null;
    this._renderLineList();
    this._linePageEl.scrollTop = this._busListTop || 0;
  }

  _lineArrivals(line, stopId = this._watchStopId, rev = !!this._ringRev) {
    return stopPredictions(this._buses, line, rev, this._geo(line, rev), stopId);
  }

  _etaString(a) {
    if (a.atStop) return '已到站';
    if (a.closing) return '即将驶离';
    if (a.sec < 35) return '即将到站';
    return `${Math.max(1, Math.ceil(a.sec / 60))} 分钟`;
  }

  _etaInner(line, list = this._lineArrivals(line)) {
    if (!list.length) {
      const count = this._buses.filter(b => String(b.lineId) === String(line.id) && b.rev === !!this._ringRev).length;
      return `<div class="tp-eta-empty"><b>本站暂无可预报车辆</b><small>${count ? '车辆可能已驶过本站' : '请查看始发时刻表；远端车辆进入模拟范围后显示'}</small></div>`;
    }
    const bits = (a) => a.atStop || a.closing ? '当前站台' : `${a.ahead} 站 · ${fmtDist(a.dist)}`;
    const clockScale = Math.min(4, Math.max(1, this.opts.getTimeScale?.() || 4));
    const label = (b) => b.fleetId ? '自编 ' + b.fleetId : '运营车辆';
    return `<div class="tp-arrival-grid">${list.slice(0, 2).map((a, i) => `<div class="tp-arrival">
        <span>${i ? '后续一班' : '最近一班'}</span><strong>${this._etaString(a)}</strong><small>${bits(a)}</small>
        ${a.bus.fleetId ? `<span class="tp-arrival-id">${esc(label(a.bus))}</span>` : ''}
      </div>`).join('')}${list.length === 1 ? '<div class="tp-arrival is-empty">暂无下一辆</div>' : ''}</div>
      <details class="tp-all-vehicles" data-vehicle-list${this._vehicleListOpen ? ' open' : ''}>
        <summary>更多车辆 <small>${list.length} 辆可预报</small>${IC.chevronDown}</summary>
        <div class="tp-vehicle-grid">${list.map(a => `<button type="button" class="tp-vehicle-row" data-act="vehicle-map" data-vehicle="${esc(a.bus.id)}">
          <span class="tp-vehicle-icon">${IC.bus}</span>
          <span class="tp-vehicle-main"><b>${esc(label(a.bus))}${a.bus.typeName ? ' · ' + esc(a.bus.typeName) : ''}</b><small>${a.atStop ? '正在本站停靠' : '下一站 ' + esc(this._stopName(a.bus.nextStopId))} · ${bits(a)}</small></span>
          <span class="tp-vehicle-time"><b>${this._etaString(a)}</b><small>${a.sec > 35 && !a.closing ? '约 ' + serviceClock(this._busNow() + a.sec * clockScale) + ' 到站' : '在地图查看'}</small></span>
        </button>`).join('')}</div>
      </details>`;
  }

  _stopRail(line, stops, live) {
    const positions = new Map();
    for (const { bus } of live) if (bus.nextStopId != null) positions.set(bus.nextStopId, (positions.get(bus.nextStopId) || 0) + 1);
    return stops.map((id, i) => `<button class="tp-rail-stop" type="button" data-act="watch-stop" data-sid="${id}" aria-pressed="${id === this._watchStopId}" title="${esc(this._stopName(id))}">
      <span class="tp-rail-bus">${positions.has(id) ? IC.bus + (positions.get(id) > 1 ? '<small>'+positions.get(id)+'</small>' : '') : ''}</span>
      <span class="tp-rail-point"><i></i></span><small>${i === 0 ? (line.loop ? '始终点' : '始') : !line.loop && i === stops.length - 1 ? '终' : pad2(i + 1)}</small>
      <b>${esc(this._stopName(id))}</b></button>`).join('');
  }

  _timetable(line, rev) {
    return timetableView(this.opts.getBusTimetable?.(line.id, rev), this._busNow());
  }

  _scheduleHint(t) {
    return t.next == null ? (t.times.length ? '今日班次已发完' : '暂无计划时刻') : '计划 ' + serviceClock(t.next) + ' 始发';
  }

  _scheduleGroups(t) {
    if (!t.times.length) return '<p>当前没有公开发车时刻；到站预报仍使用模拟车辆。</p>';
    return `<p>按始发站计划时间列出；实际到站以车辆位置为准。</p>${t.groups.map(g => `<section class="tp-hour-group">
       <h4>${serviceClock(g.band * 3600)}–${serviceClock((g.band + 1) * 3600)}${g.band >= 24 ? ' · 次日' : ''}</h4>
       <div>${g.times.map(at => `<time class="${at === t.next ? 'is-next' : ''}">${serviceClock(at)}</time>`).join('')}</div>
       </section>`).join('')}`;
  }

  _updateEta() {
    if (this._detailLineId == null) return;
    const line = this._lineById(this._detailLineId);
    const box = this._lineDetailEl?.querySelector('[data-eta]');
    if (!line || !box) return;
    const live = this._lineArrivals(line);
    const nextHtml = this._etaInner(line, live);
    if (this._etaRendered !== nextHtml && !box.contains(document.activeElement)) {
      this._etaRendered = nextHtml;
      const vehicleTop = box.querySelector('.tp-vehicle-grid')?.scrollTop;
      box.innerHTML = nextHtml;
      const grid = box.querySelector('.tp-vehicle-grid');
      if (grid && vehicleTop) grid.scrollTop = vehicleTop;
    }
    const t = this._timetable(line, !!this._ringRev);
    const label = this._lineDetailEl.querySelector('[data-next-run]');
    if (label) label.textContent = this._scheduleHint(t);
    const groups = this._lineDetailEl.querySelector('[data-time-groups]');
    if (groups && this._scheduleNext !== t.next) { groups.innerHTML = this._scheduleGroups(t); this._scheduleNext = t.next; }
    const pos = new Map();
    for (const { bus } of live) if (bus.nextStopId != null) pos.set(bus.nextStopId, (pos.get(bus.nextStopId) || 0) + 1);
    this._lineDetailEl.querySelectorAll('.tp-rail-stop').forEach(v => {
      const n = pos.get(Number(v.dataset.sid)) || 0, stripe = v.querySelector('.tp-rail-bus');
      if (stripe.dataset.count !== String(n)) { stripe.dataset.count = n; stripe.innerHTML = n ? IC.bus + (n > 1 ? '<small>'+n+'</small>' : '') : ''; }
    });
  }

  _geo(line, rev) {
    const key = `${line.id}:${rev ? 1 : 0}`;
    if (this._geoCache.has(key)) return this._geoCache.get(key);
    let geo = null;
    try { geo = this.city.routeGeometry ? this.city.routeGeometry(line, rev) : null; } catch (_) {}
    if (!geo) geo = { points: [], stopAt: [], length: 0 };
    this._geoCache.set(key, geo);
    return geo;
  }

  // ---------------------------------------------------------------- navigation
  _renderNavEmpty() {
    if (!this._navResultEl) return;
    if (this._navMode !== 'transit' && this._road) { this._renderRoadResult(); return; }
    this._renderModeTabs();
    { const lv = this._liveNavHTML(); if (lv && !this._plans.length) { this._navResultEl.innerHTML = lv; return; } }
    if (this._plans.length) { this._renderNavResults(); return; }
    const hubs = this.city.railHubs || [];
    if (hubs.length && !this._dest && !this._destInput.value.trim()) {
      this._navResultEl.innerHTML = `<div class="tp-rail-title"><b>铁路枢纽</b><small>选站规划到站前广场</small></div>
        <div class="tp-rail-grid">${hubs.map(h => this._railLink(h)).join('')}</div>
        <div class="tp-rail-note">地铁出站后步行接驳 · 前往站前广场</div>`;
      return;
    }
    this._navResultEl.innerHTML = `<div class="tp-empty tp-empty-nav">
      <span class="tp-empty-ico">${IC.nav}</span>
      <b>规划一次城市出行</b>
      <small>${this._net ? '公交 + 地铁组合方案，按全程用时排序' : '自动定位最近站点，支持直达与一次换乘'}</small>
    </div>`;
  }

  _railLink(h, detail = false) {
    const chips = h.lines.map(n => `<i class="tp-mchip" style="--c:${this._net?.lineById.get(n)?.color || '#38607a'}">${n}</i>`).join('');
    return `<button type="button" class="tp-rail-link" data-act="rail-nav" data-sid="${h.sid}">
      <span><b>${esc(h.name)}</b><small>${esc(h.role)}</small></span>
      <span>${chips} ${esc(h.metro)} ${esc(h.exit)} · ${h.walkMetres || h.distance} m</span>
      ${detail ? `<span>公交 · ${esc(h.busLines.join(' / '))}</span><span>地面步行接驳 · 导航到站前广场 →</span>` : ''}
    </button>`;
  }

  _onDestInput() {
    this._suggestFor = 'dest';
    this._destStopId = null;
    this._dest = null;
    this._clearPlans();
    this._renderSuggest(this._destInput.value);
  }

  _onDestFocus() {
    this._suggestFor = 'dest';
    this._renderSuggest(this._destInput.value);
  }

  _onDestBlur() {
    setTimeout(() => {
      if (!this._suggestEl) return;
      if ([this._destInput, this._originInput, this._suggestEl].includes(document.activeElement) || this._suggestEl.contains(document.activeElement)) return;
      this._hideSuggest();
    }, 180);
  }

  _onDestKey(e) {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (e.target === this._originInput && !this._originInput.value.trim()) { this._chooseOrigin(null); return; }
      const first = this._suggestEl?.querySelector('[data-suggest-stop], [data-suggest-metro], [data-suggest-place]');
      if (this._suggestVisible && first) {
        first.click();
      } else this._planRoute();
    } else if (e.key === 'Escape') {
      this._hideSuggest();
      e.target.blur();
    }
  }

  /** 两侧同名站台按车辆行驶方向标注；同一方向有多处时附道路与编号。 */
  _stopLabel(stop) {
    const peers = this._stopNames?.get(stop.name);
    if (!peers || peers.length < 2) return stop.name;
    const dir = st => Number.isFinite(st.h) ? bearingName(0, 0, Math.sin(st.h), Math.cos(st.h)) + '行' : '';
    const heading = dir(stop), group = peers.filter(s => dir(s) === heading);
    const road = group.length > 1 ? this.city.edges?.[stop.edge]?.name : '';
    const mark = group.length > 1 ? `${road || '站台'}${group.findIndex(st => st.id === stop.id) + 1}` : '';
    return `${stop.name}（${[heading, mark].filter(Boolean).join(' · ')}）`;
  }

  _renderSuggest(query) {
    if (!this._suggestEl) return;
    const raw = String(query || '').trim();
    const q = raw.replace(/^地铁|地铁站?$|公交站$/g, '') || raw;
    const net = this._net;
    let stops, stations = [];
    if (!q) {
      stops = this._nearestStops(5).map(x => x.stop);
      if (net) stations = nearestEntrances(net, this._loc.x, this._loc.z, 2).map(n => n.station);
    } else {
      const rank = (s, label) => label === raw || s.name === raw ? 0 : label === q || s.name === q ? 1 : 2;
      const order = label => (a, b) => rank(a, label(a)) - rank(b, label(b)) ||
        hypot(this._loc.x, this._loc.z, a.x, a.z) - hypot(this._loc.x, this._loc.z, b.x, b.z);
      stops = this._allStops.filter(st => st.name && (st.name.includes(q) || this._stopLabel(st) === raw))
        .sort(order(st => this._stopLabel(st))).slice(0, 8);
      if (net) stations = net.stations.filter(S => stationLabel(S.name).includes(q))
        .sort(order(S => stationLabel(S.name))).slice(0, 5);
    }
    const pRows = q ? this._placeRowsHTML(q) : '';
    const resetStart = this._suggestFor === 'origin' ? `<button type="button" class="tp-suggest-row tp-mypos" data-act="origin-reset">
      <span class="tp-suggest-m">${IC.locate}</span><span class="tp-suggest-main"><b>我的位置</b><small>从当前所在地点出发</small></span>
      </button>` : '';
    if (!stops.length && !stations.length && !pRows && !resetStart) {
      this._suggestEl.innerHTML = '<div class="tp-suggest-empty">未找到匹配的地点、公交站或地铁站</div>';
      this._suggestEl.hidden = false;
      this._suggestVisible = true;
      return;
    }
    const mRows = stations.map(S => {
      const dist = hypot(this._loc.x, this._loc.z, S.x, S.z);
      const chips = S.lines.map(l => { const L = net.lineById.get(l); return `<i class="tp-mchip" style="--c:${L.color}">${l}</i>`; }).join('');
      return `<button type="button" class="tp-suggest-row" data-suggest-metro="${S.id}">
        <span class="tp-suggest-m">${IC.metro}</span>
        <span class="tp-suggest-main"><b>${esc(stationLabel(S.name))}</b><small>地铁 ${chips}</small></span>
        <span class="tp-suggest-dist">${fmtDist(dist)}</span>
      </button>`;
    }).join('');
    const sRows = stops.map(stop => {
      const dist = hypot(this._loc.x, this._loc.z, stop.x, stop.z);
      const names = this._stopLines(stop).slice(0, 3).map(l => l.name).join(' · ');
      return `<button type="button" class="tp-suggest-row" data-suggest-stop="${stop.id}">
        <span class="tp-suggest-m is-bus">${IC.bus}</span>
        <span class="tp-suggest-main"><b>${esc(this._stopLabel(stop))}</b><small>${esc(names)}</small></span>
        <span class="tp-suggest-dist">${fmtDist(dist)}</span>
      </button>`;
    }).join('');
    // 回车会选第一项，精确的显示名不能被模糊命中的道路/地标抢走。
    const exactStop = stops.some(st => st.name === raw || this._stopLabel(st) === raw);
    const exactMetro = stations.some(S => S.name === raw || stationLabel(S.name) === raw);
    this._suggestEl.innerHTML = resetStart + (exactStop ? sRows + mRows + pRows : exactMetro || raw.includes('地铁') ? mRows + sRows + pRows : pRows + mRows + sRows);
    this._suggestEl.scrollTop = 0;
    this._suggestEl.hidden = false;
    this._suggestVisible = true;
  }

  _hideSuggest() {
    if (!this._suggestEl) return;
    this._suggestEl.hidden = true;
    this._suggestVisible = false;
  }

  _clearPlans() {
    this._road = null;
    this._selectedLineId = null;
    this._plans = [];
    this._selectedPlan = null;
    this._renderNavEmpty();
    this._drawNavPreview();
    this._updateMapChip();
  }

  _chooseOrigin(point) {
    this._origin = point;
    this._originInput.value = point?.name || '';
    this._originInput.blur();
    this._hideSuggest();
    this._clearPlans();
    this._renderOrigin();
  }

  _assignEndpoint(point) {
    if (!point) return;
    if (this._suggestFor === 'origin') this._chooseOrigin(point);
    else {
      if (point.stopId != null) this._chooseDest(point.stopId);
      else if (point.stationId != null) this._chooseMetroDest(point.stationId);
      else this._choosePointDest(point);
      this._planRoute();
    }
  }

  _swapTrip() {
    const dest = this._resolveDest();
    if (!dest) { this._destInput.focus(); return; }
    const previous = this._startPoint();
    this._chooseOrigin(dest);
    if (previous.stopId != null) this._chooseDest(previous.stopId);
    else if (previous.stationId != null) this._chooseMetroDest(previous.stationId);
    else this._choosePointDest({ ...previous, name: previous.name === '我的位置' ? '原出发位置' : previous.name });
    this._planRoute();
  }

  _chooseDest(stopId) {
    const st = this._stopById(stopId);
    if (!st) return;
    this._dest = { kind: 'stop', id: st.id };
    this._destStopId = st.id;
    this._destInput.value = this._stopLabel(st);
    this._hideSuggest();
    this._clearPlans();
    this._destInput.blur();
  }

  _chooseMetroDest(sid) {
    const S = this._net?.byId.get(sid);
    if (!S) return;
    this._dest = { kind: 'metro', id: S.id };
    this._destStopId = null;
    this._destInput.value = stationLabel(S.name);
    this._hideSuggest();
    this._clearPlans();
    this._destInput.blur();
  }

  /** 目的地 → {x, z, name, stopId? | stationId?} */
  _resolveDest() {
    const d = this._dest;
    if (d && d.kind === 'point') return { x: d.x, z: d.z, name: d.name };
    if (d && d.kind === 'metro') { const S = this._net?.byId.get(d.id); if (S) return { x: S.x, z: S.z, name: stationLabel(S.name), stationId: S.id }; }
    if (d && d.kind === 'stop') { const st = this._stopById(d.id); if (st) return { x: st.x, z: st.z, name: this._stopLabel(st), stopId: st.id }; }
    const raw = this._destInput.value.trim();
    if (!raw) return null;
    const q = raw.replace(/^地铁|地铁站?$|公交站$/g, '') || raw;
    const net = this._net;
    let matches = this._allStops.filter(st => this._stopLabel(st) === raw || st.name === raw);
    const S = net?.stations.find(S => S.name === q || stationLabel(S.name) === q);
    if (!matches.length && S) { this._chooseMetroDest(S.id); return this._resolveDest(); }
    if (!matches.length) {
      const pt = this._placeMatches(raw).find(p => p.name === raw || p.aliases?.includes(raw.toLowerCase()) || p.hub?.aliases?.includes(raw));
      if (pt) { this._choosePointDest(pt); return this._resolveDest(); }
      matches = this._allStops.filter(st => st.name?.includes(q));
      const S2 = net?.stations.find(S => stationLabel(S.name).includes(q));
      if (S2 && (!matches.length || raw.includes('地铁'))) { this._chooseMetroDest(S2.id); return this._resolveDest(); }
    }
    if (!matches.length) return null;
    matches.sort((a, b) => hypot(this._loc.x, this._loc.z, a.x, a.z) - hypot(this._loc.x, this._loc.z, b.x, b.z));
    this._chooseDest(matches[0].id);
    return this._resolveDest();
  }

  _planRoute() {
    if (this._originInput.value.trim() && !this._origin) {
      this._showNavMessage('请选择有效起点', '从搜索结果任选一点，或使用我的位置。');
      this._originInput.focus();
      return;
    }
    this._navResultEl.scrollTop = 0;
    const dest = this._resolveDest(), start = this._startPoint();
    this._road = null;
    if (dest && hypot(start.x, start.z, dest.x, dest.z) >= 80) this._planRoads(dest);
    this._planTransit(dest);
    this._renderModeTabs();
    if (this._navMode !== 'transit' && this._road) this._renderRoadResult();
    this._updateMapChip();
  }

  _planTransit(dest) {
    if (!dest) {
      this._showNavMessage('请选择目的地', '输入或点选一个公交站 / 地铁站后再规划');
      this._renderSuggest(this._destInput.value);
      return;
    }
    this._hideSuggest();
    const from = this._startPoint();
    const D = hypot(from.x, from.z, dest.x, dest.z);
    // 枢纽的几个推荐出口距广场不到 80 米，不能在绕出亭口之前就隐藏末段步行。
    const rail = (this.city.transferHubs || this.city.railHubs)?.some(h => h.x === dest.x && h.z === dest.z);
    if (D < (rail ? 4 : 80)) {
      this._plans = [];
      this._selectedPlan = null;
      this._navResultEl.innerHTML = `<div class="tp-empty tp-empty-nav"><span class="tp-empty-ico">${IC.flag}</span><b>您已在目的地附近</b><small>${esc(dest.name)} · ${fmtDist(D)}</small></div>`;
      this._updateMapChip();
      this._drawNavPreview();
      return;
    }
    // 线网最短路缓存按小时失效（发车间隔随时段变化）
    this._plannedAt=this._serviceKey(); this._plannedDest=dest;
    const key = Math.floor(this._hour());
    if (key !== this._routeCacheKey) { this._routeCache = new Map(); this._routeCacheKey = key; }
    let plans = [];
    try { plans = planTrips(this.city, { from, dest, ops: this._ops, routeCache: this._routeCache, max: 5, hour: this._hour(), busNow: this._busNow(), buses: this._buses, timeScale: this.opts.getTimeScale?.(), fixed: this.opts.fixedTime }); }
    catch (e) { console.warn('[phone plan]', e); plans = []; }
    if (!plans.length) {
      this._plans = [];
      this._selectedPlan = null;
      this._showNavMessage('无可达方案', '当前起点与目的地之间没有合适的公交 / 地铁方案');
      this._updateMapChip();
      this._drawNavPreview();
      return;
    }
    for (const p of plans) p.lineIds = p.busLines;
    this._plans = plans;
    this._selectedPlan = plans[0];
    this._selectedLineId = plans[0].busLines[0] ?? null;
    this._renderNavResults();
    this._updateMapChip();
    if (this.isOpen && this._tab === 'map') this._drawMap();
  }

  _showNavMessage(title, sub) {
    if (!this._navResultEl) return;
    this._navResultEl.innerHTML = `<div class="tp-empty tp-empty-nav"><span class="tp-empty-ico">${IC.nav}</span><b>${esc(title)}</b><small>${esc(sub)}</small></div>`;
  }

  _renderNavResults() {
    if (!this._navResultEl) return;
    if (this._navMode !== 'transit' && this._road) { this._renderRoadResult(); return; }
    this._renderModeTabs();
    if (!this._plans.length) { this._renderNavEmpty(); this._drawNavPreview(); return; }
    const off = this._ops ? '' : '<div class="tp-nav-note">地铁实时数据不可用，时间为估算值</div>';
    const svc = this._net && !inService(this._hour()) ? `<div class="tp-nav-note is-warn">地铁运营时间 ${fmtHM(METRO_SERVICE.first)}–${fmtHM(METRO_SERVICE.last)}，${this._plans.some(p => p.metroLines.length) ? '仅剩在途末班车，请留意到站时间' : '当前无可乘班次'}</div>` : '';
    this._sortPlanList();
    const idx = Math.max(0, this._plans.indexOf(this._selectedPlan));
    // Viewing a line clears its journey highlight. Reopening navigation must restore the visible option's map.
    this._selectedPlan = this._plans[idx];
    this._navResultEl.innerHTML = `<div class="tp-result-head"><span>${this._plans.length} 个方案</span>
      <div class="tp-plan-sort" role="group" aria-label="出行偏好">${[['time','推荐'], ['walk','步行少'], ['transfer','换乘少']].map(([id, name]) =>
        `<button class="tp-action-ghost" type="button" data-act="sort-plans" data-sort="${id}" aria-pressed="${id === (this._planSort || 'time')}">${name}</button>`).join('')}</div></div>
      ${svc}${off}
      <div class="tp-options" role="group" aria-label="可选出行路线">
        ${this._plans.map((plan, i) => `<button class="tp-option" type="button" data-plan-idx="${i}" aria-pressed="${i === idx}">
          <b>${this._mins(plan.time)}<small> 分钟</small></b><span>${this._planTitle(plan)}</span><small>步行 ${fmtDist(plan.walkDist)} · ${this._transfers(plan)} 次换乘</small>
        </button>`).join('')}
      </div>
      ${this._planCardHTML(this._plans[idx], idx)}`;
    const options = this._navResultEl.querySelector('.tp-options');
    const choice = options.children[idx];
    options.scrollLeft = choice.offsetLeft - (options.clientWidth - choice.offsetWidth) / 2;
    this._drawNavPreview();
  }

  _transfers(plan) {
    return Math.max(0, plan.legs.filter(l => l.type === 'bus' || l.type === 'metro').length - 1);
  }

  _sortPlanList() {
    this._plans.sort((a, b) => this._planSort === 'walk' ? a.walkDist - b.walkDist || a.time - b.time :
      this._planSort === 'transfer' ? this._transfers(a) - this._transfers(b) || a.time - b.time : a.time - b.time);
  }

  _drawNavPreview() {
    if (!this._preview) return;
    const plan = this._navMode === 'transit' && this._selectedPlan;
    this._preview.hidden = this._showMap.hidden = !plan;
    this._navPage.classList.toggle('has-trip', !!plan);
    if (!plan) this._navPage.classList.remove('is-map');
    if (!plan || !this.isOpen || this._tab !== 'nav') return;
    this._previewCaption.textContent = `${plan.tag} · 约 ${this._mins(plan.time)} 分钟 · 步行 ${fmtDist(plan.walkDist)}`;
    requestAnimationFrame(() => {
      if (plan !== this._selectedPlan || this._preview.hidden || this._tab !== 'nav' || !this.isOpen || this._disposed || !this._previewCanvas.clientWidth) return;
      this._previewView ??= new CityMapView(this._previewCanvas, this.city, { maxZoom: 12 });
      const data = this._planRouteData(plan);
      this._previewView.draw({ fitPoints: data.legs.flatMap(l => l.points), selectedIds: [],
        showStops: false, navLegs: data.legs, navStops: [{...this._startPoint(), label: '起点'}, ...data.navStops],
        metro: { highlight: plan.metroLines } });
    });
  }

  _updateNavLive() {
    for (const badge of this._navResultEl.querySelectorAll('[data-live-board]')) {
      const line = this._lineById(badge.dataset.line);
      const a = line && this._lineArrivals(line, Number(badge.dataset.sid), badge.dataset.rev === '1')[0];
      const txt = a ? '实时：' + this._etaString(a) + (a.bus.fleetId ? ' · ' + a.bus.fleetId : '') : '暂无车辆到站预报';
      if (badge.textContent !== txt) badge.textContent = txt;
    }
  }

  _mins(sec) { return Math.max(1, Math.round(sec / 60)); }

  _metroName(id) { const L = this._net?.lineById.get(id); return L ? L.name : `${id}号线`; }
  _metroStationName(id) { return this._net?.byId.get(id)?.name || '未知车站'; }

  _legHTML(l) {
    const step = (ico, cls, col, body) => `<div class="tp-step"><span class="tp-step-ico${cls ? ' ' + cls : ''}"${col ? ` style="--c:${col}"` : ''}>${ico}</span><span class="tp-step-text">${body}</span></div>`;
    const sm = (t) => `<small>${t}</small>`;
    if (l.crossing) {
      const r = l.crossing, to = this._stopById(r.to);
      const via = r.signal ? '按行人信号过斑马线' : '确认来车让行后过斑马线';
      return step(IC.walk, 'is-walk', null, `沿 <b>${esc(r.road)}</b> 步行 <b class="n">${fmtDist(r.dist)}</b>，${via}，到 <b>${esc(to ? this._stopLabel(to) : l.toName)}</b>${sm('约 ' + this._mins(r.time) + ' 分钟，含过街等候估计')}`);
    }
    if (l.type === 'walk') return step(IC.walk, 'is-walk', null, `步行 <b class="n">${fmtDist(l.dist)}</b> 到 <b>${esc(l.toName)}</b>${sm(`约 ${this._mins(l.time)} 分钟`)}`);
    if (l.type === 'bus') {
      const line = this._lineById(l.lineId), board = this._stopName(l.fromStopId);
      const zone = this._waitingZone(l.fromStopId, l.lineId);
      const live = line && this._lineArrivals(line, l.fromStopId, l.rev)[0];
      const txt = live ? '实时：' + this._etaString(live) + (live.bus.fleetId ? ' · ' + live.bus.fleetId : '') : '暂无车辆到站预报';
      return step(IC.bus, 'is-bus-leg', this._lineColor(line), `<b>${esc(board)}</b>${zone?.label && !zone.drop ? ` <span class="tp-wait-zone">${esc(zone.label)}</span>` : ''} 上车
        <span class="tp-leg-line"><strong>${esc(line?.name || '公交')}</strong><span>${line?.loop ? '' : '往 '}${esc(l.directionName)}</span></span>
        <span class="tp-live-board" data-live-board data-line="${l.lineId}" data-sid="${l.fromStopId}" data-rev="${+!!l.rev}">${esc(txt)}</span>
        ${sm(`${l.waitSource || '班距'}估等 ${Math.ceil(l.wait / 60)} 分钟（已计入总时长） · 乘坐 ${l.stops} 站 · 车程约 ${this._mins(l.ride)} 分钟`)}
        <b class="tp-step-drop">${esc(this._stopName(l.toStopId))}</b> 下车`);
    }
    if (l.type === 'busTransfer') return step(IC.transfer, '', null, `在 <b>${esc(this._stopName(l.stopId))}</b> 换乘公交`);
    if (l.type === 'metroIn') return step(IC.metro, 'is-metro', null, `从 <b>${esc(stationLabel(this._metroStationName(l.station)))} ${esc(l.entrance)}</b> 进站${sm(`安检、进闸约 ${this._mins(l.time)} 分`)}`);
    if (l.type === 'metro') {
      const L = this._net?.lineById.get(l.lineId);
      return step(IC.metro, 'is-mline', L?.color, `乘 <b>地铁${esc(this._metroName(l.lineId))}${l.lineId===10?(l.express?' 快车':' 普车'):''}</b><em>往 ${esc(l.toward)}</em><b class="n">${l.stations.length - 1}</b> 站，到 <b>${esc(metroDisplayStop(this._metroStationName(l.to),{short:true}))}</b>${sm(`${l.wait > 0 ? `候车约 ${this._mins(l.wait)} 分 · ` : ''}车程约 ${this._mins(l.ride)} 分`)}`);
    }
    if (l.type === 'transfer') {
      const L = this._net?.lineById.get(l.toLine);
      return step(IC.transfer, 'is-mline', L?.color, `在 <b>${esc(metroDisplayStop(this._metroStationName(l.station),{short:true}))}</b> 站内换乘 <b>${esc(this._metroName(l.toLine))}</b>${sm(`换乘走行 + 候车约 ${this._mins(l.time)} 分`)}`);
    }
    if (l.type === 'metroOut') return step(IC.metro, 'is-metro', null, `从 <b>${esc(l.entrance)}</b> 出站${sm(`出站约 ${this._mins(l.time)} 分`)}`);
    return '';
  }

  _planTitle(plan) {
    const parts = [];
    for (const l of plan.legs) {
      if (l.type === 'bus') parts.push(`<span class="tp-pt"><i style="--c:${this._lineColor(this._lineById(l.lineId))}"></i>${esc(this._lineById(l.lineId)?.name || '')}</span>`);
      else if (l.type === 'metro') { const L = this._net?.lineById.get(l.lineId); parts.push(`<span class="tp-pt is-metro"><i style="--c:${L?.color}"></i>${esc(L?.name || '')}</span>`); }
    }
    return parts.length ? parts.join('<em class="tp-pt-arrow">›</em>') : '<span class="tp-pt">步行前往</span>';
  }

  _planCardHTML(plan, idx) {
    const steps = plan.legs.map(l => this._legHTML(l)).join('');
    const last = plan.legs[plan.legs.length - 1];
    const dest = last?.type === 'bus' ? this._stopName(last.toStopId) : last?.toName;
    const end = `<div class="tp-step"><span class="tp-step-ico is-end">${IC.flag}</span><span class="tp-step-text">到达 <b>${esc(dest || '目的地')}</b></span></div>`;
    const transfers = this._transfers(plan);
    const tagCls = plan.kind === 'metro' || plan.kind === 'mix' ? 'metro' : plan.kind === 'walk' ? 'walk' : transfers ? 'transfer' : 'direct';
    return `<article class="tp-plan-card is-selected" aria-label="${esc(plan.tag)}方案">
      <div class="tp-plan-top"><span class="tp-plan-tag ${tagCls}">${esc(plan.tag)}</span><b class="tp-plan-title">${this._planTitle(plan)}</b><em class="tp-plan-time"><b>${this._mins(plan.time)}</b>分钟</em></div>
      <div class="tp-plan-steps">${steps}${end}</div>
      <div class="tp-plan-foot"><span>全程步行 ${fmtDist(plan.walkDist)} · 换乘 ${transfers} 次</span><button type="button" class="tp-map-btn" data-act="plan-map" data-plan-idx="${idx}">${IC.map}展开全图</button></div>
      ${!this._origin ? `<button class="tp-follow-trip" type="button" data-act="follow-trip">${IC.nav} 开始引导</button>` : '<small class="tp-preview-only">自选起点的路线只作预览；可将起点换成我的位置。</small>'}
    </article>`;
  }

  _selectPlan(idx) {
    const plan = this._plans[idx];
    if (!plan) return;
    this._selectedPlan = plan;
    this._selectedLineId = plan.busLines[0] ?? null;
    this._vehicleMapId = null;
    this._renderNavResults();
    this._updateMapChip();
    if (this.isOpen && this._tab === 'map') this._drawMap();
  }

  _segmentPoints(seg) {
    const line = this._lineById(seg.lineId);
    const from = this._stopById(seg.fromStopId), to = this._stopById(seg.toStopId);
    if (!line || !from || !to) return [];
    const geo = this._geo(line, seg.rev);
    const a = geo.stopAt?.find(s => s.stopId === seg.fromStopId);
    const b = geo.stopAt?.find(s => s.stopId === seg.toStopId);
    if (!a || !b || !geo.points?.length) return [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
    const out = [{ x: from.x, z: from.z }];
    const pts = geo.points;
    if (line.loop && b.s < a.s) {
      for (const p of pts) if (p.s >= a.s) out.push({ x: p.x, z: p.z });
      for (const p of pts) if (p.s <= b.s) out.push({ x: p.x, z: p.z });
    } else {
      const lo = Math.min(a.s, b.s), hi = Math.max(a.s, b.s);
      for (const p of pts) if (p.s >= lo && p.s <= hi) out.push({ x: p.x, z: p.z });
    }
    out.push({ x: to.x, z: to.z });
    return out;
  }

  /** 地图分段：步行虚线、公交线色、地铁线色（粗） */
  _planRouteData(plan) {
    const legs = [], navStops = [];
    for (const l of plan.legs) {
      if (l.type === 'walk') legs.push({ points: l.crossing?.points || l.railPath || [l.from, l.to], color: '#d7e8f7', dash: true, width: 2.2 });
      else if (l.type === 'bus') legs.push({ points: this._segmentPoints(l), color: this._lineColor(this._lineById(l.lineId)), width: 3.6 });
      else if (l.type === 'metro' && this._net) legs.push({ points: metroTrackBetween(this._net, l.lineId, l.from, l.to), color: this._net.lineById.get(l.lineId)?.color || ACCENT, width: 4.6 });
    }
    // 标注：进站口、换乘、出站口、目的地
    for (let i = 0; i < plan.legs.length; i++) {
      const l = plan.legs[i];
      if (l.crossing) navStops.push({ x: l.crossing.cw.x, z: l.crossing.cw.z, label: '斑马线' });
      if (l.type === 'bus' && plan.legs[i - 1]?.type !== 'busTransfer') {
        const st = this._stopById(l.fromStopId);
        if (st) navStops.push({ x: st.x, z: st.z, label: '上车' });
      }
      if (l.type === 'metroIn') { const w = plan.legs[i - 1]; if (w && w.type === 'walk') navStops.push({ x: w.to.x, z: w.to.z, label: `${l.entrance} 进站` }); }
      if (l.type === 'metroOut') { const w = plan.legs[i + 1]; if (w && w.type === 'walk') navStops.push({ x: w.from.x, z: w.from.z, label: `${l.entrance} 出站` }); }
      if (l.type === 'transfer' && this._net) { const S = this._net.byId.get(l.station); if (S) navStops.push({ x: S.x, z: S.z, label: '换乘' }); }
      if (l.type === 'busTransfer') { const st = this._stopById(l.stopId); if (st) navStops.push({ x: st.x, z: st.z, label: '换乘' }); }
    }
    const last = plan.legs[plan.legs.length - 1];
    const dest = last?.type === 'bus' ? this._stopById(last.toStopId) : last?.to;
    if (dest) navStops.push({ x: dest.x, z: dest.z, label: '目的地' });
    return { legs, navStops };
  }

  // ---------------------------------------------------------------- 地铁：数据
  get _ops() { return this._metro?.ops || null; }

  _hour() {
    try { const h = this.opts.getTimeOfDay?.(); if (Number.isFinite(h)) return h; } catch (_) {}
    const o = this._ops;
    if (o && Number.isFinite(o.hour)) return o.hour;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }

  _metroTrains(highlight) {
    const o = this._ops;
    if (!o || !Array.isArray(o.trains)) return [];
    const hl = highlight && highlight.length ? new Set(highlight) : null;
    const out = [];
    for (const t of o.trains) {
      if (t.withdraw || t.closingService) continue;
      if (hl && !hl.has(t.lineId)) continue;
      try {
        const p = t.path.pointAt(t.d);
        out.push({ x: p.x, z: p.z, h: p.h, lineId: t.lineId, dir: t.dir, player: !!t.isPlayer });
      } catch (_) {}
      if (out.length >= 90) break;
    }
    return out;
  }

  /** 某站某线某方向的下一班 {sec, at, arriving} | null；终点方向返回 {terminal:true} */
  _nextTrain(sid, lineId, dir) {
    const L = this._net?.lineById.get(lineId); if (!L) return null;
    if ((dir > 0 && sid === L.lastId) || (dir < 0 && sid === L.firstId)) return { terminal: true };
    const closed = !inService(this._hour());
    const o = this._ops; if (!o || (closed && Number.isFinite(o.hour) && inService(o.hour))) return closed ? { closed: true } : null;
    let arr = [];
    try { arr = o.nextArrivals(sid, lineId, dir) || []; } catch (_) { arr = []; }
    const a = arr[0];
    if (!a) return closed ? { closed: true } : null;
    return { sec: a.eta, at: a.atPlatform, express:a.express, lineId, arriving: a.arriving, next: arr[1] ? arr[1].eta : null, load: a.load };
  }

  _etaLabel(n, long) {
    if (!n) return '<span class="tp-eta-na">—</span>';
    if (n.terminal) return '<span class="tp-eta-na">终点</span>';
    if (n.closed) return '<span class="tp-eta-na">停运</span>';
    const tag=n.lineId===10 ? (n.express?'快车 ':'普车 ') : '';
    if (n.at) return `<b class="is-now">${tag}在站</b>`;
    if (n.arriving || n.sec < 60) return `<b class="is-now">${tag}即将</b>`;
    const m = Math.ceil(n.sec / 60);
    return long ? `${tag}<b>${m}</b> 分钟` : `${tag}<b>${m}</b>分`;
  }

  _toward(L, dir) { return this._net.byId.get(dir > 0 ? L.lastId : L.firstId)?.name || ''; }

  _headwayMin(lineId) {
    const o = this._ops;
    if (!inService(this._hour())) return null;
    try { if (o && o.headway) return Math.round(o.headway(lineId) / 60); } catch (_) {}
    return null;
  }

  _xChips(S, exceptLine) {
    return S.lines.filter(l => l !== exceptLine).map(l => { const L = this._net.lineById.get(l); return `<i class="tp-mchip" style="--c:${L.color}">${l}</i>`; }).join('');
  }

  // ---------------------------------------------------------------- 地铁：线路页
  _matchingLines(pool, metro = false) {
    const raw = this._filter.value.trim().toLowerCase().replace(/\s+/g, '');
    const q = metro ? raw.replace(/^地铁|地铁站?$/g, '') : raw.replace(/^公交|公交站$/g, '');
    if (!q) return pool;
    // 完整线名优先；每次输入只查一遍精确匹配，不为每条线路重复扫描整个表。
    const exact = pool.filter(l => l.name?.toLowerCase() === q || (!metro && matchesBusAlias(l, q)));
    if (exact.length) return exact;
    const hubs = (this.city.transferHubs || this.city.railHubs || []).filter(h => railMatches(h, q));
    return pool.filter(line => {
      if (hubs.some(h => metro ? h.lines.includes(line.id) : h.busLines.includes(line.name))) return true;
      if (String(line.name || line.id).toLowerCase().includes(q) || (metro && (line.role?.toLowerCase().includes(q) || line.id===10 && WEST_AIRPORT_BRAND.includes(q)))) return true;
      if (metro) return line.stations.some(s => stationLabel(this._metroStationName(s.id)).toLowerCase().includes(q));
      const tour = tourProgram(line);
      if (tour && (tour.short.includes(q) || tour.places.some(p => p.title.includes(q)))) return true;
      return [...(line.stops || []), ...(line.stopsBack || [])].some(id => {
        const st = this._stopById(id);
        return st && (st.name.toLowerCase().includes(q) || this._stopLabel(st).toLowerCase().includes(q));
      });
    });
  }
  _lastTrains(lineId) {
    return !inService(this._ops?.hour) && !!this._ops?.trains.some(t => (lineId == null || t.lineId === lineId) &&
      !t.withdraw && !t.closingService && t.stopIdx > 0 && t.stopIdx < t.path.stops.length - 1);
  }
  _syncSeg(detail) {
    this._filter.hidden = !!detail;
    if (!this._segWrap) return;
    this._segWrap.hidden = !!detail;
    for (const b of this._segWrap.querySelectorAll('[data-seg]')) b.classList.toggle('is-active', b.dataset.seg === this._linesSeg);
  }

  _setSeg(seg) {
    if (seg === this._linesSeg) return;
    this._linesSeg = seg;
    this._tramMap=false;this._tramRenderHTML=null;
    this._metroLineId = null; this._metroStationId = null; this._detailLineId = null;
    this._linePageEl.scrollTop = this._lineDetailEl.scrollTop = 0;
    this._renderLinePage();
    this._updateMapChip();
  }

  _renderMetroList() {
    const net = this._net;
    this._metroLineId = null; this._metroStationId = null;
    this._lineListEl.hidden = false;
    this._lineDetailEl.hidden = true;
    this._syncSeg(false);
    const o = this._ops, open = inService(this._hour());
    const svc = `<div class="tp-metro-svc${open ? '' : ' is-off'}"><i></i>${open ? '运营中' : this._lastTrains() ? '末班车在途' : '已停运'} · 首班 ${fmtHM(METRO_SERVICE.first)} · 末班 ${fmtHM(METRO_SERVICE.last)}${o ? '' : ' · 实时数据不可用'}</div>`;
    const matches = this._matchingLines(net.lines, true);
    this._lineListEl.innerHTML = svc + (!matches.length ? '<div class="tp-empty">无匹配线路</div>' : '') + matches.map(L => {
      const n = o ? o.trains.filter(t => t.lineId === L.id && !t.withdraw && !t.closingService).length : null;
      const hw = this._headwayMin(L.id);
      const ends = `${this._metroStationName(L.firstId)} ⇄ ${this._metroStationName(L.lastId)}`;
      return `<button type="button" class="tp-line-row tp-mline-row" data-metro-line="${L.id}" style="--c:${L.color}">
        <span class="tp-mline-badge">${L.id}</span>
        <span class="tp-line-main">
          <span class="tp-line-name">地铁${esc(L.name)}${L.id===10?' · '+WEST_AIRPORT_BRAND:''}<em>${L.id===10 ? '快慢车' : L.express ? '快线·站站停' : L.segs.some(s => s.kind === 'elev') ? '含高架' : '地下'}</em></span>
          <span class="tp-line-sub">${esc(L.id===10?WEST_AIRPORT_LINK:ends)}</span>
          ${L.id===10?`<span class="tp-line-sub tp-mactual">列车首末站：${esc(ends)}</span>`:''}
          <span class="tp-line-sub">${L.stations.length} 站 · ${(L.length / 1000).toFixed(1)} km${hw ? ` · 约 ${hw} 分钟一班` : ''}${n != null ? ` · ${n} 列在线` : ''}</span>
        </span>
        <span class="tp-line-arrow">${IC.chevron}</span>
      </button>`;
    }).join('');
  }

  _openMetroLine(id) {
    this._metroLineId = Number(id); this._metroStationId = null;
    this._selectedPlan = null;
    this._renderMetroLine(false);
    this._updateMapChip();
  }

  _renderMetroLine(keepScroll) {
    const net = this._net, L = net.lineById.get(this._metroLineId);
    if (!L) { this._renderMetroList(); return; }
    const keep = this._lineDetailEl.scrollTop;
    this._lineListEl.hidden = true;
    this._lineDetailEl.hidden = false;
    this._syncSeg(true);
    const hw = this._headwayMin(L.id), open = inService(this._hour());
    const fl = firstLastAt(net, this._ops, L.id, L.firstId, 1), fl2 = firstLastAt(net, this._ops, L.id, L.lastId, -1);
    const n = this._ops ? this._ops.trains.filter(t => t.lineId === L.id && !t.withdraw && !t.closingService).length : null;
    const rows = L.stations.map((q, i) => {
      const S = net.byId.get(q.id);
      const terminal = i === 0 || i === L.stations.length - 1;
      return `<button type="button" class="tp-mst${S.transfer ? ' is-x' : ''}${terminal ? ' is-terminal' : ''}" data-metro-station="${S.id}" style="--c:${L.color}">
        <span class="tp-mst-node"></span>
        <span class="tp-mst-name"><b title="${esc(metroDisplayStop(S.name))}">${esc(metroDisplayStop(S.name,{short:true}))}</b>${this._xChips(S, L.id)}${S.kind === 'elevated' ? '<em>高架</em>' : ''}</span>
        <span class="tp-mst-eta">${this._etaLabel(this._nextTrain(S.id, L.id, 1))}</span>
        <span class="tp-mst-eta">${this._etaLabel(this._nextTrain(S.id, L.id, -1))}</span>
      </button>`;
    }).join('');
    this._lineDetailEl.innerHTML = `
      <div class="tp-detail-head">
        <button type="button" class="tp-icon-btn" data-act="metro-back" aria-label="返回地铁线路列表">${IC.back}</button>
        <span class="tp-detail-title"><span class="tp-mline-badge sm" style="--c:${L.color}">${L.id}</span><b>地铁${esc(L.name)}${L.id===10?' · '+WEST_AIRPORT_BRAND:''}</b><em>${L.id===10 ? '快慢车' : L.express ? '快线·站站停' : '地铁'}</em></span>
        <button type="button" class="tp-icon-btn" data-act="detail-map" aria-label="在地图查看" title="在地图查看">${IC.map}</button>
      </div>
      <div class="tp-detail-sub">${L.stations.length} 站 · ${(L.length / 1000).toFixed(1)} km${hw ? ` · 约 ${hw} 分钟一班` : ''}${n != null ? ` · ${n} 列在线` : ''}</div>
      ${L.id===10?`<section class="tp-mwest"><b>${WEST_AIRPORT_LINK}</b><span>${WEST_AIRPORT_ACTUAL}</span><div>${['lj-west','airport-terminal'].map(id=>(this.city.transferHubs||[]).find(h=>h.id===id)).filter(Boolean).map(h=>`<button type="button" data-act="rail-nav" data-sid="${h.sid}">${esc(h.id==='lj-west'?'去临江西站':'去机场航站楼')}</button>`).join('')}</div></section>`:L.role?`<div class="tp-mrole">${esc(L.role)}</div>`:''}
      <div class="tp-mtimes">
        <div><small>往 ${esc(this._toward(L, 1))}</small><span>${this._metroStationName(L.firstId)} 首 <b>${fmtHM(fl.first)}</b> 末 <b>${fmtHM(fl.last)}</b></span></div>
        <div><small>往 ${esc(this._toward(L, -1))}</small><span>${this._metroStationName(L.lastId)} 首 <b>${fmtHM(fl2.first)}</b> 末 <b>${fmtHM(fl2.last)}</b></span></div>
      </div>
      ${open ? '' : `<div class="tp-nav-note is-warn">${this._lastTrains(L.id) ? '末班车在途，始发站已停止发车' : '当前不在运营时段'}（${fmtHM(METRO_SERVICE.first)}–${fmtHM(METRO_SERVICE.last)}）</div>`}
      <div class="tp-mst-head"><span>车站</span><em>往 ${esc(this._toward(L, 1))}</em><em>往 ${esc(this._toward(L, -1))}</em></div>
      <div class="tp-mst-list">${rows}</div>`;
    this._lineDetailEl.scrollTop = keepScroll ? keep : 0;
  }

  _openMetroStation(sid, back) {
    this._linesSeg = 'metro';
    this._metroStationId = Number(sid);
    this._metroBack = back || (this._metroLineId != null ? 'line' : 'list');
    if (this._tab !== 'lines') this._setTab('lines');
    this._renderMetroStation(false);
    this._updateMapChip();
  }

  _renderMetroStation(keepScroll) {
    const net = this._net, S = net.byId.get(this._metroStationId);
    if (!S) { this._metroStationId = null; this._renderLinePage(); return; }
    const keep = this._lineDetailEl.scrollTop;
    this._lineListEl.hidden = true;
    this._lineDetailEl.hidden = false;
    this._syncSeg(true);
    const I = stationInfo(this.city, S.id);
    const hub = railHubFor(this.city, S.id);
    const airportService = this.city.airport?.hub?.metroServices?.find(m=>m.station===S.id && m.line===10);
    const d = hypot(this._loc.x, this._loc.z, S.x, S.z);
    const kind = S.kind === 'elevated' ? '高架站' : '地下站';
    const lineCards = S.lines.map(lid => {
      const L = net.lineById.get(lid);
      const dirRow = (dir) => {
        const n = this._nextTrain(S.id, lid, dir);
        if (n && n.terminal) return '';
        const fl = firstLastAt(net, this._ops, lid, S.id, dir);
        const nx = n && n.next != null && !n.closed ? ` · 下一班 ${Math.max(1, Math.ceil(n.next / 60))} 分` : '';
        return `<div class="tp-mdir"><span class="tp-mdir-to">往 <b>${esc(this._toward(L, dir))}</b></span><span class="tp-mdir-eta">${this._etaLabel(n, true)}${nx}</span><span class="tp-mdir-fl">首 ${fmtHM(fl.first)} · 末 ${fmtHM(fl.last)}</span></div>`;
      };
      return `<div class="tp-mcard" style="--c:${L.color}"><div class="tp-mcard-h"><span class="tp-mline-badge sm">${L.id}</span><b>地铁${esc(L.name)}</b></div>${dirRow(1)}${dirRow(-1)}</div>`;
    }).join('');
    const ents = I.entrances.map(e => {
      const near = [];
      if (e.landmark) near.push(`${esc(e.landmark.name)} ${fmtDist(e.landmark.d)}`);
      for (const b of e.bus) near.push(`公交 ${esc(b.name)} ${fmtDist(b.d)}`);
      return `<div class="tp-ment"><span class="tp-ment-l">${esc(e.label.replace('口', ''))}</span><span class="tp-ment-main"><b>${esc(e.label)} · ${esc(e.dir)}侧</b><small>${near.length ? near.join(' · ') : '附近暂无地标与公交站'}</small></span><span class="tp-ment-d">${fmtDist(hypot(this._loc.x, this._loc.z, e.x, e.z))}</span></div>`;
    }).join('');
    this._lineDetailEl.innerHTML = `
      <div class="tp-detail-head">
        <button type="button" class="tp-icon-btn" data-act="metro-station-back" aria-label="返回">${IC.back}</button>
        <span class="tp-detail-title"><span class="tp-msta-ico">${IC.metro}</span><b>${esc(stationLabel(S.name))}</b><em>${S.transfer ? '换乘站' : kind}</em></span>
        <button type="button" class="tp-icon-btn" data-act="metro-station-map" data-sid="${S.id}" aria-label="在地图查看" title="在地图查看">${IC.map}</button>
      </div>
      <div class="tp-detail-sub">${kind} · ${S.lines.map(l => '地铁' + esc(this._metroName(l))).join('、')} · 距你 ${fmtDist(d)}</div>
      ${S.transfer ? `<div class="tp-mtip">${IC.transfer}<span>可在本站换乘 ${S.lines.map(l => esc(this._metroName(l))).join(' / ')}，站内换乘约 3 分钟</span></div>` : ''}
      ${hub ? this._railLink(hub, true) : ''}
      ${airportService ? `<div class="tp-mtip"><span>${esc(airportService.exit)}往临江机场航站楼；B口从地面换乘4号线，须出闸。</span></div>` : ''}
      ${lineCards}
      <div class="tp-section-head tp-ment-head"><span>出入口</span><em>${I.entrances.length} 个</em></div>
      <div class="tp-ment-list">${ents || '<div class="tp-empty">暂无出入口数据</div>'}</div>
      <button type="button" class="tp-plan-btn tp-mgo" data-act="metro-nav" data-sid="${S.id}">导航到 ${esc(stationLabel(S.name))}</button>`;
    this._lineDetailEl.scrollTop = keepScroll ? keep : 0;
  }

  _metroStationBack() {
    this._metroStationId = null;
    if (this._metroBack === 'map') { this._renderLinePage(); this._setTab('map'); return; }
    if (this._metroBack === 'svc') { this._renderLinePage(); this._setTab('svc'); return; }
    this._renderLinePage();
  }

  // ---------------------------------------------------------------- 地铁：地图页 / 出行页卡片
  _nearMetroRowHTML() {
    const net = this._net; if (!net) return '';
    const n = nearestEntrances(net, this._loc.x, this._loc.z, 1)[0];
    if (!n || n.d > 3000) return '';
    const S = n.station;
    const chips = S.lines.map(l => `<i class="tp-mchip" style="--c:${net.lineById.get(l).color}">${l}</i>`).join('');
    return `<button type="button" class="tp-stop-row tp-mnear" data-map-station="${S.id}">
      <span class="tp-stop-no is-metro">${IC.metro}</span>
      <span class="tp-stop-main"><b>${esc(stationLabel(S.name))} ${esc(n.e.label)}</b><small>地铁 ${chips} · ${bearingName(this._loc.x, this._loc.z, n.e.x, n.e.z)}方向</small></span>
      <span class="tp-stop-dist">${fmtDist(n.d)}</span>
      <span class="tp-stop-chev">${IC.chevron}</span>
    </button>`;
  }

  /** 地铁站卡片（地图页点选 / 出行页附近车站） */
  _metroStationCardHTML(S, closable) {
    const net = this._net;
    const ent = nearestEntrances({ ...net, entrances: S.entrances }, this._loc.x, this._loc.z, 1)[0];
    const rows = [];
    for (const lid of S.lines) {
      const L = net.lineById.get(lid);
      for (const dir of [1, -1]) {
        const n = this._nextTrain(S.id, lid, dir);
        if (n && n.terminal) continue;
        rows.push(`<div class="tp-svc-item tp-mrow"><i style="--c:${L.color}"></i><b>${esc(L.name)} 往 ${esc(this._toward(L, dir))}</b><span>${this._etaLabel(n, true)}</span></div>`);
      }
    }
    return `<div class="tp-svc-card tp-mstation-card">
      <h4><span class="tp-msta-ico">${IC.metro}</span>${esc(stationLabel(S.name))}<em>${S.transfer ? '换乘站' : S.kind === 'elevated' ? '高架站' : '地下站'}${ent ? ` · ${esc(ent.e.label)} ${fmtDist(ent.d)}` : ''}</em>${closable ? `<button type="button" class="tp-icon-btn tp-mclose" data-act="map-station-close" aria-label="关闭">${IC.close}</button>` : ''}</h4>
      <div class="tp-svc-list">${rows.join('')}</div>
      <div class="tp-svc-row"><button type="button" class="tp-svc-btn" data-act="metro-station" data-sid="${S.id}" data-back="${closable ? 'map' : 'svc'}">车站详情</button><button type="button" class="tp-svc-btn" data-act="metro-nav" data-sid="${S.id}">导航到这里</button></div>
    </div>`;
  }

  _metroSvcHTML() {
    const net = this._net; if (!net) return '';
    const n = nearestEntrances(net, this._loc.x, this._loc.z, 1)[0];
    if (!n) return '';
    const S = n.station;
    const dir = bearingName(this._loc.x, this._loc.z, n.e.x, n.e.z);
    const rows = [];
    for (const lid of S.lines) {
      const L = net.lineById.get(lid);
      for (const d of [1, -1]) {
        const x = this._nextTrain(S.id, lid, d);
        if (x && x.terminal) continue;
        rows.push(`<div class="tp-svc-item tp-mrow"><i style="--c:${L.color}"></i><b>${esc(L.name)} 往 ${esc(this._toward(L, d))}</b><span>${this._etaLabel(x, true)}</span></div>`);
      }
    }
    const walkMin = Math.max(1, Math.round(walkTime(n.d) / 60));
    return `<div class="tp-svc-card tp-msvc">
      <h4><span class="tp-msta-ico">${IC.metro}</span>附近地铁站<em>${esc(stationLabel(S.name))}</em></h4>
      <p>最近出入口 <b>${esc(n.e.label)}</b>：${dir}方向 ${fmtDist(n.d)}，步行约 ${walkMin} 分钟${n.d > 1500 ? '（较远，可骑车或乘公交）' : ''}</p>
      <div class="tp-svc-list">${rows.join('')}</div>
      <div class="tp-svc-row"><button type="button" class="tp-svc-btn" data-act="metro-station" data-sid="${S.id}" data-back="svc">车站详情</button><button type="button" class="tp-svc-btn" data-act="metro-station-map" data-sid="${S.id}">在地图查看</button></div>
    </div>`;
  }

  // ---------------------------------------------------------------- events
  _onPanelClick(e) {
    const svc = e.target.closest('[data-svc]');
    if (svc && this.opts.services) {
      try { this.opts.services.onAction?.(svc.dataset.svc, { ...svc.dataset }); } catch (err) { console.warn('[phone svc]', err); }
      this._svcHtml = null; if(!this.coveredByCab)this._renderServices();
      return;
    }
    const modeBtn = e.target.closest('[data-nav-mode]');
    if (modeBtn) { this._navResultEl.scrollTop = 0; this._setNavMode(modeBtn.dataset.navMode); return; }
    const sugP = e.target.closest('[data-suggest-place]');
    if (sugP) { this._assignEndpoint(this._placeHits?.[Number(sugP.dataset.suggestPlace)]); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const action = act.dataset.act;
      if (action === 'search-dest') {
        this._setTab('nav'); this._destInput.focus(); this._destInput.select(); return;
      }
      if (action === 'bus-nav') {
        this._setTab('nav'); this._chooseDest(Number(act.dataset.sid)); this._planRoute(); return;
      }
      if (action === 'close') { this.close(); return; }
      if (action === 'locate') {
        this.setLocation(this._readLocationOnce());
        this._mapView?.focusOn(this._loc.x, this._loc.z, Math.max(this._mapView.zoom, 3.2));
        return;
      }
      if (action === 'zoom-in') { this._mapView?.zoomBy(1.35); return; }
      if (action === 'zoom-out') { this._mapView?.zoomBy(1 / 1.35); return; }
      if (action === 'map-reset') { this._mapView?.resetView(); return; }
      if (action === 'plan') { this._planRoute(); return; }
      if (action === 'preview-map' || action === 'preview-plans') {
        const map = action === 'preview-map';
        this._navPage.classList.toggle('is-map', map);
        this._drawNavPreview();
        (map ? this._preview.querySelector('[data-act="preview-plans"]') : this._showMap).focus({ preventScroll: true });
        return;
      }
      if (action === 'follow-trip') {
        if (!this._origin && this._selectedPlan) this.close(); // Explore 的 RouteOverlay 已消费所选方案。
        return;
      }
      if (action === 'origin-reset') { this._chooseOrigin(null); return; }
      if (action === 'swap-trip') { this._swapTrip(); return; }
      if (action === 'refresh-buses') { this.refresh(); return; }
      if(action==='tram-dir'&&this.city.tram){this._tramDir=-this._tramDir;this._renderTramLine();return;}
      if(action==='tram-stop'&&this.city.tram){
        const i=Number(act.dataset.index);
        if(Number.isInteger(i)&&this.city.tram.stops[i]){this._tramIndex=i;this._renderTramLine();this._linePageEl.scrollTop=0;}
        return;
      }
      if(action==='tram-map'&&this.city.tram){
        this._tramMap=true;this._mapStationId=null;this._pin=null;this._setTab('map');this._drawMap();return;
      }
      if(action==='tram-map-close'){this._tramMap=false;this._renderNear();this._drawMap();return;}
      if (action === 'sort-plans') {
        this._planSort = act.dataset.sort;
        this._sortPlanList();
        this._selectPlan(0); return;
      }
      if (action === 'watch-stop') {
        this._watchStopId = Number(act.dataset.sid);
        this._openLineDetail(this._detailLineId, { keepScroll: true, keepRail: true });
        this._lineDetailEl.querySelector('[data-act="watch-stop"][aria-pressed="true"]')?.focus({ preventScroll: true });
        return;
      }
      if (action === 'vehicle-map') {
        const b = this._buses.find(b => String(b.id) === act.dataset.vehicle);
        if (!b) return;
        this._vehicleMapId = b.id;
        this._setTab('map');
        requestAnimationFrame(() => {
          if (this._tab !== 'map') return;
          this._drawMap();
          this._mapView.focusOn(b.x, b.z, Math.max(10, this._mapView.zoom));
        });
        return;
      }
      if (action === 'road-go') { this._startRoadNav(); return; }
      if (action === 'road-stop') { this._stopRoadNav(); return; }
      if (action === 'road-map') { this.showRoadOverview(); return; }
      if (action === 'pin-clear') { this._pin = null; this._renderNear(); this._drawMap(); return; }
      if (action === 'pin-go') { const p = this._pin; if (p) { this._pin = null; this._setTab('nav'); this._choosePointDest(p); this._planRoute(); } return; }
      if (action === 'ring-dir') {
        this._ringRev = act.dataset.rev === '1';
        this._watchStopId = this._stopById(this._watchStopId)?.pair ?? null;
        this._openLineDetail(this._detailLineId, { keepScroll: true }); return;
      }
      if (action === 'back-lines') { this._closeLineDetail(); return; }
      if (action === 'metro-back') { this._metroLineId = null; this._renderMetroList(); this._updateMapChip(); return; }
      if (action === 'metro-station-back') { this._metroStationBack(); return; }
      if (action === 'metro-station') { this._openMetroStation(Number(act.dataset.sid), act.dataset.back); return; }
      if (action === 'map-station-close') { this._mapStationId = null; this._renderNear(); this._drawMap(); return; }
      if (action === 'metro-station-map') {
        const S = this._net?.byId.get(Number(act.dataset.sid));
        if (S) { this._mapStationId = S.id; this._selectedPlan = null; this._setTab('map'); this._renderNear(); this._mapView?.focusOn(S.x, S.z, Math.max(this._mapView.zoom, 10)); this._drawMap(); }
        return;
      }
      if (action === 'rail-nav') {
        const hub = railHubFor(this.city, Number(act.dataset.sid));
        if (hub) { this._setTab('nav'); this._choosePointDest(hub); this._planRoute(); }
        return;
      }
      if (action === 'metro-nav') {
        const sid = Number(act.dataset.sid);
        this._setTab('nav'); this._chooseMetroDest(sid); this._planRoute();
        return;
      }
      if (action === 'detail-map') { this._setTab('map'); return; }
      if (action === 'plan-map') {
        this._selectPlan(Number(act.dataset.planIdx));
        this._setTab('map');
        requestAnimationFrame(() => this._drawMap());
        return;
      }
    }

    const tab = e.target.closest('[data-tab]');
    if (tab) { this._setTab(tab.dataset.tab); return; }

    const seg = e.target.closest('[data-seg]');
    if (seg) { this._setSeg(seg.dataset.seg); return; }
    const mline = e.target.closest('[data-metro-line]');
    if (mline) { this._openMetroLine(mline.dataset.metroLine); return; }
    const mst = e.target.closest('[data-metro-station]');
    if (mst) { this._openMetroStation(Number(mst.dataset.metroStation), 'line'); return; }
    const mapSt = e.target.closest('[data-map-station]');
    if (mapSt) {
      const S = this._net?.byId.get(Number(mapSt.dataset.mapStation));
      if (S) { this._mapStationId = S.id; this._renderNear(); this._mapView?.focusOn(S.x, S.z, Math.max(this._mapView.zoom, 6)); this._drawMap(); }
      return;
    }
    const sugM = e.target.closest('[data-suggest-metro]');
    if (sugM) {
      const S = this._net?.byId.get(Number(sugM.dataset.suggestMetro));
      if (S) this._assignEndpoint({ x: S.x, z: S.z, name: stationLabel(S.name), stationId: S.id });
      return;
    }

    const lineRow = e.target.closest('[data-line-id]');
    if (lineRow) { this._openLineDetail(lineRow.dataset.lineId); return; }

    const stopRow = e.target.closest('[data-stop-id]');
    if (stopRow) { this._toggleStop(Number(stopRow.dataset.stopId)); return; }

    const jump = e.target.closest('[data-line-jump]');
    if (jump) {
      const line = this._lineById(jump.dataset.lineJump);
      if (line) {
        this._setSeg('bus');
        this._selectedLineId = line.id;
        this._selectedPlan = null;
        this._setTab('lines');
        this._openLineDetail(line.id);
      }
      return;
    }

    const plan = e.target.closest('[data-plan-idx]');
    if (plan) { this._selectPlan(Number(plan.dataset.planIdx)); return; }

    const sug = e.target.closest('[data-suggest-stop]');
    if (sug) {
      const st = this._stopById(Number(sug.dataset.suggestStop));
      if (st) this._assignEndpoint({ x: st.x, z: st.z, name: this._stopLabel(st), stopId: st.id });
      return;
    }

    if (!e.target.closest('.tp-nav-row') && !e.target.closest('.tp-suggest')) this._hideSuggest();
  }

  _onPanelKey(e) {
    if (e.key === 'Escape') {
      if (this._suggestVisible) this._hideSuggest();
      else if (this._tab === 'nav' && this._navPage.classList.contains('is-map')) this._preview.querySelector('[data-act="preview-plans"]').click();
      else this.close();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
  }
}

installRoadNav(TransitPhone);
