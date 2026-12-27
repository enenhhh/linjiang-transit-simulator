// 地下出入口：站厅、通道与斜井在同一高度重叠。开孔、柱位、围护和碰撞共用亭坐标。
import { CONC_Y } from './layout.js';
import { KIOSK } from './render_track.js';
import { frameOf, rectPoly, lerp, clamp, clipHalf, subtractIntervals } from './render_util.js';

export const CORR_W = 2.4, CORR_H = 3.2;
export const ENT = { rise: 0.15, go: 0.3, landA: KIOSK.f0, landL: 2.0, w: KIOSK.hw,
  escB0: 0.75, escB1: 1.95, stB0: -1.95, stB1: 0.55, clr: 3.0,
  shell: KIOSK.hw + 0.25, apron: 2.5 };

// a 沿亭前向，楼梯自 a=3.5 向 -a 下行；b 向右。
export function entranceProfile() {
  const top = 0.25, drop = top - CONC_Y, N = Math.round(drop / ENT.rise), rise = drop / N, n1 = Math.floor(N / 2);
  const a1 = KIOSK.f1 - n1 * ENT.go, a2 = a1 - ENT.landL, aB = a2 - (N - n1) * ENT.go;
  const stairY = (a) => a >= KIOSK.f1 ? top : a >= a1 ? top - (KIOSK.f1 - a) / ENT.go * rise : a >= a2 ? top - n1 * rise : a >= aB ? top - n1 * rise - (a2 - a) / ENT.go * rise : CONC_Y;
  const esc = { a0: KIOSK.f1, a1: KIOSK.f1 - 1.0, a2: KIOSK.f1 - 1.0 - drop / Math.tan(Math.PI / 6), a3: KIOSK.f1 - 2.0 - drop / Math.tan(Math.PI / 6) };
  const escY = (a) => a >= esc.a1 ? top : a >= esc.a2 ? top - (esc.a1 - a) * Math.tan(Math.PI / 6) : CONC_Y;
  const ceilY = (a) => a >= a2 ? stairY(a1) + ENT.clr : lerp(CONC_Y + CORR_H, stairY(a1) + ENT.clr, clamp((a - aB) / (a2 - aB), 0, 1));
  return { top, drop, N, rise, n1, a1, a2, aB, stairY, esc, escY, ceilY };
}

// 中心对称柱网。较宽的转乘大厅扩大跨距，普通站仍用 9 米模数；出入口与闸机轴线不变。
export function hallColumns(c) {
  const bay = c.hall?.bay || 9;
  const count = Math.max(1, Math.floor((2 * c.u1 - 8.9) / bay) + 1);
  // 普通站保留旧柱网，避免破坏原有狭窄站内的落脚点。
  const offset = bay === 9 ? -c.u1 + 4.5 : -(count - 1) * bay / 2;
  return Array.from({ length: count }, (_, i) => offset + i * bay)
    .filter(u => Math.abs(Math.abs(u) - c.paid.u1) >= 2.2);
}

// 即使梯底落在外通道，斜井上部也可能斜切本站另一条线的站厅。
export function entranceShafts(st) {
  const { aB } = entranceProfile();
  return st.entrances.flatMap((E, idx) => {
    if (E.closed || E.kind !== 'kiosk') return [];
    const e = E.kiosk, F = frameOf(e.x, e.z, e.h);
    const opening = rectPoly(F, aB, KIOSK.f0, -ENT.w, ENT.w);
    const keepClear = rectPoly(F, aB - ENT.apron, KIOSK.f0 + 0.2, -ENT.shell, ENT.shell);
    return [{ F, idx, opening, keepClear, direct: E.joins.inside, paid: E.joins.paid, mouth: E.passage?.length > 1 ? E.passage.at(-1) : null }];
  });
}

// 3 条通道对准楼梯，末条对准上行扶梯。第三条原来正撞两梯之间的隔板。
export function entranceGateGeom() {
  const { aB } = entranceProfile(), a = aB - 0.9, n = 4, pitch = 0.9, b0 = -2;
  const cab = Array.from({length: n + 1}, (_, k) => b0 + k * pitch);
  const lanes = cab.slice(0, -1).map(b => b + pitch / 2);
  return { a, n, pitch, b0, cab, lanes, side: 2.15, a0: aB - 1.75, a1: aB,
    wing: sd => sd < 0 ? cab[0] - .1 : cab[n] + .1 };
}

// 仅在斜接出入口和常规闸机、客服台或安检设备确实相撞时，沿站厅横轴错开。
// 保持主闸线连续：只在有实体井壁处截断栏杆，不能把候梯区当成免刷卡的开口。
export function gateLinePlan(F, g, conc, shafts = []) {
  const { v0, v1 } = conc, ue = Math.sign(g.u), pitch = .9;
  const plan = { u: g.u, ue, v0, v1, pitch, nG: Math.min(g.count,10), svc: [v1 - 4.6, v1 - .2],
    vs: v1 - 2.5, tvm: 4, walls: [] };
  plan.vA = -plan.nG * pitch / 2;
  const local = P => P.map(p => { const q = F.L(...p); return [ue*q.u, q.v]; });
  const near = shafts.map(s => ({ ...s, body: local(s.keepClear) })).filter(({body}) =>
    body.some(p => p[0] > Math.abs(g.u) - 2.6) && body.some(p => p[0] < Math.abs(g.u) + 12) &&
    body.some(p => p[1] < v1) && body.some(p => p[1] > v0));
  // 站厅通道末段穿过侧墙，闸机旁的售票机和安检也须避让整个洞口，而非只避让斜井。
  // 同一洞口可能服务几个出口（如晨光南 B、C）；占用后连同这几个出口都会断路。
  const mouths = shafts.filter(s => s.mouth).map(s => F.L(s.mouth.x, s.mouth.z))
    .filter(p => Math.abs(p.u) < conc.u1 - 2 && ue * p.u > Math.abs(g.u) && Math.abs(p.v) >= v1 - 1 && Math.abs(p.v) < v1 + 1.5);
  if (!near.length && !mouths.length) return plan;
  const { aB } = entranceProfile();
  for (const s of near) {
    // 两排闸机相交时，将主闸线退至出入口闸机的外沿（两者之间仍为付费区）。
    if (!s.paid) continue;
    const fore = local(rectPoly(s.F, aB - ENT.apron, aB, -ENT.shell, ENT.shell));
    const edge = Math.max(...fore.map(p => p[0]));
    if (edge >= Math.abs(g.u) - .1 && edge < Math.abs(g.u) + ENT.apron) plan.u = ue * Math.max(Math.abs(plan.u), edge + .15);
  }
  const d = Math.abs(plan.u);
  const blocked = (lo, hi, wall = false) => near.flatMap(s => {
    const P = wall ? local(rectPoly(s.F, aB, KIOSK.f0 + .2, -ENT.shell, ENT.shell)) : s.body;
    const vals = clipHalf(clipHalf(P, 1, 0, -d-lo), -1, 0, d+hi).map(p => p[1]);
    return vals.length ? [[Math.min(...vals), Math.max(...vals)]] : [];
  });
  plan.walls = blocked(-.001, .001, true);
  // 优先保留原通道数和中线，空间不足时才改变本端的柜机间距范围。
  const desks = subtractIntervals(v0+.2, v1-.2, blocked(-2.55,2.55));
  const aisles = blocked(-1.65,1.65);
  let best = -Infinity;
  for (const [a,b] of desks) {
    if (b-a < 3.4) continue;
    const w = Math.min(4.4,b-a);
    for (const svc of [[b-w,b],[a,a+w]]) {
      for (const [lo,hi] of subtractIntervals(v0+.2,v1-.2,[...aisles,svc])) {
        const n = Math.min(Math.floor((hi-lo-.5)/pitch),Math.min(g.count,10));
        if (n < 2) continue;
        const span = n*pitch, start = clamp(-span/2, lo+.25, hi-span-.25);
        const score = 10*n - Math.abs(start+span/2) - Math.abs(svc[1]-v1+.2)*.1;
        if (score > best) { best=score; plan.nG=n; plan.svc=svc; plan.vA=start; }
      }
    }
  }
  // 售票机贴墙平移，安检门横移；两者均留在非付费区。
  const gaps = (lo, hi) => mouths.filter(p => {
    const offset = Math.abs(p.u) - d;
    return lo < offset + CORR_W + .55 && hi > offset - CORR_W - .55;
  }).map(p => p.v < 0 ? [v0 - 1, v0 + 3.4] : [v1 - 3.4, v1 + 1]);
  const room = (lo, hi) => [...blocked(lo, hi), ...gaps(lo, hi)];
  const limit = conc.u1 - d - 4.7;
  while (plan.tvm <= limit && room(plan.tvm-.6,plan.tvm+4.2).some(([a,b]) => a<v0+1 && b>v0-.1)) plan.tvm++;
  if (plan.tvm > limit) plan.tvm = null; // 宁缺一组机器，也不能堵住唯一出口。
  const clear = subtractIntervals(v0+1.6, v1-.2, room(7.7,11.4)).filter(([a,b]) => b-a > 1.5);
  // 斜井的落地平台可能压到安检机下边缘（东江 C 口）。只限上界仍会把机器放在梯口。
  if (clear.length) {
    const [a,b] = clear.at(-1);
    plan.vs = clamp(plan.vs, a+.75, b-.75);
  }
  return plan;
}
