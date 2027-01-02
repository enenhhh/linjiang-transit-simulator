// 游览模式 HUD：左下状态、右上小地图、顶部提示条、底部交互提示、右侧信息面板、行人信号、
// 触屏摇杆/上下文按钮/踏板、按键帮助、暂停菜单
import { Minimap } from '../minimap.js';
import { knownSeconds } from './signal_display.js';
import { esc, clamp } from './util.js';
import { turnIcon, stepText, fmtNavDist, STEP_TEXT } from '../road_nav.js';
import { pauseMenuHTML, setPauseNote, HelpPanel, HintBar } from '../shared_ui.js';   // 暂停菜单 / 帮助面板 / 提示条：三个模式共用（S34）
import './explore.css';
import { BusAnnouncementCaption } from '../bus_announcement_caption.js';

export class ExploreHUD {
  constructor(root, city, opts = {}) {
    this.city = city; this.opts = opts;
    const touch = !!opts.touch;
    const el = document.createElement('div');
    el.className = 'xp-ui' + (touch ? ' touch' : '');
    el.innerHTML = `
      <div class="xp-info">
        <div class="xp-banner" hidden></div>
        <div class="xp-top"></div>
        <div class="xp-cap" hidden><b></b><span></span></div>
        <div class="xp-guide" hidden><i class="xp-guide-arrow"></i><b></b><span></span></div>
      </div>
      <div class="xp-tr">
        <div class="xp-map"><canvas width="196" height="196"></canvas><span class="xp-map-n">N</span></div>
        <div class="xp-tr-btns">
          <button class="xp-btn" data-a="camera" title="切换前视与乘客视角 (C)" aria-pressed="false" hidden>前视</button>
          <button class="xp-btn" data-a="fullscreen" title="全屏">全屏</button>
          <button class="xp-btn" data-a="phone" title="城市通 (M)">城市通</button>
          <button class="xp-btn" data-a="pause" title="暂停 (Esc)">暂停</button>
        </div>
      </div>
      <div class="xp-right"></div>
      <div class="xp-sig" hidden><i class="xp-sig-man"></i><b></b><span></span></div>
      <div class="xp-nav" hidden>
        <div class="xp-nav-main"><i class="xp-nav-ic"></i><div class="xp-nav-dist"><b></b><em></em></div><div class="xp-nav-road"><small></small><strong></strong></div></div>
        <div class="xp-nav-then"></div>
      </div>
      <div class="xp-navbar" hidden><div class="xp-navbar-info"><b></b><span></span></div><button class="xp-navbar-btn" data-a="navOverview">全览</button><button class="xp-navbar-btn stop" data-a="navStop">结束导航</button></div>
      <div class="xp-prompt" hidden></div>
      <div class="xp-toasts"></div>
      <div class="xp-status">
        <div class="xp-mode"><i></i><b></b></div>
        <div class="xp-speed"><b>0</b><span>km/h</span></div>
        <div class="xp-sub"></div>
      </div>
      <div class="xp-drive" hidden>
        <span class="xp-ind l">◀&#xfe0e;</span><b class="xp-gear">P</b><span class="xp-ind r">▶&#xfe0e;</span><em class="xp-hb">(P)</em>
      </div>
      <div class="wheel xp-wheel" aria-label="方向盘"><div class="rim"></div><button class="wheel-horn" aria-label="喇叭"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9h4l6-5v16l-6-5H3zM16 8q4 4 0 8M19 5q7 7 0 14"/></svg></button></div>
      <div class="xp-joy"><i class="knob"></i></div>
      <div class="xp-actions"></div>
      <div class="xp-pedals" hidden><button class="xp-pedal brake">刹车</button><button class="xp-pedal throttle">油门</button></div>
      <div class="xp-help" hidden></div>
      <!-- 暂停菜单：结构和公交 / 地铁一样由 shared_ui.pauseMenuHTML 生成（S34），按钮带 data-a，走下面的事件委托 -->
      <div class="xp-pause" hidden></div>`;
    root.appendChild(el);
    this.el = el;
    this.busAnnouncementCaption = new BusAnnouncementCaption(el);
    const q = (s) => el.querySelector(s);
    this.$ = {
      banner: q('.xp-banner'), top: q('.xp-top'), right: q('.xp-right'), sig: q('.xp-sig'), sigB: q('.xp-sig b'), sigS: q('.xp-sig span'),
      prompt: q('.xp-prompt'), toasts: q('.xp-toasts'), mode: q('.xp-mode b'), modeI: q('.xp-mode i'), speed: q('.xp-speed b'), unit: q('.xp-speed span'),
      sub: q('.xp-sub'), drive: q('.xp-drive'), gear: q('.xp-gear'), indL: q('.xp-ind.l'), indR: q('.xp-ind.r'), hb: q('.xp-hb'),
      joy: q('.xp-joy'), knob: q('.xp-joy .knob'), actions: q('.xp-actions'), pedals: q('.xp-pedals'), help: q('.xp-help'), pause: q('.xp-pause'),
      roadView:q('.xp-tr-btns [data-a=camera]'), map: q('.xp-map canvas'),
      nav: q('.xp-nav'), navIc: q('.xp-nav-ic'), navD: q('.xp-nav-dist b'), navU: q('.xp-nav-dist em'), navS: q('.xp-nav-road small'), navR: q('.xp-nav-road strong'), navThen: q('.xp-nav-then'),
      navbar: q('.xp-navbar'), navbarB: q('.xp-navbar-info b'), navbarS: q('.xp-navbar-info span'),
      guide: q('.xp-guide'), guideA: q('.xp-guide-arrow'), guideB: q('.xp-guide b'), guideS: q('.xp-guide span'), cap: q('.xp-cap'), capB: q('.xp-cap b'), capS: q('.xp-cap span'),
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      // 长按型按钮由 pointerdown/up 发出真实按下和松开；不能再触发合成 click。
      if (b.hasAttribute('data-hold')) return;
      e.preventDefault(); this.opts.onAction?.(b.dataset.a, { source: 'hud', id: b.dataset.id });
    });
    this.$.actions.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-hold]');
      if (!b || this._hold || e.button !== 0) return;
      e.preventDefault();
      this._hold = { id: e.pointerId, button: b };
      b.classList.add('pressed');
      try { b.setPointerCapture(e.pointerId); } catch (_) { /* window 兜底 */ }
      this.opts.onAction?.(b.dataset.a, { source: 'hud', down: true });
    });
    this._release = e => { if (this._hold?.id === e.pointerId) this.releaseHold(); };
    this._blur = () => this.releaseHold();
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(event, this._release, true);
    window.addEventListener('blur', this._blur);
    // 暂停菜单：修复轮 2（U07 样式部分）起和公交 / 地铁同一套标题和按钮样式、选项顺序对齐；修复轮 3（S34）起连结构都由同一个函数生成。
    // 漫游多一个“操作说明”按钮（公交 / 地铁是把说明直接印在暂停页下面）；“返回主菜单”不结算，不做二次确认。
    this.$.pause.innerHTML = pauseMenuHTML({ items: ['resume', 'settings', 'fullscreen', 'help', 'quit'], labels: { resume: '继续游览', quit: '返回主菜单' } });
    // 帮助面板：点一下关闭（触屏版帮助写着“点任意处关闭”，以前其实没有绑定点击）
    this.helpPanel = new HelpPanel(this.$.help, { useHidden: true, onClick: (p) => p.hide() });
    this.bannerBar = new HintBar(this.$.banner, { useHidden: true });
    this.minimap = new Minimap(city);
    this._mapT = 0; this._prompt = ''; this._right = ''; this._top = ''; this._acts = '';
  }
  get touch() { return this.el.classList.contains('touch'); }

  setStatus(o) {
    const $ = this.$;
    if (o.mode !== this._mode) { $.mode.textContent = o.mode; this._mode = o.mode; $.modeI.className = 'ic-' + (o.icon || 'walk'); }
    const speedRow = $.speed.parentElement;
    if (speedRow.hidden !== !!o.hideSpeed) speedRow.hidden = !!o.hideSpeed;
    const unit = o.liftFloor!=null?'F':'km/h';
    if($.unit.textContent!==unit) $.unit.textContent=unit;
    const sp = String(o.liftFloor ?? Math.round(o.speed || 0)); if ($.speed.textContent !== sp) $.speed.textContent = sp;
    const sub = o.sub || ''; if (sub !== this._sub) { $.sub.innerHTML = sub; this._sub = sub; }
  }
  /** 交互提示：[{key:'E', text:'上车'}]；key 为触屏时不显示 */
  setPrompt(list) {
    const html = (list || []).map(p => `<span class="xp-pr${p.dim ? ' dim' : ''}">${p.key ? `<kbd>${esc(p.key)}</kbd>` : ''}${esc(p.text)}</span>`).join('');
    if (html === this._prompt) return;
    this._prompt = html; this.$.prompt.innerHTML = html; this.$.prompt.hidden = !html;
  }
  releaseHold() {
    if (!this._hold) return;
    const { button, id } = this._hold;
    this._hold = null;
    button.classList.remove('pressed');
    if (button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
    this.opts.onAction?.(button.dataset.a, { source: 'hud', down: false });
  }
  /** 触屏上下文按钮：[{id, label, primary, hold}] */
  setActions(list) {
    const html = (list || []).map(a => `<button class="xp-btn act${a.primary ? ' primary' : ''}" data-a="${esc(a.id)}"${a.hold ? ' data-hold' : ''}>${esc(a.label)}</button>`).join('');
    if (html === this._acts) return;
    // HUD 会随座位、闸机、车门更新，替换长按中的按钮前必须释放。
    this.releaseHold();
    this._acts = html; this.$.actions.innerHTML = html;
  }
  setRight(html) {
    if (html === this._right) return;
    this._right = html; this.$.right.innerHTML = html; this.$.right.hidden = !html;
    this.el.classList.toggle('has-right', !!html);   // 右侧有面板时，触屏的操作按钮让开它（D11）
  }
  setTop(html) { if (html === this._top) return; this._top = html; this.$.top.innerHTML = html; this.$.top.hidden = !html; }
  setSignal(s) {
    const $ = this.$;
    if (!s) { if(!$.sig.hidden)$.sig.hidden=true; return; }
    if($.sig.hidden)$.sig.hidden=false;
    $.sig.classList.toggle('walk', !!s.walk);
    const label = s.walk ? '可以通行' : '请等待', seconds = knownSeconds(s);
    const remain = seconds == null ? '' : Math.max(0, Math.ceil(seconds)) + 's';
    if($.sigB.textContent!==label)$.sigB.textContent=label;
    if($.sigS.textContent!==remain)$.sigS.textContent=remain;
  }
  setDrive(d) {
    const $ = this.$;
    this.el.classList.toggle('is-driving', !!d);
    if (!d) { if(!$.drive.hidden)$.drive.hidden=true;if(!$.pedals.hidden)$.pedals.hidden=true;return; }
    if($.drive.hidden)$.drive.hidden=false;
    const hidden=!this.touch;if($.pedals.hidden!==hidden)$.pedals.hidden=hidden;
    const gear=String(d.gear??'');if($.gear.textContent!==gear)$.gear.textContent=gear;
    const blink = Math.floor(performance.now() / 380) % 2 === 0;
    $.indL.classList.toggle('on', blink && (d.ind === 'left' || d.ind === 'hazard'));
    $.indR.classList.toggle('on', blink && (d.ind === 'right' || d.ind === 'hazard'));
    const brake=d.handbrake?'visible':'hidden';if($.hb.style.visibility!==brake)$.hb.style.visibility=brake;
  }
  setJoyLabel() {}
  /** 广播字幕（中文 + 英文）；空串隐藏 */
  setCaption(zh, en) {
    const $ = this.$; if (!zh) { $.cap.hidden = true; this._capKey = ''; return; }
    const k = zh + '|' + (en || ''); if (k === this._capKey) return; this._capKey = k;
    $.capB.textContent = zh; $.capS.textContent = en || ''; $.cap.hidden = false;
  }
  /** 导航指引：{text, ang(世界航向), yaw(相机航向), dist, warn, hot} 或 null */
  setGuide(g) {
    const $ = this.$;
    if (!g) { if (!$.guide.hidden) $.guide.hidden = true; this._gKey = ''; return; }
    if($.guide.hidden)$.guide.hidden=false;
    const k = g.text + (g.dist != null ? Math.round(g.dist / 5) : '') + (g.warn ? 'w' : '') + (g.hot ? 'h' : '');
    if (k !== this._gKey) { this._gKey = k; $.guideB.textContent = g.text; $.guideS.textContent = g.dist != null ? (g.dist < 1000 ? Math.round(g.dist) + ' m' : (g.dist / 1000).toFixed(1) + ' km') : ''; $.guide.classList.toggle('warn', !!g.warn); $.guide.classList.toggle('hot', !!g.hot); }
    const visibility=g.ang==null?'hidden':'visible';
    if($.guideA.style.visibility!==visibility)$.guideA.style.visibility=visibility;
    if(g.ang!=null){
      const rel=Math.atan2(Math.sin(g.ang-g.yaw),Math.cos(g.ang-g.yaw)),transform=`rotate(${(-rel*180/Math.PI).toFixed(1)}deg)`;
      if($.guideA.style.transform!==transform)$.guideA.style.transform=transform;
    }
  }
  /** 道路导航横幅（开车 / 骑车 / 步行）：n = RoadGuide.update() 的结果 + {mode, clock, lost}；null 隐藏 */
  setNav(n) {
    const $ = this.$;
    if (!n) { if (!$.nav.hidden) { $.nav.hidden = true; $.navbar.hidden = true; this.el.classList.remove('has-nav'); } this._navKey = ''; return; }
    if ($.nav.hidden) { $.nav.hidden = false; $.navbar.hidden = false; this.el.classList.add('has-nav'); }
    const st = n.next, [dv, du] = fmtNavDist(n.dist);
    const key = (n.lost ? 'L' : '') + st.type + '|' + st.road + '|' + dv + du + '|' + (n.after ? n.after.type : '') + '|' + Math.round(n.remain / 50) + '|' + (n.clock || '');
    if (key === this._navKey) return; this._navKey = key;
    $.nav.classList.toggle('lost', !!n.lost); $.nav.classList.toggle('arrive', st.type === 'arrive');
    if (this._navIc !== st.type) { this._navIc = st.type; $.navIc.innerHTML = turnIcon(st.type); }
    $.navD.textContent = n.lost ? '…' : dv; $.navU.textContent = n.lost ? '' : du;
    $.navS.textContent = n.lost ? '已偏离路线' : st.type === 'arrive' ? '前方到达' : (st.borrowRight?'右转 · 可借道':STEP_TEXT[st.type] || '直行') + (st.road ? ' 进入' : '');
    $.navR.textContent = n.lost ? '正在重新规划…' : st.road || (st.type === 'arrive' ? '目的地' : '');
    const af = n.after;
    $.navThen.textContent = !n.lost && af && af.s - st.s < 260 && st.type !== 'arrive' ? '随后 ' + stepText(af) : '';
    const [rv, ru] = fmtNavDist(n.remain), min = Math.max(1, Math.round(n.eta / 60));
    $.navbarB.innerHTML = `${rv}<i>${ru}</i> · ${min}<i>分钟</i>`;
    $.navbarS.textContent = (n.clock ? '预计 ' + n.clock + ' 到达' : '') + (n.destName ? ' · ' + n.destName : '');
  }
  banner(text, dur = 3.5) { this.bannerBar.show(text, dur * 1000); }
  setBusAnnouncement(text, meta) { this.busAnnouncementCaption.set(text, meta); }
  toast(text, kind = '') {
    const t = document.createElement('div'); t.className = 'xp-toast ' + kind; t.textContent = text;
    this.$.toasts.appendChild(t);
    while (this.$.toasts.children.length > 3) this.$.toasts.firstChild.remove();
    setTimeout(() => t.remove(), 2600);
  }
  /** html 为 null 关闭 */
  showHelp(html) { if (html == null) this.helpPanel.hide(); else this.helpPanel.show(html); }
  get helpOpen() { return this.helpPanel.open; }
  /** note：暂停页标题下面的一条提示（比如“页面被放大了”），不传则清掉 */
  showPause(v, note = '') {
    const p = this.$.pause; p.hidden = !v;
    setPauseNote(p, v && note ? note : '');
  }
  get paused() { return !this.$.pause.hidden; }

  /** 小地图：opt {x,z,h,speed, car, docks, ents, stops, wait} */
  drawMap(dt, opt) {
    this._mapT -= dt; if (this._mapT > 0) return; this._mapT = 0.2;
    const c = this.$.map, ctx = c.getContext('2d'), w = c.width, h = c.height;
    const P = { x: opt.x, z: opt.z, h: opt.h, speed: opt.speed || 0 };
    this.minimap.draw(ctx, w, h, false, { player: P, stops: opt.stops || [], ai: opt.ai, metro: opt.metro ? true : undefined, route: opt.route, color: opt.routeColor });
    const range = 260 + Math.min(1, Math.abs(P.speed) / 20) * 200, scale = Math.min(w, h) / 2 / range;
    const sr = Math.sin(P.h), cr = Math.cos(P.h);
    const T = (x, z) => { const dx = x - P.x, dz = z - P.z; return [w / 2 + (-dx * cr + dz * sr) * scale, h / 2 - (dx * sr + dz * cr) * scale]; };
    for (const d of opt.docks || []) { const q = T(d.x, d.z); ctx.fillStyle = d.n > 0 ? '#ffc400' : '#7a6a30'; ctx.fillRect(q[0] - 2.5, q[1] - 2.5, 5, 5); }
    // 地铁线与出入口“M”由 Minimap（opt.metro）绘制
    if (opt.car) {
      let q = T(opt.car.x, opt.car.z);
      const out = q[0] < 8 || q[0] > w - 8 || q[1] < 8 || q[1] > h - 8;
      q = [clamp(q[0], 8, w - 8), clamp(q[1], 8, h - 8)];
      ctx.fillStyle = out ? '#80deea' : '#00e5ff'; ctx.strokeStyle = '#002'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(q[0] - 6, q[1] - 4, 12, 8, 2) : ctx.rect(q[0] - 6, q[1] - 4, 12, 8); ctx.fill(); ctx.stroke();
    }
    if (opt.wait) { const q = T(opt.wait.x, opt.wait.z); ctx.strokeStyle = '#ff9100'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, 7); ctx.stroke(); }
    if (opt.bus) { const q = T(opt.bus.x, opt.bus.z); ctx.fillStyle = opt.bus.color || '#26c6da'; ctx.fillRect(q[0] - 4, q[1] - 4, 8, 8); ctx.strokeStyle = '#000'; ctx.strokeRect(q[0] - 4, q[1] - 4, 8, 8); }
  }
  dispose() {
    this.releaseHold();
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) window.removeEventListener(event, this._release, true);
    window.removeEventListener('blur', this._blur);
    this.helpPanel.dispose(); this.bannerBar.dispose(); this.el.remove();
  }
}
