// 三种真实的驾驶台布置。车速以 km/h 计；混动只有折算总能量，不能虚构油量或发动机转速。
import { energyKind, SOC_LOW } from './energy.js';

const W = 720, H = 208, bases = new Map();
const font = '"Inter Variable",Arial,sans-serif';
const ink = '#17291e', cream = '#fff1ce', white = '#f3fbff', mint = '#63f5be', cyan = '#55dafa';

export function instrumentStyle(type) {
  if (type.drive === 'hybrid' || type.heritage) return 'heritage';
  if (['ev', 'evS', 'evD'].includes(type.drive)) return 'combi';
  return 'digital';
}

export function instrumentState(type, d) {
  const speed = Math.round(Math.abs(d.speed || 0));
  const energy = d.soc == null ? null : Math.round(100 * Math.max(0, Math.min(1, d.soc)));
  const style = instrumentStyle(type), ind = d.blink ? d.indicator : 'off';
  const doors = d.doors || [];
  let open = 0;
  for (let i = 0; i < doors.length; i++) if (doors[i] > .02) open |= 1 << i;
  return {
    cabPhase:d.cabPhase || null, style, speed, energy, low: d.soc != null && d.soc < SOC_LOW, gear: d.gear || 'N',
    left: ind === 'left' || ind === 'hazard', right: ind === 'right' || ind === 'hazard',
    doors: doors.length || type.doors, open, park: !!d.handbrake, beam: !!d.highBeam,
    tenths: style === 'heritage' ? Math.floor((d.distance || 0) / 100) : 0,
    kw: style === 'digital' ? Math.round(d.powerKw || 0) : 0,
    wire: type.trolley && !!d.onWire, charging: !!d.charging,
  };
}

function text(g, value, x, y, h, color, weight = 700, max = W) {
  g.fillStyle = color; g.font = weight + ' ' + h + 'px ' + font;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(value), x, y, max);
}
function plate(g, x, y, w, h, r, color) {
  g.fillStyle = color;
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
}
function line(g, x0, y0, x1, y1, width, color) {
  g.lineWidth = width; g.strokeStyle = color;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
}
function circle(g, x, y, r, color) {
  g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
}
function gradient(g, top, bottom) {
  const fill = g.createLinearGradient(0, 0, 0, H);
  fill.addColorStop(0, top); fill.addColorStop(1, bottom); return fill;
}
const angle = fraction => (.78 + 1.44 * fraction) * Math.PI;
function dial(g, x, energy, old) {
  const color = old ? cream : white;
  circle(g, x, 104, 100, '#030507');
  circle(g, x, 104, 97, gradient(g, old ? '#ebd7b8' : '#aebec7', '#545555'));
  circle(g, x, 104, 92, gradient(g, '#273139', '#080d0f'));
  for (let i = 0; i <= 20; i++) {
    const a = angle(i / 20), major = i % (energy ? 5 : 4) === 0;
    const c = Math.cos(a), s = Math.sin(a), r = major ? 71 : 78;
    line(g, x + c * 86, 104 + s * 86, x + c * r, 104 + s * r, major ? 4 : 2,
      energy && i < 3 ? '#ff6444' : old ? cream : cyan);
    if (major) text(g, i * 5, x + c * 56, 104 + s * 56, 21, color);
  }
  text(g, energy ? 'E %' : 'km/h', x, 171, 21, old ? '#ffd788' : cyan, 600);
}
function needle(g, x, value, old) {
  if (value == null) return;
  g.save(); g.translate(x, 104); g.rotate(angle(Math.min(1, value / 100)));
  g.beginPath(); g.moveTo(-17, -5); g.lineTo(84, -1.5); g.lineTo(84, 1.5); g.lineTo(-17, 5); g.closePath();
  g.shadowColor = '#000b'; g.shadowBlur = 3; g.shadowOffsetY = 3;
  g.fillStyle = old ? '#ff6235' : '#ffb03a'; g.fill(); g.restore();
  circle(g, x, 104, 11, '#070b0f'); circle(g, x, 104, 7, '#b9c0c0');
}
function arrow(g, x, y, dir, on) {
  g.fillStyle = on ? '#57ff79' : '#263b39';
  g.beginPath(); g.moveTo(x + dir * 26, y); g.lineTo(x, y - 18); g.lineTo(x, y - 8);
  g.lineTo(x - dir * 21, y - 8); g.lineTo(x - dir * 21, y + 8);
  g.lineTo(x, y + 8); g.lineTo(x, y + 18); g.closePath(); g.fill();
}
function lamps(g, s, left, right) {
  arrow(g, left, 37, -1, s.left); arrow(g, right, 37, 1, s.right);
  const p = s.park ? '#ff654e' : '#524042';
  circle(g, left, 100, 20, p); circle(g, left, 100, 16, '#0a1015'); text(g, 'P', left, 100, 24, p);
  const h = s.beam ? '#61bfff' : '#2a404f';
  g.beginPath(); g.arc(right + 4, 100, 14, -Math.PI / 2, Math.PI / 2); g.closePath();
  g.strokeStyle = h; g.lineWidth = 4; g.stroke();
  for (const y of [90, 100, 110]) line(g, right - 20, y, right - 2, y, 4, h);
}
function doors(g, s, x, y) {
  for (let i = 0; i < s.doors; i++) {
    const lit = s.open & (1 << i), c = lit ? '#ffa423' : '#70929d', a = x + (i - (s.doors - 1) / 2) * 34;
    plate(g, a - 13, y - 15, 26, 30, 3, c);
    plate(g, a - 10, y - 12, 20, 24, 1, lit ? '#492505' : '#0c151b');
    line(g, a, y - 12, a, y + 12, lit ? 11 : 2, c);
  }
}
function bar(g, x, y, w, h, value, on, off, count = 10) {
  const step = w / count;
  for (let i = 0; i < count; i++) plate(g, x + i * step, y, step - 3, h, 2, i < Math.round(value / 100 * count) ? on : off);
}
function backing(style) {
  if (bases.has(style)) return bases.get(style);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  plate(g, 0, 0, W, H, 0, '#080c11');
  if (style === 'heritage') {
    plate(g, 0, 0, W, H, 0, gradient(g, '#393737', '#131719'));
    dial(g, 116, false, true); dial(g, 604, true, true);
    plate(g, 228, 9, 264, 190, 16, '#0d1013');
    plate(g, 316, 21, 88, 100, 8, '#282525');
    for (const x of [11, 709]) for (const y of [11, 197]) {
      circle(g, x, y, 6, '#89847c'); line(g, x - 4, y, x + 4, y, 2, '#292b2e');
    }
  } else if (style === 'combi') {
    dial(g, 114, false, false);
    plate(g, 415, 14, 285, 180, 12, '#4d6264');
    plate(g, 421, 20, 273, 168, 7, gradient(g, '#ecfac3', '#9ab78a'));
    line(g, 433, 120, 682, 120, 3, ink);
    text(g, 'km/h', 632, 87, 32, ink); text(g, 'SOC', 466, 154, 26, ink);
  } else {
    plate(g, 0, 0, W, H, 12, gradient(g, '#112432', '#050b12'));
    for (const x of [188, 532]) line(g, x, 28, x, 179, 2, '#405765');
    line(g, 210, 11, 510, 11, 3, '#1b90af');
    text(g, 'km/h', 360, 177, 30, '#b1d8e5', 600);
  }
  bases.set(style, c); return c;
}

function paint(g, s, type) {
  g.drawImage(backing(s.style), 0, 0);
  if(s.cabPhase==='off'){
    if(s.style==='digital'){plate(g,0,0,W,H,0,'#080b10');}
    else { // Keep passive dials, mask powered indicators and instrument LCDs.
      needle(g,114,0,s.style==='heritage'); if(s.style==='heritage')needle(g,604,0,true);
      plate(g,214,8,s.style==='heritage'?291:488,192,12,'#12191c');
    }
    return;
  }
  const energy = s.energy == null ? '--' : s.energy;
  if (s.style === 'heritage') {
    needle(g, 116, s.speed, true); needle(g, 604, s.energy, true);
    lamps(g, s, 270, 450);
    text(g, s.gear, 360, 66, 82, '#ffcf69');
    // 本次出车的机械式小计里程，末位为 0.1 km。
    const km = String(s.tenths % 100000).padStart(5, '0');
    for (let i = 0; i < 5; i++) {
      const x = 238 + i * 28;
      plate(g, x, 141, 25, 42, 3, i === 4 ? cream : '#33383a');
      text(g, km[i], x + 12.5, 163, 30, i === 4 ? '#31251e' : cream);
    }
    text(g, 'km', 395, 165, 19, cream); doors(g, s, 450, 163);
  } else if (s.style === 'combi') {
    needle(g, 114, s.speed, false);
    lamps(g, s, 249, 375);
    text(g, s.gear, 312, 73, 76, '#ffce72');
    doors(g, s, 312, 160);
    text(g, s.speed, 501, 77, 98, ink, 750, 130);
    text(g, energy + '%', 541, 154, 34, ink, 750, 88);
    bar(g, 600, 141, 78, 26, s.energy, ink, '#91aa78', 6);
  } else {
    lamps(g, s, 38, 150); doors(g, s, 94, 162);
    text(g, s.gear, 94, 72, 80, s.gear === 'R' ? '#ffbf68' : cyan);
    text(g, s.speed, 360, 94, 138, white, 750, 285);
    const color = s.low ? '#ff9251' : mint;
    const label = energyKind(type) === 'h2' ? 'H2' : s.wire ? 'LINE' : 'SOC';
    text(g, label, 626, 29, 24, color, 700);
    text(g, energy + '%', 626, 80, 56, white, 700, 154);
    bar(g, 552, 111, 151, 14, s.energy, color, '#274244');
    text(g, s.charging ? 'CHG' : s.kw + ' kW', 626, 164, 34, s.kw < 0 || s.charging ? mint : '#afccdf', 650, 162);
  }
  if(s.cabPhase) {
    const mark=s.cabPhase==='ready'?'READY':s.cabPhase==='check'?'CHECK':'AUX';
    const x=s.style==='digital'?357:312, y=s.style==='digital'?23:122;
    text(g,mark,x,y,17,s.cabPhase==='ready'?mint:'#f7c16f');
  }
}

// 玩家独享动态屏幕。AI 只需小尺寸静态底图；转向灯用车外同一相位，不空转计时器。
export function busInstruments(type, active = false) {
  const canvas = document.createElement('canvas'), scale = active ? 1 : 1 / 3;
  canvas.width = W * scale; canvas.height = Math.round(H * scale);
  const g = canvas.getContext('2d'); g.scale(canvas.width / W, canvas.height / H);
  let last;
  function update(data) {
    const s = instrumentState(type, data);
    if (last && Object.keys(s).every(k => s[k] === last[k])) return false;
    paint(g, s, type); last = s;
    return true;
  }
  update({});
  return { canvas, update };
}
