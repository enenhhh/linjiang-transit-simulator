import { sharedRightApproach } from './lane_rules.js';
// 道路导航（第 11 轮）：起点 → 终点的行车路线、逐个路口的转向提示、行进中的进度/偏航判断。
// 纯数据，不依赖 three / DOM，node 下可测。游览模式（开车 / 骑车 / 步行）和公交驾驶共用。
const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const SPEED = {
  drive: { highway: 22, expressway: 19, arterial: 12.5, secondary: 10, branch: 7, ramp: 11 },
  bike: { def: 5.5 }, walk: { def: 4.2 },
};
const WEIGHT = {
  drive: { highway: 0.55, expressway: 0.65, arterial: 0.85, secondary: 0.95, branch: 1.3 },
  bike: { highway: 6, expressway: 5, arterial: 1, secondary: 0.9, branch: 0.9 },
  walk: { highway: 8, expressway: 6, arterial: 1, secondary: 0.95, branch: 0.9 },
};
export const STEP_TEXT = { left: '左转', right: '右转', slightLeft: '靠左前方行驶', slightRight: '靠右前方行驶', uturn: '掉头', continue: '直行', ramp: '驶入匝道', arrive: '到达目的地', depart: '出发' };
export const turnTypeOf = (dh) => (Math.abs(dh) > 2.4 ? 'uturn' : dh > 0.6 ? 'left' : dh < -0.6 ? 'right' : dh > 0.28 ? 'slightLeft' : dh < -0.28 ? 'slightRight' : 'continue');
export function stepText(st) {
  if (!st) return '';
  if (st.type === 'arrive') return st.road ? `到达 ${st.road}` : '到达目的地';
  const t = st.borrowRight?'右转，可提前借道':STEP_TEXT[st.type] || '直行';
  return st.road ? `${t} 进入 ${st.road}` : t;
}
export function fmtNavDist(d) { return d >= 1000 ? [(d / 1000).toFixed(1), '公里'] : d >= 100 ? [String(Math.round(d / 10) * 10), '米'] : [String(Math.max(0, Math.round(d / 5) * 5)), '米']; }
const edgeOf = (city, r) => (typeof r.edge === 'number' ? city.edges[r.edge] : r.edge || r.e);

/** 由“带 edge / node 标记的折线点”（routeGeometry 的 points 或 planRoad 的 points）生成转向提示 */
export function stepsFromPoints(city, P, destName = '') {
  const steps = [];
  let i = 0; const n = P.length;
  const hAt = (k) => { const a = P[Math.max(0, k - 1)], b = P[Math.min(n - 1, k)]; return Math.atan2(b.x - a.x, b.z - a.z); };
  while (i < n) {
    if (P[i].node == null) { i++; continue; }
    let j = i; while (j + 1 < n && P[j + 1].node === P[i].node) j++;
    const before = Math.max(0, i - 1), after = Math.min(n - 1, j + 2);
    const eIn = city.edges[P[before].edge], eOut = city.edges[P[Math.min(n - 1, j + 1)].edge];
    const dh = wrapA(hAt(after) - hAt(before));
    let type = turnTypeOf(dh);
    const nd = city.nodes[P[i].node], deg = nd && nd.edges ? nd.edges.length : 2;
    const nameChange = eIn && eOut && eOut.name && eIn.name !== eOut.name;
    if (eOut && eOut.cls === 'ramp' && eIn && eIn.cls !== 'ramp' && type === 'continue') type = dh > 0 ? 'slightLeft' : 'slightRight';
    if (type !== 'continue' ? (deg > 2 || Math.abs(dh) > 1.0) : (nameChange && deg > 2)) {
      const st = { s: P[i].s, type, road: (eOut && eOut.name) || '', x: P[i].x, z: P[i].z, node: P[i].node, signal: !!(nd && nd.signal) };
      const last = steps[steps.length - 1];
      if (!(last && last.type === 'continue' && st.type === 'continue' && last.road === st.road)) steps.push(st);
    }
    i = j + 1;
  }
  const L = P[n - 1];
  steps.push({ s: L.s, type: 'arrive', road: destName, x: L.x, z: L.z });
  return steps;
}

/** 规划路线。from / to：{x, z, y?, h?}；opt.mode：'drive' | 'bike' | 'walk'。找不到路返回 null。 */
export function planRoad(city, from, to, opt = {}) {
  const mode = opt.mode || 'drive';
  const a = city.nearestLane(from.x, from.z, from.y || 0), b = city.nearestLane(to.x, to.z, to.y || 0);
  if (!a || !b) return null;
  const ea = edgeOf(city, a), eb = edgeOf(city, b); if (!ea || !eb) return null;
  let dirA = a.dirSign || 1;
  if (from.h != null && !ea.oneway) dirA = Math.sin(from.h) * ea.dir.x + Math.cos(from.h) * ea.dir.z >= 0 ? 1 : -1;
  // 高速入口/终点位于残段的封闭方向时不能把人“吸”到隔离带对面。
  // 正常道路保留原先的双向到达策略，步行和骑行也不改。
  const ends = mode === 'drive' && (ea.closed || eb.closed) ? { first: ea.id, last: eb.id } : null;
  if (ends && city.canTraverse && (!city.canTraverse(ea, dirA) ||
      (ea.noExitMask && !city.canTraverse(ea, a.dirSign)) ||
      (eb.noExitMask && !city.canTraverse(eb, b.dirSign)))) return null;
  const Ua = city.usableLength(ea), Ub = city.usableLength(eb);
  const sA = Math.max(0, Math.min(Ua, dirA === (a.dirSign || 1) ? a.s : Ua - a.s));
  const lenOf = (legs) => legs.reduce((t, l) => t + (city.edges[l.edge].length || 0) * (WEIGHT[mode][city.edges[l.edge].cls] || 1), 0);
  // The dispatcher has already selected the signed kerb. Reuse that
  // exact path, especially when the opposite direction is a shorter drive.
  let best = opt.directed?.length ? {legs:opt.directed,cost:-Infinity} : null;
  if(!best) for (const dirB of eb.oneway ? [eb.oneway] : [1, -1]) {
    if (ends && city.canTraverse && !city.canTraverse(eb, dirB)) continue;
    const sB = Math.max(0, Math.min(Ub, dirB === (b.dirSign || 1) ? b.s : Ub - b.s));
    let legs;
    if (ea.id === eb.id && dirA === dirB && sB > sA + 2) legs = [{ edge: ea.id, dirSign: dirA, s0: sA, s1: sB }];
    else {
      const n0 = dirA > 0 ? ea.b : ea.a, n1 = dirB > 0 ? eb.a : eb.b;
      const mid = n0 === n1 && !ends ? [] : city.findPath(n0, n1, WEIGHT[mode], ends);
      if (!mid) continue;
      legs = [{ edge: ea.id, dirSign: dirA, s0: sA, s1: Ua }, ...mid.map(l => ({ edge: l.edge, dirSign: l.dirSign })), { edge: eb.id, dirSign: dirB, s0: 0, s1: sB }];
    }
    const cost = lenOf(legs) - (eb.length || 0) * (1 - sB / Math.max(1, Ub)) * 0.5;
    if (!best || cost < best.cost) best = { cost, legs };
  }
  if (!best) return null;
  // 折线：沿最外侧机动车道中心，路口用转弯曲线衔接
  const P = []; let s = 0, px = null, pz = null, time = 0;
  const push = (p, edge, node) => {
    if (px !== null) { const d = Math.hypot(p.x - px, p.z - pz); if (d < 0.05) return; s += d; }
    px = p.x; pz = p.z;
    const q = { x: p.x, z: p.z, y: p.y || 0, s, edge }; if (node != null) q.node = node; P.push(q);
  };
  // 驾车走中间车道（最外侧常是公交专用道 / 靠站车道），步行和骑行贴最外侧
  const laneFor = (e) => (opt.directed&&!e.busLane?e.lanes-1:mode === 'drive' ? Math.max(0, Math.floor((e.lanes - 1) / 2)) : Math.max(0, e.lanes - 1));
  const L = best.legs;
  for (let k = 0; k < L.length; k++) {
    const l = L[k], e = city.edges[l.edge], U = city.usableLength(e), lane = laneFor(e);
    const s0 = l.s0 ?? 0, s1 = l.s1 ?? U, steps = Math.max(1, Math.ceil(Math.abs(s1 - s0) / 8));
    for (let i = 0; i <= steps; i++) push(city.laneCenter(e, l.dirSign, lane, s0 + (s1 - s0) * i / steps), e.id);
    const sp = SPEED[mode][e.cls] || SPEED[mode].def || 9;
    time += Math.abs(s1 - s0) / sp;
    const nx = L[k + 1];
    if (nx) {
      const node = l.dirSign > 0 ? e.b : e.a, ne = city.edges[nx.edge];
      const nd = city.nodes[node];
      if (mode === 'drive' && nd && nd.signal) time += 9;                       // 信号灯平均等候
      try { const curve = city.turnCurve(node, e, l.dirSign, lane, ne, nx.dirSign, laneFor(ne)); for (let i = 1; i < curve.length - 1; i++) push(curve[i], e.id, node); } catch (err) { /* 直接连 */ }
    }
  }
  if (P.length < 2) return null;
  const steps = stepsFromPoints(city, P, opt.destName || '');
  if(mode==='drive'){
    // Navigation is road-level (not an enforced lane trajectory). Advertise
    // the same optional signed borrow zone when the verified turn matches.
    const hints=new Set();
    for(let k=0;k+1<L.length;k++){
      const l=L[k],nx=L[k+1],e=city.edges[l.edge],q=sharedRightApproach(city,e,l.dirSign);
      if(q && q.rightEdge===nx.edge && q.rightDir===nx.dirSign)
        hints.add(l.dirSign>0?e.b:e.a);
    }
    for(const st of steps)if(st.type==='right'&&hints.has(st.node))st.borrowRight=true;
  }
  const roads = []; for (const st of steps) if (st.road && st.type !== 'arrive' && roads[roads.length - 1] !== st.road) roads.push(st.road);
  return { mode, points: P, length: s, time, steps, legs: L, via: roads, dest: { x: to.x, z: to.z, name: opt.destName || '' }, firstRoad: ea.name || '' };
}

/** 行进中的引导：每帧（或每 0.2 s）喂当前位置，得到下一个转向、剩余距离、是否偏航 / 到达 */
export class RoadGuide {
  constructor(route) { this.route = route; this.i = 0; this.s = 0; this.off = 0; this.stepIdx = 0; this.offT = 0; this._said = new Set(); }
  update(x, z, dt = 0.2) {
    const P = this.route.points, n = P.length;
    let bi = this.i, bd = Infinity, bt = 0;
    const lo = Math.max(0, this.i - 4), hi = Math.min(n - 2, this.i + 40);
    for (let i = lo; i <= hi; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) + (i < this.i ? 6 : 0);
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    // 离得太远（传送 / 换了交通工具）：全线重新找最近点
    if (bd > 80) for (let i = 0; i < n - 1; i += 2) { const a = P[i], d = Math.hypot(x - a.x, z - a.z); if (d < bd) { bd = d; bi = i; bt = 0; } }
    this.i = bi; this.off = bd; this.s = P[bi].s + (P[bi + 1].s - P[bi].s) * bt;
    const S = this.route.steps;
    while (this.stepIdx < S.length - 1 && S[this.stepIdx].s < this.s - 4) this.stepIdx++;
    const st = S[this.stepIdx], dist = Math.max(0, st.s - this.s);
    this.offT = bd > 38 ? this.offT + dt : 0;
    const remain = Math.max(0, this.route.length - this.s);
    // 语音播报点：远（约 300 m）和近（约 60 m）各一次
    let say = null;
    for (const [tag, d0, d1] of [['far', 330, 180], ['near', 75, 12]]) {
      const key = this.stepIdx + tag;
      if (dist <= d0 && dist >= d1 && !this._said.has(key)) { this._said.add(key); const [v, u] = fmtNavDist(dist); say = st.type === 'arrive' ? (tag === 'near' ? '目的地就在前方' : null) : `前方${v}${u}${stepText(st)}`; break; }
    }
    return this.last = { s: this.s, off: bd, next: st, dist, after: S[this.stepIdx + 1] || null, remain, eta: remain / Math.max(1, this.route.length) * this.route.time, arrived: remain < 20 && bd < 30, lost: this.offT > 3, say };
  }
}

/** 转向箭头图标（SVG 字符串，HUD / 城市通 / 公交驾驶共用） */
export function turnIcon(type) {
  const P = {
    left: 'M15 21V12a3 3 0 0 0-3-3H6.5M10 5 6 9l4 4',
    right: 'M9 21V12a3 3 0 0 1 3-3h5.5M14 5l4 4-4 4',
    slightLeft: 'M14 21v-7L7.5 7.5M7 12.5V7h5.5',
    slightRight: 'M10 21v-7l6.5-6.5M17 12.5V7h-5.5',
    uturn: 'M17 21V10a4.5 4.5 0 0 0-9 0v6M4.5 12.5 8 16l3.5-3.5',
    continue: 'M12 21V4.5M7 9l5-5 5 5',
    roundabout: 'M11 22v-4a7 7 0 1 1 7-10L22 4M17 4h5v5M11 18l-3-2',
    ramp: 'M10 21v-7l6.5-6.5M17 12.5V7h-5.5',
    depart: 'M12 21V4.5M7 9l5-5 5 5',
    arrive: 'M12 21s6.5-6.1 6.5-11A6.5 6.5 0 0 0 5.500 10c0 4.900 6.500 11 6.500 11ZM12 12.300a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600Z',
  }[type] || 'M12 21V4.5M7 9l5-5 5 5';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P}"/></svg>`;
}
