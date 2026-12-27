// Each listener hears one nearby boarding call at a time. No sound engine or station hold of its own.
import { upcomingBusSlot } from '../arrival_board.js';

const RANGE = 32, LEAVE_RANGE = 37, MAX_AGE = 18, GAP = .55, PERIOD = .16;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const sameLevel = (p, b) => Math.abs((p.y ?? 0) - (b.y ?? 0)) < 2.4;
const visit = b => b._paVisit ?? (String(b.rev) + ':' + b.stopIdx + ':' + b.curStop);
const stopped = b => b.state === 'dwell' && (b.v ?? 0) < .5;
/** Announce from the front door / exterior speaker, not from the camera or the stop itself. */
export class PlatformBusPA {
  constructor(G) {
    this.G = G;
    this.heard = new WeakMap();
    this.scanAt = this.now = this.next = 0;
    this.active = null;
  }
  leave() {
    if (this.active) this.G.ann?.cancelExterior();
    this.active = null;
  }
  update(dt) {
    const G = this.G, p = G.player, ann = G.ann;
    if (!ann || G.paused) return;
    this.now += dt;
    const inRange = (b, range) => sameLevel(p,b) && distance(p,b.doorWorldPos(0)) <= range;
    // Let a started sentence finish over door closing or the first metres of departure.
    // Only a still-boarding bus may start a queued call.
    if (this.active) {
      if (ann.current?.meta?.channel !== 'exterior') {
        this.active = null;
        this.next = this.now + GAP;
      } else {
        const a = this.active, b = a.bus;
        const stillHere = ['dwell','closing'].includes(b.state) && b.curStop === a.stopId && visit(b) === a.visit;
        if (!stillHere) a.departedAt ??= this.now;
        const tail = a.departedAt != null && this.now - a.departedAt < 2.5 && inRange(b, 20);
        if (inRange(b, LEAVE_RANGE) && (stillHere || tail)) return;
        this.leave(); this.next = this.now + GAP;
      }
    }
    if (this.now < this.next || this.now < this.scanAt) return;
    this.scanAt = this.now + PERIOD;
    let best = null;
    for (const b of G.traffic.buses) {
      // Shortlist live, boardable visits. No terminal, fake stop, recalled door or PA for a full bus.
      if (!stopped(b) || b.curStop == null || b._reopened || (b.dwell ?? 0) > MAX_AGE
          || (b.passengers?.length ?? 0) >= (b.capacity ?? Infinity)
          || Math.abs(b.x - p.x) > RANGE + 12 || Math.abs(b.z - p.z) > RANGE + 12 || !sameLevel(p,b)) continue;
      const v = visit(b);
      if (this.heard.get(b) === v) continue;
      const slots = b.geo?.stopAt, line = b.line || G.city.lines[b.lineId];
      if (!slots?.length || upcomingBusSlot(b)?.stopId !== b.curStop || !line || (!line.loop && b.stopIdx >= slots.length - 1)) continue;
      const d = distance(p,b.doorWorldPos(0));
      if (d > RANGE || (best && (d > best.d || d === best.d && b.id >= best.bus.id))) continue;
      const stop = G.city.stops[b.curStop];
      if (stop) best = {bus:b,visit:v,d,line,stop,stopId:b.curStop,
        destination:line.loop ? '' : G.city.stops[slots.at(-1).stopId]?.name};
    }
    if (!best) return;
    // Lower volume with distance; the browser speech driver receives this gain for this utterance.
    const {bus, line, stop, destination, d} = best;
    const gain = Math.max(.18, .9 / (1 + (d / 14) ** 2));
    if (!ann.announceArriveExterior(line.name, destination, line, stop, {
      platform: true, gain, rev: !!bus.rev,
      isValid: () => !G.paused && inRange(bus,LEAVE_RANGE) && ['dwell','closing'].includes(bus.state)
        && bus.curStop === best.stopId && visit(bus) === best.visit,
    })) return;
    this.heard.set(bus,best.visit);
    this.active = best;
  }
}
