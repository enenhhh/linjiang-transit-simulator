// Fixed automatic guiding funnels. Player chooses when to raise; line power is never automatic.
import { sampleWirePair } from './wire_shift.js';

export const TROLLEY_BOARDS = { headBack: 4.85, long: 2.1, side: 0.63, headingCos: 0.98, raiseTime: 1.65 };
const cache = new WeakMap();
const round = Math.round;
function point(P, s) {
  let i = 0, hi = P.length - 1;
  while (i + 1 < hi) { const m = (i + hi) >> 1; if (P[m].s <= s) i = m; else hi = m; }
  const a = P[i], b = P[i + 1], t = (s - a.s) / (b.s - a.s || 1);
  return { x: a.x + (b.x-a.x)*t, z: a.z + (b.z-a.z)*t, y: (a.y || 0) + ((b.y || 0)-(a.y || 0))*t, a, b };
}
export function trolleyBoards(geo) {
  if (!geo || (geo.points?.length ?? 0) < 2) return [];
  if (cache.has(geo)) return cache.get(geo);
  const P = geo.points, at = geo.stopAt || [], end = P.at(-1).s, B = TROLLEY_BOARDS;
  const out = [];
  const make = (s, straight) => {
    if (s < P[0].s || s > end - 2) return null;
    const p = point(P, s), w = sampleWirePair(P, [], s - B.headBack);
    if (!w || Math.abs((w.center.y - 5.75) - p.y) > .4) return null;
    const front = point(P, s + 2), back = point(P, Math.max(P[0].s, s - 7));
    if (straight && [p.a,p.b,front.a,front.b,back.a,back.b].some(k => k.node != null || k.edge !== p.a.edge)) return null;
    const h = Math.atan2(p.b.x - p.a.x, p.b.z - p.a.z);
    if (!Number.isFinite(h) || Math.hypot(p.b.x-p.a.x,p.b.z-p.a.z) < .1) return null;
    const dx = p.x - w.center.x, dz = p.z - w.center.z;
    if (Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) > .24 || dx*Math.sin(h)+dz*Math.cos(h) < 4.25) return null;
    return { s, x:p.x, y:p.y, z:p.z, h, wire:w.center };
  };
  const start = Math.max(P[0].s, (at[0]?.s || 0) - 45);
  // Prefer positions that players encounter naturally: the depot start and straight stop berths.
  let spawn = null;
  for (const ds of [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64]) {
    spawn = make(start + ds, true); if (spawn) break;
  }
  if (!spawn) spawn = make(start, false);
  if (spawn) out.push(spawn);
  for (const stop of at) {
    if (out.some(b => Math.abs(b.s - stop.s) < 400 && stop !== at.at(-1))) continue;
    if (out.some(b => Math.abs(b.s - stop.s) < 18)) continue;
    const b = make(stop.s, true); if (b) out.push(b);
  }
  out.sort((a,b)=>a.s-b.s);
  cache.set(geo,out);
  return out;
}
export function trolleyBoardStatus(boards, pose, routeS) {
  let here = null, next = null, closest = null;
  for (const b of boards) {
    if (b.s >= routeS - 2.1 && !next) next = b;
    if (!closest || Math.abs(routeS - b.s) < Math.abs(routeS - closest.s)) closest = b;
    if (Math.abs(routeS-b.s) > 4 || Math.abs((pose.y || 0)-b.y) > .85) continue;
    const dx = pose.x-b.x, dz = pose.z-b.z, sn = Math.sin(b.h), co = Math.cos(b.h);
    if (Math.abs(dx*sn+dz*co) <= TROLLEY_BOARDS.long && Math.abs(dx*co-dz*sn) <= TROLLEY_BOARDS.side &&
        Math.cos(pose.h-b.h) >= TROLLEY_BOARDS.headingCos) here = b;
  }
  return {here, nearest:closest, dist:next ? Math.max(0, round(next.s-routeS)) : null};
}

export class ManualTrolley {
  constructor() { this.reset(); }
  reset() { this.mode = 'down'; this.progress = 0; this.timeLost = 0; this.held = null; }
  get powered() { return this.mode === 'wired'; }
  command({ stopped, here, aligned }) {
    if (!stopped) return '停车后才能操作集电杆';
    if (this.mode === 'lowering') return '集电杆正在收回';
    if (this.mode === 'raising' || this.powered) { this.lower(); return ''; }
    if (!here || !aligned) return '请沿标线停到集电板下，摆正车身再升杆';
    this.mode = 'raising'; this.progress = 0; this.timeLost = 0;
    return '';
  }
  lower() {
    if (this.mode === 'down' || this.mode === 'lowering') return;
    this.mode = 'lowering'; this.timeLost = 0;
  }
  step(dt, { stopped, here, contact } = {}) {
    if (this.mode === 'raising') {
      if (!stopped || !here || !contact?.connected) { this.lower(); return 'aborted'; }
      this.held = contact;
      this.progress = Math.min(1, this.progress + dt / TROLLEY_BOARDS.raiseTime);
      if (this.progress === 1) { this.mode = 'wired'; return 'wired'; }
    } else if (this.powered) {
      if (contact?.connected) { this.held = contact; this.timeLost = 0; }
      else if ((this.timeLost += dt) >= 0.65) { this.lower(); return 'dewired'; }
    }
    if (this.mode === 'lowering') {
      this.progress = Math.max(0, this.progress - dt / 1.1);
      if (!this.progress) this.reset();
    }
    return null;
  }
}
