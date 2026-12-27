// 站牌、雨棚檐口、地面分区共用一个 160 × 256 图集格。动态到站屏单独刷新，
// 不为每个站牌/候车区新增纹理、材质和 draw call。
import { hex } from './city_geo.js';
import { serviceText } from './bus_fit.js';
import { stopDirection } from './stop_zones.js';

const font = '"Noto Sans SC Variable","Microsoft YaHei","PingFang SC",sans-serif';
export function paintStopBoard(g, x, y, st, lines, allStops) {
  const z = st.zone, bg = z.color, paper = '#f8fbff', ink = '#132f44';
  const row = z.lines.map(id => lines[id]);
  const key = z.unload ? '下客' : z.label || '公交';
  const draw = (text, cx, cy, w, fs, color, weight = 700) => {
    g.font = weight + ' ' + fs + 'px ' + font; g.fillStyle = color;
    g.fillText(text, x + cx, y + cy, w);
  };
  const box = (x0, y0, w, h, color) => { g.fillStyle = color; g.fillRect(x+x0, y+y0, w, h); };
  g.textAlign = 'center'; g.textBaseline = 'middle';
  box(0, 0, 160, 256, bg);
  // 两面檐口看得到本站名和分区；线路号朝车道，背面朝人行道。
  box(2, 2, 30, 21, paper);
  draw(key, 17, 12, 27, 14, bg, 900);
  draw(st.name, 96, 12, 117, 16, paper, 800);
  box(0, 26, 160, 23, paper);
  const names = row.map(l => z.drop.has(l.id) && !z.unload ? l.name + '↓' : l.name);
  draw(names.join(' · '), 80, 37, 151, 14, ink, 800);
  // 可复用的站台地面导向标。
  draw(z.unload ? '只下客' : z.label + '候车', 80, 72, 106, 25, paper, 900);
  // 近读信息板：线路分行展示开往方向、首末班；终点不显示下一趟或运营时间。
  box(0, 96, 160, 160, paper);
  box(0, 96, 160, 25, bg);
  draw(st.name, 80, 108, 150, 16, paper);
  draw(z.unload ? '本站只下客 · 请勿上车' : (z.label ? z.label + '候车  ·  ' : '') +
    (st.oneWay ? '单向停靠' : '方向及首末班'), 80, 131, 151, 11, bg);
  const pitch = Math.min(34, 112 / Math.max(1, row.length));
  row.forEach((l, i) => {
    const cy = 141 + (i + .5) * pitch;
    const { drop, destination } = stopDirection(st, l, allStops);
    if (i % 2 === 0) box(3, cy - pitch / 2, 154, pitch, '#e4eef5');
    const color = typeof l.color === 'number' ? '#' + l.color.toString(16).padStart(6, '0') : l.color || bg;
    box(6, cy - 8, 3, 16, color);
    draw(l.name + (l.pilotExpress ? ' 试点' : ''), 34, cy, 46, 13, ink, 800);
    if (drop) draw('终点 · 只下客', 106, cy, 89, 11, '#913523');
    else {
      draw(destination, 106, cy - 5.5, 91, 11, ink);
      draw(serviceText(l), 106, cy + 5.5, 91, 9, '#385468', 500);
    }
  });
}

// 普通站一根双面立杆。大站分段延展雨棚，后壁布置独立站牌，地面保留无障碍通行缝；
// BRT 保留原站台、檐口和闸机，不在半高安全门、通道中央插立杆。
export function buildZoneFront(st, z, P, g, glass, sb, c, ag, ac) {
  const a = z.along, h = st.h, color = hex(z.color), steel = hex('#596878'), light = hex('#e9edf2');
  const box = (l, b, y, w, height, len, col, geo = g) => {
    const p = P(l, b); geo.box(p[0], y, p[1], w, height, len, h, col);
  };
  const band = (from, to) => {
    const dv = (c.v1 - c.v0) / 256;
    return { u0: c.u0, u1: c.u1, v0: c.v1 - to * dv, v1: c.v1 - from * dv };
  };
  const face = (builder, cell, l, b, yaw, y, width, height, off) => {
    const [x, zz] = P(l,b), nx = Math.sin(yaw), nz = Math.cos(yaw);
    const cx = x + nx * off, cz = zz + nz * off, dx = nz * width / 2, dz = -nx * width / 2;
    builder.quad([cx-dx,y,cz-dz], [cx+dx,y,cz+dz], [cx+dx,y+height,cz+dz], [cx-dx,y+height,cz-dz],
      [cell.u0,cell.v0], [cell.u1,cell.v0], [cell.u1,cell.v1], [cell.u0,cell.v1], [1,1,1], [nx,0,nz]);
  };
  const road = h + Math.PI / 2, wall = z.count > 1 || z.hub || st.brt;
  if (!st.brt && wall) {
    const wide = z.hub, L = Math.min(7.8, z.pitch) - .08, y = wide ? 3.42 : 3.06;
    box(a, .05, .15, 3.5, .08, z.pitch, hex('#c4c1b8'));
    box(a, .05, y, 3.22, .16, L, light);
    box(a, .05, y + .16, 3.25, .06, L, steel);
    box(a, 1.32, .42, .05, y - .77, L - .77, hex('#a6d1e4'), glass);
    box(a, 1.32, .4, .07, .09, L - .72, steel);
    for (const d of [-1,1]) {
      const l = a + d * (L / 2 - .34);
      box(l, 1.32, .23, .16, y - .23, .16, steel);
      box(l, .05, y - .14, 3.22, .14, .16, steel);
      box(l, 1.32, .23, .2, .48, .2, color);
    }
    // 座椅与信息牌并排；候车人不必挤在座椅和立杆之间。
    box(a + 1.0, .96, .64, .47, .08, 3.65, hex('#ab7142'));
    for (const d of [-1,1]) box(a + 1.0 + d * 1.48, .96, .23, .38, .41, .11, steel);
    box(a, -.32, y-.07, .17, .07, 4.8, light);
    box(a, -1.5, y - .56, .16, .74, L, color);
    box(a, 1.59, y - .56, .16, .74, L, color);
    face(sb, band(1,24), a + L * .22, -1.5, road, y - .51, L * .52, .64, .09);
    face(sb, band(27,48), a - L * .26, -1.5, road, y - .51, L * .44, .64, .09);
    face(sb, band(1,24), a - L * .22, 1.59, road + Math.PI, y - .51, L * .52, .64, .09);
    face(sb, band(27,48), a + L * .26, 1.59, road + Math.PI, y - .51, L * .44, .64, .09);
  } else if (st.brt && (z.count > 1 || z.hub)) {
    box(a, -.94, 3.12, .12, .74, 6.88, color);
    face(sb, band(1,24), a+1.6, -.94, road, 3.16, 3.51, .64, .075);
    face(sb, band(27,48), a-1.8, -.94, road, 3.16, 3.10, .64, .075);
    face(sb, band(1,24), a-1.6, -.94, road + Math.PI, 3.16, 3.51, .64, .075);
    face(sb, band(27,48), a+1.8, -.94, road + Math.PI, 3.16, 3.10, .64, .075);
  }
  if (z.count > 1 || z.hub) {
    const level = st.brt ? .354 : .234, curb = st.brt ? -1.36 : -1.57;
    box(a, curb, level, .12, .015, z.pitch - .32, color);
    const [x, zz] = P(a, -.86), cell = band(51, 92);
    sb.decal(x, zz, road, .61, 2.4, level + .009, [cell.u0,cell.v0,cell.u1,cell.v1]);
  }
  const l = wall ? a - 2.26 : 4.82, b = st.brt ? .94 : wall ? 1.09 : -.5;
  const w = wall ? 1.39 : 1.16, y = st.brt ? .88 : wall ? .52 : .86, body = w, display = .59 * w;
  if (wall) {
    box(l, b, y - .05, .16, body + display + .13, w+.10, steel);
    box(l, b, st.brt ? .35 : .23, .12, y - (st.brt ? .35 : .23), .48, steel);
  } else {
    box(l, b, .2, .13, y-.2, .13, steel);
    box(l, b, y-.05, w+.10, body + display + .13, .16, steel);
  }
  for (const yaw of [wall ? road : h, (wall ? road : h) + Math.PI]) {
    face(sb,band(96,256),l,b,yaw,y,w,body,.09);
    if (ag && ac) face(ag,ac,l,b,yaw,y+body+.03,w,display,.09);
  }
}
