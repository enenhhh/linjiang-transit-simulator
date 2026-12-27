// 车载 DMI（参考国内 CBTC 车载人机界面布局）与 TCMS 画面、推荐速度曲线图。纯 Canvas 2D，司机室屏幕与 HUD 大面板共用。
// D 为 DriveSession.dmi（ops 的 train.dmi + 级位/方向/时刻/报警信息等）。
import { FONT, FONT_NUM } from './render_util.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const C = { bg: '#0b1520', panel: '#122233', line: '#24425e', text: '#d8e8f6', dim: '#7f9bb4', white: '#f2f6fa', grey: '#8d99a6', orange: '#ff9a1a', red: '#ff3b30', yellow: '#ffd34a', green: '#38d26a', cyan: '#3fd0ff', blue: '#2a7fff' };
export const fmtClock = (h) => { const s = Math.floor(((h % 24) + 24) % 24 * 3600); return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fmtDev = (s) => (Math.abs(s) < 1 ? '正点' : s > 0 ? `晚 ${Math.round(s)} s` : `早 ${Math.round(-s)} s`);
const DOOR_TXT = { closed: '关', opening: '开门中', open: '开', warning: '关门提示', closing: '关门中' };

function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function box(g, x, y, w, h, fill, stroke) { rr(g, x, y, w, h, Math.min(6, h / 4)); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); } }
function txt(g, s, x, y, size, color, align = 'left', weight = 600, font = FONT) { g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); }

// 目标距离条刻度：0–100 m 线性（占 40 %），100–1000 m 对数
const distF = (d) => (d <= 0 ? 0 : d <= 100 ? 0.4 * d / 100 : Math.min(1, 0.4 + 0.6 * Math.log10(d / 100)));

/** DMI 主画面：区域 (x,y,w,h)，建议宽高比约 1.5 */
export function drawDMI(g, x, y, w, h, D, opt = {}) {
  const u = h / 384, blink = (opt.time ?? performance.now() / 1000) % 0.8 < 0.45;
  g.save(); g.translate(x, y);
  g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
  if (!D) { txt(g, 'ATP 初始化…', w / 2, h / 2, 26 * u, C.dim, 'center'); g.restore(); return; }
  const vmax = D.vmaxLine > 90 ? 120 : 100;
  // ---- 顶栏：车次 / 下一站 / 时钟 ----
  g.fillStyle = C.panel; g.fillRect(0, 0, w, 36 * u);
  txt(g, `车次 ${D.trainNo || ''}`, 10 * u, 18 * u, 16 * u, C.dim, 'left', 600);
  txt(g, D.nextStation ? `下一站 ${D.nextStation}` : '', w * 0.5, 18 * u, 19 * u, C.white, 'center', 700);
  txt(g, fmtClock(D.clock ?? 0), w - 10 * u, 18 * u, 19 * u, C.white, 'right', 700, FONT_NUM);
  // ---- 左：目标距离条 ----
  const bx = 22 * u, by0 = 74 * u, by1 = 292 * u, bw = 20 * u, bh = by1 - by0;
  const dT = D.dTarget ?? 0, kind = D.targetKind;
  txt(g, `${Math.round(dT)}`, bx + bw / 2, 52 * u, 22 * u, C.white, 'center', 700, FONT_NUM);
  txt(g, 'm', bx + bw / 2 + 30 * u, 54 * u, 12 * u, C.dim, 'center');
  g.fillStyle = '#16293c'; g.fillRect(bx, by0, bw, bh);
  const f = distF(dT), fc = kind === 'ma' ? C.yellow : dT < 50 && D.vTarget < 1 ? C.orange : C.green;
  g.fillStyle = fc; g.fillRect(bx, by1 - bh * f, bw, bh * f);
  for (const [d, l] of [[0, '0'], [50, ''], [100, '100'], [200, ''], [300, '300'], [500, '500'], [1000, '1000']]) {
    const yy = by1 - bh * distF(d); g.fillStyle = C.dim; g.fillRect(bx + bw, yy - 0.6 * u, 6 * u, 1.2 * u);
    if (l) txt(g, l, bx + bw + 9 * u, yy, 11 * u, C.dim, 'left', 600, FONT_NUM);
  }
  txt(g, kind === 'ma' ? '授权' : kind === 'limit' ? '限速' : kind === 'stop' ? '停车' : '', bx + bw / 2, by1 + 14 * u, 12 * u, C.dim, 'center');
  // 目标速度
  txt(g, '目标', 82 * u, 74 * u, 12 * u, C.dim, 'center');
  txt(g, `${Math.round(D.vTarget ?? 0)}`, 82 * u, 96 * u, 22 * u, C.yellow, 'center', 800, FONT_NUM);
  // ---- 中：速度表 ----
  const cx = 228 * u, cy = 178 * u, r = 122 * u;
  const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25, ang = (v) => A0 + (A1 - A0) * clamp(v / vmax, 0, 1);
  g.lineCap = 'butt';
  // 底环
  g.lineWidth = 3 * u; g.strokeStyle = '#3a5068'; g.beginPath(); g.arc(cx, cy, r, A0, A1); g.stroke();
  // 允许速度带（白→灰）+ EBI 前橙带
  const vP = clamp(D.vPermit ?? 0, 0, vmax), vE = clamp(D.vEBI ?? vP, 0, vmax), vC = clamp(D.vCeil ?? vP, 0, vmax);
  g.lineWidth = 12 * u;
  g.strokeStyle = D.mode === 'EUM' ? '#666' : '#c8d2dc'; g.beginPath(); g.arc(cx, cy, r + 9 * u, A0, ang(vP)); g.stroke();
  if (vE > vP + 0.2) { g.strokeStyle = C.orange; g.beginPath(); g.arc(cx, cy, r + 9 * u, ang(vP), ang(vE)); g.stroke(); }
  // 顶棚速度钩
  g.lineWidth = 3 * u; g.strokeStyle = C.white; const ac = ang(vC); g.beginPath(); g.moveTo(cx + Math.cos(ac) * (r + 1 * u), cy + Math.sin(ac) * (r + 1 * u)); g.lineTo(cx + Math.cos(ac) * (r + 17 * u), cy + Math.sin(ac) * (r + 17 * u)); g.stroke();
  // EBI 红标
  g.strokeStyle = C.red; g.lineWidth = 4 * u; const ae = ang(vE); g.beginPath(); g.moveTo(cx + Math.cos(ae) * (r + 2 * u), cy + Math.sin(ae) * (r + 2 * u)); g.lineTo(cx + Math.cos(ae) * (r + 18 * u), cy + Math.sin(ae) * (r + 18 * u)); g.stroke();
  // 刻度
  for (let k = 0; k <= vmax; k += 5) {
    const a = ang(k), big = k % 20 === 0, mid = k % 10 === 0, r0 = r - (big ? 16 : mid ? 11 : 6) * u;
    g.strokeStyle = big ? C.white : C.grey; g.lineWidth = (big ? 2.5 : 1.4) * u;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * (r - 1 * u), cy + Math.sin(a) * (r - 1 * u)); g.stroke();
    if (big) txt(g, String(k), cx + Math.cos(a) * (r - 32 * u), cy + Math.sin(a) * (r - 32 * u), 17 * u, C.text, 'center', 700, FONT_NUM);
  }
  const tri = (v, color, out = true) => { const a = ang(v), rr0 = out ? r + 20 * u : r - 18 * u, rr1 = out ? r + 32 * u : r - 30 * u; g.fillStyle = color; g.beginPath(); g.moveTo(cx + Math.cos(a) * rr0, cy + Math.sin(a) * rr0); g.lineTo(cx + Math.cos(a + 0.05) * rr1, cy + Math.sin(a + 0.05) * rr1); g.lineTo(cx + Math.cos(a - 0.05) * rr1, cy + Math.sin(a - 0.05) * rr1); g.closePath(); g.fill(); };
  if (D.vTarget != null && D.targetKind !== 'ceiling') tri(D.vTarget, C.yellow);
  if (opt.assist && D.advice != null && D.mode !== 'ATO') tri(D.advice, C.cyan, false);
  // 指针
  const v = Math.abs(D.v ?? 0), over = v > vP + 1, a = ang(v);
  const nc = D.eb ? C.red : D.sbi ? C.red : over || D.warn ? C.orange : C.white;
  g.strokeStyle = nc; g.lineWidth = 6 * u; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx + Math.cos(a) * 26 * u, cy + Math.sin(a) * 26 * u); g.lineTo(cx + Math.cos(a) * (r - 8 * u), cy + Math.sin(a) * (r - 8 * u)); g.stroke();
  g.fillStyle = '#0d1a28'; g.beginPath(); g.arc(cx, cy, 40 * u, 0, 7); g.fill(); g.lineWidth = 3 * u; g.strokeStyle = nc; g.stroke();
  txt(g, String(Math.round(v)), cx, cy - 2 * u, 34 * u, nc, 'center', 800, FONT_NUM);
  txt(g, 'km/h', cx, cy + 22 * u, 11 * u, C.dim, 'center', 600, FONT_NUM);
  txt(g, `允许 ${Math.round(vP)}`, cx, cy + r * 0.62, 15 * u, C.text, 'center', 700);
  if (opt.assist && D.advice != null && D.mode !== 'ATO') txt(g, `推荐 ${Math.round(D.advice)}`, cx, cy + r * 0.62 + 19 * u, 13 * u, C.cyan, 'center', 700);
  // ---- 右：模式 / 级位 / 车门 / 停车窗 ----
  const rx = 376 * u, rw = w - rx - 10 * u;
  let yy = 46 * u;
  const cell = (label, val, col, x0, ww, hh = 44 * u, flash = false) => { box(g, x0, yy, ww, hh, flash && blink ? '#4a3a10' : C.panel, C.line); txt(g, label, x0 + 7 * u, yy + 12 * u, 11 * u, C.dim); txt(g, val, x0 + ww / 2, yy + hh * 0.64, Math.min(22 * u, ww / Math.max(2, val.length) * 1.5), col, 'center', 800); };
  const half = (rw - 6 * u) / 2;
  cell('驾驶模式', D.mode || '-', D.mode === 'ATO' ? C.green : D.mode === 'RM' ? C.yellow : C.white, rx, half);
  cell('预选', D.preMode && D.preMode !== D.mode ? D.preMode : '—', C.cyan, rx + half + 6 * u, half, 44 * u, D.preMode !== D.mode);
  yy += 50 * u;
  const nl = D.notchLabel || '0', ncol = (D.notch ?? 0) > 0 ? C.green : (D.notch ?? 0) < 0 ? C.orange : C.white;
  cell('主控手柄', nl, ncol, rx, half);
  cell('方向', D.reverser === 1 ? '向前' : D.reverser === -1 ? '向后' : '零位', D.reverser === 0 ? C.yellow : C.white, rx + half + 6 * u, half);
  yy += 50 * u;
  // 车门：使能箭头 + 状态
  box(g, rx, yy, rw, 50 * u, C.panel, C.line);
  txt(g, '车门', rx + 7 * u, yy + 12 * u, 11 * u, C.dim);
  const en = D.doorEnable || {};
  const arrow = (sx, on, st) => {
    const ax = sx < 0 ? rx + 26 * u : rx + rw - 26 * u, ay = yy + 30 * u;
    g.fillStyle = on ? (blink || st !== 'closed' ? C.green : '#1d5a33') : '#2b3a48';
    g.beginPath(); g.moveTo(ax + sx * 14 * u, ay); g.lineTo(ax - sx * 6 * u, ay - 12 * u); g.lineTo(ax - sx * 6 * u, ay + 12 * u); g.closePath(); g.fill();
    txt(g, DOOR_TXT[st] || '', sx < 0 ? rx + 46 * u : rx + rw - 46 * u, ay, 12 * u, st === 'closed' ? C.dim : C.yellow, sx < 0 ? 'left' : 'right', 700);
  };
  arrow(-1, en.left, D.doorL); arrow(1, en.right, D.doorR);
  txt(g, D.closedLocked ? '门关好' : '门未锁', rx + rw / 2, yy + 30 * u, 13 * u, D.closedLocked ? C.green : (blink ? C.red : C.orange), 'center', 800);
  yy += 56 * u;
  // 停车窗 / ATO 发车 / 跳停
  const S = D.stop;
  box(g, rx, yy, rw, 70 * u, C.panel, C.line);
  if (S && (S.kind === 'dwell' || Math.abs(S.D) < 40)) {
    const err = S.kind === 'dwell' ? S.err : S.err, sx0 = rx + 12 * u, sw = rw - 24 * u, sy = yy + 44 * u, R5 = 5;
    txt(g, '停车窗', rx + 7 * u, yy + 12 * u, 11 * u, C.dim);
    g.fillStyle = '#2b3a48'; g.fillRect(sx0, sy - 4 * u, sw, 8 * u);
    g.fillStyle = C.green; g.fillRect(sx0 + sw * (0.5 - 0.5 / (2 * R5)), sy - 7 * u, sw * (1 / (2 * R5)), 14 * u);
    for (let k = -R5; k <= R5; k++) { const xx = sx0 + sw * (k + R5) / (2 * R5); g.fillStyle = C.dim; g.fillRect(xx - 0.5 * u, sy + 6 * u, 1 * u, k % 5 === 0 ? 7 * u : 4 * u); }
    const xm = sx0 + sw * (clamp(err, -R5, R5) + R5) / (2 * R5);
    g.fillStyle = Math.abs(err) <= 0.5 ? C.green : Math.abs(err) <= 5 ? C.yellow : C.red; g.beginPath(); g.moveTo(xm, sy - 4 * u); g.lineTo(xm - 7 * u, sy - 16 * u); g.lineTo(xm + 7 * u, sy - 16 * u); g.closePath(); g.fill();
    const inWin = D.inWindow || (S.kind === 'dwell' && Math.abs(err) <= 0.5);
    txt(g, inWin ? '停准' : `${err >= 0 ? '+' : ''}${err.toFixed(2)} m`, rx + rw - 8 * u, yy + 14 * u, 16 * u, inWin ? C.green : C.white, 'right', 800, inWin ? FONT : FONT_NUM);
  } else {
    txt(g, '终点', rx + 7 * u, yy + 12 * u, 11 * u, C.dim);
    txt(g, D.dest || '', rx + rw / 2, yy + 40 * u, 20 * u, C.white, 'center', 800);
  }
  yy += 76 * u;
  if (D.atoReady) { box(g, rx, yy, rw, 30 * u, blink ? '#0f5a2a' : '#0c2a18', C.green); txt(g, 'ATO 发车', rx + rw / 2, yy + 15 * u, 16 * u, C.white, 'center', 800); }
  else if (D.state === 'dwell' && S && S.depIn != null) { box(g, rx, yy, rw, 30 * u, C.panel, C.line); txt(g, S.depIn > 0 ? `发车倒计时 ${Math.ceil(S.depIn)} s` : `发车已晚 ${Math.ceil(-S.depIn)} s`, rx + rw / 2, yy + 15 * u, 15 * u, S.depIn > 0 ? C.text : C.orange, 'center', 700); }
  else if (D.preview) { box(g, rx, yy, rw, 30 * u, C.panel, C.line); txt(g, D.preview, rx + rw / 2, yy + 15 * u, 12.5 * u, C.yellow, 'center', 700); }
  // ---- 底栏：加速度 / 时刻偏差 / 报警信息 ----
  const fy = 312 * u;
  g.fillStyle = C.panel; g.fillRect(0, fy, w, h - fy);
  txt(g, `a ${(D.accel ?? 0) >= 0 ? '+' : ''}${(D.accel ?? 0).toFixed(2)} m/s²`, 10 * u, fy + 16 * u, 14 * u, C.text, 'left', 700, FONT_NUM);
  const dev = D.dev ?? 0;
  txt(g, `时刻 ${fmtDev(dev)}`, 10 * u, fy + 40 * u, 14 * u, Math.abs(dev) <= 30 ? C.green : C.orange, 'left', 700);
  const m = (D.msgs || [])[0];
  const mx = 168 * u, mw = w - mx - 8 * u, my = fy + 6 * u, mh = h - fy - 12 * u;
  if (m) {
    const alarm = m.level === 'alarm';
    box(g, mx, my, mw, mh, alarm ? (blink ? '#6a1010' : '#3a0c0c') : m.level === 'warn' ? '#3d2c08' : '#14283c', alarm ? C.red : m.level === 'warn' ? C.orange : C.line);
    const fs = Math.min(17 * u, mw / Math.max(8, m.text.length) * 1.75);
    txt(g, m.text, mx + 10 * u, my + mh / 2, fs, alarm ? '#ffe0e0' : C.white, 'left', 700);
  } else txt(g, D.tunnel === false ? '' : '', mx, my, 10, C.dim);
  g.restore();
}

/** TCMS 列车状态画面（司机室右屏） */
export function drawTCMS(g, x, y, w, h, D, train) {
  const u = h / 384;
  g.save(); g.translate(x, y);
  g.fillStyle = '#e8edf1'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#22476b'; g.fillRect(0, 0, w, 40 * u);
  txt(g, 'TCMS  列车状态', 12 * u, 20 * u, 18 * u, '#fff', 'left', 700);
  txt(g, D ? fmtClock(D.clock ?? 0) : '', w - 10 * u, 20 * u, 16 * u, '#fff', 'right', 700, FONT_NUM);
  if (!train) { g.restore(); return; }
  const n = 6, cw = (w - 24 * u) / n, cy = 62 * u;
  const types = ['Tc', 'Mp', 'M', 'M', 'Mp', 'Tc'];
  const doorsOpen = train.doorState.left !== 'closed' || train.doorState.right !== 'closed';
  for (let i = 0; i < n; i++) {
    const k = train.aEnd ? i : n - 1 - i, xx = 12 * u + i * cw;
    box(g, xx + 2 * u, cy, cw - 4 * u, 46 * u, '#c7d0d8', '#7d8a96');
    txt(g, types[k], xx + cw / 2, cy + 14 * u, 13 * u, '#123', 'center', 700, FONT_NUM);
    const ld = train.displayLoad!=null && train.displayLoad!==train.load ? train.displayLoad/train.dyn.spec.capAW2 : train.carLoad ? train.carLoad[k] : 0;
    g.fillStyle = ld > 1 ? '#e53935' : ld > 0.6 ? '#f2b705' : '#43a047'; g.fillRect(xx + 6 * u, cy + 30 * u, (cw - 12 * u) * clamp(ld / 1.3, 0, 1), 8 * u);
    g.fillStyle = doorsOpen ? '#f2b705' : '#43a047'; for (let j = 0; j < 4; j++) g.fillRect(xx + 6 * u + j * (cw - 12 * u) / 4, cy + 48 * u, (cw - 12 * u) / 4 - 3 * u, 5 * u);
  }
  txt(g, '◀ 车头', 12 * u, cy + 66 * u, 12 * u, '#345', 'left', 600);
  const dyn = train.dyn, yb = 150 * u;
  const bar = (label, val, max, col, i) => { const yy = yb + i * 34 * u; txt(g, label, 12 * u, yy + 10 * u, 13 * u, '#234', 'left', 600); g.fillStyle = '#cfd8df'; g.fillRect(96 * u, yy + 2 * u, w - 170 * u, 16 * u); g.fillStyle = col; g.fillRect(96 * u, yy + 2 * u, (w - 170 * u) * clamp(val / max, 0, 1), 16 * u); txt(g, `${Math.round(val)}`, w - 12 * u, yy + 10 * u, 14 * u, '#123', 'right', 700, FONT_NUM); };
  bar('牵引 kN', dyn.Ftr / 1000, 320, '#2e7d32', 0);
  bar('电制 kN', dyn.Fe / 1000, 320, '#1565c0', 1);
  bar('空气 kN', dyn.Fair / 1000, 320, '#ef6c00', 2);
  bar('网流 A', Math.abs(dyn.current), 2500, dyn.current < 0 ? '#1565c0' : '#6d4c41', 3);
  const e = dyn.kWh;
  txt(g, `网压 1500 V  载客 ${Math.round(train.displayLoad ?? train.load)} 人（${Math.round((train.displayLoad!=null ? train.displayLoad/train.dyn.spec.capAW2 : train.loadRatio) * 100)}%）`, 12 * u, yb + 146 * u, 13 * u, '#123', 'left', 600);
  txt(g, `能耗 牵引 ${e.traction.toFixed(1)} · 再生 ${e.regen.toFixed(1)} kWh`, 12 * u, yb + 170 * u, 13 * u, '#123', 'left', 600);
  txt(g, `${train.dyn.slip ? '空转 ' : ''}${train.dyn.slide ? '滑行 ' : ''}${D && D.inTunnel ? '隧道' : '地面/高架'}`, 12 * u, yb + 194 * u, 13 * u, train.dyn.slip || train.dyn.slide ? '#c62828' : '#345', 'left', 700);
  g.restore();
}

/** 司机室 1024×384 屏：左 56 % DMI、右 TCMS（与 render.js TrainView 的 UV 划分一致） */
export function drawCabScreens(g, w, h, D, train, opt = {}) {
  const wl = Math.round(w * 0.56), wr0 = Math.round(w * 0.58);
  // 屏幕方向已在 render.js 的屏幕网格 UV 中校正，这里按正常方向绘制
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  drawDMI(g, 0, 0, wl, h, D, opt);
  drawTCMS(g, wr0, 0, w - wr0, h, D, train);
  g.restore();
}

/** 推荐速度 / 防护曲线（前方 L m） */
export function drawCurve(g, w, h, pts, D) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(8,16,26,0.86)'; g.fillRect(0, 0, w, h);
  if (!pts || !pts.length || !D) return;
  const vmax = D.vmaxLine > 90 ? 110 : 90, L = pts[pts.length - 1].x || 1;
  const pl = 34, pr = 8, pt = 22, pb = 20, W = w - pl - pr, H = h - pt - pb;
  const X = (x) => pl + W * x / L, Y = (v) => pt + H * (1 - clamp(v / vmax, 0, 1));
  g.strokeStyle = 'rgba(120,160,200,0.18)'; g.lineWidth = 1;
  g.font = `600 11px ${FONT_NUM}`; g.fillStyle = C.dim; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let v = 0; v <= vmax; v += 20) { g.beginPath(); g.moveTo(pl, Y(v)); g.lineTo(w - pr, Y(v)); g.stroke(); g.fillText(String(v), pl - 4, Y(v)); }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (let x = 0; x <= L + 1; x += 500) { g.beginPath(); g.moveTo(X(x), pt); g.lineTo(X(x), pt + H); g.stroke(); g.fillText(`${x} m`, X(x), pt + H + 4); }
  const line = (k, col, wd, dash) => { g.strokeStyle = col; g.lineWidth = wd; g.setLineDash(dash || []); g.beginPath(); pts.forEach((p, i) => { const y = Y(p[k]); if (i) g.lineTo(X(p.x), y); else g.moveTo(X(p.x), y); }); g.stroke(); g.setLineDash([]); };
  line('ceil', '#8d99a6', 1.5, [4, 3]);
  line('perm', C.orange, 2);
  line('ato', C.cyan, 2.5);
  const v = Math.abs(D.v || 0);
  g.fillStyle = C.white; g.beginPath(); g.arc(X(0), Y(v), 5, 0, 7); g.fill();
  if (D.stop && D.stop.kind === 'approach' && D.stop.D < L && D.stop.D > 0) { g.strokeStyle = C.green; g.lineWidth = 2; g.beginPath(); g.moveTo(X(D.stop.D), pt); g.lineTo(X(D.stop.D), pt + H); g.stroke(); }
  g.font = `700 12px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillStyle = C.cyan; g.fillText('— ATO 推荐', pl + 6, 11); g.fillStyle = C.orange; g.fillText('— ATP 允许', pl + 92, 11); g.fillStyle = '#9aa6b2'; g.fillText('-- 线路限速', pl + 178, 11);
  if (D.stop && D.stop.kind === 'approach') { g.fillStyle = C.green; g.textAlign = 'right'; g.fillText(`${D.stop.name} ${Math.round(D.stop.D)} m`, w - pr, 11); }
}
