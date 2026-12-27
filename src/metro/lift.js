// 两站式无障碍电梯。井道、碰撞、厢门及层门共用一个物理位置；u 沿第一层出门方向。
export const LIFT = Object.freeze({
  shaft: 1.10, cabin: .89, door: .55, sill: 1.15, stop: 2.12,
  towerA: 0, towerB: 2.16, doorTime: .85, dwell: 6, speed: 2.1,
});

export function towerHeading(e, S) {
  const hIn = Math.atan2(S.x - e.x, S.z - e.z);
  return Math.cos(hIn - e.h) >= 0 ? e.h : e.h + Math.PI;
}

// 从地面进、朝连廊出，两层的门不在同一侧。井道让出折返梯和一条贯通走道。
export function towerLift(e, S, yC, ent) {
  const h = towerHeading(e, S), f = Math.sin(h), zf = Math.cos(h);
  const x = e.x + f * LIFT.towerA - zf * LIFT.towerB;
  const z = e.z + zf * LIFT.towerA + f * LIFT.towerB;
  return { type: 'elevator', purpose: 'entrance', lineId: S.lines[0], ent, h: h + Math.PI,
    from: { x, y: .15, z }, to: { x, y: yC, z }, through: true, width: 2, dir: 'both' };
}

export const liftLevel = (spec, i) => spec.purpose === 'entrance' ? (i ? 'concourse' : 'ground') : (i ? 'platform' : 'concourse');
export const liftTitle = (spec, i) => ({ ground: '地面', concourse: '站厅', platform: spec.lineId + '号线站台' })[liftLevel(spec, i)];

// 高架侧式站台按股道分设；终点站两侧都只标回程方向。
export function liftToward(LA, sid, spec) {
  if (!spec.track) return null;
  const line = LA.lines.get(spec.lineId);
  const dest = sid === line.first ? line.last : sid === line.last ? line.first : spec.track === '+' ? line.last : line.first;
  return LA.M.stations[dest].name;
}

export class LiftCar {
  constructor(spec, F) {
    this.spec = spec;
    this.F = F;
    this.reset();
  }
  reset() {
    this.phase = 'idle';
    this.floor = this.target = 0;
    this.y = this.spec.from.y;
    this.door = this.t = 0;
    this.occupiedTrip = false;
    if (this.cell) this.cell.y = this.y;
  }
  side(i = this.floor) { return this.spec.through && i === 1 ? -1 : 1; }
  height(i) { return (i ? this.spec.to : this.spec.from).y; }
  title(i) { return liftTitle(this.spec, i); }
  get speed() {
    if (this.phase !== 'moving') return 0;
    return Math.abs(this.height(1) - this.height(0)) / (this.duration - 1) * Math.min(this.t, 1, this.duration - this.t);
  }
  // 门区仅在平层且门完全打开时与同层地面相接。井道占地始终禁止其它地面单元进入。
  contains({ u, v }) {
    if (Math.abs(u) <= LIFT.cabin && Math.abs(v) <= LIFT.cabin) return true;
    return this.phase === 'open' && Math.abs(v) < LIFT.door && u * this.side() >= 0 && Math.abs(u) <= LIFT.sill;
  }
  // 只允许在门完全打开时选层。乘客是否已越过安全线由调用方验证。
  depart() {
    if (this.phase !== 'open') return false;
    this.occupiedTrip = true;
    this.target = 1 - this.floor;
    this.phase = 'closing';
    return true;
  }
  call(i) {
    if (this.occupiedTrip || this.phase === 'moving') return false;
    this.target = i;
    if (this.phase === 'open' && this.floor === i) this.t = 0;
    else this.phase = this.floor === i ? 'opening' : 'closing';
    return true;
  }
  tick(dt, obstructed) {
    if (this.phase === 'idle') return;
    if (this.phase === 'open') {
      if (obstructed) this.t = 0;
      else if ((this.t += dt) >= LIFT.dwell) this.phase = 'closing';
    } else if (this.phase === 'closing') {
      if (obstructed && !this.occupiedTrip) {
        this.target = this.floor;
        this.phase = 'opening';
        return;
      }
      this.door = Math.max(0, this.door - dt / LIFT.doorTime);
      if (!this.door) {
        if (this.floor === this.target) this.phase = 'idle';
        else {
          this.phase = 'moving';
          this.t = 0;
          // 两端各 1 s 匀加/减速，长行程中间匀速，不以一帧跳层。
          this.duration = Math.max(2, Math.abs(this.height(this.target) - this.y) / LIFT.speed + 1);
        }
      }
    } else if (this.phase === 'moving') {
      const D = this.duration, t = this.t = Math.min(D, this.t + dt);
      const s = (t < 1 ? t * t / 2 : t > D - 1 ? D - 1 - (D - t) ** 2 / 2 : t - .5) / (D - 1);
      const a = this.height(this.floor), b = this.height(this.target);
      this.y = a + (b - a) * s;
      if (t === D) { this.floor = this.target; this.y = b; this.phase = 'opening'; }
      this.cell.y = this.y;
    } else if (this.phase === 'opening') {
      this.door = Math.min(1, this.door + dt / LIFT.doorTime);
      if (this.door === 1) { this.phase = 'open'; this.t = 0; this.occupiedTrip = false; }
    }
  }
}
