// 地铁驾驶 HUD：线路/时刻信息、报警栏、出车检查清单、站停信息、大 DMI 面板、主控手柄指示、推荐速度曲线、
// 报站字幕、扣分飘字、帮助、黑屏淡入淡出、触屏操作区、成绩总结页。
import './drive.css';
import { drawDMI, drawCurve, fmtClock } from './drive_dmi.js';
import { KEYMAP, driveKey } from './drive_input.js';
import { NOTCH_MIN, NOTCH_MAX, notchLabel, MODE_LABEL } from './drive_core.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtDev = (s) => (Math.abs(s) < 1 ? '正点' : s > 0 ? `晚点 ${Math.round(s)} s` : `早点 ${Math.round(-s)} s`);
const clk = (simT, base) => fmtClock(base + simT / 3600);

export class DriveHUD {
  /** opts: {root, touch, onAction(name, payload), sessionClockBase} */
  constructor(o) {
    this.o = o; this.onAction = o.onAction;
    const R = this.root = h('div', 'md-hud'); o.root.appendChild(R);
    this.info = h('div', 'md-panel md-info'); R.appendChild(this.info);
    this.alarm = h('div', 'md-alarm'); R.appendChild(this.alarm);
    const tb = this.topBtns = h('div', 'md-top interactive'); R.appendChild(tb);
    const btn = (label, a, title) => { const b = h('button', 'md-btn', label); b.title = title || ''; b.onclick = (e) => { e.stopPropagation(); this.onAction(a, { down: true, source: 'ui' }); b.blur(); }; tb.appendChild(b); return b; };
    this.bCam = btn('视角', 'camera', '切换视角'); btn('DMI', 'dmi', '大 DMI 面板');
    if (!o.touch) btn('曲线', 'curve', '推荐速度曲线');   // 触屏界面不显示曲线面板，这个按钮也就不放（D12）
    btn('帮助', 'help', o.touch ? '操作说明' : '按键帮助'); btn('暂停', 'pause', '暂停（Esc）');
    // 提示里的按键名：键盘界面写键位，触屏界面写屏幕上那个按钮的名字（以前触屏上也写 Q / E / Z）
    this.K = (key, tbtn) => `<kbd>${esc(o.touch ? (tbtn || key) : driveKey(key))}</kbd>`;
    this.fps = h('div', 'md-fps num'); R.appendChild(this.fps);
    const col = h('div', 'md-leftcol'); R.appendChild(col);
    this.check = h('div', 'md-panel md-check'); col.appendChild(this.check);
    this.station = h('div', 'md-panel md-station'); col.appendChild(this.station);
    this.prompt = h('div', 'md-panel md-prompt interactive'); R.appendChild(this.prompt);
    this.dmiWrap = h('div', 'md-dmi'); this.dmiCan = h('canvas'); this.dmiWrap.appendChild(this.dmiCan); R.appendChild(this.dmiWrap);
    this.curveWrap = h('div', 'md-curve'); this.curveCan = h('canvas'); this.curveWrap.appendChild(this.curveCan); R.appendChild(this.curveWrap);
    this.lever = h('div', 'md-panel md-lever'); R.appendChild(this.lever); this._buildLever();
    this.sub = h('div', 'md-sub'); R.appendChild(this.sub);
    this.floats = h('div', 'md-floats'); R.appendChild(this.floats);
    this.toasts = h('div', 'md-toasts'); R.appendChild(this.toasts);
    this.fade = h('div', 'md-fade'); R.appendChild(this.fade);
    this.help = h('div', 'md-panel md-help interactive'); R.appendChild(this.help); this._buildHelp();
    if (o.touch) this._buildTouch();
    this.showDMI = o.showDMI ?? true; this.showCurve = !!o.showCurve; this._dmiT = 0; this._curveT = 0; this._domT = 0; this._key = {};
    this._applyVis();
  }
  _applyVis() { this.dmiWrap.style.display = this.showDMI ? '' : 'none'; this.curveWrap.style.display = this.showCurve ? '' : 'none'; }
  toggleDMI() { this.showDMI = !this.showDMI; this._applyVis(); return this.showDMI; }
  toggleCurve() { this.showCurve = !this.showCurve; this._applyVis(); return this.showCurve; }
  toggleHelp(on) { const v = on ?? !this.help.classList.contains('on'); if (v) this._buildHelp(); this.help.classList.toggle('on', v); return v; }
  setHidden(hide) { this.root.style.display = hide ? 'none' : ''; }

  _buildLever() {
    const L = this.lever; L.innerHTML = '';
    L.appendChild(h('div', 'md-lever-t', '主控手柄'));
    const sc = this.leverScale = h('div', 'md-lever-scale');
    for (let n = NOTCH_MAX; n >= NOTCH_MIN; n--) { const r = h('div', 'md-notch' + (n > 0 ? ' p' : n < 0 ? ' b' : ' z'), notchLabel(n)); r.dataset.n = n; sc.appendChild(r); }
    L.appendChild(sc);
    this.leverEB = h('div', 'md-eb', '紧急'); L.appendChild(this.leverEB);
    this.leverRev = h('div', 'md-rev'); L.appendChild(this.leverRev);
  }
  _buildHelp() {
    if (this.o.touch) {
      // 修复轮 2（D04）：触屏界面给触屏的说明（以前这里只有键盘键位表）
      const rows = [['左侧滑杆', '主控手柄：往上推牵引，往下拉制动，中间白线是零位（惰行）'], ['牵引 ▲ / 制动 ▼ / 惰行 0', '一级一级加减，或直接回零位'],
        ['开左门 / 开右门', '停准（误差 ±0.5 m）后门使能，按站台所在一侧开门'], ['关门', '上下客完毕后关门'], ['确认', '确认驾驶模式；紧急制动停车后缓解'], ['警惕', 'CM 模式下 30 秒没有操作会报警，点一下复位'],
        ['风笛', '按住鸣笛'], ['ATO 发车', 'ATO 模式下门关好后发车'], ['更多', '方向手柄、驾驶模式预选、手动报站、终点站换端'], ['紧急停车', '拍下紧急制动；再点一次复位'],
        ['右上角', '视角（司机室 / 站台 / 车外 / 自由）、大 DMI 面板、帮助、暂停'], ['拖动画面', '转头环视']];
      this.help.innerHTML = `<div class="md-help-h"><b>地铁驾驶 · 操作说明</b><button class="md-btn" data-x>关闭</button></div>
      <div class="md-help-grid md-help-2col">${rows.map(([k, t]) => `<div><kbd>${esc(k)}</kbd></div><div>${esc(t)}</div>`).join('')}</div>
      <div class="md-help-note">出车：点“方向”把手柄置“向前” → “确认”确认模式 → ATP 自检 → 开门上客 → 关门 → 门关好后推牵引（CM）或点“ATO 发车”。<br>
      进站：按 DMI 目标距离和停车窗对标。过标 5 m 以内可把方向手柄置“向后”低速退行，超过则本站跳停。<br>
      终点：开门清客 → 关门 → “换端”折返，或点“结束运行”看成绩。紧急制动后：停车 → 复位“紧急停车” → 手柄拉到 B7 → 点“确认”缓解。</div>`;
      this.help.querySelector('[data-x]').onclick = () => this.toggleHelp(false);
      return;
    }
    const key = k => esc(driveKey(k));
    this.help.innerHTML = `<div class="md-help-h"><b>地铁驾驶 · 操作说明</b><button class="md-btn" data-x>关闭</button></div>
      <div class="md-help-grid">${KEYMAP.map(([k, t]) => `<div><kbd>${key(k)}</kbd></div><div>${esc(t)}</div>`).join('')}</div>
      <div class="md-help-note">出车：方向手柄置“向前”（${key('R')}）→ 确认模式（${key('F')}）→ ATP 自检 → 开门上客（${key('Q / E')}）→ 关门（${key('Z')}）→ 门关好灯亮后推牵引（CM）或按 ATO 发车（ATO）。<br>
      进站：按 DMI 目标距离和停车窗对标，停车误差 ±0.5 m 内门使能。过标 ≤5 m 可方向手柄置“向后”低速退行，超过则本站跳停。<br>
      终点：开门清客 → 关门 → ${key('T')} 换端折返，或点“结束运行”查看成绩。紧急制动后：停车 → 复位紧急按钮（Space）→ 手柄置 B7 → ${key('F')} 缓解。</div>`;
    this.help.querySelector('[data-x]').onclick = () => this.toggleHelp(false);
  }
  _buildTouch() {
    const T = this.touch = h('div', 'md-touch interactive'); this.root.appendChild(T);
    // 主控手柄滑杆
    const sl = h('div', 'md-tslider interactive'); const knob = h('div', 'md-tknob'); sl.appendChild(knob); this.root.appendChild(sl); this.tKnob = knob; this.tSlider = sl;
    const toNotch = (y) => { const r = sl.getBoundingClientRect(), f = Math.max(0, Math.min(1, (y - r.top) / Math.max(1, r.height))); return Math.round(NOTCH_MAX - f * (NOTCH_MAX - NOTCH_MIN)); };
    // 触屏拖动：同时挂 touch 与 pointer 事件（部分手机浏览器对 pointer capture 支持不稳），按 id 去重
    let act = null;
    const down = (id, y, e) => { act = id; this.onAction('setNotch', { n: toNotch(y), down: true }); if (e.cancelable) e.preventDefault(); e.stopPropagation(); };
    const move = (id, y, e) => { if (act === id) { this.onAction('setNotch', { n: toNotch(y), down: true }); if (e.cancelable) e.preventDefault(); } };
    const up = (id) => { if (act === id) act = null; };
    sl.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; down('t' + t.identifier, t.clientY, e); }, { passive: false });
    sl.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) move('t' + t.identifier, t.clientY, e); }, { passive: false });
    sl.addEventListener('touchend', (e) => { for (const t of e.changedTouches) up('t' + t.identifier); });
    sl.addEventListener('touchcancel', (e) => { for (const t of e.changedTouches) up('t' + t.identifier); });
    sl.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; try { sl.setPointerCapture(e.pointerId); } catch (_) {} down('p' + e.pointerId, e.clientY, e); });
    sl.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') move('p' + e.pointerId, e.clientY, e); });
    sl.addEventListener('pointerup', (e) => up('p' + e.pointerId));
    // 加级 / 减级按钮（拖不动时的保底操作）
    const st = h('div', 'md-tstep interactive'); this.root.appendChild(st); this.tStep = st;
    const mkStep = (label, a) => { const b = h('button', 'md-tbtn', label); b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.onAction(a, { down: true, source: 'touch' }); }); st.appendChild(b); };
    mkStep('牵引 ▲', 'notchUp'); mkStep('制动 ▼', 'notchDown'); mkStep('惰行 0', 'notch0');
    // 修复轮 2（D12）：以前 12 个按钮排成 4×3，把 DMI 的右半边盖住了。现在常用的 7 个 + “更多”排两行；
    // 出车和折返时才用的 4 个（方向 / 模式 / 报站 / 换端）收在“更多”里，出车检查没做完时自动展开。“视角”顶栏已有，不再重复。
    const col = h('div', 'md-tcol'); T.appendChild(col);
    const more = h('div', 'md-tgrid md-tmore'); col.appendChild(more);
    const grid = h('div', 'md-tgrid'); col.appendChild(grid);
    const B = (to, label, a, cls = '', hold = false) => {
      const b = h('button', 'md-tbtn ' + cls, label);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.onAction(a, { down: true, source: 'touch' }); });
      if (hold) { const up = () => this.onAction(a, { down: false, source: 'touch' }); b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up); }
      to.appendChild(b); return b;
    };
    B(more, '方向', 'reverser'); B(more, '模式', 'mode', 'y'); B(more, '报站', 'announce'); B(more, '换端', 'turnback');
    B(grid, '开左门', 'doorL', 'g'); B(grid, '开右门', 'doorR', 'g'); B(grid, '关门', 'doorClose', 'r'); B(grid, 'ATO 发车', 'atoStart', 'bl');
    B(grid, '确认', 'ack', 'c'); B(grid, '警惕', 'vigilance'); B(grid, '风笛', 'horn', '', true);
    const mb = this.tMore = h('button', 'md-tbtn md-tmore-btn', '更多');
    mb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.setMore(!this.root.classList.contains('tmore')); });
    grid.appendChild(mb);
    const eb = h('button', 'md-tbtn md-teb', '紧急<br>停车'); eb.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onAction('eb', { down: true, source: 'touch' }); }); T.appendChild(eb);
  }
  /** 展开 / 收起触屏的“更多”按钮行 */
  setMore(on) {
    this.root.classList.toggle('tmore', !!on);
    if (this.tMore) { this.tMore.textContent = on ? '收起' : '更多'; this.tMore.classList.toggle('on', !!on); }
  }

  toast(msg, kind = 'info', ms = 2600) {
    const t = h('div', 'md-toast ' + kind, esc(msg)); this.toasts.appendChild(t);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, ms);
  }
  scoreFloat(text, pts) {
    const f = h('div', 'md-float ' + (pts < 0 ? 'neg' : pts > 0 ? 'pos' : 'zero'), `${esc(text)}${pts ? ` ${pts > 0 ? '+' : ''}${pts}` : ''}`);
    this.floats.appendChild(f); while (this.floats.children.length > 5) this.floats.firstChild.remove(); setTimeout(() => f.remove(), 2600);
  }
  subtitle(text) { this.sub.textContent = text || ''; this.sub.style.display = text ? '' : 'none'; }
  fadeTo(on, ms = 900) { this.fade.style.transition = `opacity ${ms}ms`; this.fade.style.opacity = on ? '1' : '0'; }

  /** 每帧：S = DriveSession，G = 模式对象（相机名等），dt */
  // 元素尺寸缓存（ResizeObserver 更新）：避免每次重绘前 getBoundingClientRect 强制同步排版（innerHTML 刚改过时代价很高）
  _rect(k, el) {
    const c = this._rc || (this._rc = {});
    if (!c[k]) {
      c[k] = { r: el.getBoundingClientRect() };   // 首次同步读取一次，之后由 ResizeObserver 异步更新
      if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver((es) => { for (const e of es) { const r = e.target.getBoundingClientRect ? e.contentRect : null; if (r) c[k].r = { width: r.width, height: r.height }; } }); ro.observe(el); (this._ros || (this._ros = [])).push(ro); }
    }
    return c[k].r;
  }
  _html(el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } }
  update(dt, S, G) {
    const D = S.dmi; if (!D) return;
    const now = performance.now() / 1000;
    this._dmiT -= dt; this._curveT -= dt; this._domT -= dt;
    if (this.showDMI && this._dmiT <= 0) {
      this._dmiT = 1 / 12;
      const c = this.dmiCan, r = this._rect('dmi', this.dmiWrap), dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(300, Math.round(r.width * dpr)), H = Math.round(W / 1.5);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      drawDMI(c.getContext('2d'), 0, 0, W, H, D, { assist: S.cfg.assist, time: now });
    }
    if (this.showCurve && this._curveT <= 0) {
      this._curveT = 0.25;
      const c = this.curveCan, r = this._rect('curve', this.curveWrap), dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(200, Math.round(r.width * dpr)), H = Math.max(80, Math.round(r.height * dpr));
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); drawCurve(g, W / dpr, H / dpr, S.curve(1500, 90), D); g.setTransform(1, 0, 0, 1, 0, 0);
    }
    // 主控手柄指示（每帧便宜）
    if (this._key.notch !== D.notch) { this._key.notch = D.notch; for (const r of this.leverScale.children) r.classList.toggle('on', +r.dataset.n === D.notch); if (this.tKnob) this.tKnob.style.top = `${(NOTCH_MAX - D.notch) / (NOTCH_MAX - NOTCH_MIN) * 100}%`; }
    this.leverEB.classList.toggle('on', !!D.ebLatched);
    if (this._domT > 0) return;
    this._domT = 0.1;
    // ---- 信息栏 ----
    const st = D.stop, row = st && st.row;
    const nextTxt = D.nextStation ? `${esc(D.nextStation)}${st && st.kind === 'approach' ? ` <span class="num">${Math.max(0, Math.round(st.D))}</span> m` : ''}` : '—';
    const plan = row ? (st.kind === 'dwell' ? (row.planDep != null ? `计划发车 ${clk(row.planDep - S.ops.time, D.clock)}` : '终点站') : row.planArr != null ? `计划到达 ${clk(row.planArr - S.ops.time, D.clock)}` : '') : '';
    this._html(this.info, `<div class="md-line"><i style="--c:${D.color}">${D.line}</i><div><b>${esc(S.line.name)} · 开往 ${esc(D.dest || '')}</b><span>车次 ${esc(D.trainNo)} · ${esc(MODE_LABEL[D.mode] || D.mode)}</span></div><div class="md-clock num">${fmtClock(D.clock)}</div></div>
      <div class="md-next"><span>${st && st.kind === 'dwell' ? '本站' : '下一站'}</span><b>${st && st.kind === 'dwell' ? esc(st.name) : nextTxt}</b></div>
      <div class="md-plan"><span>${plan}</span><span class="${Math.abs(D.dev) <= 30 ? 'ok' : 'bad'}">${fmtDev(D.dev)}</span></div>`);
    // ---- 报警栏 ----
    const m = (D.msgs || []).find(x => x.level !== 'info') || null;
    const mk = m ? m.level + m.text : '';
    if (mk !== this._key.alarm) { this._key.alarm = mk; this.alarm.className = 'md-alarm' + (m ? ' on ' + m.level : ''); this.alarm.textContent = m ? m.text : ''; }
    const info = (D.msgs || []).find(x => x.level === 'info');
    // ---- 出车检查 ----
    const K = this.K;
    // 触屏：出车检查没做完时自动展开“更多”（方向、模式在里面），做完自动收起；之后由玩家自己开合
    if (this.touch && !!S.prep.done !== this._key.prepDone) { this._key.prepDone = !!S.prep.done; this.setMore(!S.prep.done); }
    if (!S.prep.done) {
      const P = S.prep;
      const it = (ok, txt, cur) => `<li class="${ok ? 'ok' : cur ? 'cur' : ''}"><i></i><span>${txt}</span></li>`;
      this.check.style.display = '';
      this._html(this.check, `<b>${P.turnback ? '换端后出车检查' : '出车前检查'}</b><ul>
        ${it(P.rev, '方向手柄置“向前”' + K('R', '方向'), !P.rev)}
        ${it(P.mode, `确认驾驶模式：<b>${esc(D.preMode)}</b>（${K('M', '模式')} 选择，${K('F', '确认')} 确认）`, P.rev && !P.mode)}
        ${it(P.atp >= 1, `ATP 自检 ${P.atp > 0 && P.atp < 1 ? Math.round(P.atp * 100) + '%' : P.atp >= 1 ? '完成' : ''}`, P.mode && P.atp < 1)}
        ${it(P.info >= 1, `接收发车信息：${row && row.planDep != null ? '发车 ' + clk(row.planDep - S.ops.time, D.clock) : ''} 终点 ${esc(D.dest || '')}`, P.atp >= 1 && P.info < 1)}
      </ul>`);
    } else this.check.style.display = 'none';
    // ---- 站停 / 进站 ----
    let shtml = '';
    const sideTxt = (s) => (s === 'left' ? '左侧' : '右侧');
    if (st && st.kind === 'dwell') {
      const t = S.train, doorsOpen = !t.doors.closedLocked;
      const dep = st.depIn != null ? (st.depIn > 0 ? `发车倒计时 <b class="num">${Math.ceil(st.depIn)}</b> s` : `<span class="bad">已过计划发车 ${Math.ceil(-st.depIn)} s</span>`) : '终点站';
      const flow = doorsOpen ? `下车 <b class="num">${st.alight}</b> · 上车 <b class="num">${st.board}</b>` : `站台候车 <b class="num">${st.waiting}</b> 人`;
      let hint = '';
      if (S.prep.done) {
        if (!doorsOpen && S.openedAt !== S.openKey() && !st.terminal) hint = `开<b>${sideTxt(st.doorSide)}</b>车门 ${st.doorSide === 'left' ? K('Q', '开左门') : K('E', '开右门')}`;
        else if (doorsOpen && t.doors.buzzer) hint = '关门提示中…';
        else if (doorsOpen && st.alight + st.board === 0) hint = '上下客完毕：关门 ' + K('Z', '关门');
        else if (doorsOpen) hint = '上下客中…';
        else if (!doorsOpen && !st.terminal) hint = D.mode === 'ATO' ? `门关好：按 ${K('Enter', 'ATO 发车')} 发车` : `门关好：推牵引发车 ${K('W', '牵引 ▲')}`;
        if (st.terminal) hint = doorsOpen ? (st.alight > 0 ? '清客中…' : '清客完毕：关门 ' + K('Z', '关门')) : (t.alightLeft > 0.5 ? `开<b>${sideTxt(st.doorSide)}</b>门清客 ${st.doorSide === 'left' ? K('Q', '开左门') : K('E', '开右门')}` : `换端折返 ${K('T', '换端')} 或结束运行`);
      }
      shtml = `<div class="md-st-h"><b>${esc(st.name)}</b><span>${st.terminal ? '终点站' : '站停'} · ${sideTxt(st.doorSide)}开门</span></div>
        <div class="md-st-r">${flow}</div><div class="md-st-r">${dep}</div>${hint ? `<div class="md-st-hint">${hint}</div>` : ''}`;
    } else if (st && st.kind === 'approach' && st.D < 400) {
      shtml = `<div class="md-st-h"><b>${esc(st.name)}</b><span>进站 · ${sideTxt(st.doorSide)}开门${st.terminal ? ' · 终点站' : ''}</span></div>
        <div class="md-st-r">距停车点 <b class="num">${st.D.toFixed(st.D < 20 ? 2 : 0)}</b> m</div>${info ? `<div class="md-st-hint">${esc(info.text)}</div>` : ''}`;
    } else if (info) shtml = `<div class="md-st-hint">${esc(info.text)}</div>`;
    this.station.style.display = shtml ? '' : 'none'; if (shtml !== this._key.st) { this._key.st = shtml; this.station.innerHTML = shtml; }
    // ---- 终点站提示（换端 / 结束） ----
    const term = st && st.kind === 'dwell' && st.terminal && S.prep.done && !S.turnbackPending;
    if (term !== this._key.term) {
      this._key.term = term; this.prompt.style.display = term ? '' : 'none';
      if (term) {
        this.prompt.innerHTML = `<b>终点站</b><span>清客关门后可换端折返继续驾驶</span><div><button class="md-btn pri" data-a="turnback">换端折返${this.o.touch ? '' : '（T）'}</button><button class="md-btn" data-a="end">结束运行</button></div>`;
        this.prompt.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => this.onAction(b.dataset.a, { down: true, source: 'ui' }); });
      }
    }
    this._html(this.leverRev, `方向 <b>${D.reverser === 1 ? '前' : D.reverser === -1 ? '后' : '0'}</b> · 模式 <b>${esc(D.mode)}</b>`);
    if (this.bCam && G) this.bCam.textContent = G.camLabel || '视角';
    this.fps.textContent = G && G.showFps ? `${Math.round(G.fps)} fps · ${G.drawCalls ?? ''} dc` : '';
  }

  /** 成绩总结页 */
  showSummary(sum, cb) {
    const scr = this.sumEl = h('div', 'md-summary interactive');
    const tm = (s) => `${Math.floor((s || 0) / 60)} 分 ${Math.round((s || 0) % 60)} 秒`;
    const rows = [
      ['线路 / 车次', `${esc(sum.line)} · ${esc(sum.trainNo)}${sum.trips > 1 ? ` · ${sum.trips} 个单程` : ''}`], ['运行时长', tm(sum.duration)], ['走行里程', `${(sum.distance / 1000).toFixed(2)} km`], ['最高速度', `${sum.maxSpeed.toFixed(0)} km/h`],
      ['准点率（±30 s）', `${Math.round(sum.onTimeRate * 100)}%`], ['停车精度', `${Math.round(sum.precision)}`], ['乘坐舒适度', `${Math.round(sum.comfort)}`],
      ['能耗', `牵引 ${sum.energy.traction.toFixed(1)} · 再生 ${sum.energy.regen.toFixed(1)} · 辅助 ${sum.energy.aux.toFixed(1)} → 净 ${sum.energy.net.toFixed(1)} kWh（${sum.kwhPerKm.toFixed(2)} kWh/km）`],
      ['客流', `上车 ${sum.boarded} 人 · 下车 ${sum.alighted} 人`],
      ['ATP', `超速报警 ${sum.counts.warn} · 制动干预 ${sum.counts.sbi} · 紧急制动 ${sum.counts.eb} · 冒进 ${sum.counts.overrun}`],
    ];
    const st = (sum.stops || []).map(s => `<tr><td>${esc(s.name)}</td><td class="num">${s.skipped ? '<span class="bad">跳停</span>' : (s.err >= 0 ? '+' : '') + s.err.toFixed(2) + ' m'}</td><td class="num">${s.adjust || 0}</td><td class="num ${s.onTime ? 'ok' : 'bad'}">${s.dev == null ? '—' : (s.dev > 0 ? '+' : '') + Math.round(s.dev) + ' s'}</td></tr>`).join('');
    const vio = (sum.violations || []).map(v => `<tr><td>${esc(v.text)}${v.count > 1 ? ' ×' + v.count : ''}</td><td class="${v.pts < 0 ? 'bad' : 'ok'}">${v.pts || ''}</td></tr>`).join('');
    scr.innerHTML = `<div class="md-panel md-sum">
      <div class="md-sum-h"><div><h2>驾驶成绩</h2><div class="md-dim">总评分 <b class="num md-big">${Math.round(sum.score)}</b></div></div><div class="md-grade">${sum.grade}</div></div>
      <div class="md-sum-cols"><div><table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
      ${vio ? `<div class="md-sec">扣分与记录</div><table>${vio}</table>` : ''}</div>
      <div><div class="md-sec">各站停车</div><table class="md-st-t"><tr><th>车站</th><th>停车误差</th><th>对标</th><th>时刻</th></tr>${st || '<tr><td colspan=4>—</td></tr>'}</table></div></div>
      <div class="md-sum-f"><button class="md-btn" data-a="menu">主菜单</button><button class="md-btn pri" data-a="again">再跑一趟</button></div></div>`;
    scr.querySelector('[data-a=menu]').onclick = () => cb.menu();
    scr.querySelector('[data-a=again]').onclick = () => cb.again();
    this.root.appendChild(scr);
    for (const el of [this.dmiWrap, this.curveWrap, this.lever, this.tStep, this.check.parentNode, this.info, this.prompt, this.alarm, this.touch, this.tSlider, this.floats, this.toasts, this.sub]) if (el) el.style.display = 'none';
  }
  dispose() { for (const ro of this._ros || []) ro.disconnect(); this._ros = null; this.root.remove(); }
}
