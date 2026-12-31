// Shared road/vehicle height helpers. grade is a layer identifier, NEVER a slope.
import { insideOtherDeck, RAIL_PAD } from './deck_overlap.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function edgeSample(city, e, t) {
  t = clamp(t, 0, 1);
  if (city.sampleEdge) return city.sampleEdge(e, t);
  const a = city.nodes[e.a], b = city.nodes[e.b];
  const y0 = e.y0 ?? a.y ?? 0, y1 = e.y1 ?? b.y ?? 0;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: y0 + (y1 - y0) * t,
    h: Math.atan2(e.dir.x, e.dir.z), pitch: Math.atan2(y1 - y0, e.length), grade: e.grade ?? 0 };
}
export function canDrive(city, e, dir) {
  return !!e && !e.removed && (city.canTraverse ? city.canTraverse(e, dir) : !e.oneway || e.oneway === dir);
}
export function outgoingLegs(city, node) {
  const n = typeof node === 'number' ? city.nodes[node] : node;
  const es = city.outgoing ? city.outgoing(n) : n.edges.map(id => city.edges[id]);
  return es.map(e => ({ edge: e.id, dirSign: e.a === n.id ? 1 : -1 }))
    .filter(l => canDrive(city, city.edges[l.edge], l.dirSign));
}
export function bodyHeight(o) {
  return o.height ?? (o.kind === 'building' ? 100 : o.kind === 'bus' || o.kind === 'truck' ? 3.5 : o.kind === 'ped' || o.ped || o.kind === 'bike' ? 1.8 : 1.6);
}
export function heightOverlap(a, b, pad = 0.15) {
  const ay = a.y ?? 0, by = b.y ?? 0;
  // At equal base elevations the positive clearance pad alone overlaps.
  // Pitch can only increase either interval. For invalid dimensions, zero
  // padding or different decks keep the original full projection below.
  if (ay === by && pad > 0 && Number.isFinite(ay) &&
      (a.height ?? 0) >= 0 && (b.height ?? 0) >= 0) return true;
  const ah = bodyHeight(a) + Math.abs(Math.sin(a.pitch || 0)) * (a.len || a.length || 0) / 2;
  const bh = bodyHeight(b) + Math.abs(Math.sin(b.pitch || 0)) * (b.len || b.length || 0) / 2;
  return ay < by + bh + pad && by < ay + ah + pad;
}
/** Heading-relative pitch; a wrong-way car still receives gravity in its own frame. */
export function lanePitch(city, lane, heading) {
  const e = city.edges[lane.edge];
  const h = lane.surfaceHeading ?? Math.atan2(e.dir.x, e.dir.z) + (lane.dirSign < 0 ? Math.PI : 0);
  return (lane.pitch || 0) * Math.cos(heading - h);
}
/** Resolve only the current directed lane and its legal next lanes/turn curves.
 * Road-area scoring alone sticks to an old polygon across tiny ramp joints.
 * A local centerline projection follows those joints without exposing other layers.
 */
function connectedLane(city, body, fallback) {
  const hint = body.edgeHint, id = typeof hint === 'number' ? hint : hint?.edge;
  const incoming = city.edges[id];
  if (!incoming) return fallback;
  const inDir = typeof hint === 'object' ? hint.dirSign : fallback.edge === id ? fallback.dirSign : incoming.oneway || 1;
  if (!canDrive(city, incoming, inDir)) return fallback;
  const node = inDir > 0 ? incoming.b : incoming.a, n = city.nodes[node];
  const nearEnd = Math.hypot(body.x - n.x, body.z - n.z) <= city.nodeRadius(n) + city.edgeHalfWidth(incoming) + 10;
  if (!nearEnd || !(incoming.gradeSep || incoming.closed || n.edges.some(id => city.edges[id].gradeSep))) return fallback;
  let best = null, score = Infinity;
  const project = (a,b,e,dir,lane,s0,s1,turn = false) => {
    const dx=b.x-a.x,dz=b.z-a.z,L2=dx*dx+dz*dz;
    if (L2<1e-8) return;
    const t=clamp(((body.x-a.x)*dx+(body.z-a.z)*dz)/L2,0,1);
    const x=a.x+dx*t,z=a.z+dz*t,y=(a.y||0)+((b.y||0)-(a.y||0))*t;
    const dist=Math.hypot(body.x-x,body.z-z), h=Math.atan2(dx,dz), alignment=Math.cos(body.h-h);
    if (Math.abs(y-(body.y||0))>1.1 || alignment<0.4 || dist>e.laneWidth*.8) return;
    const value=dist + (1-alignment)*.25;
    if (value>=score) return;
    score=value;
    best={...fallback,edge:e.id,dirSign:dir,laneIdx:lane,s:s0+(s1-s0)*t,y,
      pitch:turn?Math.atan2((b.y||0)-(a.y||0),Math.sqrt(L2)):(a.pitch||0),grade:e.grade||0,
      surfaceHeading:h,lateral:(body.x-x)*-Math.cos(h)+(body.z-z)*Math.sin(h),dist,onRoad:true,inJunction:turn?node:null};
  };
  for(let lane=0;lane<incoming.lanes;lane++) project(city.laneCenter(incoming,inDir,lane,0),city.laneCenter(incoming,inDir,lane,city.usableLength(incoming)),incoming,inDir,lane,0,city.usableLength(incoming));
  if (nearEnd) for(const leg of outgoingLegs(city,node)) {
    const e=city.edges[leg.edge],dir=leg.dirSign;
    if(e.id===incoming.id&&incoming.closed || city.canTurn&&!city.canTurn(node,incoming,e)) continue;
    for(let lane=0;lane<e.lanes;lane++) {
      project(city.laneCenter(e,dir,lane,0),city.laneCenter(e,dir,lane,city.usableLength(e)),e,dir,lane,0,city.usableLength(e));
      for(let il=0;il<incoming.lanes;il++) {
        const pts=city.turnCurve(node,incoming,inDir,il,e,dir,lane);
        for(let k=1;k<pts.length;k++) project(pts[k-1],pts[k],incoming,inDir,il,city.usableLength(incoming),city.usableLength(incoming),true);
      }
    }
  }
  return best || fallback;
}
/** No lateral snapping. nearestLane's y + edge hint selects only the connected surface. */
export function followRoad(city, body) {
  const nearest = city.nearestLane(body.x, body.z, body.y ?? 0, body.edgeHint ?? null);
  let lane = nearest && connectedLane(city, body, nearest);
  if (!lane) return null;
  let onSurface = lane.onRoad || lane.inJunction != null;
  // 第 8 轮：匝道渐变段与主线共用桥面。车沿主线经过匝道口时 edgeHint 会粘在匝道边上，
  // 匝道一分出去就被判成“驶出桥面”→ 被拉回并减速到 20%（玩家感觉撞了空气墙、上不去/下不来）。
  // 提示边不在脚下时，不带提示再找一次同一标高的路面。
  if (!(onSurface && Math.abs((lane.y || 0) - (body.y || 0)) <= 1.1) && body.edgeHint != null) {
    const alt = city.nearestLane(body.x, body.z, body.y ?? 0);
    if (alt && (alt.onRoad || alt.inJunction != null) && Math.abs((alt.y || 0) - (body.y || 0)) <= 1.1) { lane = alt; onSurface = true; }
  }
  const e = city.edges[lane.edge];
  // Reject any distant deck even if its projected asphalt contains this point.
  if (onSurface && Math.abs((lane.y || 0) - (body.y || 0)) <= 1.1) {
    body.y = lane.y ?? 0;
    body.pitch = lanePitch(city, lane, body.h);
    body.grade = lane.grade ?? e.grade ?? 0;
    body.edgeHint = { edge: lane.edge, dirSign: lane.dirSign };
    body._roadPose = { x: body.x, y: body.y, z: body.z, h: body.h };
    body._roadLane = lane;
  } else if (Math.abs(body.y || 0) > 1.1 && body._roadPose) {
    // There is no free-fall simulation: guard an off-deck step rather than
    // silently snapping to the road under it or allowing a hovering vehicle.
    // 修复轮 3（S26，评估结论）：高架 / 匝道边缘按“护栏”处理——不做自由落体，车被挡回桥面并掉速；
    // 这里打上标记，由各模式给出撞护栏的视听反馈（以前是看不见的空气墙）。
    Object.assign(body, body._roadPose);
    if (typeof body.speed === 'number') body.speed *= 0.2;
    body.lateralVel = 0; body.yawRate = 0;
    body.railHit = true;
    return body._roadLane || lane;
  } else body.pitch = 0;
  return lane;
}
/** YXZ rigid-body transform (+z forward, positive pitch = uphill). */
export function vehiclePoint(v, x, y, z) {
  const p = v.pitch || 0, cp = Math.cos(p), sp = Math.sin(p), s = Math.sin(v.h), c = Math.cos(v.h);
  const f = z * cp - y * sp;
  return { x: v.x + s * f + c * x, y: (v.y || 0) + y * cp + z * sp, z: v.z + c * f - s * x };
}
// Static six-metre rail segment geometry, including the deck merge gap.
// Cached per immutable city road graph and exact segment start; only the
// original position/radius/height selection remains live. Return fresh boxes
// to callers (collision references are never shared across calls).
const railCache = new WeakMap();
function railSegment(city, e, s, cache) {
  let segments = cache.get(e);
  if (!segments) {
    if (cache.size >= 96) cache.delete(cache.keys().next().value);
    cache.set(e, segments = new Map());
  }
  if (segments.has(s)) return segments.get(s);
  const result = [];
  const startGap = city.nodes[e.a].edges.length > 2 ? 16 : 0, endGap = city.nodes[e.b].edges.length > 2 ? 16 : 0;
  const s0 = Math.max(s, startGap), s1 = Math.min(s + 6, e.length - endGap);
  if (s1 > s0) {
    const len = s1 - s0, p = edgeSample(city, e, (s0 + len / 2) / e.length);
    const hw = city.edgeHalfWidth(e), sides = e.bridge && !e.gradeSep ? [-hw - 3, hw + 3] : [-hw - 0.45, hw + 0.45];
    if (!e.oneway && e.median > 0) sides.push(0);
    if (!(p.y < 0.9 && e.ramp)) for (const lat of sides) {
      const bx = p.x - e.dir.z * lat, bz = p.z + e.dir.x * lat;
      if (insideOtherDeck(city, e, bx, bz, p.y, RAIL_PAD)) continue;
      result.push({ x: bx, z: bz, y: p.y + 0.12, height: 1.1, pitch: p.pitch, h: p.h,
        len: len + 0.1, wid: lat === 0 ? 0.6 : 0.4, mass: 1e9, static: true, kind: 'rail', edge: e.id });
    }
    // Keep the original floating-point height (do not reverse the +0.12).
    result.surfaceY = p.y;
  }
  if (segments.size >= 192) segments.delete(segments.keys().next().value);
  segments.set(s, result);
  return result;
}
/** Local analytic rail segments: independent of streamed renderer/chunk lifetime. */
export function roadBarriers(city, x, z, radius = 20, y = 0) {
  const result = [], edges = city.edgesNear ? city.edgesNear(x, z, radius + 30) : city.edges;
  let cache = railCache.get(city);
  if (!cache) railCache.set(city, cache = new Map());
  for (const e of edges) {
    if (!(e.gradeSep || e.elevated || e.ramp || e.bridge)) continue;
    const a = city.nodes[e.a], along = (x - a.x) * e.dir.x + (z - a.z) * e.dir.z;
    if (along < -radius || along > e.length + radius) continue;
    for (let s = Math.max(0, Math.floor((along - radius) / 6) * 6); s < Math.min(e.length, along + radius); s += 6) {
      const segment = railSegment(city, e, s, cache);
      if (Math.abs(segment.surfaceY - y) > 4) continue;
      for (const rail of segment) result.push({ ...rail });
    }
  }
  if (Math.abs(y) < 2) for (const r of city.roundabouts || []) {
    if (Math.hypot(x - r.x, z - r.z) > r.radius + radius + 4) continue;
    // 岛缘与渲染共用环道多边形及缩进量，保持实际车辆碰撞，不允许穿岛抄近路。
    const k = 1 - 7 / r.radius;
    for (let i = 1; i < r.polygon.length; i++) {
      const a = r.polygon[i - 1], b = r.polygon[i], px = r.x + ((a.x + b.x) / 2 - r.x) * k, pz = r.z + ((a.z + b.z) / 2 - r.z) * k;
      const len = Math.hypot(b.x - a.x, b.z - a.z) * k;
      if (Math.hypot(x - px, z - pz) > radius + len / 2) continue;
      result.push({ x: px, z: pz, y: 0, height: .26, h: Math.atan2(b.x - a.x, b.z - a.z), len: len + .12, wid: .35, mass: 1e9, static: true, kind: 'rail' });
    }
  }
  return result;
}
