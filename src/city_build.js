// 建筑生成：按类型/片区拼装（裙楼+塔楼、退台、转角塔楼、骑楼、红砖老楼、坡屋顶、厂房烟囱…），合并为少量网格
import * as THREE from 'three';
import { GeoBuilder, hex } from './city_geo.js';
import { facadeTextures } from './city_tex.js';
import { facadeTextures2 } from './city_tex2.js';

// Reuse the original storefront decision, without drawing another random value.
const shopHeights=new WeakMap();
export const storefrontHeight=lot=>shopHeights.get(lot);
const PAL = {
  glass: ['#ffffff', '#dfe8f2', '#e9e4da', '#cfd8de', '#c4d4e4', '#e6eef0'], curtain: ['#ffffff', '#cfe3f0', '#d8e0e8', '#bfd6e0', '#a9c4d8', '#d0dccf'],
  res: ['#ffffff', '#f3dcc4', '#dfe7ea', '#efe3c8', '#e6cfc8', '#d9e4d0', '#e8d8b8', '#cfd8e0', '#f0e6dc'],
  brick: ['#ffffff', '#e8d0c0', '#d8c4b8', '#c8a898', '#e0b8a0'], factory: ['#ffffff', '#d7dcde', '#c9d3db', '#e0dccc', '#bcc8cc'],
  podium: ['#ffffff', '#efe6d8', '#e0e4e8', '#f0dcdc', '#e4dccc', '#d8d0c4'],
  oldres: ['#d8cfc0', '#cbbfae', '#b9ab98', '#c8bcb0', '#a89a8a'],
};
const TILE = { glass: [14, 14], curtain: [16, 16], res: [13, 12], brick: [12, 11], factory: [24, 30], podium: [16, 6] };
const SIGNC = ['#c62828', '#1565c0', '#2e7d32', '#ef6c00', '#6a1b9a', '#00838f', '#f9a825', '#ad1457', '#4e342e', '#283593'];
const ROOFC = ['#6b6f73', '#5d6266', '#7a7d80', '#62686c'];

export function buildBuildings(lots, r, A) { const g = buildBuildingsSteps(lots, r, A); for (;;) { const q = g.next(); if (q.done) return q.value; } }
// 分步版本：每 16 个地块 yield 一次（World 分帧构建区块用），随机数消耗顺序与一次性构建相同
export function* buildBuildingsSteps(lots, r, A) {
  const G = {}; for (const k of Object.keys(TILE)) G[k] = new GeoBuilder();
  const detail = new GeoBuilder(), sign = new GeoBuilder(), ads = new GeoBuilder(), ground = new GeoBuilder();
  const pick = (a) => a[Math.floor(r() * a.length)];
  const metal = hex('#9aa0a6'), white = hex('#f4f4f2'), red = hex('#d32f2f');
  const shade = (c, k) => c.map(v => Math.min(1, v * k));

  let nLot=0, lastLot=0, lastNv=0;
  const builders=[...Object.values(G),detail,sign,ads,ground];
  const nv=()=>builders.reduce((n,g)=>n+g.nv,0);
  const split=()=>nLot-lastLot>=8 || nv()-lastNv>=2400;
  for (const l of lots) {
    if(split()){yield;lastLot=nLot;lastNv=nv();}
    nLot++;
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot), rx = Math.cos(l.rot), rz = -Math.sin(l.rot);
    const L = (a, b) => [l.x + rx * a + fx * b, l.z + rz * a + fz * b];     // a 沿宽度, b 沿深度(+ 朝街)
    const vp = (arr) => arr[Math.floor((l.v ?? r()) * arr.length) % arr.length];
    const roofDark = hex(vp(ROOFC));
    const body = (st, a, b, w, d, y0, h, col, roof) => {
      const p=L(a,b), geo=G[st], first=geo.nv;
      geo.box(p[0], y0, p[1], w, h, d, l.rot, col || hex(pick(PAL[st])), { uvU: TILE[st][0], uvV: TILE[st][1], topCol: roof || roofDark, uOff: r() });
      // Diffuse skylight falls off towards the street. Reuse the wall vertices.
      const base=y0>0?.85:.69;
      for(let j=3*first;j<3*geo.nv;j+=3){
        if(geo.n[j+1]>.99)continue;
        const low=geo.p[j+1]<y0+.1,k=low?base:1.037;
        geo.c[j]*=low?k*.966:k;geo.c[j+1]*=k;geo.c[j+2]*=low?k*1.079:k;
      }
    };
    const box = (gb, a, b, y0, w, h, d, col) => { const p = L(a, b); gb.box(p[0], y0, p[1], w, h, d, l.rot, col); };
    const roofKit = (w, d, y, n) => {
      for (let k = 0; k < n; k++) box(detail, (r() - 0.5) * w * 0.6, (r() - 0.5) * d * 0.6, y, 2 + r() * 3, 1.2 + r() * 1.8, 2 + r() * 3, hex(pick(['#8b9096', '#a3a7ab', '#7d848a'])));
      if (r() < 0.5) {
        const a = (r() - 0.5) * w * 0.5, b = (r() - 0.5) * d * 0.5;
        for (const [da, db] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(detail, a + da, b + db, y, 0.2, 1.6, 0.2, metal);
        box(detail, a, b, y + 1.6, 2.6, 2.2, 2.6, hex('#b0b4b8'));
      }
      box(detail, 0, d / 2 - 0.12, y, w, 0.9, 0.25, roofDark);
    };
    const pitched = (w, d, y, col, ridge = 0.45) => {   // 坡屋顶：两层收分近似
      box(detail, 0, 0, y, w + 0.8, 1.1, d + 0.8, col); box(detail, 0, 0, y + 1.1, w + 0.2, 1.0, d * 0.62, shade(col, 0.92)); box(detail, 0, 0, y + 2.1, w - 0.4, 0.6, d * ridge * 0.6, shade(col, 0.85));
    };
    const billboard = (y, w) => {
      const b = -l.d * 0.15;
      box(detail, -w * 0.4, b, y, 0.25, 3, 0.25, metal); box(detail, w * 0.4, b, y, 0.25, 3, 0.25, metal);
      const p = L(0, b + 0.2); ads.panel(p[0], y + 2.6, p[1], l.rot, w, w / 4, A.uv(Math.floor(r() * A.count)));
      box(detail, 0, b, y + 2.5, w + 0.3, w / 4 + 0.2, 0.3, hex('#333'));
    };
    const storefront = (w, sc, y = 3.3) => {
      shopHeights.set(l,y);
      const p = L(0, l.d / 2 + 0.15); sign.box(p[0], y, p[1], w * 0.92, 0.95, 0.3, l.rot, sc);
      const q = L(0, l.d / 2 + 0.9); sign.box(q[0], y - 0.6, q[1], w * 0.92, 0.1, 1.6, l.rot, sc.map(v => v * 0.6 + 0.35));
    };
    const cornerSide = r() < 0.5 ? -1 : 1;
    switch (l.type) {
      case 'tower': case 'office': case 'hotel': {
        const ph = 6 + Math.round(r() * 8);
        const pc = hex(vp(PAL.podium));
        body('podium', 0, 0, l.w, l.d, 0, ph, pc);
        storefront(l.w, hex(pick(SIGNC)));
        const st = l.type === 'hotel' ? 'glass' : (l.v < 0.55 ? 'curtain' : 'glass');
        const tw = l.w * (0.58 + r() * 0.2), td = l.d * (0.58 + r() * 0.2), tb = -l.d * 0.08;
        const col = hex(vp(PAL[st])), form = Math.floor((l.v * 7.3) % 1 * 5);
        if (l.type === 'tower' && l.h > 70) {
          if (form === 0) {          // 三段收分 + 天线
            const h1 = Math.round((l.h - ph) * 0.55), h2 = Math.round((l.h - ph) * 0.3);
            body(st, 0, tb, tw, td, ph, h1, col); body(st, 0, tb, tw * 0.82, td * 0.82, ph + h1, h2, col); body(st, 0, tb, tw * 0.6, td * 0.6, ph + h1 + h2, l.h - ph - h1 - h2, col);
            box(detail, 0, tb, l.h, 0.6, 18, 0.6, metal);
          } else if (form === 1) {   // 双塔连桥
            const ww = tw * 0.42;
            body(st, -tw * 0.29, tb, ww, td, ph, l.h - ph, col); body(st, tw * 0.29, tb, ww, td, ph, Math.round((l.h - ph) * 0.82), col);
            box(detail, 0, tb, l.h * 0.55, tw * 0.2, 6, td * 0.5, hex('#8a9aa8'));
          } else if (form === 2) {   // 斜切塔冠
            body(st, 0, tb, tw, td, ph, l.h - ph - 12, col);
            for (let k = 0; k < 4; k++) body(st, 0, tb - k * td * 0.1, tw, td * (1 - k * 0.22), l.h - 12 + k * 3, 3, col);
          } else if (form === 3) {   // 八角塔（叠错方盒）+ 冠灯
            body(st, 0, tb, tw * 0.9, td * 0.9, ph, l.h - ph, col);
            const p = L(0, tb); G[st].box(p[0], ph, p[1], tw * 0.9, l.h - ph - 3, td * 0.9, l.rot + Math.PI / 4, col, { uvU: TILE[st][0], uvV: TILE[st][1], topCol: roofDark, uOff: r() });
            sign.box(p[0], l.h, p[1], tw * 0.6, 1.2, td * 0.6, l.rot, hex('#e0f2f1'));
          } else {                   // 塔楼 + 屋顶直升机坪
            body(st, 0, tb, tw, td, ph, l.h - ph, col);
            box(detail, 0, tb, l.h, tw * 0.55, 2.5, td * 0.55, roofDark);
            const p = L(0, tb); detail.cyl(p[0], l.h + 2.5, p[1], tw * 0.24, tw * 0.24, 0.1, 12, hex('#2e7d32'));
          }
        } else if (l.corner && form < 3) {  // 街角：转角塔楼 / 退台
          body(st, 0, tb, tw, td, ph, Math.max(6, l.h - ph), col);
          const ca = cornerSide * (l.w / 2 - 5);
          body(st, ca, l.d / 2 - 6, 10, 10, 0, l.h + 8, shade(col, 0.95));
          box(detail, ca, l.d / 2 - 6, l.h + 8, 6, 3, 6, roofDark);
        } else {
          const steps = form === 4 ? 3 : 1;
          let h0 = ph, ww = tw, dd = td;
          for (let k = 0; k < steps; k++) { const hh = Math.round((l.h - ph) / steps); body(st, 0, tb - k * 2, ww, dd, h0, Math.max(5, hh), col); h0 += hh; ww *= 0.84; dd *= 0.8; }
          roofKit(ww / 0.84, dd / 0.8, l.h, 2);
          if (r() < 0.2) billboard(l.h, Math.min(14, tw));
        }
        if (l.type === 'hotel') { const p = L(0, l.d / 2 + 3); sign.box(p[0], 4.5, p[1], l.w * 0.6, 0.3, 5, l.rot, hex('#37474f')); }
        break;
      }
      case 'residential': case 'midrise': {
        const st = l.type === 'midrise' && l.v < 0.3 ? 'brick' : 'res';
        const col = hex(vp(PAL[st]));
        const hasShop = !l.inCompound && l.w > 20 && r() < 0.5, base = hasShop ? 5 : 0;
        if (hasShop) { body('podium', 0, 0, l.w, l.d, 0, 5, hex(vp(PAL.podium))); storefront(l.w, hex(pick(SIGNC))); }
        const terrace = l.corner && l.h > 30 && r() < 0.6;
        if (terrace) {   // 退台：两级
          const h1 = Math.round((l.h - base) * 0.7);
          body(st, 0, 0, l.w, l.d, base, h1, col); body(st, cornerSide * l.w * 0.15, -1, l.w * 0.7, l.d * 0.85, base + h1, l.h - base - h1, col);
        } else body(st, 0, 0, l.w, l.d, base, l.h - base, col);
        const floors = Math.floor((l.h - base) / 3), bays = Math.max(1, Math.floor(l.w / 6.5));
        const balc = Math.floor(l.v * 3);    // 0 交错阳台 1 通长阳台 2 凸窗
        const balcCol = hex(['#e8eaec', '#d0d4d8', '#f0e8dc'][balc]);
        for (let f = 1; f < floors; f += floors>32 ? 2 : 1) for (let k = 0; k < bays; k++) {
          if (terrace && f > floors * 0.7) break;
          if (balc === 0 && ((floors>32 ? (f-1)/2 : f) + k) % 2) continue;
          const a = -l.w / 2 + (k + 0.5) * (l.w / bays);
          if (balc === 2) box(detail, a, l.d / 2 + 0.3, base + f * 3 + 0.5, Math.min(2.4, l.w / bays - 2), 1.8, 0.6, balcCol);
          else box(detail, a, l.d / 2 + 0.6, base + f * 3 - 0.1, balc === 1 ? l.w / bays - 0.3 : Math.min(4.2, l.w / bays - 1), 1.1, 1.2, balcCol);
          if (r() < 0.15) box(detail, a + 1.4, l.d / 2 + 0.25, base + f * 3 + 1.4, 0.8, 0.55, 0.5, hex('#dcdcdc'));
          if(split()){yield;lastLot=nLot;lastNv=nv();}
        }
        const rt = Math.floor((l.v * 13) % 3);
        if (rt === 0 && l.h < 40) pitched(l.w, l.d, l.h, hex(pick(['#8e3b2b', '#5b6770', '#7a4a3a', '#3f5f7f'])));
        else if (rt === 1) { box(detail, 0, 0, l.h, l.w * 0.9, 3.2, l.d * 0.5, shade(col, 0.9)); box(detail, 0, 0, l.h + 3.2, l.w * 0.95, 0.4, l.d * 0.6, roofDark); }
        else { roofKit(l.w, l.d, l.h, 1); box(detail, l.w * 0.3, 0, l.h, 3, 3.5, 3, col); }
        break;
      }
      case 'oldres': {   // 老城区：红砖或灰墙多层，坡屋顶/平顶晾衣
        const brick = l.v < 0.55;
        const col = brick ? hex(pick(PAL.brick)) : hex(pick(PAL.oldres));
        body(brick ? 'brick' : 'res', 0, 0, l.w, l.d, 0, l.h, col);
        if (l.h > 9 && r() < 0.6) for (let f = 1; f * 3 < l.h - 1; f++) box(detail, 0, l.d / 2 + 0.4, f * 3 - 0.2, l.w * 0.8, 0.9, 0.8, hex('#9e9a92'));
        if (r() < 0.7) pitched(l.w, l.d, l.h, hex(pick(['#4a4f55', '#5a4038', '#6b3a2e', '#3e4a52'])));
        else { roofKit(l.w, l.d, l.h, 1); for (let k = 0; k < 3; k++) box(detail, -l.w / 3 + k * l.w / 3, 0, l.h + 1.4, 0.05, 0.05, l.d * 0.7, hex('#777')); }
        if (r() < 0.45) storefront(l.w, hex(pick(SIGNC)), 3.0);
        break;
      }
      case 'courtyard': {  // 四合院式：院墙 + 三面房 + 灰瓦
        const wall = hex('#b9b3a8'), tile = hex('#45494e');
        box(detail, 0, l.d / 2 - 0.2, 0, l.w, 2.6, 0.4, wall); box(detail, 0, -l.d / 2 + 0.2, 0, l.w, 2.6, 0.4, wall);
        box(detail, l.w / 2 - 0.2, 0, 0, 0.4, 2.6, l.d, wall); box(detail, -l.w / 2 + 0.2, 0, 0, 0.4, 2.6, l.d, wall);
        body('brick', 0, -l.d / 2 + 3, l.w - 1, 5, 0, l.h, hex('#c8c0b4'), tile); pitched(l.w - 1, 5, l.h, tile);
        body('brick', -l.w / 2 + 2.5, 0, 4, l.d - 11, 0, l.h - 0.6, hex('#c0b8ac'), tile);
        box(detail, 0, l.d / 2 - 0.1, 0, 2.2, 3.4, 0.7, hex('#7a2e22'));   // 门楼
        box(detail, 0, l.d / 2 - 0.1, 3.4, 3.2, 0.6, 1.4, tile);
        if (r() < 0.6) { const p = L(l.w * 0.2, 1); detail.box(p[0], 0, p[1], 0.4, 2.5, 0.4, 0, hex('#5b4330')); detail.box(p[0], 2.5, p[1], 3, 2.4, 3, 0.5, hex('#4c7d3a')); }
        break;
      }
      case 'arcade': {  // 骑楼：底层退进为廊、立柱沿人行道外缘、上层出挑
        const col = hex(pick(['#e8d9b8', '#d9c09a', '#e6d0c0', '#cfd8c8', '#e0c8a8', '#d0b8a0']));
        const over = 3.6;
        body('podium', 0, -1, l.w, l.d - 2, 0, 4.2, hex('#d8cbb4'));
        body(l.v < 0.4 ? 'brick' : 'res', 0, over / 2, l.w, l.d + over, 4.2, l.h - 4.2, col);
        for (let k = 0; k <= Math.max(1, Math.round(l.w / 4)); k++) {
          const a = -l.w / 2 + 0.3 + k * (l.w - 0.6) / Math.max(1, Math.round(l.w / 4));
          box(detail, a, l.d / 2 + over - 0.35, 0, 0.6, 4.2, 0.6, shade(col, 0.9));
        }
        box(detail, 0, l.d / 2 + over - 0.3, 4.0, l.w, 0.4, 0.7, shade(col, 0.85));
        box(detail, 0, l.d / 2 + over / 2, l.h, l.w + 0.3, 1.4, 0.4, shade(col, 0.95));   // 山花女儿墙
        if (r() < 0.5) box(detail, 0, l.d / 2 + over / 2, l.h + 1.4, l.w * 0.3, 1.2, 0.4, shade(col, 0.95));
        storefront(l.w, hex(pick(SIGNC)), 3.0);
        pitched(l.w, l.d * 0.6, l.h, hex('#6b3a2e'));
        break;
      }
      case 'shop': {
        const v = Math.floor(l.v * 3);
        body('podium', 0, 0, l.w, l.d, 0, l.h, hex(vp(PAL.podium)));
        storefront(l.w, hex(pick(SIGNC)));
        if (v === 0) pitched(l.w, l.d, l.h, hex(pick(['#8e3b2b', '#5b6770'])));
        else if (v === 1) { box(sign, 0, l.d / 2 - 1, l.h, l.w * 0.7, 2.2, 0.3, hex(pick(SIGNC))); roofKit(l.w, l.d, l.h, 1); }
        else roofKit(l.w, l.d, l.h, 1);
        break;
      }
      case 'mall': {
        body('podium', 0, 0, l.w, l.d, 0, l.h, hex('#f2efe8'));
        body('curtain', 0, l.d * 0.35, l.w * 0.35, l.d * 0.3, 0, l.h + 6);
        for (const a of [-0.3, 0.3]) { const p = L(l.w * a, l.d / 2 + 0.3); ads.panel(p[0], 6, p[1], l.rot, l.w * 0.25, l.w * 0.0625, A.uv(pick([3, 7, 14, 10]))); }
        storefront(l.w, hex('#b71c1c')); roofKit(l.w, l.d, l.h, 4); billboard(l.h, Math.min(20, l.w * 0.5));
        break;
      }
      case 'hospital': {
        body('podium', 0, 0, l.w, l.d, 0, 9, white);
        body('glass', 0, -l.d * 0.1, l.w * 0.8, l.d * 0.7, 9, l.h - 9, white, hex('#a8adb2'));
        const p = L(0, l.d / 2 + 0.2); sign.box(p[0], l.h - 4, p[1], 3.6, 1.2, 0.3, l.rot, red); sign.box(p[0], l.h - 5.2, p[1], 1.2, 3.6, 0.3, l.rot, red);
        box(detail, 0, l.d / 2 + 2, 3.6, l.w * 0.5, 0.3, 4, white);
        break;
      }
      case 'school': {
        const col = hex(pick(['#f5e6d0', '#e8d8c8', '#f0e0c0', '#d8c8b8']));
        body('res', 0, 0, l.w, l.d, 0, l.h, col, hex('#b5653e'));
        for (let k = -1; k <= 1; k += 2) box(detail, k * l.w * 0.32, l.d / 2 + 0.4, 0, 3, l.h + 0.5, 1.2, shade(col, 0.88));
        box(detail, 0, 0, l.h, l.w + 0.6, 0.6, l.d + 0.6, hex('#b5653e'));
        break;
      }
      case 'track': {  // 操场：红色跑道 + 绿茵 + 看台
        ground.box(l.x, 0, l.z, l.w, 0.05, l.d, l.rot, hex('#b0453a'));
        ground.box(l.x, 0.05, l.z, l.w - 12, 0.02, l.d - 12, l.rot, hex('#3f8f3a'));
        for (let k = -2; k <= 2; k++) box(ground, k * (l.w - 14) / 4, 0, 0.07, 0.15, 0.01, l.d - 14, white);
        for (const a of [-1, 1]) box(detail, a * (l.w - 16) / 2, 0, 0, 0.15, 2.4, 7, white);
        box(detail, 0, -l.d / 2 - 3, 0, l.w * 0.6, 2.5, 4, hex('#9aa0a6'));
        break;
      }
      case 'station': {
        body('curtain', 0, 0, l.w, l.d, 0, l.h);
        for (let k = 0; k < 4; k++) box(detail, 0, 0, l.h + k * 1.5, l.w - k * 6, 1.5, l.d - k * 3, hex('#5b7d99'));
        break;
      }
      case 'factory': case 'warehouse': case 'yard': {
        if (l.type === 'yard') {   // 堆场：地坪 + 集装箱/料堆
          ground.box(l.x, 0, l.z, l.w, 0.04, l.d, l.rot, hex('#8a8680'));
          const cc = ['#c62828', '#1565c0', '#2e7d32', '#ef6c00', '#6d4c41', '#9e9e9e'];
          for (let k = 0; k < 10; k++) box(detail, (r() - 0.5) * l.w * 0.8, (r() - 0.5) * l.d * 0.8, 0, 2.4, 2.6 * (1 + Math.floor(r() * 2)), 6, hex(pick(cc)));
          break;
        }
        const col = hex(vp(PAL.factory));
        body('factory', 0, 0, l.w, l.d, 0, l.h, col);
        const rf = Math.floor(l.v * 3);
        if (rf === 0) { const n = Math.max(2, Math.floor(l.w / 8)); for (let k = 0; k < n; k++) box(detail, -l.w / 2 + (k + 0.5) * l.w / n, 0, l.h, l.w / n * 0.5, 2.2, l.d * 0.95, hex('#8fa0ae')); }
        else if (rf === 1) { box(detail, 0, 0, l.h, l.w + 0.5, 1.6, l.d * 0.7, hex('#4f7ea8')); box(detail, 0, 0, l.h + 1.6, l.w, 1.0, l.d * 0.35, hex('#4f7ea8')); }
        else { box(detail, 0, 0, l.h, l.w * 0.3, 3, l.d * 0.3, hex('#9aa0a6')); for (let k = 0; k < 3; k++) box(detail, -l.w / 3 + k * l.w / 3, l.d * 0.3, l.h, 2, 1.2, 4, metal); }
        if (l.type === 'factory' && r() < 0.65) {   // 烟囱（圆柱 + 红白环）
          const p = L(l.w * 0.38, -l.d * 0.32), hh = l.h + 22 + r() * 22;
          detail.cyl(p[0], 0, p[1], 2.2, 1.4, hh, 10, hex('#a89c90'));
          detail.cyl(p[0], hh - 6, p[1], 1.62, 1.5, 2.5, 10, hex('#c62828'), false);
        }
        if (l.type === 'factory' && r() < 0.35) { const p = L(-l.w * 0.4, -l.d / 2 - 6); detail.cyl(p[0], 0, p[1], 4.5, 4.5, 12, 12, hex('#cfd3d6')); }
        box(detail, 0, l.d / 2 + 0.1, 0, Math.min(8, l.w * 0.3), 5, 0.2, hex('#5d6b74'));
        break;
      }
      case 'pavilion': {
        for (const [a, b] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) box(detail, a, b, 0, 0.35, 3.2, 0.35, hex('#8e3b2b'));
        box(detail, 0, 0, 3.2, 8, 0.5, 8, hex('#2f4f3f')); box(detail, 0, 0, 3.7, 5, 0.9, 5, hex('#2f4f3f')); box(detail, 0, 0, 4.6, 2, 0.8, 2, hex('#2f4f3f'));
        break;
      }
      case 'house': {
        body(l.h > 5 ? 'brick' : 'res', 0, 0, l.w, l.d, 0, l.h, hex(pick(['#efe8dc', '#e3d6c2', '#f4f1ea', '#d9cbb5', '#e8e0d0'])));
        pitched(l.w, l.d, l.h, hex(pick(['#8e3b2b', '#5b6770', '#a0522d', '#3f5f7f', '#44484c'])));
        if (r() < 0.6) { box(detail, 0, l.d / 2 + 4, 0, l.w + 2, 1.6, 0.25, hex('#cfc6b4')); box(detail, -l.w / 2 - 1, l.d / 2 + 2, 0, 0.25, 1.6, 4, hex('#cfc6b4')); box(detail, l.w / 2 + 1, l.d / 2 + 2, 0, 0.25, 1.6, 4, hex('#cfc6b4')); }
        break;
      }
      case 'gas': {
        for (const [a, b] of [[-8, -4], [8, -4], [-8, 4], [8, 4]]) box(detail, a, b, 0, 0.5, 5.5, 0.5, white);
        // 修复轮 3（S06）：充电站用绿色檐口、一排 6 个白色充电桩；加油站还是红檐口、两台蓝色加油机
        const ev = l.energy === 'charge';
        box(detail, 0, 0, 5.5, l.w, 0.9, l.d, white); box(sign, 0, l.d / 2, 5.5, l.w, 0.9, 0.1, hex(ev ? '#2e7d32' : '#d32f2f'));
        if (ev) for (let k = 0; k < 6; k++) box(detail, -10 + k * 4, 0, 0, 0.6, 1.9, 0.45, hex('#eceff1'));
        else for (const a of [-4, 4]) box(detail, a, 0, 0, 1.2, 1.7, 0.7, hex('#1565c0'));
        body('podium', 0, -l.d / 2 - 6, 14, 8, 0, 4, hex('#f5f5f5'));
        break;
      }
      default: body('res', 0, 0, l.w, l.d, 0, l.h);
    }
  }
  const geos={}, out={geos}, made=[];let done=false;
  try {
    for(const k of Object.keys(G))if(G[k].count){yield;geos[k]=yield* G[k].buildSteps();made.push(geos[k]);}
    for(const [k,b] of Object.entries({detail,sign,ads,ground})){yield;out[k]=yield* b.buildSteps();made.push(out[k]);}
    done=true;return out;
  } finally {if(!done)for(const geo of made)geo.dispose();}
}

export function buildingMaterials() {
  const tx = { glass: facadeTextures('glass', 31), res: facadeTextures('res', 7), factory: facadeTextures('factory', 13),
    curtain: facadeTextures2('curtain', 3), brick: facadeTextures2('brick', 5), podium: facadeTextures2('podium', 9) };
  const mats = {};
  for (const k of Object.keys(TILE)) {
    const gl = k === 'glass' || k === 'curtain';
    mats[k] = new THREE.MeshStandardMaterial({ map: tx[k].map, emissiveMap: tx[k].em, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: gl ? 0.25 : 0.85, metalness: gl ? 0.35 : 0 });
  }
  return mats;
}
