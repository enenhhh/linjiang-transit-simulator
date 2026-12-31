import {driverMenu} from './taxi/phone.js';
import {tramSetup} from './tram/setup.js';
import { hasBusReverse, loopDirection, loopArrow } from './bus_directions.js';
// 主菜单 / 出车准备 / 设置（第 10 轮重做）。
// 旧版是“开始运营 → 选线路 → 选车型 → 选难度 → 选天气”四步向导，85 条线路铺成一墙卡片；
// 现在：首页是带实景车辆背景的纵向主菜单，出车准备合成一屏（左：线路列表可搜索可分类，中：线路与方向 + 线网图，右：出车单）。
// 以 installMenu(UI, helpers) 的方式挂到 UI 上，避免和 ui.js 互相 import。
import { BUS_WRAPS, COACH_WRAPS, playerBusWrap, wrapChoice, wrapKey, wrapForBus, randomCoach } from './bus_liveries.js';
import { busTypeForLine, busFleetForLine, busRideTypesForLine, busCompatibilityForLine, BUS_TYPES as ALL_TYPES } from './vehicles.js';
import { serviceText, lineInService } from './bus_fit.js';
import { DUTIES, resolveDuty, readDutyRecord } from './duty_cards.js';
import { busHeadway, formatBusFrequency } from './bus_service.js';
import { BUS_TYPE_ORDER, displayBusLines, matchesBusAlias } from './bus_line_order.js';
import { createLineFilters } from './ride_line_picker.js';
import { QUALITY_LABEL, QUALITY_DESC } from './gfx.js';
import { SHARED, MODES, MODE_LABEL, MODE_ACTIONS, codeOf, keyOf, keyLabel, rebind, resetBinds } from './keymap.js';

const TIMES = [[6, '清晨', '06:00'], [8, '早高峰', '08:00'], [12, '中午', '12:00'], [17.5, '晚高峰', '17:30'], [20, '夜晚', '20:00'], [23.5, '深夜', '23:30']];
/** 0–24 的小时数 → 'HH:MM' */
export const fmtHM = (v) => { const t = ((+v % 24) + 24) % 24, hh = Math.floor(t), mm = Math.round((t - hh) * 60); return `${String(mm === 60 ? hh + 1 : hh).padStart(2, '0')}:${String(mm === 60 ? 0 : mm).padStart(2, '0')}`; };
/** 时刻所属的时段名（和公交、地铁的高峰定义一致） */
export const periodName = (v) => { const t = ((+v % 24) + 24) % 24; return t < 5 ? '深夜' : t < 7 ? '清晨' : t < 9.5 ? '早高峰' : t < 11.5 ? '上午' : t < 13.5 ? '中午' : t < 17 ? '下午' : t < 19.5 ? '晚高峰' : t < 22.5 ? '夜晚' : '深夜'; };

export function installMenu(UI, K) {
  const { h, esc, ico, LINE_TYPE_LABEL, DIFF, WEATHER_LABEL, CityMapView, saveSettings, resetSettings, IS_MOBILE, scrollHint, weatherIcon } = K;
  // 修复轮 2（U04）：每条线路上次选的车型记在设置里。以前每次回主菜单都重置成推荐车型。
  const busFor = (s, l) => { const k = s.busByLine && s.busByLine[l.id]; return k && ALL_TYPES[k] ? k : busTypeForLine(l); };
  const badge = (l, cls = '') => `<span class="ln-badge ${cls}" style="--c:${l.color || '#f5a524'}">${esc(l.name)}</span>`;
  const typeTag = (l) => l.pilotExpress ? '高峰试点' : l.trolley ? '无轨电车' : (LINE_TYPE_LABEL[l.type] || l.type);

  Object.assign(UI.prototype, {
    // ================= 入口 =================
    showMainMenu(lines = [], busTypes = {}, city = null) {
      this._close('hud'); this._close('pause'); this._close('result');
      this.lines = lines; this.busTypes = busTypes;
      if (city) this.city = city;
      this._lineMetaCache = null; this._mapViews = {};
      const s = this.settings, keep = this.cfg;
      const lineId = lines.some(l => l.id === (keep?.lineId ?? s.lineId)) ? (keep?.lineId ?? s.lineId) : lines[0]?.id;
      const line = lines.find(l => l.id === lineId);
      // 修复轮 2（U03）：出车单上的难度 / 天气 / 时间直接读写设置，这里不再留副本。
      // 以前这里拷一份，发车时再整份写回去：在设置页改过的天气会被出车单上的旧值盖掉。
      this.cfg = { lineId, rev: !!keep?.rev && hasBusReverse(line), busType: line ? busFor(s, line) : 'b12', dispatchOrigin: keep?.dispatchOrigin || 'route' };
      this._lineTab = this._lineTab || 'all'; this._lineQuery = '';
      const scr = this._layer('menu', h('div', 'screen interactive mm'));
      this._menuHome();
      return scr;
    },
    menuIsHome() { const scr = this.layers.menu; return !!scr && scr.classList.contains('mm-home'); },
    /** 兼容旧调用：0 = 首页，其余 = 出车准备 */
    _menuStep(step) { if (step > 0) this._menuDispatch(); else this._menuHome(); },
    _stage(focus, zoom) { this.cb.onMenuStage?.(focus, zoom); },
    _showBus() {
      const l = this.lines.find(x => x.id === this.cfg.lineId);
      const names = l ? this._stopNames(l, this.cfg.rev) : [];
      const T = ALL_TYPES[this.cfg.busType];
      if (T?.heritage && !this.cfg.coachDraw) this.cfg.coachDraw = randomCoach();
      this.cb.onMenuBus?.(this.cfg.busType, l?.color || '#1e88e5', l?.name || '城市公交',
        { origin: names[0] || '车辆段', destination: loopDirection(l, this.cfg.rev) || names[names.length - 1] || '待发', loop: !!l?.loop, wrapId: playerBusWrap(this.settings, l, T, this.cfg.coachDraw) });
    },
    _dirName(l, rev) {
      const m = this._lineMeta(l);
      if (l.loop) return loopDirection(l, rev);
      return rev ? m.first : m.last;
    },
    _stopNames(l, rev) {
      const ids = rev && hasBusReverse(l) ? (l.stopsBack && l.stopsBack.length ? l.stopsBack : [...(l.stops || [])].reverse()) : (l.stops || []);
      return ids.map(id => this.city?.stops[id]?.name || '');
    },

    // ================= 首页 =================
    _menuHome() {
      const scr = this.layers.menu; if (!scr) return;
      scr.className = 'screen interactive mm mm-home'; scr.innerHTML = ''; scr.onkeydown = null;
      this._renderHomeMap = null; this._renderLineMap = null; this._renderSheet = null; this._mapViews = {};
      this._stage(.676, 1); this._showBus();
      const top = h('div', 'mm-top');
      const guide = h('details', 'mm-guide');
      guide.innerHTML = `<summary aria-label="驾驶操作说明" title="驾驶操作说明"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4.1 2.1Q12 12 12 13.3M12 16.1v.2"/></svg></summary>
        <div class="mm-keys"><b>驾驶操作</b><br>${this._keyHelpHTML(this.touchUI ? 'touch' : 'keyboard')}</div>`;
      guide.onkeydown = e => { if (e.key === 'Escape') guide.open = false; };
      guide.onfocusout = e => { if (!guide.contains(e.relatedTarget)) guide.open = false; };
      const ops = h('button', 'mm-ops-entry', '<svg aria-hidden="true" class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 2v4M17 2v4M3 9h18M7 13h3m4 0h3M7 17h3"/></svg><span>运营调度</span>');
      ops.setAttribute('aria-haspopup', 'dialog');
      const duty = h('button', 'mm-duty-entry', '<span>值班挑战</span><i>NEW</i>');
      duty.onclick = () => { this.cb.onUiSound?.('ok'); this._menuDuty(); };
      top.append(ops, duty, guide, this._fsButton()); scr.appendChild(top); this._updateFsBtn?.();
      const side = h('div', 'mm-side');
      side.appendChild(h('div', 'mm-logo', `<div class="mm-logo-sub"><svg viewBox="0 0 48 24" aria-hidden="true" fill="currentColor"><path d="m11 1h9L9 23H0zm13 0h9L22 23h-9zm13 0h11L37 23H26z"/></svg>临江公交<span>LINJIANG CITY TRANSIT</span></div><h1>城市公交<em>模拟</em></h1>`));
      const nav = h('nav', 'mm-nav');
      nav.setAttribute('aria-label', '游戏模式');
      const items = [
        ['出车运营', 'DRIVE', '选择线路、方向和车型，完成一趟运营', 'bus', () => this._menuDispatch()],
        ['驾驶地铁', 'METRO', '手动或自动驾驶地铁列车，对标停车、开关门', 'metro', () => this.showMetroSetup()],
        ['模拟乘坐', 'RIDE', '在站台候车，听报站、按铃下车', 'person', () => this.showRideSetup()],
        ['城市漫游', 'EXPLORE', '步行、骑车、开车逛临江，随时换乘公交地铁', 'map', () => this.cb.onExplore?.()],
        ['设置', 'SETTINGS', '画面、声音、世界和操控', 'sliders', () => this.showSettings()],
      ];
      items.forEach(([t, en, d, icon, fn], i) => {
        const b = h('button', 'mm-item' + (i === 0 ? ' first' : ''),
          `${ico(icon)}<span class="mm-item-t">${t}</span><span class="mm-item-en">${en}</span><i aria-hidden="true"></i>`);
        b.title = d;
        b.onclick = () => { this.cb.onUiSound?.('ok'); fn(); };
        b.onmouseenter = () => this.cb.onUiSound?.('hover');
        if(en==='METRO' && this.city?.tram) {
          const row=h('div','mm-explore-row'), pin=h('button','mm-spawn-entry t1-open','驾驶电车');
          pin.title='驾驶有轨电车 · T1';pin.onclick=()=>tramSetup(this);
          row.append(b,pin);nav.appendChild(row);
        } else if (en === 'EXPLORE' && this.cb.onSpawnMap) {
          const row = h('div', 'mm-explore-row'), pin = h('button', 'mm-spawn-entry', '地图选点');
          pin.title = '在地图上选择城市漫游的出生点'; pin.setAttribute('aria-haspopup','dialog');
          pin.onclick = () => { this.cb.onUiSound?.('ok'); this.cb.onSpawnMap(pin); };
          row.append(b,pin); nav.appendChild(row);
        } else if(en==='SETTINGS'&&this.cb.onHire){
          const row=h('div','mm-explore-row'),pin=h('button','mm-spawn-entry hire-open','出租 / 网约');
          pin.title='出租车与网约车司机';pin.onclick=()=>driverMenu(this);
          row.append(b,pin);nav.appendChild(row);
        } else nav.appendChild(b);
      });
      side.appendChild(nav); scr.appendChild(side);
      const nMetro = this.city?.metro?.lines?.length || 0;
      scr.appendChild(h('div', 'mm-foot', `<span><b>${this.lines.length}</b>公交线路</span><span><b>${nMetro}</b>地铁线路</span><span><b>${Object.keys(ALL_TYPES).length}</b>可选车型</span>`));
      const l = this.lines.find(x => x.id === this.cfg.lineId);
      if (l) {
        const m = this._lineMeta(l), T = ALL_TYPES[this.cfg.busType] || {};
        const card = h('section', 'mm-quick');
        const names = this._stopNames(l, this.cfg.rev);
        const origin = names[0] || m.first, dest = loopDirection(l, this.cfg.rev) || names[names.length - 1] || m.last;
        card.setAttribute('aria-label', '当前线路');
        card.innerHTML = `<div class="mm-quick-line">${badge(l, 'big')}<div>
          <b>${esc(origin)} ${ico('arrowRight')} ${esc(dest)}</b>
          <span>${names.length} 站<i></i>${(m.length / 1000).toFixed(1)} km<i></i>${esc(T.name || '')}</span>
          <span>${esc(DIFF[this.settings.difficulty]?.[0])} · ${esc(WEATHER_LABEL[this.settings.weather] || '自动天气')} ${fmtHM(this.settings.timeOfDay)} · 从首站前起步</span>
          </div></div>`;
        card.title = `${typeTag(l)} · ${T.length} m · 可载 ${T.maxPassengers} 人`;
        const row = h('div', 'mm-quick-btns');
        const go = h('button', 'gbtn primary', ico('play') + '<span>直接发车</span>');
        go.onclick = () => { this.cb.onUiSound?.('ok'); this._start(); };
        const ch = h('button', 'gbtn', '<span>换线路</span>'); ch.onclick = () => this._menuDispatch();
        row.append(ch, go); card.appendChild(row); scr.appendChild(card);
      }
    },

    _menuDuty() {
      const scr = this.layers.menu; if (!scr || !this.city) return;
      scr.className = 'screen interactive mm mm-duty'; scr.innerHTML = '';
      this._stage(.70, .85);
      const panel = h('section', 'duty-wall');
      const head = h('header', 'duty-head');
      const back = h('button', 'gbtn ghost', ico('arrowLeft') + '<span>返回</span>');
      const close = () => { this._menuHome(); this.layers.menu?.querySelector('.mm-duty-entry')?.focus(); };
      back.onclick = close;
      head.append(back, h('div', '', '<small>LINJIANG BUS · SCENARIOS</small><h2>值班挑战</h2>'));
      const grid = h('div', 'duty-grid');
      for (const item of DUTIES) {
        const duty = resolveDuty(this.city, item.id);
        if (!duty) continue;
        const { card, line, stops, meters } = duty;
        const rec = readDutyRecord(card.id);
        const names = stops.map(a => this.city.stops[a.stopId].name);
        const ticket = h('article', 'duty-ticket duty-' + card.color);
        ticket.innerHTML = `<header>${badge(line)}<b>${fmtHM(card.time)} · ${WEATHER_LABEL[card.weather]}</b></header>
          <h3>${esc(card.title)}</h3><p>${esc(card.desc)}</p>
          <ol aria-label="挑战站点">${names.map(n => `<li>${esc(n)}</li>`).join('')}</ol>
          <div class="duty-meta"><span>${(meters / 1000).toFixed(1)} km · ${stops.length} 站</span><span>${rec ? `最佳 ${rec.stars}/3 星 · ${rec.score} 分` : '未挑战'}</span></div>`;
        const go = h('button', 'gbtn primary', ico('play') + '<span>接这一班</span>');
        go.dataset.duty = card.id;
        go.setAttribute('aria-label', '开始' + card.title);
        go.onclick = () => {
          this.cb.onUiSound?.('ok'); this._close('menu');
          this.cb.onStart?.({ dutyId: card.id, lineId: line.id, busType: busTypeForLine(line), rev: false,
            difficulty: 'normal', weather: card.weather, timeOfDay: card.time, timeMode: 'fixed' });
        };
        ticket.appendChild(go); grid.appendChild(ticket);
      }
      const note = h('p', 'duty-note', '三站都完成上下客、无扣分碰撞或闯红灯即可过关。总分达到 85、舒适度达到 90，各加一星。');
      panel.append(head, note, grid); scr.appendChild(panel);
      scr.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
      back.focus();
    },

    // ================= 出车准备 =================
    _menuDispatch() {
      const scr = this.layers.menu; if (!scr) return;
      scr.className = 'screen interactive mm mm-disp'; scr.innerHTML = '';
      this._renderHomeMap = null; this._mapViews = {};
      this._stage(.5, .57);
      const lines = displayBusLines(this.lines), cfg = this.cfg;
      // 每条线路的检索串：线路名 + 全部站名
      if (!this._lineSearch) { this._lineSearch = new Map(); for (const l of lines) this._lineSearch.set(l.id, (l.name + ' ' + (l.role || '') + ' ' + this._stopNames(l, false).join(' ')).toLowerCase()); }

      // 手机横屏没有足够空间同时显示线路图和展车，随时可切换到无面板遮挡的车型预览。
      const head = h('div', 'dp-head');
      const back = h('button', 'gbtn ghost', ico('arrowLeft') + '<span>返回</span>');
      const title = h('div', 'dp-title', '<b>出车准备</b><span>DISPATCH</span>');
      const inspect = h('button', 'dp-inspect', ico('camera') + '<span>查看车辆</span>');
      inspect.setAttribute('aria-pressed', 'false');
      head.append(back, title, inspect, this._fsButton()); this._updateFsBtn?.();
      scr.appendChild(head);
      const grid = h('div', 'dp-grid'); scr.appendChild(grid);
      const view = h('div', 'dp-preview');
      const name = h('div', 'dp-preview-name'); name.setAttribute('aria-live', 'polite');
      const changeModel = (n) => {
        const prev = n === 0, b = h('button', 'dp-preview-arrow', ico(prev ? 'arrowLeft' : 'arrowRight'));
        b.setAttribute('aria-label', prev ? '上一种车型' : '下一种车型');
        b.onclick = () => grid.querySelectorAll('.sh-arrow')[n]?.click();
        return b;
      };
      const details = h('div','dp-preview-details');
      const wrapPicker = h('label','dp-wrap-picker','<i></i>涂装');
      const select = h('select','ride-line-select dp-wrap-options');
      select.setAttribute('aria-label','车身涂装');
      const setOption = (id,label) => { const opt=h('option','',label);opt.value=id;select.appendChild(opt); };
      let catalog;
      select.onchange = () => {
        const s = this.settings, T = ALL_TYPES[cfg.busType], key = wrapKey({id:cfg.lineId}, T);
        if (!s.wrapByLine || typeof s.wrapByLine !== 'object') s.wrapByLine = {};
        if (select.value === 'auto') {
          delete s.wrapByLine[key];
          if (T?.heritage) cfg.coachDraw = randomCoach();
        } else s.wrapByLine[key] = select.value;
        saveSettings('wrapByLine'); this.cb.onUiSound?.('tick'); renderSheet(); this._showBus();
      };
      wrapPicker.appendChild(select);details.append(name,wrapPicker);
      view.append(changeModel(0), details, changeModel(1)); scr.appendChild(view);
      let scrollBeforePreview = 0;
      const preview = value => {
        if (value) scrollBeforePreview = scr.scrollTop;
        scr.classList.toggle('is-preview', value);
        inspect.setAttribute('aria-pressed', String(value));
        inspect.querySelector('span').textContent = value ? '返回出车单' : '查看车辆';
        title.innerHTML = value ? '<b>车辆预览</b><span>FLEET</span>' : '<b>出车准备</b><span>DISPATCH</span>';
        this._stage(.5, value ? 1.24 : .57);
        // 预览时整张出车单被隐藏，旋转屏幕后地图需要按恢复的尺寸重新绘制。
        if (!value) {
          scr.scrollTop = scrollBeforePreview;
          if (canvas.clientWidth) this._mapViews.line?.draw({ selectedId: cfg.lineId, showStops: true, fitLineId: cfg.lineId, reverse: !!cfg.rev });
        }
      };
      inspect.onclick = () => preview(!scr.classList.contains('is-preview'));
      back.onclick = () => scr.classList.contains('is-preview') ? preview(false) : this._menuHome();
      scr.onkeydown = e => { if (e.key === 'Escape' && scr.classList.contains('is-preview')) { preview(false); inspect.focus(); } };

      // ---------- 左：线路列表 ----------
      const colL = h('section', 'dp-col dp-lines gpanel');
      const search = h('input', 'dp-search'); search.type = 'search'; search.placeholder = '搜索线路或站名'; search.setAttribute('aria-label', search.placeholder); search.value = this._lineQuery || '';
      const chips = h('div', 'dp-chips'), list = h('div', 'dp-list'), count = h('div', 'dp-count');
      const filters = createLineFilters({ city:this.city,lines, getMeta:l=>this._lineMeta(l), extrasOnly:true, compact:true,
        onFilter:() => { renderList(); list.scrollTop=0; },
      });
      colL.append(search, chips, filters.el, list, count);
      const cats = [['all', '全部', lines.length]];
      for (const t of BUS_TYPE_ORDER) { const n = lines.filter(l => l.type === t).length; if (n) cats.push([t, LINE_TYPE_LABEL[t] || t, n]); }
      const nTro = lines.filter(l => l.trolley).length; if (nTro) cats.push(['trolley', '无轨', nTro]);
      const inCat = (l) => this._lineTab === 'all' || (this._lineTab === 'trolley' ? !!l.trolley : l.type === this._lineTab);
      const renderList = () => {
        chips.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === this._lineTab));
        const q = (this._lineQuery || '').trim().toLowerCase();
        list.innerHTML = ''; let n = 0;
        for (const l of filters.matches()) {
          if (!inCat(l)) continue;
          if (q && !this._lineSearch.get(l.id).includes(q) && !matchesBusAlias(l, q)) continue;
          n++;
          const m = this._lineMeta(l);
          const end = l.loop ? hasBusReverse(l) ? '内环 / 外环' : loopDirection(l) : m.last;
          const row = h('button', 'ln-row' + (l.id === cfg.lineId ? ' sel' : ''), `${badge(l)}<span class="ln-od"><b>${esc(m.first)}</b><i>${l.loop ? hasBusReverse(l) ? '⇅' : loopArrow(l) : '⇄'}</i><b>${esc(end)}</b></span><span class="ln-meta num">${m.stops}站 ${(m.length / 1000).toFixed(1)}km</span>`);
          row.dataset.id = l.id;
          row.title = `${m.first} ${l.loop ? end : '⇄ ' + m.last}`;
          row.setAttribute('aria-pressed', String(l.id === cfg.lineId));
          row.onclick = () => {
            const requested = filters.fleetKey();
            if (cfg.lineId !== l.id) { cfg.lineId = l.id; cfg.coachDraw = null; cfg.rev = false; cfg.busType = requested || busFor(this.settings, l); }
            else if (requested && cfg.busType !== requested) { cfg.busType = requested; cfg.coachDraw = null; }
            this.cb.onUiSound?.('tick');
            // The rows' membership/order/filter did not change. Only the
            // selection flag changed: do not rebuild the entire DOM list.
            for(const el of list.querySelectorAll('.ln-row')){
              const sel=+el.dataset.id===cfg.lineId;
              el.classList.toggle('sel',sel);el.setAttribute('aria-pressed',String(sel));
            }
            renderLine(); renderSheet();
          };
          list.appendChild(row);
        }
        count.textContent = n ? `${n} 条线路` : '';
        if (!n) list.appendChild(h('div', 'dp-empty', '没有匹配线路。发车仍使用已选的 ' + esc(lines.find(l=>l.id===cfg.lineId)?.name) + '，可调整筛选条件。'));
        const cur = list.querySelector('.ln-row.sel'); if (cur && !this._dpScrolled) { this._dpScrolled = true; requestAnimationFrame(() => { list.scrollTop += cur.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - cur.clientHeight) / 2; }); }
      };
      for (const [t, label, n] of cats) {
        const b = h('button', '', `${label}<i class="num">${n}</i>`); b.dataset.t = t;
        b.onclick = () => { this._lineTab = t; renderList(); list.scrollTop = 0; }; chips.appendChild(b);
      }
      search.oninput = () => { this._lineQuery = search.value; renderList(); list.scrollTop = 0; };
      this._dpScrolled = false;

      // ---------- 中：线路信息 + 方向 + 线网图 ----------
      const colM = h('section', 'dp-col dp-mid');
      const info = h('div', 'dp-info'), mapP = h('div', 'dp-map gpanel');
      const canvas = h('canvas', 'dp-map-canvas'); const tools = h('div', 'map-tools');
      const mkTool = (label, fn) => { const b = h('button', 'map-tool', label); b.onclick = fn; tools.appendChild(b); };
      mkTool('+', () => this._mapViews.line?.zoomBy(1.35)); mkTool('−', () => this._mapViews.line?.zoomBy(1 / 1.35)); mkTool('重置', () => this._mapViews.line?.resetView());
      const strip = h('div', 'dp-stops');
      mapP.append(canvas, tools, strip);
      colM.append(info, mapP);
      const updateInterval = l => {
        const el = info.querySelector('[data-interval]');
        if (!el) return;
        const tod = this.settings.timeOfDay;
        // 与电子站牌、出车单一致：按所选方向/时段展示计划间隔，不把基准当作高峰班距。
        el.textContent = lineInService(l, tod) ? String(Math.round(busHeadway(l, tod, 4, cfg.rev) * 4 / 6) / 10) : '—';
      };
      let lineDrawToken=0;
      const drawSelectedMap=(l,rev)=>{
        const token=++lineDrawToken;
        // Render DOM selection first, then coalesce map work. No old click
        // may draw its route after a more recent selection or a closed menu.
        requestAnimationFrame(()=>setTimeout(()=>{
          if(token!==lineDrawToken||!canvas.isConnected)return;
          this._mapViews.line?.draw({selectedId:l.id,showStops:true,fitLineId:l.id,reverse:!!rev});
        },0));
      };
      const renderLine = () => {
        const l = lines.find(x => x.id === cfg.lineId) || lines[0]; if (!l) return;
        const m = this._lineMeta(l), mins = Math.round(m.length / 1000 / 19 * 60);
        info.innerHTML = `<div class="dp-line">${badge(l, 'huge')}<div class="dp-line-t"><b>${esc(l.role || (m.first + ' — ' + m.last))}</b><span><em style="--c:${l.color || '#f5a524'}">${typeTag(l)}</em>${esc(m.first)} ${l.loop ? loopArrow(l, cfg.rev) : '⇄'} ${esc(loopDirection(l, cfg.rev) || m.last)}</span></div></div>
          <div class="dp-stats"><div><b class="num">${m.stops}</b><span>站点</span></div><div><b class="num">${(m.length / 1000).toFixed(1)}</b><span>公里</span></div><div><b class="num" data-interval></b><span>班距 / 分</span></div><div><b class="num">${mins}</b><span>约需 / 分</span></div></div>`;
        updateInterval(l);
        const dir = h('div', 'dp-dir');
        if (!hasBusReverse(l)) dir.appendChild(h('div', 'dp-dir-one', `<i>${loopArrow(l)}</i><span>${loopDirection(l)} · 单向运行</span><b>${esc(m.first)} 发车</b>`));
        else for (const rev of [false, true]) {
          const label = l.loop
            ? `<span>${loopArrow(l, rev)} 环线</span><b>${loopDirection(l, rev)}</b><i>经 ${esc(this._stopNames(l, rev)[1])}</i>`
            : `<span>${rev ? '下行' : '上行'} · 开往</span><b>${esc(this._dirName(l, rev))}</b><i>${esc(rev ? m.last : m.first)} 发车</i>`;
          const b = h('button', 'dp-dir-btn' + (!!cfg.rev === rev ? ' on' : ''), label);
          b.setAttribute('aria-pressed', String(!!cfg.rev === rev));
          b.onclick = () => { cfg.rev = rev; this.cb.onUiSound?.('tick'); renderLine(); renderSheet(); };
          dir.appendChild(b);
        }
        info.appendChild(dir);
        const names = this._stopNames(l, cfg.rev);
        strip.innerHTML = names.map((nm, i) => `<span class="${i === 0 ? 'a' : !l.loop && i === names.length - 1 ? 'z' : ''}"><i>${i + 1}</i>${esc(nm)}</span>`).join('');
        strip.scrollLeft = 0;
        this._showBus();
        if(this._mapViews.line)drawSelectedMap(l,cfg.rev);
      };
      this._renderLineMap = renderLine;

      // ---------- 右：出车单 ----------
      const colR = h('section', 'dp-col dp-sheet gpanel');
      const sheetFoot = h('div', 'sh-foot'), sheetBody = h('div', 'sh-body');
      const outer = colR; outer.append(sheetBody, sheetFoot);
      const renderSheet = () => {
        const colR = sheetBody; const keepTop = colR.scrollTop;
        colR.innerHTML = ''; sheetFoot.innerHTML = '';
        const l = lines.find(x => x.id === cfg.lineId) || lines[0]; if (!l) return;
        const s = this.settings;
        const rec = busTypeForLine(l), fleet = busFleetForLine(l), keys = Object.keys(ALL_TYPES), T = ALL_TYPES[cfg.busType] || ALL_TYPES[rec];
        name.innerHTML = `<b>${esc(T.name || cfg.busType)}</b><span>${T.length} 米 · 核载 ${T.ratedOccupants??T.maxPassengers} 人${T.ratedOccupants?'（含司机）':''} · ${T.doors} 门</span>`;
        // 每次选铛铛车时抽一次颜色，切换方向、查看车辆、正式发车都用同一个结果。
        if (T.heritage && !cfg.coachDraw) cfg.coachDraw = randomCoach();
        const skin = wrapForBus(T, playerBusWrap(s, l, T, cfg.coachDraw));
        const wrapName = skin.name, swatch = skin.color || l.color, trim = skin.accent || '#fff';
        const paintStyle = 'linear-gradient(130deg, '+swatch+' 45%, '+trim+' 45% 64%, '+swatch+' 64%)';
        wrapPicker.querySelector('i').style.background = paintStyle;
        const available = T.heritage ? COACH_WRAPS : BUS_WRAPS;
        if (catalog !== available) {
          catalog = available; select.textContent = ''; setOption('auto', '随线配车');
          for (const w of available) setOption(w.id, (w.kind ? w.kind+' · ' : '') + w.name);
        }
        const autoSkin = wrapForBus(T, playerBusWrap(null, l, T, cfg.coachDraw));
        select.options[0].textContent = (T.heritage?'随机':'随线')+' · '+autoSkin.name;
        select.value = wrapChoice(s, l, T);
        // 选了车型就记住（选回推荐车型时删掉记录）
        const setBus = (k) => {
          cfg.busType = k;
          cfg.coachDraw = null;
          if (!s.busByLine || typeof s.busByLine !== 'object') s.busByLine = {};
          if (k === rec) delete s.busByLine[l.id]; else s.busByLine[l.id] = k;
          saveSettings('busByLine');
          this.cb.onUiSound?.('tick'); renderSheet(); this._showBus();
        };
        // 难度 / 天气 / 时间：改了立刻写进设置并保存，和“设置 → 世界”是同一份数据
        const setS = (k, v) => { s[k] = v; saveSettings(k); this.cb.onSettingsChanged?.(k, v, s); };
        colR.appendChild(h('div', 'sh-k', '车型'));
        const car = h('div', 'sh-bus');
        const prev = h('button', 'sh-arrow', '‹'), next = h('button', 'sh-arrow', '›');
        prev.setAttribute('aria-label', '上一种车型'); next.setAttribute('aria-label', '下一种车型');
        const step = (d) => { const i = keys.indexOf(cfg.busType); setBus(keys[(i + d + keys.length) % keys.length]); };
        prev.onclick = () => step(-1); next.onclick = () => step(1);
        const mixed=l._compactFleet?.has(cfg.busType), low=cfg.busType==='city_electric_6m'&&l.type==='community'&&busRideTypesForLine(l).includes(cfg.busType);
        const mid = h('div', 'sh-bus-mid', `<b>${esc(T.name || cfg.busType)}</b>${cfg.busType === rec ? '<em>本线主力车型</em>' : mixed ? '<em>本线混合配车</em>' : fleet.includes(cfg.busType) ? '<em>本线配车</em>' : low ? '<em>社区低峰车型</em>' : '<em class="alt">非本线配车</em>'}<span>${esc(T.desc || '')}</span>`);
        car.append(prev, mid, next); colR.appendChild(car);
        const paintBtn=h('button','sh-wrap','<i></i><span>涂装 · '+esc(wrapName)+'</span><b>换装 ›</b>');
        paintBtn.querySelector('i').style.background=paintStyle;
        paintBtn.onclick=()=>{this.cb.onUiSound?.('tick');preview(true);};
        colR.appendChild(paintBtn);
        colR.appendChild(h('div', 'sh-spec', `<div><b class="num">${T.length}</b><span>米</span></div><div><b class="num">${T.maxPassengers}</b><span>载客</span></div><div><b class="num">${T.doors}</b><span>车门</span></div><div><b class="num">${T.maxPowerKW || T.maxPower || '—'}</b><span>kW</span></div>`));
        if (cfg.busType !== rec) { const r = h('button', 'sh-link', `换回基础配车：${esc(ALL_TYPES[rec]?.name || rec)}`); r.onclick = () => setBus(rec); colR.appendChild(r); }
        // 修复轮 1：本线车队（AI 公交在这条线上跑的就是这几种车）和运营时间
        if (fleet.length > 1) {
          const row = h('div', 'sh-fleet', '<span>本线车队</span>'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 2px;font-size:12px;opacity:.9';
          for (const k of fleet) { const b = h('button', 'sh-link', esc(ALL_TYPES[k]?.name || k)); b.style.margin = '0'; if (k === cfg.busType) b.style.fontWeight = '700'; b.onclick = () => setBus(k); row.appendChild(b); }
          colR.appendChild(row);
        }
        updateInterval(l);
        const interval = lineInService(l, s.timeOfDay)
          ? `当前计划间隔：现实时间 ${Math.round(busHeadway(l, s.timeOfDay, s.timeScale, cfg.rev))} 秒`
          : '当前非运营时段，可自由试驾';
        colR.appendChild(h('div', 'sh-note sh-service',
          `运营时间 ${esc(serviceText(l))}<br>${esc(formatBusFrequency(l, cfg.rev))} · ${interval}`));
        const compat = busCompatibilityForLine(l, cfg.busType);
        for (const msg of compat.warnings) colR.appendChild(h('div', 'sh-note', msg));

        // 标题和选项包在一个 .sh-row 里：桌面上下排，手机横屏（矮屏）左右排，省出高度（D09）
        const seg = (title, opts, get, set, cls = '') => {
          const row = h('div', 'sh-row' + (cls ? ' r-' + cls : ''));
          row.appendChild(h('div', 'sh-k', title));
          const g = h('div', 'sh-seg ' + cls);
          for (const [v, label] of opts) { const b = h('button', get() === v ? 'on' : '', label); b.setAttribute('aria-pressed', String(get() === v)); b.onclick = () => { set(v); this.cb.onUiSound?.('tick'); renderSheet(); }; g.appendChild(b); }
          row.appendChild(g); colR.appendChild(row); return g;
        };
        if (hasBusReverse(l)) seg('方向', [false, true].map(rev => [rev, `<span>${l.loop ? loopArrow(l, rev) : '开往'} ${esc(this._dirName(l, rev))}</span>`]), () => !!cfg.rev, v => { cfg.rev = v; renderLine(); }, 'dir');
        const origin = seg('发车地点', [['route', '线路起点'], ['depot', '公交场站']], () => cfg.dispatchOrigin, v => { cfg.dispatchOrigin = v; }, 'origin');
        const originNote = h('div', 'sh-desc sh-origin-note', cfg.dispatchOrigin === 'depot'
          ? '从就近可通行场站空驶至起点' : '从始发站停靠位置开始');
        colR.prepend(origin.parentElement, originNote);
        seg('难度', Object.entries(DIFF).map(([k, v]) => [k, v[0]]), () => s.difficulty, v => setS('difficulty', v));
        colR.appendChild(h('div', 'sh-desc', esc(DIFF[s.difficulty]?.[1] || '')));
        // 修复轮 2（U08）：设置里的时刻不在 6 个预设上时（比如滑块拖到 9:30），多给一格“自定义”，否则这一组没有任何一格是选中的
        const tOpts = TIMES.map(([v, t, c]) => [v, `<b>${t}</b><i class="num">${c}</i>`]);
        if (!TIMES.some(t => t[0] === s.timeOfDay)) tOpts.push([s.timeOfDay, `<b>自定义</b><i class="num">${fmtHM(s.timeOfDay)}</i>`]);
        seg('出发时段', tOpts, () => s.timeOfDay, v => setS('timeOfDay', v), 'grid3');
        seg('天气', Object.entries(WEATHER_LABEL).map(([k, v]) => [k, (k === 'auto' ? '' : weatherIcon(k)) + `<span>${v}</span>`]), () => s.weather, v => setS('weather', v), 'wx');
        seg('时间', [['auto', '自动流逝'], ['fixed', '固定时段']], () => s.timeMode, v => setS('timeMode', v));
        colR.appendChild(h('div', 'sh-note sh-sync', '难度、时段、天气、时间与“设置 → 世界”同步，改动立即保存；任意时刻可在设置里用滑块调。'));

        const sum = h('div', 'sh-sum', `${badge(l)}<span><i>${l.loop ? loopArrow(l, cfg.rev) : '开往'} </i><b>${esc(this._dirName(l, cfg.rev))}</b></span>`);
        const go = h('button', 'gbtn primary big', ico('play') + '<span>发车</span>'); go.onclick = () => { this.cb.onUiSound?.('ok'); this._start(true); };
        sheetFoot.append(sum, go); colR.scrollTop = keepTop;
        scrollHint(colR, '⌄');
      };

      grid.append(colL, colM, colR);
      this._renderSheet = renderSheet;
      renderList(); renderLine(); renderSheet();
      requestAnimationFrame(() => {
        if (!this.layers.menu || !canvas.isConnected) return;
        if (this.city) this._mapViews.line = new CityMapView(canvas, this.city);
        renderLine();
      });
    },

    _start(useDispatchOrigin = false) {
      const s = this.settings, c = this.cfg;
      Object.assign(s, { lineId: c.lineId, busType: c.busType });
      saveSettings('start');
      this._close('menu');
      // 局内用的是发车这一刻设置里的值；之后在暂停页改设置，仍按各项自己的规则即时生效
      this.cb.onStart?.({ ...c, dispatchOrigin: useDispatchOrigin ? c.dispatchOrigin : undefined, difficulty: s.difficulty, weather: s.weather, timeMode: s.timeMode, timeOfDay: s.timeOfDay });
    },

    // ================= 设置 =================
    showSettings() {
      if (this.layers.settings) return;
      const origin = document.activeElement;
      const background = [...this.root.children].filter(el => !el.inert);
      for (const el of background) el.inert = true;
      const s = this.settings;
      const scr = this._layer('settings', h('div', 'screen interactive mm mm-set'));
      scr.style.zIndex = 20;
      scr.setAttribute('role', 'dialog');
      scr.setAttribute('aria-modal', 'true');
      scr.setAttribute('aria-label', '设置');
      scr.restoreFocus = () => {
        for (const el of background) el.inert = false;
        if (origin?.isConnected) origin.focus({preventScroll:true});
      };
      const box = h('div', 'set-box gpanel'); scr.appendChild(box);
      const head = h('div', 'set-head', `<b>设置</b><span>SETTINGS</span>`);
      // 关闭时刷新下面的出车单：它和设置页是同一份数据（U03）
      const done = h('button', 'gbtn primary', '<span>完成</span>'); done.onclick = () => { this._close('settings'); if (this.menuIsHome()) {
        this._menuHome();
        this.layers.menu.querySelector('.mm-item:last-child')?.focus({preventScroll:true});
      } else if (this.layers.menu) this._renderSheet?.(); }; head.appendChild(done);
      const tabs = h('div', 'set-tabs'), body = h('div', 'set-body');
      box.append(head, tabs, body);
      const retry = h('button','gbtn','本局已生效，未保存 · 重试');
      retry.type='button'; retry.style.display='none';
      retry.setAttribute('aria-live','polite');
      head.insertBefore(retry,done);
      const persist=k=>{ retry.style.display=saveSettings(k)?.ok===false?'':'none'; };
      retry.onclick=()=>persist('retry');
      let refreshQualityHint=()=>{};
      const changed = (k) => {
        persist(k);
        if (k === 'controlMode') this.applyControlMode();
        if (k === 'showFps' && this.r) this.r.fps.style.display = s.showFps ? '' : 'none';
        this.cb.onSettingsChanged?.(k, s[k], s);
        if(k==='quality')refreshQualityHint();
      };
      const row = (label, ctl, desc) => { const r = h('div', 'set-row'); const l = h('div', 'set-label', `<b>${label}</b>${desc ? `<span>${desc}</span>` : ''}`); const c = h('div', 'set-ctl'); c.append(...[].concat(ctl)); r.append(l, c); body.appendChild(r); return r; };
      const pick = (k, label, opts, desc, num) => {
        const g = h('div', 'set-seg');
        g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
        const paint = () => g.querySelectorAll('button').forEach(b => {
          const on = b.dataset.v === String(s[k]); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
        });
        for (const [v, t] of opts) { const b = h('button', '', t); b.dataset.v = String(v); b.onclick = () => { s[k] = num ? +v : v; paint(); changed(k); if (typeof desc === 'function') dEl.textContent = desc(s[k]); }; g.appendChild(b); }
        const r = row(label, g, typeof desc === 'function' ? desc(s[k]) : desc); const dEl = r.querySelector('.set-label span'); paint(); return r;
      };
      const range = (k, label, min, max, step, fmt = v => v, desc) => {
        const e = h('input'); Object.assign(e, { type: 'range', min, max, step }); e.value = s[k];
        e.setAttribute('aria-label', label);
        const val = h('span', 'set-val num', fmt(s[k]));
        e.oninput = () => { s[k] = +e.value; val.textContent = fmt(s[k]); };
        e.onchange = () => changed(k);
        return row(label, [e, val], desc);
      };
      const toggle = (k, label, desc) => {
        const b = h('button', 'set-toggle' + (s[k] ? ' on' : ''), '<i></i>');
        b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(!!s[k]));
        b.onclick = () => { s[k] = !s[k]; b.classList.toggle('on', !!s[k]); b.setAttribute('aria-pressed', String(!!s[k])); changed(k); };
        row(label, b, desc);
      };
      const pct = v => Math.round(v * 100) + '%', x = v => v + '×';
      const pages = {
        画面: () => {
          pick('quality', '画质档位', ['auto', 'low', 'medium', 'high', 'ultra'].map(k => [k, QUALITY_LABEL[k]]), v => QUALITY_DESC[v] || '');
          pick('shadowQuality', '阴影', [['auto', '跟随档位'], ['off', '关'], ['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '极致']], '实时阴影的分辨率和覆盖范围；关闭后车底改用接触阴影');
          pick('reflections', '反射', [['auto', '跟随档位'], ['off', '关'], ['static', '静态'], ['live', '实时']], '车身漆面、玻璃和雨天路面对天空的反射');
          toggle('clouds', '云层与星空', '关闭后天空只画渐变');
          const resRow=range('resolution','渲染分辨率',0.5,1.5,0.05,pct,'设置画面渲染倍率。');
          refreshQualityHint=()=>{const d=resRow.querySelector('.set-label span'),ctx=this.cb.qualityContext?.();
            if(!d)return;d.dataset.perfQualityHint='';let msg='设置画面渲染倍率。';
            if(ctx?.aa!=null){msg+='本次启动的原生抗锯齿：'+(ctx.aa?'开':'关')+'。';
              if(ctx.aa&&!ctx.wantAA)msg+='按当前设置，下次启动将不使用原生抗锯齿；本次仍开着。可先完成行程，再关闭并重新打开本文件。';
              if(!ctx.aa&&ctx.wantAA)msg+='要启用当前档位的原生抗锯齿，请先完成行程后重新打开（依设备支持）。';}
            d.textContent=msg;};refreshQualityHint();
          // 修复轮 2（U06）：以前这个滑块只改其他车辆的显示距离（200–1200 m），建筑和道路不受影响，名不副实
          range('viewScale', '视距', 0.5, 1.5, 0.05, pct, '在画质档位的基础上整体缩放：建筑细节范围、雾和最远可见距离、其他车辆的显示距离。调低可明显提高帧率');
          toggle('mobileBoost', '移动端渲染加速', '分级绘制周围车辆，降低阴影和调试面板刷新频率。重新打开网页后生效。');
          toggle('dynamicResolution', '动态分辨率', '持续低于34帧（限30帧时为27帧）时，中画质及以上最低80%，低画质最低70%；流畅后恢复，自动画质档除外。');
          pick('fpsLimit','帧率上限',[[0,'不限'],[30,'30'],[40,'40'],[60,'60']],'默认不限。可选30/40/60限制出画节奏，不改变物理步长或画质；长时间游玩可减轻设备负担。',true);
          toggle('showFps', '显示帧率');
          if(this.cb.perfSample){
            const arm=h('button','gbtn perf-sample-arm'),view=h('button','gbtn perf-sample-view','上次结果');
            const gpu=h('button','gbtn perf-sample-gpu','含 GPU 计时');gpu.type='button';gpu.title='每四帧尝试异步采样；不支持的设备仍保存帧间隔。';
            const watch=h('button','gbtn perf-sample-watch');watch.type='button';
            const result=h('pre','perf-sample-result');result.hidden=true;result.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;font-size:.84em;line-height:1.5';
            const refresh=()=>{const x=this.cb.perfSample();gpu.disabled=x.armed;watch.disabled=x.armed&&!x.watching;watch.textContent=x.watching?'取消捕捉':'捕捉卡顿';watch.setAttribute('aria-pressed',String(!!x.watching));arm.disabled=!!x.watching;arm.textContent=x.armed&&!x.watching?'取消采样':'采样 30 秒';arm.setAttribute('aria-pressed',String(x.armed&&!x.watching));result.textContent=x.text;};
            arm.type=view.type='button';arm.onclick=()=>{const x=this.cb.perfSample();this.cb.perfSample(x.armed?'cancel':'arm');refresh();};
            gpu.onclick=()=>{this.cb.perfSample('gpu');refresh();};
            watch.onclick=()=>{this.cb.perfSample(this.cb.perfSample().watching?'cancel':'watch');refresh();};
            const copy=h('button','gbtn perf-sample-copy','复制结果');copy.type='button';copy.hidden=true;
            copy.onclick=async()=>{refresh();let ok=false;
              try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(result.textContent);ok=true;}}catch{}
              if(!ok){const sel=window.getSelection?.();if(sel){const r=document.createRange();r.selectNodeContents(result);sel.removeAllRanges();sel.addRange(r);}try{ok=document.execCommand('copy');}catch{}}
              copy.textContent=ok?'已复制':'请长按结果复制';};
            view.onclick=()=>{refresh();result.hidden=!result.hidden;copy.hidden=result.hidden;copy.textContent='复制结果';view.setAttribute('aria-expanded',String(!result.hidden));};
            refresh();view.setAttribute('aria-expanded','false');
            row('本机帧耗',[arm,gpu,view],'关闭设置后，在游戏中采满 30 秒；暂停不计。无额外画面、只存本机。');
            row('偶发卡顿',watch,'只在游戏中观察，最多 5 分钟。连续两次间隔 ≥0.2 秒或一次 ≥0.5 秒后再记 10 秒。回到“上次结果”查看地点与恢复情况。');body.append(result,copy);
          }
        },
        声音: () => {
          range('volMaster', '主音量', 0, 1, 0.05, pct);
          range('volEngine', '电机 / 牵引', 0, 1, 0.05, pct, '公交电机、地铁 VVVF 逆变器');
          range('volAmbient', '环境', 0, 1, 0.05, pct, '胎噪、风噪、轮轨、空调、雨声及公交转向和倒车警示');
          range('volVoice', '语音', 0, 1, 0.05, pct);
          if (this.cb.onCompactV4Import) {
            const pickBank = h('button', 'gbtn', '导入 WAV 音色库');
            pickBank.type = 'button';
            const files = h('input');
            Object.assign(files, {type:'file',multiple:true,accept:'.wav,audio/wav,audio/x-wav'});
            files.hidden = true;
            files.tabIndex = -1;
            const r = row('6米社区公交音色', [pickBank,files],
              '默认V5完整程序合成，无需任何录音或导入。可选导入自备合法音色库解压后的27个WAV（仅本机本次会话）。');
            const status = h('div', 'set-label');
            status.setAttribute('role','status');
            status.style.cssText='margin:4px 0 10px;color:var(--muted,#a8b9ce);font-size:.85em';
            r.insertAdjacentElement('afterend',status);
            const refresh = () => { status.textContent = this.cb.onCompactV4Status?.() || ''; };
            refresh();
            pickBank.onclick = () => files.click();
            files.onchange = async () => {
              const selected = [...(files.files || [])]; files.value = '';
              if (!selected.length) return;
              if (selected.length !== 27) { status.textContent = '请选择完整的27个WAV；当前音效不变。'; return; }
              pickBank.disabled = true; status.textContent = '正在读取音色…';
              try {
                const receipt = await this.cb.onCompactV4Import(selected);
                if (receipt === false || receipt?.ok === false) throw new Error('未导入');
                status.textContent = '音色库已导入，本次运行生效。';
              } catch {
                status.textContent = '无法导入音色库，请检查27个WAV是否完整；当前音效不变。';
              } finally { pickBank.disabled = false; }
            };
          }

          toggle('voiceAnnounce', '语音报站', '关闭后仍有报站字幕');
          pick('busAnnounceStyle', '公交报站模板', [['standard', '标准'], ['brief', '精简']],
            v => v === 'brief' ? '短句报站，保留站名、主要换乘与关门提示' : '包括站名、换乘与线路方向');
          toggle('driverTurnVoice', '驾驶转弯语音', '仅公交驾驶，关闭语音报站时也会静音；转弯箭头仍保留');
        },
        世界: () => {
          range('trafficDensity', '社会车辆密度', 0, 2, 0.1, x);
          range('maxBuses', '同时在路上的公交', 12, 60, 2, v => v + ' 辆', '公交按时刻表在你周围出现，上限越高越密，也越吃性能');
          range('passengerRate', '客流倍率', 0, 3, 0.1, x);
          pick('eventDay','客流日历',[['auto','跟随日期'],['workday','工作日'],['weekend','周末']],()=>'下次出发生效 · 工作日上下学、周末商圈、高铁到站会带来局部客流和车流高峰');
          pick('weather', '天气', Object.entries(WEATHER_LABEL));
          pick('timeMode', '时间', [['auto', '自动流逝'], ['fixed', '固定时段']]);
          range('timeOfDay', '时刻', 0, 23.5, 0.5, v => `${fmtHM(v)} ${periodName(v)}`, '局中调时改变光照和世界时刻，公交与客流连续运行；下次出发使用新时刻').querySelector('.set-val').style.minWidth = '104px';
          range('timeScale', '时间流速', 1, 60, 1, x, '世界时钟倍率；公交调度与客流最多 4 倍，固定光照下仍继续运行');
          toggle('signalFast', '红绿灯快速模式', '灯色与倒计时同步加速');
          pick('difficulty', '难度', Object.entries(DIFF).map(([k, v]) => [k, v[0]]), v => DIFF[v]?.[1] || '');
        },
        操控: () => {
          // 修复轮 2（D01 / D02）：加“自动”。自动 = 手机和平板用触屏界面，电脑（含触屏笔记本）用键盘界面
          const autoIs = IS_MOBILE ? '触屏' : '键盘';
          pick('controlMode', '控制方式', [['auto', '自动'], ['keyboard', '键盘'], ['touch', '触屏']],
            v => (v === 'auto' ? `按设备判断，当前是${autoIs}界面` : v === 'touch' ? '屏幕上显示方向盘、踏板和按钮；键盘仍然可用' : '不显示屏幕按键；手柄随时可用'));
          pick('pickupMode','打车接驾',[['fast','快速'],['balanced','均衡'],['real','真实']],v=>v==='real'?'只由附近空车接驾':(v==='fast'?'目标 5–15 秒':'目标 10–30 秒')+'，以安全和实际路况为准');
          toggle('showRideSpeed', '乘坐时显示速度', '公交、地铁、电车和打车时显示车速，模拟乘坐公交时同时显示司机风格。驾驶仪表始终保留。');
          toggle('autoHold', '自动手刹', '停稳后自动驻车');
          range('steerSensitivity', '转向灵敏度', 0.3, 2, 0.05, x);
          pick('units', '单位', [['kmh', '公制 km/h · 米'], ['mph', '英制 mph · 英尺']], '公交驾驶速度与里程；地铁仪表、漫游和导航使用公制');
          // 修复轮 3（S33 / U15）：键位自定义。公共功能三个模式一起改；各模式自己的功能单独改。
          const binds = s.keyBinds || (s.keyBinds = {});
          const keysBox = h('div', 'set-binds'); body.appendChild(keysBox);
          const stopCapture = () => this._stopBindCapture();
          const paintKeys = () => {
            stopCapture(); keysBox.innerHTML = '';
            const group = (title, note) => { const g = h('div', 'bind-grp'); g.appendChild(h('h4', '', title + (note ? `<span>${note}</span>` : ''))); const grid = h('div', 'bind-grid'); g.appendChild(grid); keysBox.appendChild(g); return grid; };
            const item = (grid, bindId, label, code, locked) => {
              const it = h('div', 'bind-item'); it.appendChild(h('span', '', label));
              const b = h('button', 'bind-key' + (code ? '' : ' none') + (bindId in binds ? ' changed' : ''), keyLabel(code)); b.dataset.bind = bindId; b.disabled = !!locked;
              b.onclick = () => {
                stopCapture(); keysBox.querySelectorAll('.bind-key.wait').forEach(x => { x.classList.remove('wait'); x.textContent = x.dataset.old; });
                b.dataset.old = b.textContent; b.textContent = '按一个键…'; b.classList.add('wait');
                this._bindCapture = (e) => {
                  e.preventDefault(); e.stopPropagation();
                  if (e.code === 'Escape') { paintKeys(); return; }
                  const r = rebind(binds, bindId, e.code);
                  if (!r.ok) { this.toast(r.reason, 'warn', 2600); paintKeys(); return; }
                  changed('keyBinds'); paintKeys();
                  if (r.displaced.length) this.toast(`${keyLabel(e.code)} 原来的功能现在没有按键：` + r.displaced.map(d => `${MODE_LABEL[d.mode]}的“${actionLabel(d.mode, d.action)}”`).join('、'), 'warn', 5000);
                };
                window.addEventListener('keydown', this._bindCapture, true);
              };
              it.appendChild(b); grid.appendChild(it);
            };
            const g0 = group('公共键位', '三个模式一起改');
            for (const f of SHARED) { const m = Object.keys(f.actions)[0]; item(g0, 'shared:' + f.id, f.label, codeOf(m, f.actions[m], binds), f.locked); }
            for (const m of MODES) { const g = group(MODE_LABEL[m]); for (const [a, label] of MODE_ACTIONS[m]) item(g, m + ':' + a, label, codeOf(m, a, binds)); }
            const foot = h('div', 'bind-foot'); const rb = h('button', 'gbtn', '<span>恢复默认键位</span>');
            rb.disabled = !Object.keys(binds).length;
            rb.onclick = () => { resetBinds(binds); changed('keyBinds'); paintKeys(); this.toast('键位已恢复默认', 'ok', 2000); };
            foot.append(rb, h('span', '', '点一个键位，再按新的键；Esc 取消。W A S D、方向键、Shift、Esc 固定不能改。'));
            keysBox.appendChild(foot);
          };
          const actionLabel = (m, a) => (SHARED.find(f => f.actions[m] === a) || {}).label || (MODE_ACTIONS[m].find(x => x[0] === a) || [])[1] || a;
          paintKeys();
          const help = h('div', 'set-keys');
          help.innerHTML = `<h4>触屏</h4>${this._keyHelpHTML('touch')}<h4>手柄</h4>${this._keyHelpHTML('gamepad')}
            <p>以上是公交驾驶的操作。三个模式里都按 <kbd>${keyOf('bus', 'help', binds)}</kbd> 查看当前模式的全部按键。</p>`;
          body.appendChild(help);
        },
        其他: () => {
          // 修复轮 2（U05）：恢复默认设置。要点两次；地铁配置和每条线路的车型记录一并清掉
          const b = h('button', 'gbtn', '<span>恢复默认设置</span>'); let armT = 0;
          b.onclick = () => {
            if (!b.classList.contains('armed')) {
              b.classList.add('armed'); b.querySelector('span').textContent = '再点一次确认';
              clearTimeout(armT); armT = setTimeout(() => { b.classList.remove('armed'); const sp = b.querySelector('span'); if (sp) sp.textContent = '恢复默认设置'; }, 3500);
              return;
            }
            clearTimeout(armT);
            const keys = resetSettings();
            this.applyControlMode();
            if (this.r?.fps) this.r.fps.style.display = s.showFps ? '' : 'none';
            for (const k of keys) this.cb.onSettingsChanged?.(k, s[k], s);
            if(keys.includes('quality'))refreshQualityHint();
            if (this.cfg && this.lines) { const l = this.lines.find(x => x.id === this.cfg.lineId); if (l) this.cfg.busType = busFor(s, l); }
            this.toast(keys.length ? `已恢复默认设置（${keys.length} 项有变化）` : '当前已经是默认设置', 'ok', 2600);
            show('其他');
          };
          row('恢复默认设置', b, '画面、声音、世界、操控的所有选项，以及地铁驾驶的上次选择、各线路记住的车型和涂装。不影响正在进行的这一趟的线路和车辆');
          const info = h('div', 'set-keys');
          info.innerHTML = `<p>设置保存在本机浏览器里（localStorage），清除浏览器数据会一并清掉。</p>`;
          body.appendChild(info);
        },
      };
      const show = (name) => { this._setTab = name; this._stopBindCapture(); body.innerHTML = ''; tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === name)); pages[name](); body.scrollTop = 0; scrollHint(body); };
      for (const name of Object.keys(pages)) { const b = h('button', '', name); b.dataset.t = name; b.onclick = () => show(name); tabs.appendChild(b); }
      show(pages[this._setTab] ? this._setTab : '画面');
      scr.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) done.click(); }
        if (e.key !== 'Tab') return;
        const buttons = [...scr.querySelectorAll('button:enabled,input:enabled,select:enabled,[tabindex="0"]')]
          .filter(el => el.getClientRects().length);
        const i = buttons.indexOf(document.activeElement);
        if (i < 0 || (e.shiftKey ? i === 0 : i === buttons.length - 1)) {
          e.preventDefault();
          (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
        }
      });
      done.focus({preventScroll:true});
    },
  });
}
