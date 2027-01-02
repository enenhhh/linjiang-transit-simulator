import {T1} from './tram/line.js';
import {approachVisualLayout} from './signal_lamp_layout.js';
import { platformGate } from './brt_gates.js';
import { stopZones } from './stop_zones.js';
import { buildZoneFront } from './stop_zone_render.js';
// 街道设施：行道树、路灯、站台、信号灯（返回放置数据 + 合并几何）
import * as THREE from 'three';
import { GeoBuilder, hex } from './city_geo.js';
import { busEntranceGuide } from './metro/bus_entrance_guide.js';
import { depotDrivewayAt, depotReservesAt } from './bus_depot_layout.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);
export function mat(x, y, z, h, sx = 1, sy = 1, sz = 1) { _q.setFromAxisAngle(_y, h); _p.set(x, y, z); _s.set(sx, sy, sz); return _m.compose(_p, _q, _s).clone(); }

import { stopGrid, gradeRoadConflict } from './city_furniture.js';
function nearStop(city, x, z, r) { return depotDrivewayAt(city.busDepots??[],x,z,r*.3) || stopGrid(city).near(x, z, r) || (city.nearMetroEnt ? city.nearMetroEnt(x, z, r) : false); }

// 行道树与路灯位置（按给定路段；inRect 限定公园/树林树木落在本区块）
// 树种 kind：0 香樟(阔叶) 1 雪松(针叶) 2 银杏/桂花(球形) 3 杨树(高瘦) 4 法桐(宽冠)
// 路灯 style：double 双臂高杆 single 单臂 short 庭院灯 lantern 宫灯 modern 弧形现代杆 bridge 桥灯
export function streetFurniture(city, rnd, edgeList = city.edges, inRect = () => true, rect = null) {
  const g=streetFurnitureSteps(city,rnd,edgeList,inRect,rect,false);
  for(;;){const r=g.next();if(r.done)return r.value;}
}
export function* streetFurnitureSteps(city, rnd, edgeList = city.edges, inRect = () => true, rect=null, staged=true) {
  const trees = [], lamps = [];let j=0;
  for (const e of edgeList) {
    if(staged&&++j%3===0)yield;
    const A = city.nodes[e.a], hw = city.edgeHalfWidth(e), SW = e.sw || city.sidewalk;
    const t0 = city.nodeRadius(e.a) + 6, t1 = e.length - city.nodeRadius(e.b) - 6;
    const style = e.gradeSep ? 'modern' : e.closed ? 'double' : e.lamp || 'single';
    for (const sd of [1, -1]) {
      const nx = -e.dir.z * sd, nz = e.dir.x * sd;
      const lampGap = { double: 34, single: 32, short: 32, lantern: 28, modern: 28, bridge: 30 }[style] || 32;
      const rural = e.outer && !e.closed;
      const latL = e.bridge ? hw + 2.9 : e.closed ? hw + 0.7 : hw + 0.7;
      if (!rural && !(e.closed && sd < 0)) for (let t = t0 + (sd > 0 ? 0 : lampGap / 2); t < t1; t += lampGap) {
        const lat = e.gradeSep ? hw + 0.45 : e.closed ? 0 : latL;
        const x = A.x + e.dir.x * t + nx * lat, z = A.z + e.dir.z * t + nz * lat;
        const y = e.gradeSep && city.edgeHeight ? city.edgeHeight(e, t / e.length) : 0;
        if (gradeRoadConflict(city, x, z, y + 12, y, 0.5, e.id)) continue;
        if (!e.closed && nearStop(city, x, z, 7)) continue;
        if (!e.closed && city.carriageDist && city.carriageDist(x, z, e.id) < 0.6) continue;
        lamps.push({ x, y, z, h: Math.atan2(-nx, -nz), style: e.closed && !e.gradeSep ? 'median' : style,
          reach: style === 'double' ? 2.8 : style === 'single' ? 1.8 : style === 'modern' ? 2.2 : 0.4,
          height: style === 'double' ? 11 : style === 'single' ? 8.5 : style === 'modern' ? 9 : style === 'bridge' ? 7 : style === 'lantern' ? 4.2 : 4.5 });
      }
      if (e.tree >= 0 && !e.bridge && !e.gradeSep) {
        const gap = e.treeGap || 10;
        for (let t = t0 + 4; t < t1; t += gap * (0.85 + rnd() * 0.3)) {
          const lat = e.closed || rural ? hw + 5 : hw + SW - Math.min(1.3, SW * 0.25);
          const x = A.x + e.dir.x * t + nx * lat, z = A.z + e.dir.z * t + nz * lat;
          if (nearStop(city, x, z, 8)) continue;
          if ((e.closed || rural) && rnd() < 0.5) continue;
          if (city.carriageDist && city.carriageDist(x, z, e.id) < 1.2) continue;
          if (city.water && city.water.inWater(x, z, 2)) continue;
          const kind = e.closed || rural ? 3 : (e.tree ?? 0);
          trees.push({ x, z, s: (kind === 4 ? 1.1 : 0.8) + rnd() * 0.4, kind, c: rnd() });
        }
      }
      // 中央绿带：主干道灌木、林荫大道成排乔木
      if (!e.tram && (e.cls === 'arterial' || e.greenMedian) && !e.closed && !e.bridge && !e.gradeSep && sd > 0) for (let t = t0 + 6; t < t1; t += e.greenMedian ? 9 : 14) {
        trees.push({ x: A.x + e.dir.x * t, z: A.z + e.dir.z * t, s: e.greenMedian ? 0.9 + rnd() * 0.2 : 0.55 + rnd() * 0.2, kind: e.greenMedian ? 2 : 1, c: rnd() });
      }
    }
  }
  // 公园树（避开湖面与园路，落在本区块）
  for (const p of city.parks) {
    const n = Math.floor(p.r * p.r / 260);
    // All candidates lie within this conservative park box. Still consume
    // the original two random draws for every point, including rejected ones.
    if (rect && (p.x+p.r < rect.x0 || p.x-p.r > rect.x1 || p.z+p.r < rect.z0 || p.z-p.r > rect.z1)) {
      for (let i=0;i<n;i++){rnd();rnd();}
      continue;
    }
    for (let i = 0; i < n; i++) {
      if(staged&&i>0&&i%256===0)yield;
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * p.r * 0.95;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (!inRect(x, z)) continue;
      if (p.lake && Math.hypot(x - p.x - p.r * 0.2, z - p.z) < p.r * 0.42) continue;
      if (city._roadDist && city._roadDist(x, z) < 2) continue;
      if (city.inLandmark && city.inLandmark(x, z, 4)) continue;
      if (city.water && city.water.inWater(x, z, 4)) continue;
      trees.push({ x, z, s: 0.8 + rnd() * 0.8, kind: [0, 1, 2, 4][Math.floor(rnd() * 4)], c: rnd() });
    }
  }
  for (const f of city.forests || []) {
    if (!inRect(f.x, f.z)) continue;
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * f.r;
      trees.push({ x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r, s: 0.9 + rnd() * 0.9, kind: rnd() < 0.5 ? 1 : 3, c: rnd() });
    }
  }
  const accepted=[];
  for(let i=0;i<trees.length;i++){
    if(staged&&i>0&&i%48===0)yield;
    const t=trees[i];if(!depotReservesAt(city.busDepots??[],t.x,t.z,3)&&!gradeRoadConflict(city,t.x,t.z,10*t.s,0,3))accepted.push(t);
  }
  return {trees:accepted,lamps};
}

// 路灯合并几何：杆件进 pole，灯头进 head（夜间自发光），地面光斑进 spot
export function buildLampGeo(lamps, pole, head, spot) {
  const g=buildLampGeoSteps(lamps,pole,head,spot,false);for(;;)if(g.next().done)return;
}
export function* buildLampGeoSteps(lamps,pole,head,spot,staged=true) {
  let j=0;
  const metal = hex('#6d737a'), dark = hex('#3a3f44'), red = hex('#9b2d20'), white = [1, 1, 1];
  for (const l of lamps) {
    if(staged&&++j%16===0)yield;
    const start = [pole.nv, head.nv, spot.nv];
    const fx = Math.sin(l.h), fz = Math.cos(l.h);
    const at = (d) => [l.x + fx * d, l.z + fz * d];
    switch (l.style) {
      case 'double': case 'median': {
        pole.cyl(l.x, 0, l.z, 0.16, 0.1, l.height, 6, metal, false);
        for (const s of l.style === 'median' ? [1, -1] : [1, -0.35]) {
          const [hx, hz] = at(l.reach * s); pole.box((l.x + hx) / 2, l.height - 0.15, (l.z + hz) / 2, 0.08, 0.08, Math.abs(l.reach * s), l.h, metal);
          head.box(hx, l.height - 0.3, hz, 0.4, 0.14, 0.8, l.h, white);
          const [px,pz]=at((l.reach+2.8)*s);
          spot.decal(px, pz, l.h, 17, 28, 0.05, [0, 0, 1, 1]);
        }
        break;
      }
      case 'single': case 'modern': {
        pole.cyl(l.x, 0, l.z, 0.12, 0.08, l.height, 6, l.style === 'modern' ? hex('#c8ccd0') : metal, false);
        const [hx, hz] = at(l.reach);
        if (l.style === 'modern') { const [mx, mz] = at(l.reach * 0.5); pole.box(mx, l.height + 0.3, mz, 0.07, 0.07, l.reach, l.h, hex('#c8ccd0')); head.box(hx, l.height + 0.1, hz, 0.25, 0.1, 1.1, l.h, white); }
        else { pole.box((l.x + hx) / 2, l.height - 0.1, (l.z + hz) / 2, 0.08, 0.08, l.reach, l.h, metal); head.box(hx, l.height - 0.2, hz, 0.35, 0.12, 0.7, l.h, white); }
        const [px,pz]=at(l.reach+2.5);
        spot.decal(px, pz, l.h, 15, 26, 0.05, [0, 0, 1, 1]);
        break;
      }
      case 'short': {
        pole.cyl(l.x, 0, l.z, 0.07, 0.07, l.height, 6, dark, false);
        head.box(l.x, l.height, l.z, 0.45, 0.6, 0.45, 0, white); pole.box(l.x, l.height + 0.6, l.z, 0.6, 0.12, 0.6, 0, dark);
        spot.decal(l.x, l.z, 0, 9, 9, 0.05, [0, 0, 1, 1]);
        break;
      }
      case 'lantern': {   // 老城区：木杆挑出红灯笼
        pole.box(l.x, 0, l.z, 0.18, l.height, 0.18, l.h, hex('#4a3426'));
        const [hx, hz] = at(0.9); pole.box((l.x + hx) / 2, l.height - 0.1, (l.z + hz) / 2, 0.08, 0.08, 0.9, l.h, hex('#4a3426'));
        head.cyl(hx, l.height - 1.0, hz, 0.28, 0.28, 0.75, 8, red);
        spot.decal(hx, hz, 0, 8, 8, 0.05, [0, 0, 1, 1]);
        break;
      }
      case 'bridge': {
        pole.cyl(l.x, 0, l.z, 0.12, 0.12, l.height, 8, hex('#d8dde2'), false);
        head.sphere(l.x, l.height + 0.2, l.z, 0.35, 6, white);
        const [px,pz]=at(1.5);
        spot.decal(px, pz, l.h, 10, 16, 0.05, [0, 0, 1, 1]);
        break;
      }
    }
    if (l.y) for (const [i, g] of [pole, head, spot].entries()) for (let k = start[i]; k < g.nv; k++) g.p[k * 3 + 1] += l.y;
  }
}

// 站台：雨棚 + 座椅 + 站牌（站牌贴图使用图集）
export function buildShelters(city, atlas, stopList = city.stops, arrivalAtlas = null) {
  const g=buildSheltersSteps(city,atlas,stopList,arrivalAtlas,false);
  for(;;){const r=g.next();if(r.done)return r.value;}
}
export function* buildSheltersSteps(city, atlas, stopList = city.stops, arrivalAtlas = null, staged=true) {
  const g = new GeoBuilder(), glass = new GeoBuilder();
  const gates=[];
  const signs = atlas.textures.map(() => new GeoBuilder());
  const arrivalSigns = (arrivalAtlas?.textures || []).map(() => new GeoBuilder());
  const metroSigns = [];
  const steel = hex('#7f8890'), roof = hex('#2d5d9a'), bench = hex('#9b7448'), pole = hex('#c8ccd0');
  let cell = 0;
  let nStop=0;for(const st of stopList){
    if(staged&&nStop++>0)yield;
    const layout = stopZones(city, st);
    const h = st.h, fx = Math.sin(h), fz = Math.cos(h), rx = -Math.cos(h), rz = Math.sin(h);
    const P = (a, b) => [st.x + fx * a + rx * b, st.z + fz * a + rz * b];
    if (st.brt) {
      // BRT 站台：加长抬高站台（两端坡道）+ 通长悬挑雨棚 + 半高安全门 + 闸机/售检票亭 + 站廊玻璃 + BRT 标识牌
      const teal = hex('#00897b'), tealD = hex('#00695c'), white = hex('#f2f5f4'), steelW = hex('#dfe5e8'), yellow = hex('#f5c518'), slab = hex('#c9c5ba'), dark = hex('#3b474d');
      const e = city.edges[st.edge], U = e && city.usableLength ? city.usableLength(e) : 999;
      const HL = Math.max(10, Math.min(layout.split ? 19.5 : 17, Math.min(st.s ?? 999, U - (st.s ?? 0)) - 4));        // 半长：离路口近的站自动缩短
      const B = (a, b, y0, w, hh, len, col, opt) => { const q = P(a, b); g.box(q[0], y0, q[1], w, hh, len, h, col, opt); };
      const GL = (a, b, y0, w, hh, len, col) => { const q = P(a, b); glass.box(q[0], y0, q[1], w, hh, len, h, col); };
      // 5×7 点阵「BRT」。face=-1：字面朝来车方向（法线 -f，沿 +r 排字）；face=+1：法线 +f；face=0：朝车行道（法线 -r，沿 -f 排字）
      const FONT = [['11110', '10001', '10001', '11110', '10001', '10001', '11110'], ['11110', '10001', '10001', '11110', '10100', '10010', '10001'], ['11111', '00100', '00100', '00100', '00100', '00100', '00100']];
      const brtText = (a0, b0, yTop, px, face, col) => {
        const W = 19 * px;
        FONT.forEach((rows, li) => rows.forEach((row, r) => {
          for (let c0 = 0; c0 < 5; c0++) {
            if (row[c0] !== '1') continue; let c1 = c0; while (c1 < 4 && row[c1 + 1] === '1') c1++;
            const u = -W / 2 + (li * 7 + (c0 + c1 + 1) / 2) * px, len = (c1 - c0 + 1) * px, y0 = yTop - (r + 1) * px;
            if (face === 0) B(a0 - u, b0, y0, 0.05, px, len, col);
            else B(a0, b0 + (face < 0 ? u : -u), y0, len, px, 0.05, col);
            c0 = c1;
          }
        }));
      };
      // 站台板、坡道、警示带
      B(0, 0.2, 0.15, 4.4, 0.2, HL * 2, slab);
      for (const sg of [-1, 1]) { B(sg * (HL + 0.6), 0.2, 0.15, 4.4, 0.13, 1.2, slab); B(sg * (HL + 1.6), 0.2, 0.15, 4.4, 0.06, 0.8, slab); }
      B(0, -1.8, 0.35, 0.34, 0.03, HL * 2, yellow);
      B(0, -2.03, 0.15, 0.06, 0.2, HL * 2, teal);
      // 立柱 + 悬挑梁 + 雨棚（净高 3.7m，向车行道一侧挑出，公交车顶不会碰到）
      const nc = Math.max(3, Math.round((HL * 2 - 3) / 6.2)), c0 = -(HL - 1.5), dc = (HL * 2 - 3) / nc;
      for (let k = 0; k <= nc; k++) { const a = c0 + k * dc; B(a, 1.55, 0.35, 0.22, 3.7, 0.22, steelW); B(a, -0.7, 3.95, 5.0, 0.16, 0.18, steelW); B(a, 2.26, 0.35, 0.08, 2.9, 0.12, tealD); }
      B(0, -0.75, 4.11, 5.5, 0.12, HL * 2 - 0.6, teal, { topCol: white });
      B(0, -0.75, 4.23, 1.5, 0.1, HL * 2 - 4, white);
      B(0, -3.5, 3.7, 0.14, 0.62, HL * 2 - 0.6, tealD);                 // 临车行道一侧檐口
      B(0, 2.0, 3.86, 0.1, 0.34, HL * 2 - 0.6, white);
      for (const a of [-HL * 0.5, HL * 0.5]) brtText(a, -3.6, 4.26, 0.07, 0, white);
      // 站廊后墙：玻璃 + 线路图/广告灯箱
      GL(0, 2.26, 0.45, 0.05, 2.7, HL * 2 - 2.4, hex('#a8e0d8'));
      B(0, 2.26, 0.35, 0.1, 0.12, HL * 2 - 2.4, tealD); B(0, 2.26, 3.15, 0.1, 0.1, HL * 2 - 2.4, tealD);
      for (const a of [-HL * 0.45, HL * 0.3]) { B(a, 2.12, 1.05, 0.08, 1.45, 2.6, white); B(a, 2.11, 2.5, 0.1, 0.24, 2.6, teal); }
      // 半高安全门：对着车门的位置留口，其余为玻璃栏板
      const gaps = []; for (let a = 3; a <= Math.min(13, HL - 4); a += 6) gaps.push(a); for (let a = -3; a >= -Math.min(13, HL - 4); a -= 6) gaps.push(a);
      gaps.sort((x, y) => x - y);
      gates.push(platformGate(st,HL,gaps,g,glass,tealD,teal,steelW));
      // 两端：售检票亭 + 闸机
      for (const sg of [-1, 1]) {
        const a = sg * (HL - 1.3);
        B(a, 1.35, 0.35, 1.5, 2.5, 1.7, tealD, { topCol: white }); GL(a - sg * 0.86, 1.35, 1.3, 1.1, 0.9, 0.04, hex('#cfeee9'));
        for (const b of [-1.25, -0.45, 0.35]) B(a, b, 0.35, 0.16, 1.0, 1.0, steelW, { topCol: dark });
        B(a, -0.45, 2.75, 2.0, 0.12, 0.14, teal);
      }
      // 座椅
      for (let k = 0; k < nc; k++) { const a = c0 + (k + 0.5) * dc; if (Math.abs(a) > HL - 3.5) continue; B(a, 1.6, 0.78, 0.5, 0.06, 2.8, bench); B(a, 1.82, 0.84, 0.06, 0.4, 2.8, bench); for (const o of [-1.1, 1.1]) B(a + o, 1.6, 0.35, 0.4, 0.43, 0.08, steel); }
      // BRT 标识牌（上游一端，朝来车方向）
      const ta = -(HL + 3.4), tb = -0.5;
      for (const o of [-1.0, 1.0]) B(ta, tb + o, 0.15, 0.16, 3.2, 0.16, steelW);
      B(ta, tb, 3.3, 2.5, 1.35, 0.22, teal, { topCol: white }); B(ta, tb, 3.3, 2.54, 0.14, 0.26, white);
      brtText(ta - 0.14, tb, 4.5, 0.11, -1, white); brtText(ta + 0.14, tb, 4.5, 0.11, 1, white);
      // 地面标线：非机动车道在站台前改为人行优先的斑马线段
      const bw = e ? e.bikeW || 0 : 0;
      if (bw > 0.8) for (const a of gaps) for (let k = -2; k <= 2; k++) B(a + k * 0.62, -2.2 - bw / 2, 0.02, bw - 0.35, 0.035, 0.34, white);
    } else if (!layout.hub && !layout.split) {
    // 站台平台（抬高人行道一点）
    const pc = P(0, 0); g.box(pc[0], 0.15, pc[1], 3.4, 0.08, 12, h, hex('#b9b4a8'));
    // 立柱
    for (const a of [-3.6, 0, 3.6]) { const p = P(a, 0.8); g.box(p[0], 0.2, p[1], 0.12, 2.6, 0.12, h, steel); }
    // 顶棚（略向路一侧挑出）
    const pr = P(0, -0.1); g.box(pr[0], 2.8, pr[1], 2.6, 0.14, 8.2, h, roof, { topCol: hex('#e6e9ec') });
    const pe = P(0, -1.35); g.box(pe[0], 2.6, pe[1], 0.1, 0.34, 8.2, h, hex('#ffffff'));
    // 后挡玻璃
    const pb = P(0, 0.85); glass.box(pb[0], 0.4, pb[1], 0.05, 2.3, 7.2, h, hex('#a8d0e6'));
    // 座椅
    const ps = P(0, 0.45); g.box(ps[0], 0.45, ps[1], 0.5, 0.06, 4.5, h, bench);
    for (const a of [-2, 2]) { const p = P(a, 0.45); g.box(p[0], 0.2, p[1], 0.4, 0.25, 0.08, h, steel); }
    }
    for (const zone of layout.zones) {
      const c = atlas.cells[cell], ac = arrivalAtlas?.cells?.[cell]; cell++;
      buildZoneFront(st, zone, P, g, glass, signs[c.atlas], c, ac && arrivalSigns[ac.atlas], ac);
    }
    const guide=busEntranceGuide(city,st);
    if(guide) {
      // 换乘导向仍是一站一牌，独立设杆，避免和分区雨棚/双面屏相互遮挡。
      const point=guide.next, end=layout.zones[0].along;
      const sbx=P(st.brt ? 11.8 : layout.split || layout.hub ? end+4.97 : 4.82, st.brt ? -.28 : -.5);
      if (st.brt || layout.split || layout.hub) g.box(sbx[0],.23,sbx[1],.09,2.75,.09,h,pole);
      else g.box(sbx[0],2.78,sbx[1],.09,.19,.09,h,pole);
      const bw=1.39, hh=.35, y=2.97;
      g.box(sbx[0],y-.015,sbx[1],bw+.02,hh+.03,.14,h,hex('#183f52'));
      for(const face of [-1,1]) {
        const angle=face>0?h:h+Math.PI, vx=point.x-st.x,vz=point.z-st.z;
        const arrow=Math.atan2(vx*Math.cos(angle)-vz*Math.sin(angle),-vx*Math.sin(angle)-vz*Math.cos(angle));
        metroSigns.push({...guide,bus:true,x:sbx[0]+fx*.08*face,z:sbx[1]+fz*.08*face,h:angle,y,w:bw,hh,arrow});
      }
    }
  }
  const out={gates,frame:null,glass:null,signs:[],arrivalScreens:[],metroSigns}, made=[];let done=false;
  const finish=function*(b){if(staged){yield;return yield* b.buildSteps();}return b.build();};
  try{
    out.frame=yield* finish(g);made.push(out.frame);out.glass=yield* finish(glass);made.push(out.glass);
    for(const gate of gates)gate.bind(out.frame,out.glass);
    for(const b of signs){const x=yield* finish(b);out.signs.push(x);made.push(x);}
    for(const b of arrivalSigns){const x=yield* finish(b);out.arrivalScreens.push(x);made.push(x);}
    done=true;return out;
  }finally{if(!done)for(const x of made)x.dispose();}
}

// 信号灯：每个 signal 路口每个进口方向一组
export function signalPlacements(city,signals=null) {
  const list = [];
  const rail=city.seed===20261029?new Set(T1.gates.map(g=>g.node)):new Set();
  for (const n of city.nodes) {
    const railBank=rail.has(n.id)&&n.edges?.length>=3&&!n.grade&&!n.roundaboutId&&!n.outer;
    const railOnly=!n.signal&&railBank;
    if (!n.signal&&!railOnly) continue;
    const r = city.nodeRadius(n);
    for (const id of n.edges) {
      const e = city.edges[id];
      const inDir = e.b === n.id ? 1 : -1;           // 驶入该节点的方向
      const ux = e.dir.x * inDir, uz = e.dir.z * inDir; // 驶向路口
      const hw = city.edgeHalfWidth(e);
      const rx = -uz, rz = ux;                         // 驾驶者右侧
      // 对向远侧（路口另一侧）右手边立杆，悬臂伸向左侧覆盖车道
      let px = n.x + ux * (r - 2) + rx * (hw + 1.2), pz = n.z + uz * (r - 2) + rz * (hw + 1.2);
      // 远侧立杆若落在其他道路车行道上，改为进口道近侧（停止线后右侧人行道）
      if (city.carriageDist && city.carriageDist(px, pz) < 0.5) { px = n.x - ux * (r + 2) + rx * (hw + 1.2); pz = n.z - uz * (r + 2) + rz * (hw + 1.2); }
      // A split rail bank needs room for individual heads, including the
      // ordinary circular indication where that junction already has one.
      const arm=railBank?Math.max(railOnly?4.45:6.65,Math.min(hw+.5,13)):Math.min(hw+.5,9);
      const extra=signals?.visualArrowHeads?.get(n.id);
      let span=null;
      if(extra?.edge===id){
        // An audited natural T/skew ingress has no through exit. Its old
        // far-side circular cabinet can face a building courtyard instead
        // of the actual road. Place its vertical bank at the approach
        // stop line, on the right sidewalk, with the real lane-centre span.
        if(extra.bank==='natural-left'){
          for(const back of [2,5,8,11,14]){
            px=n.x-ux*(r+back)+rx*(hw+1.2);pz=n.z-uz*(r+back)+rz*(hw+1.2);
            if(!city.carriageDist||city.carriageDist(px,pz)>=.5)break;
          }
        }
        // If the adjacent frontage/viaduct road also overlaps the
        // default pole footprint, move outward to the first verified
        // non-carriageway position. The motor-lane span below then
        // lengthens the cabinet's arm accordingly.
        if(city.carriageDist&&city.carriageDist(px,pz)<.5){
          const bx=px,bz=pz;
          for(const side of [2,3,4,5,6,8]){
            const x=bx+rx*(side-1.2),z=bz+rz*(side-1.2);
            if(city.carriageDist(x,z)>=.5){px=x;pz=z;break;}
          }
        }
        const U=city.usableLength(e),at=Math.max(0,U-2);
        const inner=city.laneCenter(e,inDir,0,at),outer=city.laneCenter(e,inDir,e.lanes-1,at);
        const off=q=>(px-q.x)*rx+(pz-q.z)*rz;
        span={directionSpanLo:Math.max(.72,Math.min(off(inner),off(outer))),directionSpanHi:Math.max(off(inner),off(outer))};
      }
      list.push(approachVisualLayout(city,{node:n.id,edge:id,x:px,z:pz,h:Math.atan2(-ux,-uz),arm,lx:rx,lz:rz,railBank:!!railBank,railOnly:!!railOnly,...span},signals));
    }
  }
  return list;
}

export function buildSignalPoles(sigs) {
  const g = new GeoBuilder(), col = hex('#5c6166'), dark = hex('#1d1f22');
  for (const s of sigs) {
    g.box(s.x, 0, s.z, 0.28, 6.6, 0.28, s.h, col);
    // 悬臂：沿驾驶者左侧方向（-r）
    const ax = s.x - s.lx * s.arm / 2, az = s.z - s.lz * s.arm / 2;
    g.box(ax, 6.2, az, s.arm, 0.18, 0.18, s.h, col);
    // 灯箱 + 倒计时箱
    const hx=s.x-s.lx*s.headAt,hz=s.z-s.lz*s.headAt;
    const cx=s.x-s.lx*s.cdAt,cz=s.z-s.lz*s.cdAt;
    // A full directional bank has no redundant circular primary or
    // secondary lamp. One cabinet per approach is reserved for its timer.
    if(!s.directional&&!s.railOnly){
      g.box(hx,4.9,hz,1.25,.45,.35,s.h,dark);
      g.box(s.x,2.6,s.z,.35,1.1,.3,s.h,dark);
    }
    if(s.countdownEnabled){
      g.box(cx,s.cdY-.27,cz,.85,.55,.25,s.h,dark);
      if(s.directional)g.box(cx,s.cdY+.28,cz,.15,Math.max(.1,6.2-s.cdY-.28),.15,s.h,col);
    }
    s.head={x:hx,z:hz};s.cd={x:cx,z:cz,y:s.cdY};
  }
  return g.build();
}
