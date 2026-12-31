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
 * 掉头及图集无法表达的复合转向返回 null，调用方应省略贴花而非画错误箭头。
 */
export function arrowTypeFor(turns) {
  const set = turns instanceof Set ? turns : new Set(turns || []);
  const straight = set.has('straight'), left = set.has('left'), right = set.has('right');
  if (straight && left && !right) return 4;
  if (straight && right && !left) return 3;
  if (straight && !left && !right) return 0;
  if (left && !right) return 1;
  if (right && !left) return 2;
  return null;
}

function add(set, turn) { if (turn) set.add(turn); }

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
  return { edge, edgeId: edge.id, dirSign, node, nodeId, exits, lanes, continuation:through?.edgeId, busLane: !!edge.busLane, brt, restriction };
}

/** 指定转向在当前公交道时段/车辆权限下可用的车道索引。 */
export function allowedLaneIndices(approach, turn, options = {}) {
  if (!approach?.edge) return [];
  const maxLane = maxUsableLane(approach.edge, approach.dirSign, options);
  return approach.lanes.filter(l => l.laneIdx <= maxLane && l.turns.includes(turn)).map(l => l.laneIdx);
}

export function canLaneTurn(approach, laneIdx, turn, options = {}) {
  if(!approach?.edge || !Number.isInteger(laneIdx) || laneIdx<0 ||
     laneIdx>maxUsableLane(approach.edge,approach.dirSign,options))return false;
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
