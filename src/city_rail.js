// 铁路建筑只表示城市侧的接驳设施。站内国铁运营未开放，不生成可上车的假列车。
import * as THREE from 'three';
import { GeoBuilder, hex } from './city_geo.js';
import { railPoint } from './rail_hubs.js';
import { FONT, FONT_NUM } from './metro/render_util.js';

const CLOCK = { a: -34, b: -11.7, y: 22, r: 3.45 };
const plaque = h => h.existing ? { y: 24.05, w: 40, height: 8 } :
  { b: -12.8, y: h.id === 'lj-tech' ? 7.2 : 9.1, w: h.id === 'lj-tech' ? 28 : 24, height: h.id === 'lj-tech' ? 4.4 : 5.7 };

export function railBuilding(h, { g, glass, lit, box, cyl, sph, beam }) {
  const central = h.id === 'lj-central', west = h.id === 'lj-west', tech = h.id === 'lj-tech';
  const C = hex, color = C(h.accent), dark = C('#263946'), white = C('#e5e7e3'), light = C('#fff3c8');
  const stone = C(central ? '#e8d4ae' : west ? '#d4e1e7' : '#aab5bd');
  const trim = C(central ? '#834330' : west ? '#15676e' : '#ee923d');
  const recess = C(central ? '#593c33' : '#234759'), W = h.w - 18, H = central ? 15.5 : west ? 16.2 : 12.1;
  const hall = h.solids.find(s => s.type === 'hall');
  const slab = (a, b, y, w, v, d, color) => {
    const p = railPoint(h, a, b);
    g.box(p.x, y, p.z, w, v, d, h.rot, color, { bottom: true });
  };
  // 斜屋面以四边形连续拼接，外沿用同一曲线做封边，仰视时不会露天。
  const roof = (a, b, y0, y1, front, rear) => {
    const at = (x,y,z) => { const p = railPoint(h,x,z); return [p.x,y,p.z]; };
    const q = [at(a,y0,front),at(b,y1,front),at(b,y1,rear),at(a,y0,rear)];
    const u = [0,0], n = [Math.sin(h.rot),0,Math.cos(h.rot)];
    const low = q.map(([x,y,z])=>[x,y-.48,z]);
    g.quad(...q,u,u,u,u,white,[0,1,0]);
    g.quad(...low,u,u,u,u,stone,[0,-1,0]);
    g.quad(q[0],q[1],low[1],low[0],u,u,u,u,tech ? trim : white,n);
    beam(g, a,y0,rear, b,y1,rear, .45, stone);
    beam(g, b,y1,rear, b,y1,front, .45, stone);
  };
  // 深色站场与岛式雨棚，轨道在两端罩棚下收束。临街面不露出悬空的断轨。
  const yard = h.solids.find(s => s.type === 'platforms'), ways = tech ? 1 : 2;
  box(g, 0, yard.b, 0, yard.w, .4, yard.d, dark);
  for (let i = 0; i < ways; i++) {
    const b = -h.rear + (i + .5) * yard.d / ways;
    box(g, 0, b, .4, yard.w, .82, 6.4, C('#b7b5af'));
    slab(0, b, 6.6, yard.w, .45, 9, white);
    for (const sd of [-1, 1]) {
      box(g, 0, b + sd * 3, 1.22, yard.w, .04, .15, C('#eab036'));
      for (const t of [-.72,.72]) box(g, 0, b + sd * 5 + t, .42, yard.w, .17, .11, C('#a1a6ae'));
      box(g, sd * (yard.w / 2 - .3), b, .4, .55, 3, yard.d / ways, stone);
    }
    for (let a = -48; a <= 48; a += 16) box(g, a, b, 1.2, .42, 5.4, .42, stone);
  }
  box(g, 0, -h.rear + .15, 0, yard.w, 3.4, .3, stone);

  // 三种轮廓：老城石材钟楼、西站起拱的空间桁架、开发区锯齿形采光顶。
  box(g, 0, hall.b, 0, W, H, hall.d, central ? C('#b56849') : recess);
  if (central) {
    for (const y of [1.1, 7.1, 14.6]) box(g, 0, hall.b, y, W + 1, .45, hall.d + 1, stone);
    slab(0, hall.b, H, W + 1.2, .65, hall.d + 1.2, stone);
    for (const sd of [-1, 1]) {
      slab(sd * 34, hall.b, H + .62, 15, .7, hall.d + 2, trim);
      box(g, sd * 34, -19, 0, 12, 16.7, 11.3, stone);
      for (let i = -2; i <= 2; i++) box(glass, sd * 34 + i * 2, -13.26, 6.8, 1.32, 7.7, .26, recess);
    }
    const { a } = CLOCK;
    box(g, a, -18.2, 16, 10.4, 11.6, 11.2, C('#b66846'));
    for (const sd of [-1,1]) box(g, a + sd * 4.7, -12.4, 16, .6, 11.6, .5, stone);
    for (let k = 0; k < 4; k++) slab(a, -18.2, 27 + k * .8, 12 - k * 2.2, .85, 13 - k * 2.2, k ? trim : stone);
    cyl(g, a, -18.2, 30, .22, .1, 3.8, 7, dark);
    box(g, 0, -17, 12, 30, 5.3, 7.4, stone);
    for (let k = 0; k < 3; k++) slab(0, -17, 17.2 + k * .55, 31 - k * 2.5, .55, 8, k ? trim : stone);
  } else if (west) {
    for (let k = 0; k < 16; k++) {
      const a = (k - 8) * 7.4, b = a + 7.4;
      const y = t => 16.2 + 6.5 * Math.cos(t / 59.2 * Math.PI / 2);
      roof(a,b,y(a)+.54,y(b)+.54,-7.5,hall.b-hall.d/2-2.5);
      for (const z of [-10, -17, -28, -42]) {
        beam(g, a, y(a), z, b, y(b), z, .45, white);
        beam(g, a, 15.8, z, b, y(b), z, .29, stone);
        beam(g, a, y(a), z, b, 15.8, z, .29, stone);
      }
      const p = (x,z) => { const t = railPoint(h,x,-13.88); return [t.x,z,t.z]; };
      const u = [0,0];
      glass.quad(p(a,H-.12),p(b,H-.12),p(b,y(b)+.02),p(a,y(a)+.02),u,u,u,u,C('#61979d'),[Math.sin(h.rot),0,Math.cos(h.rot)]);
    }
    for (const s of [-1,1]) {
      beam(g, s * 30, 5.6,-8, s * 19, 18.7,-9, .85, white);
      beam(g, s * 30, 5.6,-8, s * 42, 17,-9, .85, white);
    }
  } else {
    for (let i = -3; i <= 3; i++) {
      const x = i * 17;
      slab(x, hall.b, H, 17, .4, hall.d + 3, dark);
      roof(x-8.5,x+8.5,H+.6,H+3.55,-12,hall.b-hall.d/2-1.5);
      box(glass, x+8.33, hall.b, H + .4, .3, 2.85, hall.d + 2.5, C('#81a2b0'));
      for (const b of [-12.1,hall.b]) beam(g,x-8.4,H+.35,b,x+8.4,H+3.3,b,.48,trim);
    }
  }
  // 透亮的上下两层窗带、檐口、柱廊与候客雨棚。
  for (let j = -8; j <= 8; j++) {
    const a = j * W / 17, w = W / 17;
    box(glass, a, -13.86, .15, w - .48, 4.8, .28, C(j % 3 ? '#4d717d' : '#395669'));
    box(g, a, -13.64, .18, .16, 4.84, .18, stone);
    box(g, a, -13.63, 3.5, w - .18, .17, .13, stone);
    box(g, a + w / 2, -13.65, 0, .5, H - .7, .8, stone);
    if (central && Math.abs(Math.abs(a)-34) < 6) continue;
    box(glass, a, -13.8, 6.2, w - .65, H - 7.2, .5, C(central ? '#405867' : '#568797'));
    for (const i of [-1,0,1]) box(g, a + w * i * .24, -13.47, 6.2, .12, H - 7.2, .17, white);
  }
  if (!central) for (let i = 0; i < (west ? 3 : 2); i++) box(g, 0, -13.35, 7.5 + 2.8 * i, W, .19, .35, dark);
  for (const y of [5.1, H - .55]) slab(0, -13.45, y, W + .9, .45, 1.25, stone);
  slab(0, -10, 5.4, W - 6, .48, 10.8, stone);
  box(g, 0, -4.52, 5.35, W - 6, .65, .28, trim);
  box(lit, 0, -4.35, 5.33, W - 7, .085, .08, light);
  for (let a = -48; a <= 48; a += 4) {
    box(g, a, -9.9, 5.14, .22, .26, 10.5, dark);
    box(lit, a + 1, -8.9, 5.31, .2, .1, 5.3, light);
  }
  const p = plaque(h);
  slab(0, p.b - .36, p.y - .2, p.w + .5, p.height + .4, .6, central ? stone : dark);
  slab(0, -4.8, 3.92, 16.5, 1.37, .46, dark);
  for (const a of [-24,24]) slab(a, -7.26, 3.85, 9.7, 1.5, .34, dark);

  // 门廊下方的双扇玻璃门、防撞腰线和门头灯，不能将入口画成整片黑墙。
  for (const i of [-2,-1,0,1,2]) {
    const a = i * W / 17;
    box(g,a,-13.44,.03,4.75,3.42,.45,dark);
    for (const sd of [-1,1]) {
      const x = a + sd * 1.12;
      box(glass,x,-13.18,.12,2.13,3.07,.15,C('#85a9ae'));
      box(g,x,-13.085,1.08,2.12,.18,.04,trim);
      box(g,a + sd * .26,-13.02,.71,.07,1.07,.1,white);
      box(g,a + sd * 2.27,-13.14,.04,.12,3.21,.18,stone);
    }
    box(lit,a,-13.1,3.26,4.46,.11,.12,light);
  }
  // 站前铺装、座椅、带树池的绿岛。触觉引导带连到站房中央的接驳标识。
  box(g, 0, (h.front - 14) / 2, -.04, h.w, .07, h.front + 14, C('#c1beb4'));
  for (let a = -60; a <= 60; a += 4) box(g, a, (h.front - 14) / 2, .03, .074, .006, h.front + 14, C('#989b98'));
  for (let b = -12; b < h.front; b += 4) box(g, 0, b, .032, h.w, .006, .074, C('#989b98'));
  for (const sd of [-1,1]) {
    box(g, sd * 9, 6, .04, .4, .012, 38, C('#dcaa39'));
    box(g, sd * 26, 12, .04, 29, .012, 1, C('#8a928e'));
  }
  box(g, 0, 0, .04, 14, .018, .45, color);
  for (const s of h.solids) {
    const { a, b } = s;
    if (s.type === 'pillar') {
      box(g, a, b, .03, s.w, s.h, s.d, stone);
      box(g, a, b, .03, .75, .55, .75, dark);
      for (const j of [-1,1]) beam(g, a, 3.4, b, a + j * 1.5, 5.38, b, .28, stone);
    } else if (s.type === 'garden') {
      box(g, a, b, .03, s.w, .58, s.d, stone);
      box(g, a, b, .6, s.w - .6, .32, s.d - .6, C('#587c36'));
      for (const j of [-1,1]) {
        cyl(g, a + 2.5 * j, b, .9, .17, .13, 3.6, 6, C('#6a5240'));
        sph(g, a + 2.5 * j, b, 4.6, 2.1, C(j > 0 ? '#669347' : '#4d803e'), 1.14);
      }
    } else if (s.type === 'bench') {
      box(g, a, b, .43, 6, .15, 1.2, C('#855237'));
      box(g, a, b - .47, .58, 6, .42, .15, C('#926444'));
      for (const j of [-2,0,2]) box(g, a + j, b, .04, .18, .4, 1, dark);
    }
  }
}

// 四站的门楣和换乘牌共用 1 张图集；新站不各自常驻一套纹理和材质。
export function railSigns(city) {
  if (!city.railHubs?.length || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'), W = canvas.width = 1536, H = canvas.height = 1024;
  const ctx = canvas.getContext('2d'), g = new GeoBuilder(), group = new THREE.Group();
  const ink = '#112b40', cream = '#fff3cc', white = '#f5fafb';
  const text = (s, x, y, size, color, max, font = FONT, scale = 1) => {
    ctx.save(); ctx.translate(x,y); ctx.scale(scale,1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `800 ${size}px ${font}`;
    ctx.fillStyle = color; ctx.fillText(s, 0, 0, max / scale); ctx.restore();
  };
  const rect = (x,y,w,d,c) => { ctx.fillStyle=c; ctx.fillRect(x,y,w,d); };
  const uv = (x,y,w,d) => [(x+1)/W, 1-(y+d-1)/H, (x+w-1)/W, 1-(y+1)/H];
  for (const [i,h] of city.railHubs.entries()) {
    const base = 256 * i, central = h.id === 'lj-central', p = plaque(h);
    const panel = (a,b,y,w,d,area) => {
      const pos = railPoint(h, a, b);
      g.panel(pos.x,y,pos.z,h.rot,w,d,area);
    };
    const paper = central ? '#f1dfba' : h.accent;
    rect(0,base,896,256,paper);
    for (const y of [6,244]) rect(8,base+y,880,4,central ? '#ab7c39' : '#92ced3');
    const scale = (896/256) * p.height / p.w;
    text([...h.name].join(' '),448,base+104,140,central ? '#a52014' : white,816,FONT,scale);
    text(h.en,448,base+209,41,central ? '#54392a' : cream,782,FONT_NUM,scale);
    // 车站出口亭两侧是实际的地面步行距离，不把铁路站和同名地铁站画成一体。
    const e = city.metro.stations[h.sid].entrances.find(q => q.label === h.exit);
    const y = 768+i*64;
    rect(896,y,640,64,ink);
    text(`${h.metro} ${h.exit}  ·  ${h.name}  ${h.walkMetres} m`,1216,y+33,39,cream,598);
    for (const side of [-1,1]) {
      const rot = e.h + side * Math.PI/2;
      g.panel(e.x+Math.sin(rot)*2.65,2.86,e.z+Math.cos(rot)*2.65,rot,7.2,.69,uv(896,y,640,64));
    }
    if (h.existing) g.panel(600, p.y, -4933.94, 0, p.w, p.height, uv(0,base,896,256));
    else panel(0,p.b,p.y,p.w,p.height,uv(0,base,896,256));
    if (h.existing) continue;
    rect(896,base,640,256,ink);
    text(`${h.role}    |    站前广场`,1216,base+42,49,white,605,FONT,.61);
    panel(0,-4.54,3.96,16.25,1.28,uv(896,base,640,84));
    text(`地铁  ${h.lines.join('/')}号线   ${h.metro} ${h.exit}`,1216,base+128,52,cream,605);
    text(`公交  ${h.busLines.join('  /  ')}`,1216,base+215,47,white,602);
    panel(-24,-7.06,3.88,9.6,1.41,uv(896,base+86,640,84));
    panel(24,-7.06,3.88,9.6,1.41,uv(896,base+172,640,84));
    if (!central) continue;
    // 老站自鸣钟读游戏内时间；转动指针而不在每帧重传图集。
    const pos = railPoint(h, CLOCK.a, CLOCK.b);
    const clock = new THREE.Group(); clock.rotation.y = h.rot; clock.position.set(pos.x,CLOCK.y,pos.z); group.add(clock);
    const dial = document.createElement('canvas'); dial.width = dial.height = 256;
    const face = dial.getContext('2d'); face.translate(128,128);
    face.beginPath(); face.arc(0,0,126,0,Math.PI*2); face.fillStyle = cream; face.fill();
    face.strokeStyle = '#402a24'; face.lineWidth = 10; face.stroke();
    for (let k=0;k<60;k++) { face.fillStyle = '#2e2322'; face.fillRect(-1.8, -114, 3.6, k%5 ? 6 : 18); face.rotate(Math.PI/30); }
    const tex = new THREE.CanvasTexture(dial); tex.colorSpace = THREE.SRGBColorSpace;
    clock.add(new THREE.Mesh(new THREE.PlaneGeometry(2*CLOCK.r,2*CLOCK.r), new THREE.MeshBasicMaterial({map:tex,alphaTest:.45})));
    const hand = (w,l,z) => {
      const geo = new THREE.BoxGeometry(w,l,.08); geo.translate(0,l*.37,0);
      const m = new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0x2e211f})); m.position.z = z; clock.add(m); return m;
    };
    const hour = hand(.21,2.18,.1), minute = hand(.13,3,.2);
    group.userData.setHour = t => { hour.rotation.z = -t*Math.PI/6; minute.rotation.z = -(t%1)*Math.PI*2; };
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const labels = new THREE.Mesh(g.build(), new THREE.MeshBasicMaterial({map, toneMapped:false}));
  labels.name = 'rail-hub-signs'; group.add(labels); group.name = 'rail-wayfinding';
  return group;
}
