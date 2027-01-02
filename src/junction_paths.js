import {slice,intersections,simultaneous} from './motion_zones.js';
// 无灯路口的冲突单元是「进口车道 → 出口车道」的完整扫掠轨迹。
// 不按世界坐标粗格判冲突：并排的两条 3.25m 车道很容易落入同一 6m 格。
// 这里只在首次遇到一对车流时做几何检查，等待期间复用同一个结果。
export const REAR_CLEARANCE = 2;  // 车尾越过出口后仍需保留的距离，纵向清空与几何包络共用。

// 实际行驶和预约共用同一段航向插值。仅凭折线切向计算的朝向与实际车身并不相同。
export function segmentAngles(pts, i, seg, loop = false) {
  const a = pts[i], b = pts[i + 1];
  // 第 11 轮：航向在折线顶点之间连续过渡（顶点处取前后两段方向的平均，段内线性插值）。
  // 以前整段用同一个方向，12 段的转弯/掉头曲线每过一个顶点车头就跳 8°~15°，看起来一顿一顿的。
  const hs = Math.atan2(b.x - a.x, b.z - a.z);
  let h0 = hs, h1 = hs;
  if (i > 0 || loop) { const p = pts[i > 0 ? i - 1 : pts.length - 2], px = a.x - p.x, pz = a.z - p.z; if (px * px + pz * pz > 0.0025) { let d = Math.atan2(px, pz) - hs; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI; if (Math.abs(d) < 1.2) h0 = hs + d / 2; } }
  if (i < pts.length - 2 || loop) { const q = pts[i + 2] ?? pts[1], qx = q.x - b.x, qz = q.z - b.z; if (qx * qx + qz * qz > 0.0025) { let d = Math.atan2(qx, qz) - hs; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI; if (Math.abs(d) < 1.2) h1 = hs + d / 2; } }
  return { h0, dh: h1 - h0, pitch: Math.atan2((b.y || 0) - (a.y || 0), seg) };
}

// 整类向上取整，重用轨迹缓存。未确定位置、跨线或非常规尺寸保留旧的保守判交。
const BODIES = [null, [5.35, 2], [7.2, 2.3]];
export function sweepClass(a, changing) {
  if (changing || a.latExtra || a.hOff || (a.lanePos != null && a.lanePos !== a.lane) ||
      !(a.len > 0 && a.wid > 0)) return 0;
  for (let i = 1; i < BODIES.length; i++)
    if (a.len <= BODIES[i][0] && a.wid <= BODIES[i][1]) return i;
  return 0;
}

// 将整车四角在整条曲线上的连续轨迹投影到进口横轴。若两个投影区间之间
// 始终还有至少 0.5 m，不论哪辆先起步、快慢或中途停车，两车都不可能相交。
// 这是充分条件而非必要条件；不能证明分离时仍走原有的保守预约。
function lateralSweep(path, axis = path.heading) {
  if (path.bounds) return path.bounds;
  const { pts, body, heading, exitHeading } = path;
  const halfL = BODIES[body][0] / 2, halfW = BODIES[body][1] / 2;
  const corner = Math.hypot(halfL, halfW);
  const fx = Math.sin(axis), fz = Math.cos(axis);
  let lo = Infinity, hi = -Infinity;
  function include(p, h, err = 0, travel = 0) {
    const c = fx * p.z - fz * p.x - travel * Math.sin(h - axis);
    const radius = halfW * Math.abs(Math.cos(h - axis)) + halfL * Math.abs(Math.sin(h - axis)) + err;
    lo = Math.min(lo, c - radius); hi = Math.max(hi, c + radius);
  }
  include(pts[0], heading);
  if (axis !== heading) include(pts[0], heading, 0, -30);
  for (let i = 0; i < pts.length - 1; ++i) {
    const a = pts[i], b = pts[i + 1];
    const { h0, dh } = segmentAngles(pts, i, Math.hypot(b.x - a.x, b.z - a.z));
    // 段内车心、航向均按 t 线性插值；车角投影二阶导数的绝对值不超过
    // corner * dh²。因此与端点连线的最大偏差 ≤ corner * dh²/8，包含段间所有姿态。
    const err = corner * dh * dh / 8;
    include(a, h0, err); include(b, h0 + dh, err);
  }
  const last = pts[pts.length - 1];
  include(last, exitHeading);
  include(last, exitHeading, 0, halfL + REAR_CLEARANCE);
  return (path.bounds = { lo, hi });
}

function separated(a, b) {
  if (!a.body || !b.body || a.from !== b.from || a.dir !== b.dir || a.lane === b.lane ||
      a.to === b.to || a.tt === b.tt || a.tt === 'uturn' || b.tt === 'uturn') return false;
  const x = lateralSweep(a), y = lateralSweep(b);
  return x.hi + .5 <= y.lo || y.hi + .5 <= x.lo;
}

function pointNear(p, a, b, limit2) {
  const x = b.x - a.x, z = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1)));
  const dx = p.x - a.x - t * x, dz = p.z - a.z - t * z;
  return dx * dx + dz * dz <= limit2;
}

function side(a, b, p) { return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x); }

function overlap(a, b) {
  if (a === b || !a.pts || !b.pts) return true;
  if (separated(a, b)) return false;
  const r = a.radius + b.radius, r2 = r * r;
  for (let i = 1; i < a.pts.length; ++i) {
    const p = a.pts[i - 1], q = a.pts[i];
    const x0 = Math.min(p.x, q.x) - r, x1 = Math.max(p.x, q.x) + r;
    const z0 = Math.min(p.z, q.z) - r, z1 = Math.max(p.z, q.z) + r;
    for (let j = 1; j < b.pts.length; ++j) {
      const u = b.pts[j - 1], v = b.pts[j];
      if ((u.x < x0 && v.x < x0) || (u.x > x1 && v.x > x1) ||
          (u.z < z0 && v.z < z0) || (u.z > z1 && v.z > z1)) continue;
      // 包括两线段内部相交（长路口可能在离散采样点之间交叉）和合流、擦边。
      if ((side(p, q, u) * side(p, q, v) < 0 && side(u, v, p) * side(u, v, q) < 0) ||
          pointNear(p, u, v, r2) || pointNear(q, u, v, r2) ||
          pointNear(u, p, q, r2) || pointNear(v, p, q, r2)) return true;
    }
  }
  return false;
}

export function movementConflict(a, b) {
  const prev = a.pairs.get(b);
  if (prev !== undefined) return prev;
  const conflict = overlap(a, b);
  a.pairs.set(b, conflict); b.pairs.set(a, conflict);
  return conflict;
}

// 无灯斜交口：左转驶入直行车来向的反向车道，可能先后横过多条直行道。
// 对每对轨迹只算一次。沿直行进口横轴投影，车道的整段连续扫掠包含转角及出口。
// 左转用整类车外接圆，任意车身朝向（含车尾外摆）都落在圆内。车心在段内线性
// 移动，取所有线段最后一次越过分界的里程而不是首次离开，另留 2m 清空距离。
function clearAfter(straight, turn) {
  if (straight.node == null || !straight.pts || !turn.pts || !BODIES[straight.body] || !BODIES[turn.body] ||
      straight.tt !== 'straight' || turn.tt !== 'left' || straight.from !== turn.to ||
      straight.dir !== -turn.outDir || straight.to === turn.from || straight.to === turn.to ||
      straight.outLane !== straight.lane || straight.node !== turn.node) return Infinity;
  const cache = turn.clearances ??= new WeakMap();
  const known = cache.get(straight);
  if (known !== undefined) return known;
  const { lo, hi } = lateralSweep(straight);
  const [len, wid] = BODIES[turn.body];
  const limit = lo - Math.hypot(len, wid) * .5 - .5;
  const fx = Math.sin(straight.heading), fz = Math.cos(straight.heading);
  const sideOf = p => fx * p.z - fz * p.x;
  const pts = turn.pts, end = sideOf(pts[pts.length - 1]);
  let last = Infinity, prev = sideOf(pts[0]), s = 0;
  // 转出后也要保护到车尾离开；若出口仍可能接近，保留原有整条预约。
  if (prev > hi && end < limit &&
      end - (len * .5 + REAR_CLEARANCE) * Math.sin(turn.exitHeading - straight.heading) < limit) {
    for (let i = 1; i < pts.length; ++i) {
      const p = pts[i-1], q = pts[i], next = sideOf(q);
      const step = Math.hypot(q.x - p.x, q.z - p.z);
      if (prev >= limit && next < limit) last = s + step * (prev - limit) / (prev - next);
      prev = next; s += step;
    }
  }
  const threshold = last + REAR_CLEARANCE;
  cache.set(straight, threshold);
  return threshold;
}

// 用包住车辆任意航向的外接圆扫过整条折线，算出最后一个可能冲突的路段末端。
// 包含进、出口车尾保护。宁可按整段多等，不按时间、期望车速或车流量判定清空。
function lastConflict(first, other) {
  if (first.node==null || first.node!==other.node || !first.pts || !other.pts ||
      !BODIES[first.body] || !BODIES[other.body]) return Infinity;
  const cache=other.remainingConflicts ??= new WeakMap();
  const hit=cache.get(first); if(hit!==undefined) return hit;
  const envelope=p=>{
    if (p.envelope) return p.envelope;
    const a=p.pts[0], b=p.pts.at(-1), span=BODIES[p.body][0]*.5+REAR_CLEARANCE+1;
    const before={x:a.x-span*Math.sin(p.heading),z:a.z-span*Math.cos(p.heading)};
    const beyond={x:b.x+span*Math.sin(p.exitHeading),z:b.z+span*Math.cos(p.exitHeading)};
    return p.envelope=[before,...p.pts,beyond];
  };
  const A=envelope(first), B=envelope(other), lim=(Math.hypot(...BODIES[first.body])+Math.hypot(...BODIES[other.body]))*.5+.8;
  let s=-Math.hypot(B[1].x-B[0].x,B[1].z-B[0].z), last=-Infinity;
  for(let j=1;j<B.length;j++){
    const u=B[j-1], v=B[j]; s+=Math.hypot(v.x-u.x,v.z-u.z);
    for(let i=1;i<A.length;i++){
      const a=A[i-1], b=A[i];
      if ((side(a,b,u)*side(a,b,v)<0&&side(u,v,a)*side(u,v,b)<0) ||
          pointNear(a,u,v,lim*lim)||pointNear(b,u,v,lim*lim)||pointNear(u,a,b,lim*lim)||pointNear(v,a,b,lim*lim)) {
        last=s;break;
      }
    }
  }
  const val=last+.5;cache.set(first,val);return val;
}
function straightStream(p) {
  if (p.stream!==undefined) return p.stream;
  if (p.tt!=='straight'||!p.pts?.length||p.outLane!==p.lane) return p.stream=false;
  const o=p.pts[0],sn=Math.sin(p.heading),cs=Math.cos(p.heading);
  let prev=-.01;
  for(const q of p.pts) {
    const along=(q.x-o.x)*sn+(q.z-o.z)*cs;
    if(along < prev || Math.abs((q.x-o.x)*cs-(q.z-o.z)*sn)>.45) return p.stream=false;
    prev=along;
  }
  return p.stream=Math.cos(p.exitHeading-p.heading)>.997;
}
// 第一项是申请者；只有已进入弯道的占用者才有正里程。里程只属于这次预约，
// 不改共享路径，也不以时间代替实际前进距离。
export function reservationConflict(a, b) {
  const first = a.plan || a, other = b.plan || b;
  // A bus supplies its own swept boxes. Its progress and its slices are both
  // in route metres, not the (possibly shorter) inside connector's arc length.
  // Do not use car-sized stream shortcuts for a long or articulated vehicle.
  if (first.transit || other.transit) {
    const spans = roadZones(first, other);
    if (!spans) return true;
    return spans.length > 0 && !(b.verified && Number.isFinite(b.travel) && b.travel > spans.clearBy);
  }
  // 同一进口分流：先按整段车角投影核对并排起步所需的 0.5 m。
  // 不能证明横向分离时，须等先行车实际驶离入口，不能只看两条中心线。
  if (first.node != null && first.node === other.node && first.from === other.from &&
      first.dir === other.dir && first.lane !== other.lane && first.to !== other.to &&
      first.tt !== other.tt && first.tt !== 'uturn' && other.tt !== 'uturn') {
    if (separated(first, other)) return false;
    if (!b.verified || !Number.isFinite(b.travel) ||
        b.travel <= BODIES[other.body][0] * .5 + REAR_CLEARANCE) return true;
  }
  const zones=first!==other ? roadZones(first,other) : null;
  if(zones ? !zones.length : !movementConflict(first, other))return false;
  if (!a.plan || !b.plan || !(b.travel>0) || !Number.isFinite(b.travel)) return true;
  // 通用清空必须先核对车辆真实入弯轨迹；只有规划路径和假定里程不能早放。
  const legacy=clearAfter(first,other);
  if (!b.verified) return b.travel < legacy;
  // Two long bodies need the tail projection as well as the sampled zones.
  // In particular an unproved final projection cannot be released by time
  // or by clearing an earlier intersection of the centre paths.
  const crossingLeft = first.tt === 'straight' && other.tt === 'left' &&
    first.from === other.to && first.dir === -other.outDir;
  if (crossingLeft && first.body === 2 && other.body === 2 &&
      (!Number.isFinite(legacy) || (zones && legacy >= other.slices.at(-1).lo))) return true;
  if (zones && b.travel > zones.clearBy) return false;
  if (crossingLeft) return b.travel < legacy;
  // 同车道、同出口、近乎笔直的车可前后跟驰。前车必须移动两车半长加缓冲距离，
  // 后车仍受日常跟驰、出口排队、行人及路口内制动管制，不得超车或穿过去。
  if (first.node===other.node && first.from===other.from && first.to===other.to &&
      first.dir===other.dir && first.lane===other.lane && first.outLane===other.outLane &&
      straightStream(first) && straightStream(other) &&
      // At the stop line the follower's centre is still half a body back.
      // Include only that guaranteed distance. IDM retains the dynamic gap.
      b.travel+(a.noseOffset||0) >
        (BODIES[first.body][0]+BODIES[other.body][0])*.5+5) return false;
  if((first.tt==='left'||first.tt==='right') && first.tt===other.tt &&
      first.node===other.node && first.from===other.from && first.dir===other.dir && first.to===other.to &&
      first.lane===other.lane && first.outLane===other.outLane &&
      b.travel>(BODIES[first.body][0]+BODIES[other.body][0])*.5+5){
    // The tail must be clear of the entry even on a very tight curve.
    const spans=roadZones(first,other);
    if(spans && !spans.some(z=>z.lo<=0 && z.end+REAR_CLEARANCE>=b.travel))return false;
  }
  return zones ? true : b.travel < Math.min(clearAfter(first,other), lastConflict(first,other));
}

export function bookedTurnMatches(path, a, startLane) {
  const d = a.decision;
  return a.mode === 'turn' && !a.bike && d && path.pts && a.pts &&
    path.node === a.jn && path.from === a.e.id &&
    path.dir === a.dir && path.lane === startLane && path.tt === d.tt &&
    path.to === d.edge.id && path.outDir === d.dir && path.outLane === a.outLane &&
    !a.lcCarry && !a.latExtraOut && sweepClass(a, false) === path.body &&
    path.pts.length === a.pts.length && path.pts.every((p, i) => {
      const q = a.pts[i]; return p.x === q.x && p.z === q.z && p.y === q.y && p.grade === q.grade;
    });
}

function surfaceRoad(e) {
  return !e.gradeSep && !e.grade && !e.ramp && !e.roundaboutRole &&
    (e.cls === 'arterial' || e.cls === 'secondary' || e.cls === 'branch');
}

// At a flat surface junction, let a car's tail clear its neighbouring stopped
// lane before it starts rotating through a same-road U-turn. Position and headings
// at both road boundaries stay exactly the same. Reservations use this very curve.
export function carTurnCurve(city,node,e,dir,lane,out,outDir,outLane,vehicle) {
  const pts=city.turnCurve(node,e,dir,lane,out,outDir,outLane);
  const nd=city.nodes?.[node];
  if(!(vehicle?.len>=6.5) || vehicle.bike || e!==out || dir===outDir || !nd || nd.signal || nd.edges?.length<3 || !surfaceRoad(e) || nd.grade ||
     !pts?.length || !pts.every(p=>p.y===0&&p.grade===0)) return pts;
  const reach=Math.min(3.2,city.nodeRadius(nd)*.3);
  if(!(reach>1.5)) return pts;
  const dx=e.dir.x*dir*reach, dz=e.dir.z*dir*reach;
  return [pts[0],...pts.map(p=>({...p,x:p.x+dx,z:p.z+dz})),pts.at(-1)];
}
export function reservePath(city, node, a, outLane, changing, body = sweepClass(a, changing), controlledLane = false) {
  const d = a.decision;
  const pts = carTurnCurve(city,node, a.e, a.dir, a.lane, d.edge, d.dir, outLane,a);
  // 机动车最宽 2.30m；直行每侧预留 0.25m，转弯另计车头外摆。
  // 正在跨线的进口要包含交界处的另一条车道，不能当成已完全并入。
  const radius = 1.4 + (d.tt === 'straight' ? 0 : 0.85) + (changing ? a.e.laneWidth : 0);
  const path = {
    pts: pts?.length > 1 && pts.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.z)) ? pts : null,
    radius, pairs: new WeakMap(),
  };
  if (body && a.e.dir && d.edge.dir) {
    path.body = body; path.from = a.e.id; path.dir = a.dir; path.lane = a.lane;
    path.tt = d.tt; path.to = d.edge.id;
    const n = city.nodes?.[node];
    // 只给已知尺寸、平面普通道路、已核实实际出口道且出口足够长的轨迹开启分段释放。
    if (!changing && BODIES[body] && (d.tt === 'left' || d.tt === 'straight' || d.tt === 'right' || d.tt === 'uturn') &&
        n && !n.grade && !n.roundaboutId &&
        surfaceRoad(a.e) && surfaceRoad(d.edge) && (controlledLane || (!a.e.busLane && !d.edge.busLane)) &&
        city.usableLength?.(d.edge) >= BODIES[body][0] * .5 + REAR_CLEARANCE &&
        path.pts?.every(p => p.grade === 0 && p.y === 0)) {
      path.node = node; path.outDir = d.dir; path.outLane = outLane;
    }
    path.heading = Math.atan2(a.e.dir.x * a.dir, a.e.dir.z * a.dir);
    path.exitHeading = Math.atan2(d.edge.dir.x * d.dir, d.edge.dir.z * d.dir);
  }
  return path;
}

// 绿灯同出口的对向分流：公交在内侧左转、对面小车在最外侧右转。
// 用出口横轴投影，二者必须全程分离。不能以“同一出口有多条车道”直接放行。
function busOuterEdge(jc, L, theta, len, wid) {
  const pts = jc.pts, cum = jc.cum, ratio = jc.len / (L.sExit - L.s);
  if (!(ratio >= .7 && ratio <= 1.25) || !pts || !cum) return Infinity;
  const fx = Math.sin(theta), fz = Math.cos(theta);
  const lateral = p => fx * p.z - fz * p.x;
  let hi = -Infinity;
  // 实际驾驶朝向取车后 0.5 车长、前 0.2 车长的连线，而非车心切线。
  // 取覆盖此弦的全部折线段方向上界；超出出口后沿出口平行延伸。
  for (let i = 1; i < pts.length; ++i) {
    let across = 0;
    const back = cum[i-1] - ratio * len * .5, front = cum[i] + ratio * len * .2;
    if (back <= 0) across = 1;
    for (let k = 1; k < pts.length && across < 1; ++k) {
      if (cum[k] < back || cum[k-1] > front) continue;
      const u = pts[k-1], v = pts[k], m = cum[k] - cum[k-1];
      if (m < .05 || (v.x - u.x) * fx + (v.z - u.z) * fz <= 0) across = 1;
      else across = Math.max(across, Math.abs(lateral(v) - lateral(u)) / m);
    }
    const edge = Math.max(lateral(pts[i-1]), lateral(pts[i])) + (wid + len * across) / 2;
    hi = Math.max(hi, edge);
  }
  return hi;
}

export function independentRightTurn(city, b, L, r, outLane) {
  const jc = b._jc, d = r?.decision;
  if (L.tt !== 'left' || !jc || jc.L !== L || !d || d.node !== L.node || d.tt !== 'right' ||
      d.edge?.id !== L.edgeOut || d.dir !== L.dirOut || r.e?.id === L.edge ||
      (r.mode !== 'lane' && r.mode !== 'turn') || r.lc || r.bike || !sweepClass(r, false) ||
      r.lane !== r.e?.lanes - 1 || d.edge.lanes < 3 || outLane !== d.edge.lanes - 1 ||
      b.artic || !(b.len > 0 && b.len <= 12.2 && b.wid > 0 && b.wid <= 2.6) ||
      b._roadSeam || b._yawOff || b._latV || b.laneOffset !== jc.offStart || b.laneStep !== jc.offStart ||
      jc.offStart !== L.offIn || jc.offEnd !== L.offOut || jc.offEnd < jc.offStart || jc.offEnd - jc.offStart > 3.6) return false;
  const entering = city.edges[L.edge];
  if (!entering || !r.e.dir || !entering.dir || !d.edge.dir ||
      (r.e.dir.x * entering.dir.x + r.e.dir.z * entering.dir.z) * L.dirIn * r.dir > -.7) return false;
  const theta = Math.atan2(d.edge.dir.x * d.dir, d.edge.dir.z * d.dir);
  // 缓存只跟这辆车目前的公交转弯曲线走，不跨下一次并线/改道。按最长货车验证对向车。
  if (!jc.splitRights) jc.splitRights = new Map();
  if (!jc.splitRights.has(r.e.id)) {
    const path = reservePath(city, L.node, r, outLane, false, 2);
    const hi = busOuterEdge(jc, L, theta, b.len, b.wid);
    const lo = path.pts ? lateralSweep(path, theta).lo : -Infinity;
    // 额外保留 1.5 m，以覆盖公交横向控制、入弯与出弯航向过渡。
    jc.splitRights.set(r.e.id, hi + 1.5 <= lo);
  }
  return jc.splitRights.get(r.e.id);
}

// Extra certificate for the broad signal approach scans. A capsule around each
// centreline encloses the complete vehicle for any heading (including tail swing).
// Include the whole queried approach and departure, not only the curve between kerbs.
export function signalSeparated(a, b) {
  if (a===b || !a || !b || a.node==null || b.node!==a.node) return false;
  const cache=a.signalPairs ??= new WeakMap(), saved=cache.get(b);
  if (saved!==undefined) return saved;
  function extent(p) {
    if (p.signalExtent) return p.signalExtent;
    const u=p.pts[0], v=p.pts.at(-1);
    return p.signalExtent=[{x:u.x-160*Math.sin(p.heading),z:u.z-160*Math.cos(p.heading)},
      ...p.pts,{x:v.x+160*Math.sin(p.exitHeading),z:v.z+160*Math.cos(p.exitHeading)}];
  }
  const A=extent(a), B=extent(b);
  const rr=(Math.hypot(...BODIES[a.body])+Math.hypot(...BODIES[b.body]))*.5+.8, lim=rr*rr;
  let free=true;
  outer: for (let i=1;i<A.length;i++) for (let j=1;j<B.length;j++) {
    const u=A[i-1],v=A[i],p=B[j-1],q=B[j];
    if (side(u,v,p)*side(u,v,q)<0 && side(p,q,u)*side(p,q,v)<0 ||
      pointNear(p,u,v,lim)||pointNear(q,u,v,lim)||pointNear(u,p,q,lim)||pointNear(v,p,q,lim)) { free=false;break outer; }
  }
  cache.set(b,free); (b.signalPairs ??= new WeakMap()).set(a,free);
  return free;
}

// Cache per immutable lane connection and body class, never per vehicle.
// Arc zero is where the centre enters the connector (not the front bumper).
export function roadSweep(plan) {
  if(plan.slices)return plan.slices;
  const [len,wid]=BODIES[plan.body],pts=plan.pts,boxes=[];
  let s=0;
  const extend=(p,h,d)=>({x:p.x+Math.sin(h)*d,z:p.z+Math.cos(h)*d,h});
  const reach=len*.5+REAR_CLEARANCE+1;
  const start=extend(pts[0],plan.heading,0);
  boxes.push(slice(extend(start,start.h,-reach),start,len,wid,-reach,0,.25));
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],d=Math.hypot(a.x-b.x,a.z-b.z);
    const {h0,dh}=segmentAngles(pts,i-1,d);
    const n=Math.max(1,Math.ceil(d/1.25));
    let p={x:a.x,z:a.z,h:h0};
    for(let j=1;j<=n;j++){
      const f=j/n,q={x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f,h:h0+f*dh};
      boxes.push(slice(p,q,len,wid,s+d*(j-1)/n,s+d*f,.25));p=q;
    }
    s+=d;
  }
  const end=extend(pts.at(-1),plan.exitHeading,0);
  boxes.push(slice(end,extend(end,end.h,reach),len,wid,s,s+reach,.25));
  return plan.slices=boxes;
}
export function roadZones(p,q){
  if (p?.node == null || p.node !== q?.node ||
      !(p.transit ? p.slices?.length : p.pts && p.body) ||
      !(q.transit ? q.slices?.length : q.pts && q.body)) return null;
  const cache=p.zones??=new WeakMap();
  let zones=cache.get(q);
  if(!zones){
    zones=intersections(roadSweep(p),roadSweep(q));
    zones.clearBy=-Infinity;
    for(const z of zones)zones.clearBy=Math.max(zones.clearBy,z.end+REAR_CLEARANCE);
    cache.set(q,zones);
  }
  return zones;
}
// A prediction is only used for approach control, never to clear a blocked
// crossing. Require room to brake again if the earlier actor stops.
export function separateArrival(p,q,s,v,t,w) {
  const zones=roadZones(p,q);
  if(!zones)return false;
  for(const z of zones){
    if(z.end+REAR_CLEARANCE<t)continue;
    if(z.lo-s<v*v/4+v*.8+2 || simultaneous(z,s,v,t,w,1.6,2.6,2.6))return false;
  }
  return true;
}
