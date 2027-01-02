// 多股快速路合流互锁（纯逻辑，不依赖 three.js）。
// 按 (node, 出口边, 出口方向, 实际出口车道) 分组，同一物理步共用一份起始快照与严格全序：
// 已进入连接段的真车先行，其余在 dMin + 3 m 候选窗内按等待加权、主线优先与稳定 id 选唯一先行者，
// 每辆车只跟随全序中位于自己之前的不同进口前车，因此跟车关系严格无环。

import { heightOverlap } from './road_vehicle.js';
import { REAR_CLEARANCE } from './junction_paths.js';

const WINDOW_M = 3;
const MAIN_PRIORITY = 4;     // 主线在窗口内折算的优先等待秒数
const HOLD_SECONDS = 1.5;    // 先行者次序短暂保持上限（秒）
const HYSTERESIS = 1.2;      // 保持期内替换先行者所需的分数差（秒）
const SWEEP_INTERVAL = 30;   // 空闲组合状态清理间隔（秒）

function compareIds(a, b) {
  if (Object.is(a, b)) return 0;
  if (typeof a === typeof b && (typeof a === 'number' || typeof a === 'string')) return a < b ? -1 : 1;
  const sa = `${typeof a}:${String(a)}`, sb = `${typeof b}:${String(b)}`;
  return sa < sb ? -1 : 1;
}

const owners = new WeakMap(); // Traffic 实例 -> { snaps, groups, frame, time, stepDt, lastTime, lastSweep, scratch }

function ownerState(t) {
  let s = owners.get(t);
  if (!s) {
    s = { snaps: new Map(), groups: new Map(), down: new Map(), frame: undefined, time: -1, stepDt: 0, lastTime: undefined, lastSweep: 0, scratch: [], downScratch: [] };
    owners.set(t, s);
  }
  return s;
}

function entryOf(t, r, o, tgt, outLane) {
  if (r.mode === 'turn') {
    const lane = r.outLane ?? t._outLane(r, r.decision);
    if (lane !== outLane) return null;
    return { r, o, dO: -(r.ts || 0), ts: r.ts || 0, cumEnd: r.cum ? r.cum[r.cum.length - 1] : 0, v: r.v || 0, len: r.len || 4.7,
      curLane: Math.round(r.lanePos ?? r.lane ?? 0), confirmed: true, inside: true, score: 0 };
  }
  const confirmed = !!r.decision;
  const lane = confirmed ? t._outLane(r, r.decision)
    : (r.e.ramp && !tgt.ramp ? tgt.lanes - 1 : Math.min(Math.round(r.lanePos ?? r.lane ?? 0), tgt.lanes - 1));
  if (lane !== outLane) return null;
  return {
    r, o, dO: t.city.usableLength(r.e) - r.s - r.len * 0.5 - 0.3, ts: 0, cumEnd: 0, v: r.v || 0, len: r.len || 4.7,
    curLane: Math.round(r.lanePos ?? r.lane ?? 0), confirmed, inside: false, score: 0,
  };
}

// 进口道入口线到目标出口道起点的转弯曲线长度：纯静态几何，按城市与转向参数缓存一次。
const curveCaches = new WeakMap();
function mergeCurveLen(city, node, e, dir, lane, tgt, outDir, outLane) {
  let cache = curveCaches.get(city);
  if (!cache) curveCaches.set(city, cache = new Map());
  const key = `${node}:${e.id}:${dir}:${lane}:${tgt.id}:${outDir}:${outLane}`;
  if (cache.has(key)) return cache.get(key);
  let L = 0;
  try {
    const pts = city.turnCurve(node, e, dir, lane, tgt, outDir, outLane);
    for (let i = 1; pts && i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  } catch { L = 0; }
  if (!(L > 0) || !Number.isFinite(L)) L = 20;
  cache.set(key, L);
  return L;
}

function buildSnapshot(t, selfCar, node, tgt, outDir, outLane, gState, st, now) {
  const raw = t.hash.query(t.city.nodes[node].x, t.city.nodes[node].z, 95, st.scratch);
  const inside = [], confirmed = [], unconfirmed = [];
  let selfSeen = false;

  for (let i = 0; i < raw.length; i++) {
    const o = raw[i], r = o.ref;
    if (!r || r.dead || !r.e || r.bike) continue;
    if (r.mode === 'turn') {
      if (r.jn !== node || !r.decision || r.decision.edge?.id !== tgt.id || r.decision.dir !== outDir) continue;
    } else if (r.mode === 'lane') {
      if (t.endNode(r.e, r.dir) !== node) continue;
      if (r.decision && (r.decision.edge?.id !== tgt.id || r.decision.dir !== outDir)) continue;
    } else continue;
    const e = entryOf(t, r, o, tgt, outLane);
    if (!e) continue;
    if (r === selfCar) selfSeen = true;
    if (e.inside) inside.push(e);
    else if (e.confirmed) confirmed.push(e);
    else unconfirmed.push(e);
  }
  // 距节点中心略超查询半径但仍在控制线前申请的车也补入组内，保证自身索引稳定。
  if (!selfSeen && selfCar && selfCar.mode === 'lane' && selfCar.e && t.endNode(selfCar.e, selfCar.dir) === node) {
    const e = entryOf(t, selfCar, selfCar, tgt, outLane);
    if (e && e.confirmed) confirmed.push(e);
  }

  // 组内持续存在时间作为等待年龄；离开、换道、改路线、回收后随本次快照重建自动清除。
  const ages = new Map();
  for (const e of confirmed) {
    const age = (gState.ages.get(e.r) || 0) + st.stepDt;
    ages.set(e.r, age);
    e.score = Math.max(e.r.waitT || 0, age) + (e.r.e.ramp ? 0 : MAIN_PRIORITY);
  }
  gState.ages = ages;
  gState.lastAt = now;

  inside.sort((x, y) => (y.ts - x.ts) || compareIds(x.r.id, y.r.id));
  unconfirmed.sort((x, y) => (x.dO - y.dO) || compareIds(x.r.id, y.r.id));

  // 只让各进口车道头车进入 dMin + 3 m 候选窗；同车道非头车排在窗外，由真实跟驰衔接。
  const headByLane = new Map();
  for (const e of confirmed) {
    const lk = `${e.r.e.id}:${e.r.dir}:${e.curLane}`;
    const old = headByLane.get(lk);
    if (!old || e.dO < old.dO || (e.dO === old.dO && compareIds(e.r.id, old.r.id) < 0)) headByLane.set(lk, e);
  }
  const heads = [...headByLane.values()];
  let dMin = Infinity;
  for (const e of heads) if (e.dO < dMin) dMin = e.dO;

  const winSet = new Set(), windowAll = [];
  if (heads.length) {
    for (const e of heads) if (e.dO <= dMin + WINDOW_M) { winSet.add(e); windowAll.push(e); }
  }
  windowAll.sort((x, y) => (y.score - x.score) || compareIds(x.r.id, y.r.id));

  let winner = windowAll[0] || null;
  const prevWinnerRef = gState.winnerRef;
  if (winner) {
    if (prevWinnerRef && now < gState.winnerUntil) {
      const inc = windowAll.find(e => e.r === prevWinnerRef);
      if (inc && inc !== winner && winner.score - inc.score < HYSTERESIS) winner = inc;
    }
    if (gState.winnerRef !== winner.r) gState.winnerUntil = now + HOLD_SECONDS;
    gState.winnerRef = winner.r;
  } else {
    gState.winnerRef = null;
    gState.winnerUntil = 0;
  }

  const windowOrdered = [];
  if (winner) windowOrdered.push(winner);
  const restWindow = winner ? windowAll.filter(e => e !== winner) : [];
  restWindow.sort((x, y) => (x.dO - y.dO) || compareIds(x.r.id, y.r.id));
  windowOrdered.push(...restWindow);

  const outsideOrdered = confirmed.filter(e => !winSet.has(e));
  outsideOrdered.sort((x, y) => (x.dO - y.dO) || compareIds(x.r.id, y.r.id));

  const queue = [...inside, ...unconfirmed, ...windowOrdered, ...outsideOrdered];
  const index = new Map();
  for (let i = 0; i < queue.length; i++) index.set(queue[i].r, i);
  return { queue, index };
}

export function motorwayMergeLead(t, a, node, distLine) {
  const d = a.decision;
  if (!d || node == null || !a.e) return null;
  const tgt = d.edge;
  if (!tgt || !t.city.nodes[node]) return null;
  const ol = t._outLane(a, d);
  const outLane = Number.isFinite(ol) ? ol : Math.min(a.lane, tgt.lanes - 1);
  const key = `${node}:${tgt.id}:${d.dir}:${outLane}`;
  const st = ownerState(t), now = t.time;

  // 每个物理步只推进一次步长缓存，确保同组所有车辆在同一步看到同一份起始快照与等待年龄。
  if (st.frame !== t._frame || st.time !== now) {
    st.stepDt = st.lastTime === undefined ? 0 : Math.max(0, Math.min(0.5, now - st.lastTime));
    st.lastTime = now;
    st.snaps.clear();
    st.down.clear();
    st.frame = t._frame;
    st.time = now;
  }
  if (now - st.lastSweep > SWEEP_INTERVAL) {
    st.lastSweep = now;
    for (const [k, g] of st.groups) if (now - (g.lastAt ?? now) > SWEEP_INTERVAL * 2) st.groups.delete(k);
  }

  const downKey = `${tgt.id}:${d.dir}:${outLane}`;
  let slowNear = st.down.get(downKey);
  if (!slowNear) {
    slowNear = exitSlowCandidates(t, tgt, d.dir, outLane, st.downScratch);
    st.down.set(downKey, slowNear);
  }
  if (downstreamBlocked(a, tgt, d.dir, outLane, slowNear)) return downstreamHoldLead(t, a, distLine);

  let snap = st.snaps.get(key);
  if (!snap) {
    let g = st.groups.get(key);
    if (!g) st.groups.set(key, g = { ages: new Map(), winnerRef: null, winnerUntil: 0, lastAt: now });
    st.snaps.set(key, snap = buildSnapshot(t, a, node, tgt, d.dir, outLane, g, st, now));
  }

  const q = snap.queue;
  const idx = snap.index.get(a);
  if (idx === undefined) {
    // 极端情况下 a 在快照生成后才进入该组：找它前面最近的异进口前车，仍不形成环。
    for (let j = q.length - 1; j >= 0; j--) {
      const p = q[j];
      if (!p || p.r === a || p.r.e === a.e || !heightOverlap(a, p.o)) continue;
      return laneYieldLead(t, a, p, distLine, node, outLane);
    }
    return null;
  }
  for (let j = idx - 1; j >= 0; j--) {
    const p = q[j];
    if (!p || p.r === a || p.r.e === a.e || !heightOverlap(a, p.o)) continue;
    return laneYieldLead(t, a, p, distLine, node, outLane);
  }
  return null;
}

// 与 traffic.js 的 idm() 同式分解，用于把期望的平滑合流加速度换算回等效虚拟 gap。
function idmParts(v, v0, P, dv) {
  const Teff = P.T * (0.5 + 0.5 * Math.min(1, v / 9));
  const s0v = P.s0 * (P.smoothGap ? .86 + .14 * Math.min(1, v / 3) : v < 1 ? .7 : 1);
  const ss = s0v + Math.max(0, v * Teff + (v * dv) / (2 * Math.sqrt(P.a * P.b)));
  const free = 1 - Math.pow(v / Math.max(0.1, v0), 4);
  const aEff = P.a * (1 + 0.6 * Math.max(0, 1 - v / 8));
  return { ss, free, aEff };
}

function laneYieldLead(t, a, p, distLine, node, outLane) {
  const city = t.city, d = a.decision, tgt = d.edge, outDir = d.dir;
  const La = mergeCurveLen(city, node, a.e, a.dir, a.lane, tgt, outDir, outLane);
  const Lp = p.inside && p.cumEnd > 0 ? p.cumEnd
    : mergeCurveLen(city, node, p.r.e, p.r.dir, p.r.lane, tgt, outDir, outLane);
  // 统一折算到出口起点 s=0 的路径坐标：本车鼻尖与目标前车车尾的真实沿路径保险杠间距。
  const sExitANose = -distLine - La;
  const sExitPRear = p.inside ? (p.ts - p.len * 0.5 - Lp) : (-p.dO - Lp - p.len);
  const gapStream = sExitPRear - sExitANose;

  const P = a.P || { a: 1.6, b: 2, T: 1.7, s0: 2 };
  const v = Math.max(0, a.v || 0), pv = p.v || 0, dv = v - pv;
  const v0 = Math.min(a.e.speedLimit / 3.6 || 20, (t._v0 ? t._v0(a, a.e) : 12) * (a._attention || 1) * (a._experiment?.pace ?? 1));

  // 平滑跟随速度 + 运动学非碰撞限速合成目标加速度，避免跨车道未汇合时把横向错位当保险杠重叠急刹。
  const vTarget = Math.max(0, pv + (gapStream - 4.0) * 0.45);
  const gFloor = 1.2 + v * 0.3;
  const target = Math.max(-7.5, Math.min((vTarget - v) * 1.6, (pv * pv - v * v) / (2 * Math.max(gFloor, gapStream)), 2.2));

  const parts = idmParts(v, v0, P, dv);
  const rhs = parts.free - target / parts.aEff;
  const gap = rhs <= 1e-6 ? Infinity : Math.max(0.3, parts.ss / Math.sqrt(rhs));
  return { gap, v: pv };
}

// 出口起点附近的慢速/静止候选车（与层高无关的几何索引每步每组只做一次 hash 查询）。
function exitSlowCandidates(t, tgt, dir, lane, scratch) {
  const p = t.city.laneCenter(tgt, dir, lane, 0);
  const fx = tgt.dir.x * dir, fz = tgt.dir.z * dir;
  const list = t.hash.query(p.x, p.z, 28, scratch, true);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const o = list[i], r = o.ref;
    if (!r || r.bike || o.kind === 'bike' || o.kind === 'ped' || r.ped || (o.speed ?? r.v ?? 0) > 2.0) continue;
    if (r.mode === 'lane') {
      if (r.e !== tgt || r.dir !== dir) continue;
      if (Math.abs((r.lanePos ?? r.lane ?? lane) - lane) > 0.62) continue;
    } else if (r.mode === 'turn') {
      if (r.jn == null || !r.decision || r.decision.edge !== tgt || r.outLane !== lane) continue;
    } else continue;
    const dx = o.x - p.x, dz = o.z - p.z;
    out.push({ o, s: dx * fx + dz * fz, lat: Math.abs(dz * fx - dx * fz), cos: Math.cos(o.h - p.h), sin: Math.abs(Math.sin(o.h - p.h)) });
  }
  return out;
}

function downstreamBlocked(a, tgt, dir, lane, slowNear) {
  if (!slowNear.length) return false;
  const need = (a.len || 4.7) + REAR_CLEARANCE + (a.P?.s0 ?? 2);
  for (let i = 0; i < slowNear.length; i++) {
    const c = slowNear[i], o = c.o;
    if (c.cos < 0.85 || !heightOverlap(a, o)) continue;
    const half = (o.len * c.cos + o.wid * c.sin) * 0.5;
    if (c.s + half <= 0 || c.s - half >= need) continue;
    if (c.lat < (a.wid + o.wid * c.cos + o.len * c.sin) * 0.5 + 0.2) return true;
  }
  return false;
}

// 出口储位不足：给本车一个平滑停在控制线前的虚拟前车（v=0，只允许负向/零加速度），绝不催车挤入。
function downstreamHoldLead(t, a, distLine) {
  const P = a.P || { a: 1.6, b: 2, T: 1.7, s0: 2 };
  const v = Math.max(0, a.v || 0);
  const v0 = Math.min(a.e.speedLimit / 3.6 || 20, (t._v0 ? t._v0(a, a.e) : 12) * (a._attention || 1) * (a._experiment?.pace ?? 1));
  const vAllow = Math.sqrt(2 * 1.5 * Math.max(0, distLine - 0.9));
  const target = Math.max(-6.5, Math.min(0, (vAllow - v) * 1.7));
  const parts = idmParts(v, v0, P, v);
  const rhs = Math.max(1e-4, parts.free - target / parts.aEff);
  return { gap: Math.max(0.3, parts.ss / Math.sqrt(rhs)), v: 0 };
}

export default motorwayMergeLead;
