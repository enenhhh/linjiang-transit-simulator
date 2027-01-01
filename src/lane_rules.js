// 进口车道功能：实际出口、转向、公交专道路权和路面箭头共用一份数据。
// 纯数据模块，不依赖 three / DOM；渲染和 AI 都可直接调用。

const edgeOf = (city, edge) => typeof edge === 'number' ? city.edges[edge] : edge;
const nodeOf = (city, node) => typeof node === 'number' ? city.nodes[node] : node;
const canDrive = (city, edge, dirSign) => !!edge && !edge.removed &&
  (city.canTraverse ? city.canTraverse(edge, dirSign) : !edge.oneway || edge.oneway === dirSign);

/** BRT 专用道按行驶方向标记；普通公交专用道不依赖 brtDir。 */
export function isBrtLane(edge, dirSign = 1) {
  return !!(edge?.busLane && edge.brt && edge.lanes >= 3 &&
    (!edge.brtDir || (edge.brtDir & (dirSign > 0 ? 1 : 2))));
}

/** null = 无专用限制，'peak' = 仅高峰，'always' = 全天 BRT。 */
export function busLaneRestriction(edge, dirSign = 1) {
  if (!edge?.busLane) return null;
  return isBrtLane(edge, dirSign) ? 'always' : 'peak';
}

/**
 * 社会车辆是否不得进入最外侧车道。
 * options 与 Traffic 现有命名一致：busLanePeak / busOK；公交和获豁免车辆传 busOK:true。
 */
export function isBusLaneRestricted(edge, dirSign = 1, options = {}) {
  if (!edge?.busLane || options.busOK) return false;
  const restriction = busLaneRestriction(edge, dirSign);
  return restriction === 'always' || (restriction === 'peak' && !!options.busLanePeak);
}

/** 当前车辆可使用的最大车道索引（0 为最内侧，lanes-1 为最外侧）。 */
export function maxUsableLane(edge, dirSign = 1, options = {}) {
  const last = Math.max(0, (edge?.lanes || 1) - 1);
  return isBusLaneRestricted(edge, dirSign, options) ? Math.max(0, last - 1) : last;
}

/** 与 city.turnType 相同的几何分类，供轻量假城市和测试使用。 */
export function classifyTurn(inEdge, inDir, outEdge, outDir) {
  if (inEdge.id === outEdge.id) return 'uturn';
  const ax = inEdge.dir.x * inDir, az = inEdge.dir.z * inDir;
  const bx = outEdge.dir.x * outDir, bz = outEdge.dir.z * outDir;
  const angle = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  if (Math.abs(angle) < 0.6) return 'straight';
  if (Math.abs(angle) > 2.6) return 'uturn';
  return angle > 0 ? 'right' : 'left';
}

/** 枚举这个 directed approach 实际可驶出的出口，并经过 canTraverse + canTurn 双重过滤。 */
export function getTurnExits(city, edgeOrId, dirSign) {
  const edge = edgeOf(city, edgeOrId);
  if (!edge || !canDrive(city, edge, dirSign)) return [];
  const nodeId = dirSign > 0 ? edge.b : edge.a, node = nodeOf(city, nodeId);
  if (!node) return [];
  const candidates = city.outgoing ? city.outgoing(node) : node.edges.map(id => edgeOf(city, id));
  const exits = [];
  for (const outEdge of candidates) {
    const outDir = outEdge.a === node.id ? 1 : -1;
    if (!canDrive(city, outEdge, outDir)) continue;
    if (outEdge.id === edge.id && edge.closed) continue;
    if (city.canTurn && !city.canTurn(node, edge, outEdge)) continue;
    const turn = city.turnType ? city.turnType(node.id, edge, dirSign, 0, outEdge, outDir) : classifyTurn(edge, dirSign, outEdge, outDir);
    exits.push({ edge: outEdge, edgeId: outEdge.id, dirSign: outDir, turn });
  }
  return exits;
}

/**
 * 现有图集：0 直行、1 左转、2 右转、3 直右、4 直左。
 * 另有5 左直右、6 左右、7 掉头；空功能返回 null。
 */
export const ROAD_ARROW_CELLS=8;
export function arrowTypeFor(turns) {
  const set = turns instanceof Set ? turns : new Set(turns || []);
  const straight = set.has('straight'), left = set.has('left'), right = set.has('right');
  if (straight && left && right) return 5;
  if (!straight && left && right) return 6;
  if (!straight && !left && !right && set.has('uturn')) return 7;
  if (straight && left && !right) return 4;
  if (straight && right && !left) return 3;
  if (straight && !left && !right) return 0;
  if (left && !right) return 1;
  if (right && !left) return 2;
  return null;
}

function add(set, turn) { if (turn) set.add(turn); }

// Ordinary surface approaches only. This is a geometric *design*, not a right-of-way grant.
const sharingByCity = new WeakMap();
export function sharedRightApproach(city,edge,dirSign,exits=null){
  if (!edge?.busLane || edge.brt || edge.lanes<3 || edge.gradeSep || edge.ramp ||
      edge.bridge || edge.closed || edge.outer || edge.roundaboutRole || edge.tram || edge.tramMixed ||
      !Array.isArray(city.stops) || !city.usableLength || city.usableLength(edge)<110) return null;
  const node=city.nodes[dirSign>0?edge.b:edge.a];
  if(!node?.signal||node.outer||node.edges?.length!==4||node.roundaboutId||node.grade)return null;
  let cache=sharingByCity.get(city);
  if(!cache||cache.stops!==city.stops||cache.depots!==city.busDepots) {
    const stops=new Map();
    for(const st of city.stops) {
      const key=st.edge*2+(st.dirSign>0?1:0);
      (stops.get(key)??(stops.set(key,[]),stops.get(key))).push(st);
    }
    // Depot access locations are also bus movements; don't place a weave
    // across a station entry simply because it is not a passenger stop.
    for(const depot of city.busDepots||[]){
      const s=depot.gate;if(!Number.isFinite(s?.s)||!Number.isInteger(s.edge))continue;
      for(const d of [-1,1]){
        const key=s.edge*2+(d>0?1:0);
        (stops.get(key)??(stops.set(key,[]),stops.get(key))).push(s);
      }
    }
    sharingByCity.set(city,cache={stops:city.stops,depots:city.busDepots,byEdge:new Map(),stopMap:stops});
  }
  const key=edge.id*2+(dirSign>0?1:0);
  if(cache.byEdge.has(key))return cache.byEdge.get(key);
  const result=(()=>{
    const outs=exits??getTurnExits(city,edge,dirSign);
    const right=outs.filter(o=>o.turn==='right'),straight=outs.filter(o=>o.turn==='straight');
    if(right.length!==1||straight.length!==1)return null;
    const r=right[0], st=straight[0];
    if(r.edge.busLane||r.edge.closed||r.edge.gradeSep||r.edge.ramp||r.edge.roundaboutRole||
       st.edge.lanes<edge.lanes || st.edge.closed || st.edge.tramMixed || st.edge.gradeSep ||
       node.edges.some(id=>city.edges[id]?.tramMixed||city.edges[id]?.tram))return null;
    const ang=Math.atan2((edge.dir.x*r.edge.dir.z-edge.dir.z*r.edge.dir.x)*dirSign*r.dirSign,
       (edge.dir.x*r.edge.dir.x+edge.dir.z*r.edge.dir.z)*dirSign*r.dirSign);
    if(ang<1.0||ang>2.15)return null;
    const U=city.usableLength(edge),start=80,guide=30;
    // A stop's painted bay extends up to 10m beyond its centre. Keep the
    // weaving and the terminal guide well away from any berth or bus depot.
    if((cache.stopMap.get(key)||[]).some(s=>U-s.s<start+18))return null;
    const nearExit=(o,distance)=>(cache.stopMap.get(o.edgeId*2+(o.dirSign>0?1:0))||[]).some(s=>s.s<distance);
    // A queued exit bay close enough to occupy the junction needs separate
    // design. Keep these approaches on the existing policy.
    if(nearExit(r,36)||nearExit(st,28)||city.usableLength(r.edge)<(r.edge.lanes>=2?20:25))return null;
    // Both paths share the entry stripe, so a shallow intersection near the
    // common origin is normal following. Reject late diagonal crossings.
    if(city.turnCurve){
      const A=city.turnCurve(node.id,edge,dirSign,edge.lanes-1,r.edge,r.dirSign,r.edge.lanes-1);
      const B=city.turnCurve(node.id,edge,dirSign,edge.lanes-1,st.edge,st.dirSign,st.edge.lanes-1);
      const cross=(a,b,c,d)=>a*d-b*c;
      for(let i=1;i<A.length;i++)for(let j=1;j<B.length;j++){
        const a=A[i-1],b=A[i],c=B[j-1],d=B[j],ax=b.x-a.x,az=b.z-a.z,bx=d.x-c.x,bz=d.z-c.z,den=cross(ax,az,bx,bz);
        if(Math.abs(den)<1e-8)continue;
        const u=cross(c.x-a.x,c.z-a.z,bx,bz)/den,v=cross(c.x-a.x,c.z-a.z,ax,az)/den;
        if(u>1e-5&&u<1+1e-5&&v>1e-5&&v<1+1e-5&&Math.hypot(a.x+u*ax-A[0].x,a.z+u*az-A[0].z)>15)return null;
      }
    }
    if(node.edges.some(id=>city.edges[id]?.depotAccess||city.edges[id]?.yardAccess))return null;
    return {start,guide,lane:edge.lanes-1,edgeId:edge.id,dirSign,rightEdge:r.edgeId,rightDir:r.dirSign};
  })();
  cache.byEdge.set(key,result);
  return result;
}

/**
 * 建立一个进口的车道功能表。
 * lane.turns 是全时段、全车型的标线功能；车辆实际可用性再由 canLaneTurn 加公交道权限过滤。
 * 有公交道时，次外侧也承担右转，匹配高峰/BRT 时社会车辆 maxUsableLane。
 */
export function getApproachLanes(city, edgeOrId, dirSign) {
  const edge = edgeOf(city, edgeOrId);
  if (!edge) return { edge: null, edgeId: -1, dirSign, node: null, nodeId: -1, exits: [], lanes: [] };
  const nodeId = dirSign > 0 ? edge.b : edge.a, node = nodeOf(city, nodeId);
  const exits = getTurnExits(city, edge, dirSign), available = new Set(exits.map(r => r.turn));
  const count = Math.max(0, edge.lanes || 0), sets = Array.from({ length: count }, () => new Set());
  const left = available.has('left'), right = available.has('right'), straight = available.has('straight'), uturn = available.has('uturn');

  const sharedRight = sharedRightApproach(city, edge,dirSign,exits);
  if (count === 1) {
    for (const turn of available) sets[0].add(turn);
  } else if (count > 1) {
    if (straight) for (const set of sets) add(set, 'straight');
    if (left) add(sets[0], 'left');
    if (uturn) add(sets[0], 'uturn');
    if (right) {
      add(sets[count - 1], 'right');
      if (edge.busLane) add(sets[count - 2], 'right');
    }
    // 无直行出口时不要让中间车道成为无功能车道；不合并左右转到同一车道。
    if (!straight) for (let i = 0; i < count; i++) {
      if (sets[i].size) continue;
      if (left && right) add(sets[i], i < count / 2 ? 'left' : 'right');
      else if (left) add(sets[i], 'left');
      else if (right) add(sets[i], 'right');
      else if (uturn) add(sets[i], 'uturn');
    }
  }

  // Keep two through lanes on a three-lane peak approach. Where there are
  // four lanes, a dedicated left still leaves two general through lanes.
  if(sharedRight&&count>=4&&left&&straight)sets[0].delete('straight');
  const restriction = busLaneRestriction(edge, dirSign), brt = isBrtLane(edge, dirSign);
  // 二臂、同宽、同路权的道路折点只是路弯。方向看似转向，但不是两道合流；
  // 保留真正掉头权限，并让两条车道都能沿弯继续，标线与 AI 共用此判断。
  const through = node?.edges?.length === 2 && count > 1 && !edge.gradeSep && !edge.ramp && !edge.roundaboutRole
    ? exits.find(r => r.edgeId !== edge.id && (r.turn === 'left' || r.turn === 'right') &&
      !r.edge.gradeSep && !r.edge.ramp && !r.edge.roundaboutRole && r.edge.lanes === count &&
      Math.abs((r.edge.laneWidth || 3.5) - (edge.laneWidth || 3.5)) <= .3 &&
      busLaneRestriction(r.edge,r.dirSign) === restriction) : null;
  if (through) for (const set of sets) add(set,through.turn);
  const lanes = sets.map((set, laneIdx) => {
    const turns = [...set].sort((a, b) => ['left', 'straight', 'right', 'uturn'].indexOf(a) - ['left', 'straight', 'right', 'uturn'].indexOf(b));
    return {
      laneIdx, turns, arrowType: arrowTypeFor(turns),
      busLane: !!edge.busLane && laneIdx === count - 1,
      brt: brt && laneIdx === count - 1,
      restriction: laneIdx === count - 1 ? restriction : null,
      exits: exits.filter(r => set.has(r.turn)),
    };
  });
  return { edge, edgeId: edge.id, dirSign, node, nodeId, exits, lanes, continuation:through?.edgeId, busLane: !!edge.busLane, brt, restriction, sharedRight };
}

/** 指定转向在当前公交道时段/车辆权限下可用的车道索引。 */
export function allowedLaneIndices(approach, turn, options = {}) {
  if (!approach?.edge) return [];
  const maxLane = turn==='right'&&approach.sharedRight?approach.sharedRight.lane:maxUsableLane(approach.edge, approach.dirSign, options);
  return approach.lanes.filter(l => l.laneIdx <= maxLane && l.turns.includes(turn)).map(l => l.laneIdx);
}

export function canLaneTurn(approach, laneIdx, turn, options = {}) {
  if(!approach?.edge || !Number.isInteger(laneIdx) || laneIdx<0)return false;
  const maxLane=turn==='right'&&approach.sharedRight?approach.sharedRight.lane:maxUsableLane(approach.edge,approach.dirSign,options);
  if(laneIdx>maxLane)return false;
  return approach.lanes[laneIdx]?.turns.includes(turn)??false;
}

/**
 * 给 AI 的首选车道：左/掉头取最左，右转取最右可用道，直行保持 currentLane 或取最近可用道。
 * 无合法车道时返回 -1。options.currentLane 也兼容 options.laneIdx。
 */
export function preferredLane(approach, turn, options = {}) {
  const allowed = allowedLaneIndices(approach, turn, options);
  if (!allowed.length) return -1;
  if (approach.continuation != null && turn !== 'uturn' && allowed.includes(options.currentLane))
    return options.currentLane;
  if (turn === 'right') return allowed[allowed.length - 1];
  if (turn === 'left' || turn === 'uturn') return allowed[0];
  const current = options.currentLane ?? options.laneIdx;
  if (Number.isFinite(current)) return allowed.reduce((best, lane) =>
    Math.abs(lane - current) < Math.abs(best - current) ? lane : best, allowed[0]);
  return allowed[Math.min(allowed.length - 1, Math.max(0, Math.floor((allowed.length - 1) / 2)))];
}
