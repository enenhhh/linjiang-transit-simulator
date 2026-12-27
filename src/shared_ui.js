// 三个模式共用的界面组件（修复轮 3 · S34 / U07 余）：暂停菜单、帮助面板、提示条。
// 以前公交 / 地铁在 ui.js 里现建 DOM，漫游在 explore/hud.js 里写死一份模板，按钮顺序、二次确认、
// “标题下面的提示”各写各的。现在结构、类名、行为只在这里写一次，各模式只传文字、图标和回调。
// 样式仍在 style.css / explore.css 里（两边用的类名一致：.title / .menu-col / .btn / .danger-ghost / .pause-note）。

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 暂停菜单的标准按钮。三个模式的顺序一致：继续 → 设置 → 全屏 →（操作说明）→ 结束 */
export const PAUSE_ITEMS = {
  resume:     { label: '继续', cls: 'primary', icon: 'play' },
  settings:   { label: '设置', icon: 'sliders' },
  fullscreen: { label: '全屏', icon: 'expand' },
  help:       { label: '操作说明' },
  quit:       { label: '结束', cls: 'danger-ghost', icon: 'stop' },
};

/**
 * 暂停菜单的 HTML（不含帮助面板）。
 * opts: { items: ['resume', 'settings', 'fullscreen', 'help', 'quit'], labels: { resume: '继续运营', quit: '结束运营' }, icon: name => html }
 * 每个按钮都带 data-a=<item>，漫游 HUD 的事件委托直接能用；公交 / 地铁的 ui.js 另行 onclick。
 */
export function pauseMenuHTML(opts = {}) {
  const items = opts.items || ['resume', 'settings', 'fullscreen', 'quit'];
  const labels = opts.labels || {}, icon = opts.icon || (() => '');
  const btns = items.map(k => {
    const it = PAUSE_ITEMS[k]; if (!it) return '';
    const text = labels[k] ?? it.label;
    return `<button class="btn ${it.cls || ''}" data-a="${k}">${it.icon ? icon(it.icon) : ''}<span>${esc(text)}</span></button>`;
  }).join('');
  return `<h1 class="title">已暂停<button type="button" class="ops-pause" aria-haspopup="dialog">运营调度</button><button class="ai-inspector-open" type="button" aria-controls="ai-driving-inspector">AI 驾驶调试</button></h1><div class="menu-col">${btns}</div>`;
}

/**
 * “结束 / 返回主菜单”的二次确认（U10）：第一次点只是把按钮文字换成“再点一次：…”，ms 内再点一次才真正执行；
 * 超时恢复原文字。返回 { disarm() }。
 */
export function armQuit(btn, label, onConfirm, { ms = 3500, confirmText = '再点一次：结束并结算' } = {}) {
  let t = 0;
  const span = btn.querySelector('span');
  const reset = () => { clearTimeout(t); btn.classList.remove('armed'); if (span) span.textContent = label; };
  btn.onclick = () => {
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed'); if (span) span.textContent = confirmText;
      clearTimeout(t); t = setTimeout(reset, ms);
      return;
    }
    reset(); onConfirm();
  };
  return { disarm: reset };
}

/** 暂停页标题下面的一条提示（比如“页面被放大了”）。text 为空则清掉。 */
export function setPauseNote(container, text) {
  let n = container.querySelector('.pause-note');
  if (!text) { n?.remove(); return null; }
  if (!n) { n = document.createElement('div'); n.className = 'pause-note'; container.querySelector('.title')?.after(n); }
  n.textContent = text; return n;
}

/**
 * 帮助面板。同一个面板三种用法：
 *   - 开局整块显示，autoCollapse(ms) 到时间收成一行（U11，公交 / 地铁的 .keyhelp：.collapsed / .open）
 *   - 点一下面板本身展开 / 收起
 *   - 漫游的 .xp-help：show(html) 弹出，点一下关闭（就是 toggle）
 */
export class HelpPanel {
  constructor(el, { onClick, openClass = 'open', collapsedClass = 'collapsed', useHidden = false } = {}) {
    this.el = el; this.openClass = openClass; this.collapsedClass = collapsedClass; this.useHidden = useHidden;
    this._t = 0; this._armed = false;
    if (onClick !== null) el.addEventListener('click', (e) => { e.preventDefault(); onClick ? onClick(this) : this.toggle(); });
  }
  /** 展开状态：.keyhelp 看 .open 类（U11），漫游的 .xp-help 看 hidden 属性 */
  get open() { return this.useHidden ? !this.el.hidden : this.el.classList.contains(this.openClass); }
  /** force 缺省：切换 */
  toggle(force) {
    clearTimeout(this._t);
    if (this.useHidden) { this.el.hidden = !(force ?? this.el.hidden); return; }
    const open = force ?? !this.el.classList.contains(this.openClass);
    this.el.classList.toggle(this.openClass, open); this.el.classList.toggle(this.collapsedClass, !open);
  }
  show(html = '') { this.el.innerHTML = html; this.el.hidden = false; }
  hide() { this.el.hidden = true; }
  /** 从下一次 tick() 开始计时，到时间收起（计时从第一帧画面出来算，不从绑定 click 那一刻算） */
  armAutoCollapse(ms) { this._ms = ms; this._armed = true; }
  tick() {
    if (!this._armed) return; this._armed = false;
    clearTimeout(this._t);
    this._t = setTimeout(() => { if (!this.el.classList.contains(this.openClass)) this.el.classList.add(this.collapsedClass); }, this._ms);
  }
  dispose() { clearTimeout(this._t); }
}

/**
 * 提示条：show(text, ms) 到时间自己隐藏；再 show 会重新计时；hide() 立即隐藏。
 * 公交的违章大字（icon = 警告图标，display 切换）和漫游的横幅（hidden 属性切换）都用它。
 */
export class HintBar {
  constructor(el, { icon = '', useHidden = false } = {}) { this.el = el; this.icon = icon; this.useHidden = useHidden; this._t = 0; }
  show(text, ms = 2000) {
    clearTimeout(this._t);
    if (this.icon) this.el.innerHTML = this.icon + '<span>' + esc(text) + '</span>'; else this.el.textContent = text;
    if (this.useHidden) this.el.hidden = false; else this.el.style.display = 'flex';
    this._t = setTimeout(() => this.hide(), ms);
  }
  hide() { clearTimeout(this._t); if (this.useHidden) this.el.hidden = true; else this.el.style.display = 'none'; }
  dispose() { clearTimeout(this._t); }
}
