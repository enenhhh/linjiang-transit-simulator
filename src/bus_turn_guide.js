// 公交驾驶引导：只读本班既定线路，不和漫游道路导航或乘客报站共用进度。
// 进站车道和转弯曲线的采样点切线会偏转；用进、出口道路的有向向量判断左右。
const ring = e => e?.roundaboutRole === 'ring';
const ramp = e => !!(e?.ramp || e?.kind === 'ramp' || e?.cls === 'ramp');
const turnLabel = { left: '左转', right: '右转', slightLeft: '靠左行驶', slightRight: '靠右行驶', uturn: '掉头' };

function maneuver(city, node, a, b) {
  const from = city.edges[a.edge], to = city.edges[b.edge];
  if (!from?.dir || !to?.dir) return null;
  const inDir = a.dirSign ?? (from.b === node.id ? 1 : -1);
  const outDir = b.dirSign ?? (to.a === node.id ? 1 : -1);
  const x = from.dir.x * inDir, z = from.dir.z * inDir;
  const u = to.dir.x * outDir, v = to.dir.z * outDir;
  // 车头沿 +z 时，+x 在司机左侧。atan2 同时处理 ±π 接缝。
  const dh = Math.atan2(z * u - x * v, x * u + z * v), angle = Math.abs(dh);
  const hand = dh > 0 ? 'left' : 'right', slight = dh > 0 ? 'slightLeft' : 'slightRight';
  let road = to.name || '';
  if (ring(from) && ring(to)) return null;
  if (ring(to)) return { type: 'roundabout', text: '进入环岛', road };
  if (ring(from)) return { type: 'right', text: '驶出环岛', road };
  // 匝道真实分类是 expressway + ramp:true。不要将陡角的上下匝道错报为掉头。
  if (ramp(from) && ramp(to) && from.interchange === to.interchange) return null;
  if (ramp(to)) {
    const exit = to.rampKind === 'off' || to.rampKind === 'system';
    const type = angle < .03 ? 'continue' : angle < .6 ? slight : hand;
    const action = exit ? '驶出主路' : '驶入匝道';
    return { type, text: angle >= .6 ? turnLabel[hand] + '上匝道' : action, road };
  }
  if (ramp(from)) {
    if (to.gradeSep) return { type: angle < .03 ? 'continue' : slight, text: '汇入主路', road };
    return { type: angle > .6 ? hand : 'continue', text: angle > .6 ? turnLabel[hand] : '驶离匝道', road };
  }
  if (angle < .28) return null;
  const sameRoad = !!road && from.name === road;
  // 沿同一条路自然弯行、两条无岔路的轻微折线，无须提醒司机变道。
  if (angle < .6 && (sameRoad || node.edges.length <= 2)) return null;
  if (sameRoad && node.edges.length <= 2 && angle < 1.05) return null;
  const type = angle > 2.6 ? 'uturn' : angle >= .6 ? hand : slight;
  return { type, text: turnLabel[type], road };
}

/** 里程 s 指向路口起点，exit 指向本次转向完成之处；环岛入口另标实际出口序号。 */
export function busTurnSteps(city, geo, loop = false) {
  const points = geo.points, steps = [];
  let entering = null, exits = 0;
  for (let i = 1; i < points.length; i++) {
    const id = points[i].node;
    if (id == null) continue;
    const a = points[i - 1], node = city.nodes[id];
    while (i + 1 < points.length && points[i + 1].node === id) i++;
    const b = points[i + 1] || (loop ? points[0] : null);
    if (!node || !b) continue;
    const from = city.edges[a.edge], to = city.edges[b.edge];
    if (entering && ring(from) && node.roundaboutRole === 'junction') exits++;
    const turn = maneuver(city, node, a, b);
    if (!turn) continue;
    const step = { ...turn, node: id, edgeIn: a.edge, edgeOut: b.edge, s: a.s,
      exit: i + 1 < points.length ? b.s : geo.length };
    if (ring(to)) { entering = step; exits = 0; }
    if (entering && ring(from) && !ring(to)) {
      if (exits > 0) {
        entering.text = '环岛第' + exits + '出口';
        entering.road = to.name || entering.road;
      }
      entering = null;
    }
    steps.push(step);
  }
  return steps;
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const nextIndex = (steps, s) => {
  let lo = 0, hi = steps.length;
  while (lo < hi) {
    const k = (lo + hi) >> 1;
    if (s >= steps[k].exit) lo = k + 1;
    else hi = k;
  }
  return lo;
};

export class BusTurnGuide {
  constructor(city, geo, loop = false) {
    this.geo = geo;
    this.loop = loop;
    this.steps = busTurnSteps(city, geo, loop);
    this.spoken = new Set();
    this.lastVoice = -Infinity;
    this.retryAt = -Infinity;
    this.current = null;
  }
  cancel() {
    this.active?.ann.cancelDriverTurn?.();
    this.active = null;
    this.current = null;
  }
  update(state, ann) {
    const { s, speed = 0, now = 0, front = 0, limit = Infinity, stopS, hidden, voice = true } = state;
    if (hidden || !Number.isFinite(s)) { this.cancel(); return null; }
    const len = this.geo.length;
    if (this.loop && this.previousS > len * .8 && s < len * .2) this.spoken.clear();
    this.previousS = s;
    let index = nextIndex(this.steps, s), offset = 0;
    // 环线末段可预告接缝后的首个转弯，但不越过真正的终到站。
    if (this.loop && index === this.steps.length && limit > len) { index = 0; offset = len; }
    const step = this.steps[index];
    if (!step || step.s + offset >= limit) { this.cancel(); return null; }
    const d = step.s + offset - s - front;
    if (d > 420) { this.cancel(); return null; }
    if (this.current !== step) { this.cancel(); this.current = step; this.retryAt = -Infinity; }

    const nearAt = clamp(speed * 4.5, 55, 105);
    const near = d <= nearAt;
    const afterStop = stopS != null && stopS >= s - 15 && stopS < step.s + offset;
    const hint = { type: step.type, text: step.text, road: step.road, dist: Math.max(0, d),
      near, afterStop, here: d <= 4, node: step.node };
    // 行前先报站。停车、倒车、禁音与过点时不把上一条语音留在播放器中。
    if (!voice || afterStop || d < 4) {
      this.active?.ann.cancelDriverTurn?.();
      this.active = null;
      return hint;
    }
    if (speed < 1.2 || !ann?.announceDriverTurn || now < this.retryAt || now - this.lastVoice < 5) return hint;
    const phase = near ? 'near' : 'early';
    const key = index + ':' + phase;
    if (this.spoken.has(key) || this.spoken.has(index + ':near')) return hint;
    if (d > clamp(speed * 13, 145, 300) || d < Math.max(8, speed * 1.2)) return hint;
    const distance = Math.max(10, Math.round(d / 10) * 10);
    const line = near ? '前方' + step.text : '前方' + distance + '米，' + step.text + (step.road ? '，' + step.road : '');
    // 忙时不打断报站、不把播报点提前标成已播；仍在有效区间内才重试。
    this.retryAt = now + .8;
    const prior = this.active, token = { ann };
    this.active = token; // isValid 也可能在调用内同步检查
    if (ann.announceDriverTurn(line, { maxAgeMs: 1200, isValid: () => this.current === step && this.active === token })) {
      this.spoken.add(key); this.lastVoice = now;
    } else this.active = prior;
    return hint;
  }
}
