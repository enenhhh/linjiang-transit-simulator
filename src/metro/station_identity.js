// 装修与运营分离：图箱压在实体墙/电梯固定侧壁上，柱饰沿用原柱脚；不在通道中增加可穿模的独立展柜。
// 所有饰面并入现有 misc + sign 批次。全线网只有一张公用底图，本站红圈用独立小面片定位。
import * as THREE from 'three';
import { MB, FONT, col, frameOf, fbox, pinyin } from './render_util.js';
import { StationWalk } from './walk.js';
import { GRID } from './diagram_layout.js';
import { SHEET, diagramLabels, drawDiagram, RAILS } from './diagram.js';
import { railHubFor } from '../rail_hubs.js';

const white = [1, 1, 1], ink = col('#192d3f'), steel = col('#7c909e'), pin = col('#f52e19');
const uniforms = {
  heritage: ['#952e22', '#174344', '#dfa95d', '#fff5dc', '#dac6a9', '#ffd482'],
  rail: ['#d9e3e9', '#143753', '#c8a168', '#ecf4fa', '#c7d3db', '#ccf6ff'],
  air: ['#e0f2f7', '#075276', '#00b4cc', '#effaff', '#cbdee6', '#b4fbff'],
  campus: ['#ebe5d8', '#154555', '#c48b54', '#f6efe0', '#ddd6bf', '#ffebbc'],
};
const profiles = {
  鼓楼: ['heritage', '古城 · 钟鼓'], 南门: ['heritage', '古城 · 南门'], 西门: ['heritage', '古城 · 西门'], 东门: ['heritage', '古城 · 东门'],
  科教园: ['campus', '大学城 · 科教园'], 理工大学: ['campus', '大学城 · 理工大学'], 学府桥: ['campus', '大学城 · 学府桥'],
  机场: ['air', '空港 · 高架站'], 机场航站楼: ['air', '空港 · 航站楼'],
};

export function stationLook(city, S) {
  const hub = railHubFor(city, S.id);
  const [kind, title] = profiles[S.name] || (hub ? ['rail', hub.name] : []);
  const entry = S.entrances.find(e => e.railName && !e.closed);
  const result = { name: S.name, kind: kind || 'local', title, hub, entry, lines: S.lines.slice().sort((a, b) => a - b) };
  if (kind) {
    const [body, base, trim, wall, roof, lamp] = uniforms[kind].map(col);
    Object.assign(result, { body, base: kind === 'rail' && hub?.accent ? col(hub.accent) : base, trim, wall, roof, lamp });
  }
  return result;
}

export function networkTexture(M) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536; canvas.height = Math.round(canvas.width * SHEET.h / SHEET.w);
  const ctx = canvas.getContext('2d', { alpha: false }), labels = diagramLabels(M);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const refresh = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / SHEET.w, canvas.height / SHEET.h); ctx.translate(0, -SHEET.top);
    drawDiagram(ctx, labels); tex.needsUpdate = true;
  };
  refresh();
  return { mat, refresh, dispose() { tex.dispose(); mat.dispose(); } };
}

// 车站主题长卷：分别绘制城市列车、古城斗拱、飞行、翻卷书页。标注取自接驳枢纽和站厅开放出口。
function mural(g, w, h, I) {
  g.scale(w / 680, h / 260);
  const { kind, name, hub, title, entry } = I;
  const old = kind === 'heritage', air = kind === 'air', campus = kind === 'campus';
  const dark = old ? '#093538' : air ? '#103654' : campus ? '#193940' : '#112941';
  const light = old ? '#f7d39c' : campus ? '#ecbc7c' : '#9addec';
  const accent = old ? '#993b23' : air ? '#2096b8' : campus ? '#967f5d' : hub?.accent || '#166380';
  const rect = (x, y, ww, hh, c) => { g.fillStyle = c; g.fillRect(x, y, ww, hh); };
  const path = (pts, c, lw = 0) => {
    g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1)) g.lineTo(...p);
    if (lw) { g.strokeStyle = c; g.lineWidth = lw; g.stroke(); }
    else { g.closePath(); g.fillStyle = c; g.fill(); }
  };
  const circle = (x, y, r, c) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
  const gr = g.createLinearGradient(10, 190, 770, 0); gr.addColorStop(0, dark); gr.addColorStop(.45, dark); gr.addColorStop(1, accent);
  rect(0, 0, 680, 260, gr);
  // 层叠远山、江岸与极细水纹。
  if (kind !== 'local') {
    circle(559, 95, 61, old ? '#df8155' : '#ffffff24');
    for (let k = 0; k < 2; k++) {
      const pts = [[243, 230]];
      for (let n = 0; n <= 27; n++) pts.push([250 + n * 16, 160 + 19 * k + 19 * Math.cos(n * .66 + k * 4) + 7 * Math.sin(n * 1.78) - n * 2.1]);
      path([...pts, [680, 230]], k ? '#ffffff12' : '#ffffff17');
    }
    for (let k = 0; k < 5; k++) rect(330 + 20 * (k % 3), 221 + 5 * k, 260 + k * 14, 1.5, '#edfcff50');
  }
  if (old) {
    const gate = (x, y, s, tiers) => {
      g.save(); g.translate(x, y); g.scale(s, s);
      rect(-85, -23, 170, 23, '#d3a16a');
      rect(-90, -28, 180, 6, light);
      circle(0, -8, 11, dark); rect(-11, -8, 22, 9, dark);
      for (let k = 0; k < tiers; k++) {
        const z = 1 - .17 * k, b = -28 - k * 43;
        rect(-62 * z, b - 28, 124 * z, 28, '#852d16');
        for (let j = -3; j <= 3; j++) {
          rect((18 * j - 5) * z, b - 22, 11 * z, 20, '#f9c476');
          rect(18 * j * z, b - 22, 2.2 * z, 20, dark);
        }
        rect(-71 * z, b - 32, 142 * z, 6, light);
        const edge = [[-98 * z, b - 42], [-74 * z, b - 41], [-44 * z, b - 47], [-33 * z, b - 55], [33 * z, b - 55], [44 * z, b - 47], [74 * z, b - 41], [98 * z, b - 42]];
        path([...edge, [79 * z, b - 31], [-79 * z, b - 31]], dark); path(edge, light, 2);
      }
      g.restore();
    };
    gate(366, 219, .59, 1); gate(630, 219, .7, 1); gate(508, 221, 1, name === '鼓楼' ? 3 : 2);
    for (let i = 0; i < 3; i++) path([[310 + i * 52, 57 + i * 6], [317 + i * 52, 62 + i * 6], [326 + i * 52, 55 + i * 6]], light, 2);
  } else if (air) {
    for (let i = 0; i < 4; i++) path([[287, 206 + i * 4], [428, 175 + i * 5], [506, 144 + i * 4]], '#95e5ef88', 1.8);
    g.save(); g.translate(530, 108); g.rotate(-.34);
    path([[-117, -8], [-96, -9], [-67, 6], [-22, 3], [-68, -63], [-52, -63], [27, -2], [93, -2], [112, 6], [122, 14], [109, 19], [30, 21], [-44, 77], [-61, 77], [-21, 20], [-66, 18], [-97, 31], [-114, 29], [-93, 12]], '#f9ffff');
    path([[-80, 15], [112, 15], [104, 19], [-70, 18]], '#3b9cc4'); g.restore();
  } else if (campus) {
    for (const s of [-1, 1]) {
      g.save(); g.translate(512, 208); g.scale(s, 1);
      for (let k = 0; k < 4; k++) path([[0, 0], [49, -39 - k * 12], [122 - k * 6, -52 - k * 21], [133 - k * 7, -41 - k * 19], [56, -31 - k * 11]], k % 2 ? light : '#fdefcd');
      g.restore();
    }
    path([[510, 158], [510, 74], [529, 50], [529, 141]], '#fffcde');
    path([[499, 145], [473, 115], [461, 44], [485, 70]], light);
  } else {
    for (let i = 0; i < 13; i++) {
      const x = 342 + i * 27, y = 135 - ((i * 47 + 21) % 84);
      rect(x, y, 20, 172 - y, '#d6effd39');
      for (let k = y + 8; k < 135; k += 13) rect(x + 4, k, 11, 2, '#e0f5ff70');
    }
    path([[286, 218], [684, 202]], light, 3); path([[276, 222], [686, 210]], light, 1.8);
    // 流线车头、透视车窗与双腰线。
    g.beginPath(); g.moveTo(684, 80); g.lineTo(478, 105); g.bezierCurveTo(425, 110, 364, 156, 325, 185);
    g.quadraticCurveTo(291, 211, 356, 207); g.lineTo(684, 191); g.closePath(); g.fillStyle = '#f7fbff'; g.fill();
    path([[382, 149], [423, 121], [479, 125], [454, 148]], '#15324b');
    path([[476, 121], [684, 99], [684, 139], [454, 157]], '#1d3a55');
    for (let i = 0; i < 6; i++) path([[487 + i * 32, 123 - i * 3.5], [503 + i * 32, 121 - i * 3.5], [503 + i * 32, 144 - i * 3], [487 + i * 32, 146 - i * 3]], '#799baa');
    path([[361, 191], [684, 157], [684, 166], [382, 195]], accent);
    path([[315, 199], [684, 174], [684, 183], [320, 203]], '#44647a');
  }
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillStyle = light; g.font = '700 15px Arial,sans-serif'; g.fillText('LINJIANG     /     METRO', 30, 46);
  g.fillStyle = '#fff'; g.font = '700 54px ' + FONT; g.fillText(name, 26, 118, 273);
  g.fillStyle = light; g.font = '500 19px ' + FONT; g.fillText(pinyin(name), 30, 149, 265);
  const sub = entry ? entry.label + '   ' + entry.railName : title;
  if (sub && kind !== 'local') { g.fillStyle = '#fff'; g.font = '700 22px ' + FONT; g.fillText(sub, 29, 186, 284); }
  for (let i = 0; i < I.lines.length; i++) {
    const id = I.lines[i], x = 30 + 80 * i;
    rect(x, 207, 72, 28, RAILS.find(l => l.id === id).color); g.fillStyle = '#fff'; g.font = '700 17px ' + FONT;
    g.fillText(id + '号线', x + 7, 228, 58);
  }
}

function plaque(g, w, h, I) {
  const old = I.kind === 'heritage';
  g.fillStyle = old ? '#14353a' : '#16344d'; g.fillRect(0, 0, w, h);
  g.strokeStyle = old ? '#ffe3a2' : '#8bcedc'; g.lineWidth = 2; g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = old ? '#ffdda3' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const size = Math.min(44, 166 / I.name.length); g.font = '700 ' + size + 'px ' + FONT;
  [...I.name].forEach((ch, j) => g.fillText(ch, w / 2, h / 2 + (j - (I.name.length - 1) / 2) * size));
  if (old) { g.fillStyle = '#ca5338'; g.fillRect(w * .4, h - 26, w * .2, w * .2); }
}

function quad(B, F, uv, l, b, r, t, offset, emit = 1) {
  const at = (x,y) => F.W(offset, -x, y);
  B.quad(at(l, b), at(r, b), at(r, t), at(l, t), white, F.F, emit,
    [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
}

export function prepareStation(B, info, S, LA) {
  const I = stationLook(LA.city, S), atlas = info.atlas;
  // 检查所有图箱和广告的乘客侧空间；仅在建站时使用，避免污染玩家带地形高度的步行缓存。
  I.walk = new StationWalk(LA, S.id, LA.city);
  I.cover = atlas.add(512, 56, (g, w, h) => {
    g.fillStyle = '#10324a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '700 28px ' + FONT;
    g.fillText('地铁线网图', 11, 27);
    g.textAlign = 'right'; g.fillStyle = '#fcceb8'; g.font = '700 25px ' + FONT;
    g.fillText('本站  ' + S.name, w - 12, 27, w * .6);
  });
  if (I.body) {
    I.mural = atlas.add(680, 260, (g, w, h) => mural(g, w, h, I));
    I.plaque = atlas.add(84, 208, (g, w, h) => plaque(g, w, h, I));
  }
  B.diagram = new MB(64);
  info.networkBoards = []; info.stationTheme = I.kind;
  return I;
}

function readable(I, F, dx, y, level) {
  if (!I.walk) return true;
  return [1.7, 1.22, 2.3, .85].some(d => [0, .42, -.42].some(a => {
    const [x, z] = F.P(.066 + d, -dx - a);
    const c = I.walk.stand(x, z, y)?.cell;
    return c?.level === level && c.kind !== 'stairs' && c.kind !== 'esc';
  }));
}

// 以墙面中心为原点：局部 +u 向观者，-v 是读者的右手。镜像站台和不同朝向的站厅复用同一张图。
function networkBoard(B, info, I, F, floor, level, lineId, type, w, dx = 0) {
  if (type === 'lift' && !readable(I, F, dx, floor, level)) return;
  const half = w * .5, h = w * SHEET.h / SHEET.w, b = floor + (type === 'lift' ? .36 : .44);
  const top = b + h + w * .1094, off = .06;
  fbox(B.misc, F, 0, off, -half - .046 - dx, half + .046 - dx, b - .046, top + .046, I.base || ink);
  quad(B.sign, F, I.cover, dx - half, b + h, dx + half, top, off + .006);
  quad(B.diagram, F, [0, 0, 1, 1], dx - half, b, dx + half, b + h, off + .006);
  const [cx, cy] = GRID[I.name], x = dx - half + w * cx / SHEET.w, y = b + h * (1 - (cy - SHEET.top) / SHEET.h);
  const polar = (a, r) => F.W(off + .012, -x - Math.cos(a) * r * w / SHEET.w, y + Math.sin(a) * r * w / SHEET.w);
  for (let j = 0; j < 12; j++) {
    const a = j * Math.PI / 6, next = a + Math.PI / 6;
    B.misc.quad(polar(a, 15), polar(a, 23), polar(next, 23), polar(next, 15), pin, F.F, 9);
  }
  info.networkBoards.push({ lineId, level, type, position: F.W(off + .006, -dx, b + h / 2), facing: F.F, w });
}

// 电梯两侧固定玻璃墙；沿墙贴合，不侵入正面出入口，且保持 2.17 m 以上无障碍标识可见。
export function liftBoards(B, info, I, v) {
  if (v.purpose !== 'platform' || !GRID[I.name]) return;
  for (const a of [-1, 1]) {
    const h = v.h + a * Math.PI / 2;
    const F = frameOf(v.from.x + 1.10 * Math.sin(h), v.from.z + 1.10 * Math.cos(h), h);
    networkBoard(B, info, I, F, v.from.y, 'concourse', v.lineId, 'lift', 1.84);
    networkBoard(B, info, I, F, v.to.y, 'platform', v.lineId, 'lift', 1.84);
  }
}

// 站厅横向长卷，占墙 8.0 m。外层传入的是已裁掉通道、竖井、交叉厅的连续实体墙片段。
export function hallGallery(B, info, I, F, y, lid, nameUV) {
  if (!GRID[I.name] || !readable(I, F, -2.72, y, 'concourse')) return;
  const m = B.misc;
  if (I.mural) {
    fbox(m, F, -.012, .054, -4, 4, y + .28, y + 2.84, I.base);
    quad(B.sign, F, I.mural, -1.48, y + .44, 3.88, y + 2.63, .065);
    for (const a of [.36, 2.74]) fbox(m, F, .054, .08, -4, 4, y + a - .023, y + a + .023, I.trim, 9);
  } else {
    fbox(m, F, .006, .055, -3.86, 1.25, y + 1.18, y + 2.04, steel);
    quad(B.sign, F, nameUV, -1.22, y + 1.22, 3.83, y + 2.00, .069);
  }
  networkBoard(B, info, I, F, y, 'concourse', lid, 'wall', 2.32, -2.72);
}

// 柱脚不超出原有 0.74 m 范围。斗拱、分叉梁和灯槽都在乘客头顶以上。
export function dressColumn(B, I, F, u, v, y, top) {
  const m = B.misc, old = I.kind === 'heritage';
  const collar = (a, b, wy, wz, c, emit = 0) => fbox(m, F, u - wy, u + wy, v - wz, v + wz, a, b, c, emit, 4);
  collar(y, y + .22, .37, .37, old ? ink : I.base);
  collar(y + .22, y + .255, .362, .362, I.trim, 9);
  collar(top - .57, top - .51, .362, .362, I.trim, 9);
  // 两面嵌字，顺客流方向重复站名。
  for (const sd of [-1, 1]) {
    const [x, z] = F.P(u + sd * .355, v);
    const board = frameOf(x, z, F.h + (sd < 0 ? Math.PI : 0));
    quad(B.sign, board, I.plaque, -.207, y + 1.05, .207, y + 2.11, .005);
  }
  if (old) {
    collar(top - .49, top - .36, .48, .48, I.base);
    collar(top - .36, top - .28, .64, .54, I.trim);
    collar(top - .28, top - .15, .80, .60, I.body);
    collar(top - .15, top - .02, 1.05, .67, I.base);
    for (const sd of [-1, 1]) {
      fbox(m, F, u - .22, u + .22, v + sd * .356, v + sd * .365, y + 2.03, y + 2.51, I.lamp, 9);
      fbox(m, F, u - .25, u + .25, v + sd * .357, v + sd * .378, y + 2.49, y + 2.55, I.base);
    }
  } else {
    for (const sd of [-1, 1]) {
      m.beam(F.W(u, v + sd * .24, top - .65), F.W(u, v + sd * 1.34, top - .10), .26, .15, I.base);
      m.beam(F.W(u, v + sd * .22, top - .67), F.W(u, v + sd * 1.25, top - .15), .28, .035, I.trim, 9);
      fbox(m, F, u + sd * .358, u + sd * .368, v - .03, v + .03, y + .26, y + 1.03, I.base);
    }
    collar(top - .11, top - .018, .39, 1.48, I.base);
  }
}

// 只在已有的两根柱之间加横梁，两端和中间都须避开扶梯、换乘井与竖向净空。
export function crossbeam(B, I, F, u, top, W = 3.6) {
  const m = B.misc, old = I.kind === 'heritage';
  const span = (v, z, d, w, c, e = 0) => fbox(m, F, u - w / 2, u + w / 2, -v, v, top - z - d, top - z, c, e, 4);
  if (old) {
    span(W + .85, .03, .15, .29, I.body);
    span(W - .62, .18, .10, .21, I.base);
    span(W - .64, .28, .02, .15, I.trim, 9);
    for (const s of [-1,1]) {
      const v = 1.85 * s;
      fbox(m, F, u - .16, u + .16, v - .16, v + .16, top - .61, top - .28, I.lamp, 6);
      for (const z of [.61, .32]) fbox(m, F, u - .2, u + .2, v - .20, v + .20, top - z - .037, top - z, I.base);
    }
  } else {
    for (const a of [-.16, .16]) fbox(m, F, u + a - .035, u + a + .035, -W, W, top - .105, top - .03, I.base, 0, 4);
    span(W, .055, .027, .23, I.lamp, 6);
  }
}
