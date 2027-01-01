// 公交车内 LCD 报站屏（第 10 轮）。
// 和地铁车门上方的动态线路图不是一套东西：这是公交车驾驶区后上方那块横屏，
// 轮播“下一站（中/英）→ 绿色出行宣传 → 文明城市公益广告 → 车厢温度/日期时间”，底部一行滚动字幕。
// 同一块 canvas 既是车内屏幕的贴图，也可以直接挂到 HUD 上。
import * as THREE from 'three';
import { stopEnglish } from './pinyin.js';
import { busClock, CHARTER_LINE, CHARTER_PHONE, PROTECT, DANGER, CIVIC } from './bus_pis.js';

import { BUS_TEXT_FONT as FONT_CN, BUS_NUMBER_FONT as FONT_NUM, measureBusText } from './bus_display_fonts.js';
const W = 512, H = 192, TOP = 40, BOT = 152;

export const LCD_GREEN = [
  ['绿色出行  低碳生活', 'Go Green · Take the Bus'],
  ['公交优先  便民利民', '少开一天车  多留一片蓝'],
  ['一路同行  文明相伴', '选择公交  选择绿色出行'],
];
export const LCD_CIVIC = [
  ['创建全国文明城市', '争做文明有礼市民'],
  ['富强 民主 文明 和谐  自由 平等 公正 法治', '爱国 敬业 诚信 友善'],
  ['文明乘车  有序排队', '主动为老弱病残孕让座'],
  ['讲文明  树新风', '垃圾不落地  城市更美丽'],
];
export const LCD_TICKER = [
  PROTECT + DANGER, CIVIC, CHARTER_LINE + '。电话：' + CHARTER_PHONE,
  '车辆起步、转弯或制动时请握好扶手，并照看同行儿童',
  '请勿倚靠车门，门区和通道请保持畅通',
  '车辆停稳、车门开启后再有序上下车，留意站台或路面高差',
  '携带行李请放稳，不要占用通道和安全出口',
  '请保管好随身物品，照顾有需要的乘客',
  '遇到紧急情况请听从工作人员指引，勿擅自开启车门',
];

const hex = (c) => (typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : (c || '#1a8f4c'));
const fit = (g, text, maxW, size, weight = 700, font = FONT_CN, min = 14) => {
  let s = size; do { g.font = `${weight} ${s}px ${font}`; if (measureBusText(g, text).width <= maxW || s <= min) break; s = Math.max(min, s-2); } while (true);
  return s;
};

export function createBusLcd(opt = {}) {
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  const modern = !!opt.modern;
  const st = {
    modern, date: '', bell: false,
    line: opt.line || '', color: hex(opt.color), dest: '', loop: !!opt.loop, next: '', after: '', cur: '',
    routeStops: [], routeIndex: 0,
    mode: 'run',            // run 行驶 | arrive 进站 | dwell 停站 | doors 关门 | terminal 终点
    tod: 8, weather: 'clear', load: 0, speed: 0, doorsOpen: false,
    t: 0, page: 0, pageT: 0, tick: 0, tickX: 16, temp: 24, lastKey: '',
  };
  const PAGES = ['next', 'route', 'card', 'next', 'card'];
  const PAGE_T = { next: 5, route: 4.5, card: 4 };
  const CARDS = ['civic', 'charter', 'info', 'green'];
  let greenI = 0, civicI = 0, cardI = -1, dirty = true, bodyKey = '';

  const bg = (c0, c1) => { const gr = g.createLinearGradient(0, TOP, 0, BOT); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fillRect(0, TOP, W, BOT - TOP); };
  const outTemp = () => {
    const base = { clear: 22, cloudy: 19, rain: 16, fog: 14 }[st.weather] ?? 20;
    return Math.round(base + 6 * Math.sin((st.tod - 9) / 24 * Math.PI * 2));
  };
  const clock = () => busClock(st.tod);
  const off = () => st.mode === 'off' || st.mode === 'dropoff';
  const direction = () => off() ? '非营运' : st.loop ? (st.dest || '环线') : st.dest ? '开往 ' + st.dest : '欢迎乘车';
  function drawModernTop() {
    g.fillStyle = '#073943'; g.fillRect(0, 0, W, TOP);
    g.textBaseline = 'middle'; g.textAlign = 'center';
    const line = st.line || '公交';
    g.font = `800 24px ${FONT_CN}`;
    const bw = Math.min(152, Math.max(64, Math.ceil(measureBusText(g, line).width) + 16));
    g.fillStyle = '#93f6cf'; g.fillRect(0, 0, bw, TOP);
    g.fillStyle = '#072e38'; g.fillText(line, bw/2, 21, bw-9);
    g.fillStyle = '#f2ffff'; g.textAlign = 'left';
    const dest = direction();
    fit(g, dest, W-bw-102, 21, 700); g.fillText(dest, bw+12, 21, W-bw-102);
    g.fillStyle = '#bdffed'; g.font = `700 27px ${FONT_NUM}`; g.textAlign = 'right'; g.fillText(clock(), W-12, 22);
  }
  function modernStop(label, labelEn, name) {
    const request = st.bell && (st.mode === 'run' || st.mode === 'arrive');
    const accent = request ? '#9d3400' : '#006053';
    g.fillStyle = '#eef9f6'; g.fillRect(0, TOP, W, BOT-TOP);
    g.fillStyle = request ? '#ffe5b5' : '#c2f1e3'; g.fillRect(0, TOP, 106, BOT-TOP);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = accent;
    const badge = request ? '停车请求' : label;
    fit(g, badge, 96, 24); g.fillText(badge, 53, TOP+51, 96);
    g.font = `700 16px ${FONT_NUM}`; g.fillText(request ? 'STOP REQ.' : labelEn, 53, TOP+77, 96);
    g.fillStyle = accent; g.fillRect(0, TOP+12, 106, 3);
    g.beginPath(); g.arc(53, TOP+13, 9, 0, Math.PI*2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(53, TOP+13, 4, 0, Math.PI*2); g.fill();
    g.fillStyle = '#07333d';
    const stop = name || '—', en = stopEnglish(name || '');
    fit(g, stop, 388, 46, 800); g.fillText(stop, 309, TOP+41, 388);
    g.fillStyle = '#176056';
    fit(g, en, 386, 23, 700, FONT_NUM, 14); g.fillText(en, 309, TOP+84, 386);
  }
  function modernRoute() {
    const names=st.routeStops, n=names.length;
    if (!n) return modernStop('下一站','NEXT STOP',st.next);
    g.fillStyle='#edf9f6';g.fillRect(0,TOP,W,BOT-TOP);
    const idx=Math.max(0, Math.min(n-1,st.routeIndex));
    const count=Math.min(3,st.loop?n:n-idx);
    g.textAlign='left';g.textBaseline='middle';g.fillStyle='#007f73';
    if (count>1) g.fillRect(27,TOP+21,4,34*(count-1));
    for(let r=0;r<count;r++){
      const i=(idx+r)%n,y=TOP+21+r*34;
      g.fillStyle='#007f73';g.beginPath();g.arc(29,y,r?7:11,0,Math.PI*2);g.fill();
      g.fillStyle='#fff';g.beginPath();g.arc(29,y,r?4:5,0,Math.PI*2);g.fill();
      g.fillStyle=r?'#376e70':'#064146';
      g.font=`700 20px ${FONT_NUM}`;g.fillText(String(i+1).padStart(2,'0'),49,y+1);
      fit(g,names[i],339,r?20:25,r?600:800);
      g.fillText(names[i],83,y+1,339);
      if(!r){g.fillStyle='#006354';g.font=`700 18px ${FONT_CN}`;g.fillText('下一站',439,y+1);}
    }
  }

  function drawTop() {
    if (modern) return drawModernTop();
    g.fillStyle = '#04122b'; g.fillRect(0, 0, W, TOP);
    // 线路号牌
    g.font = `800 24px ${FONT_CN}`;
    const bw = Math.max(54, measureBusText(g, st.line || '公交').width + 22);
    g.fillStyle = st.color; g.beginPath(); g.roundRect(6, 5, bw, 30, 6); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(st.line || '公交', 6 + bw / 2, 21);
    g.textAlign = 'left'; g.fillStyle = '#cfe3ff';
    const dest = direction();
    fit(g, dest, W - bw - 110, 20, 600); g.fillText(dest, bw + 16, 21, W-bw-110);
    g.textAlign = 'right'; g.fillStyle = '#ffd34d'; g.font = `700 26px ${FONT_NUM}`; g.fillText(clock(), W - 8, 22);
  }
  function drawNext(label, labelEn, name, accent) {
    if (modern) return modernStop(label, labelEn, name);
    if (st.bell && (st.mode === 'run' || st.mode === 'arrive')) {label='停车请求'; labelEn='STOP REQUESTED'; accent='#ffd34d';}
    bg('#07275a', '#0a3f86');
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = accent; g.font = `700 20px ${FONT_CN}`; g.fillText(label, 14, TOP + 18);
    g.fillStyle = 'rgba(255,255,255,.65)'; g.font = `600 15px ${FONT_NUM}`; g.fillText(labelEn, 14 + measureBusText(g, label).width * 1.35 + 10, TOP + 19);
    g.textAlign = 'center'; g.fillStyle = '#fff';
    fit(g, name || '—', W - 28, 46, 800); g.fillText(name || '—', W / 2, TOP + 58);
    const en = stopEnglish(name || '');
    g.fillStyle = '#9fd0ff'; fit(g, en, W - 28, 21, 600, FONT_NUM, 11); g.fillText(en, W / 2, TOP + 96, W - 28);
  }
  function drawRoute() {
    if (modern) return modernRoute();
    bg('#0a1b31', '#12395f');
    const stops = Array.isArray(st.routeStops) ? st.routeStops : [];
    const n = stops.length, rows = 4, idx = Math.max(0, Math.min(n - 1, Math.floor(st.routeIndex || 0)));
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#8ed4ff';
    g.font = `700 17px ${FONT_CN}`; g.fillText('线路站序', 14, TOP + 16);
    g.fillStyle = '#a8c0d8'; g.font = `600 13px ${FONT_CN}`; g.textAlign = 'right';
    g.fillText(n ? `全线 ${n} 站` : '站点信息', W - 14, TOP + 16);
    if (!n) {
      g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = `600 20px ${FONT_CN}`;
      g.fillText('暂无线路站序信息', W / 2, TOP + 64); return;
    }
    const first = st.loop ? idx - 1 : Math.max(0, Math.min(Math.max(0, n - rows), idx - 1));
    const rowH = 22, y0 = TOP + 32, cx = 23;
    g.strokeStyle = 'rgba(191,218,242,.42)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, y0 + rowH * (rows - 1)); g.stroke();
    for (let r = 0; r < Math.min(rows, n) && (st.loop || first + r < n); r++) {
      const i = (first + r + n) % n, y = y0 + r * rowH, active = i === idx, past = first + r < idx;
      g.fillStyle = active ? '#ffd34d' : past ? '#8a9aaa' : '#e5f1fb';
      g.beginPath(); g.arc(cx, y, active ? 5.5 : 4, 0, Math.PI * 2); g.fill();
      g.textAlign = 'right'; g.fillStyle = active ? '#ffd34d' : past ? '#8798a8' : '#aac2d8';
      g.font = `700 13px ${FONT_NUM}`; g.fillText(String(i + 1).padStart(2, '0'), 48, y);
      g.textAlign = 'left'; g.fillStyle = active ? '#fff' : past ? '#94a3b1' : '#e8f2fb';
      fit(g, stops[i], W - 142, active ? 19 : 17, active ? 800 : 600, FONT_CN, 12);
      g.fillText(stops[i], 62, y);
      if (active) {
        g.textAlign = 'right'; g.fillStyle = '#ffd34d'; g.font = `700 13px ${FONT_CN}`;
        g.fillText('下一站', W - 14, y);
      }
    }
    if (!st.loop && (first > 0 || first + rows < n)) {
      g.textAlign = 'right'; g.fillStyle = '#94b4d1'; g.font = `500 11px ${FONT_NUM}`;
      g.fillText(`${first + 1}–${Math.min(n, first + rows)} / ${n}`, W - 14, BOT - 7);
    }
  }

  function drawGreen() {
    bg('#0b5d2c', '#12843f');
    const [a, b] = LCD_GREEN[greenI % LCD_GREEN.length];
    // 叶子
    g.fillStyle = '#7ee08a'; g.beginPath(); g.ellipse(52, TOP + 54, 30, 15, -0.7, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#0b5d2c'; g.lineWidth = 2; g.beginPath(); g.moveTo(34, TOP + 76); g.lineTo(70, TOP + 34); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    fit(g, a, W - 130, 38, 800); g.fillText(a, W / 2 + 36, TOP + 42);
    g.fillStyle = '#d6ffd9'; fit(g, b, W - 130, 22, 600); g.fillText(b, W / 2 + 36, TOP + 84);
  }
  function drawCivic() {
    bg('#a3121a', '#c8201f');
    const [a, b] = LCD_CIVIC[civicI % LCD_CIVIC.length];
    g.fillStyle = '#ffd34d'; g.fillRect(0, TOP, W, 4); g.fillRect(0, BOT - 4, W, 4);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffe9a0'; g.font = `700 15px ${FONT_CN}`; g.fillText('公 益 广 告', W / 2, TOP + 18);
    g.fillStyle = '#fff'; fit(g, a, W - 30, 36, 800); g.fillText(a, W / 2, TOP + 52);
    g.fillStyle = '#ffe9a0'; fit(g, b, W - 30, 24, 700); g.fillText(b, W / 2, TOP + 90);
  }
  function drawCharter() {
    bg('#192846', '#233e62');
    g.fillStyle = '#ffc454'; g.fillRect(0, TOP, 7, BOT-TOP);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 19px ${FONT_CN}`; g.fillStyle = '#fff'; g.fillText(CHARTER_LINE, W/2, TOP+32, W-26);
    g.fillStyle = '#ffc454'; g.font = `700 35px ${FONT_CN}`; g.fillText('电话：' + CHARTER_PHONE, W/2, TOP+76, W-26);
  }
  function drawInfo() {
    bg('#101a2e', '#1b2c4d');
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = '#8fb4e8'; g.font = `600 17px ${FONT_CN}`;
    g.fillText('车厢温度', 18, TOP + 22); g.fillText('室外', 190, TOP + 22); g.fillText('载客', 330, TOP + 22);
    g.fillStyle = '#fff'; g.font = `700 40px ${FONT_NUM}`;
    g.fillText(st.temp.toFixed(0) + '℃', 18, TOP + 60);
    g.fillText(outTemp() + '℃', 190, TOP + 60);
    const lv = st.load < 0.35 ? '舒适' : st.load < 0.7 ? '适中' : '拥挤';
    g.fillStyle = st.load < 0.35 ? '#7ee08a' : st.load < 0.7 ? '#ffd34d' : '#ff7a6b'; g.font = `800 32px ${FONT_CN}`; g.fillText(lv, 330, TOP + 60);
    g.fillStyle = '#cfe3ff'; g.font = `600 19px ${FONT_CN}`;
    g.fillText(st.date + '  ' + clock(), 18, TOP + 96);
  }
  function drawBig(a, b, c0, c1, col = '#fff') {
    bg(c0, c1);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col;
    fit(g, a, W - 30, 42, 800); g.fillText(a, W / 2, TOP + 44);
    g.fillStyle = 'rgba(255,255,255,.8)'; fit(g, b, W - 30, 21, 600, FONT_CN, 11); g.fillText(b, W / 2, TOP + 88, W-30);
  }
  function drawTicker() {
    g.fillStyle = modern ? '#073943' : '#020a18'; g.fillRect(0, BOT, W, H - BOT);
    g.fillStyle = modern ? '#43e7b2' : st.color; g.fillRect(0, BOT, W, 2);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = modern ? '#f0fffa' : '#ffd34d';
    g.font = `600 22px ${FONT_CN}`;
    if (st.mode !== 'run' || st.bell) {
      g.textAlign = 'center';
      const msg = off() ? '临江公交  ·  ' + st.date + ' ' + clock()
        : st.mode === 'doors' ? '请勿倚靠车门，注意安全'
        : st.mode === 'terminal' ? '请带好随身物品，全部下车'
        : st.mode === 'dwell' ? '请从指定车门下车，留意站台高差'
        : st.bell ? '请提前做好下车准备' : '下车请提前按铃';
      g.fillText(msg, W/2, BOT+21, W-20);
      return;
    }
    const text = LCD_TICKER[st.tick % LCD_TICKER.length];
    if (st._ticker !== text) { st._ticker = text; st._tw = measureBusText(g, text).width; }
    g.fillText(text, st.tickX, BOT+21);
    if (st.tickX + st._tw < 0) { st.tickX = W; st.tick++; }
  }
  function drawBody() {
    drawTop();
    if (st.mode === 'off') drawBig('非营运', 'Out of service', '#162431', '#243446');
    else if (st.mode === 'dropoff') drawBig('车辆到场  请全部下车', 'Please alight here', '#492c01', '#925b0a');
    else if (st.mode === 'arrive') drawNext('即将到站', 'Arriving at', st.next, '#ffd34d');
    else if (st.mode === 'dwell') drawNext('本站', 'At stop', st.cur || st.next, '#ffd34d');
    else if (st.mode === 'doors') drawBig('车门即将关闭', 'Doors closing · 请注意安全', '#7a4a00', '#b06a00', '#fff3c4');
    else if (st.mode === 'terminal') drawNext('终点站', 'Terminal', st.cur || st.next, '#ffd34d');
    else {
      const pg = st.bell ? 'next' : PAGES[st.page % PAGES.length];
      if (pg === 'next') drawNext('下一站', 'Next Stop', st.next, '#7fd0ff');
      else if (pg === 'route') drawRoute();
      else {
        const card = CARDS[cardI % CARDS.length];
        if (card === 'green') drawGreen();
        else if (card === 'civic') drawCivic();
        else if (card === 'charter') drawCharter();
        else drawInfo();
      }
    }
  }
  return {
    canvas, tex, state: st, width: W, height: H,
    /** 更新显示内容；mode 或下一站变化时立刻切回“下一站”页 */
    set(info) {
      const routeChanged = st.line !== info.line || st.dest !== info.dest || (info.routeStops && info.routeStops !== st.routeStops);
      if (routeChanged || st.mode !== info.mode || st.next !== info.next || st.cur !== info.cur ||
          st.routeIndex !== info.routeIndex || st.bell !== info.bell) {
        dirty = true; st.page = 0; st.pageT = 0;
        if (routeChanged) { cardI=-1; st.tick=0; st.tickX=16; }
      }
      Object.assign(st, info);
      if (info.color != null) st.color = hex(info.color);
    },
    /** 字幕单独重画；站序、时钟和主画面没变时，不反复绘制整张屏。近景上限 20 Hz。 */
    update(dt, upload = true, near = true) {
      st.t += dt;
      const live = st.mode === 'run' && !st.bell;
      if (live) {
        st.pageT += dt; st.tickX -= dt * (modern ? 112 : 94);
        const pg = PAGES[st.page % PAGES.length];
        if (st.pageT >= PAGE_T[pg]) {
          st.pageT -= PAGE_T[pg]; st.page++; dirty = true;
          if (PAGES[st.page % PAGES.length] === 'card') {
            cardI++;
            greenI = civicI = Math.floor(cardI / CARDS.length);
          }
        }
      }
      const target = st.doorsOpen ? 24 + (outTemp() - 24) * .25 : 24 + Math.min(2, st.load * 2);
      st.temp += (target - st.temp) * Math.min(1, dt * .05);
      st._acc = (st._acc || 0) + dt;
      if (!dirty && st._acc < (near ? .05 : .25)) return false;
      st._acc = 0;
      const key = st.date + '|' + clock() + (CARDS[cardI%CARDS.length] === 'info' ? '|' + Math.round(st.temp) + '|' + outTemp() + '|' + (st.load < .35 ? 0 : st.load < .7 ? 1 : 2) : '');
      if (dirty || bodyKey !== key) { drawBody(); dirty=false; bodyKey=key; }
      else if (!live) return false;
      drawTicker();
      if (upload) tex.needsUpdate = true;
      return true;
    },
    /** AI 公交 / 未运营时的静态画面 */
    drawIdle() { st.mode = 'run'; st.next = st.next || ''; drawTop(); drawBig(st.line ? st.line + '  欢迎乘车' : '欢迎乘车', 'Welcome aboard', '#07275a', '#0a3f86'); drawTicker(); tex.needsUpdate = true; },
    redrawFonts() { st._ticker=null; dirty=true; this.update(0); },
    dispose() { tex.dispose(); },
  };
}
