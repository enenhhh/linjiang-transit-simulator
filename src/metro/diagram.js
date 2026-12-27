// 站内线网灯箱和查看器使用同一图纸。只在生成纹理或用户拖动查看器时绘制，不进入逐帧循环。
import { METRO_LINES } from '../city_metro.js';
import { AIRPORT_FAST_NAMES, AIRPORT_LINE } from './airport10.js';
import { GRID, RAIL_SHAPES } from './diagram_layout.js';
import { FONT } from './render_util.js';

export const SHEET = { w: 2180, top: 232, h: 1820 };
export const RAILS = METRO_LINES.map(({ id, color, st }) => ({
  id, color, stops: st.filter(q => q[3] !== 'D').map(q => q[0]), d: RAIL_SHAPES[id],
}));
const colors = Object.fromEntries(RAILS.map(l => [l.id, l.color]));
const transfer = '#153248', white = '#fff', muted = '#526a79', expressColor = colors[AIRPORT_LINE];
export const MAP_STATIONS = Object.entries(GRID).map(([name, [x, y, tx, ty, size]]) => ({
  name, x, y, tx, ty, size, express: AIRPORT_FAST_NAMES.includes(name),
  lines: RAILS.filter(l => l.stops.includes(name)).map(l => l.id),
  ends: RAILS.filter(l => l.stops[0] === name || l.stops.at(-1) === name).map(l => l.id),
}));

// 保留地铁站名；副标只取实际接驳信息，不将 4、10 号线的两个机场站画成站内换乘。
export function stationSubtitle(S) {
  if (S.name === '机场') return '4号线 · 高架站';
  if (S.name === '机场航站楼') return '临江机场';
  const name = S.entrances?.find(e => e.railName)?.railName;
  return name !== S.name ? name || '' : '';
}
export function diagramLabels(M) {
  return new Map(M.stations.map(s => [s.name, stationSubtitle(s)]).filter(([, label]) => label));
}
function dot(g, x, y, r, fill, stroke, width) {
  g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
}
function diamond(g, x, y, r, fill, edge) {
  g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
  g.fillStyle = fill; g.fill();
  if (edge) { g.strokeStyle = white; g.lineWidth = 1.6; g.stroke(); }
}

export function drawDiagram(g, labels, { here, line = 0, scale = 1 } = {}) {
  g.save(); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineJoin = g.lineCap = 'round';
  const drawLine = l => {
    if (!l.d) return;
    const path = l.path ||= new Path2D(l.d);
    if (l.id === AIRPORT_LINE || l.id === line) { g.strokeStyle = white; g.lineWidth = 16; g.stroke(path); }
    g.strokeStyle = l.color; g.lineWidth = line === l.id ? 13 : 11; g.stroke(path);
  };
  g.globalAlpha = line ? .18 : 1;
  for (const l of RAILS) if (l.id !== line) drawLine(l);
  g.globalAlpha = 1;
  if (line) drawLine(RAILS.find(l => l.id === line));
  const [x, y] = GRID.机场, [u, v] = GRID.机场航站楼;
  g.beginPath(); g.moveTo(x, y); g.lineTo(u, v); g.strokeStyle = muted;
  g.lineWidth = 3; g.setLineDash([3, 5]); g.stroke(); g.setLineDash([]);
  for (const s of MAP_STATIONS) {
    const { lines, x, y, express } = s;
    g.globalAlpha = !line || lines.includes(line) || s.name === here ? 1 : .46;
    const exchange = lines.length > 1;
    if (exchange) dot(g, x, y, 10.3, white, transfer, 3.3);
    else if (!express) dot(g, x, y, 6, white, colors[lines[0]], 2.5);
    if (express) diamond(g, x, y, exchange ? 6.3 : 9.8, expressColor, !exchange);
    else if (exchange && lines.includes(AIRPORT_LINE)) dot(g, x, y, 4.2, expressColor);
  }
  g.globalAlpha = 1;
  if (here && GRID[here]) {
    const [cx, cy] = GRID[here], r = Math.min(40, Math.max(15.5, 8 / scale));
    dot(g, cx, cy, r, null, white, Math.max(6, 5 / scale));
    dot(g, cx, cy, r, null, '#ed3729', Math.max(3.5, 3 / scale));
  }
  for (const { name, tx, ty, size, lines, ends } of MAP_STATIONS) {
    const current = name === here;
    g.globalAlpha = !line || lines.includes(line) || current ? 1 : .47;
    g.font = (size === 18 && !current ? '500 ' : '700 ') + size + 'px ' + FONT;
    g.lineWidth = 4; g.strokeStyle = white; g.strokeText(name, tx, ty);
    g.fillStyle = current ? '#c63427' : lines.length === 1 && lines[0] === AIRPORT_LINE ? expressColor : transfer;
    g.fillText(name, tx, ty);
    const subtitle = labels.get(name);
    if (subtitle) {
      g.font = '600 14px ' + FONT; g.fillStyle = muted;
      g.lineWidth = 3; g.strokeText(subtitle, tx, ty + 19); g.fillText(subtitle, tx, ty + 19);
    }
    for (let j = 0; j < ends.length; j++) {
      const n = ends[j], x = (name==='锦江里'||name==='万象城') ? tx-30 : tx + size * name.length + 5 + j * 27;
      g.fillStyle = colors[n]; g.fillRect(x, ty - 16, 23, 19);
      g.font = '700 14px Arial,sans-serif'; g.fillStyle = white; g.textAlign = 'center';
      g.fillText(n, x + 11.5, ty - 1.5); g.textAlign = 'left';
    }
  }
  g.restore();
}
