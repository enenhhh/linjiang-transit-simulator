// 礼让只是一条可选的纵向加速度上限。它既不是车道使用权，也不是障碍物：
// 不改 spatial hash、lead、超车收益、信号或路口预约，不替代并线前的二次安全检查。
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const brakeLimit = a => Math.min(a.P.b * .72, a.type === 'bus' ? 1.05 : 1.4);

// 后车反应、松油门、建立制动力之后，还能在舒适范围内消除速度差吗？
export function canOpenGap(a, g, u) {
  if (!a?.driver || !a.P || a.bike || a.panic > 0) return false;
  if (a.type === 'bus' ? a.state !== 'drive' || a.roadNode != null || a._pass || Math.abs(a._latV) > .1 :
      a.mode !== 'lane' || a.lc) return false;
  const closing = Math.max(0, a.v - u), lag = .65 + Math.max(0, a.acc || 0) / a.P.jDn;
  return g > Math.max(2, a.P.s0) + closing * lag + closing * closing / (2 * brakeLimit(a));
}

// 从打灯车往目标车道后方只探一次。遇见并排车、快车或其他障碍，不越过它要求第二辆车刹车。
function request(t, a, e, h, offset, moving, player = false) {
  if (!e || e.lanes < 2 || e.ramp || e.roundaboutRole || Math.abs(offset) > e.laneWidth * 1.45) return;
  const speed = player ? a.speed : a.v;
  if (speed < .2 || Math.abs(offset) < e.laneWidth * .42) return;
  const u = speed * Math.cos(a.h - h) + (a.lateralVel || 0) * Math.sin(a.h - h), len = a.len || 12, wid = a.wid || 2.55;
  const rear = t.probe(a, a.x, a.z, h, 58, wid, len, offset, true);
  const f = rear.obj?.ref, g = rear.gap;
  if (!canOpenGap(f, g, u) || (f.e?.id ?? f.roadEdge) !== e.id || Math.cos(f.h - h) < .97) return;
  const D = f.driver, P = f.P, v = f.v;
  // 松油留空的早晚、留多少空间因人而异；条件满足后逐渐恢复，不能让一个没关的灯压停整列车。
  const aim = P.s0 + v * P.T * (.54 + .46 * Math.min(1, v / 9)) + 1.6 + D.space - D.lane;
  if (g > aim + 5 + Math.max(0, v - u) * 2.8 || (u - v > 1 && g + (u - v) * 2 > aim)) return;
  const cap = clamp(.65 * (u - v) + .15 * (g - aim), -brakeLimit(f), P.a);
  const old = f._mergeYield, key = player ? 'player' : a.id;
  if (old?.at === t.time && old.gap <= g) return;
  const r = old?.key === key && t.time - old.at <= .22 ? old :
    (f._mergeYield = { key, since:t.time, delay:.22 + .26 * D.pace + .12 * D.take });
  r.at = t.time; r.gap = g; r.moving = moving;
  r.cap = moving || (t.time - r.since >= r.delay && t.time - r.since <= 4.5) ? cap : Infinity;
}

// 必须左转、站后两车道间排长队：并排车仍然先走。只向车尾后方等候区内
// 第一辆能安全停住的慢车请求留位，不能等到整条邻道已经空了才打招呼。
// 这里只限制后车纵向加速；真正横移前仍由 _busLaneMove 独立复核前后净距。
function waitForBus(t, b, e, h, off) {
  if (!e || e.lanes < 2 || e.ramp || e.gradeSep || e.roundaboutRole ||
      off >= -.42 * e.laneWidth || off < -1.25 * e.laneWidth) return;
  const back = b.len * .5 + 9.5;
  const rear = t.probe(b, b.x - Math.sin(h) * back, b.z - Math.cos(h) * back, h, 20, b.wid, 0, off, true);
  const f = rear.obj?.ref, gap = rear.gap + 9.5;
  if (!f || (f.e?.id ?? f.roadEdge) !== e.id || f.v > 4.5 || gap > 20 ||
      Math.cos(f.h - h) < .985 || !canOpenGap(f, gap - 3.7, 0)) return;
  // 相邻公交只在原车道稳定慢行、没有自身转向/并线任务时留位。
  // 回场等空驶车不额外请求公交让行；避免两辆待并车互相压住。
  if (f.type === 'bus' && (b.inService === false || (b._lcWait || 0) < 8 || b.v > .2 ||
      f._turnGapStep != null || f._mergeStep != null || Math.abs(f.laneStep - f.laneOffset) > .06 ||
      f.departT > 0 || f.v > 2.5)) return;
  // 打灯请求、已经答应的排队留位各有计时，取更严格的加速度上限；
  // 不因第三辆车打灯丢掉已等出的空间，也不重置原有留位的时间上限。
  const old = f._turnYield;
  if (old?.at === t.time && old.gap <= gap) return;
  const r = old?.key === b.id && t.time - old.at <= .22 ? old :
    (f._turnYield = { key:b.id, since:t.time, delay:.3, stopped:0 });
  r.at = t.time; r.gap = gap; r.cap = Infinity;
  // 侧方车辆还在排队时，不能把打灯时间误当成可并线时间。等它们驶离
  // 后只保护一次短窗口；即使公交另有障碍，同一辆后车也不能无限等待。
  if (r.clearAt == null) {
    const front = t.probe(b, b.x, b.z, h, 24, b.wid, b.len, off);
    if (front.gap > 6 && t.probe(b, b.x, b.z, h, 24, b.wid, b.len, off, true).obj?.ref === f) r.clearAt = t.time;
    // 两车并排堵死时，停车本身不等于有可用间隙。允许一次有限的等候余量，
    // 只认可真实的同向车辆，不能凭空替行人、其他道路或空驶公交延长。
    else if (b.inService !== false && b.v < .2 && f.v < .2 && front.gap < 0 && front.v < .2 &&
        (front.obj?.ref?.e?.id ?? front.obj?.ref?.roadEdge) === e.id && Math.cos(front.obj.h - h) > .985)
      r.stopped = Math.min(35, r.stopped + Math.min(t._dt || 0, .1));
  }
  if (t.time - r.since < r.delay || t.time - r.since > 75 + r.stopped ||
      (r.clearAt != null && t.time - r.clearAt > 6)) return;
  const pace = clamp((gap - 8.4) * .55, 0, 2.5);
  r.cap = clamp((pace - f.v) * 1.15, -brakeLimit(f), f.P.a);
}

// 玩家每帧是新对象。一次连续打灯只锁定一个相邻车道，避免刚过线就向更远的第三车道发请求。
function playerRequest(t, p) {
  if (!p || p.noHash || p.ped || p.speed < .2 || p !== t.player) { t._plMerge = null; return; }
  const lane = t._playerLane();
  if (!lane || lane.inJunction != null || !lane.rightWay || lane.e.lanes < 2) { t._plMerge = null; return; }
  const {e, dir, laneIdx, lateral} = lane, h = Math.atan2(e.dir.x * dir, e.dir.z * dir);
  const toward = -Math.sin(p.h - h) * p.speed + Math.cos(p.h - h) * (p.lateralVel || 0);
  const moving = Math.abs(toward) > .32 && Math.cos(p.h - h) > .94;
  const signal = p.indicator === 'left' ? -1 : p.indicator === 'right' ? 1 : 0;
  const side = moving ? Math.sign(toward) : signal;
  if (!side || Math.cos(p.h - h) < .94) { t._plMerge = null; return; }
  let m = t._plMerge;
  if (!m || m.e !== e.id || m.side !== side) {
    m = t._plMerge = {e:e.id, side, target:laneIdx + side, since:t.time};
  }
  if (m.target < 0 || m.target >= e.lanes || m.target === laneIdx) return;
  // 路口前单纯转向灯不是并线意图；已实际横移时仍让。长时间忘关的灯不再向后车反复要空当。
  if (!moving && (lane.d < Math.max(30, p.speed * 3) || t.time - m.since > 4.5)) return;
  request(t, p, e, h, (m.target - laneIdx) * e.laneWidth - lateral, moving, true);
}

// 同一快照内完成意图分配，避免快慢帧或公交与社会车更新先后影响让行。
export function prepareMergeCourtesy(t, pl) {
  playerRequest(t, pl);
  for (const a of t.cars) {
    if (!a.lc || a.mode !== 'lane') continue;
    request(t, a, a.e, a.h + (a.hOff || 0), (a.lc.target - a.lanePos) * a.e.laneWidth, a.lc.phase === 'move');
  }
  for (const b of t.buses) {
    if (b.state !== 'drive' || b.roadNode != null) continue;
    // 只收取具体并线计划，不能把进站、出站、路口转向的普通闪灯当成请求。
    if (b._turnGapStep != null && !b._pass) {
      waitForBus(t, b, t.city.edges[b.roadEdge], b.h + (b._yawOff || 0), b._turnGapStep - b.laneOffset);
      continue;
    }
    const m = b._pass;
    const goal = m?.phase === 'signal' ? m.left : m?.phase === 'returnSignal' ? 0 : b._mergeStep ?? b.laneStep;
    if (Math.abs(goal - b.laneOffset) < .5) continue;
    request(t, b, t.city.edges[b.roadEdge], b.h + (b._yawOff || 0), goal - b.laneOffset, Math.abs(b._latV) > .05);
  }
}

export function mergeLimit(a, time) {
  const r = a._mergeYield;
  const c = a._turnYield;
  return Math.min(r?.at === time ? r.cap : Infinity, c?.at === time ? c.cap : Infinity);
}
