// 第二批程序化纹理：交通标志图集、路名牌图集、广告牌图集、盲道、更多立面
import {finishWindows} from './window_finish.js';
import * as THREE from 'three';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, repeat) { const t = new THREE.CanvasTexture(c); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';

// 交通标志：8×8 格，每格 128px。返回 {texture, uv(i)->[u0,v0,u1,v1]}
// 0 限速30 1 限速50 2 限速60 3 公交专用道 4 人行横道 5 禁止停车 6 停车场P 7 公交站 8 让行 9 注意儿童 63 背面灰
// 3–9 留给其他交通标志。数字与贴图共用同一张索引表。
const speedValues = [30, 50, 60, 20, 25, 35, 40, 45, 55, 65, 70, 75, 80, 90, 100, 110, 120];
export function speedSignIndex(limit) {
  const i = speedValues.indexOf(Number(limit));
  return i < 0 ? null : i < 3 ? i : i + 7;
}
export function signAtlas() {
  const S = 128, [c, g] = canvas(S * 8, S * 8);
  const cell = (i, fn) => { g.save(); g.translate((i % 8) * S, Math.floor(i / 8) * S); fn(); g.restore(); };
  const circle = (fill, ring) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.fillStyle = ring; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.fillStyle = fill; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.fill(); };
  g.textAlign = 'center'; g.textBaseline = 'middle';
  speedValues.forEach(v => cell(speedSignIndex(v), () => { circle('#fff', '#d32f2f'); g.fillStyle = '#111'; g.font = `bold ${v >= 100 ? 43 : 52}px Arial`; g.fillText(v, 64, 68); }));
  cell(3, () => { g.fillStyle = '#1565c0'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#fff'; g.fillRect(24, 22, 80, 46); g.fillStyle = '#1565c0'; g.fillRect(30, 28, 30, 18); g.fillRect(66, 28, 30, 18); g.fillStyle = '#fff'; g.beginPath(); g.arc(40, 72, 8, 0, 7); g.arc(88, 72, 8, 0, 7); g.fill(); g.font = `bold 24px ${FONT}`; g.fillText('公交专用', 64, 104); });
  cell(4, () => { g.fillStyle = '#1565c0'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(64, 14); g.lineTo(116, 108); g.lineTo(12, 108); g.closePath(); g.fill(); g.fillStyle = '#111';
    g.beginPath(); g.arc(64, 44, 7, 0, 7); g.fill(); g.fillRect(60, 52, 8, 26); g.fillRect(52, 78, 6, 20); g.fillRect(70, 78, 6, 20); for (let k = 0; k < 4; k++) g.fillRect(28 + k * 20, 100, 12, 5); });
  cell(5, () => { circle('#1565c0', '#d32f2f'); g.strokeStyle = '#d32f2f'; g.lineWidth = 10; g.beginPath(); g.moveTo(32, 32); g.lineTo(96, 96); g.moveTo(96, 32); g.lineTo(32, 96); g.stroke(); });
  cell(6, () => { g.fillStyle = '#1565c0'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#fff'; g.font = 'bold 92px Arial'; g.fillText('P', 64, 70); });
  cell(7, () => { g.fillStyle = '#0d47a1'; g.fillRect(4, 4, 120, 120); g.fillStyle = '#fff'; g.font = `bold 34px ${FONT}`; g.fillText('公交', 64, 44); g.fillText('车站', 64, 88); });
  cell(8, () => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(8, 12); g.lineTo(120, 12); g.lineTo(64, 116); g.closePath(); g.fill(); g.fillStyle = '#d32f2f'; g.beginPath(); g.moveTo(16, 17); g.lineTo(112, 17); g.lineTo(64, 106); g.closePath(); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(36, 28); g.lineTo(92, 28); g.lineTo(64, 80); g.closePath(); g.fill(); g.fillStyle = '#111'; g.font = `bold 22px ${FONT}`; g.fillText('让', 64, 44); });
  cell(9, () => { g.fillStyle = '#111'; g.beginPath(); g.moveTo(64, 6); g.lineTo(124, 116); g.lineTo(4, 116); g.closePath(); g.fill(); g.fillStyle = '#fdd835'; g.beginPath(); g.moveTo(64, 18); g.lineTo(112, 108); g.lineTo(16, 108); g.closePath(); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(52, 54, 7, 0, 7); g.arc(78, 60, 6, 0, 7); g.fill(); g.fillRect(48, 62, 8, 24); g.fillRect(74, 67, 7, 20); });
  cell(60,()=>{g.fillStyle='#155eae';g.fillRect(4,4,120,120);g.fillStyle='#fff';g.font='bold 26px '+FONT;g.fillText('公交专用',64,26);g.font='bold 24px Arial';g.fillText('7–9',64,64);g.fillText('17–19',64,99);});
  cell(61,()=>{g.fillStyle='#155eae';g.fillRect(4,4,120,120);g.fillStyle='#fff';g.font='bold 28px '+FONT;g.fillText('允许右转',64,32);g.fillText('车辆借道',64,65);g.font='bold 18px '+FONT;g.fillText('直行公交优先',64,101);});
  cell(63, () => { g.fillStyle = '#8a8f94'; g.fillRect(0, 0, S, S); });
  const t = tex(c);
  const uv = (i) => { const x = i % 8, y = Math.floor(i / 8); return [x / 8 + 0.002, 1 - (y + 1) / 8 + 0.002, (x + 1) / 8 - 0.002, 1 - y / 8 - 0.002]; };
  return { texture: t, uv };
}

// 路名牌：4 列 × 16 行，每格 256×64，蓝底白字 + 拼音风格小字
export function nameAtlas(names) {
  const [c, g] = canvas(1024, 1024);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  names.forEach((n, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 64;
    g.fillStyle = '#fff'; g.fillRect(x + 2, y + 2, 252, 60); g.fillStyle = '#1559b0'; g.fillRect(x + 5, y + 5, 246, 54);
    g.fillStyle = '#fff'; g.font = `bold 32px ${FONT}`; g.fillText(n, x + 128, y + 27);
    g.font = '11px Arial'; g.fillText(n.length + ' · ROAD · ' + (i + 1), x + 128, y + 50);
  });
  const uv = (i) => { const x = i % 4, y = Math.floor(i / 4); return [x / 4, 1 - (y + 1) / 16, (x + 1) / 4, 1 - y / 16]; };
  return { texture: tex(c), uv };
}

// 广告牌：2 列 × 8 行 512×128
export function adAtlas() {
  const [c, g] = canvas(1024, 1024), r = rng(3);
  const ads = [['绿色出行 低碳生活', '#2e7d32'], ['城市银行 · 智慧金融', '#c62828'], ['新能源汽车 限时购', '#1565c0'], ['时代天街 盛大开业', '#6a1b9a'],
    ['文明城市 你我共建', '#d84315'], ['5G 智慧城市', '#00838f'], ['美好家园 欢迎回家', '#ef6c00'], ['万达广场', '#b71c1c'],
    ['乘公交 更便捷', '#0d47a1'], ['科技园 招商热线', '#37474f'], ['健康生活 从早餐开始', '#f9a825'], ['金融中心', '#263238'],
    ['市第一医院', '#c62828'], ['火车站', '#1a237e'], ['百货大楼', '#4e342e'], ['会展中心', '#004d40']];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  ads.forEach(([t, col], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
    const grd = g.createLinearGradient(x, y, x + 512, y + 128); grd.addColorStop(0, col); grd.addColorStop(1, '#111');
    g.fillStyle = grd; g.fillRect(x, y, 512, 128);
    for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.08})`; g.beginPath(); g.arc(x + r() * 512, y + r() * 128, 20 + r() * 60, 0, 7); g.fill(); }
    g.fillStyle = '#fff'; g.font = `bold ${t.length > 8 ? 44 : 64}px ${FONT}`; g.fillText(t, x + 256, y + 66);
  });
  const uv = (i) => { const x = i % 2, y = Math.floor(i / 2); return [x / 2, 1 - (y + 1) / 8, (x + 1) / 2, 1 - y / 8]; };
  return { texture: tex(c), uv, count: ads.length };
}

// 盲道砖（黄色凸点/条纹）
export function tactileTexture() {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#d8b32a'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#e9c63c'; for (let k = 0; k < 4; k++) g.fillRect(6 + k * 15, 4, 7, 56);
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(0.5, 0.5, 63, 63);
  return tex(c, true);
}

// 人行道铺砖（错缝 + 色差）
export function brickPaving() {
  const [c, g] = canvas(256, 256), r = rng(21);
  g.fillStyle = '#6f6a63'; g.fillRect(0, 0, 256, 256);
  const pal = [[176, 160, 150], [160, 150, 142], [190, 176, 160], [150, 120, 110], [170, 168, 160]];
  for (let y = 0; y < 16; y++) for (let x = -1; x < 9; x++) {
    const p = pal[Math.floor(r() * pal.length)], v = (r() - 0.5) * 16;
    g.fillStyle = `rgb(${p[0] + v | 0},${p[1] + v | 0},${p[2] + v | 0})`;
    g.fillRect(x * 32 + (y % 2) * 16 + 1, y * 16 + 1, 30, 14);
  }
  return tex(c, true);
}

// 额外立面：'curtain' 连续玻璃幕墙 / 'brick' 红砖老住宅 / 'podium' 商业裙楼
export function facadeTextures2(style, seed) {
  const W = 256, H = 256, r = rng(seed);
  const [c, g] = canvas(W, H), [e, ge] = canvas(W, H);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  if (style === 'curtain') {
    const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#3d6f94'); grd.addColorStop(0.5, '#8fb7d4'); grd.addColorStop(1, '#2f5a7c');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.fillStyle = '#c9d4dc'; for (let k = 0; k < 4; k++) g.fillRect(0, k * 64, W, 3); for (let k = 0; k < 8; k++) g.fillRect(k * 32, 0, 2, H);
    for (let fy=0;fy<4;fy++) for(let fx=0;fx<8;fx++) if(r()<.4) {
      const level=r(), tint=r();
      if(level<.19)continue;
      const k=100+Math.round(level*82), x=fx*32,y=fy*64;
      ge.fillStyle=`rgb(${Math.round(k*(.84+.14*tint))},${Math.round(k*(.89+.1*tint))},${k})`;
      ge.fillRect(x+4,y+6,24,49);
      ge.fillStyle='rgba(0,0,0,.34)'; ge.fillRect(x+4,y+38,24,17);
    }
  } else if (style === 'brick') {
    g.fillStyle = '#9c5a43'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 6) for (let x = (y / 6 % 2) * 6; x < W; x += 12) { g.fillStyle = `rgba(${120 + r() * 50 | 0},${60 + r() * 30 | 0},${45},0.7)`; g.fillRect(x, y, 11, 5); }
    for (let fy = 0; fy < 4; fy++) for (let fx = 0; fx < 4; fx++) {
      const x = fx * 64 + 16, y = fy * 64 + 16;
      g.fillStyle = '#e8e2d4'; g.fillRect(x - 3, y - 3, 38, 40); g.fillStyle = '#3b4752'; g.fillRect(x, y, 32, 34);
      g.fillStyle = '#e8e2d4'; g.fillRect(x + 15, y, 2, 34);
      if (r() < 0.45) { ge.fillStyle = `rgb(255,${190 + r() * 50 | 0},${110 + r() * 50 | 0})`; ge.fillRect(x, y, 32, 34); }
    }
  } else { // podium 底商
    g.fillStyle = '#d9d4cb'; g.fillRect(0, 0, W, H);
    for (let fx = 0; fx < 4; fx++) {
      g.fillStyle = '#26323b'; g.fillRect(fx * 64 + 4, 40, 56, 200);
      g.fillStyle = 'rgba(160,200,230,0.5)'; g.fillRect(fx * 64 + 6, 42, 52, 120);
      // Only the interior/store display luminance is baked; glass, doors and mullions
      // don't all emit at once. The color/day map and its size stay unchanged.
      const lit = ['#b7a183','#6a5748','#c6a888','#8c8275'][fx];
      const x=fx*64;
      const h=83+Math.floor(r()*43);
      ge.fillStyle=lit;
      ge.fillRect(x+8,48,20,h);
      ge.fillRect(x+33,48,23,h-4);
      ge.fillStyle=['#51463a','#413c36','#696056','#3f3930'][fx];
      ge.fillRect(x+10,48+h+9,43,46);
      ge.fillStyle='#9e845f';
      ge.fillRect(x+10,50,43,3);
    }
    g.fillStyle = '#8f8a82'; g.fillRect(0, 0, W, 30);
  }
  finishWindows(g,ge,style);
  return { map: tex(c, true), em: tex(e, true) };
}
