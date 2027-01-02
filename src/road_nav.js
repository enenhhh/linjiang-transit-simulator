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

const isRamp = e => !!(e?.ramp || e?.kind === 'ramp' || e?.cls === 'ramp');

// 用路段方向而非显示线切向：起终点可以恰好落在接缝上，甚至没有一段可采的直线。
function roadAngle(node, incoming, outgoing) {
  if (!incoming?.dir || !outgoing?.dir) return null;
  const a = incoming.b === node ? 1 : incoming.a === node ? -1 : 0;
  const b = outgoing.a === node ? 1 : outgoing.b === node ? -1 : 0;
  if (!a || !b) return null;
  const u = incoming.dir, v = outgoing.dir;
  return Math.atan2((u.z * v.x - u.x * v.z) * a * b, (u.x * v.x + u.z * v.z) * a * b);
}

/** 由“带 edge / node 标记的折线点”（routeGeometry 的 points 或 planRoad 的 points）生成转向提示 */
export function stepsFromPoints(city, P, destName = '', mode = 'drive') {
  const steps = [];
  let i = 0; const n = P.length;
  const hAt = (k) => { const a = P[Math.max(0, k - 1)], b = P[Math.min(n - 1, k)]; return Math.atan2(b.x - a.x, b.z - a.z); };
  while (i < n) {
    if (P[i].node == null) { i++; continue; }
    let j = i; while (j + 1 < n && P[j + 1].node === P[i].node) j++;
    const before = Math.max(0, i - 1), after = Math.min(n - 1, j + 2);
    const eIn = city.edges[P[before].edge], eOut = city.edges[P[Math.min(n - 1, j + 1)].edge];
    const driving = mode === 'drive';
    const directed = driving ? roadAngle(P[i].node, eIn, eOut) : null;
    const dh = directed ?? wrapA(hAt(after) - hAt(before));
    let type = turnTypeOf(dh);
    const nd = city.nodes[P[i].node], deg = nd && nd.edges ? nd.edges.length : 2;
    const nameChange = eIn && eOut && eOut.name && eIn.name !== eOut.name;
    const entering = driving && isRamp(eOut) && !isRamp(eIn);
    // 与出口牌的横向分量阈值一致。接近平行时不猜左右，地面真实转弯仍报转弯。
    if (entering && type === 'continue' && Math.abs(Math.sin(dh)) >= .03) type = dh > 0 ? 'slightLeft' : 'slightRight';
    if (!driving && eOut?.cls === 'ramp' && eIn && eIn.cls !== 'ramp' && type === 'continue') type = dh > 0 ? 'slightLeft' : 'slightRight';
    if (entering || (type !== 'continue' ? (deg > 2 || Math.abs(dh) > 1.0) : (nameChange && deg > 2))) {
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

// 主路和匝道在渐变段可能同高、共面。提示只用于确认脚下的有向车道，
// 不让 nearestLane 的邻边加权把过期提示变成另一个起点。
function drivingOrigin(city, from, nearest) {
  const hint = from.edgeHint, id = typeof hint === 'number' ? hint : hint?.edge;
  if (!nearest || !Number.isInteger(id) || nearest.edge === id || !Number.isFinite(from.y)) return nearest;
  const e = city.edges[id], base = edgeOf(city, nearest);
  if (!e || e.removed || e.stub || !e.dir || (!e.gradeSep && !base?.gradeSep)) return nearest;
  if (base?.noExitMask && !city.canTraverse?.(base, nearest.dirSign)) return nearest;
  const q = city.nearestLane(from.x, from.z, from.y, id);
  if (q?.edge !== id || !q.onRoad || !(Math.abs(q.y - from.y) <= 1.1) ||
      !(q.s >= -1e-6 && q.s <= city.usableLength(e) + 1e-6 && q.dist <= e.laneWidth / 2) ||
      (hint.dirSign != null && hint.dirSign !== q.dirSign) ||
      (city.canTraverse && !city.canTraverse(e, q.dirSign))) return nearest;
  if (Number.isFinite(from.h) && q.dirSign * (Math.sin(from.h) * e.dir.x + Math.cos(from.h) * e.dir.z) < .4) return nearest;
  return q;
}

// 两层共面时，无提示的投影可能恰好选中禁行的相邻主线。只有端点确实
// 位于另一条有向腿的指定里程和车道中心，才能用它消歧；不能把同一条路翻面。
function matchesDirectedEnd(city, p, projected, leg, start) {
  const e = leg && city.edges[leg.edge];
  if (!e?.gradeSep || !projected.gradeSep || e.id === projected.id || !Number.isFinite(p.y) ||
      !city.canTraverse(e, leg.dirSign) || (leg.dirSign !== 1 && leg.dirSign !== -1)) return false;
  const s = start ? leg.s0 ?? 0 : leg.s1 ?? city.usableLength(e);
  if (!Number.isFinite(s) || s < 0 || s > city.usableLength(e)) return false;
  for (let lane = 0; lane < e.lanes; lane++) {
    const q = city.laneCenter(e, leg.dirSign, lane, s);
    if (Math.hypot(q.x - p.x, q.z - p.z, q.y - p.y) <= .05 &&
        (!start || !Number.isFinite(p.h) || Math.cos(p.h - q.h) > .4)) return true;
  }
  return false;
}

function driveSpeed(e) {
  const limit = Number.isFinite(e.speedLimit) && e.speedLimit > 0 ? e.speedLimit / 3.6 : Infinity;
  // 实网匝道的 cls 也是 expressway。普通上下口沿用 11 m/s，枢纽按其标速封顶。
  const nominal = isRamp(e) && e.rampKind !== 'system' ? SPEED.drive.ramp : SPEED.drive[e.cls] || 9;
  return Math.min(nominal, limit);
}

// 主线的车道中心和匝道的起始轴线相差半幅路宽，不能在 6 m 的节点内硬接。
// 只在同一高架分/合流的匝道侧借用渐变段，保留主线、相邻路口、行程端点和各点标高。
function smoothRampJoin(points, first, last, incoming, outgoing) {
  const exit = isRamp(outgoing), main = exit ? incoming : outgoing, ramp = exit ? outgoing : incoming;
  if (!isRamp(ramp) || isRamp(main) || !main.closed || !main.gradeSep || !ramp.gradeSep) return;
  const u = incoming.dir, v = outgoing.dir, d = incoming.b === points[first + 1].node ? 1 : -1;
  const f = outgoing.a === points[first + 1].node ? 1 : -1;
  if (!u || !v || (u.x * v.x + u.z * v.z) * d * f < .8) return;
  const step = exit ? 1 : -1, anchor = exit ? last : first;
  let far = anchor;
  while (true) {
    const p = points[far + step];
    if (!p || p.node != null || p.edge !== ramp.id || Math.abs(p.s - points[anchor].s) > 42) break;
    far += step;
  }
  if (exit) last = far; else first = far;
  const a = points[first], b = points[last], dx = b.x - a.x, dz = b.z - a.z;
  const span = Math.min(d * (dx * u.x + dz * u.z), f * (dx * v.x + dz * v.z));
  if (span < 4 || last - first < 3) return;
  // 两个控制点沿有向车道切线，限制控制臂以避免短端点或反向弯折产生回环。
  const arm = span * .3;
  for (let i = first + 1; i < last; i++) {
    const p = points[i], t = (p.s - a.s) / (b.s - a.s), w = 1 - t;
    const mix = t * t * (3 - 2 * t), bend = 3 * w * t * arm;
    p.x = a.x + dx * mix + bend * (w * d * u.x - t * f * v.x);
    p.z = a.z + dz * mix + bend * (w * d * u.z - t * f * v.z);
  }
}

/** 规划路线。from / to：{x, z, y?, h?, edgeHint?}；opt.mode：'drive' | 'bike' | 'walk'。找不到路返回 null。 */
export function planRoad(city, from, to, opt = {}) {
  const mode = opt.mode || 'drive';
  const nearest = city.nearestLane(from.x, from.z, from.y || 0);
  const a = mode === 'drive' && !opt.directed?.length ? drivingOrigin(city, from, nearest) : nearest;
  const b = city.nearestLane(to.x, to.z, to.y || 0);
  if (!a || !b) return null;
  const ea = edgeOf(city, a), eb = edgeOf(city, b); if (!ea || !eb) return null;
  let dirA = a.dirSign || 1;
  if (from.h != null && !ea.oneway) dirA = Math.sin(from.h) * ea.dir.x + Math.cos(from.h) * ea.dir.z >= 0 ? 1 : -1;
  // 高速入口/终点位于残段的封闭方向时不能把人“吸”到隔离带对面。
  // 正常道路保留原先的双向到达策略，步行和骑行也不改。
  const ends = mode === 'drive' && (ea.closed || eb.closed) ? { first: ea.id, last: eb.id } : null;
  if (ends && city.canTraverse) {
    const badStart = !city.canTraverse(ea, dirA) || (ea.noExitMask && !city.canTraverse(ea, a.dirSign));
    const badEnd = eb.noExitMask && !city.canTraverse(eb, b.dirSign);
    if (badStart && !matchesDirectedEnd(city, from, ea, opt.directed?.[0], true)) return null;
    if (badEnd && !matchesDirectedEnd(city, to, eb, opt.directed?.at(-1), false)) return null;
  }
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
  const L = best.legs, driving = mode === 'drive';
  // directed 是调度器选定的有向路径；不重搜、不换侧，也不能用它绕过封闭方向。
  if (driving && opt.directed?.length) {
    for (const [k, l] of L.entries()) {
      const e = city.edges[l.edge];
      if (!e || ![1, -1].includes(l.dirSign) || e.removed || (e.oneway && e.oneway !== l.dirSign) ||
          (city.canTraverse && !city.canTraverse(e, l.dirSign))) return null;
      const U = city.usableLength(e), start = l.s0 ?? 0, end = l.s1 ?? U;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || end > U ||
          (k > 0 && start !== 0) || (k + 1 < L.length && end !== U)) return null;
      if (k) {
        const prev = L[k - 1], before = city.edges[prev.edge], at = l.dirSign > 0 ? e.a : e.b;
        if ((prev.dirSign > 0 ? before.b : before.a) !== at || (city.canTurn && !city.canTurn(at, before, e))) return null;
      }
    }
  }
  const P = [], joins = []; let s = 0, time = 0;
  const push = (p, edge, node) => {
    const prev = P.at(-1);
    if (prev) {
      const d = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (d < (driving ? 1e-7 : .05)) return;
      s += d;
    }
    const q = { x: p.x, z: p.z, y: p.y || 0, s, edge }; if (node != null) q.node = node; P.push(q);
  };
  // 驾车走中间车道（最外侧常是公交专用道 / 靠站车道），步行和骑行贴最外侧
  const laneFor = (e) => (opt.directed&&!e.busLane?e.lanes-1:driving ? Math.max(0, Math.floor((e.lanes - 1) / 2)) : Math.max(0, e.lanes - 1));
  for (let k = 0; k < L.length; k++) {
    const l = L[k], e = city.edges[l.edge], U = city.usableLength(e), lane = laneFor(e);
    const s0 = l.s0 ?? 0, s1 = l.s1 ?? U;
    // 加密渐变段，避免 8 m 采样在曲线交接处重新形成折角。
    const taper = driving && isRamp(e) && [L[k - 1], L[k + 1]].some(other => {
      const road = other && city.edges[other.edge];
      return road?.closed && !isRamp(road);
    });
    const steps = Math.max(1, Math.ceil(Math.abs(s1 - s0) / (taper ? 2 : 8)));
    for (let i = 0; i <= steps; i++) push(city.laneCenter(e, l.dirSign, lane, s0 + (s1 - s0) * i / steps), e.id);
    if (!driving) time += Math.abs(s1 - s0) / (SPEED[mode][e.cls] || SPEED[mode].def || 9);
    const nx = L[k + 1];
    if (nx) {
      const node = l.dirSign > 0 ? e.b : e.a, ne = city.edges[nx.edge], first = P.length - 1;
      let curve;
      try { curve = city.turnCurve(node, e, l.dirSign, lane, ne, nx.dirSign, laneFor(ne)); } catch { /* 直接连 */ }
      if (curve) for (let i = 1; i < curve.length - 1; i++) push(curve[i], e.id, node);
      if (driving) {
        if (P.length === first + 1) {
          // 直连也需要路口锚点，不能丢失转向提示或等灯时间。
          const p = P[first], q = city.laneCenter(ne, nx.dirSign, laneFor(ne), nx.s0 ?? 0);
          push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, y: (p.y + (q.y || 0)) / 2 }, e.id, node);
        }
        joins.push({ first, last: P.length, node });
      }
    }
  }
  if (P.length < 2) return null;
  if (driving) {
    const edges = L.map(l => city.edges[l.edge]);
    for (const [k, j] of joins.entries()) {
      if (j.last < P.length && j.last > j.first + 1) smoothRampJoin(P, j.first, j.last, edges[k], edges[k + 1]);
    }
    // 在最终折线上量距。接缝一直算到下一条边首点，按两侧较慢速度，信号只计一次。
    s = 0; P[0].time = 0;
    let i = 1;
    const advance = (end, speed) => {
      for (; i <= end && i < P.length; i++) {
        const p = P[i], prev = P[i - 1], d = Math.hypot(p.x - prev.x, p.z - prev.z);
        s += d; time += d / speed; p.s = s; p.time = time;
      }
    };
    const speeds = edges.map(driveSpeed);
    for (const [k, j] of joins.entries()) {
      advance(j.first, speeds[k]);
      if (city.nodes[j.node]?.signal) time += 9;
      advance(j.last, Math.min(speeds[k], speeds[k + 1]));
    }
    advance(P.length - 1, speeds.at(-1));
  }
  const steps = stepsFromPoints(city, P, opt.destName || '', mode);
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
  return { mode, points: P, length: s, time, steps, legs: L, via: roads, dest: { x: to.x, z: to.z, name: opt.destName || '' }, firstRoad: city.edges[L[0].edge].name || '' };
}

/** 行进中的引导：每帧（或每 0.2 s）喂当前位置，得到下一个转向、剩余距离、是否偏航 / 到达 */
export class RoadGuide {
  constructor(route) { this.route = route; this.i = 0; this.s = 0; this.off = 0; this.stepIdx = 0; this.offT = 0; this._said = new Set(); }
  update(x, z, dt = 0.2) {
    const P = this.route.points, n = P.length;
    let bi = this.i, bd = Infinity, bt = 0;
    const lo = Math.max(0, this.i - 4), hi = Math.min(n - 2, this.i + 40);
    const scan = (start, end) => {
      for (let i = start; i <= end; i++) {
        const a = P[i], b = P[i + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
        const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) + (i < this.i ? 6 : 0);
        if (d < bd) { bd = d; bi = i; bt = t; }
      }
    };
    scan(lo, hi);
    // 跳过局部窗口时仍要投影到实际段内，不能用隔点采样把终点吸到倒数第二段。
    if (Number.isFinite(P[0].time)) {
      if (bd > 38) { scan(0, lo - 1); scan(hi + 1, n - 2); }
    } else if (bd > 80) {
      for (let i = 0; i < n - 1; i += 2) { const a = P[i], d = Math.hypot(x - a.x, z - a.z); if (d < bd) { bd = d; bi = i; bt = 0; } }
    }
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
    // 混合限速路线不能按总距离平摊。步骑及旧路线没有累计时标，仍按原比例估算。
    const t0 = P[bi].time, t1 = P[bi + 1].time;
    const eta = Number.isFinite(t0) && Number.isFinite(t1)
      ? Math.max(0, this.route.time - (t0 + (t1 - t0) * bt))
      : remain / Math.max(1, this.route.length) * this.route.time;
    return this.last = { s: this.s, off: bd, next: st, dist, after: S[this.stepIdx + 1] || null, remain, eta, arrived: remain < 20 && bd < 30, lost: this.offT > 3, say };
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
