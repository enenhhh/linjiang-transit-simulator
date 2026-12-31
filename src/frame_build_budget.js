// Standalone callers retain independent lane caps. A live frame shares 5 ms
// across producers; only actual build work is charged. A generator step may
// overrun, so a producer denied its first slice gets priority in a later frame.
export class FrameBuildBudget {
  constructor(factor = 1) {
    this.used = { world: 0, metro: 0 };
    this.factor = Number.isFinite(factor) && factor >= 0 ? factor : 1;
    this.total = 0;
  }
  share(host) {
    this.queue = host._buildQueue ??= [];
    this.priority = this.queue.shift();
    return this;
  }
  remaining(lane, limit, pending = true) {
    const used = this.used[lane] || 0;
    const own = Math.max(0, limit * this.factor - used);
    if (!this.queue) return own;
    if (this.priority === lane) this.priority = null;
    const left = pending && !this.priority ? Math.min(own, Math.max(0, 5 * this.factor - this.total)) : 0;
    const waiting = this.queue.indexOf(lane);
    if (!pending || left > 0 || used > 0) {
      if (waiting >= 0) this.queue.splice(waiting, 1);
    } else if (own > 0 && waiting < 0) this.queue.push(lane);
    return left;
  }
  charge(lane, elapsed) {
    const cost = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
    this.used[lane] = (this.used[lane] || 0) + cost;
    this.total += cost;
  }
}

export function applyBuildPacing(host, budget, active, steps, enabled = false) {
  // Relieve only the first three catch-up frames; sustained 30 FPS must
  // still permit full-rate streaming until a light frame resets the streak.
  const defer = enabled && active && steps >= 2 ? (host._buildDeferFrames || 0) + 1 : 0;
  host._buildDeferFrames = defer;
  budget.factor = defer >= 1 && defer <= 3 ? 0.15 : 1;
  return budget;
}
