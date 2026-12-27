import {indexImmutableQuads} from '../visible_geometry.js';
import {personGeometry} from '../indoor_people.js';
// 地铁列车建模：B 型车 6 辆编组（Tc-Mp-M-M-Mp-Tc），程序化低多边形写实风格
// 车体鼓形断面、线色腰带、车窗带、司机室流线前脸（大挡风玻璃、头灯/尾灯、LED 目的地屏）、每侧 4 对塞拉门（实例化门扇）、
// 贯通道折棚（随相邻车体姿态动态生成）、车钩、转向架与轮对（实例化，轮对随走行转动）、受电弓（Mp 车）、车底设备箱；
// 客室：纵向座椅、立柱/扶手杆/吊环、LCD 动态地图、灯带、广告框；司机室：操纵台（主控/方向手柄、按钮组、DMI 屏）、座椅、遮阳帘。
// 远景：全网车厢一个 InstancedMesh（窗带 + 线路色带）。
import * as THREE from 'three';
import { MB, col, mul, emitMat, clamp, lerp, FONT, FONT_NUM, pinyin } from './render_util.js';
import { CONSIST } from './train.js';
import { drawAd } from './render_station.js';
import { drawRouteLCD, LCD_DOOR, LCD_OTHER } from './render_lcd.js';

const C_BODY = col('#d9dde1'), C_BODY2 = col('#c4c9ce'), C_ROOF = col('#aeb3b8'), C_DARK = col('#2a2d30'), C_UNDER = col('#33363a'), C_BLACK = col('#141618');
const C_INW = col('#eef0f1'), C_INW2 = col('#dfe3e6'), C_FLOOR = col('#7d8186'), C_SEATF = col('#c3c8cc'), C_POLE = col('#d0d5da'), C_LIGHT = col('#fffaf0'), C_YEL = col('#e8b923');
const C_HEAD = col('#fffbe8'), C_TAIL = col('#ff2a1a'), C_DOORL = col('#ff7a1a'), C_CONSOLE = col('#6a7178'), C_GLASS_D = col('#8fb3c4'), C_RUB = col('#26282a');
export const PROF = [[0.95, 1.30], [1.10, 1.375], [1.90, 1.40], [2.96, 1.375], [3.30, 1.29], [3.52, 1.08], [3.64, 0.62], [3.69, 0]];
export const px = (y) => { for (let i = 1; i < PROF.length; i++) if (y <= PROF[i][0] + 1e-9) { const [y0, x0] = PROF[i - 1], [y1, x1] = PROF[i]; return lerp(x0, x1, (y - y0) / (y1 - y0 || 1)); } return 0; };
const YS = [0.95, 1.10, 1.30, 1.55, 1.80, 1.95, 1.98, 2.3, 2.6, 2.85, 2.96, 3.05, 3.15, 3.30, 3.42, 3.52, 3.60, 3.64, 3.69];
const FLOOR = CONSIST.floor, DOOR_TOP = 2.96, WIN0 = 1.95, WIN1 = 2.85, DOOR_HW = 0.65;
export const CAB = { len: 1.2, part: 2.2 };      // 前脸放样长度、司机室隔墙距车端
export const EMIT = { cabin: 1, head: 2, tail: 3, doorPX: 4, doorNX: 5, interior: 6, display: 7, console: 8, marker: 9, btn0: 10, ad: 22, lcdSide: 23 };
export const BUTTONS = ['doorOpenL', 'doorCloseL', 'doorOpenR', 'doorCloseR', 'atoStart', 'modeSel', 'vigilance', 'horn', 'eb', 'ack', 'lights', 'pantoUp'];

// ---------------- 视图画布（每列车一张）：目的地屏 / LCD 动态地图 / 车内 LED / 广告 ----------------
export const CAN = { W: 1024, H: 576, dest: [64, 0, 512, 96], lcd: [0, 100, 1024, 256], led: [580, 0, 440, 96], ads: [[0, 360, 336, 168], [344, 360, 336, 168], [688, 360, 336, 168]] };
const uvOf = (r) => [r[0] / CAN.W, 1 - (r[1] + r[3]) / CAN.H, (r[0] + r[2]) / CAN.W, 1 - r[1] / CAN.H];
export function drawTrainCanvas(g, st) {
  const { W, H } = CAN;
  g.clearRect(0, 0, W, H); g.fillStyle = '#fff'; g.fillRect(0, H - 64, 64, 64);
  // 目的地 LED（琥珀色点阵感）
  { const [x, y, w, h] = CAN.dest; g.fillStyle = '#060504'; g.fillRect(x, y, w, h); g.fillStyle = '#ffb21e'; g.textBaseline = 'middle';
    if (st.lineId === 10) {
      g.textAlign = 'center'; g.font = `800 44px ${FONT_NUM}`; g.fillText('10',x+54,y+31);
      g.font = `700 26px ${FONT}`; g.fillText(st.express ? '快车' : '普通车',x+54,y+74);
    } else { g.font = `800 ${h * 0.5}px ${FONT_NUM}`; g.textAlign = 'left'; g.fillText(String(st.lineId), x + 14, y + h / 2); }
    g.font = `700 ${h * 0.5}px ${FONT}`; g.textAlign = 'center'; g.fillText(st.dest || '', x + w * 0.58, y + h * 0.42);
    g.font = `500 ${h * 0.18}px ${FONT_NUM}`; g.fillText(pinyin(st.dest || ''), x + w * 0.58, y + h * 0.82);
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < w; i += 4) g.fillRect(x + i, y, 1, h); for (let j = 0; j < h; j += 4) g.fillRect(x, y + j, w, 1); }
  // 车内 LED 条屏
  { const [x, y, w, h] = CAN.led; g.fillStyle = '#080404'; g.fillRect(x, y, w, h); g.fillStyle = '#ff4a2a'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.font = `700 ${h * 0.42}px ${FONT}`; g.fillText(st.doorsOpen ? `${st.here || ''} 到了` : `下一站 ${st.next || ''}`, x + w / 2, y + h * 0.36);
    g.font = `500 ${h * 0.22}px ${FONT_NUM}`; g.fillText(st.doorsOpen ? `${pinyin(st.here || '')}` : `Next: ${pinyin(st.next || '')}`, x + w / 2, y + h * 0.78); }
  if (st.interior !== false) drawRouteLCD(g, CAN.lcd, st);
  CAN.ads.forEach((r, k) => { g.save(); g.translate(r[0], r[1]); drawAd(g, r[2], r[3], (st.adSeed || 0) + k); g.restore(); });
}

// ---------------- 车体几何 ----------------
function doorsOf(type, cab) {
  const c = CONSIST.cars.find(x => x.type === type && (type !== 'Tc' || x.cab === 'front'));
  return c.doors.map(fromA => c.center - fromA).sort((a, b) => a - b);   // 局部 z（朝 A 端为正）
}
const sideNormal = (y0, y1, sx) => { const x0 = px(y0), x1 = px(y1), dy = y1 - y0, dx = x1 - x0, L = Math.hypot(dx, dy) || 1; return [sx * dy / L, -dx / L, 0]; };
// 侧墙带：y0..y1，z 区间 [z0,z1]（sx=+1 左侧 +x）
function sideQuad(mb, y0, y1, z0, z1, sx, c, e = 0, inner = false, uv = null) {
  const x0 = px(y0) * sx, x1 = px(y1) * sx, n = sideNormal(y0, y1, sx);
  const A = [x0, y0, z0], B = [x0, y0, z1], C = [x1, y1, z1], D = [x1, y1, z0];
  mb.quad(A, B, C, D, c, inner ? [-n[0], -n[1], 0] : n, e, uv);
}
// 一辆车（type：'Tc'|'Mp'|'M'），Tc 的司机室在 +z 端
function buildCar(type, lineCol) {
  const L = type === 'Tc' ? 19.52 : 19.0, zA = L / 2, zB = -L / 2, cab = type === 'Tc';
  const shell = new MB(8192), glass = new MB(1024), int = new MB(16384);
  const doors = doorsOf(type), stripe = lineCol;
  const zEndSide = cab ? zA - CAB.len : zA;          // 侧墙终点（Tc 前端接前脸放样）
  const zPart = zA - CAB.part;                         // 司机室隔墙
  // 侧墙 z 分段：门洞、窗
  const doorGaps = doors.map(d => [d - DOOR_HW, d + DOOR_HW]);
  const wins = [];
  for (let i = 0; i + 1 < doors.length; i++) wins.push([doors[i] + DOOR_HW + 0.5, doors[i + 1] - DOOR_HW - 0.5]);
  wins.push([zB + 0.55, doors[0] - DOOR_HW - 0.5]);
  if (cab) { wins.push([doors[3] + DOOR_HW + 0.35, zPart - 0.15]); wins.push([zPart + 0.25, zEndSide - 0.1]); }
  else wins.push([doors[3] + DOOR_HW + 0.5, zA - 0.55]);
  const winGaps = wins.filter(w => w[1] - w[0] > 0.3);
  const sub = (a, b, gaps) => { let segs = [[a, b]]; for (const [g0, g1] of gaps) { const o = []; for (const [s0, s1] of segs) { if (g1 <= s0 || g0 >= s1) { o.push([s0, s1]); continue; } if (g0 > s0) o.push([s0, g0]); if (g1 < s1) o.push([g1, s1]); } segs = o; } return segs.filter(s => s[1] - s[0] > 0.005); };
  for (const sx of [1, -1]) {
    for (let k = 0; k + 1 < YS.length; k++) {
      const y0 = YS[k], y1 = YS[k + 1], ym = (y0 + y1) / 2;
      if (ym > 3.3) continue;   // 车顶另画
      const c = ym > 1.55 && ym < 1.80 ? stripe : (ym > 2.96 && ym < 3.05 ? C_BODY2 : C_BODY);
      const inDoorBand = ym > FLOOR && ym < DOOR_TOP, inWin = ym > WIN0 && ym < WIN1;
      const gaps = [...(inDoorBand ? doorGaps : []), ...(inWin ? winGaps : [])];
      for (const [z0, z1] of sub(zB, zEndSide, gaps)) {
        sideQuad(shell, y0, y1, z0, z1, sx, c);
        if (ym > FLOOR && !(cab && z0 >= zPart - 1e-6)) sideQuad(int, y0, y1, Math.max(z0, zB), Math.min(z1, zA), sx, ym < WIN0 ? C_INW2 : C_INW, 0, true);
        else if (ym > FLOOR) sideQuad(int, y0, y1, z0, z1, sx, C_CONSOLE, 0, true);
      }
      if (inWin) for (const [z0, z1] of winGaps) {
        sideQuad(glass, y0, y1, z0, z1, sx, [1, 1, 1], 0);
        // 窗框（黑色橡胶条）
        for (const z of [z0, z1]) { const x = px(ym) * sx; shell.box(x - sx * 0.005, ym, z, 0.03, y1 - y0, 0.05, C_RUB); }
      }
    }
    // 窗上下框
    for (const [z0, z1] of winGaps) for (const y of [WIN0, WIN1]) shell.box(px(y) * sx - sx * 0.008, y, (z0 + z1) / 2, 0.03, 0.04, z1 - z0 + 0.04, C_RUB);
    // 门框、门灯（门洞上方）、门槛
    for (const d of doors) {
      shell.box(px(2.0) * sx - sx * 0.01, DOOR_TOP + 0.02, d, 0.05, 0.05, 2 * DOOR_HW + 0.08, C_RUB);
      for (const e of [-1, 1]) shell.box(px(2.0) * sx - sx * 0.01, (FLOOR + DOOR_TOP) / 2, d + e * (DOOR_HW + 0.02), 0.05, DOOR_TOP - FLOOR, 0.05, C_RUB);
      shell.box(px(3.1) * sx + sx * 0.012, 3.1, d, 0.03, 0.06, 0.2, C_DOORL, sx > 0 ? EMIT.doorPX : EMIT.doorNX);
      int.box(px(2.0) * sx - sx * 0.04, FLOOR + 0.01, d, 0.12, 0.02, 2 * DOOR_HW, C_YEL);
      // 门边警示斜纹、扶手、应急面板和状态灯
      const normal = [-sx, 0, 0],
        stripe = (radius, z, y, width, height, color, rise = 0, emit = 0) => {
          const x = radius * sx;
          int.quad(
            [x, y, z - width / 2],
            [x, y + rise, z + width / 2],
            [x, y + rise + height, z + width / 2],
            [x, y + height, z - width / 2],
            color,
            normal,
            emit
          );
        };
      for (const edge of [-1, 1]) {
        const border = d + 0.684 * edge;
        stripe(1.322, border, FLOOR + 0.025, 0.043, 1.812, C_RUB);
        for (let i = 0; i < 22; i++) stripe(1.319, border, FLOOR + 0.068 + i * 0.079, 0.04, 0.039, C_YEL, -edge * 0.031);
        const pole = d + edge * 0.752;
        int.tube([sx * 1.24, 1.63, pole], [sx * 1.24, 2.47, pole], 0.015, 6, col('#9faab2'), 0, false);
        for (const i of [1.644, 2.456]) int.box(sx * 1.304, i, pole, 0.135, 0.03, 0.038, C_POLE);
      }
      const panel = d + 0.827 * sx;
      stripe(1.317, panel, 2.875, 0.148, 0.074, col('#167655'));
      stripe(1.314, panel, 2.887, 0.009, 0.051, C_LIGHT);
      for (const edge of [-1, 1]) {
        stripe(1.313, panel + 0.032 * edge, 2.908, 0.045, 0.009, C_LIGHT);
        int.tri(
          [1.311 * sx, 2.912, panel + 0.062 * edge],
          [1.311 * sx, 2.895, panel + 0.037 * edge],
          [1.311 * sx, 2.929, panel + 0.037 * edge],
          C_LIGHT,
          normal
        );
      }
      stripe(1.316, panel, 2.567, 0.122, 0.28, C_INW2);
      stripe(1.312, panel, 2.732, 0.094, 0.108, col('#aa252b'));
      stripe(1.309, panel, 2.763, 0.068, 0.014, C_LIGHT);
      int.box(sx * 1.31, 2.645, panel, 0.04, 0.112, 0.081, C_DARK);
      int.box(sx * 1.285, 2.65, panel, 0.019, 0.049, 0.058, C_TAIL);
      const lamp = sx > 0 ? EMIT.doorPX : EMIT.doorNX;
      stripe(1.308, d, 2.921, 0.21, 0.036, C_DARK);
      stripe(1.304, d, 2.928, 0.173, 0.022, C_DOORL, 0, lamp);
      int.box(sx * 1.265, FLOOR + 0.007, d, 0.124, 0.014, 1.296, C_POLE);
      for (const edge of [1.222, 1.254, 1.286]) int.box(sx * edge, FLOOR + 0.016, d, 0.008, 0.004, 1.292, C_RUB);
      // 门洞侧壁（车体厚度）
      for (const e of [-1, 1]) int.quad([px(1.5) * sx, FLOOR, d + e * DOOR_HW], [px(1.5) * sx - sx * 0.09, FLOOR, d + e * DOOR_HW], [px(2.6) * sx - sx * 0.09, DOOR_TOP, d + e * DOOR_HW], [px(2.6) * sx, DOOR_TOP, d + e * DOOR_HW], C_INW2, [0, 0, -e]);
      int.quad([px(2.9) * sx, DOOR_TOP, d - DOOR_HW], [px(2.9) * sx, DOOR_TOP, d + DOOR_HW], [px(2.9) * sx - sx * 0.09, DOOR_TOP, d + DOOR_HW], [px(2.9) * sx - sx * 0.09, DOOR_TOP, d - DOOR_HW], C_INW2, [0, -1, 0]);
    }
  }
  // 车顶（两侧带在中线汇合）
  for (let k = 0; k + 1 < YS.length; k++) {
    const y0 = YS[k], y1 = YS[k + 1]; if ((y0 + y1) / 2 < 3.3) continue;
    for (const sx of [1, -1]) sideQuad(shell, y0, y1, zB, zEndSide, sx, C_ROOF);
  }
  // 底面
  shell.quad([-px(0.95), 0.95, zB], [px(0.95), 0.95, zB], [px(0.95), 0.95, zEndSide], [-px(0.95), 0.95, zEndSide], C_UNDER, [0, -1, 0]);
  // 端墙（贯通道开口 x±0.8, y FLOOR..3.05）
  const endWall = (z, nz, mb, cIn, inner) => {
    for (let k = 0; k + 1 < YS.length; k++) {
      const y0 = YS[k], y1 = YS[k + 1], ym = (y0 + y1) / 2, xa = px(y0), xb = px(y1);
      const open = ym > FLOOR && ym < 3.05;
      const segs = open ? [[-1, -0.8], [0.8, 1]] : [[-1, 1]];
      for (const [s0, s1] of segs) {
        const X = (s, x) => (Math.abs(s) === 1 ? s * x : s);
        mb.quad([X(s0, xa), y0, z], [X(s1, xa), y0, z], [X(s1, xb), y1, z], [X(s0, xb), y1, z], cIn, [0, 0, inner ? -nz : nz]);
      }
    }
  };
  endWall(zB, -1, shell, C_BODY2, false); endWall(zB, -1, int, C_INW2, true);
  if (!cab) { endWall(zA, 1, shell, C_BODY2, false); endWall(zA, 1, int, C_INW2, true); }
  // 贯通道门框（车端内侧）
  for (const [z, s] of cab ? [[zB, 1]] : [[zB, 1], [zA, -1]]) {
    for (const e of [-1, 1]) int.box(e * 0.82, (FLOOR + 3.05) / 2, z + s * 0.04, 0.06, 3.05 - FLOOR, 0.08, C_POLE);
    int.box(0, 3.08, z + s * 0.04, 1.7, 0.06, 0.08, C_POLE);
  }
  // 车钩 + 防爬器
  for (const [z, s] of cab ? [[zB, -1]] : [[zB, -1], [zA, 1]]) {
    shell.box(0, 0.72, z + s * 0.2, 0.22, 0.22, 0.5, C_DARK);
    shell.box(0, 0.72, z + s * 0.02, 0.5, 0.35, 0.06, C_UNDER);
  }
  // 车底设备箱
  const eq = type === 'Tc' ? [[-4.2, -1.7, 0.55, 0.9, '#3a3d41'], [-1.3, 1.3, 0.45, 1.0, '#2f3236'], [1.7, 4.3, 0.6, 0.85, '#3d4044']] : [[-4.3, -1.4, 0.4, 1.05, '#2f3236'], [-1.1, 1.6, 0.5, 1.0, '#383b3f'], [1.9, 4.3, 0.55, 0.9, '#2c2f33']];
  for (const [z0, z1, yb, w, c] of eq) shell.box(0, (yb + 0.95) / 2, (z0 + z1) / 2, w * 2, 0.95 - yb, z1 - z0, col(c));
  shell.box(0, 0.9, 0, 2.5, 0.08, L - 1.2, C_UNDER);
  // 车顶设备：空调机组 ×2、受电弓（Mp）
  for (const z of [5.4, -5.4]) {
    if (cab && z > 0) continue;
    shell.box(0, 3.72, z, 1.75, 0.3, 2.9, col('#c8cdd2'));
    shell.box(0, 3.88, z, 1.6, 0.03, 2.7, col('#9ea4aa'));
    for (const zz of [-0.7, 0.7]) shell.box(0, 3.9, z + zz, 0.9, 0.02, 0.9, C_DARK);
  }
  if (cab) { shell.box(0, 3.72, 2.2, 1.75, 0.3, 2.9, col('#c8cdd2')); shell.box(0, 3.88, 2.2, 1.6, 0.03, 2.7, col('#9ea4aa')); }
  if (type === 'Mp') {
    const zp = 1.4;
    shell.box(0, 3.72, zp, 1.4, 0.06, 1.2, C_DARK);
    for (const [x, z] of [[-0.55, -0.45], [0.55, -0.45], [-0.55, 0.45], [0.55, 0.45]]) { shell.tube([x, 3.62, zp + z], [x, 3.78, zp + z], 0.06, 8, col('#8a5a3a')); }
    shell.beam([0, 3.82, zp - 0.5], [0, 3.97, zp + 0.55], 0.06, 0.04, C_DARK);
    shell.beam([0, 3.97, zp + 0.55], [0, 4.0, zp - 0.15], 0.05, 0.035, C_DARK);
    shell.box(0, 4.02, zp - 0.15, 1.55, 0.04, 0.08, col('#5b5f63'));
    for (const e of [-1, 1]) shell.beam([e * 0.77, 4.02, zp - 0.15], [e * 0.95, 3.95, zp - 0.15], 0.03, 0.03, col('#5b5f63'));
    shell.box(0, 3.74, zp + 1.3, 0.25, 0.08, 1.2, C_DARK);
  }
  // ---------- 客室内饰 ----------
  const zi0 = zB + 0.05, zi1 = cab ? zPart : zA - 0.05;
  int.quad([-1.33, FLOOR, zi0], [1.33, FLOOR, zi0], [1.33, FLOOR, zi1], [-1.33, FLOOR, zi1], C_FLOOR, [0, 1, 0]);
  // 吊顶：中央平顶 + 两侧斜板 + 灯带
  const yc = 3.22, lcdHW=0.76;
  const railSpans=sub(zi0+0.3,zi1-0.3,doors.map(d=>[d-lcdHW-0.1,d+lcdHW+0.1]));
  int.quad([-0.7, yc, zi0], [0.7, yc, zi0], [0.7, yc, zi1], [-0.7, yc, zi1], C_INW, [0, -1, 0]);
  for (const sx of [1, -1]) {
    int.quad([sx * 0.7, yc, zi0], [sx * 1.33, 3.0, zi0], [sx * 1.33, 3.0, zi1], [sx * 0.7, yc, zi1], C_INW2, [0, -1, 0]);
    int.quad([sx * 0.62, yc - 0.012, zi0 + 0.2], [sx * 0.86, yc - 0.06, zi0 + 0.2], [sx * 0.86, yc - 0.06, zi1 - 0.2], [sx * 0.62, yc - 0.012, zi1 - 0.2], C_LIGHT, [0, -1, 0], EMIT.interior);
    // 送风格栅只设在窗上；原通长风道会穿过门顶 LCD 的上部。
    for (const [z0,z1] of railSpans) int.box(sx*1.1,3.06,(z0+z1)/2,0.25,0.01,z1-z0,col('#c9ced2'));
  }
  // 顶部风口和拼缝
  for (const sx of [-1, 1])
    for (let j = 0; j < 4; j++) {
      const x = sx * (0.414 + j * 0.033);
      int.quad(
        [x, yc - 0.009, zi0],
        [x + 0.017, yc - 0.009, zi0],
        [x + 0.017, yc - 0.009, zi1],
        [x, yc - 0.009, zi1],
        col('#6a757c'),
        [0, -1, 0]
      );
    }
  for (let z = zi0 + 1; z < zi1; z += 1.52)
    int.quad(
      [-0.6, yc - 0.005, z],
      [0.6, yc - 0.005, z],
      [0.6, yc - 0.005, z + 0.008],
      [-0.6, yc - 0.005, z + 0.008],
      col('#9ca7ae'),
      [0, -1, 0]
    );
  // 座椅（门间纵向长椅）、挡板、立柱、扶手、吊环、LCD、广告
  const benches = [];
  for (let i = 0; i + 1 < doors.length; i++) benches.push([doors[i] + DOOR_HW + 0.12, doors[i + 1] - DOOR_HW - 0.12]);
  benches.push([zi0 + 0.15, doors[0] - DOOR_HW - 0.12]);
  if (!cab) benches.push([doors[3] + DOOR_HW + 0.12, zi1 - 0.15]); else benches.push([doors[3] + DOOR_HW + 0.12, zPart - 0.1]);
  const seats = [];
  for (const [z0, z1] of benches) {
    if (z1 - z0 < 0.6) continue;
    const n = Math.floor((z1 - z0) / 0.5);
    for (const sx of [1, -1]) {
      int.box(sx * 1.08, FLOOR + 0.43, (z0 + z1) / 2, 0.46, 0.05, z1 - z0, lineCol);
      int.box(sx * 1.08, FLOOR + 0.2, (z0 + z1) / 2, 0.42, 0.4, z1 - z0 - 0.04, C_SEATF);
      int.quad([sx * 1.3, FLOOR + 0.47, z0], [sx * 1.3, FLOOR + 0.47, z1], [sx * 1.33, FLOOR + 0.95, z1], [sx * 1.33, FLOOR + 0.95, z0], mul(lineCol, 0.85), [-sx, 0.1, 0]);
      for (let k = 0; k < n; k++) seats.push({ x: sx * 1.02, z: z0 + (z1 - z0) * (k + 0.5) / n, h: sx > 0 ? -Math.PI / 2 : Math.PI / 2 });
      for (let k = 1; k < n; k++) {
        const z = z0 + ((z1 - z0) * k) / n,
          seam = mul(lineCol, 0.46);
        int.quad(
          [sx * 0.853, FLOOR + 0.458, z - 0.004],
          [sx * 1.3, FLOOR + 0.458, z - 0.004],
          [sx * 1.3, FLOOR + 0.458, z + 0.004],
          [sx * 0.853, FLOOR + 0.458, z + 0.004],
          seam,
          [0, 1, 0]
        );
        int.quad(
          [sx * 1.295, FLOOR + 0.47, z - 0.004],
          [sx * 1.325, FLOOR + 0.95, z - 0.004],
          [sx * 1.325, FLOOR + 0.95, z + 0.004],
          [sx * 1.295, FLOOR + 0.47, z + 0.004],
          seam,
          [-sx, 0.1, 0]
        );
      }
      // 端部挡板（玻璃 + 不锈钢框）
      for (const z of [z0 - 0.04, z1 + 0.04]) {
        int.box(sx * 1.05, FLOOR + 0.55, z, 0.55, 1.1, 0.04, C_POLE);
        glass.box(sx * 1.05, FLOOR + 1.4, z, 0.45, 0.55, 0.02, [1, 1, 1]);
      }
    }
  }
  // 立柱：门区中央（两根）+ 座椅区
  for (const d of doors) for (const e of [-1, 1]) int.tube([0.35 * e, FLOOR, d], [0.35 * e, yc, d], 0.02, 6, C_POLE, 0, false);
  for (const [z0, z1] of benches) { const zm = (z0 + z1) / 2; for (const sx of [1, -1]) int.tube([sx * 0.78, FLOOR + 0.47, zm], [sx * 0.78, 3.0, zm], 0.018, 6, C_POLE, 0, false); }
  // 门区留出看屏净空。旧通长扶杆正好遮住报站栏和换乘标，改为座席段吊装，
  // 每段两端折上吊顶；吊环也按同一段分布，避免悬空或侵入门口。
  for (const sx of [1,-1]) for (const [z0,z1] of railSpans) {
    const x=sx*0.78, count=Math.floor((z1-z0)/0.45);
    int.tube([x,2.98,z0],[x,2.98,z1],0.017,6,C_POLE,0,false);
    for(const z of [z0,z1]) int.tube([x,2.98,z],[sx*0.89,3.16,z],0.017,6,C_POLE,0,false);
    for(let j=0;j<count;j++) {
      const z=z0+(j+0.5)*(z1-z0)/count;
        int.box(x, 2.858, z, 0.016, 0.245, 0.032, C_DARK);
        const grip = col('#fffbeb'),
          apex = [x, 2.744, z],
          left = [x, 2.628, z - 0.067],
          right = [x, 2.628, z + 0.067];
        int.tube(apex, left, 0.012, 4, grip, 0, false);
        int.tube(apex, right, 0.012, 4, grip, 0, false);
        int.tube([x, left[1], left[2] - 0.009], [x, right[1], right[2] + 0.009], 0.014, 5, grip, 0, true);
    }
  }
  // LCD（门上方）与 LED 条屏、广告
  const uvE = uvOf(CAN.led);
  for (const d of doors) for (const sx of [1, -1]) {
    // 扁条屏（宽 1.52 m，画布 1024×256），完全位于斜顶下方（顶缘 x≈0.93 处吊顶 y≈3.14、底缘 x≈1.30 处吊顶 y≈3.01），
    // 屏面向乘客侧下倾（法线 ≈ (-0.31·sx, -0.95, 0)），站立视线正对；外壳（底板/端盖）贴屏面后沿封闭
    // 屏面完全落在斜顶下方，并向乘客侧下倾；旧版上沿穿入吊顶，导致线路图大部分被遮挡。
    const y0 = 2.97, y1 = 3.09, xb = 1.30 * sx, xt = 0.93 * sx, hw = lcdHW, xw0 = (px(y0) - 0.004) * sx, xw1 = (px(y1) - 0.004) * sx;
    const nP = [-sx * 0.31, -0.95, 0];
    const [lx,ly,lw,lh] = CAN.lcd, [fx,fy,fw,fh] = LCD_DOOR;
    const point = (u,v) => [lerp(xt,xb,v/lh),lerp(y1,y0,v/lh),d+sx*hw*(2*u/lw-1)];
    // Narrow dark bezel separates the lit diagram from the ceiling.
    for (const [l,t,r,b] of [[-9,-9,lw+9,0],[-9,lh,lw+9,lh+9],[-9,0,0,lh],[lw,0,lw+9,lh]]) {
      int.quad(point(r,b),point(l,b),point(l,t),point(r,t),C_DARK,nP);
    }
    const patch = (x0,y0,x1,y1,tex=null) => {
      const U = uvOf(tex || [lx+x0,ly+y0,x1-x0,y1-y0]);
      int.quad(point(x1,y1),point(x0,y1),point(x0,y0),point(x1,y0),[1,1,1],nP,
        tex?EMIT.lcdSide:EMIT.display,[[U[2],U[1]],[U[0],U[1]],[U[0],U[3]],[U[2],U[3]]]);
    };
    // One texture per train: same route everywhere, alternate only the door side cue.
    patch(0,0,lw,fy); patch(0,fy,fx,fy+fh); patch(fx+fw,fy,lw,fy+fh); patch(0,fy+fh,lw,lh);
    patch(fx,fy,fx+fw,fy+fh,sx>0?[lx+fx,ly+fy,fw,fh]:LCD_OTHER);
    const dq = (a, b, c, e, n) => { int.quad(a, b, c, e, C_DARK, n, 0); int.quad(a, e, c, b, C_DARK, [-n[0], -n[1], -n[2]], 0); };
    dq([xb, y0, d + hw], [xb, y0, d - hw], [xw0, y0, d - hw], [xw0, y0, d + hw], [0, -1, 0]);                 // 底板
    for (const zz of [d - hw, d + hw]) dq([xb, y0, zz], [xt, y1, zz], [xw1, y1, zz], [xw0, y0, zz], [0, 0, zz > d ? 1 : -1]);   // 端盖
  }
  for (const [z, s] of [[zi0 + 0.06, 1], ...(cab ? [] : [[zi1 - 0.06, -1]])]) {
    int.quad([0.55 * s, 3.08, z], [-0.55 * s, 3.08, z], [-0.55 * s, 3.2, z], [0.55 * s, 3.2, z], [1, 1, 1], [0, 0, s], EMIT.display, [[uvE[2], uvE[1]], [uvE[0], uvE[1]], [uvE[0], uvE[3]], [uvE[2], uvE[3]]]   /* 从车内朝端墙看，+x 在观察者右手，u 需从右往左递减（原先左右镜像） */);
  }
  wins.forEach(([z0, z1], k) => {
    if (z1 - z0 < 1.5) return;
    const uv = uvOf(CAN.ads[k % 3]);
    for (const sx of [1, -1]) {
      const zm = (z0 + z1) / 2, y0 = 2.99, y1 = 3.24, xb = (px(y0) - 0.03) * sx, xt = (px(y1) - 0.03) * sx;
      int.quad([xb, y0, zm + sx * 0.7], [xb, y0, zm - sx * 0.7], [xt, y1, zm - sx * 0.7], [xt, y1, zm + sx * 0.7], [1, 1, 1], [-sx, -0.3, 0], EMIT.ad, [[uv[2], uv[1]], [uv[0], uv[1]], [uv[0], uv[3]], [uv[2], uv[3]]]);
    }
  });
  // 轮椅区扶手（每车一处）
  int.box(1.25, FLOOR + 0.85, doors[1] + 1.6, 0.04, 0.04, 1.2, C_POLE);
  // 客室灯带的局部漫反射：只标记内装中原本不发光的表面。以高度、朝向烘焙
  // 座椅下方和顶棚边缘的遮蔽，保留路线色、屏幕、广告和灯具本身的独立通道。
  for (let i = 0; i < int.count; i++) {
    if (int.e[i]) continue;
    const j = i * 3, x = Math.abs(int.p[j]), y = int.p[j + 1], ny = int.n[j + 1];
    const below = clamp((FLOOR + .58 - y) / .58, 0, 1);
    const shadow = 1 - .24 * below * clamp((x - .5) / .7, 0, 1)
      - .15 * Math.max(0, -ny) - .1 * Math.min(1, Math.abs(x - .74));
    int.e[i] = EMIT.cabin;
    int.c[j] *= shadow; int.c[j + 1] *= shadow; int.c[j + 2] *= shadow;
  }
  // ---------- 司机室（Tc） ----------
  let cabInfo = null;
  if (cab) cabInfo = buildCab(shell, glass, int, L, zA, zEndSide, zPart);
  return { shell, glass, int, seats, doors, L, cab: cabInfo };
}

// 前脸放样 + 司机室内装
function rakeOf(y) { return y > 1.9 ? (y - 1.9) / (3.69 - 1.9) * 0.7 : y < 1.2 ? (1.2 - y) / 0.25 * 0.06 : 0; }
const ring = (t, y) => {   // 放样截面：返回 [x, y, z]（左侧，x>0）
  let yy = y > 3.3 ? 3.3 + (y - 3.3) * (1 - 0.5 * t * t) : y;
  let x = px(y) * (1 - 0.1 * t * t) * (y < 1.2 ? 1 - 0.08 * t : 1) * (y > 3.0 ? 1 - 0.12 * t * t * (y - 3.0) / 0.69 : 1);
  return [x, yy];
};
const WS = { x: 1.1, y0: 1.98, y1: 3.05 };
function buildCab(shell, glass, int, L, zA, zN, zPart) {
  const ts = [0, 0.25, 0.5, 0.72, 0.88, 1.0];
  const Z = (t, y) => zN + CAB.len * t - rakeOf(y) * Math.pow(t, 1.5);
  const colY = (ym) => (ym > 1.55 && ym < 1.80 ? null : ym > 1.98 && ym < 3.05 ? C_BLACK : C_BODY);
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i], t1 = ts[i + 1];
    for (let k = 0; k + 1 < YS.length; k++) {
      const y0 = YS[k], y1 = YS[k + 1], ym = (y0 + y1) / 2;
      for (const sx of [1, -1]) {
        const a = ring(t0, y0), b = ring(t0, y1), c = ring(t1, y1), d = ring(t1, y0);
        const P = (q, y, t) => [q[0] * sx, q[1], Z(t, y)];
        const A = P(a, y0, t0), B = P(b, y1, t0), C = P(c, y1, t1), D = P(d, y0, t1);
        const hint = [sx * 0.8, ym > 3.3 ? 0.6 : 0, 0.4];
        const cc = ym > 3.3 ? C_ROOF : (colY(ym) || shellStripe);
        shell.quad(A, B, C, D, cc === C_BLACK ? C_BODY : cc, hint);
        int.quad(A, B, C, D, C_CONSOLE, [-hint[0], -hint[1], -hint[2]]);
      }
    }
    // 底边
    const a = ring(t0, 0.95), d = ring(t1, 0.95);
    shell.quad([-a[0], 0.95, Z(t0, 0.95)], [a[0], 0.95, Z(t0, 0.95)], [d[0], 0.95, Z(t1, 0.95)], [-d[0], 0.95, Z(t1, 0.95)], C_UNDER, [0, -1, 0]);
  }
  // 前端面（t=1）：水平分带；挡风玻璃区域留洞
  const zf = (y) => Z(1, y);
  for (let k = 0; k + 1 < YS.length; k++) {
    const y0 = YS[k], y1 = YS[k + 1], ym = (y0 + y1) / 2;
    const a = ring(1, y0), b = ring(1, y1);
    const cc = ym > 1.55 && ym < 1.80 ? shellStripe : ym < 1.3 ? C_DARK : ym > 3.3 ? C_ROOF : C_BODY;
    const n = [0, 0.3 * (rakeOf(y1) - rakeOf(y0)) / (y1 - y0 || 1), 1];
    const inWS = ym > WS.y0 && ym < WS.y1;
    const segs = inWS ? [[-1, -WS.x], [WS.x, 1]] : [[-1, 1]];
    for (const [s0, s1] of segs) {
      const X = (s, q) => (Math.abs(s) === 1 ? s * q[0] : s);
      const A = [X(s0, a), a[1], zf(y0)], B = [X(s1, a), a[1], zf(y0)], C = [X(s1, b), b[1], zf(y1)], D = [X(s0, b), b[1], zf(y1)];
      shell.quad(A, B, C, D, inWS ? C_BLACK : cc, n);
      int.quad(A, B, C, D, C_CONSOLE, [0, -n[1], -1]);
    }
  }
  // 挡风玻璃
  glass.quad([-WS.x, WS.y0, zf(WS.y0)], [WS.x, WS.y0, zf(WS.y0)], [WS.x, WS.y1, zf(WS.y1)], [-WS.x, WS.y1, zf(WS.y1)], [1, 1, 1], [0, 0.35, 1]);
  // 目的地屏（玻璃内侧顶部）
  const uvD = uvOf(CAN.dest), yd0 = 2.935, yd1 = 3.04;   // 罩体压薄、贴近顶部，减少对司机前方视野的遮挡
  shell.quad([-0.78, yd0, zf(yd0) - 0.05], [0.78, yd0, zf(yd0) - 0.05], [0.78, yd1, zf(yd1) - 0.05], [-0.78, yd1, zf(yd1) - 0.05], [1, 1, 1], [0, 0.35, 1], EMIT.display, [[uvD[0], uvD[1]], [uvD[2], uvD[1]], [uvD[2], uvD[3]], [uvD[0], uvD[3]]]);
  shell.box(0, (yd0 + yd1) / 2, zf(2.99) - 0.08, 1.45, 0.125, 0.03, C_DARK);
  // 头灯 / 尾灯 / 标志灯
  for (const sx of [1, -1]) {
    shell.box(sx * 0.9, 1.42, zf(1.42) + 0.012, 0.32, 0.12, 0.03, C_HEAD, EMIT.head);
    shell.box(sx * 0.9, 1.42, zf(1.42) + 0.004, 0.4, 0.2, 0.02, C_BLACK);
    shell.box(sx * 0.52, 1.42, zf(1.42) + 0.012, 0.18, 0.1, 0.03, C_TAIL, EMIT.tail);
    shell.box(sx * 0.95, 3.18, zf(3.18) + 0.01, 0.12, 0.05, 0.03, C_HEAD, EMIT.head);
  }
  // 雨刮、前车钩与排障器
  for (const sx of [0.45, -0.45]) shell.beam([sx - 0.35, WS.y0 + 0.04, zf(WS.y0) + 0.03], [sx + 0.35, WS.y0 + 0.2, zf(WS.y0 + 0.2) + 0.03], 0.03, 0.02, C_BLACK);
  shell.box(0, 0.72, zA + 0.2, 0.24, 0.24, 0.45, C_DARK);
  shell.quad([-1.2, 0.3, zA - 0.25], [1.2, 0.3, zA - 0.25], [1.25, 0.95, zA - 0.05], [-1.25, 0.95, zA - 0.05], C_DARK, [0, -0.3, 1]);
  // 逃生门轮廓（前端面中央细线）
  for (const sx of [-0.42, 0.42]) shell.box(sx, 1.6, zf(1.6) + 0.006, 0.015, 0.6, 0.01, C_BLACK);
  // ---- 司机室内：隔墙（含门、窗）----
  for (const s of [1, -1]) {
    for (let k = 0; k + 1 < YS.length; k++) {
      const y0 = YS[k], y1 = YS[k + 1], ym = (y0 + y1) / 2; if (ym < FLOOR) continue;
      const open = ym < 3.0 ? (ym > 1.9 && ym < 2.6 ? [[-1, -0.45], [-0.2, 0.2], [0.45, 1]] : [[-1, -0.45], [0.45, 1]]) : [[-1, 1]];
      for (const [s0, s1] of open) {
        const X = (q, y) => (Math.abs(q) === 1 ? q * px(y) * 0.995 : q);
        int.quad([X(s0, y0), y0, zPart], [X(s1, y0), y0, zPart], [X(s1, y1), y1, zPart], [X(s0, y1), y1, zPart], s > 0 ? C_CONSOLE : C_INW2, [0, 0, s], s > 0 ? 0 : EMIT.cabin);
      }
    }
  }
  for (const s of [-1, 1]) glass.box(s * 0.32, 2.25, zPart, 0.24, 0.7, 0.02, [1, 1, 1]);
  int.box(0, 2.05, zPart + 0.01, 0.9, 1.9, 0.03, col('#59616a'));   // 司机室门（关闭）
  // 地板、顶
  const zf0 = zPart, zf1 = zf(1.3) - 0.2;
  int.quad([-1.33, FLOOR, zf0], [1.33, FLOOR, zf0], [1.33, FLOOR, zf1], [-1.33, FLOOR, zf1], C_RUB, [0, 1, 0]);
  int.quad([-1.2, 3.3, zf0], [1.2, 3.3, zf0], [1.0, 3.3, zf(3.3) - 0.05], [-1.0, 3.3, zf(3.3) - 0.05], col('#585e64'), [0, -1, 0]);
  int.quad([-0.5, 3.29, zf0 + 0.15], [0.5, 3.29, zf0 + 0.15], [0.5, 3.29, zf0 + 0.75], [-0.5, 3.29, zf0 + 0.75], C_LIGHT, [0, -1, 0], EMIT.interior);
  // 操纵台：台面高 FLOOR+0.92，向挡风玻璃方向上斜的仪表板
  const zD0 = zA - 1.35, zD1 = zA - 0.72, yD = FLOOR + 0.92;
  int.box(0, (FLOOR + yD) / 2, (zD0 + zD1) / 2, 2.5, yD - FLOOR, zD1 - zD0, C_CONSOLE);
  int.quad([-1.25, yD, zD0], [1.25, yD, zD0], [1.25, yD + 0.28, zD1], [-1.25, yD + 0.28, zD1], col('#454b51'), [0, 1, -0.4], EMIT.console);
  int.quad([-1.25, yD + 0.28, zD1], [1.25, yD + 0.28, zD1], [1.2, yD + 0.28, zf(yD + 0.28) - 0.04], [-1.2, yD + 0.28, zf(yD + 0.28) - 0.04], C_CONSOLE, [0, 1, 0]);
  int.quad([-1.25, yD, zD0 - 0.01], [1.25, yD, zD0 - 0.01], [1.25, FLOOR + 0.1, zD0 - 0.01], [-1.25, FLOOR + 0.1, zD0 - 0.01], C_CONSOLE, [0, 0, -1]);
  // 斜面坐标：在斜板上 (x, s∈[0,1]) → 点 + 法线
  const onPanel = (x, s, lift = 0.004) => { const y = yD + 0.28 * s, z = zD0 + (zD1 - zD0) * s, n = [0, 0.914, -0.406]; return [x + n[0] * lift, y + n[1] * lift, z + n[2] * lift]; };
  // 按钮组（emit 10..21）
  const btns = {};
  const BTN = [['doorOpenL', 1.12, 0.25, '#30c060'], ['doorCloseL', 1.12, 0.55, '#d03030'], ['doorOpenR', -1.12, 0.25, '#30c060'], ['doorCloseR', -1.12, 0.55, '#d03030'], ['atoStart', 0.82, 0.18, '#2a80ff'],
    ['modeSel', -0.66, 0.32, '#f0c020'], ['vigilance', 0.98, 0.82, '#f0f0f0'], ['horn', -0.8, 0.7, '#f0f0f0'], ['eb', -0.95, 0.2, '#e02020'], ['ack', -0.42, 0.18, '#40d0ff'], ['lights', -0.2, 0.18, '#f0f0f0'], ['pantoUp', -1.0, 0.86, '#a0a0a0']];
  BTN.forEach(([name, x, s, c], i) => {
    const p = onPanel(x, s, 0), big = name === 'eb';
    const k = EMIT.btn0 + i;
    int.box(p[0], p[1] + (big ? 0.03 : 0.012), p[2], big ? 0.11 : 0.06, big ? 0.06 : 0.025, big ? 0.11 : 0.06, col(c), k);
    int.box(p[0], p[1] + 0.003, p[2], big ? 0.15 : 0.085, 0.006, big ? 0.15 : 0.085, C_BLACK);
    btns[name] = { idx: i, emit: k, pos: p };
  });
  // DMI / TCMS 屏位置（由 view 建独立网格贴 canvas）
  // 屏幕立在台面上的显示器壳体内，倾角约 57°（面向司机），比平贴台面更易读
  const TILT = 1.0, up = [0, Math.sin(TILT), Math.cos(TILT)], nrm = [0, Math.cos(TILT), -Math.sin(TILT)];
  const lift = (p, hh) => [p[0], p[1] + hh * up[1] + 0.012, p[2]];
  const scr = { dmi: { c: lift(onPanel(0.36, 0.62, 0), 0.15), w: 0.46, h: 0.3 }, tcms: { c: lift(onPanel(-0.22, 0.62, 0), 0.13), w: 0.36, h: 0.26 }, n: nrm, tilt: TILT };
  const obox = (c, hw, hh, hd, colr) => {   // 沿 (x, up, nrm) 的斜置长方体
    const P = (a, b, e) => [c[0] + a * hw, c[1] + b * hh * up[1] + e * hd * nrm[1], c[2] + b * hh * up[2] + e * hd * nrm[2]];
    const F = [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], nrm], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1], nrm.map(x => -x)], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], up], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], up.map(x => -x)], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1], [1, 0, 0]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, 0, 0]]];
    for (const [a, b, cc, d, n] of F) int.quad(P(...a), P(...b), P(...cc), P(...d), colr, n);
  };
  for (const s2 of [scr.dmi, scr.tcms]) {
    obox([s2.c[0] - nrm[0] * 0.025, s2.c[1] - nrm[1] * 0.025, s2.c[2] - nrm[2] * 0.025], s2.w / 2 + 0.03, s2.h / 2 + 0.03, 0.022, C_BLACK);
    int.box(s2.c[0], s2.c[1] - s2.h * 0.3, s2.c[2] + 0.06, s2.w * 0.5, s2.h * 0.4, 0.05, C_DARK);   // 支架
  }
  // 司机座椅
  const zs = zA - 1.95;
  int.box(0.55, FLOOR + 0.25, zs, 0.18, 0.5, 0.18, C_DARK);
  int.box(0.55, FLOOR + 0.55, zs, 0.52, 0.1, 0.5, col('#334a66'));
  int.quad([0.3, FLOOR + 0.6, zs - 0.27], [0.8, FLOOR + 0.6, zs - 0.27], [0.8, FLOOR + 1.35, zs - 0.38], [0.3, FLOOR + 1.35, zs - 0.38], col('#334a66'), [0, 0.1, 1]);
  // 遮阳帘（卷起）
  int.tube([-1.0, WS.y1 - 0.02, zf(WS.y1) - 0.07], [1.0, WS.y1 - 0.02, zf(WS.y1) - 0.07], 0.035, 8, col('#4a4f55'));
  // 侧窗遮挡角柱
  for (const sx of [1, -1]) int.box(sx * 1.18, 2.5, zf(2.5) - 0.12, 0.08, 1.0, 0.08, C_CONSOLE);
  return {
    zA, eye: [0.55, FLOOR + 1.45, zs + 0.16], buttons: btns, screens: scr,
    master: { pos: onPanel(0.82, 0.62, 0.0), len: 0.16 }, reverser: { pos: onPanel(1.08, 0.66, 0.0), len: 0.1 },
  };
}
let shellStripe = C_BODY;

// ---------------- 门扇（实例化）：局部 x=厚度（外法线），z=宽，y=绝对高（车体局部） ----------------
function doorLeafGeo() {
  const mb = new MB(576),
    halfWidth = 0.655,
    bottom = FLOOR,
    top = DOOR_TOP - 0.01,
    winBottom = 1.854,
    winTop = 2.839,
    winHalf = 0.24,
    radius = 0.075,
    edge = col('#192329'),
    dark = col('#10191d'),
    metal = col('#b6bec1'),
    points = [];
  for (let f = 0; f < 4; f++) {
    const u = f === 0 || f === 3 ? 1 : -1,
      p = f < 2 ? 1 : -1;
    for (let m = 0; m <= 3; m++) {
      const g = ((f + m / 3) * Math.PI) / 2;
      points.push([
        u * (winHalf - radius) + radius * Math.cos(g),
        (p > 0 ? winTop - radius : winBottom + radius) + radius * Math.sin(g),
        u * (winHalf - radius) + (radius - 0.022) * Math.cos(g),
        (p > 0 ? winTop - radius : winBottom + radius) + (radius - 0.022) * Math.sin(g),
        u,
        p,
      ]);
    }
  }
  for (const f of [-1, 1]) {
    const u = [f, 0, 0],
      p = f * 0.0205,
      m = f < 0 ? EMIT.cabin : 0,
      g = (A, y, x, M, b, w = 0.001) => {
        const v = p + f * w;
        mb.quad([v, A, y], [v, A, y + M], [v, A + x, y + M], [v, A + x, y], b, u, m);
      };
    for (let A = 0; A < points.length; A++) {
      const y = points[A],
        x = points[(A + 1) % points.length],
        M = v => [p, v[5] > 0 ? top : bottom, (v[4] * halfWidth) / 2],
        b = v => [p, v[1], v[0]],
        w = v => [f * 0.025, v[3], v[2]];
      mb.quad(M(y), M(x), b(x), b(y), f < 0 ? C_INW2 : C_BODY, u, m);
      mb.quad(b(y), b(x), w(x), w(y), edge, u, m);
      if (f > 0) {
        mb.quad(w(y), w(x), [-0.025, x[3], x[2]], [-0.025, y[3], y[2]], dark, [0, 2.35 - y[3], -y[2]]);
      }
    }
    for (const sz of [-1, 1]) {
      const y = sz < 0 ? -halfWidth / 2 : halfWidth / 2 - 0.012;
      g(bottom, y, top - bottom, 0.012, dark);
      if (f > 0)
        mb.quad(
          [p, bottom, (sz * halfWidth) / 2],
          [p, top, (sz * halfWidth) / 2],
          [-p, top, (sz * halfWidth) / 2],
          [-p, bottom, (sz * halfWidth) / 2],
          dark,
          [0, 0, sz]
        );
      else {
        const x = sz * 0.28 - 0.012;
        g(2.02, x, 0.102, 0.024, metal);
        g(2.035, x + 0.004, 0.076, 0.016, C_DARK, 0.002);
      }
    }
    if (f > 0) g(1.58, -halfWidth / 2 + 0.015, 0.12, halfWidth - 0.03, C_BODY2);
    else {
      g(2.089, -winHalf + 0.006, 0.014, 2 * winHalf - 0.012, dark, 0.007);
      g(2.098, -winHalf + 0.006, 0.004, 2 * winHalf - 0.012, metal, 0.008);
      mb.quad(
        [-0.027, 2.089, -winHalf + 0.006],
        [-0.027, 2.103, -winHalf + 0.006],
        [-0.027, 2.103, winHalf - 0.006],
        [-0.027, 2.089, winHalf - 0.006],
        edge,
        [1, 0, 0]
      );
      g(bottom + 0.022, -halfWidth / 2 + 0.014, 0.122, halfWidth - 0.028, metal);
      g(bottom + 0.151, -halfWidth / 2 + 0.014, 0.006, halfWidth - 0.028, C_RUB);
      const A = (y, x, M, b, w, v) =>
        mb.tri([p - v, x, y - M], [p - v, x, y + M], [p - v, x + b, y], w, u, m);
      A(0.276, 2.481, 0.036, 0.066, C_BLACK, 0.0015);
      A(0.276, 2.486, 0.028, 0.052, C_YEL, 0.0025);
      g(2.502, 0.273, 0.022, 0.006, C_BLACK, 0.003);
      g(2.49, 0.273, 0.006, 0.006, C_BLACK, 0.003);
    }
  }
  return mb.build();
}
// ---------------- 转向架 / 轮对（实例化） ----------------
function bogieGeo(motor = true) {
  const mb = new MB(2048);
  for (const sx of [1, -1]) {
    mb.box(sx * 1.0, 0.6, 0, 0.18, 0.26, 2.9, C_DARK);
    mb.box(sx * 1.0, 0.48, 0, 0.16, 0.1, 1.0, C_DARK);
    for (const z of [-1.1, 1.1]) { mb.box(sx * 1.0, 0.42, z, 0.26, 0.24, 0.32, col('#3d4045')); mb.tube([sx * 1.0, 0.54, z - 0.22], [sx * 1.0, 0.7, z - 0.22], 0.07, 8, col('#5a5e62')); mb.tube([sx * 1.0, 0.54, z + 0.22], [sx * 1.0, 0.7, z + 0.22], 0.07, 8, col('#5a5e62')); }
    mb.tube([sx * 1.0, 0.74, 0], [sx * 1.0, 0.92, 0], 0.3, 12, C_BLACK);
    for (const z of [-0.75, 0.75]) mb.box(sx * 0.72, 0.42, z * 1.25, 0.12, 0.18, 0.14, col('#4a3a2a'));   // 制动单元
  }
  mb.box(0, 0.6, 0, 1.9, 0.22, 0.4, C_DARK);
  if (motor) for (const z of [-0.6, 0.6]) { mb.tube([-0.45, 0.42, z], [0.45, 0.42, z], 0.24, 10, col('#3a3e43')); mb.box(0.55, 0.42, z * 1.5, 0.22, 0.32, 0.42, col('#2e3135')); }
  return mb.build();
}
function wheelsetGeo() {
  const mb = new MB(1024);
  for (const sx of [1, -1]) { mb.tube([sx * 0.66, 0.42, 0], [sx * 0.8, 0.42, 0], 0.42, 16, col('#4b4f53')); mb.tube([sx * 0.645, 0.42, 0], [sx * 0.665, 0.42, 0], 0.445, 16, col('#3a3d40')); mb.box(sx * 0.73, 0.42, 0, 0.142, 0.06, 0.5, col('#6b7075')); }
  mb.tube([-0.95, 0.42, 0], [0.95, 0.42, 0], 0.08, 8, C_DARK);
  return mb.build();
}
// ---------------- 远景车厢（实例化，tint=线路色） ----------------
function farCarGeo() {
  const mb = new MB(512), tint = [];
  const add = (fn, t) => { const n0 = mb.count; fn(); for (let i = n0; i < mb.count; i++) tint[i] = t; };
  add(() => { mb.box(0, 1.25, 0, 2.78, 0.6, 19.2, C_BODY); mb.box(0, 2.9, 0, 2.75, 0.4, 19.2, C_BODY); mb.box(0, 3.45, 0, 2.5, 0.5, 19.0, C_ROOF); mb.box(0, 0.7, 0, 2.2, 0.5, 15, C_UNDER); }, 0);
  add(() => { mb.box(0, 1.67, 0, 2.8, 0.24, 19.2, [1, 1, 1]); }, 1);
  add(() => { mb.box(0, 2.32, 0, 2.79, 0.76, 19.1, C_GLASS_D); }, 0);
  const g = mb.build(); g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(tint.map(t => t || 0)), 1));
  return g;
}
// ---------------- 乘客（实例化，tint=衣服颜色） ----------------
function paxGeo(sit) { return personGeometry({sit}); }

// ---------------- 共享几何缓存（每线路色一套车体） ----------------
const GEO = new Map(); let SHARED = null;
export function trainGeos(lineHex) {
  if (GEO.has(lineHex)) return GEO.get(lineHex);
  const lc = col(lineHex); shellStripe = lc;
  const out = {};
  for (const t of ['Tc', 'Mp', 'M']) {
    const c = buildCar(t, lc);
    out[t] = { shell: indexImmutableQuads(c.shell.build()), glass: indexImmutableQuads(c.glass.build()), int: indexImmutableQuads(c.int.build()), seats: c.seats, doors: c.doors, L: c.L, cab: c.cab };
    if (t === 'Tc') {
      // The back cab body rotates 180°, so swap just the cue's UVs; share all other buffers.
      const geom = out[t].int, rear = new THREE.BufferGeometry();
      for (const [name,attr] of Object.entries(geom.attributes)) rear.setAttribute(name,name==='uv'?attr.clone():attr);
      if(geom.index) rear.setIndex(geom.index);
      const {uv,emit} = rear.attributes, [x,y] = LCD_DOOR;
      const du=(LCD_OTHER[0]-CAN.lcd[0]-x)/CAN.W, dv=-(LCD_OTHER[1]-CAN.lcd[1]-y)/CAN.H;
      for (let i=0;i<uv.count;i++) if (emit.getX(i)===EMIT.lcdSide) {
        const d=uv.getY(i)>.4?1:-1;
        uv.setXY(i,uv.getX(i)+d*du,uv.getY(i)+d*dv);
      }
      rear.boundingBox=geom.boundingBox; rear.boundingSphere=geom.boundingSphere; out[t].intRear=rear;
    }
  }
  GEO.set(lineHex, out); return out;
}
export function sharedTrainGeos() {
  if (SHARED) return SHARED;
  SHARED = { door: doorLeafGeo(), bogieM: bogieGeo(true), bogieT: bogieGeo(false), wheel: wheelsetGeo(), far: farCarGeo(), paxStand: paxGeo(false), paxSit: paxGeo(true) };
  for(const geo of Object.values(SHARED))indexImmutableQuads(geo);
  return SHARED;
}

// ---------------- 贯通道（动态几何） ----------------
const BELLOW = (() => { const r = [], hw = 1.05, y0 = 1.0, y1 = 3.3, c = 0.25; const pts = [[hw - c, y0], [hw, y0 + c], [hw, y1 - c], [hw - c, y1], [-hw + c, y1], [-hw, y1 - c], [-hw, y0 + c], [-hw + c, y0]]; return pts; })();
const PASSAGE = [[0.78, FLOOR], [0.78, 3.05], [-0.78, 3.05], [-0.78, FLOOR]];
const PASSAGE_NORMAL = [[-1,0,0],[0,-1,0],[1,0,0],[0,1,0]];
const QUAD_RING = [0,1,1,0,1,0], QUAD_NEXT = [0,0,1,0,1,1]; // outer A[r],B[r],B[r+1],A[r],B[r+1],A[r+1]
const INNER_RING = [0,1,1,0,0,1], INNER_NEXT = [0,1,0,0,1,1]; // inner reverses winding
export class Gangways {
  constructor(n = 5, segs = 6) {
    this.n = n; this.segs = segs;
    const ringN = BELLOW.length, quadsOut = n * segs * ringN, quadsIn = n * segs * 4;
    this.out = new THREE.BufferGeometry(); this.inn = new THREE.BufferGeometry();
    const mk = (g, q) => { g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q * 18), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(q * 18), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(q * 18), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(q * 12), 2)); g.setAttribute('emit', new THREE.BufferAttribute(new Float32Array(q * 6), 1)); };
    mk(this.out, quadsOut); mk(this.inn, quadsIn);
    // 颜色（折棚环纹）
    const co = this.out.attributes.color.array; let k = 0;
    for (let i = 0; i < n; i++) for (let s = 0; s < segs; s++) for (let r = 0; r < ringN; r++) for (let v = 0; v < 6; v++) { const c = s % 2 ? [0.07, 0.075, 0.08] : [0.13, 0.135, 0.14]; co[k++] = c[0]; co[k++] = c[1]; co[k++] = c[2]; }
    const ci = this.inn.attributes.color.array; k = 0;
    for (let i = 0; i < n; i++) for (let s = 0; s < segs; s++) for (let r = 0; r < 4; r++) for (let v = 0; v < 6; v++) { const c = r === 3 ? [0.32, 0.33, 0.35] : [0.78, 0.8, 0.82]; ci[k++] = c[0]; ci[k++] = c[1]; ci[k++] = c[2]; }
    this.out.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); this.inn.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  }
  // mats: 每辆车的世界矩阵；Ls: 车长
  update(mats, Ls, withInner) {
    // Shared double-precision work arrays. The mesh still contains the exact six
    // vertices of every original quad; neither segment count nor normals change.
    const sc=this._sc ||= {v:new THREE.Vector3(),m3:new THREE.Matrix3(),A:new Float64Array(24),
      B:new Float64Array(24),N:new Float64Array(24),rings:new Float64Array((this.segs+1)*24)};
    const {v,m3,A,B,N,rings}=sc,S=this.segs;
    const updateRing=(profile,inner,i)=>{
      const L=profile.length, mA=mats[i],mB=mats[i+1], geo=inner?this.inn:this.out;
      const aZ=-Ls[i]/2+(inner ? .06 : 0), bZ=Ls[i+1]/2-(inner ? .06 : 0);
      const pos=geo.attributes.position.array, norm=geo.attributes.normal.array;
      const which=inner?INNER_RING:QUAD_RING,next=inner?INNER_NEXT:QUAD_NEXT;
      let w=i*S*L*18;
      for(let r=0;r<L;r++){
        const pt=profile[r],j=r*3;
        v.set(pt[0],pt[1],aZ).applyMatrix4(mA).toArray(A,j);
        v.set(pt[0],pt[1],bZ).applyMatrix4(mB).toArray(B,j);
        if(inner)v.fromArray(PASSAGE_NORMAL[r]);else v.set(pt[0],pt[1]-2.15,0).normalize();
        v.applyMatrix3(m3).normalize().toArray(N,j);
      }
      for(let s=0;s<=S;s++){const t=s/S,b=s*L*3;for(let j=0;j<L*3;j++)rings[b+j]=A[j]+(B[j]-A[j])*t;}
      for(let s=0;s<S;s++)for(let r=0;r<L;r++){
        const r1=(r+1)%L;
        for(let h=0;h<6;h++){
          const rr=next[h]?r1:r, idx=((s+which[h])*L+rr)*3,nn=(inner?r:rr)*3;
          pos[w]=rings[idx];norm[w++]=N[nn];pos[w]=rings[idx+1];norm[w++]=N[nn+1];pos[w]=rings[idx+2];norm[w++]=N[nn+2];
        }
      }
    };
    for(let i=0;i<this.n;i++){m3.getNormalMatrix(mats[i]);updateRing(BELLOW,false,i);if(withInner)updateRing(PASSAGE,true,i);}
    this.out.attributes.position.needsUpdate = true; this.out.attributes.normal.needsUpdate = true;
    if (withInner) { this.inn.attributes.position.needsUpdate = true; this.inn.attributes.normal.needsUpdate = true; }
  }
  dispose() { this.out.dispose(); this.inn.dispose(); }
}
