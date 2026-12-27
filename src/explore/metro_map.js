// 图纸查看器。在移动端也按当前视窗、实际像素重新描线和排字，缩放不放大灯箱贴图。
import { keyOf, codeOf } from '../keymap.js';
import { GRID } from '../metro/diagram_layout.js';
import { RAILS, SHEET, drawDiagram, diagramLabels, stationSubtitle } from '../metro/diagram.js';
import { AIRPORT_FAST_NAMES } from '../metro/airport10.js';

export function canReadMap(m) {
  if (m?.space !== 'station' || !m.S || !GRID[m.S.name]) return false;
  const c = m.cur;
  return c && (c.level === 'platform' || c.level === 'concourse') && c.kind !== 'esc' && c.kind !== 'stairs' && !m.lifts?.prompt();
}

export function mapPrompt(G) {
  return { key: keyOf('explore', 'metroMap', G.settings?.keyBinds), text: '查看线网图', short: '线网图', action: 'metroMap', touch: false, dim: true };
}
export function openMetroMap(G, S, onClose) {
  const dlg = document.createElement('dialog'), station = S.name, [sx, sy] = GRID[station];
  const labels = diagramLabels(G.city.metro), subtitle = stationSubtitle(S);
  dlg.className = 'xp-sheet'; dlg.setAttribute('aria-label', '临江地铁线网图');
  dlg.innerHTML = `
    <header><strong>临江地铁线网图</strong><span></span><i></i><button data-do="home">定位</button><button data-do="fit">全图</button><button data-do="close" aria-label="关闭线网图">×</button></header>
    <section><canvas aria-label="地铁十线示意图"></canvas><div><button aria-label="放大" data-do="plus">＋</button><button aria-label="缩小" data-do="minus">−</button></div></section>
    <footer><nav aria-label="突出显示线路">${RAILS.map(l => `<button style="--lc:${l.color}" data-line="${l.id}" aria-label="${l.id}号线" aria-pressed="false">${l.id}</button>`).join('')}</nav><small></small></footer>`;
  dlg.querySelector('header span').textContent = '本站  ' + station + (subtitle ? ' · ' + subtitle : '');
  dlg.querySelector('header i').textContent = S.lines.slice().sort((a,b) => a - b).join(' / ') + ' 号线';
  const paper = dlg.querySelector('canvas'), ctx = paper.getContext('2d', { alpha: false });
  const note = dlg.querySelector('small'), pointers = new Map();
  let w, h, dpr, zoom, min, cx, cy, line = 0, fit = false, raf = 0, done = false;
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  function draw() {
    raf = 0;
    const mx = SHEET.w / 2, my = SHEET.top + SHEET.h / 2;
    const rx = Math.max(0, mx - .30 * w / zoom), ry = Math.max(0, SHEET.h / 2 - .30 * h / zoom);
    cx = clamp(cx, mx - rx, mx + rx); cy = clamp(cy, my - ry, my + ry);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w + 1, h + 1);
    ctx.translate(w / 2 - cx * zoom, h / 2 - cy * zoom); ctx.scale(zoom, zoom);
    drawDiagram(ctx, labels, { here: station, line, scale: zoom });
  }
  const update = () => { if (!raf && !done) raf = requestAnimationFrame(draw); };
  function center(all) {
    fit = all; cx = all ? SHEET.w / 2 : sx; cy = all ? SHEET.top + SHEET.h / 2 : sy;
    zoom = all ? min : Math.max(min, .85, Math.min(1.4, h / 660));
    update();
  }
  function resize() {
    const r = paper.getBoundingClientRect();
    w = r.width; h = r.height; if (w < 1 || h < 1) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2, 2500 / Math.max(w, h));
    paper.width = Math.round(w * dpr); paper.height = Math.round(h * dpr);
    min = Math.min(w / SHEET.w, h / SHEET.h);
    if (!zoom || fit) center(fit); else { zoom = Math.max(min, zoom); update(); }
  }
  function focus(id) {
    line = id;
    for (const b of dlg.querySelectorAll('[data-line]')) b.setAttribute('aria-pressed', +b.dataset.line === id ? 'true' : 'false');
    const l = RAILS.find(l => l.id === id);
    note.textContent = l ? `${id}号线　${l.stops[0]} ⇄ ${l.stops.at(-1)}　${l.stops.length} 站` +
      (id === 10 ? ' · 快车停 ' + AIRPORT_FAST_NAMES.length + ' 站' : '') : '○ 换乘　◆ 快车　虚线为出站换乘　·　点编号高亮';
  }
  function transform(old, now, factor) {
    const z = clamp(zoom * factor, min, Math.max(min * 2, 3.8));
    cx += old.x / zoom - now.x / z; cy += old.y / zoom - now.y / z;
    zoom = z; fit = false; update();
  }
  const origin = { x: 0, y: 0 };
  const point = e => { const r = paper.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }; };
  const gesture = () => {
    const [a,b] = pointers.values();
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } : { ...a, span: 1 };
  };
  paper.onpointerdown = e => {
    if (e.button !== 0 || pointers.size >= 2) return;
    paper.setPointerCapture(e.pointerId); pointers.set(e.pointerId, point(e));
  };
  paper.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return;
    const a = gesture(); pointers.set(e.pointerId, point(e)); const b = gesture();
    transform(a, b, b.span / a.span);
  };
  paper.onpointerup = paper.onpointercancel = paper.onlostpointercapture = e => pointers.delete(e.pointerId);
  paper.onwheel = e => { e.preventDefault(); const p = point(e); transform(p, p, e.deltaY > 0 ? .82 : 1.22); };
  paper.ondblclick = e => { const p = point(e); transform(p, origin, 1.8); };
  const ro = new ResizeObserver(resize);
  function close() {
    if (done) return;
    done = true; ro.disconnect(); cancelAnimationFrame(raf);
    window.removeEventListener('keydown', key, true);
    dlg.close(); dlg.remove(); onClose();
  }
  const ops = { home: () => center(false), fit: () => center(true), close,
    plus: () => transform(origin, origin, 1.45), minus: () => transform(origin, origin, 1 / 1.45) };
  function key(e) {
    e.stopImmediatePropagation();
    if (e.code === 'Escape' || e.code === codeOf('explore', 'metroMap', G.settings?.keyBinds)) { e.preventDefault(); if (!e.repeat) close(); return; }
    if (e.code === 'Equal' || e.code === 'NumpadAdd') ops.plus();
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') ops.minus();
    if (e.code === 'Home') ops.home();
    if (e.code.startsWith('Arrow')) {
      e.preventDefault(); transform(origin, { x: e.code === 'ArrowLeft' ? 72 : e.code === 'ArrowRight' ? -72 : 0, y: e.code === 'ArrowUp' ? 72 : e.code === 'ArrowDown' ? -72 : 0 }, 1);
    }
  }
  dlg.onclick = e => {
    const b = e.target.closest('button');
    if (b?.dataset.do) ops[b.dataset.do]();
    if (b?.dataset.line) { focus(line === +b.dataset.line ? 0 : +b.dataset.line); update(); }
  };
  dlg.oncancel = e => { e.preventDefault(); close(); };
  G.hud.releaseHold(); G.input.resetHeld(); G.metroHook?.setSkip(false);
  G.hud.el.appendChild(dlg); dlg.showModal(); focus(0); resize(); ro.observe(paper);
  window.addEventListener('keydown', key, true);
  return close;
}
