// 地铁轨道与区间结构几何：盾构圆形隧道 / 明挖矩形断面 / 车站两端轨行区 / 敞口段 / 高架与路堤上的道床
// 钢轨、轨枕扣件、剪刀渡线、车挡、刚性接触网（地下）与柔性接触网（地面/高架）、疏散平台、电缆支架、区间照明、信号/计轴/应答器、里程标
// 按线路中心线里程分段（SEG 米一段），由 render.js 流式构建。纯几何（MB），材质在 render.js。
import { MB, col, mul, lerp, clamp, add, scale } from './render_util.js';
import { TUNNEL, PLAT } from './layout.js';

export const SEG = 250;
export const HALL = 66;                 // 地下站站台层大厅半长（站台 ±60 + 端部）
export const BOX_HALF = 125;           // 地下站主体半长（layout：len 250）
export const K = { SURF: 0, TRENCH: 1, BOX: 2, TUBE: 3, HALL: 4, SBOX: 5, ELST: 6, FOUR: 7 };
// 建模器和流式可见性预筛必须使用同一判定；整片都是越行线时也要在地下加载。
const isBox = kind => kind === K.BOX || kind === K.SBOX || kind === K.FOUR;
export const isUndergroundSection = kind => isBox(kind) || kind === K.TUBE || kind === K.HALL;
const R_IN = 2.75, TC = TUNNEL.center, BED = -0.2, GA = 0.7175;   // 隧道内径半径、隧道中心高、道床面、半轨距（钢轨中心）
export const CEIL_BOX = 5.0, HALL_CEIL = 5.88, CW = 4.04;       // 明挖断面顶板底、车站轨行区顶、接触线高度（相对轨面）
export const boxHalf = (off) => Math.abs(off) + 2.7;            // 明挖/敞口断面半宽（轨道中心外 2.7 m：限界 + 疏散平台）
const C_CONC = col('#b9b6ae'), C_BED = col('#8f8c85'), C_WALK = col('#a9a69f'), C_DARK = col('#2a2c2e'), C_RAIL = col('#8a8d90'), C_RAILTOP = col('#c9ccce');
const C_SLEEP = col('#a7a49b'), C_FAST = col('#1f2224'), C_CABLE = col('#222426'), C_BRACK = col('#6c7075'), C_LAMP = col('#f2f6ff'), C_ALU = col('#b8bec4');
const C_YEL = col('#e2b21a'), C_RED = col('#c62828'), C_WHITE = col('#f2f2ee'), C_STEEL = col('#6f757b'), C_GREEN = col('#30e070');
const UP = [0, 1, 0];

// ---------------- 线路预处理：每个中心线采样点的断面类型与运行区段 ----------------
export function prepLine(LA, LL) {
  const M = LA.M, C = LL.C, n = C.n, Tp = LL.tracks['+'];
  const sts = LL.stations.map(q => ({ ...q, S: M.stations[q.id] }));
  const kindAt = (i) => {
    const s = C.s[i], y = C.y[i];
    if (LL.bypass.some(r => s >= r.a-35 && s <= r.b+35)) return K.FOUR;
    let k = y > -6 ? (y < 0.25 ? K.TRENCH : K.SURF) : (Math.abs(Tp.off[i]) >= 6.9 ? K.TUBE : K.BOX);
    for (const q of sts) { const d = Math.abs(s - q.s); if (q.S.kind === 'elevated') { if (d <= 62) k = K.ELST; } else if (d <= HALL) k = K.HALL; else if (d < BOX_HALF) k = K.SBOX; }
    return k;
  };
  const kind = new Int8Array(n); for (let i = 0; i < n; i++) kind[i] = kindAt(i);
  // 区段：边界取相邻采样中点；车站相关边界吸附到精确里程
  const runs = [];
  let a = 0;
  for (let i = 1; i <= n; i++) {
    if (i < n && kind[i] === kind[i - 1]) continue;
    const b = i < n ? (C.s[i - 1] + C.s[i]) / 2 : C.length;
    runs.push({ kind: kind[i - 1], a, b }); a = b;
  }
  const snaps = LL.bypass.flatMap(r=>[r.a-35,r.b+35]); for (const q of sts) if (q.S.kind !== 'elevated') snaps.push(q.s - BOX_HALF, q.s - HALL, q.s + HALL, q.s + BOX_HALF); else snaps.push(q.s - 62, q.s + 62);
  // 洞口：中心线标高穿过 -6 的精确里程
  for (const p of LL.line.portals) snaps.push(p.s);
  for (let r = 1; r < runs.length; r++) {
    const s = runs[r].a; let best = null;
    for (const v of snaps) if (Math.abs(v - s) < 4 && (best == null || Math.abs(v - s) < Math.abs(best - s))) best = v;
    if (best != null && best > runs[r - 1].a + 0.5 && best < runs[r].b - 0.5) { runs[r].a = best; runs[r - 1].b = best; }
  }
  for (const r of runs) { r.a = Math.max(0, r.a); r.b = Math.min(C.length, r.b); }
  const kAt = (s) => { for (const r of runs) if (s >= r.a && s <= r.b) return r.kind; return K.SURF; };
  return { LL, kind, runs, sts, kAt, nSeg: Math.ceil(C.length / SEG) };
}

// ---------------- 采样 ----------------
// 沿 s∈[a,b] 的采样里程：两端 + 中间按 step（或原生点）
function samples(C, a, b, step) {
  const out = [a];
  if (step) { const n = Math.max(1, Math.ceil((b - a) / step)); for (let k = 1; k < n; k++) out.push(a + (b - a) * k / n); }
  else { for (let i = 0; i < C.n; i++) if (C.s[i] > a + 0.05 && C.s[i] < b - 0.05) out.push(C.s[i]); }
  out.push(b); return out;
}
// 中心线点：{x,y,z,rx,rz,fx,fz,s}
const cpt = (C, s) => { const p = C.at(s); return { x: p.x, y: p.y, z: p.z, rx: p.rx, rz: p.rz, fx: p.fx, fz: p.fz, s }; };
// 股道点（右向量取股道切向）
const tpt = (T, s) => { const p = T.at(s), h = p.h; return { x: p.x, y: p.y, z: p.z, rx: -Math.cos(h), rz: Math.sin(h), fx: Math.sin(h), fz: Math.cos(h), s, off: p.off }; };
const W3 = (p, lat, up) => [p.x + p.rx * lat, p.y + up, p.z + p.rz * lat];

// 扫掠：pts 沿线采样点，prof 为 [lat, up] 折线；flip 决定法线朝向（默认朝折线前进方向右侧）
// opt：{closed, smooth, cf(i,k)→颜色, uS, vS, e, latFn(i)→横向偏移, profFn(i)→该点的 prof}
function sweep(mb, pts, prof, cl, opt = {}) {
  const PR = (i) => (opt.profFn ? opt.profFn(i) : prof);
  const m = PR(0).length, segs = opt.closed ? m : m - 1;
  let flip = opt.flip ? -1 : 1;
  if (opt.closed) { const P0 = PR(0); let A = 0; for (let k = 0; k < m; k++) { const a = P0[k], b = P0[(k + 1) % m]; A += a[0] * b[1] - b[0] * a[1]; } flip = A > 0 ? 1 : -1; }
  const vlen = []; { const P = PR(0); let L = 0; vlen.push(0); for (let k = 1; k <= segs; k++) { const a = P[k - 1], b = P[k % m]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); vlen.push(L); } }
  const nrm2 = (P, k) => { const a = P[k], b = P[(k + 1) % m]; let dl = b[0] - a[0], du = b[1] - a[1]; const l = Math.hypot(dl, du) || 1; return [du / l * flip, -dl / l * flip]; };
  const N3 = (p, n2) => [p.rx * n2[0], n2[1], p.rz * n2[0]];
  const lo = opt.latFn || (() => 0);
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1], Pp = PR(i), Pq = PR(i + 1), lp = lo(i), lq = lo(i + 1);
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % m;
      const A = W3(p, Pp[k][0] + lp, Pp[k][1]), B = W3(p, Pp[k1][0] + lp, Pp[k1][1]), Cq = W3(q, Pq[k1][0] + lq, Pq[k1][1]), D = W3(q, Pq[k][0] + lq, Pq[k][1]);
      const uv = opt.uS ? [[p.s / opt.uS, vlen[k] / opt.vS], [p.s / opt.uS, vlen[k + 1] / opt.vS], [q.s / opt.uS, vlen[k + 1] / opt.vS], [q.s / opt.uS, vlen[k] / opt.vS]] : null;
      const c0 = opt.cf ? opt.cf(i, k) : cl, c1 = opt.cf ? opt.cf(i, k1) : cl, c2 = opt.cf ? opt.cf(i + 1, k1) : cl, c3 = opt.cf ? opt.cf(i + 1, k) : cl;
      if (opt.smooth || opt.cf) {
        // 灯带的渐变也要插值，不能整块沿用第一个顶点的颜色。
        const np = !opt.smooth && N3(p, nrm2(Pp, k)), nq = !opt.smooth && N3(q, nrm2(Pq, k));
        const nA = np || opt.smooth(p, Pp[k]), nB = np || opt.smooth(p, Pp[k1]), nC = nq || opt.smooth(q, Pq[k1]), nD = nq || opt.smooth(q, Pq[k]);
        // 保证从法线一侧看为逆时针
        const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        if (cr[0] * nA[0] + cr[1] * nA[1] + cr[2] * nA[2] > 0) mb.quadS(A, B, Cq, D, nA, nB, nC, nD, c0, c1, c2, c3, opt.e || 0, uv);
        else mb.quadS(A, D, Cq, B, nA, nD, nC, nB, c0, c3, c2, c1, opt.e || 0, uv ? [uv[0], uv[3], uv[2], uv[1]] : null);
      } else {
        const n2 = nrm2(Pp, k), hint = N3(p, n2);
        mb.quad(A, B, Cq, D, cl, hint, opt.e || 0, uv);
      }
    }
  }
}

// ---------------- 构件 ----------------
// 钢轨（轨头/轨腰/轨底）沿股道采样点 pts，lat 为钢轨中心横向位置
const RAIL_PROF = [[-0.075, -0.176], [0.075, -0.176], [0.075, -0.164], [0.009, -0.15], [0.009, -0.05], [0.036, -0.045], [0.036, 0], [-0.036, 0], [-0.036, -0.045], [-0.009, -0.05], [-0.009, -0.15], [-0.075, -0.164]];
function rails(G, pts, dy = 0) {
  for (const sd of [-1, 1]) {
    const prof = RAIL_PROF.map(([l, u]) => [l + sd * GA, u + dy]);
    sweep(G.rail, pts, prof, C_RAIL, { closed: true, flip: true, cf: (i, k) => (k === 6 ? C_RAILTOP : C_RAIL) });
  }
}
// 轨枕（双块式，嵌入整体道床）+ 扣件
function sleepers(G, T, a, b, fn = tpt, step = 0.625, long = 0) {
  const n = Math.floor((b - a) / step);
  for (let k = 0; k <= n; k++) {
    const s = a + k * step; if (s > b) break;
    const p = fn(T, s);
    if (long) { G.det.obox(W3(p, long.c, -0.19), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], long.w / 2, 0.025, 0.13, C_SLEEP, 0, 8); }
    for (const l of long ? long.rails : [-GA, GA]) {
      if (!long) G.det.obox(W3(p, l, -0.19), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.34, 0.03, 0.145, C_SLEEP, 0, 8);
      G.det.obox(W3(p, l, -0.165), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.11, 0.012, 0.08, C_FAST, 0, 8);
    }
  }
}
// 刚性接触网：汇流排 + 接触线，吊柱每 8 m 从顶部 yTop（相对轨面）下垂
function rigidOCS(G, pts, yTop, lateral = 0) {
  sweep(G.rail, pts, [[-0.045, CW], [0.045, CW], [0.045, CW + 0.11], [-0.045, CW + 0.11]].map(([l, u]) => [l + lateral, u]), C_ALU, { closed: true, flip: true });
  sweep(G.rail, pts, [[-0.007, CW - 0.014], [0.007, CW - 0.014], [0.007, CW], [-0.007, CW]].map(([l, u]) => [l + lateral, u]), col('#b07a3a'), { closed: true, flip: true });
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1], L = Math.hypot(q.x - p.x, q.z - p.z); acc += L;
    if (acc < 8) continue; acc = 0;
    const top = W3(p, lateral, yTop), bot = W3(p, lateral, CW + 0.11);
    G.det.beam(bot, top, 0.07, 0.07, C_BRACK, 0, [p.rx, 0, p.rz]);
    G.det.obox(W3(p, lateral, yTop - 0.04), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.3, 0.04, 0.08, C_BRACK);
  }
}
// 柔性接触网（地面/高架）：承力索 + 接触线 + 吊弦，支柱每 50 m（腕臂水平伸至股道上方）
function flexOCS(G, pts, masts, mastLat, baseY) {
  sweep(G.rail, pts, [[-0.008, CW - 0.016], [0.008, CW - 0.016], [0.008, CW], [-0.008, CW]], col('#a8743a'), { closed: true, flip: true });
  sweep(G.rail, pts, [[-0.008, CW + 1.0], [0.008, CW + 1.0], [0.008, CW + 1.016], [-0.008, CW + 1.016]], C_STEEL, { closed: true, flip: true });
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1]; acc += Math.hypot(q.x - p.x, q.z - p.z);
    if (acc > 9.5) { acc = 0; G.det.beam(W3(p, 0, CW), W3(p, 0, CW + 1.0), 0.012, 0.012, C_STEEL); }
  }
  if (!masts) return;
  let m = 25;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1]; m += Math.hypot(q.x - p.x, q.z - p.z);
    if (m < 50) continue; m = 0;
    const R = [p.rx, 0, p.rz], F = [p.fx, 0, p.fz];
    G.det.obox(W3(p, mastLat, (baseY + CW + 2.2) / 2), R, UP, F, 0.13, (CW + 2.2 - baseY) / 2, 0.13, C_STEEL);
    G.det.beam(W3(p, mastLat, CW + 1.25), W3(p, 0.6 * Math.sign(-mastLat), CW + 1.25), 0.07, 0.07, C_STEEL, 0, R);
    G.det.beam(W3(p, mastLat * 0.92, CW + 0.55), W3(p, 0.25 * Math.sign(-mastLat), CW + 0.04), 0.05, 0.05, C_STEEL, 0, R);
    G.det.obox(W3(p, mastLat * 0.85, CW + 0.85), R, UP, F, 0.06, 0.18, 0.06, col('#7a4a2a'));   // 绝缘子
  }
}

// 灯位按线路里程锚定。半开区间保证流式分块交界处只有一套灯具。
const PERIOD = 452, OFFSETS = [0, 78, 200, 358];
export function* tunnelLamps(a, b, shift = 0) {
  for (let base = Math.floor((a - shift) / PERIOD) * PERIOD + shift; base < b; base += PERIOD) {
    for (const at of OFFSETS) if (base + at >= a && base + at < b) yield base + at;
  }
}
function lampS(s) {
  const x = ((s % PERIOD) + PERIOD) % PERIOD;
  let d = PERIOD - x;
  for (const p of OFFSETS) d = Math.min(d, Math.abs(x - p));
  return d;
}
function stripLamp(G, p, lat) {
  G.det.obox(W3(p, lat, 2.54), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.045, 0.053, 0.65, C_LAMP, 1);
}

// ---------------- 盾构区间（单股道） ----------------
function tube(G, P, T, a, b, id) {
  const pts = samples(P.LL.C, a, b, 1.5).map(s => tpt(T, s));
  const ws = id === '+' ? -1 : 1;            // 疏散平台在靠线路中心一侧
  const th0 = Math.asin((BED - TC) / R_IN);  // 道床面处角度
  const N = 26, prof = [];
  // 角度 θ：0 = 右向量方向（r），π/2 = 正上方；从右侧道床处绕过拱顶到左侧道床处
  for (let k = 0; k <= N; k++) { const t = th0 + (Math.PI - 2 * th0) * k / N; prof.push([Math.cos(t) * R_IN, TC + Math.sin(t) * R_IN, t]); }
  const sideLamp = ws > 0 ? 0.25 : Math.PI - 0.25;   // 灯在 ws 侧（r 方向 ws）
  sweep(G.lin, pts, prof.map(q => [q[0], q[1]]), C_CONC, {
    uS: 3, vS: 2 * Math.PI * R_IN,
    smooth: (p, q) => { const l = q[0], u = q[1] - TC, L = Math.hypot(l, u) || 1; return [-(p.rx * l) / L, -u / L, -(p.rz * l) / L]; },
    cf: (i, k) => { const ds = lampS(pts[i].s), t = prof[k][2]; const pool = Math.exp(-(ds * ds) / 5) * (0.55 + 0.45 * Math.cos(t - sideLamp)); return mul([0.9, 0.89, 0.86], 0.055 + 0.27 * pool); },
  });
  // 道床（圆弧弦）+ 中心排水沟
  const hc = Math.sqrt(R_IN * R_IN - (BED - TC) ** 2);
  sweep(G.con, pts, [[hc, BED], [-hc, BED]], C_BED, { uS: 4.8, vS: 4.8, flip: false });
  sweep(G.det, pts, [[0.22, BED + 0.004], [-0.22, BED + 0.004]], C_DARK);
  // 疏散平台：台面高于轨面 0.9，内缘距股道中心 1.85
  const yW = 0.9, outer = Math.sqrt(R_IN * R_IN - (yW - TC) ** 2) - 0.02;
  sweep(G.con, pts, [[ws * outer, yW], [ws * 1.85, yW], [ws * 1.85, BED]], C_WALK, { flip: ws < 0, uS: 4.8, vS: 4.8 });
  sweep(G.det, pts, [[ws * 1.86, yW - 0.02], [ws * 1.86, yW - 0.12]], C_YEL, { flip: ws < 0 });
  // 扶手
  sweep(G.rail, pts, [[ws * 2.55, 1.9], [ws * 2.6, 1.9], [ws * 2.6, 1.95], [ws * 2.55, 1.95]], C_STEEL, { closed: true, flip: true });
  // 电缆支架（对侧）+ 电缆
  const cs = -ws;
  for (const u of [0.55, 0.9, 1.25, 1.6]) sweep(G.det, pts, [[cs * 2.42, u], [cs * 2.55, u], [cs * 2.55, u + 0.07], [cs * 2.42, u + 0.07]], C_CABLE, { closed: true, flip: true });
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]; if (Math.round(p.s / 1.5) % 1 !== 0) continue;
    G.det.obox(W3(p, cs * 2.62, 1.15), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.03, 0.62, 0.025, C_BRACK, 0, 0);
  }
  // 两侧灯位错开，暗段内仅有检修灯和信号机。
  for (const s of tunnelLamps(a, b)) stripLamp(G, tpt(T, s), ws * 2.49);
  for (const s of tunnelLamps(a, b, 37)) stripLamp(G, tpt(T, s), -ws * 2.49);
  rigidOCS(G, pts, TC + R_IN - 0.02);
  return pts;
}
// 盾构与明挖断面之间的端墙（矩形挖两个圆孔）
function endWallTubes(G, LL, s, W, toward) {
  const C = LL.C, c = cpt(C, s), hint = [c.fx * toward, 0, c.fz * toward];
  for (const id of ['+', '-']) {
    const t = LL.tracks[id].at(s), lat0 = (id === '+' ? 1 : -1) * Math.abs(t.off);
    // 半矩形：lat∈[0,W]（'+'）或 [-W,0]（'-'），y∈[BED, CEIL_BOX]，挖去圆心 (lat0, TC) 半径 R_IN 的圆
    const L0 = id === '+' ? 0 : -W, L1 = id === '+' ? W : 0;
    const th0 = Math.asin((BED - TC) / R_IN);
    // 角度序列：从右侧道床角 th0 逆时针到左侧 π - th0（只取圆在道床以上的部分）+ 矩形角点方向
    const A = []; const N = 40; for (let k = 0; k <= N; k++) A.push(th0 + (Math.PI - 2 * th0) * k / N);
    const corners = [[L1, CEIL_BOX], [L0, CEIL_BOX], [L1, BED], [L0, BED]].map(([l, u]) => Math.atan2(u - TC, l - lat0));
    for (const q of corners) { let t = q; while (t < th0) t += Math.PI * 2; if (t <= Math.PI - th0) A.push(t); }
    A.sort((x, y) => x - y);
    const hit = (t) => {   // 射线与矩形边界交点
      const dx = Math.cos(t), dy = Math.sin(t); let best = Infinity;
      if (dx > 1e-9) best = Math.min(best, (L1 - lat0) / dx); if (dx < -1e-9) best = Math.min(best, (L0 - lat0) / dx);
      if (dy > 1e-9) best = Math.min(best, (CEIL_BOX - TC) / dy); if (dy < -1e-9) best = Math.min(best, (BED - TC) / dy);
      return [lat0 + dx * best, TC + dy * best];
    };
    for (let k = 0; k + 1 < A.length; k++) {
      const t0 = A[k], t1 = A[k + 1]; if (t1 - t0 < 1e-6) continue;
      const i0 = [lat0 + Math.cos(t0) * R_IN, TC + Math.sin(t0) * R_IN], i1 = [lat0 + Math.cos(t1) * R_IN, TC + Math.sin(t1) * R_IN];
      const o0 = hit(t0), o1 = hit(t1);
      G.con.quad(W3(c, i0[0], i0[1]), W3(c, i1[0], i1[1]), W3(c, o1[0], o1[1]), W3(c, o0[0], o0[1]), C_CONC, hint, 0);
    }
  }
}

// ---------------- 明挖断面 / 车站端部轨行区 / 敞口段 ----------------
function boxSection(G, P, a, b, kind) {
  const LL = P.LL, C = LL.C, outer = LL.tracks[kind === K.FOUR ? 'E+' : '+'];
  const ss = samples(C, a, b, 2.5), pts = ss.map(s => cpt(C, s)), Wv = ss.map(s => boxHalf(outer.at(s).off));
  const trench = kind === K.TRENCH;
  const lit = (i, up, sd = 0) => mul([0.86, 0.85, 0.82], 0.055 + 0.27 * Math.exp(-(lampS(pts[i].s - (sd > 0 ? 37 : 0)) ** 2) / 5) * (up > 3.5 ? 0.6 : 1));
  for (const sd of [-1, 1]) {
    const top = trench ? null : CEIL_BOX;
    // 内墙面
    if (trench) {
      sweep(G.con, pts, [[0, BED], [0, 0]], C_CONC, { latFn: (i) => sd * Wv[i], profFn: (i) => [[0, BED], [0, 1.1 - pts[i].y]], flip: sd > 0, uS: 4.8, vS: 4.8 });
      // 压顶 + 外墙面（地面以上部分）
      sweep(G.con, pts, [[0, 0], [0, 0]], C_CONC, { latFn: (i) => sd * Wv[i], profFn: (i) => [[0, 1.1 - pts[i].y], [sd * 0.4, 1.1 - pts[i].y]], flip: sd > 0, uS: 4.8, vS: 4.8 });
      sweep(G.con, pts, [[0, 0], [0, 0]], C_CONC, { latFn: (i) => sd * (Wv[i] + 0.4), profFn: (i) => [[0, 1.1 - pts[i].y], [0, -0.5 - pts[i].y]], flip: sd > 0, uS: 4.8, vS: 4.8 });
    } else {
      sweep(G.con, pts, [[0, BED], [0, top]], C_CONC, { latFn: (i) => sd * Wv[i], flip: sd > 0, uS: 4.8, vS: 4.8, cf: (i, k) => lit(i, k ? top : 0, sd) });
    }
    // 疏散平台（明挖区间两侧；车站端部轨行区与敞口段不设）
    if (kind === K.BOX) sweep(G.con, pts, [[0, 0.9], [-sd * 0.8, 0.9], [-sd * 0.8, BED]], C_WALK, { latFn: (i) => sd * (Wv[i] - 0.01), flip: sd < 0, uS: 4.8, vS: 4.8 });
    // 照明
    const shift = sd > 0 ? 37 : 0;
    if (!trench) for (const s of tunnelLamps(a, b, shift)) {
      stripLamp(G, cpt(C, s), sd * (boxHalf(outer.at(s).off) - 0.05));
    }
    // 电缆槽（墙脚）
    if (!trench) sweep(G.det, pts, [[0, 0.35], [-sd * 0.12, 0.35], [-sd * 0.12, 0.5], [0, 0.5]], C_CABLE, { latFn: (i) => sd * Wv[i], flip: sd > 0 });
  }
  // 四线段中间的普车站有独立的站台吊顶、楼扶梯洞口和电梯井。
  // 顶板在车站范围内只覆盖两侧轨行区，不能把站厅与站台之间封死。
  const hall = kind === K.FOUR && P.sts.find(q => q.s + HALL > a && q.s - HALL < b);
  if (!trench) {
    const roof = (section, span, start = 0) => sweep(G.con, section, [[1, CEIL_BOX], [-1, CEIL_BOX]], C_CONC, {
      profFn: i => span(i).map(x => [x, CEIL_BOX]), flip: true, uS: 4.8, vS: 4.8,
      cf: i => lit(start+i, 5)
    });
    if (!hall) roof(pts, i => [Wv[i], -Wv[i]]);
    else {
      const edge = Math.abs(LL.tracks['+'].at(hall.s).off) - PLAT.edge - .4;
      const lo = Math.max(0, ss.findIndex(s => s >= hall.s-HALL)-1);
      const end = ss.findIndex(s => s >= hall.s+HALL);
      const hi = end < 0 ? ss.length-1 : end;
      if (lo) roof(pts.slice(0,lo+1), i => [Wv[i], -Wv[i]]);
      if (hi < pts.length-1) roof(pts.slice(hi), i => [Wv[i+hi], -Wv[i+hi]], hi);
      const platform = pts.slice(lo,hi+1);
      roof(platform, i => [Wv[i+lo], edge], lo);
      roof(platform, i => [-edge, -Wv[i+lo]], lo);
    }
  }
  // 道床
  sweep(G.con, pts, [[1, BED], [-1, BED]], C_BED, { profFn: (i) => [[-Wv[i], BED], [Wv[i], BED]], flip: true, uS: 4.8, vS: 4.8 });
  sweep(G.det, pts, [[0.2, BED + 0.004], [-0.2, BED + 0.004]], C_DARK);
  return { pts, Wv };
}

// ---------------- 地面 / 高架道床（每股道） ----------------
function surfBed(G, pts, elevated) {
  if (elevated) sweep(G.con, pts, [[-1.3, -0.55], [-1.3, BED], [1.3, BED], [1.3, -0.55]], C_BED, { flip: true, uS: 4.8, vS: 4.8 });
  else sweep(G.con, pts, [[-1.6, -0.62], [-1.3, BED], [1.3, BED], [1.6, -0.62]], C_BED, { flip: true, uS: 4.8, vS: 4.8 });
}

// ---------------- 车挡（尾轨端） ----------------
function bufferStop(G, T, s, dirS) {
  const p = tpt(T, s), F = [p.fx * dirS, 0, p.fz * dirS], R = [p.rx, 0, p.rz];
  for (const sd of [-1, 1]) {
    G.det.beam(W3(p, sd * GA, 0.05), add(W3(p, sd * GA, 1.05), scale(F, -0.0)), 0.16, 0.16, C_RED);
    G.det.beam(W3(p, sd * GA, 0.0), add(W3(p, sd * GA, 0.95), scale(F, -1.8)), 0.12, 0.12, C_RED);
  }
  G.det.obox(add(W3(p, 0, 1.05), scale(F, -0.12)), R, UP, F, 1.0, 0.28, 0.12, C_YEL);
  for (let k = -2; k <= 2; k++) G.det.obox(add(W3(p, k * 0.4, 1.05), scale(F, -0.19)), R, UP, F, 0.1, 0.27, 0.01, k % 2 ? C_DARK : C_YEL);
  G.det.obox(add(W3(p, 0, 1.55), scale(F, -0.1)), R, UP, F, 0.12, 0.12, 0.06, C_RED, 9);
}

// ---------------- 信号设备 ----------------
function signalAt(G, T, s, side, dirS) {
  const p = tpt(T, s), F = [p.fx * dirS, 0, p.fz * dirS], R = [p.rx, 0, p.rz];
  const base = W3(p, side * 2.05, 0);
  G.det.beam(base, add(base, [0, 2.6, 0]), 0.1, 0.1, C_STEEL);
  G.det.obox(add(base, [0, 2.95, 0]), R, UP, F, 0.16, 0.36, 0.1, C_DARK);
  G.det.obox(add(add(base, [0, 3.1, 0]), scale(F, -0.11)), R, UP, F, 0.07, 0.07, 0.01, C_GREEN, 9);
  G.det.obox(add(add(base, [0, 2.82, 0]), scale(F, -0.11)), R, UP, F, 0.07, 0.07, 0.01, col('#3a1010'));
  // 计轴磁头（两轨外侧）
  for (const sd of [-1, 1]) G.det.obox(W3(p, sd * (GA + 0.09), -0.06), R, UP, F, 0.04, 0.06, 0.12, col('#3a5f8f'));
}
function balise(G, T, s) { const p = tpt(T, s); G.det.obox(W3(p, 0, -0.15), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.25, 0.03, 0.18, col('#f0a020')); }
// 里程标：白底黑字小牌（文字用 detMat 的字模图集）
export const KM_GLYPHS = '0123456789K+';
function kmPost(G, T, s, side, glyphUV) {
  const p = tpt(T, s), R = [p.rx * side, 0, p.rz * side], F = [p.fx, 0, p.fz];
  const n = [-R[0], 0, -R[2]];                            // 朝向股道
  const c = W3(p, side * 2.5, 2.0);
  G.det.obox(c, R, UP, F, 0.02, 0.12, 0.34, C_WHITE);
  const txt = `K${Math.floor(s / 1000)}+${String(Math.round(s % 1000)).padStart(3, '0')}`;
  const cw = 0.075, w = txt.length * cw, f = [-F[0] * side, 0, -F[2] * side];
  for (let k = 0; k < txt.length; k++) {
    const uv = glyphUV(txt[k]); if (!uv) continue;
    const o = -w / 2 + (k + 0.5) * cw, cc = add(add(c, scale(n, 0.022)), scale(f, o));
    const A = add(cc, add(scale(f, -cw / 2), [0, -0.075, 0])), B = add(cc, add(scale(f, cw / 2), [0, -0.075, 0])), Cc = add(cc, add(scale(f, cw / 2), [0, 0.075, 0])), D = add(cc, add(scale(f, -cw / 2), [0, 0.075, 0]));
    G.det.quad(A, B, Cc, D, [1, 1, 1], n, 0, [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
  }
}

// ---------------- 剪刀渡线 ----------------
function scissors(G, LL, X, a, b) {
  if (X.s1 < a - 1 || X.s0 > b + 1) return;
  const C = LL.C;
  // 长岔枕（贯通两股道）
  const sa = Math.max(a, X.s0 - 3), sb = Math.min(b, X.s1 + 3);
  sleepers(G, null, sa, sb, (_, s) => cpt(C, s), 0.6, { c: 0, w: X.D + 2.9, rails: [-X.D / 2 - GA, -X.D / 2 + GA, X.D / 2 - GA, X.D / 2 + GA] });
  for (const D of X.diagonals) {
    const pts = D.pts.filter(q => q.s >= a - 1.01 && q.s <= b + 1.01).map((q, i, arr) => {
      const j = Math.min(arr.length - 1, i + 1), k = Math.max(0, i - 1), h = Math.atan2(arr[j].x - arr[k].x, arr[j].z - arr[k].z);
      const dirS = arr[arr.length - 1].s >= arr[0].s ? 1 : -1, hh = dirS > 0 ? h : h + Math.PI;
      return { x: q.x, y: q.y, z: q.z, rx: -Math.cos(hh), rz: Math.sin(hh), fx: Math.sin(hh), fz: Math.cos(hh), s: q.s };
    });
    if (pts.length < 2) continue;
    rails(G, pts, -0.002);
    if (!X.elevated) rigidOCS(G, pts, CEIL_BOX - 0.02); else flexOCS(G, pts, false, 0, 0);
  }
  // 转辙机（岔尖外侧）、辙叉处护轨示意
  for (const s of [X.sNear, X.sFar]) {
    if (s < a || s > b) continue;
    for (const id of ['+', '-']) { const p = tpt(LL.tracks[id], s), sd = id === '+' ? 1 : -1; G.det.obox(W3(p, sd * 1.35, -0.1), [p.rx, 0, p.rz], UP, [p.fx, 0, p.fz], 0.22, 0.12, 0.5, col('#36506e')); }
  }
}

// ---------------- 分段构建 ----------------
// 返回 {G:{lin,con,det,rail}, ug, surf, near(s 范围), portal}
// 分步执行（MetroView 按帧预算推进）；同步调用用 buildSegment
export function buildSegment(LA, P, k, opt = {}) { const g = buildSegmentSteps(LA, P, k, opt); for (;;) { const r = g.next(); if (r.done) return r.value; } }
export function* buildSegmentSteps(LA, P, k, opt = {}) {
  const LL = P.LL, C = LL.C, s0 = k * SEG, s1 = Math.min(C.length, (k + 1) * SEG);
  const G = { lin: new MB(4096), con: new MB(2048), det: new MB(4096), rail: new MB(2048) };
  let ug = false, surf = false;
  const xo = LL.switches;
  const inXO = (s) => xo.some(X => s > X.s0 - 3 && s < X.s1 + 3);
  for (const R of P.runs) {
    const a = Math.max(s0, R.a), b = Math.min(s1, R.b); if (b - a < 0.01) continue;
    const isUG = isUndergroundSection(R.kind);
    if (isUG) ug = true; else surf = true;
    if (R.kind === K.TUBE) {
      // 盾构段按 ≤ 64 m 分片扫掠（相邻片共用分界处断面环，纹理 u 取绝对里程，无接缝），每片一个构建步骤
      const nT = Math.max(1, Math.ceil((b - a) / 64));
      for (const id of ['+', '-']) for (let j = 0; j < nT; j++) { tube(G, P, LL.tracks[id], a + (b - a) * j / nT, a + (b - a) * (j + 1) / nT, id); yield 'tube'; }
    } else if (R.kind === K.BOX || R.kind === K.SBOX || R.kind === K.TRENCH || R.kind === K.FOUR) {
      boxSection(G, P, a, b, R.kind);
    } else if (R.kind === K.HALL) {
      // 站台层轨行区：道床（站台边缘 → 侧墙）
      for (const id of ['+', '-']) {
        const T = LL.tracks[id], sd = id === '+' ? 1 : -1, ss = samples(C, a, b, 5), pts = ss.map(s => tpt(T, s));
        sweep(G.con, pts, [[-sd * PLAT.edge, BED], [sd * 2.7, BED]], C_BED, { flip: sd > 0, uS: 4.8, vS: 4.8 });
        sweep(G.det, pts, [[0.2, BED + 0.004], [-0.2, BED + 0.004]], C_DARK);
      }
    }
    if (R.kind === K.FOUR) for (const r of LL.bypass) {
      const lo=Math.max(a,r.a+8), hi=Math.min(b,r.b-8);
      if (hi-lo<.05) continue;
      for (const id of ['E+','E-']) {
        const T=LL.tracks[id], pts=samples(C,lo,hi,2.5).map(s=>tpt(T,s));
        rails(G,pts); sleepers(G,T,lo,hi); rigidOCS(G,pts,CEIL_BOX-.02);
        yield 'bypass';
      }
    }
    yield 'section';
    // 每股道：钢轨、轨枕、接触网
    for (const id of ['+', '-']) {
      const T = LL.tracks[id], ss = samples(C, a, b, R.kind === K.TUBE ? 2.5 : 0), pts = ss.map(s => tpt(T, s));
      rails(G, pts);
      yield 'rails';
      // 轨枕（渡线区由长岔枕替代）
      let sa = a; for (let s = a; s <= b + 0.6; s += 0.625) { const x = inXO(s) || s > b; if (x) { if (s - sa > 0.6) sleepers(G, T, sa, Math.min(b, s - 0.625)); sa = s + 0.625; } }
      if (b - sa > 0.3) sleepers(G, T, sa, b);
      yield 'sleepers';
      if (R.kind === K.BOX || R.kind === K.SBOX || R.kind === K.FOUR) rigidOCS(G, pts, CEIL_BOX - 0.02);
      else if (R.kind === K.HALL) rigidOCS(G, pts, HALL_CEIL - 0.02);
      else if (R.kind === K.SURF || R.kind === K.ELST || R.kind === K.TRENCH) {
        if (R.kind !== K.TRENCH) surfBed(G, pts, true);
        const sd = id === '+' ? 1 : -1, el = R.kind === K.ELST;
        flexOCS(G, pts, !el, sd * (R.kind === K.TRENCH ? 2.45 : 2.2), R.kind === K.TRENCH ? BED : -0.55);
      }
      yield 'rails';
    }
  }
  yield 'rails';
  // 区段边界端墙
  for (let r = 0; r < P.runs.length; r++) {
    const R = P.runs[r], N = P.runs[r + 1];
    const sB = R.b; if (sB < s0 || sB >= s1) continue;
    const kA = R.kind, kB = N ? N.kind : null;
    const W = boxHalf(LL.tracks['+'].at(sB).off);
    const tubeBox = (x, y) => (x === K.TUBE && isBox(y)) || (y === K.TUBE && isBox(x));
    if (tubeBox(kA, kB)) endWallTubes(G, LL, sB, Math.max(W, 6.9 + R_IN), kA === K.TUBE ? 1 : -1);
    // 洞口端墙（敞口段 → 明挖暗埋段）：开口以上至压顶
    if ((kA === K.TRENCH && kB === K.BOX) || (kA === K.BOX && kB === K.TRENCH)) {
      const c = cpt(C, sB), tw = kA === K.TRENCH ? -1 : 1, hint = [c.fx * tw, 0, c.fz * tw];
      const yTop = 1.4 - c.y;
      G.con.quad(W3(c, -W - 0.4, CEIL_BOX), W3(c, W + 0.4, CEIL_BOX), W3(c, W + 0.4, yTop), W3(c, -W - 0.4, yTop), C_CONC, hint, 0);
      G.con.quad(W3(c, -W, BED), W3(c, -W - 0.4, BED), W3(c, -W - 0.4, CEIL_BOX), W3(c, -W, CEIL_BOX), C_CONC, hint, 0);
      G.con.quad(W3(c, W, BED), W3(c, W + 0.4, BED), W3(c, W + 0.4, CEIL_BOX), W3(c, W, CEIL_BOX), C_CONC, hint, 0);
      const f = [c.fx * tw, 0, c.fz * tw];
      G.con.obox(add(W3(c, 0, yTop + 0.15), scale(f, 0.3)), [c.rx, 0, c.rz], UP, f, W + 0.6, 0.15, 0.6, C_CONC);
      G.det.obox(add(W3(c, 0, CEIL_BOX + 0.55), scale(f, 0.02)), [c.rx, 0, c.rz], UP, f, 2.2, 0.28, 0.02, hexLine(LL.color));
    }
  }
  // 线路两端（尾轨）：车挡 + 封堵端墙
  for (const [s, dirS] of [[0.5, -1], [C.length - 0.5, 1]]) {
    if (s < s0 || s >= s1) continue;
    const kk = P.kAt(s); if (kk === K.SURF || kk === K.ELST || kk === K.TRENCH) continue;
    for (const id of ['+', '-']) bufferStop(G, LL.tracks[id], s - dirS * 4, dirS);
    const c = cpt(C, s), hint = [-c.fx * dirS, 0, -c.fz * dirS];
    if (kk === K.TUBE) for (const id of ['+', '-']) { const t = LL.tracks[id].at(s), lat = (id === '+' ? 1 : -1) * Math.abs(t.off); const N = 24; for (let q = 0; q < N; q++) { const t0 = q / N * Math.PI * 2, t1 = (q + 1) / N * Math.PI * 2; G.con.tri(W3(c, lat, TC), W3(c, lat + Math.cos(t0) * R_IN, TC + Math.sin(t0) * R_IN), W3(c, lat + Math.cos(t1) * R_IN, TC + Math.sin(t1) * R_IN), C_CONC, hint); } }
    else { const W = boxHalf(LL.tracks['+'].at(s).off); G.con.quad(W3(c, -W, BED), W3(c, W, BED), W3(c, W, CEIL_BOX), W3(c, -W, CEIL_BOX), C_CONC, hint); }
  }
  yield 'endwalls';
  // 渡线
  for (const X of xo) scissors(G, LL, X, s0, s1);
  yield 'crossover';
  // 地下区间信号设备与里程标
  const glyphUV = opt.glyphUV;
  for (let s = Math.ceil(s0 / 100) * 100; s < s1; s += 100) {
    const kk = P.kAt(s); if (kk !== K.TUBE) continue;
    for (const id of ['+', '-']) if (glyphUV) kmPost(G, LL.tracks[id], s, id === '+' ? -1 : 1, glyphUV);
    if (s % 400 === 0) for (const id of ['+', '-']) balise(G, LL.tracks[id], s + 3);
  }
  for (const q of P.sts) {
    if (q.S.kind === 'elevated') continue;
    for (const [id, dirS] of [['+', 1], ['-', -1]]) {
      const s = q.s + dirS * (PLAT.len / 2 + 8);
      if (s >= s0 && s < s1) signalAt(G, LL.tracks[id], s, id === '+' ? 1 : -1, dirS);
      // 精确停车应答器（进站前 2 组）
      for (const dd of [-20, -60]) { const sb = q.s + dirS * (PLAT.len / 2 + dd); if (sb >= s0 && sb < s1) balise(G, LL.tracks[id], sb); }
    }
  }
  for (const X of xo) for (const s of [X.s0 - 25, X.s1 + 25]) {
    if (s < s0 || s >= s1 || P.kAt(s) === K.SURF) continue;
    for (const id of ['+', '-']) signalAt(G, LL.tracks[id], s, id === '+' ? 1 : -1, s < X.s0 ? 1 : -1);
  }
  return { G, ug, surf, s0, s1 };
}
const hexLine = (h) => col(h);

// ---------------- 地面开洞：敞口段 + 地下站出入口 ----------------
// 返回凸多边形列表（[[x,z],...]），供 World 地面网格挖洞
export function metroGroundHoles(LA, preps) {
  const holes = [];
  for (const P of preps) {
    const LL = P.LL, C = LL.C, Tp = LL.tracks['+'];
    for (const R of P.runs) {
      if (R.kind !== K.TRENCH) continue;
      const ss = samples(C, R.a, R.b, 2.5);
      for (let i = 0; i + 1 < ss.length; i++) {
        const p = cpt(C, ss[i]), q = cpt(C, ss[i + 1]), wp = boxHalf(Tp.at(ss[i]).off) + 0.4, wq = boxHalf(Tp.at(ss[i + 1]).off) + 0.4;
        holes.push([[p.x - p.rx * wp, p.z - p.rz * wp], [p.x + p.rx * wp, p.z + p.rz * wp], [q.x + q.rx * wq, q.z + q.rz * wq], [q.x - q.rx * wq, q.z - q.rz * wq]]);
      }
    }
  }
  for (const S of LA.M.stations) for (const e of S.entrances) {
    if (e.stair) continue;
    holes.push(kioskHole(e));
  }
  return holes;
}
// 出入口亭内楼梯开口（亭局部：f∈[-4.6,3.5]，横向 ±2.1）
export const KIOSK = { f0: -4.6, f1: 3.5, hw: 2.1 };
export function kioskHole(e) {
  const fx = Math.sin(e.h), fz = Math.cos(e.h), bx = -fz, bz = fx;
  const P = (a, b) => [e.x + fx * a + bx * b, e.z + fz * a + bz * b];
  return [P(KIOSK.f0, -KIOSK.hw), P(KIOSK.f1, -KIOSK.hw), P(KIOSK.f1, KIOSK.hw), P(KIOSK.f0, KIOSK.hw)];
}
