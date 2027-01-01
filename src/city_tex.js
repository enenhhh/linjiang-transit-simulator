import { ROAD_ARROW_CELLS } from './lane_rules.js';
import { paintStopBoard } from './stop_zone_render.js';
import { loopDirection } from './bus_directions.js';
// 程序化 CanvasTexture：沥青、立面、窗灯、路面标识、数字屏、站牌
import {finishWindows} from './window_finish.js';
import * as THREE from 'three';
import { serviceText, lineInService } from './bus_fit.js';
import { busHeadway } from './bus_service.js';
import { displayStopLines } from './bus_line_order.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function asphaltTexture() {
  const [c, g] = canvas(512, 512), r = rng(7);
  g.fillStyle = '#4a4b4f'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26000; i++) {
    const v = 50 + r() * 60 | 0; g.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + r() * 0.4})`;
    g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  for (let i = 0; i < 14; i++) { // 修补块/油渍
    g.fillStyle = `rgba(${20 + r() * 30},${20 + r() * 30},${25 + r() * 30},0.18)`;
    g.beginPath(); g.ellipse(r() * 512, r() * 512, 10 + r() * 50, 6 + r() * 30, r() * 3, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(25,25,28,0.5)'; g.lineWidth = 1;
  for (let i = 0; i < 10; i++) { g.beginPath(); let x = r() * 512, y = r() * 512; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  return tex(c);
}

// 老城区旧路面：更暗、龟裂、补丁、石板痕迹
export function oldAsphaltTexture() {
  const [c, g] = canvas(512, 512), r = rng(19);
  g.fillStyle = '#3d3b39'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 30000; i++) { const v = 40 + r() * 50 | 0; g.fillStyle = `rgba(${v + 4},${v},${v - 3},${0.3 + r() * 0.4})`; g.fillRect(r() * 512, r() * 512, 1 + r() * 3, 1 + r() * 3); }
  for (let i = 0; i < 26; i++) { const v = 55 + r() * 30 | 0; g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.5)`; g.fillRect(r() * 512, r() * 512, 20 + r() * 70, 14 + r() * 40); }
  g.strokeStyle = 'rgba(15,14,13,0.75)'; g.lineWidth = 1.4;
  for (let i = 0; i < 40; i++) { g.beginPath(); let x = r() * 512, y = r() * 512; g.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 34; y += (r() - 0.5) * 34; g.lineTo(x, y); } g.stroke(); }
  return tex(c);
}

export function pavingTexture() {
  const [c, g] = canvas(256, 256), r = rng(11);
  g.fillStyle = '#8f8c86'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const v = 130 + r() * 30 | 0; g.fillStyle = `rgb(${v},${v - 3},${v - 8})`; g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
  }
  return tex(c);
}

export function grassTexture() {
  const [c, g] = canvas(256, 256), r = rng(5);
  g.fillStyle = '#4f7a35'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${40 + r() * 60 | 0},${90 + r() * 70 | 0},${30 + r() * 30 | 0},0.5)`; g.fillRect(r() * 256, r() * 256, 1, 2 + r() * 3); }
  return tex(c);
}

// 立面：style 'glass' | 'res' | 'factory'。一块 = 4 窗 × 4 层
export function facadeTextures(style, seed) {
  const W = 256, H = 256, r = rng(seed);
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  if (style === 'glass') {
    g.fillStyle = '#d8dde2'; g.fillRect(0, 0, W, H);
    for (let fy = 0; fy < 4; fy++) for (let fx = 0; fx < 4; fx++) {
      const x = fx * 64 + 3, y = fy * 64 + 8, w = 58, h = 50;
      const v = 60 + r() * 40 | 0; const grd = g.createLinearGradient(x, y, x + w, y + h);
      grd.addColorStop(0, `rgb(${v},${v + 30},${v + 60})`); grd.addColorStop(1, `rgb(${v + 50},${v + 80},${v + 110})`);
      g.fillStyle = grd; g.fillRect(x, y, w, h);
      if (r() < 0.45) {
        const level=r(), warmth=r(); // same seed draws as before, the day façade is unmodified
        if (level>.17) {
          const k=97+Math.round(level*91);
          ge.fillStyle=`rgb(${k},${Math.round(k*(.78+.18*warmth))},${Math.round(k*(.58+.35*warmth))})`;
          ge.fillRect(x+2,y+2,w-4,h-5);
          ge.fillStyle='rgba(0,0,0,.33)'; ge.fillRect(x+2,y+h*.64,w-4,h*.30);
        }
      }
    }
  } else if (style === 'res') {
    g.fillStyle = '#e8e0d2'; g.fillRect(0, 0, W, H);
    for (let fy = 0; fy < 4; fy++) {
      g.fillStyle = 'rgba(150,140,125,0.6)'; g.fillRect(0, fy * 64 + 58, W, 6);
      for (let fx = 0; fx < 4; fx++) {
        const x = fx * 64 + 12, y = fy * 64 + 14, w = 40, h = 34;
        g.fillStyle = '#5a6a78'; g.fillRect(x, y, w, h);
        g.fillStyle = '#cfd6dc'; g.fillRect(x + 19, y, 2, h); g.fillRect(x, y + 12, w, 2);
        if (r() < 0.25) { g.fillStyle = '#9a9488'; g.fillRect(x - 4, y + h, w + 8, 8); } // 阳台
        if (r() < 0.4) { const warm = r() < 0.8; ge.fillStyle = warm ? `rgb(255,${200 + r() * 40 | 0},${120 + r() * 50 | 0})` : '#cfe2ff'; ge.fillRect(x, y, w, h); }
      }
    }
  } else {
    g.fillStyle = '#b9bcbe'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 8) { g.fillStyle = x % 16 ? '#aeb1b4' : '#c3c6c8'; g.fillRect(x, 0, 4, H); }
    for (let fx = 0; fx < 4; fx++) { g.fillStyle = '#6e7d88'; g.fillRect(fx * 64 + 8, 30, 48, 14); if (r() < 0.5) { ge.fillStyle = '#ffe6b0'; ge.fillRect(fx * 64 + 8, 30, 48, 14); } }
  }
  finishWindows(g,ge,style);
  const map = tex(c), em = tex(e);
  return { map, em };
}

// 路面标识图集：0 直行 1 左转 2 右转 3 直右 4 直左；另「公交专用」单独
// Each arrow stays inside its own 128px tile, including the entire head.
// Extra cells express genuine compound movements and dedicated U-turn lanes.

export function arrowAtlas() {
  const [c,g]=canvas(128*ROAD_ARROW_CELLS,256);
  g.clearRect(0,0,c.width,c.height);g.fillStyle='#fff';
  const poly=p=>{g.beginPath();g.moveTo(...p[0]);for(let k=1;k<p.length;k++)g.lineTo(...p[k]);g.closePath();g.fill();};
  const cell=(i,f)=>{g.save();g.translate(i*128,0);f();g.restore();};
  const stem=(y=90)=>g.fillRect(56,y,16,246-y);
  const up=()=>{stem(42);poly([[64,8],[36,55],[92,55]]);};
  const turn=(d,y=90)=>{g.fillRect(d<0?31:64,y-8,33,16);
    poly(d<0?[[10,y],[43,y-27],[43,y+27]]:[[118,y],[85,y-27],[85,y+27]]);};
  cell(0,up);
  cell(1,()=>{stem();turn(-1);});
  cell(2,()=>{stem();turn(1);});
  cell(3,()=>{up();turn(1,140);});
  cell(4,()=>{up();turn(-1,140);});
  cell(5,()=>{up();turn(-1,140);turn(1,140);});
  cell(6,()=>{stem();turn(-1);turn(1);});
  cell(7,()=>{g.fillRect(85,63,16,183);g.fillRect(31,53,70,16);g.fillRect(26,63,16,76);poly([[34,172],[9,132],[59,132]]);});
  return tex(c,false);
}

export function busLaneText() {
  // 3格：普通高峰专用、全天BRT、公交直行/车辆右转共用导向说明
  const [c, g] = canvas(384, 512);
  g.clearRect(0, 0, 384, 512);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#f2c230';
  g.font = 'bold 118px "Microsoft YaHei","PingFang SC",sans-serif';
  // 由近及远读：画布顶部(远端)放最后一个字。第 8 轮：普通公交道只在高峰专用，路面加注时段（国内做法）
  g.font = 'bold 92px "Microsoft YaHei","PingFang SC",sans-serif';
  ['用', '专', '交', '公'].forEach((ch, i) => g.fillText(ch, 64, 512 - 46 - (3 - i) * 92, 120));
  g.font = 'bold 56px Arial,"Helvetica Neue",sans-serif';
  g.fillText('17-19', 64, 36, 118); g.fillText('7-9', 64, 104, 118);
  g.font = 'bold 118px "Microsoft YaHei","PingFang SC",sans-serif';
  g.fillStyle = '#ffffff';
  ['道', '用', '专'].forEach((ch, i) => g.fillText(ch, 192, 64 + i * 128));
  g.font = 'bold 66px Arial,"Helvetica Neue",sans-serif';
  g.fillText('BRT',192,64+3*128,116);
  g.font = 'bold 94px "Microsoft YaHei","PingFang SC",sans-serif';
  for(const [i,ch] of ['右转','借道','直行','公交'].entries()){
    g.fillStyle=i>=2?'#f2c230':'#ffffff';
    g.fillText(ch,320,64+i*128,120);
  }
  return tex(c,false);
}

// 倒计时数字图集 10×10（00–99），白字黑底，由 instanceColor 着色
export function digitAtlas() {
  const [c, g] = canvas(1024, 1024);
  g.fillStyle = '#050505'; g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 66px "Consolas","DejaVu Sans Mono",monospace';
  for (let n = 0; n < 100; n++) {
    const cx = (n % 10) * 102.4 + 51.2, cy = Math.floor(n / 10) * 102.4 + 54;
    g.fillText(String(n).padStart(2, '0'), cx, cy);
  }
  const t = tex(c, false); t.minFilter = THREE.LinearFilter; return t;
}

// 站牌图集：每格逻辑尺寸 160×256；上段用于分区标识，下段保留线路和运营时间。
export function stopSignAtlas(stops, lines, allStops = null) {
  const g=stopSignAtlasSteps(stops,lines,allStops,false);for(;;){const r=g.next();if(r.done)return r.value;}
}
export function* stopSignAtlasSteps(stops,lines,allStops=null,staged=true){
  const CW = 160, CH = 256, COLS = Math.max(1, Math.min(12, stops.length)), ROWS = Math.max(1, Math.min(8, Math.ceil(stops.length / COLS))), PER = COLS * ROWS;
  const atlases = [], cells = [];
  // 仅含多分区雨棚的街块提高檐口和静态线路牌清晰度；保留 2048 上限，不放大动态更新纹理。
  const dpi = stops.some(s => s.zone?.count > 1) && COLS <= 6 && ROWS <= 4 ? 2 : 1;
  let g = null, c = null;
  for(let i=0;i<stops.length;i++){
    if(staged&&i>0)yield;const st=stops[i];
    const k = i % PER;
    if (k === 0) { [c, g] = canvas(CW * COLS * dpi, CH * ROWS * dpi); if (dpi > 1) g.scale(dpi,dpi); atlases.push(c); }
    const x0 = (k % COLS) * CW, y0 = Math.floor(k / COLS) * CH;
    if (st.zone?.lines) paintStopBoard(g, x0, y0, st, lines, allStops);
    else {
      // 电子屏底色区域（真实到站信息由独立、低频刷新的图集覆盖）
      g.fillStyle = '#07121e'; g.fillRect(x0, y0, CW, 100);
      g.fillStyle = '#102b3d'; g.fillRect(x0 + 4, y0 + 4, CW - 8, 92);
      g.fillStyle = '#67d7c0'; g.fillRect(x0 + 8, y0 + 11, 3, 14);
      g.fillStyle = '#dbe8f1'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.font = 'bold 13px "Microsoft YaHei","PingFang SC",sans-serif';
      g.fillText(st.name, x0 + 16, y0 + 18, CW - 24);
      g.fillStyle = '#8ea7b8'; g.font = '10px "Microsoft YaHei",sans-serif';
      g.fillText('电子站牌 · 到站信息', x0 + 10, y0 + 39);
      g.fillStyle = '#253744'; g.fillRect(x0 + 10, y0 + 53, CW - 20, 1);
      g.fillStyle = '#b6c8d3'; g.font = '10px "Microsoft YaHei",sans-serif';
      g.fillText('正在获取车辆动态…', x0 + 10, y0 + 73);
      // 下段保留传统站牌信息
      g.fillStyle = '#f4f6f7'; g.fillRect(x0 + 6, y0 + 100, CW - 12, CH - 106);
      g.fillStyle = '#173b5d'; g.textAlign = 'center';
      let titleFs = 17; g.font = `bold ${titleFs}px "Microsoft YaHei","PingFang SC",sans-serif`;
      while (g.measureText(st.name).width > CW - 20 && titleFs > 11) { titleFs -= 1; g.font = `bold ${titleFs}px "Microsoft YaHei",sans-serif`; }
      g.fillText(st.name, x0 + CW / 2, y0 + 113);
      g.fillStyle = '#6b7c89'; g.font = '10px "Microsoft YaHei",sans-serif';
      g.fillText(st.oneWay ? '单向停靠 · 对向不设站' : '途经线路 · 营运时间', x0 + CW / 2, y0 + 130);
      // 枢纽最多九条线，按行数紧凑排版，不能截掉东港等站最后加挂的试点线路。
      const pitch = Math.min(19, 108 / Math.max(1, st.lines.length));
      const boxH = Math.min(15, pitch - 2), fs = Math.min(11, boxH - 1);
      displayStopLines(st, id => lines[id]).forEach((ln, j) => {
        const yy = y0 + 141 + (j + 0.5) * pitch;
        g.fillStyle = typeof ln.color === 'number' ? '#' + ln.color.toString(16).padStart(6, '0') : (ln.color || '#1a8f4c');
        g.beginPath(); g.roundRect(x0 + 9, yy - boxH / 2, 46, boxH, 3); g.fill();
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = 'bold ' + fs + 'px "Microsoft YaHei",sans-serif';
        g.fillText(ln.name + (ln.pilotExpress ? ' 试点' : ''), x0 + 32, yy + 0.5, 42);
        g.fillStyle = '#344554'; g.textAlign = 'left';
        const hrs = serviceText(ln); g.font = Math.min(fs, hrs.length > 11 ? 9 : 10) + 'px "Microsoft YaHei",sans-serif';
        g.fillText(hrs, x0 + 61, yy + 0.5, 88);
      });
    }
    cells.push({ atlas: atlases.length - 1, u0: x0 / (CW * COLS), u1: (x0 + CW) / (CW * COLS), v0: 1 - (y0 + CH) / (CH * ROWS), v1: 1 - y0 / (CH * ROWS) });
  }
  return { textures: atlases.map(a => tex(a, false)), cells };
}

// 公交站电子到站屏图集：按区块共享纹理，低频重绘，不为每个站单独创建 WebGL 材质。
export function arrivalBoardAtlas(stops, lines, allStops = null, initialSnapshot = undefined) {
  const CW = 160, CH = 96, COLS = Math.max(1, Math.min(12, stops.length)), ROWS = Math.max(1, Math.min(8, Math.ceil(stops.length / COLS))), PER = COLS * ROWS;
  const contexts = [], textures = [], cells = [];
  stops.forEach((st, i) => {
    const ci = i % PER;
    if (ci === 0) {
      const [c, g] = canvas(CW * COLS, CH * ROWS);
      contexts.push(g); textures.push(tex(c, false));
    }
    const x0 = (ci % COLS) * CW, y0 = Math.floor(ci / COLS) * CH;
    cells.push({ atlas: Math.floor(i / PER), u0: x0 / (CW * COLS), u1: (x0 + CW) / (CW * COLS), v0: 1 - (y0 + CH) / (CH * ROWS), v1: 1 - y0 / (CH * ROWS) });
  });
  const hexColor = (c) => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : (c || '#2585a8');
  // Slot 0 is the header; each of the three rows has three fitted labels.
  // Reuse only within this paint, never across cells, frames or font loads.
  const fonts = new Array(10);
  const textFit = (g, slot, text, width, size, min, weight) => {
    if (fonts[slot]) { g.font = fonts[slot]; return; }
    let fs = size, metrics, font;
    do {
      g.font = font = `${weight} ${fs}px "Microsoft YaHei","PingFang SC",sans-serif`;
      metrics = g.measureText(text);
      if (metrics.width <= width) break;
      fs -= 1;
    } while (fs > min);
    fonts[slot] = font;
    return metrics;
  };
  const timeText = (tod) => {
    const t = ((Number(tod) || 0) % 24 + 24) % 24, h = Math.floor(t), m = Math.floor((t - h) * 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  const weatherText = (w) => ({ clear: '晴', cloudy: '多云', rain: '雨', fog: '雾' }[w] || '晴');
  const fallbackEta = (stopId, line, snap, rev) => {
    const headway = busHeadway(line, snap.tod, snap.timeScale, rev);
    const phase = (((stopId + 1) * 37 + (line.id + 1) * 53) % 101) / 101 * headway;
    return ((phase - ((Number(snap.simT) || 0) % headway) + headway) % headway);
  };
  // The display quantizes ETA and time to labels. Compare what would
  // actually be drawn, not the continuous ETA, and leave the original pixels
  // and GPU texture untouched if the entire cell is visually unchanged.
  const drawn = new Array(stops.length), dirty = new Uint8Array(textures.length);
  // Keep the temporary records local to this atlas. Only the rendered keys
  // survive in drawn[]; no snapshot or live arrival object is retained.
  const rows = [], pool = [], seen = new Set(), empty = [];
  const addRow = (lineId, eta, destination, arrived, estimated) => {
    const n = seen.size;
    const row = pool[n] ??= { lineId, eta, destination, arrived, estimated };
    row.lineId = lineId; row.eta = eta; row.destination = destination;
    row.arrived = arrived; row.estimated = estimated;
    rows[n] = row; seen.add(lineId);
  };
  const drawCell = (g, x0, y0, st, snap, i, date, time, weather) => {
    const z = st.zone;
    const actual = (snap.arrivals instanceof Map ? snap.arrivals.get(st.id) : null) || empty;
    seen.clear();
    for (const a of actual) {
      const ln = lines[a.lineId];
      if (!ln || !st.lines.includes(a.lineId) || z?.drop?.has(a.lineId) || seen.has(a.lineId)) continue;
      addRow(a.lineId, Math.max(0, Number(a.eta) || 0), a.destination || '', !!a.arrived, false);
    }
    for (const lid of st.lines) {
      if (seen.has(lid)) continue;
      // 收班后只显示还在路上的实车，不再估算下一班。终点下客站也不预告从这里出发。
      const ln = lines[lid]; if (!ln || !lineInService(ln, snap.tod)) continue;
      const rev = ln.stopsBack?.includes(st.id);
      const end = (rev ? ln.stopsBack : ln.stops)?.at(-1);
      if (!ln.loop && end === st.id) continue;
      const destination = loopDirection(ln, rev) || allStops?.[end]?.name || '';
      addRow(lid, fallbackEta(st.id, ln, snap, rev), destination, false, true);
    }
    rows.length = seen.size;
    if (rows.length > 1) rows.sort((a, b) => a.eta - b.eta);
    if (rows.length > 3) rows.length = 3;
    const hasLive = rows.some(a => !a.estimated);
    const display = rows.map(a => {
      const ln = lines[a.lineId];
      return [ln.name, hexColor(ln.color),
        ln.loop ? a.destination : a.destination ? `开往${a.destination}` : '线路运营中',
        a.arrived ? '已到站' : a.eta <= 18 ? '即将到站' : `约${Math.max(1, Math.ceil(a.eta / 60))}分`,
        a.arrived || a.eta <= 18];
    });
    const headerKey = JSON.stringify([st.name,time,!!z?.unload,z?.label || date]);
    const bodyKey = JSON.stringify([weather,!!z?.unload,hasLive,display]);
    const previous = drawn[i];
    let headerDirty = previous?.[0] !== headerKey, bodyDirty = previous?.[1] !== bodyKey;
    if (!headerDirty && !bodyDirty) return false;
    fonts.fill(null);
    // Unusual local font metrics can extend a glyph across the header/body
    // split. That rare case retains the original whole-cell paint order.
    const within = (m,y,lo,hi) => {
      return Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent)
        && y - m.actualBoundingBoxAscent >= lo && y + m.actualBoundingBoxDescent <= hi;
    };
    const safeHeader = () => {
      g.textBaseline = 'middle';
      if(!within(textFit(g,0,st.name,96,11,8,800),10,0,24))return false;
      g.font = 'bold 10px "Consolas","Microsoft YaHei",sans-serif';
      if(!within(g.measureText(time),10,0,24))return false;
      g.font = '8px "Microsoft YaHei",sans-serif';
      return within(g.measureText(z?.unload ? '终点 · 只下客' : (z?.label || date) + '  实时到站'),20,0,24);
    };
    const safeBody = () => {
      g.textBaseline = 'middle';
      if(!display.length){
        g.font='10px "Microsoft YaHei",sans-serif';
        if(!within(g.measureText(z?.unload ? '仅供下客 · 返程请换站台' : '当前暂无班次'),53,24,83))return false;
      } else for(let j=0;j<display.length;j++){
        const [name,,dest,eta]=display[j],y=34+j*18;
        if(!within(textFit(g,3*j+1,name,32,9,6,800),y+.5,24,83))return false;
        if(!within(textFit(g,3*j+2,dest,62,8,6,500),y+.5,24,83))return false;
        if(!within(textFit(g,3*j+3,eta,45,10,7,800),y+.5,24,83))return false;
      }
      return true;
    };
    const headerSafe=headerDirty ? safeHeader() : previous?.[2];
    const bodySafe=bodyDirty ? safeBody() : previous?.[3];
    if (!previous?.[2] || !previous?.[3] || !headerSafe || !bodySafe) headerDirty=bodyDirty=true;
    if (headerDirty) {
    g.fillStyle = '#07111d'; g.fillRect(x0, y0, CW, bodyDirty ? CH : 24);
    const head = g.createLinearGradient(x0, y0, x0 + CW, y0 + 24);
    head.addColorStop(0, '#0d2638'); head.addColorStop(1, '#102d40');
    g.fillStyle = head; g.fillRect(x0, y0, CW, 24);
    g.fillStyle = '#f1f7fb'; textFit(g, 0, st.name, 96, 11, 8, 800); g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(st.name, x0 + 6, y0 + 10, 96);
    g.textAlign = 'right'; g.fillStyle = '#ffd968'; g.font = 'bold 10px "Consolas","Microsoft YaHei",sans-serif';
    g.fillText(time, x0 + CW - 6, y0 + 10);
    g.textAlign = 'left'; g.fillStyle = '#75c9b3'; g.font = '8px "Microsoft YaHei",sans-serif';
    g.fillText(z?.unload ? '终点 · 只下客' : (z?.label || date) + '  实时到站', x0 + 6, y0 + 20);
    }
    if (bodyDirty) {
    if (!headerDirty) {g.fillStyle = '#07111d'; g.fillRect(x0, y0 + 24, CW, CH - 24);} 
    g.textBaseline = 'middle';
    if (!display.length) {
      g.fillStyle = '#b6c4cf'; g.font = '10px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
      g.fillText(z?.unload ? '仅供下客 · 返程请换站台' : '当前暂无班次', x0 + CW / 2, y0 + 53);
    } else display.forEach(([name,color,dest,eta,imminent], i) => {
      const cy = y0 + 34 + i * 18;
      g.fillStyle = '#203746'; g.fillRect(x0 + 4, cy - 8, CW - 8, 16);
      g.fillStyle = color; g.beginPath(); g.roundRect(x0 + 6, cy - 6, 36, 12, 3); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; textFit(g, 3*i+1, name, 32, 9, 6, 800); g.fillText(name, x0 + 24, cy + 0.5, 32);
      g.fillStyle = '#c7d6df'; g.textAlign = 'left'; textFit(g, 3*i+2, dest, 62, 8, 6, 500); g.fillText(dest, x0 + 46, cy + 0.5, 62);
      g.fillStyle = imminent ? '#70e0b0' : '#ffd968'; g.textAlign = 'right'; textFit(g, 3*i+3, eta, 45, 10, 7, 800); g.fillText(eta, x0 + CW - 6, cy + 0.5, 45);
    });
    g.fillStyle = '#101f2a'; g.fillRect(x0 + 4, y0 + 83, CW - 8, 11);
    g.fillStyle = '#8ea4b4'; g.font = '7px "Microsoft YaHei",sans-serif'; g.textAlign = 'left';
    g.fillText(z?.unload ? '请留意返程站牌' : hasLive ? '车辆位置动态估算' : '班次估算 · 实时更新', x0 + 7, y0 + 89);
    g.textAlign = 'right'; g.fillStyle = '#9bc6d5'; g.fillText(`天气 ${weather}`, x0 + CW - 7, y0 + 89);
    }
    drawn[i] = [headerKey,bodyKey,headerSafe,bodySafe];
    return true;
  };
  const update = (snapshot = {}) => {
    const snap = { tod: 12, weather: 'clear', simT: 0, timeScale: 4, ...snapshot };
    const d = new Date(), date = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
    const time = timeText(snap.tod), weather = weatherText(snap.weather);
    dirty.fill(0);
    stops.forEach((st, i) => {
      const ci = i % PER, ai = Math.floor(i / PER), x0 = (ci % COLS) * CW, y0 = Math.floor(ci / COLS) * CH;
      if(drawCell(contexts[ai], x0, y0, st, snap, i, date, time, weather)) dirty[ai] = 1;
    });
    for (let ai = 0; ai < dirty.length; ++ai) if (dirty[ai]) textures[ai].needsUpdate = true;
  };
  const dispose = () => { for (const t of textures) t.dispose(); };
  update(initialSnapshot);
  return { textures, cells, update, dispose };
}

export function glowTexture() {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(235,220,186,0.79)');
  grd.addColorStop(.34, 'rgba(235,219,182,0.53)');
  grd.addColorStop(.67, 'rgba(232,212,172,0.19)');
  grd.addColorStop(1, 'rgba(232,211,169,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return tex(c, false);
}
