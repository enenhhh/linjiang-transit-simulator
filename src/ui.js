import { mountCockpit } from './cockpit.js';
import { knownSeconds } from './explore/signal_display.js';
import { HABITS } from './bus_habits.js';
import { RIDE_DRIVER_LABEL, RIDE_DRIVER_DIMENSIONS } from './ride_driver_ui.js';
import { hasBusReverse, loopDirection, loopArrow } from './bus_directions.js';
import { WEST_AIRPORT_BRAND, WEST_AIRPORT_LINK, WEST_AIRPORT_ACTUAL, metroDisplayStop } from './metro/public_info.js';
import { AIRPORT_FAST_NAMES } from './metro/airport10.js';
// 游戏 UI：主菜单 / HUD / 暂停 / 设置 / 结算
import { keyOf } from './keymap.js';
import { saveSettings, resetSettings, IS_TOUCH, IS_MOBILE, useTouchUI, METRO_DEFAULTS, METRO_ATO_LABELS } from './settings.js';
import { CityMapView } from './menu_map.js';
import { setupHeadway, metroDriveCap } from './metro/headway.js';
import { installMenu } from './menu.js';
import { formatBusFrequency } from './bus_service.js';
import { busRideTypesForLine as busFleetForLine, BUS_TYPES } from './vehicles.js';
import { createRideLinePicker } from './ride_line_picker.js';
import { metroRideSetup } from './ride_metro_ui.js';
import { turnIcon, fmtNavDist } from './road_nav.js';
import { BusAnnouncementCaption } from './bus_announcement_caption.js';
import { pauseMenuHTML, armQuit, setPauseNote, HelpPanel, HintBar } from './shared_ui.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 统一的内联图标：1em 大小、跟随 currentColor，不使用 emoji。
const ICONS = {
  pause: '<rect x="7" y="5" width="3.2" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.8" y="5" width="3.2" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  play: '<path d="M8.2 5.4 18.4 12 8.2 18.6Z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  compress: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  hazard: '<path d="M12 3.5 21.5 20h-19Z"/><path d="M12 9v5M12 16.8v.1"/>',
  warn: '<path d="M12 3.5 21.5 20h-19Z"/><path d="M12 9v5M12 16.8v.1"/>',
  horn: '<path d="M4 10v4h3l6 4V6l-6 4H4Z"/><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11"/>',
  camera: '<path d="M4 8h3l1.6-2h6.8L17 8h3v10H4Z"/><circle cx="12" cy="13" r="3"/>',
  map: '<path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z"/><path d="M9 4v14M15 6v14"/>',
  person: '<circle cx="12" cy="8" r="3.2"/><path d="M6 20c.4-4 2.7-6 6-6s5.6 2 6 6"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  metro: '<path d="M7 4h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z"/><path d="M4 11h16M8 18l-2 3M16 18l2 3"/><circle cx="8.5" cy="14.5" r=".9" fill="currentColor" stroke="none"/><circle cx="15.5" cy="14.5" r=".9" fill="currentColor" stroke="none"/>',
  bus: '<path d="M5 17V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10M5 12h14M5 17h14M8 17v3M16 17v3"/><circle cx="8.5" cy="14.5" r=".8" fill="currentColor" stroke="none"/><circle cx="15.5" cy="14.5" r=".8" fill="currentColor" stroke="none"/>',
  beam: '<path d="M4 8h5a4 4 0 0 1 0 8H4z"/><path d="M13 9h4M13 12h6M13 15h4"/>',
  sliders: '<path d="M12 2.5 14 5l3-.8.8 3 2.7 1.8-1.2 2.8L21 14.5l-2.8 1.2-.8 3-3-.8L12 21l-1.5-3.1-3 .8-.8-3L3.9 14.5 5 12 3.9 9.5 6.7 8.3l.8-3 3 .8Z"/><circle cx="12" cy="12" r="3.2"/>',
  wxSun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
  wxCloud: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11.5 3.5 3.5 0 0 0 7 18Z"/>',
  wxRain: '<path d="M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 8.5 3.5 3.5 0 0 0 7 15Z"/><path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2"/>',
  wxFog: '<path d="M5 9h14M3 13h18M6 17h12"/>',
};
const ico = (name) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
const plainHUDText = (el,value) => { const text=value==null?'':String(value); if(el.textContent!==text)el.textContent=text; };
const weatherIcon = (w) => ico(w === 'rain' ? 'wxRain' : w === 'cloudy' ? 'wxCloud' : w === 'fog' ? 'wxFog' : 'wxSun');

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/**
 * 距离文字（修复轮 2 · U13）。公制：米 / 公里；英制：英尺 / 英里。以前切到 mph 只换速度，距离还是米，一屏两种单位。
 * 返回 [数值, 单位]。compact = true 用符号（m / km / ft / mi），否则用中文。
 */
export function fmtDist(m, imperial = false, compact = true) {
  m = Math.max(0, +m || 0);
  if (!imperial) {
    if (m >= 1000) return [(m / 1000).toFixed(1), compact ? 'km' : '公里'];
    return [String(m >= 100 ? Math.round(m / 10) * 10 : Math.round(m / 5) * 5), compact ? 'm' : '米'];
  }
  const ft = m * 3.28084;
  if (ft >= 1000) return [(m / 1609.344).toFixed(1), compact ? 'mi' : '英里'];
  return [String(ft >= 300 ? Math.round(ft / 50) * 50 : Math.round(ft / 10) * 10), compact ? 'ft' : '英尺'];
}
const DOOR_LABELS = { 1: ['门'], 2: ['前', '后'], 3: ['前', '中', '后'] };

/**
 * 滚动提示（修复轮 2 · D10）：el 是一个可滚动的容器。内容没显示完时在它底部钉一个“还有内容”的小标签，点一下往下翻一页，
 * 滚到底自动消失。容器内容整体重画（innerHTML = ''）之后再调一次即可，标签会重新挂到末尾。
 */
export function scrollHint(el, text = '▾ 下面还有') {
  if (!el) return;
  let tip = el._scrollTip;
  if (!tip) {
    tip = el._scrollTip = h('div', 'scroll-more', `<span>${text}</span>`);
    const upd = () => tip.classList.toggle('on', el.scrollHeight - el.clientHeight - el.scrollTop > 8);
    el._scrollTipUpd = upd;
    el.addEventListener('scroll', upd, { passive: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(upd).observe(el);
    tip.firstChild.addEventListener('click', (e) => { e.stopPropagation(); el.scrollBy({ top: el.clientHeight * 0.8, behavior: 'smooth' }); });
  }
  if (el.lastChild !== tip) el.appendChild(tip);
  requestAnimationFrame(el._scrollTipUpd);
}

export const LINE_TYPE_LABEL = { normal: '普通', express: '快线', night: '夜班', tourist: '旅游', community: '社区', bridge: '高峰', brt: 'BRT' };
const WEATHER_LABEL = { auto: '自动', clear: '晴', cloudy: '阴', rain: '雨', fog: '雾' };
const DIFF = { easy: ['简单', '热车出发，停准辅助升杆；无超速罚款，红灯仅提示，碰撞宽松'], normal: ['普通', '手动启动车辆与挂线，驾驶台显示操作提示；标准交规与评分'], hard: ['困难', '手动启动与挂线，仅显示状态；严格转向灯/实线，超速5%即罚，准点与舒适度严格'] };
const RIDE_EFF_DESC = {
  auto: '油刹偏向高效率，6–10 级抽取权重约 80%。变道和鸣笛独立分配。',
  slow: '更偏平缓，但不同司机仍会有不同的起步和刹车习惯。',
  gentle: '起步平顺，跟车时留出从容的调整余量。',
  normal: '偏日常运营节奏，三项风格仍会因司机而异。',
  brisk: '路况允许时起步更果断，跟车时仍平稳。',
  extreme: '偏向果断驾驶，不会因此放宽限速或安全距离。',
};

export class UI {
  constructor(root, settings, callbacks = {}) {
    this.root = root; this.settings = settings; this.cb = callbacks;
    this.layers = {};
    this.paused = false;
    this._lastRouteKey = '';
    this._gaugeKey = '';
    this._gear = 'D'; this._hb = false; this._autoHold = false;
    this._mapView = { mode: 'route', cx: 0, cz: 0, scale: 0 };   // 大地图视图：route 框住本线路 / city 全城 / free 手动
    this.mapBig = false;
    this.applyControlMode();
    const onFs = () => {
      this._updateFsBtn();
      const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
      if (!on && this._fsWas) { try { navigator.keyboard?.unlock?.(); } catch (e) { /* ignore */ } this.cb.onFsExit?.(); }
      this._fsWas = on;
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    window.addEventListener('resize', () => {
      if (!this.layers.menu) return;
      requestAnimationFrame(() => { this._renderHomeMap?.(); this._renderLineMap?.(); });
    });
  }

  /** 当前是不是触屏界面（三个模式共用 settings.js 的 useTouchUI） */
  get touchUI() { return useTouchUI(this.settings); }
  applyControlMode() {
    const touch = this.touchUI;
    document.body.classList.toggle('touch-on', touch);
    if (this.r?.keyhelp) this.r.keyhelp.style.display = touch ? 'none' : '';
  }
  closeMenu() {
    for (const k of ['menu', 'settings', 'pause', 'result', 'ridesetup', 'metrosetup']) this._close(k);
  }

  _layer(name, el) {
    if (this.layers[name]) this.layers[name].remove();
    this.layers[name] = el; if (el) this.root.appendChild(el); return el;
  }
  _close(name) { if (name === 'settings') { this._stopBindCapture(); this.layers.settings?.restoreFocus?.(); } if (this.layers[name]) { this.layers[name].remove(); delete this.layers[name]; } }
  /** 修复轮 3（U15）：设置页正在等玩家按新键时被关掉 / 切页：把全局的按键捕获摘掉 */
  _stopBindCapture() { if (this._bindCapture) { window.removeEventListener('keydown', this._bindCapture, true); this._bindCapture = null; } }

  // ================= 全屏 =================
  toggleFullscreen() {
    const d = document, el = d.documentElement;
    const fsEl = d.fullscreenElement || d.webkitFullscreenElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (fsEl) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); }
    else if (req) {
      Promise.resolve(req.call(el, { navigationUI: 'hide' })).then(() => {
        try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch (e) {}
        // 修复轮 2（U14）：全屏时申请 Esc 键盘锁。拿到锁：Esc 交给游戏（暂停），长按 Esc 才退出全屏。
        // 拿不到（Firefox / Safari）：Esc 由浏览器退出全屏，游戏在 fullscreenchange 里自动暂停。
        this.escLocked = false;
        try { navigator.keyboard?.lock?.(['Escape']).then(() => { this.escLocked = true; }).catch(() => {}); } catch (e) { /* ignore */ }
      }).catch(() => this._iosFsHint());
    } else this._iosFsHint();
    this.cb.onFullscreen?.();
  }
  _iosFsHint() { this.toast('当前浏览器不支持全屏：iOS 请点「分享」→「添加到主屏幕」后从桌面打开', 'warn', 5000); }
  _fsButton() {
    const b = h('button', 'btn icon interactive', ico('expand')); b.title = '全屏'; b.setAttribute('aria-label', '全屏');
    b.addEventListener('click', () => this.toggleFullscreen()); this._fsBtn = b; return b;
  }
  _updateFsBtn() {
    if (!this._fsBtn) return;
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    this._fsBtn.innerHTML = ico(on ? 'compress' : 'expand');
    this._fsBtn.title = on ? '退出全屏' : '全屏';
    this._fsBtn.setAttribute('aria-label', this._fsBtn.title);
  }

  _lineMeta(l) {
    if (!this._lineMetaCache) this._lineMetaCache = new Map();
    let m = this._lineMetaCache.get(l.id);
    if (m) return m;
    let length = 0;
    if (this.city) for (const leg of l.legs || []) length += this.city.edges[leg.edge]?.length || 0;
    const stops = l.stops || [];
    const nameOf = id => this.city?.stops[id]?.name || '';
    m = { length, stops: stops.length, list: stops, first: nameOf(stops[0]), last: nameOf(stops[stops.length - 1]) };
    this._lineMetaCache.set(l.id, m);
    return m;
  }
  _seg(title, opts, get, set, desc) {
    const g = h('div', 'opt-group'); g.appendChild(h('h3', '', title));
    const seg = h('div', 'seg'); g.appendChild(seg);
    const d = desc ? h('div', 'seg-desc') : null; if (d) g.appendChild(d);
    const render = () => {
      seg.innerHTML = '';
      for (const [v, label] of opts) {
        const b = h('button', 'btn' + (get() === v ? ' on' : ''), label);
        b.onclick = () => { set(v); render(); }; seg.appendChild(b);
      }
      if (d) d.textContent = desc(get());
    };
    render(); g.refresh = render; return g;
  }

  showRideSetup() {
    if (!this.city) { this.toast('城市数据加载中', 'warn'); return; }
    this._close('menu'); this._mapViews = {};
    const s = this.settings;
    const findLine = id => this.lines.find(l => l.id === id);
    const cfg = {
      lineId: findLine(this.cfg?.lineId)?.id ?? findLine(s.lineId)?.id ?? this.lines[0]?.id,
      rev: !!this.cfg?.rev && hasBusReverse(findLine(this.cfg?.lineId)),
      boardStopId: null,
      weather: s.weather && s.weather !== 'auto' ? s.weather : 'clear',
      efficiency: Object.hasOwn(RIDE_DRIVER_LABEL, s.rideEfficiency) ? s.rideEfficiency : 'auto',
      driverStyle: {},
    };
    const scr = this._layer('ridesetup', h('div', 'screen interactive'));
    const wrap = h('div', 'panel ride-setup');
    const head = h('div', 'ride-setup-head');
    // 修复轮 2（U07 样式部分）：页头、按钮、分段选项用和“出车准备 / 设置”同一套样式
    const backTop = h('button', 'gbtn ghost', ico('arrowLeft') + '<span>返回</span>');
    backTop.onclick = () => { this._close('ridesetup'); this.showMainMenu(this.lines, this.busTypes, this.city); };
    head.append(backTop, h('h2', '', '模拟乘坐'), h('span', 'rs-en', 'RIDE')); wrap.appendChild(head);
    const grid = h('div', 'ride-setup-grid');
    const mapCol = h('div', 'ride-setup-map');
    const canvas = h('canvas', 'ride-map-canvas'); mapCol.appendChild(canvas);
    const mapInfo = h('div', 'ride-map-info'); mapCol.appendChild(mapInfo);
    const opts = h('div', 'ride-setup-opts');
    const lineBlock = h('div', 'ride-opt-block');
    lineBlock.appendChild(h('div', 'ride-opt-label', '线路'));
    const picker = createRideLinePicker({city:this.city, lines:this.lines, getSelected:()=>cfg.lineId,
      onSelect: (id, fleetKey) => {
        if (cfg.lineId !== id) { cfg.lineId = id; cfg.rev = false; cfg.boardStopId = null; cfg.busType = null; }
        if (fleetKey) cfg.busType = fleetKey;
        draw();
      },
      getMeta: l => this._lineMeta(l),
    });
    lineBlock.append(picker.el); opts.append(lineBlock);
    const lineInfo = h('div', 'ride-line-info'); opts.appendChild(lineInfo);
    const directions = h('div', 'ride-directions'); opts.appendChild(directions);
    const boardBlock = h('label', 'ride-opt-label ride-board-label', '上车站点');
    const boardSelect = h('select', 'ride-board-select');
    boardSelect.setAttribute('aria-label', '上车站点');
    const boardNote = h('div', 'seg-desc');
    boardBlock.append(boardSelect); opts.append(boardBlock, boardNote);
    boardSelect.onchange = () => { cfg.boardStopId = boardSelect.value === '' ? null : Number(boardSelect.value); draw(); };
    const fleet = h('div', 'ride-fleet'); opts.appendChild(fleet);
    opts.appendChild(this._seg('天气', [['clear', '晴'], ['cloudy', '阴'], ['rain', '雨'], ['fog', '雾']], () => cfg.weather, v => cfg.weather = v));
    opts.appendChild(this._seg('司机效率 · 五档', Object.entries(RIDE_DRIVER_LABEL), () => cfg.efficiency, v => cfg.efficiency = v, v => RIDE_EFF_DESC[v]));
    const driverDetails = h('details', 'ride-driver-details');
    driverDetails.append(h('summary', '', '自定义司机风格'));
    const driverFields = h('div', 'ride-driver-fields');
    for (const [key, name] of RIDE_DRIVER_DIMENSIONS) {
      const field = h('label', '', name);
      const input = h('select', 'ride-driver-select');
      input.setAttribute('aria-label', name);
      for (let level = 0; level <= 10; level++) {
        const option = h('option', '', level === 0 ? '自动' : String(level));
        option.value = String(level); input.append(option);
      }
      input.onchange = () => { cfg.driverStyle[key] = Number(input.value); };
      field.append(input); driverFields.append(field);
    }
    const habitField=h('label','ride-habit-field','司机个性');
    const habit=h('select','ride-driver-select');
    habit.setAttribute('aria-label','司机个性');
    habit.append(new Option('自动分配','auto'));
    for(const [key,row] of Object.entries(HABITS))habit.append(new Option(row.name,key));
    const note=h('div','seg-desc');
    habit.onchange=()=>{
      cfg.driverStyle.habit=habit.value;
      note.textContent=(HABITS[habit.value]?.desc||'每位司机保持一种驾驶习惯')+'。手选油刹等级优先于效率档。';
    };
    habit.onchange();
    habitField.append(habit);
    driverDetails.append(habitField,note);
    driverDetails.append(driverFields, h('div', 'seg-desc', '1 最温和，10 最积极。选「自动」沿用原分配。'));
    opts.append(driverDetails);
    // Small landscape displays have an independently scrolling options pane.
    driverDetails.addEventListener('toggle',()=>{
      if(driverDetails.open)driverDetails.scrollIntoView({block:'nearest',inline:'nearest'});
      opts._scrollTipUpd?.();
    });
    const actions = h('div', 'ride-setup-actions');
    const start = h('button', 'gbtn primary big', ico('play') + '<span>开始乘坐</span>');
    start.onclick = () => {
      if (!rail?.active) { s.rideEfficiency = cfg.efficiency; s.lineId = cfg.lineId; saveSettings('rideEfficiency'); }
      this._close('ridesetup');
      this.cb.onRide?.({ ...(rail?.active ? rail.cfg : cfg) });
    };
    actions.append(start);
    grid.append(mapCol, opts); wrap.appendChild(grid); wrap.appendChild(actions); scr.appendChild(wrap);
    scrollHint(opts);
    let view = null;
    const draw = () => {
      if (rail?.active) return rail.draw(view);
      if (view) view.onTap = null;
      const l = findLine(cfg.lineId) || this.lines[0]; if (!l) return;
      const m = this._lineMeta(l);
      picker.refresh();
      directions.replaceChildren(); directions.hidden = !hasBusReverse(l);
      if (directions.hidden) cfg.rev = false;
      const stopNames = rev => (rev ? l.stopsBack : l.stops).map(id => this.city.stops[id]?.name || '');
      const dirLabel = rev => l.loop ? loopArrow(l, rev) + ' ' + loopDirection(l, rev) : '开往 ' + stopNames(rev).at(-1);
      if (!directions.hidden) directions.appendChild(this._seg(l.loop ? '环行方向' : '乘坐方向',
        [false, true].map(rev => [rev, dirLabel(rev)]),
        () => cfg.rev, v => { cfg.rev = v; cfg.boardStopId = null; draw(); },
        rev => stopNames(rev).slice(0,2).join(' → ')));
      const allStops = cfg.rev ? l.stopsBack : l.stops;
      const boardable = l.loop ? allStops : allStops.slice(0, -1);
      if (!boardable.includes(cfg.boardStopId)) cfg.boardStopId = null;
      const auto = h('option', '', '自动选择中途站'); auto.value = '';
      boardSelect.replaceChildren(auto);
      const infill=new Set((this.city.localStopChanges||[]).filter(q=>q.line===l.id&&q.back===cfg.rev).map(q=>q.stop));
      boardable.forEach((id,i) => {
        const o = h('option', '', `${i+1}. ${this.city.stops[id].name}${infill.has(id)?' · 新增停靠':''}`);
        o.value = String(id); boardSelect.append(o);
      });
      boardSelect.value = cfg.boardStopId == null ? '' : String(cfg.boardStopId);
      boardNote.textContent = cfg.boardStopId == null ? '自动在一个中途站开始候车，也可指定站点。' : `将从 ${this.city.stops[cfg.boardStopId].name} 的该方向站台候车。`;
      const selectedStop=this.city.stops[cfg.boardStopId];
      const railStop=this.city.metro?.stations[selectedStop?.metro];
      if(railStop)boardNote.textContent+=' 可换乘地铁 '+railStop.lines.join('、')+' 号线。';
      else if(cfg.boardStopId==null&&infill.size)boardNote.textContent+=' 本方向新增停靠 '+infill.size+' 站。';
      const keys = busFleetForLine(l);
      cfg.busType = keys.includes(cfg.busType) ? cfg.busType : null;
      fleet.replaceChildren(); fleet.hidden = keys.length < 2;
      if (!fleet.hidden) fleet.appendChild(this._seg('乘坐车型',
        [[null,'随机'], ...keys.map(k => [k, BUS_TYPES[k].name])], () => cfg.busType, v => { cfg.busType=v; },
        v => BUS_TYPES[v]?.heritage ? '向车尾走，在后门旁轻触铜铃，下一站停车。' : ''));
      const names = stopNames(cfg.rev);
      mapInfo.innerHTML = `<b>${esc(l.name)}</b><span>${names.length} 站 · ${(m.length / 1000).toFixed(1)} km · ${esc(names[0])} ${l.loop ? loopArrow(l, cfg.rev) : '→'} ${esc(loopDirection(l, cfg.rev) || names.at(-1))}</span>`;
      lineInfo.innerHTML = `<b>${LINE_TYPE_LABEL[l.type] || l.type}</b><span>${eqLoop(l)}</span>`;
      const stop = cfg.boardStopId == null ? null : this.city.stops[cfg.boardStopId];
      view?.draw({ selectedId: l.id, showStops: true, fitLineId: l.id, reverse: cfg.rev,
        markers: stop ? [{x:stop.x, z:stop.z, label:'上车 · '+stop.name, color:'#ffc34d'}] : [] });
    };
    const eqLoop = l => `${l.loop ? hasBusReverse(l) ? '双向环线' : '单向环线' : '往返'} · ${formatBusFrequency(l, cfg.rev)}`;
    const rail = metroRideSetup(this, {h, ico, head, opts, mapInfo, draw, scrollHint});
    requestAnimationFrame(() => {
      if (!this.layers.ridesetup) return;
      view = new CityMapView(canvas, this.city);
      draw();
    });
  }

  // ================= 驾驶地铁：设置页 =================
  _metroLineStats(L) {
    const T = L.track, M = this.city.metro;
    let ug = 0, el = 0, n = 0;
    for (let i = 1; i < T.length; i++) { const ds = T[i].s - T[i - 1].s, y = (T[i].y + T[i - 1].y) / 2; n += ds; if (y < -5) ug += ds; else if (y > 4) el += ds; }
    const st = L.stations.map(q => M.stations[q.station]);
    const len = (L.stations[L.stations.length - 1].s - L.stations[0].s) / 1000;
    return { len, n: st.length, ug: ug / n, el: el / n, gr: Math.max(0, 1 - (ug + el) / n), vmax: L.maxSpeed || (L.express ? 100 : 80), depot: !!L.depot, yard: L.yard ? L.yard.name : '', express: !!L.express, first: st[0].name, last: st[st.length - 1].name, st };
  }
  showMetroSetup() {
    if (!this.city || !this.city.metro) { this.toast('城市数据加载中', 'warn'); return; }
    this._close('menu'); this._mapViews = {};
    const M = this.city.metro;
    // 修复轮 2（U09）：地铁配置存在主设置里（settings.metro），不再单独占一个 localStorage 键
    const cfg = { ...METRO_DEFAULTS, ...(this.settings.metro || {}) };
    if (!M.lines.some(l => l.id === cfg.lineId)) cfg.lineId = M.lines[0].id;
    const scr = this._layer('metrosetup', h('div', 'screen interactive'));
    const wrap = h('div', 'panel ride-setup metro-setup');
    const head = h('div', 'ride-setup-head');
    const back = () => { this._close('metrosetup'); this.showMainMenu(this.lines, this.busTypes, this.city); };
    const bt = h('button', 'gbtn ghost', ico('arrowLeft') + '<span>返回</span>'); bt.onclick = back;
    head.append(bt, h('h2', '', '驾驶地铁'), h('span', 'rs-en', 'METRO')); wrap.appendChild(head);
    const grid = h('div', 'ride-setup-grid');
    const mapCol = h('div', 'ride-setup-map');
    const canvas = h('canvas', 'ride-map-canvas'); mapCol.appendChild(canvas);
    const strip = h('canvas', 'metro-strip'); mapCol.appendChild(strip);
    const stats = h('div', 'metro-stats'); mapCol.appendChild(stats);
    const opts = h('div', 'ride-setup-opts');
    // 线路
    const lg = h('div', 'opt-group'); lg.appendChild(h('h3', '', '线路')); const chips = h('div', 'seg metro-lines'); lg.appendChild(chips); opts.appendChild(lg);
    const linkNote=h('div','metro-hub-note'); opts.appendChild(linkNote);
    const serviceG=this._seg('停站模式', [['local','普通车 · 21 站'],['fast','大站快车 · 6 站']], () => cfg.express ? 'fast':'local', v => {cfg.express=v==='fast'; cfg.startStationId=null; render();}, v=>v==='fast'?'经独立越行股道，所选始发站必须是快车停靠站':'沿途站站停');
    opts.appendChild(serviceG);
    const dirG = h('div', 'opt-group'); dirG.appendChild(h('h3', '', '运行方向')); const dirSeg = h('div', 'seg'); dirG.appendChild(dirSeg); opts.appendChild(dirG);
    const stG = h('div', 'opt-group'); stG.appendChild(h('h3', '', '始发站（点线路图也可选择）')); const stSel = h('select', 'ride-line-select'); stG.appendChild(stSel); opts.appendChild(stG);
    // 发车间隔：和运营层同一个函数、同一个列车上限（B03 / S15），显示的就是开起来的实际间隔
    const hw = (p) => { const hr = { peak: 8, offpeak: 11, night: 22.8 }[p]; return `约 ${Math.round(setupHeadway(cfg.lineId, hr, metroDriveCap(p)) / 60 * 10) / 10} 分钟一班`; };
    const periodSeg = this._seg('时段', [['peak', '早高峰'], ['offpeak', '平峰'], ['night', '夜间']], () => cfg.period, v => cfg.period = v, v => `${hw(v)}，${{ peak: '客流大、站停时间长、前后车间隔短', offpeak: '客流适中', night: '客流少、天色已暗，高架段需开前照灯' }[v]}`);
    opts.appendChild(periodSeg);
    if (!Number.isInteger(cfg.atoEfficiency) || cfg.atoEfficiency<0 || cfg.atoEfficiency>5) cfg.atoEfficiency=0;
    const atoSeg = this._seg('自动驾驶效率', METRO_ATO_LABELS.map((label,i) => [i,label]),
      () => cfg.atoEfficiency, v => { cfg.atoEfficiency=v; }, v => ({
        0:'本车随机分配，整个车次保持同一档。',
        1:'起步与巡航更从容，优先滑行。',
        2:'比中档柔和，仍按信号和站台要求运行。',
        3:'沿用原先的自动驾驶节奏。',
        4:'前方空闲时更早提速，跟车与进站保持平顺。',
        5:'空闲区间牵引最积极，限速和追踪保护不变。',
      }[v]));
    atoSeg.classList.add('metro-ato-eff');
    atoSeg.hidden = cfg.mode !== 'ATO';
    opts.appendChild(this._seg('驾驶模式', [['CM', 'CM 人工'], ['ATO', 'ATO 自动'], ['RM', 'RM 限速']], () => cfg.mode,
      v => { cfg.mode = v; atoSeg.hidden = v !== 'ATO'; },
      v => ({ CM: '人工驾驶，ATP 超速防护（推荐）', ATO: '自动驾驶：司机负责开关门与 ATO 发车', RM: '限制人工驾驶：最高 25 km/h，仍受移动授权防护' }[v])));
    opts.appendChild(atoSeg);
    opts.appendChild(this._seg('天气', [['clear', '晴'], ['cloudy', '阴'], ['rain', '雨'], ['fog', '雾']], () => cfg.weather, v => cfg.weather = v, v => (v === 'rain' ? '雨天高架/地面段湿轨，黏着系数下降，注意空转与滑行' : v === 'fog' ? '高架段能见度低' : '')));
    const ag = h('div', 'opt-group'); ag.appendChild(h('h3', '', '辅助'));
    const chk = (k, label) => { const l = h('label', 'metro-chk'); const e = h('input'); e.type = 'checkbox'; e.checked = !!cfg[k]; e.onchange = () => { cfg[k] = e.checked; }; l.append(e, h('span', '', label)); ag.appendChild(l); };
    chk('assist', '显示推荐速度（DMI 青色标记 + 速度曲线）'); chk('stopAssist', '对标辅助提示（欠标/过标处理提示）'); chk('vigilance', '警惕装置（CM 下 30 s 无操作报警）');
    opts.appendChild(ag);
    const actions = h('div', 'ride-setup-actions');
    const go = h('button', 'gbtn primary big', ico('play') + '<span>开始驾驶</span>');
    go.onclick = () => { this.settings.metro = { ...cfg }; saveSettings('metro'); this._close('metrosetup'); this.cb.onMetro?.({ ...cfg }); };
    actions.append(go);
    // 操作按钮放在面板底部、滚动区之外：矮屏（手机横屏）上不用滚到底才能点“开始驾驶”（D10）
    grid.append(mapCol, opts); wrap.appendChild(grid); wrap.appendChild(actions); scr.appendChild(wrap);
    scrollHint(opts);
    let view = null;
    const lineOf = () => M.lines.find(l => l.id === cfg.lineId);
    const render = () => {
      const L = lineOf(), S = this._metroLineStats(L);
      serviceG.hidden = linkNote.hidden = L.id !== 10;
      if (L.id===10) {
        linkNote.textContent='';
        linkNote.append(h('strong','',WEST_AIRPORT_LINK), h('span','',WEST_AIRPORT_ACTUAL));
      }
      if (L.id!==10) cfg.express=false;
      serviceG.refresh();
      const validStations = cfg.express ? S.st.filter(st=>AIRPORT_FAST_NAMES.includes(st.name)) : S.st;
      const ids = validStations.slice(0,-1).map(q => q.id).concat(cfg.dir<0 ? [validStations.at(-1).id] : []).filter(id=>cfg.dir>0 || id!==validStations[0].id);
      if (cfg.startStationId != null && !ids.includes(cfg.startStationId)) cfg.startStationId = null;
      chips.innerHTML = '';
      for (const l of M.lines) { const b = h('button', 'btn' + (l.id === cfg.lineId ? ' on' : ''), `<i class="metro-dot" style="--c:${l.color}">${l.id}</i>${esc(l.name)}${l.id===10?' · '+WEST_AIRPORT_BRAND:''}`); b.onclick = () => { cfg.lineId = l.id; cfg.startStationId = null; render(); periodSeg.refresh(); }; chips.appendChild(b); }
      dirSeg.innerHTML = '';
      for (const d of [1, -1]) { const b = h('button', 'btn' + (cfg.dir === d ? ' on' : ''), `开往 ${esc(d > 0 ? S.last : S.first)}`); b.onclick = () => { cfg.dir = d; cfg.startStationId = null; render(); }; dirSeg.appendChild(b); }
      const order = cfg.dir > 0 ? validStations : validStations.slice().reverse();
      stSel.innerHTML = '';
      order.slice(0, -1).forEach((st, i) => { const o = h('option', '', `${metroDisplayStop(st.name)}${i === 0 ? '（始发终点站）' : ''}${st.kind === 'elevated' ? ' · 高架' : ''}${st.lines.length > 1 ? ' · 换乘' : ''}`); o.value = String(st.id); stSel.appendChild(o); });
      stSel.value = String(cfg.startStationId ?? order[0].id);
      stSel.onchange = () => { cfg.startStationId = +stSel.value === order[0].id ? null : +stSel.value; drawStrip(); };
      stats.innerHTML = `<i class="metro-dot" style="--c:${L.color}">${L.id}</i><b>${esc(L.name)}</b><span>${S.first} — ${S.last} · ${S.len.toFixed(1)} km · ${S.n} 站${L.id===10 ? ' · 快车停 6 站' : ''} · 最高 ${S.vmax} km/h</span>
        <span class="metro-bar"><i style="width:${(S.ug * 100).toFixed(0)}%" class="u"></i><i style="width:${(S.gr * 100).toFixed(0)}%" class="g"></i><i style="width:${(S.el * 100).toFixed(0)}%" class="e"></i></span>
        <span>地下 ${(S.ug * 100).toFixed(0)}% · 地面/敞口 ${(S.gr * 100).toFixed(0)}% · 高架 ${(S.el * 100).toFixed(0)}%${S.depot ? ' · 设车辆段' : S.yard ? ' · ' + S.yard + '（尽端存车线）' : ''}${S.express ? ' · 快线，站站停' : ''}</span>`;
      drawStrip();
      view?.draw({ selectedIds: [], metro: { highlight: [L.id] } });
    };
    // 线路示意图（可点击选择始发站）
    let hits = [];
    const drawStrip = () => {
      const L = lineOf(), S = this._metroLineStats(L), dpr = Math.min(2, window.devicePixelRatio || 1);
      const shown=cfg.express?S.st.filter(st=>AIRPORT_FAST_NAMES.includes(st.name)):S.st;
      const longStrip=shown.length>=16;
      strip.classList.toggle('metro-strip-long',longStrip);
      const W = strip.clientWidth || 600, H = strip.clientHeight || 96; strip.width = W * dpr; strip.height = H * dpr;
      const g = strip.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const order = cfg.dir > 0 ? shown : shown.slice().reverse(), n = order.length, x0 = 26, x1 = W - (longStrip ? 26 : Math.max(26, 9*Array.from(order.at(-1).name).length)), y = longStrip ? 22 : 28;
      const cell=(x1-x0-12)/Math.max(1,n-1);
      const vFont=Math.max(7, Math.min(12,cell-2, (H-y-20)/6));
      const sel = cfg.startStationId ?? order[0].id;
      g.lineCap = 'round'; g.lineWidth = 7; g.strokeStyle = L.color; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      g.fillStyle = L.color; g.beginPath(); g.moveTo(x1 + 4, y); g.lineTo(x1 - 8, y - 9); g.lineTo(x1 - 8, y + 9); g.closePath(); g.fill();
      hits = [];
      order.forEach((st, i) => {
        const x = x0 + (x1 - x0 - 12) * i / (n - 1), on = st.id === sel;
        g.beginPath(); g.arc(x, y, on ? 8 : 5.5, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = on ? 4 : 2.5; g.strokeStyle = on ? '#ffd23d' : (st.lines.length > 1 ? '#222' : L.color); g.stroke();
        if (st.kind === 'elevated') { g.fillStyle = '#9fb3c8'; g.fillRect(x - 6, y + 11, 12, 3); }
        g.save(); g.fillStyle=on?'#ffd23d':'#d8e6f3';
        if(longStrip) {
          g.font=`${on ? 700 : 500} ${vFont}px "Noto Sans SC Variable",sans-serif`;
          g.textAlign='center'; g.textBaseline='middle';
          Array.from(st.name).forEach((word,j)=>g.fillText(word,x,y+17+j*(vFont+1)));
        } else {
          g.translate(x,y+18);g.rotate(Math.PI/4.2);
          g.font=`${on ? 700 : 500} 12px "Noto Sans SC Variable",sans-serif`;
          g.textAlign='left';g.textBaseline='middle';g.fillText(st.name,0,0);
        }
        g.restore();
        if (i < n - 1) hits.push({ x, id: st.id, first: i === 0 });
      });
    };
    strip.onclick = (e) => { const r = strip.getBoundingClientRect(), x = e.clientX - r.left; let best = null; for (const q of hits) if (!best || Math.abs(q.x - x) < Math.abs(best.x - x)) best = q; if (best && Math.abs(best.x - x) < 30) { cfg.startStationId = best.first ? null : best.id; render(); } };
    requestAnimationFrame(() => { if (!this.layers.metrosetup) return; view = new CityMapView(canvas, this.city); render(); });
    render();
  }

  /**
   * 操作说明。mode: 'keyboard' | 'touch' | 'gamepad'；缺省按当前操作方式。
   * 修复轮 2（D04）：以前只有键盘一份，触屏设备的暂停页上干脆不显示。键位以 input.js 的 BUS_KEYS 为准。
   */
  _keyHelpHTML(mode) {
    const k = (x) => `<kbd>${x}</kbd>`;
    const K = (action) => k(keyOf('bus', action, this.settings && this.settings.keyBinds));   // 修复轮 3（S33 / U15）：按键说明跟着实际键位走
    mode = mode || (this.touchUI ? 'touch' : 'keyboard');
    if (mode === 'touch') {
      return `<b>方向盘</b>（可换边）拖动转向，中间是喇叭；上方三个键是左转灯、双闪、右转灯<br>
        <b>踏板</b>（可换边）手指上下滑动控制深浅：左刹车，右油门<br>
        <b>底栏</b> 前门、后门、${k('R')}${k('N')}${k('D')} 挡位、手刹、视角、车灯、倒车影像，更多（远光、地图、布局）<br>
        <b>驾驶台</b> 左侧点开低压和启动；无轨车的升杆、收杆在旁边<br>
        <b>画面</b> 单指拖动环视，双指捏合缩放；点右上角小地图看全图`;
    }
    if (mode === 'gamepad') {
      return `左摇杆 转向 · ${k('RT')} 油门 · ${k('LT')} 刹车 · 右摇杆 环视<br>
        ${k('A')} 手刹 ${k('B')} 喇叭 ${k('X')} 前门 ${k('Y')} 后门 ${k('LB')}${k('RB')} 转向灯<br>
        十字键 ${k('↑')} 视角 ${k('↓')} 双闪 ${k('←')} 前进 / 倒车 ${k('→')} 空挡<br>
        ${k('Start')} 暂停 ${k('Back')} 地图 · 按住 Back + ↑ 低压 / ↓ 启动 / ← 升收杆<br>按下左摇杆 车灯 · 按下右摇杆 远光`;
    }
    return `${k('W')}/${k('↑')} 油门 ${k('S')}/${k('↓')} 刹车 ${k('A')}${k('D')} 转向 ${k('Shift')} 踩到底<br>
      ${K('indicatorL')}${K('indicatorR')} 转向灯 ${K('hazard')} 双闪 ${K('horn')} 喇叭 ${K('highBeam')} 远光 ${K('lights')} 车灯<br>
      ${K('cabPower')} 低压电源 ${K('cabStart')} 启动/停机 ${K('trolleyPoles')} 升/收杆<br>
      ${K('frontDoor')} 前门 ${K('rearDoor')} 后门 ${K('gearToggle')} 前进 / 倒车 ${K('gearN')} 空挡 ${K('handbrake')} 手刹<br>
      ${K('camera')} 视角 ${K('rearCam')} 倒车影像 ${k('+')}${k('-')} 缩放 ${K('map')} 地图 ${K('help')} 帮助 ${K('pause')} 暂停`;
  }
  /** F1：展开 / 收起按键说明（U11：开局显示 10 秒后自动收起）。面板是三个模式共用的 HelpPanel（S34） */
  toggleKeyHelp(force) { this.helpPanel?.toggle(force); }

  // ================= HUD =================
  /** 绑定 Input 实例，使触屏控件生效（showHUD 前后均可调用） */
  bindInput(input) { this.input = input; if (this.layers.hud) this._bindTouch(); }
  /** 一局结束时由 Game.dispose() 调用：UI 是整个页面共用的，不放手的话上一局的 Input（连带整局的场景、交通、几何体，约 240 MB）一直被它引用着收不回来。 */
  releaseGame() {
    this.setBusAnnouncement(''); this.busAnnouncementCaption = null;
    this.input = null; this._mapFn = null;
    if (this._mapRaf) { cancelAnimationFrame(this._mapRaf); this._mapRaf = 0; }
  }

  setTrolleyPanels(on) {
    const r=this.r; if(!r?.trolleyPanel)return;
    r.trolleyPanel.hidden=r.cabWireDetail.hidden=!on;
  }
  updateDriverPower(power,input,difficulty){
    const r=this.r; if(!r?.cabPanel)return;
    const put=(el,v)=>{if(el.textContent!==v)el.textContent=v;};
    const ph=power.phase, phase=({off:'断电',aux:'低压通电',check:power.checkLabel,ready:'READY'})[ph];
    if(!this.touchUI && this._cabPhase!==ph && ph!=='ready')r.cabPanel.open=true;
    if(ph==='ready' && input.gear!=='N' && !input.handbrake && this._cabPrimed){
      r.cabPanel.open=false;this._cabPrimed=false;
    }
    if(ph!=='ready')this._cabPrimed=true;
    this._cabPhase=ph;
    put(r.cabPhaseLabel,phase);
    put(r.cabCompactState,ph==='check'?'自检中':phase);
    put(r.cabPower,power.lv?'关闭低压':'接通低压');
    put(r.cabStart,power.ready?'停机':'启动');
    if(r.cabPower.getAttribute('aria-pressed')!==String(power.lv))r.cabPower.setAttribute('aria-pressed',String(power.lv));
    put(r.cabGuide,power.guidance(input,difficulty));
    if(r.cabPanel.dataset.phase!==ph)r.cabPanel.dataset.phase=ph;
  }
  updateTrolleyPanel(mode, status, stopped, wiredLine, difficulty='normal', lv=true, departureBlocked=false) {
    const r = this.r;
    if (!r?.trolleyPanel) return;
    const label = mode === 'wired' || mode === 'raising' ? '收杆' : '升杆';
    const detail = !lv ? '低压断开 · 杆已收' : departureBlocked ? (mode==='lowering'?'收杆中':'空驶段无网 · 杆未收') :
      !wiredLine ? '车载电池 · 无线网' : mode === 'wired' ? '线网供电' :
      mode === 'raising' ? '双杆上升中' : mode === 'lowering' ? '集电杆收回中' :
      difficulty==='hard' ? '车载电池 · 杆已收' :
      status?.here ? (!stopped ? '电池 · 集电板下，请停稳' : status.aligned===false ? '电池 · 双杆未对线' : '电池 · 已对准，可升杆') :
      status?.dist != null && status.dist > 4 ? `电池 · 集电板 ${status.dist} m` :
      status?.nearest ? '电池 · 沿标线停正' : '车载电池';
    const compact = !lv?'低压断开':departureBlocked?(mode==='lowering'?'收杆中':'须收杆'):
      mode==='wired'?'线网供电':mode==='raising'?'升杆中':mode==='lowering'?'收杆中':
      !wiredLine?'无线网':difficulty!=='hard' && stopped && status?.here && status.aligned?'可升杆':'车载电池';
    if(r.trolleyStatus.textContent!==detail) r.trolleyStatus.textContent=detail;
    // 距离等长提示只在手动打开的抽屉中展示，不改变手机固定键的位置。
    if(r.cabWireDetail.textContent!==detail) r.cabWireDetail.textContent=detail;
    if(r.trolleyLabel.textContent!==label) r.trolleyLabel.textContent=label;
    if(r.cabFeed.textContent!==compact) r.cabFeed.textContent=compact;
    if (r.trolleyPanel.dataset.mode !== mode) r.trolleyPanel.dataset.mode = mode;
    const disabled=!wiredLine || mode==='lowering';
    if(r.trolleyPoles.disabled!==disabled)r.trolleyPoles.disabled=disabled;
  }

  showHUD() {
    this._close('menu'); this._close('result'); this._close('pause');
    const hud = this._layer('hud', h('div', '')); hud.id = 'hud';
    hud.innerHTML = `
      <div class="hud-tl">
        <div class="topbar">
          <div class="topbar-row">
            <div class="panel chip chip-time" title="时间 / 天气">
              <span class="wx" data-r="wicon">${weatherIcon('clear')}</span><b class="num clock" data-r="clock">08:00</b>
            </div>
            <div class="hud-buttons interactive">
              <button class="btn icon" data-a="pause" title="暂停" aria-label="暂停">${ico('pause')}</button>
              <button class="btn icon" data-r="fs" title="全屏" aria-label="全屏">${ico('expand')}</button>
            </div>
          </div>
          <div class="topbar-row">
            <div class="panel chip chip-score" title="评分">
              <b class="num score" data-r="score">100</b><span class="score-unit">分</span><span class="score-sub" data-r="ontime">准点</span>
            </div>
            <div class="panel chip chip-pax" title="乘客 / 容量">
              <span class="pax-ico">${ico('person')}</span><b class="num" data-r="pax">0</b><span class="pax-cap">/<span class="num" data-r="cap">90</span></span>
              <span class="pax-load num" data-r="load">0%</span><i class="pax-bar"><i data-r="loadbar" style="width:0"></i></i>
            </div>
            <div class="panel chip chip-bat" data-r="batchip" title="电量">
              <i class="bat-ico"><i data-r="batchipbar" style="width:100%"></i></i><b class="num" data-r="batchippct">100%</b>
            </div>
          </div>
        </div>
        <div class="keyhelp panel" data-r="keyhelp"><div class="kh-full">${this._keyHelpHTML('keyboard')}</div><div class="kh-mini"><kbd>F1</kbd> 按键说明</div></div>
      </div>
      <div class="hud-tc">
        <div class="panel next-stop">
          <div class="ns-row"><span class="ns-line num" data-r="lname">1路</span>
            <span class="ns-name" data-r="nsname">—</span><span class="ns-dist num" data-r="nsdist"></span></div>
          <div class="ns-flags"><span data-r="dir"></span><span class="ns-wait" data-r="waiting"></span>
            <span class="ns-bell" data-r="bell" title="有人下车">${ico('bell')}<span class="bell-text">下车</span></span><span data-r="transfer"></span></div>
          <div class="route-bar" data-r="route"></div>
        </div>
        <div class="hud-tc-row">
          <div class="panel turn-hint" data-r="turn" style="display:none"><i data-r="turnic"></i><b class="num" data-r="turnd"></b><span data-r="turnt"></span><span data-r="turnroad"></span></div>
          <div class="panel signal-count" data-r="sig"><b class="num" data-r="sigt"></b></div>
        </div>
        <div class="cab-strip">
          <details class="panel cab-control" data-r="cabPanel">
            <summary data-r="cabState" class="interactive" title="驾驶台：低压和启动">
              <span class="cab-summary-full">驾驶台 · <span data-r="cabPhaseLabel"></span></span>
              <span class="cab-summary-compact">驾驶台<strong data-r="cabCompactState">断电</strong></span>
            </summary>
            <div class="cab-drawer">
              <div class="cab-switches"><button type="button" class="btn small" data-r="cabPower">低压</button><button type="button" class="btn small" data-r="cabStart">启动</button></div>
              <small data-r="cabGuide"></small>
              <small data-r="cabWireDetail" hidden></small>
            </div>
          </details>
          <div class="panel trolley-control" data-r="trolleyPanel" hidden>
            <span data-r="trolleyStatus">车载电池</span>
            <button type="button" class="btn small" data-r="trolleyPoles" title="操作集电杆"><span data-r="trolleyLabel">升杆</span><span data-r="cabFeed">车载电池</span></button>
          </div>
        </div>
      </div>
      <div class="hud-tr">
        <div class="limit-sign num" data-r="limit">50</div>
        <div class="panel interactive minimap-shell" id="minimap-wrap" title="地图"><canvas id="minimap"></canvas>
          <div class="map-tools" data-r="mapTools"><button class="btn small" data-m="route">本线路</button><button class="btn small" data-m="city">全城</button><button class="btn small" data-m="close">关闭</button></div>
          <div class="map-hint" data-r="mapHint"></div>
        </div>
      </div>
      <div class="panel radar" data-r="radar">
        <div class="rd-row"><span>前</span><i class="rbar" data-r="rfbarwrap"><b data-r="rfbar"></b></i><b class="num" data-r="rfd">--</b></div>
        <div class="rd-row"><span>后</span><i class="rbar" data-r="rrbarwrap"><b data-r="rrbar"></b></i><b class="num" data-r="rrd">--</b></div>
      </div>
      <div class="rear-guides" data-r="rearGuides"><i class="rg-line rg-1"></i><i class="rg-line rg-2"></i><i class="rg-line rg-3"></i><i class="rg-side l"></i><i class="rg-side r"></i></div>
      <div class="floats" data-r="floats"></div>
      <div class="toasts" data-r="toasts"></div>
      <div class="panel violation" data-r="viol"></div>
      <div class="hud-bl">
        <div class="panel gauge"><canvas data-r="gcv"></canvas>
          <div class="spd num" data-r="spd">0</div><div class="unit" data-r="unit">km/h</div>
          <div class="gear num" data-r="gear"><span data-g="R">R</span><span data-g="N">N</span><span data-g="D">D</span><span data-g="P" title="手刹">P</span></div></div>
        <div class="side-gauges">
          <div class="panel mini"><div class="lbl"><span data-r="batlbl">电量</span><b class="num" data-r="bat">100%</b></div><div class="bar battery"><i data-r="batbar" style="width:100%"></i></div></div>
          <div class="panel mini"><div class="lbl">功率 / 回收<b class="num" data-r="kw">0 kW</b></div><div class="bar power"><span class="mid"></span><i data-r="pwbar"></i></div></div>
          <div class="panel mini indicators">
            <span class="ind turn" data-r="tl" title="左转灯">${ico('arrowLeft')}</span><span class="ind warn" data-r="hz" title="双闪">${ico('hazard')}</span>
            <span class="door-lamps" data-r="doorLamps"><span class="ind door" title="前门">前</span><span class="ind door" title="后门">后</span></span>
            <span class="ind beam" data-r="hb" title="远光灯">${ico('beam')}</span><span class="ind turn" data-r="tr" title="右转灯">${ico('arrowRight')}</span></div>
        </div>
      </div>
      <div class="touch wheel" data-r="wheel">
        <div class="rim"></div>
        <button class="btn wheel-horn" data-a="horn" title="喇叭" aria-label="喇叭">${ico('horn')}</button>
      </div>
      <div class="touch tbtns indicators" aria-label="转向灯">
        <button class="btn" data-a="indicatorL" title="左转灯" aria-label="左转灯">${ico('arrowLeft')}</button>
        <button class="btn" data-a="hazard" title="双闪" aria-label="双闪">${ico('hazard')}</button>
        <button class="btn" data-a="indicatorR" title="右转灯" aria-label="右转灯">${ico('arrowRight')}</button>
      </div>
      <div class="touch dock" aria-label="车辆控制">
        <button class="btn" data-a="frontDoor" data-r="tdoor0" title="前门">前门</button>
        <button class="btn" data-a="rearDoor" data-r="tdoor1" title="后门">后门</button>
        <div class="gear-sel" data-r="tgear" role="group" aria-label="挡位">
          <button class="btn num" data-a="gear" data-p="R" title="倒挡（停稳后才能挂）">R</button><button class="btn num" data-a="gear" data-p="N" title="空挡">N</button><button class="btn num on" data-a="gear" data-p="D" title="前进挡">D</button>
        </div>
        <button class="btn" data-a="handbrake" data-r="thb" title="手刹">手刹</button>
        <button class="btn" data-a="camera" title="视角" aria-label="视角">${ico('camera')}</button>
        <button class="btn" data-r="moreBtn" title="更多操作" aria-label="更多操作">更多</button>
      </div>
      <div class="touch more-tray" data-r="moreTray" aria-label="更多操作">
        <button class="btn" data-a="lights" data-r="lightBtn" title="车灯：自动/开/关">车灯·自</button>
        <button class="btn" data-a="highBeam" title="远光灯">远光</button>
        <button class="btn" data-a="map" title="地图">地图</button>
        <button class="btn" data-a="rearCam" title="倒车影像">倒车</button>
      </div>
      <div class="touch speed-hud" aria-label="车速"><b class="num" data-r="dspd">0</b><span data-r="dunit">km/h</span></div>
      <div class="touch pedals">
        <div class="panel pedal brake" data-r="pbrake" role="slider" aria-label="刹车" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="fill"></i><i class="thumb"></i><span class="plabel">刹车</span><b class="pval num">0</b></div>
        <div class="panel pedal throttle" data-r="pthr" role="slider" aria-label="油门" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i class="fill"></i><i class="thumb"></i><span class="plabel">油门</span><b class="pval num">0</b></div>
      </div>
      <div class="fps num" data-r="fps"></div>`;
    this.r = {};
    hud.querySelectorAll('[data-r]').forEach(e => this.r[e.dataset.r] = e);
    this.r.fs.onclick = () => this.toggleFullscreen(); this._fsBtn = this.r.fs;
    this._cabPhase=null; this._cabPrimed=false; this._cabMoving=false;
    this.r.cabState.addEventListener('pointerdown',e=>e.stopPropagation());
    this.r.cabPanel.addEventListener('toggle',()=>{
      if(this.r?.cabPanel.open)hud.classList.remove('more-open');
    });
    for(const key of ['cabPower','cabStart']) {
      this.r[key].addEventListener('pointerdown',e=>e.stopPropagation()); this.r[key].onclick=()=>this._act(key);
    }
    this.r.trolleyPoles.addEventListener('pointerdown', e => e.stopPropagation());
    this.r.trolleyPoles.onclick = () => this._act('trolleyPoles');
    hud.querySelector('[data-a=pause]').onclick = () => this._act('pause');
    this.r.keyhelp.style.display = this.touchUI ? 'none' : '';
    // 按键说明：开局显示 10 秒后收成一行“F1 按键说明”，F1 随时展开 / 收起（U11）。
    // 计时从第一帧画面出来算起（见 updateHUD），不从这里算：场景还要构建几秒，慢的机器上说明还没看到就收起了
    this.helpPanel?.dispose();
    this.helpPanel = new HelpPanel(this.r.keyhelp); this.helpPanel.armAutoCollapse(10000);
    this.violBar = new HintBar(this.r.viol, { icon: ico('warn') });
    this.busAnnouncementCaption = new BusAnnouncementCaption(hud);
    this.minimapCanvas = hud.querySelector('#minimap');
    this.minimapWrap = hud.querySelector('#minimap-wrap');
    this.mapBig = false; this._mapFn = null;
    this._bindMap();
    this.r.moreBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if(hud.classList.toggle('more-open') && this.touchUI)this.r.cabPanel.open=false;
    });
    this.r.moreTray.querySelectorAll('button').forEach(b => b.addEventListener('click', () => hud.classList.remove('more-open')));
    // 每帧要改状态的触屏按钮先取好，不在 updateHUD 里反复 querySelector
    const q = (sel) => hud.querySelector(sel);
    this.tb = { indL: q('.touch [data-a=indicatorL]'), indR: q('.touch [data-a=indicatorR]'), haz: q('.touch [data-a=hazard]'), beam: q('.touch [data-a=highBeam]'), gears: [...hud.querySelectorAll('.gear-sel [data-p]')] };
    this._gaugeKey = ''; this._lastRouteKey = ''; this._turnKey = this._turnD = '';
    this._gear = 'D'; this._hb = false; this._autoHold = false; this._ind = 'off';
    this._gaugeMax = 100; this._maxKw = 200; this._doorN = 2; this._doorKey = ''; this._doorLampsBuilt = false;
    this._gearKey = this._batKey = this._indKey = this._energyLabel = ''; this._beam = this._cam = this._ontimeTxt = null;
    mountCockpit(this,hud);
    this._bindTouch();
    this.r.fps.style.display = this.settings.showFps ? '' : 'none';
    return hud;
  }

  _act(action, payload) {
    if (this.input) this.input.trigger(action, payload);
    else if (action === 'pause') this.cb.onPause?.();
    else this.cb.onAction?.(action, payload);
  }

  _bindTouch() {
    const hud = this.layers.hud; if (!hud || hud._bound || !this.input) return;
    hud._bound = true;
    this.input.bindWheel(this.r.wheel);
    this.input.bindPedal(this.r.pthr, 'throttle');
    this.input.bindPedal(this.r.pbrake, 'brake');
    hud.querySelectorAll('.touch [data-a]').forEach(b => this.input.bindButton(b, b.dataset.a, b.dataset.p));
  }

  /** 切换大地图。打开时默认框住本线路（U12） */
  toggleMap(big) {
    if (!this.minimapWrap) return false;
    const on = this.minimapWrap.classList.toggle('big', big);
    this.mapBig = on;
    this.layers.hud?.classList.toggle('map-open', on);
    if (on) {
      if(this.touchUI && this.r?.cabPanel)this.r.cabPanel.open=false;
      this._mapView.mode = 'route';
      if (this.r?.mapHint) this.r.mapHint.textContent = this.touchUI ? '双指缩放 · 拖动平移' : '滚轮缩放 · 拖动平移 · M 或 Esc 关闭';
    }
    const c = this.minimapCanvas; c.width = 0; // 迫使下次 draw 时重设尺寸
    this._redrawMap();
    return on;
  }
  _redrawMap() {
    if (!this._mapFn || this._mapRaf) return;
    this._mapRaf = requestAnimationFrame(() => { this._mapRaf = 0; if (this._mapFn) this.drawMinimap(this._mapFn); });
  }
  /** 大地图的缩放、平移和工具按钮。小地图状态下点一下就是打开 */
  _bindMap() {
    const wrap = this.minimapWrap, cv = this.minimapCanvas, V = this._mapView;
    wrap.addEventListener('click', () => { if (!this.mapBig) this._act('map'); });
    this.r.mapTools.querySelectorAll('button').forEach(b => {
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (b.dataset.m === 'close') { if (this.mapBig) this._act('map'); return; }
        V.mode = b.dataset.m; this._redrawMap();
      });
    });
    const zoomAt = (px, py, k) => {
      if (!(V.scale > 0)) return;
      const w = cv.clientWidth, hh = cv.clientHeight;
      const s2 = clamp(V.scale * k, V.min || 0.01, V.max || 1.5);
      const wx = V.cx + (px - w / 2) / V.scale, wz = V.cz + (py - hh / 2) / V.scale;
      V.cx = wx - (px - w / 2) / s2; V.cz = wz - (py - hh / 2) / s2; V.scale = s2; V.mode = 'free';
      this._redrawMap();
    };
    this._mapZoom = (k) => zoomAt(cv.clientWidth / 2, cv.clientHeight / 2, k);
    wrap.addEventListener('wheel', (e) => {
      if (!this.mapBig) return;
      e.preventDefault(); e.stopPropagation();
      const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.2 : 1 / 1.2);
    }, { passive: false });
    const pts = new Map(); let pinch = 0;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.mapBig) return;
      if (e.isPrimary) { pts.clear(); pinch = 0; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y) || 1; }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p || !this.mapBig) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, r = cv.getBoundingClientRect();
        zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / pinch); pinch = d;
      } else if (V.scale > 0 && (dx || dy)) { V.cx -= dx / V.scale; V.cz -= dy / V.scale; V.mode = 'free'; this._redrawMap(); }
      e.preventDefault();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }

  /** game 每帧调用：fn(ctx, w, h, big, view) 在小地图上绘制（已按 DPR 缩放，坐标为 CSS 像素）。view 是大地图的视图状态 */
  drawMinimap(fn) {
    const c = this.minimapCanvas; if (!c) return;
    this._mapFn = fn;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth, hh = c.clientHeight;
    if (w < 2 || hh < 2) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hh);
    const big = this.minimapWrap.classList.contains('big');
    fn(ctx, w, hh, big, big ? this._mapView : null);
    if (big && this.r?.mapTools) for (const b of this.r.mapTools.querySelectorAll('[data-m]')) b.classList.toggle('on', b.dataset.m === this._mapView.mode);
  }

  _drawGauge(speedKmh, maxKmh, limitKmh, loadP, width) {
    const c = this.r.gcv; const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = width??c.clientWidth, hh = c.clientHeight;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hh);
    const cx = w / 2, cy = hh * 0.55, R = Math.min(w, hh) * 0.44;
    const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2, span = a1 - a0;
    const ang = v => a0 + span * Math.min(1, Math.max(0, v / maxKmh));
    ctx.lineCap = 'round';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,255,255,.1)';
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.stroke();
    if (limitKmh) { ctx.strokeStyle = 'rgba(255,59,78,.55)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, R + 9, ang(limitKmh), a1); ctx.stroke(); }
    const over = limitKmh && speedKmh > limitKmh;
    const g = ctx.createLinearGradient(cx - R, 0, cx + R, 0);
    g.addColorStop(0, '#1a8cff'); g.addColorStop(1, over ? '#ff3b4e' : '#29d3ff');
    ctx.strokeStyle = g; ctx.lineWidth = 10; ctx.shadowColor = over ? '#ff3b4e' : '#29d3ff'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(cx, cy, R, a0, ang(speedKmh)); ctx.stroke(); ctx.shadowBlur = 0;
    // 刻度
    ctx.fillStyle = 'rgba(232,243,255,.6)';
    ctx.font = '700 10px "Rajdhani", Bahnschrift, "DIN Alternate", "DIN Condensed", "Roboto Condensed", "Oswald", "Segoe UI", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let v = 0; v <= maxKmh; v += 10) {
      const a = ang(v), big = v % 20 === 0;
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = big ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8)); ctx.lineTo(cx + Math.cos(a) * (R - (big ? 16 : 12)), cy + Math.sin(a) * (R - (big ? 16 : 12))); ctx.stroke();
      if (big) ctx.fillText(v, cx + Math.cos(a) * (R - 26), cy + Math.sin(a) * (R - 26));
    }
    // 内圈：电机负载（橙=驱动，绿=回收）
    if (loadP) {
      const r2 = R - 38, mid = Math.PI * 1.5;
      ctx.lineWidth = 4; ctx.strokeStyle = loadP > 0 ? '#ff9a1f' : '#3dff8a';
      ctx.beginPath(); ctx.arc(cx, cy, r2, loadP > 0 ? mid : mid + loadP * 1.2, loadP > 0 ? mid + loadP * 1.2 : mid); ctx.stroke();
    }
  }

  /**
   * 每帧更新 HUD。所有字段可选，缺省则保持原值。见文件尾部字段说明。
   */
  updateHUD(d = {}) {
    if (!this.r) return;
    const r = this.r, u = this.settings.units === 'mph';
    const conv = v => u ? v * 0.621371 : v;
    this.helpPanel?.tick();
    if (d.gaugeMax) this._gaugeMax = d.gaugeMax;
    if (d.maxPowerKw) this._maxKw = d.maxPowerKw;
    if (d.energyLabel) { plainHUDText(r.batlbl, d.energyLabel); r.batchip.title = d.energyLabel; this._energyLabel = d.energyLabel; }
    if (d.stopReady != null) this.layers.hud.classList.toggle("cp-stop",d.stopReady);
    if (d.doorCount) this._setDoorCount(d.doorCount);
    if (d.speed != null) {
      if(this.touchUI){
        const moving=Math.abs(d.speed)>.8;
        if(moving && !this._cabMoving && this._cabPhase==='ready')r.cabPanel.open=false;
        this._cabMoving=moving;
      }
      const kmh = Math.abs(d.speed) * 3.6, disp = conv(kmh);
      plainHUDText(r.spd, Math.round(disp)); plainHUDText(r.unit, u ? 'mph' : 'km/h');
      if (r.dspd) { plainHUDText(r.dspd, Math.round(disp)); r.dspd.classList.toggle('over', d.speedLimit != null && Math.abs(d.speed) * 3.6 > d.speedLimit + 1); }
      if (r.dunit) plainHUDText(r.dunit, u ? 'mph' : 'km/h');
      const lim = d.speedLimit != null ? conv(d.speedLimit) : null;
      // 量程跟车型走（U13）：最高 60 km/h 的无轨电车用 80 的表，机场大巴用 120 的表；英里制同样换算后取整
      const gmax = u ? Math.ceil(this._gaugeMax * 0.621371 / 10) * 10 : this._gaugeMax;
      // The production driver-camera stylesheet explicitly gives this canvas
      // display:none. Reading its clientWidth after HUD text writes would force
      // layout just to obtain 0. Inspect the same CSS class without layout.
      if(!this.layers.hud.classList.contains('cam-driver')){
        const width=r.gcv.clientWidth;
        const key=Math.round(disp * 2)+'|'+lim+'|'+Math.round((d.motorLoad||0)*40)+'|'+width+'|'+gmax;
        if(width>4 && key!==this._gaugeKey){this._gaugeKey=key;this._drawGauge(disp,gmax,lim,d.motorLoad||0,width);}
      }
    }
    if (d.speedLimit != null) {
      plainHUDText(r.limit, Math.round(conv(d.speedLimit)));
      r.limit.classList.toggle('over', d.speed != null && Math.abs(d.speed) * 3.6 > d.speedLimit + 1);
    }
    if (d.gear != null || d.handbrake != null || d.autoHold != null) {
      if (d.gear != null) this._gear = d.gear;
      if (d.handbrake != null) this._hb = !!d.handbrake;
      if (d.autoHold != null) this._autoHold = !!d.autoHold;
      const gear = this._gear || 'D', hb = this._hb;
      const key = gear + (hb ? 'P' : '') + (this._autoHold ? 'A' : '');
      if (key !== this._gearKey) {
        this._gearKey = key;
        r.gear.querySelectorAll('[data-g]').forEach(e => e.classList.toggle('on', e.dataset.g === 'P' ? hb : e.dataset.g === gear));
        for (const b of this.tb?.gears || []) b.classList.toggle('on', b.dataset.p === gear);
        if (r.tgear) r.tgear.classList.toggle('hold', hb);
        if (r.thb) { r.thb.classList.toggle('on', hb); r.thb.classList.toggle('auto', this._autoHold); }
      }
    }
    if (d.battery != null) {
      const p = Math.round(d.battery * 100), lvl = d.batteryLevel || (p < 15 ? 'low' : 'ok');
      const key = p + lvl + (d.charging ? 'c' : '') + (lvl !== 'ok' && d.rangeKm != null ? Math.round(d.rangeKm) : '') + (u ? 'i' : '');
      if (key !== this._batKey) {
        this._batKey = key;
        const col = lvl === 'ok' ? '' : lvl === 'low' ? 'var(--orange)' : 'var(--red)';
        plainHUDText(r.bat, p + '%'); r.batbar.style.width = p + '%'; r.batbar.style.background = col;
        // 电量低时在标签上直接写出还能跑多远；无轨电车搭着线时写“充电中”
        const nm = this._energyLabel || '电量';
        const [rv, ru] = fmtDist((d.rangeKm || 0) * 1000, u);
        plainHUDText(r.batlbl, d.charging ? nm + ' · 充电中' : lvl !== 'ok' && d.rangeKm != null ? `${nm}低 · 约 ${rv} ${ru}` : nm);
        r.batlbl.style.color = col;
        plainHUDText(r.batchippct, p + '%'); r.batchipbar.style.width = p + '%'; r.batchipbar.style.background = col;
        r.batchip.classList.toggle('low', lvl !== 'ok'); r.batchip.classList.toggle('charging', !!d.charging);
      }
    }
    if (d.motorLoad != null || d.powerKw != null) {
      // 功率条和读数用实际功率（B08）：牵引为正、回收为负，量程是本车型的额定功率
      const l = d.powerKw != null ? clamp(d.powerKw / this._maxKw, -1, 1) : clamp(d.motorLoad, -1, 1);
      r.pwbar.style.left = (l >= 0 ? 50 : 50 + l * 50) + '%'; r.pwbar.style.width = Math.abs(l) * 50 + '%';
      r.pwbar.style.background = l >= 0 ? 'var(--orange)' : 'var(--green)';
      plainHUDText(r.kw, Math.round(d.powerKw != null ? d.powerKw : l * this._maxKw) + ' kW');
    }
    if (d.timeOfDay != null) { const t = ((d.timeOfDay % 24) + 24) % 24; plainHUDText(r.clock, String(Math.floor(t)).padStart(2, '0') + ':' + String(Math.floor((t % 1) * 60)).padStart(2, '0')); }
    if(d.weather && r.wicon._weatherForHUD!==d.weather){r.wicon.innerHTML=weatherIcon(d.weather);r.wicon._weatherForHUD=d.weather;}
    if (d.score != null) plainHUDText(r.score, Math.round(d.score));
    if (d.onTime != null) {
      const v = Math.round(d.onTime); // 秒，正=晚点 负=早到
      const txt = Math.abs(v) < 30 ? '准点' : v > 0 ? `晚点 ${Math.round(v / 60 * 10) / 10} 分` : `早到 ${Math.round(-v / 60 * 10) / 10} 分`;
      if (txt !== this._ontimeTxt) { this._ontimeTxt = txt; plainHUDText(r.ontime, txt); r.ontime.style.color = Math.abs(v) < 60 ? 'var(--green)' : 'var(--orange)'; }
    }
    if (d.passengers != null) {
      const cap = d.capacity || 1, p = d.passengers / cap;
      plainHUDText(r.pax, d.passengers); plainHUDText(r.cap, cap);
      plainHUDText(r.load, Math.round(p * 100) + '%');
      const col = p > 1 ? 'var(--red)' : p > 0.8 ? 'var(--orange)' : 'var(--green)';
      r.load.style.color = col; r.loadbar.style.width = Math.min(100, p * 100) + '%'; r.loadbar.style.background = col;
    }
    if (d.lineName != null) { plainHUDText(r.lname, d.lineName); }
    if (d.lineColor) this.layers.hud.style.setProperty('--lc', d.lineColor);
    if (d.nextStop !== undefined) {
      const ns = d.nextStop;
      if (!ns) {
        plainHUDText(r.nsname, '—'); r.nsname.classList.remove('terminal'); r.nsname.title = '';
        plainHUDText(r.nsdist, ''); plainHUDText(r.waiting, '');
        r.bell.style.display = 'none'; r.bell.classList.remove('on'); plainHUDText(r.transfer, '');
      }
      else {
        plainHUDText(r.nsname, ns.short || ns.name);   // 修复轮 3（U17 余）：超过 8 个字的站名在这里显示缩写，全名在 title 里、报站也念全名
        r.nsname.classList.toggle('terminal', !!ns.terminal);
        r.nsname.title = ns.name + (ns.terminal ? '（终点站）' : '');
        plainHUDText(r.nsdist, ns.dist == null ? '' : u ? fmtDist(ns.dist, true).join('') : ns.dist < 1000 ? Math.round(ns.dist) + 'm' : (ns.dist / 1000).toFixed(1) + 'km');
        plainHUDText(r.waiting, ns.activity || (ns.waiting > 0 ? `${ns.waiting} 人` : ''));
        r.bell.style.display = ns.bell ? 'inline-flex' : 'none'; r.bell.classList.toggle('on', !!ns.bell);
        plainHUDText(r.transfer, ns.transfers?.length ? '换乘 ' + ns.transfers.join(' ') : '');
      }
    }
    if (d.direction != null) plainHUDText(r.dir, /^[内外]环方向$/.test(d.direction) ? d.direction : '开往 ' + d.direction);
    if (d.servicePhase) plainHUDText(r.dir, d.servicePhase + ' · ' + d.direction);
    if (d.route) this._renderRoute(d.route);
    if (d.turn !== undefined) {
      const t = d.turn;
      if (!t) { if (this._turnKey !== '') { this._turnKey = ''; r.turn.style.display = 'none'; } }
      else {
        const label = (t.afterStop ? '出站后' : '') + t.text;
        const key = t.type + '|' + label + '|' + (t.road || '');
        if (this._turnKey !== key) {
          this._turnKey = key; r.turn.style.display = 'flex'; this._turnD = '';
          r.turnic.innerHTML = turnIcon(t.type); plainHUDText(r.turnt, label);
          plainHUDText(r.turnroad, t.road || ''); r.turnroad.title = t.road || '';
        }
        const ds = t.here ? '路口' : (u ? fmtDist(t.dist, true, false) : fmtNavDist(t.dist)).join('');
        if (ds !== this._turnD) { this._turnD = ds; plainHUDText(r.turnd, ds); }
        r.turn.classList.toggle('near', !!t.near && !t.afterStop);
        r.turn.classList.toggle('here', !!t.here);
      }
    }
    if (d.signal !== undefined) {
      const s = d.signal;
      if (!s) r.sig.style.display = 'none';
      else {
        r.sig.style.display = 'flex';
        const col = { green: 'var(--green)', yellow: 'var(--yellow)', red: 'var(--red)' }[s.color] || 'var(--dim)';
        const seconds=knownSeconds(s);
        const indication=s.tramWaiting?'等待电车':s.uncertain?'…':seconds??(s.color==='red'?'等待':'—');
        plainHUDText(r.sigt,(s.arrow?({left:'← ',straight:'↑ ',right:'→ ',uturn:'↶ '}[s.turn]||''):'')+indication);
        r.sigt.style.color = col;
      }
    }
    if (d.indicator !== undefined || d.blink !== undefined) {
      const ind = d.indicator ?? this._ind, b = d.blink ?? true; this._ind = ind;
      const lOn = b && (ind === 'left' || ind === 'hazard'), rOn = b && (ind === 'right' || ind === 'hazard');
      const key = ind + (lOn ? 'L' : '') + (rOn ? 'R' : '');
      if (key !== this._indKey) {
        this._indKey = key;
        r.tl.classList.toggle('on', lOn); r.tr.classList.toggle('on', rOn);
        r.hz.classList.toggle('on', ind === 'hazard');
        // 触屏按钮：armed = 已打开（常亮描边），on = 跟着灯一起闪（D03：以前按钮常亮不闪，看不出灯的实际相位）
        const T = this.tb;
        if (T) {
          T.indL?.classList.toggle('armed', ind === 'left'); T.indL?.classList.toggle('on', ind === 'left' && b);
          T.indR?.classList.toggle('armed', ind === 'right'); T.indR?.classList.toggle('on', ind === 'right' && b);
          T.haz?.classList.toggle('armed', ind === 'hazard'); T.haz?.classList.toggle('on', ind === 'hazard' && b);
        }
      }
    }
    if (d.doors) {
      // 车门指示灯按实际门数（S31）：单门 1 盏，铰接车 3 盏。触屏的“后门”键控制第 2 扇起的所有门
      const n = this._doorN; let key = '';
      for (let i = 0; i < n; i++) key += d.doors[i] > 0.01 ? '1' : '0';
      if (key !== this._doorKey) {
        this._doorKey = key;
        const lamps = r.doorLamps.children;
        for (let i = 0; i < n && i < lamps.length; i++) lamps[i].classList.toggle('on', key[i] === '1');
        r.tdoor0?.classList.toggle('on', key[0] === '1');
        r.tdoor1?.classList.toggle('on', key.slice(1).includes('1'));
      }
    }
    if (d.lightMode != null) {
      const txt = d.lightMode === 'on' ? '车灯·开' : d.lightMode === 'off' ? '车灯·关' : '车灯·自';
      if (r.lightBtn) { plainHUDText(r.lightBtn, txt); r.lightBtn.classList.toggle('on', !!d.lightsOn); }
    }
    if (d.highBeam != null && d.highBeam !== this._beam) { this._beam = d.highBeam; r.hb.classList.toggle('on', d.highBeam); this.tb?.beam?.classList.toggle('on', d.highBeam); }
    const setPedal = (el, value) => {
      if (!el) return;
      const v = Math.max(0, Math.min(1, Number(value) || 0));
      el.style.setProperty('--v', String(v));
      const pv = el.querySelector('.pval'); if (pv) plainHUDText(pv,Math.round(v*100));
      const now=String(Math.round(v*100));if(el.getAttribute('aria-valuenow')!==now)el.setAttribute('aria-valuenow',now);
    };
    if (d.throttle != null) setPedal(r.pthr, d.throttle);
    if (d.brake != null) setPedal(r.pbrake, d.brake);
    if (d.radar !== undefined) {
      const rd = d.radar;
      const on = !!(rd && rd.show);
      r.radar.style.display = on ? 'flex' : 'none';
      if (on) {
        const setBar = (wrap, val) => {
          if (!wrap) return;
          if (val == null) { wrap.classList.remove('warn', 'danger'); wrap.firstElementChild.style.width = '0'; return; }
          const p = Math.max(0.06, 1 - val / 5.5);
          wrap.firstElementChild.style.width = (p * 100).toFixed(0) + '%';
          wrap.classList.toggle('warn', val < 3.2);
          wrap.classList.toggle('danger', val < 1.6);
        };
        setBar(r.rfbarwrap, rd.front); setBar(r.rrbarwrap, rd.rear);
        const rdTxt = (v) => (v == null ? '--' : u ? Math.round(v * 3.28084) + 'ft' : v.toFixed(1));
        plainHUDText(r.rfd, rdTxt(rd.front)); plainHUDText(r.rrd, rdTxt(rd.rear));
      }
    }
    if (d.camera != null && d.camera !== this._cam) {
      this._cam = d.camera;
      this.layers.hud.classList.toggle('rear-cam', d.camera === 'rear');
      // 驾驶位视角：3D 仪表台上已经有车速和挡位，HUD 的大速度表收成一条小读数（U11）
      this.layers.hud.classList.toggle('cam-driver', d.camera === 'driver');
      this._gaugeKey = '';
    }
    if (d.fps != null) { r.fps.style.display = this.settings.showFps ? '' : 'none'; plainHUDText(r.fps, Math.round(d.fps) + ' FPS'); }
    if (d.violation !== undefined) this.violation(d.violation);
  }

  /** 车门指示灯和触屏车门键按门数生成（S31） */
  _setDoorCount(n) {
    n = clamp(n | 0, 1, 3);
    if (n === this._doorN && this._doorLampsBuilt) return;
    this._doorN = n; this._doorLampsBuilt = true; this._doorKey = '';
    const names = DOOR_LABELS[n];
    this.r.doorLamps.innerHTML = names.map(t => `<span class="ind door" title="${t === '门' ? '车门' : t + '门'}">${t}</span>`).join('');
    const b0 = this.r.tdoor0, b1 = this.r.tdoor1;
    if (b0) { b0.textContent = n === 1 ? '车门' : '前门'; b0.title = b0.textContent; }
    if (b1) { b1.style.display = n === 1 ? 'none' : ''; b1.textContent = n === 3 ? '中后门' : '后门'; b1.title = b1.textContent; }
  }

  _renderRoute(rt) {
    const stops = rt.stops || [], cur = rt.current ?? 0;
    const key = stops.length + '|' + cur + '|' + (stops[0] || '');
    const el = this.r.route;
    if (key !== this._lastRouteKey) {
      this._lastRouteKey = key; el.innerHTML = '<div class="track"></div><div class="done"></div><div class="bus">' + ico('bus') + '</div>';
      const n = stops.length;
      stops.forEach((name, i) => {
        const dot = h('div', 'dot' + (i < cur ? ' past' : i === cur ? ' cur' : ''));
        dot.style.left = `calc(6px + (100% - 12px) * ${n > 1 ? i / (n - 1) : 0})`; dot.title = name; el.appendChild(dot);
      });
    }
    const n = stops.length;
    const prog = n > 1 ? Math.max(0, Math.min(1, ((rt.progress != null ? rt.progress : cur)) / (n - 1))) : 0;
    el.querySelector('.done').style.width = `calc((100% - 12px) * ${prog})`;
    el.querySelector('.bus').style.left = `calc(6px + (100% - 12px) * ${prog})`;
  }

  // ================= 提示类 =================
  setBusAnnouncement(text, meta) { this.busAnnouncementCaption?.set(text, meta); }

  toast(msg, kind = 'info', ms = 2600) {
    const box = this.r?.toasts || this.root;
    const t = h('div', 'panel toast ' + kind, esc(msg)); box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 450); }, ms);
  }

  /** 扣分/加分飘字：pts 负数为扣分 */
  penalty(text, pts = 0) {
    if (!this.r) return;
    const f = h('div', 'float ' + (pts < 0 ? 'neg' : 'pos'), `${esc(text)} ${pts > 0 ? '+' : ''}${pts || ''}`);
    f.style.marginTop = (this.r.floats.children.length * 26) + 'px';
    this.r.floats.appendChild(f); setTimeout(() => f.remove(), 2300);
    if (pts < 0) this.violation(text, 1800);
  }

  /** 违章大字提示；text=null 立即隐藏 */
  violation(text, ms = 2000) {
    if (!this.r) return;
    if (!this.violBar || this.violBar.el !== this.r.viol) this.violBar = new HintBar(this.r.viol, { icon: ico('warn') });
    if (!text) { this.violBar.hide(); return; }
    this.violBar.show(text, ms);
  }

  showBusServiceChoice(stopName, choices, onSelect) {
    const dialog = this._layer('busServiceChoice', h('dialog','panel bus-service-choice'));
    dialog.setAttribute('aria-labelledby','bus-service-choice-heading');
    const label = h('div','service-end-kicker','本趟已到终点');
    const title = h('h2',''); title.id='bus-service-choice-heading'; title.textContent=stopName;
    const list = h('div','service-end-options');
    dialog.append(label,title,list);
    for (const choice of choices) {
      const b=h('button','service-end-btn');
      b.type='button'; b.dataset.choice=choice.key;
      const name=h('b',''); name.textContent=choice.label;
      const detail=h('span',''); detail.textContent=choice.detail;
      b.append(name,detail);
      b.onclick=()=>{ this.closeBusServiceChoice(); onSelect(choice.key); };
      list.append(b);
    }
    dialog.addEventListener('cancel',e=>e.preventDefault());
    for (const type of ['keydown','keyup']) dialog.addEventListener(type,e=>e.stopPropagation());
    dialog.showModal();
    list.firstElementChild?.focus();
  }
  closeBusServiceChoice() {
    this.layers.busServiceChoice?.close();
    this._close('busServiceChoice');
  }

  // ================= 暂停 =================
  /** 在当前的暂停页上加一条提示（没有暂停页时什么都不做）。同一条提示不重复加 */
  pauseNote(text) {
    const scr = this.layers.pause; if (!scr) return false;
    setPauseNote(scr, text); return true;
  }
  /**
   * 暂停页。公交驾驶和地铁驾驶共用；菜单结构来自公共组件 pauseMenuHTML（S34），漫游的暂停页也是它生成的。
   * opts: { resume: 继续按钮文字, quit: 结束按钮文字, help: 操作说明 HTML（缺省用公交的；地铁传自己的，以前地铁暂停页上显示的是公交键位；'' = 不带说明） }
   */
  showPause(opts = {}) {
    this.paused = true;
    this.layers.hud?.classList.remove('more-open');
    const quitText = opts.quit || '结束运营';
    const scr = this._layer('pause', h('div', 'screen transparent interactive pause-screen'));
    scr.innerHTML = pauseMenuHTML({ items: ['resume', 'settings', 'fullscreen', 'quit'], labels: { resume: opts.resume || '继续运营', quit: quitText }, icon: ico });
    const col = scr.querySelector('.menu-col'); col.style.marginTop = '20px';
    const q = (k) => col.querySelector(`[data-a="${k}"]`);
    q('resume').onclick = () => this.hidePause(true);
    q('settings').onclick = () => this.showSettings();
    q('fullscreen').onclick = () => this.toggleFullscreen();
    // 修复轮 2（U10）：“结束运营”不再是和“继续”同等醒目的强调色，而且要再点一次确认，防止手滑结束一整趟（二次确认在 armQuit 里）
    armQuit(q('quit'), quitText, () => { this.hidePause(false); this.cb.onQuit?.(); });
    // 操作说明按当前操作方式给（D04）：触屏有自己的一份；接了手柄再加一份手柄的
    if (opts.help !== '') {
      const help = h('div', 'keyhelp panel pause-help', opts.help != null ? opts.help : this._keyHelpHTML());
      if (opts.help == null && this.input?.pad) help.innerHTML += '<hr>' + this._keyHelpHTML('gamepad');
      scr.appendChild(help);
    }
  }
  hidePause(resume = true) {
    this._close('pause'); this._close('settings'); this.paused = false;
    if (resume) this.cb.onResume?.();
  }
  get isPaused() { return !!this.layers.pause; }

  // ================= 设置 =================
  showResult(st = {}) {
    this.setBusAnnouncement('');
    this._close('pause');
    const ungraded = st.stopsServed === 0;
    const sc = st.score ?? 0;
    const grade = st.grade || (sc >= 95 ? 'S' : sc >= 85 ? 'A' : sc >= 70 ? 'B' : sc >= 55 ? 'C' : 'D');
    const scr = this._layer('result', h('div', 'screen interactive'));
    const p = h('div', 'panel result'); scr.appendChild(p);
    const tm = s => { const t = Math.round(s || 0); return `${Math.floor(t / 60)} 分 ${t % 60} 秒`; };
    const rows = [
      ['线路', esc(st.lineName ?? '-')], ['运营时长', tm(st.duration)],
      ['行驶里程', ((st.distance || 0) / 1000).toFixed(2) + ' km'],
      ['服务站点', `${st.stopsServed ?? 0} / ${st.stopsTotal ?? 0}`], ['载客人次', st.passengersCarried ?? 0],
      ['准点率', !ungraded && st.onTimeRate != null ? Math.round(st.onTimeRate * 100) + '%' : '-'],
      ['乘坐舒适度', st.comfort != null ? Math.round(st.comfort) : '-'],
      ['乘客满意度', st.satisfaction != null ? Math.round(st.satisfaction) : '-'],
    ];
    const imp = this.settings.units === 'mph';
    if (imp) rows[2] = ['行驶里程', ((st.distance || 0) / 1609.344).toFixed(2) + ' mi'];
    if (st.energyKwh != null) {
      const km = (st.distance || 0) / 1000;
      rows.push(['能耗', st.energyKwh.toFixed(1) + ' kWh' + (km > 0.5 ? `（每公里 ${(st.energyKwh / km).toFixed(2)}）` : '')]);
      if (st.socStart != null && st.socEnd != null) rows.push([st.energyLabel || '电量', `${Math.round(st.socStart * 100)}% → ${Math.round(st.socEnd * 100)}%${st.stranded ? '（耗尽抛锚）' : ''}`]);
    }
    const vio = (st.violations || []).map(v => `<tr><td>${esc(v.text)}${v.count > 1 ? ' ×' + v.count : ''}</td><td class="neg">${v.pts}</td></tr>`).join('');
    const d = st.dutyResult;
    const card = d ? `<section class="duty-result" aria-label="值班挑战成绩">
      <div><b>${esc(d.title)}</b><strong>${d.passed ? '挑战通过' : '挑战未通过'} · ${d.stars}/3 星</strong></div>
      <p>${d.served}/${d.required} 站完成上下客 · ${d.incidents} 次碰撞或闯红灯 · 舒适度 ${Math.round(d.comfort)}</p>
      <small>${d.newRecord ? '新的最佳纪录' : d.passed && d.newRecord === null ? '当前浏览器无法保存纪录' :
      !d.completed ? '请在目标站完成上下客后，关门驶离完成挑战。' : !d.passed ? '需服务全部站点，且不发生扣分碰撞或闯红灯。' :
      '最高星级及分数仅保存在此浏览器。'}</small>
      </section>` : '';
    p.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center">
        <div><h2>${d ? '值班结算' : '运营结算'}</h2><div style="color:var(--dim)">${ungraded ? '尚未服务站点，暂不评级' : `总评分 <b class="num" style="font-size:28px;color:var(--blue)">${Math.round(sc)}</b>`}</div></div>
        <div class="grade">${ungraded ? '—' : grade}</div></div>
      ${card}<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
      ${vio ? `<div class="sec" style="color:var(--red);font-weight:900">违章与扣分</div><table>${vio}</table>` : ''}`;
    const foot = h('div', 'step-foot');
    const again = h('button', 'btn primary', '再来一班'); again.onclick = () => { this._close('result'); this.cb.onRestart ? this.cb.onRestart() : this._start(); };
    const menu = h('button', 'btn', '主菜单'); menu.onclick = () => { this._close('result'); this.cb.onMenu ? this.cb.onMenu() : this.showMainMenu(this.lines, this.busTypes, this.city); };
    foot.append(menu, again); p.appendChild(foot);
  }
}

/* updateHUD(data) 字段（全部可选）：
 speed m/s(带符号) | speedLimit km/h | gear 'D'|'N'|'R' | handbrake bool | battery 0..1 | motorLoad -1..1 | powerKw(实际功率，回收为负)
 batteryLevel 'ok'|'low'|'limp'|'empty' | charging bool | rangeKm | energyLabel | gaugeMax km/h | maxPowerKw | doorCount 1..3
 timeOfDay 0..24 | weather | score | onTime 秒(+晚点/-早到) | passengers | capacity | lineName | lineColor | direction
 nextStop {name, dist m, waiting, bell, transfers[], terminal} | null
 route {stops:[name], current:index(下一站), progress:浮点站序(可选)}
 signal {color, remain, dist, countdownKnown?} | null (remain 为 null 时无可靠倒计时) | indicator 'off'|'left'|'right'|'hazard' | blink bool(闪烁相位)
 doors [每扇门 0..1] | highBeam | throttle 0..1 | brake 0..1 | fps | violation 文本|null
*/

// 主菜单 / 出车准备 / 设置在 menu.js（第 10 轮重做）
installMenu(UI, { h, esc, ico, weatherIcon, LINE_TYPE_LABEL, DIFF, WEATHER_LABEL, CityMapView, saveSettings, resetSettings, IS_TOUCH, IS_MOBILE, useTouchUI, scrollHint });
