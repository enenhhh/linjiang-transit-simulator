import { highSpeedYard, airportExterior, hubShell } from './transport_geometry.js';
// 手工建模地标（每个造型不同）+ 小区围墙/大门 + 桥梁上部结构。全部输出到少量合并几何
import { railBuilding } from './city_rail.js';
import { GeoBuilder, hex } from './city_geo.js';
import { buildHighrises } from './city_highrises.js';
import { busHeadquartersShell } from './city_bus_hq.js';
import { phoenixTower } from './phoenix_tower.js';

const C = (h) => hex(h);
export function buildLandmarks(city) {
  const g = new GeoBuilder(), glass = new GeoBuilder(), lit = new GeoBuilder();
  const out = [];
  for (const lm of city.landmarks) {
    const rot = lm.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
    // 局部坐标 (a 东向宽度, b 南向深度) → 世界
    const P = (a, b) => [lm.x + c * a + s * b, lm.z - s * a + c * b];
    const box = (gb, a, b, y0, w, h, d, col, r2 = 0) => { const p = P(a, b); gb.box(p[0], y0, p[1], w, h, d, rot + r2, col); };
    const cyl = (gb, a, b, y0, r0, r1, h, n, col, cap=true) => { const p = P(a, b); gb.cyl(p[0], y0, p[1], r0, r1, h, n, col, cap); };
    const sph = (gb, a, b, y, r, col, sy = 1) => { const p = P(a, b); gb.sphere(p[0], y, p[1], r, 10, col, sy); };
    const beam = (gb, a0, y0, b0, a1, y1, b1, w, col) => { const p = P(a0, b0), q = P(a1, b1); gb.beam([p[0], y0, p[1]], [q[0], y1, q[1]], w, col); };
    const plaza = (w, d, col = '#c9c2b4') => box(g, 0, 0, 0, w, 0.12, d, C(col));
    switch (lm.kind) {
      case 'busHQ': busHeadquartersShell({ g, glass, lit, box, P, rot }); break;
      case 'tvtower': {
        plaza(150, 150, '#bfc6c0');
        phoenixTower(lm, { g, glass, lit });
        break;
      }
      case 'stadium': {   // 体育中心：椭圆多层看台 + 外倾罩棚 + 绿茵场
        plaza(lm.w + 40, lm.d + 40, '#c2bcb0');
        const A = lm.w / 2, B = lm.d / 2, N = 48;
        const ring = (sc, y0, h, col, out = 0) => {
          for (let k = 0; k < N; k++) {
            const a0 = k / N * Math.PI * 2, a1 = (k + 1) / N * Math.PI * 2, am = (a0 + a1) / 2;
            const p0 = P(Math.cos(a0) * A * sc, Math.sin(a0) * B * sc), p1 = P(Math.cos(a1) * A * sc, Math.sin(a1) * B * sc);
            const q0 = P(Math.cos(a0) * A * (sc + out), Math.sin(a0) * B * (sc + out)), q1 = P(Math.cos(a1) * A * (sc + out), Math.sin(a1) * B * (sc + out));
            const n = P(Math.cos(am) * 10, Math.sin(am) * 10);
            g.quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [q1[0], y0 + h, q1[1]], [q0[0], y0 + h, q0[1]], [0, 0], [0, 0], [0, 0], [0, 0], col, [n[0] - lm.x, 0.3, n[1] - lm.z]);
          }
        };
        ring(1.0, 0, 30, C('#e8e8e4'));                // 外墙
        for (let t = 0; t < 4; t++) ring(0.62 + t * 0.09, t * 6, 6, C(t % 2 ? '#c0392b' : '#1f5fa6'), 0.09);   // 看台
        ring(0.98, 30, 12, C('#f5f7f8'), -0.3);        // 罩棚内倾
        box(g, 0, 0, 0.13, A * 1.0, 0.05, B * 0.8, C('#3f8f3a'));
        box(g, 0, 0, 0.12, A * 1.15, 0.04, B * 0.95, C('#b0453a'));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, sx * A * 0.75, sz * B * 0.75, 0, 0.6, 0.6, 50, 6, C('#9aa0a6'));
        break;
      }
      case 'railHub': railBuilding(lm, { g, glass, lit, box, cyl, sph, beam }); break;
      case 'hsr': {       // 高铁站：大跨波浪屋顶 + 玻璃立面 + 站前广场 + 站台雨棚
        plaza(lm.w + 60, 260, '#cfc8ba');
        const W = lm.w, D = lm.d;
        hubShell({...lm,rot}, {g,glass,lit}, false);
        const N = 24;
        for (let k = 0; k < N; k++) {   // 拱形屋面（沿深度方向起拱）
          const t0 = k / N, t1 = (k + 1) / N, b0 = -30 - D / 2 - 8 + t0 * (D + 16), b1 = -30 - D / 2 - 8 + t1 * (D + 16);
          const y0 = 22 + Math.sin(t0 * Math.PI) * 14, y1 = 22 + Math.sin(t1 * Math.PI) * 14;
          const a = P(-W / 2 - 10, b0), b = P(W / 2 + 10, b0), cc = P(W / 2 + 10, b1), d = P(-W / 2 - 10, b1);
          g.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [cc[0], y1, cc[1]], [d[0], y1, d[1]], [0, 0], [0, 0], [0, 0], [0, 0], C(k % 6 === 0 ? '#9aa4ac' : '#d8dee3'), [0, 1, 0]);
        }
        for (let k = -5; k <= 5; k++) box(g, k * W / 11, -30 + D / 2 + 6, 0, 1.6, 22, 1.6, C('#e6e9ec'));
        box(g, 0, -30 + D / 2 + 0.6, 23.9, 40.4, 8.3, .6, C('#1d3d58'));
        for (let j=-16; j<=16; j++) box(g,j*7,-30+D/2+.1,0,.34,22,.42,C('#b9c9d6'));
        for (const y of [8.7,14.7,21]) box(g,0,-30+D/2+.1,y,W,.34,.53,C('#a6b5c1'));
        for(const [l,r] of [[-120,1.4],[4.6,45.4],[48.6,120]]) box(g,(l+r)/2,25.1,3.8,r-l,.34,.53,C('#a6b5c1'));
        for (const y of [4.3,21.42]) box(lit,0,-30+D/2+.4,y,W,.18,.18,C('#ffedd0'));
        for (let j=-5; j<=5; j++) box(g,j*20,76,.12,.18,.016,104,C('#a19d96'));
        for (let j=3; j<=12; j++) box(g,0,j*10,.12,274,.013,.2,C('#a19d96'));
        highSpeedYard(lm, {g,glass,lit});
        for (let k = -3; k <= 3; k++) { cyl(g, k * 28, 70, 0, 1.6, 1.6, 0.6, 10, C('#9aa0a6')); }
        break;
      }
      case 'gov': {       // 市政府：对称主楼 + 柱廊 + 国徽墙 + 大广场与旗杆
        plaza(300, 260, '#d7d0c2');
        box(g, 0, -40, 0, lm.w, lm.h * 0.62, lm.d, C('#e9e4d8'));
        box(g, 0, -40, lm.h * 0.62, lm.w * 0.45, lm.h * 0.38, lm.d * 0.8, C('#ede8dc'));
        for (const a of [-1, 1]) box(g, a * lm.w * 0.38, -40, lm.h * 0.62, lm.w * 0.18, 8, lm.d * 0.7, C('#e0dbd0'));
        for (let k = -7; k <= 7; k++) box(g, k * 7, -40 + lm.d / 2 + 4, 0, 1.8, 18, 1.8, C('#f4f1ea'));
        box(g, 0, -40 + lm.d / 2 + 4, 18, 110, 2.5, 9, C('#d8d2c4'));
        box(glass, 0, -40, 4, lm.w - 4, lm.h * 0.62 - 6, lm.d + 0.4, C('#7da0b8'));
        box(lit, 0, -40 + lm.d / 2 + 0.3, lm.h * 0.62 - 6, 6, 6, 0.4, C('#d4a017'));
        cyl(g, 0, 50, 0, 0.25, 0.18, 28, 6, C('#ccd0d4'));
        box(lit, 3.2, 50, 24, 6, 4, 0.1, C('#d32f2f'));
        for (let k = 0; k < 8; k++) box(g, -100 + k * 28.5, 90, 0, 5, 0.5, 40, C('#4f8a38'));
        break;
      }
      case 'opera': {     // 大剧院：双曲贝壳屋顶 + 水池
        plaza(260, 190, '#d2ccc0');
        box(g, 0, 0, 0, 230, 0.3, 160, C('#4f7d96'));
        const shell = (a0, sc, col) => {
          const N = 16, M = 10;
          for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
            const f = (u, v) => { const th = u * Math.PI, ph = v * Math.PI; return [a0 + Math.cos(th) * 60 * sc, Math.sin(th) * Math.sin(ph) * 40 * sc, Math.cos(ph) * 45 * sc]; };
            const q = [f(i / N, j / M), f((i + 1) / N, j / M), f((i + 1) / N, (j + 1) / M), f(i / N, (j + 1) / M)].map(([a, y, b]) => { const p = P(a, b); return [p[0], y, p[1]]; });
            const m = f((i + 0.5) / N, (j + 0.5) / M), pm = P(m[0], m[2]), pc = P(a0, 0);
            g.quad(q[0], q[1], q[2], q[3], [0, 0], [0, 0], [0, 0], [0, 0], col, [pm[0] - pc[0], m[1] + 1, pm[1] - pc[1]]);
          }
        };
        shell(-35, 1.0, C('#eef1f3')); shell(48, 0.72, C('#e3e8ec'));
        box(glass, -35, 0, 0, 100, 16, 50, C('#a8c8dc')); box(glass, 48, 0, 0, 70, 12, 40, C('#a8c8dc'));
        break;
      }
      case 'wheel': {     // 摩天轮：双圆环 + 辐条 + A 字支架 + 吊厢
        plaza(150, 90, '#cbbfa8');
        const R = 44, cy = 52, N = 32, cab = 24;
        for (const sd of [-2.2, 2.2]) {
          for (let k = 0; k < N; k++) {
            const a0 = k / N * Math.PI * 2, a1 = (k + 1) / N * Math.PI * 2;
            beam(g, Math.cos(a0) * R, cy + Math.sin(a0) * R, sd, Math.cos(a1) * R, cy + Math.sin(a1) * R, sd, 0.9, C('#e8e8e8'));
            if (k % 2 === 0) beam(g, 0, cy, sd, Math.cos(a0) * R, cy + Math.sin(a0) * R, sd, 0.3, C('#cfd4d8'));
          }
          beam(g, -24, 0, sd * 4, 0, cy, sd, 1.6, C('#b0b8c0')); beam(g, 24, 0, sd * 4, 0, cy, sd, 1.6, C('#b0b8c0'));
        }
        beam(g, 0, cy, -6, 0, cy, 6, 2.4, C('#808890'));
        const cc = ['#e53935', '#fdd835', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa'];
        for (let k = 0; k < cab; k++) { const a = k / cab * Math.PI * 2; box(lit, Math.cos(a) * R, 0, cy + Math.sin(a) * R - 4.2, 3, 3.2, 3.6, C(cc[k % cc.length])); }
        box(g, 0, 26, 0, 30, 6, 12, C('#e0c090'));
        for (let k = 0; k < 6; k++) cyl(g, -60 + k * 9, -25, 0, 2.5, 0.2, 8, 8, C(cc[k % cc.length]));   // 游乐园尖顶小亭
        break;
      }
      case 'pagoda': {    // 文峰塔：八角七层楼阁式砖塔 + 塔刹
        plaza(70, 70, '#b9b0a0');
        box(g, 0, 0, 0, 26, 2, 26, C('#a89c88'));
        let y = 2, r0 = 10;
        for (let k = 0; k < 7; k++) {
          const hh = 6.4 - k * 0.35, rr = r0 - k * 0.9;
          cyl(g, 0, 0, y, rr, rr * 0.97, hh, 8, C(k % 2 ? '#c9b48e' : '#c2ab84'),false);
          cyl(g, 0, 0, y + hh, rr + 2.4, rr - 0.9, 1.2, 8, C('#3e4448'), k===6);   // 出檐
          cyl(g,0,0,y+hh-.14,rr*.97,rr+2.4,.14,8,C('#6d3929'),false);
          for (let face=0;face<8;face++) {
            const angle=(face+.5)*Math.PI/4, radius=rr*Math.cos(Math.PI/8);
            const frame=(offset,dy,width,height,tint)=>{
              const x=(radius+.05)*Math.sin(angle)+offset*Math.cos(angle);
              const z=(radius+.05)*Math.cos(angle)-offset*Math.sin(angle);
              box(g,x,z,y+dy,width,height,.08,C(tint),angle);
            };
            const span=rr*.57;
            if(k||face){
              const pt=P((radius+.06)*Math.sin(angle),(radius+.06)*Math.cos(angle));
              glass.panel(pt[0], y+1.1, pt[1], rot+angle, span, hh-2.13, [0,0,1,1], C('#44322d'));
              for(const side of [-1,1])frame(side*span/2,.1,.25,hh-.2,'#9d452b');
              frame(0,.88,span+.55,.24,'#873725');
              frame(0,hh-1,span+.63,.19,'#c79c58');
            }
          }
          y += hh + 1.2;
        }
        cyl(g, 0, 0, y, 2.4, 0.4, 8, 8, C('#8a6d3b'));
        sph(g, 0, 0, y + 3.2, 1.3, C('#c8a040'));
        cyl(g, 0, 0, y, 0.25, 0.1, 14, 6, C('#c8a040'));
        break;
      }
      case 'gate': {      // 南门城楼：骑跨道路的城台（门洞留出车行净空）+ 重檐歇山城楼
        const hw = lm.span || 14, wall = C('#8a8478');
        for (const sd of [-1, 1]) box(g, sd * (hw + 9), 0, 0, 18, 12, 22, wall);
        box(g, 0, 0, 9.5, hw * 2 + 36, 2.5, 22, wall);
        for (const sd of [-1, 1]) box(g, sd * (hw + 30), 0, 0, 24, 8, 8, C('#7d776b'));   // 残存城墙
        box(g, 0, 0, 12, hw * 2 + 30, 1, 18, C('#6f6a60'));
        box(g, 0, 0, 13, hw * 2 + 10, 6, 11, C('#9b2d20'));
        for (let k = -4; k <= 4; k++) box(g, k * (hw * 2 + 10) / 8, 6.3, 13, 0.7, 6, 0.7, C('#7a2016'));
        box(g, 0, 0, 19, hw * 2 + 18, 1.4, 17, C('#3b4045'));
        box(g, 0, 0, 20.4, hw * 2 + 4, 4.5, 9, C('#9b2d20'));
        box(g, 0, 0, 24.9, hw * 2 + 12, 1.4, 14, C('#3b4045'));
        box(g, 0, 0, 26.3, hw * 2 - 2, 2.4, 6, C('#33383c'));
        box(lit, 0, 7.2, 21.4, 5, 1.6, 0.3, C('#1a2a6c'));
        break;
      }
      case 'hospital': {  // 医院：H 形住院楼 + 门诊裙楼 + 屋顶停机坪 + 红十字
        plaza(260, 220, '#d6d6d0');
        box(g, 0, 20, 0, 160, 16, 60, C('#f4f4f2'));
        for (const sd of [-1, 1]) box(g, sd * 45, -30, 0, 26, lm.h, 80, C('#f0f2f2'));
        box(g, 0, -30, 0, 64, lm.h * 0.7, 20, C('#e8eef0'));
        for (const sd of [-1, 1]) box(glass, sd * 45, -30, 4, 26.4, lm.h - 8, 60, C('#8fb3c8'));
        cyl(g, 45, -30, lm.h, 9, 9, 0.3, 16, C('#2e7d32'));
        // 医院标识是门楣招牌，不用整块红色自发光遮挡上沿。
        box(g, 0, 50.26, 13.9, 1.25, 3.8, 0.16, C('#ad3b44')); box(g, 0, 50.32, 15.18, 3.8, 1.24, 0.13, C('#ad3b44'));
        box(g, 0, 56, 3.5, 60, 0.5, 12, C('#e0e0e0'));
        break;
      }
      case 'univ': {      // 大学主楼：中轴对称 + 钟楼 + 门前草坪 + 校门牌坊
        plaza(240, 300, '#cfc6b0');
        box(g, 0, -60, 0, lm.w, 26, lm.d, C('#c9a27c'));
        box(g, 0, -60, 26, 30, 30, 26, C('#c09872'));
        box(g, 0, -60, 56, 16, 10, 16, C('#b08862'));
        cyl(g, 0, -60, 66, 9, 0.5, 9, 4, C('#5a6066'));
        box(lit, 0, -60 + 13.2, 44, 7, 7, 0.4, C('#f5f5f5'));
        for (const sd of [-1, 1]) box(g, sd * 75, -40, 0, 30, 18, 60, C('#c9a27c'));
        box(g, 0, 40, 0.13, 60, 0.06, 120, C('#4f8a38'));
        for (const sd of [-1, 1]) box(g, sd * 20, 135, 0, 4, 12, 4, C('#9b2d20'));
        box(g, 0, 135, 12, 50, 3, 5, C('#3b4045'));
        box(lit, 0, 137.6, 9, 22, 2.5, 0.3, C('#c8a040'));
        break;
      }
      case 'mall': {      // 共享占地逻辑，两个项目用不同外轮廓和材质；没有整面自发光广告墙
        const retail=lm.id==='mall', face=lm.d/2;
        plaza(260, 200, retail?'#d0cbc2':'#c2c9ce');
        box(g, 0, 0, 0, lm.w, lm.h, lm.d, C(retail?'#ded4c0':'#d9e3e8'));
        if(retail){
          cyl(glass, 0, face, 0, 34, 34, lm.h + 6, 16, C('#638899'));
          cyl(g, 0, face, lm.h+5.8, 34.4, 33.6, .94, 16, C('#ad9470'));
        } else {
          box(glass, 0, face+13.7, 0, 62, lm.h+8, 33.1, C('#527489'));
          box(g, 0, face+13.7, lm.h+7.75, 62.6, 1.0, 33.4, C('#839fad'));
        }
        for(const y of [9.6,21.6,lm.h-1.2])
          box(g,0,face+.19,y,lm.w,.39,.54,C(retail?'#bca581':'#768e9d'));
        box(g, 0, -20, lm.h, lm.w * 0.6, 0.6, lm.d * 0.5, C(retail?'#638958':'#748a83'));
        break;
      }
      case 'expo': {      // 会展中心：多跨折板屋面展厅 + 入口高塔
        plaza(lm.w + 60, lm.d + 80, '#cdc6b6');
        const n = 5, hw = lm.w / n;
        for (let k = 0; k < n; k++) {
          const a = -lm.w / 2 + (k + 0.5) * hw;
          box(g, a, -10, 0, hw - 4, 18, lm.d, C('#e4e8ec'));
          for (let j = 0; j < 2; j++) { const p0 = P(a - hw / 2 + 2 + j * (hw - 4) / 2, -10 - lm.d / 2), p1 = P(a - hw / 2 + 2 + (j + 1) * (hw - 4) / 2, -10 + lm.d / 2), y0 = 18 + j * 10, y1 = 28 - j * 10;
            const A0 = [p0[0], y0, p0[1]], B0 = P(a - hw / 2 + 2 + (j + 1) * (hw - 4) / 2, -10 - lm.d / 2), C0 = [p1[0], y1, p1[1]], D0 = P(a - hw / 2 + 2 + j * (hw - 4) / 2, -10 + lm.d / 2);
            g.quad(A0, [B0[0], y1, B0[1]], C0, [D0[0], y0, D0[1]], [0, 0], [0, 0], [0, 0], [0, 0], C('#b8c4cc'), [0, 1, 0]); }
        }
        box(glass, 0, -10 + lm.d / 2 + 0.3, 0, lm.w - 10, 12, 0.5, C('#9cc2dc'));
        box(g, -lm.w / 2 + 20, lm.d / 2 + 10, 0, 12, 60, 12, C('#d0d6dc'));
        box(lit, -lm.w / 2 + 20, lm.d / 2 + 16.2, 48, 10, 8, 0.4, C('#1565c0'));
        break;
      }
      default: break;
    }
    out.push(lm.id);
  }
  // 修复轮 3（S06）：城市广场 —— 浅色铺装、四角花坛、中间一根灯柱
  for (const pz of city.plazas || []) {
    const c = Math.cos(pz.rot), s = Math.sin(pz.rot), P = (a, b) => [pz.x + c * a + s * b, pz.z - s * a + c * b];
    g.box(pz.x, 0, pz.z, pz.w, 0.14, pz.d, pz.rot, C('#cfc6b4'));
    g.box(pz.x, 0.14, pz.z, pz.w * 0.42, 0.03, pz.d * 0.42, pz.rot, C('#b9ad96'));
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = P(a * pz.w * 0.36, b * pz.d * 0.36); g.box(p[0], 0.14, p[1], 5, 0.5, 5, pz.rot, C('#8d8478')); g.box(p[0], 0.64, p[1], 4.4, 0.5, 4.4, pz.rot, C('#4f8f3e')); }
    g.box(pz.x, 0.14, pz.z, 0.5, 9, 0.5, pz.rot, C('#5d6670')); lit.box(pz.x, 9.1, pz.z, 1.6, 0.5, 1.6, pz.rot, C('#ffe9b0'));
  }
  // 小区围墙 + 大门 + 内部绿地；校园围墙
  for (const cp of city.compounds || []) {
    const c = Math.cos(cp.rot), s = Math.sin(cp.rot), P = (a, b) => [cp.x + c * a + s * b, cp.z - s * a + c * b];
    const wall = C(cp.campus ? '#b8a890' : '#c8c0b0');
    const sides = [[0, cp.d / 2, cp.w, true], [0, -cp.d / 2, cp.w, true], [cp.w / 2, 0, cp.d, false], [-cp.w / 2, 0, cp.d, false]];
    sides.forEach(([a, b, len, horiz], k) => {
      const gate = k === cp.gate, gw = cp.campus ? 24 : 14;
      const seg = (o0, o1) => { const m = (o0 + o1) / 2, L = o1 - o0; if (L < 0.5) return; const p = horiz ? P(a + m, b) : P(a, b + m); g.box(p[0], 0, p[1], horiz ? L : 0.35, 2.2, horiz ? 0.35 : L, cp.rot, wall); };
      if (gate) { seg(-len / 2, -gw / 2); seg(gw / 2, len / 2);
        for (const sd of [-1, 1]) { const p = horiz ? P(a + sd * gw / 2, b) : P(a, b + sd * gw / 2); g.box(p[0], 0, p[1], 1.6, cp.campus ? 9 : 5.5, 1.6, cp.rot, C(cp.campus ? '#9b2d20' : '#8a8f94')); }
        const p = horiz ? P(a, b) : P(a, b); g.box(p[0], cp.campus ? 9 : 5.5, p[1], horiz ? gw + 2 : 2.4, 1.2, horiz ? 2.4 : gw + 2, cp.rot, C(cp.campus ? '#3b4045' : '#5d6670'));
        lit.box(p[0], cp.campus ? 7.6 : 4.2, p[1], horiz ? gw * 0.6 : 0.3, 1.0, horiz ? 0.3 : gw * 0.6, cp.rot, C('#c8a040'));
      } else seg(-len / 2, len / 2);
    });
    const p = P(0, cp.campus ? 30 : cp.d * 0.08); g.box(p[0], 0, p[1], cp.w * 0.5, 0.08, cp.d * 0.22, cp.rot, C('#5c9a44'));
  }
  // 桥：斜拉桥塔 + 拉索 / 拱桥钢拱
  for (const e of city.edges) {
    if (!e.bridge || e.bridge.type === 'beam') continue;
    const A = city.nodes[e.a], hw = city.edgeHalfWidth(e) + 3, L = e.length;
    const P = (t, lat, y) => [A.x + e.dir.x * t - e.dir.z * lat, y, A.z + e.dir.z * t + e.dir.x * lat];
    if (e.bridge.type === 'cable') {
      const tm = L / 2, H = 78;
      for (const sd of [-1, 1]) g.beam(P(tm, sd * (hw + 1.5), -8), P(tm, sd * 1.5, H), 2.4, C('#e0e3e6'));
      { const p = P(tm, 0, 0); g.box(p[0], H - 4, p[2], 2 * hw + 6, 6, 4, Math.atan2(e.dir.x, e.dir.z), C('#d8dce0')); }
      for (let k = 1; k <= 9; k++) for (const dir of [-1, 1]) for (const sd of [-1, 1]) g.beam(P(tm, sd * 1.2, H - 6 - k * 1.5), P(tm + dir * k * (L / 2 - 20) / 9, sd * (hw - 0.5), 1.0), 0.18, C('#f4f4f4'));
    } else {
      for (const sd of [-1, 1]) for (let k = 0; k < 20; k++) {
        const t0 = 10 + k / 20 * (L - 20), t1 = 10 + (k + 1) / 20 * (L - 20), y = (t) => 34 * Math.sin((t - 10) / (L - 20) * Math.PI);
        g.beam(P(t0, sd * (hw - 0.6), y(t0)), P(t1, sd * (hw - 0.6), y(t1)), 1.6, C('#c0392b'));
        if (k % 2 === 1) g.beam(P(t1, sd * (hw - 0.6), y(t1)), P(t1, sd * (hw - 0.6), 0.2), 0.2, C('#eeeeee'));
        if (k % 3 === 0 && k > 0) g.beam(P(t0, -(hw - 0.6), y(t0)), P(t0, hw - 0.6, y(t0)), 0.8, C('#c0392b'));
      }
    }
  }
  buildHighrises(city,g,glass,lit);
  airportExterior(city, {g,glass,lit});
  return { main: g.build(), glass: glass.build(), lit: lit.build(), ids: out };
}
