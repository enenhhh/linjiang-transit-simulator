// 车外扬声器与仪表转向灯、车内报站独立。按车辆分配三类音色，不是出厂规格。
export const BUS_SAFETY_PROFILES = Object.freeze({
  b12: { turn: 'short' },
  e12: { turn: 'safe', lowSpeed: true },
  b10: { turn: 'short' },
  city_electric_6m: { turn: 'short', lowSpeed: true },
  b8: { turn: 'short', lowSpeed: true },
  b18: { turn: 'short' },
  t12: { turn: 'full' },
  r10: { turn: 'short' },
  d11: { turn: 'full' },
  e10: { turn: 'safe', lowSpeed: true },
  h12: { turn: 'safe', lowSpeed: true },
  c12: { turn: 'full' },
});

// 上下行、折返和场站正向进车都不是倒车。AI 的 v 始终是非负的行程速度。
export const reversingBus = b => b.opsPhase === 'yard-in' && !!b._yard?.steering?.shifted;
export function busIndicator(b) {
  if (b._yard || b.state !== 'drive' && b.state !== 'closing') return 'off';
  return b.blinkL ? (b.blinkR ? 'hazard' : 'left') : b.blinkR ? 'right' : 'off';
}

/**
 * 公交车在这条路上的限速（km/h）。修复轮 2（S32）：快速路 / 高架限速 100–120 是给小汽车的，
 * 大型客车按 80 考核（最高车速 100 的机场大巴按 100）；HUD 限速牌和超速判定都用这个值。
 */
export function busSpeedLimit(roadLimit, type) {
  if (!roadLimit) return roadLimit;
  const cap = type && type.maxSpeed * 3.6 >= 99 ? 100 : 80;
  return Math.min(roadLimit, cap);
}

// 实车沿线路里程而非直线距离。环线排班车的运营轨迹比原圈长，末尾另有首站的泊位余量。
export function precedingGap(self, buses) {
  const line = self.line, geo = self.geo;
  const at = geo?.stopAt, s = self.routeS ?? self.s;
  const id = self.lineId ?? line?.id;
  if (!buses || id == null || !Number.isFinite(s)) return Infinity;
  let lap = 0;
  if (line?.loop || geo?.loop) {
    lap = !geo?.loop && at?.length > 1 && at[0].stopId === at.at(-1).stopId
      ? at.at(-1).s - at[0].s : geo?.length;
  }
  let ahead = Infinity, len = 0;
  for (const b of buses) {
    if (b === self || b.lineId !== id || !!b.rev !== !!self.rev || b.dead || b._opsDone ||
        b.inService === false || b._yard || b._recalling || b.state === 'layover' ||
        (b.opsPhase && b.opsPhase !== 'service')) continue;
    let d = b.s - s;
    if (lap > 0) d = ((d % lap) + lap) % lap;
    if (d > .01 && d < ahead) { ahead = d; len = b.len || 12; }
  }
  return ahead - ((self.len || self.type?.length || 12) + len) / 2;
}

// 门口实际运动触发；等待放行、路过、在车场深处倒车和掉头都不是一次进出场。
function gateCue(bus, spoken) {
  const y = bus?._yard;
  if (!y || !(bus.v > .08) || spoken.has(y) || reversingBus(bus)) return null;
  if (bus.opsPhase === 'yard-in' && y.s > .01 && y.s <= Math.max(12, y.apron || 0)) return 'yard-in';
  if (bus.opsPhase === 'yard-out' && y.committed && y.length - y.s <= Math.max(16, (bus.len || 12) + 4)) return 'yard-out';
  return null;
}

const LOW_REPEAT = 4.3, TURN_GAP = .55, REVERSE_GAP = .38;
export class BusSafetyWarnings {
  constructor(audio, announcer, typeKey) {
    this.audio = audio;
    this.announcer = announcer;
    this.profile = BUS_SAFETY_PROFILES[typeKey];
    this.elapsed = 0;
    this.spokenGates = new WeakSet();
    this.reset();
  }
  _cut() {
    if (!this.kind) return;
    this.audio?.stopBusSafetyWarning?.();
    this.kind = null;
  }
  reset() {
    this.kind = this.request = this.bus = null;
    this.low = false;
    this.nextMove = this.nextSlot = this.scan = 0;
    this.gapT = this.overT = this.nextGap = this.nextOver = this.nextCab = this.gapScan = 0;
    this.close = false;
  }
  stop() { this._cut(); this.reset(); }
  _clock() {
    const t = this.audio?.ctx?.currentTime;
    return Number.isFinite(t) ? t : this.elapsed;
  }
  _start(kind, view) {
    const style = this.profile.turn;
    const turn = kind === 'left' || kind === 'right';
    const clip = turn && style !== 'full' ? kind + '-' + style : kind;
    const duration = this.audio?.playBusSafetyWarning?.(clip, view);
    const now = this._clock();
    // 解码尚未完成时只对仍然有效的灯/挡重试，不能排一列过时的警示。
    if (!(duration > 0)) { this.nextSlot = now + .16; return; }
    this.end = now + duration;
    this.kind = kind;
    if (kind === 'moving') this.nextMove = now + LOW_REPEAT;
    if ((kind === 'yard-in' || kind === 'yard-out') && this.bus?._yard) this.spokenGates.add(this.bus._yard);
    if (kind === 'gap' || kind === 'overspeed') {
      this.nextCab = this.end + 1.1;
      if (kind === 'gap') this.nextGap = now + 24;
      else this.nextOver = now + 18;
    }
  }
  update(dt, { speed = 0, indicator = 'off', reversing = false, inside = true, gain = 1, pan,
    service, buses, limit, gate = null } = {}) {
    if (!this.profile) return;
    const a = this.announcer, audio = this.audio;
    if (audio?.paused || a?.paused) return;
    this.elapsed += Math.max(0, Math.min(dt || 0, .1));
    const now = this._clock();
    const request = reversing ? 'reverse' : indicator === 'left' || indicator === 'right' ? indicator : null;
    const kmh = speed * 3.6;
    // 跟班过近提醒按运营方向而非雷达/相邻车道；不在停止或挪车时反复催促。
    const moving = !reversing && speed > 1.5;
    if (moving && service && buses && now >= this.nextGap) {
      // 只为当前听众查询周边实车，限频采样；播出前再确认，避免前车退出运营后误报。
      if ((this.gapScan -= dt) <= 0 || (this.gapT + dt > .65 && !this.kind && now >= this.nextSlot)) {
        this.gapScan = .16;
        this.close = precedingGap(service, buses) < Math.max(18, speed * 6);
      }
    } else { this.close = false; this.gapScan = 0; }
    this.gapT = this.close ? this.gapT + dt : 0;
    this.overT = moving && limit > 0 && kmh > limit + 1 ? this.overT + dt : 0;
    const cab = now < this.nextCab ? null : this.gapT > .65 && now >= this.nextGap ? 'gap'
      : this.overT > .8 && now >= this.nextOver ? 'overspeed' : null;
    const low = !request && !!this.profile.lowSpeed && kmh > (this.low ? .25 : .65) && kmh < (this.low ? 20 : 19.5);
    if (low && !this.low) this.nextMove = now;
    this.low = low;
    if (this.kind && now >= this.end) {
      this.nextSlot = this.end + (this.kind === 'reverse' ? REVERSE_GAP : TURN_GAP);
      this._cut();
    }
    if (request !== this.request) {
      // 换方向 / 挂 R 立刻替换，退出 R 立刻撤销。普通关灯不切断半句话。
      if (request || this.kind === 'reverse') {
        if (this.kind !== request && (reversing || this.kind === 'reverse' ||
            this.kind === 'moving' || this.kind === 'left' || this.kind === 'right')) this._cut();
        this.nextSlot = now;
      }
      this.request = request;
    }
    if (audio?.enabled?.ambient === false || audio?.enabled?.master === false ||
        audio?.vol?.ambient === 0 || audio?.vol?.master === 0) {
      this._cut();
      return;
    }
    // 离线警示与报站各走一路。只争用警示本身，不把失效的场门或行车事件排队。
    if ((gate && !reversing && this.kind !== 'reverse') || (cab && this.kind === 'moving')) this._cut();
    if (this.kind || now < this.nextSlot) return;
    const kind = reversing ? 'reverse' : gate || cab || request;
    if (kind) this._start(kind, { inside, gain, pan });
    else if (low && now >= this.nextMove) this._start('moving', { inside, gain, pan });
  }

  updateBus(dt, bus, inside = true, gain = 1, pan, traffic) {
    if (this.bus !== bus) {
      this.stop();
      this.bus = bus;
      this.profile = BUS_SAFETY_PROFILES[bus?.typeKey];
    }
    if (!bus) return;
    const drive = inside && !bus._yard && bus.state === 'drive';
    const road = drive && traffic?.city?.edges?.[bus.roadEdge];
    this.update(dt, { speed: drive ? bus.v : 0,
      indicator: busIndicator(bus), reversing: reversingBus(bus), inside, gain, pan,
      service: drive && bus.inService !== false && !bus._recalling ? bus : null,
      buses: traffic?.buses, limit: road && busSpeedLimit(road.speedLimit, bus),
      gate: gateCue(bus, this.spokenGates) });
  }

  // 步行/骑行时才选附近的车。固定同层、近距离单声源，已在播的车优先说完。
  // 不给全城车辆分别分配播放器，不在多个站台之间积压语音。
  nearby(dt, buses, p, camera) {
    let source = this.bus;
    if ((this.scan -= dt) <= 0) {
      let score = Infinity;
      source = null;
      for (const b of buses) {
        if (b._opsDone || b.dead || !b.typeKey || Math.abs((b.y || 0) - (p.y || 0)) > 2.4) continue;
        const d2 = (b.x - p.x) ** 2 + (b.z - p.z) ** 2;
        const current = b === this.bus;
        if (d2 > (current ? 24 * 24 : 20 * 20)) continue;
        const reverse = reversingBus(b), lamp = busIndicator(b);
        const gate = gateCue(b, this.spokenGates) || (current && this.kind?.startsWith('yard-'));
        if (!reverse && !gate && lamp !== 'left' && lamp !== 'right' &&
            !(current && this.kind && this.kind !== 'reverse')) continue;
        const priority = (reverse ? 0 : gate ? 1000 : 2000) + (current ? (this.kind ? -300 : -.2 * d2) : 0) + d2;
        if (priority < score) { source = b; score = priority; }
      }
      if (source !== this.bus) this.updateBus(0, null);
      this.scan = .16;
    }
    if (!source) return;
    const dx = source.x - p.x, dz = source.z - p.z, d = Math.hypot(dx, dz);
    const axis = camera?.matrixWorld?.elements;
    const pan = axis ? .82 * (dx * axis[0] + dz * axis[2]) / (d + 1.6) : 0;
    const gain = .80 / (1 + (d / 10) ** 2);
    this.updateBus(dt, source, false, gain, pan);
    if (this.kind) this.audio?.placeBusSafetyWarning?.(gain, pan);
  }
}
