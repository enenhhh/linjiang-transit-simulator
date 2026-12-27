// 城市通只读服务。预报来自模拟车辆的路线坐标，不是假定下一圈或将回库车算成班次。
export function isPublicBus(bus) {
  return !!bus && !bus.dead && bus.inService !== false &&
    !['layover', 'parked', 'driver_walk', 'deadhead', 'return', 'returning'].includes(bus.state);
}

export function busSnapshot(bus, typeName) {
  const at = bus.geo?.stopAt;
  const idx = Math.max(0, bus.stopIdx || 0);
  const slot = at?.[bus.geo?.loop ? idx % at.length : idx];
  return {
    departure: bus.opsTrip?.plannedDeparture ?? bus.opsTrip?.departure,
    id: bus.id, fleetId: bus.fleetId, typeKey: bus.typeKey, typeName, wrapId: bus.wrapId, lineId: bus.lineId,
    x: bus.x, z: bus.z, h: bus.h, v: bus.v, s: bus.s, rev: !!bus.rev, stopIdx: bus.stopIdx,
    nextStopId: slot?.stopId, courseStops: at, courseLength: bus.geo?.length, courseLoop: bus.geo?.loop,
    curStop: bus.curStop, state: bus.state, dwell: bus.dwell, doorT: bus.doorT,
    inService: bus.inService, dead: bus.dead,
  };
}

export function stopPredictions(buses, line, reverse, geo, stopId) {
  if (!geo?.stopAt?.some(slot => slot.stopId === stopId)) return [];
  const arrivals = [];
  for (const bus of buses) {
    if (!isPublicBus(bus) || String(bus.lineId) !== String(line.id) || !!bus.rev !== !!reverse || !Number.isFinite(bus.s)) continue;
    const at = bus.courseStops ?? geo.stopAt, n = at.length, length = bus.courseLength ?? geo.length;
    const loop = (bus.courseLoop ?? geo.loop ?? line.loop) && length > 0;
    const first = Math.max(0, Math.floor(bus.stopIdx || 0));
    for (let k = 0; k < n; k++) {
      const raw = first + k;
      if (!loop && raw >= n) break;
      const slot = at[raw % n];
      const s = slot.s + (loop ? Math.floor(raw / n) * length : 0);
      if (slot.stopId !== stopId || !Number.isFinite(s) || s < bus.s - 16) continue;
      const dist = Math.max(0, s - bus.s);
      const atStop = k === 0 && bus.curStop === stopId && bus.state === 'dwell';
      const closing = k === 0 && bus.curStop === stopId && bus.state === 'closing';
      const v = Math.max(4.5, Math.min(13, Math.abs(bus.v) || 7));
      const sec = atStop ? 0 : closing ? 2 : dist / v + k * 14 + (bus.state === 'dwell' ? Math.max(0, 8 - (bus.dwell || 0)) : 0);
      if (sec <= 3600) arrivals.push({ bus, dist, sec, ahead: k + (atStop || closing ? 0 : 1), atStop, closing });
      break;
    }
  }
  return arrivals.sort((a, b) => a.sec - b.sec || a.dist - b.dist);
}

const DAY = 86400;
const modDay = (value) => (value % DAY + DAY) % DAY;
export function serviceClock(sec) {
  if (!Number.isFinite(sec)) return '—';
  const t = modDay(Math.floor(sec));
  return String(Math.floor(t / 3600)).padStart(2, '0') + ':' + String(Math.floor(t / 60) % 60).padStart(2, '0');
}

export function timetableView(raw, now) {
  const times = Array.isArray(raw) ? [...new Set(raw.filter(t => Number.isFinite(t) && t >= 0))].sort((a, b) => a - b) : [];
  if (!times.length) return { times, groups: [], next: null };
  const first = times[0], last = times.at(-1);
  let serviceNow = modDay(now);
  if (last >= DAY && serviceNow <= last - DAY) serviceNow += DAY;
  // 不把明天首班冒充成本日下一班。
  const next = times.find(t => t >= serviceNow) ?? null;
  const groups = [];
  for (const at of times) {
    const band = Math.floor(at / 3600);
    if (!groups.length || groups.at(-1).band !== band) groups.push({ band, times: [] });
    groups.at(-1).times.push(at);
  }
  return { times, groups, first, last, next };
}
