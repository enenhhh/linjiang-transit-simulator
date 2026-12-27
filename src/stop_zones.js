import { displayStopLines } from './bus_line_order.js';
import { loopDirection } from './bus_directions.js';

// 一条线路只归属于一个实体站台上的一个候车区。不能按站名分组：马路另一侧
// 可能恰好同名、同线路，甚至是这边所有始发线路的下客站。
const cache = new WeakMap();
const colors = ['#095b98', '#007260', '#964818'];

// 12 米车长 + 3.5 米安全余量，留够两个普通车同时进站的空间。三分区和
// BRT 在原有站台长度内布置，车长不够时由泊位分配器顺序放行。
export function zonePitch(st) {
  return !st.brt && !st.compactQueueZones && st.lines?.length > 5 && st.lines.length <= 10 ? 15.6 : 7.8;
}
export function stopExtent(st) {
  return Math.floor(((st.lines?.length || 1) - 1) / 5) * zonePitch(st) / 2;
}

export function stopDirection(st, line, allStops) {
  const rev = !line.stops?.includes(st.id) && !!line.stopsBack?.includes(st.id);
  const seq = rev ? line.stopsBack : line.stops;
  const drop = !line.loop && seq?.at(-1) === st.id;
  return { rev, drop, destination: drop ? '终点 · 只下客' : loopDirection(line, rev) || allStops?.[seq?.at(-1)]?.name || '' };
}

export function stopZones(city, st) {
  let map = cache.get(city);
  if (!map) cache.set(city, map = new WeakMap());
  if (map.has(st)) return map.get(st);
  const served = displayStopLines(st, id => city.lines?.[id]);
  const board = [], alight = [];
  for (const l of served) (stopDirection(st, l).drop ? alight : board).push(l.id);
  const ids = board.concat(alight), count = Math.max(1, Math.ceil(ids.length / 5));
  const separate = count === 2 && board.length >= 3 && board.length <= 5 && alight.length >= 3 && alight.length <= 5;
  const hub = !!st.terminal || /公交总站|公交枢纽|公交场站/.test(st.name);
  const zones = [], byLine = new Map(), drop = new Set(alight), pitch = zonePitch(st);
  for (let i = 0, used = 0; i < count; i++) {
    // 六条线分成三三，而不是五一。能分开的上下客分设站牌，混合站逐行标注。
    const size = separate && !i ? board.length : Math.ceil((ids.length - used) / (count - i));
    const lines = ids.slice(used, used + size); used += size;
    const unload = !!lines.length && lines.every(l => drop.has(l)), code = String.fromCharCode(65 + i);
    const label = unload ? '下客区' : count > 1 || hub ? code + '区' : '';
    const color = unload ? '#505d6e' : colors[i % colors.length], along = ((count - 1) / 2 - i) * pitch;
    const zone = { index: i, count, along, pitch, lines, label, code, hub, unload, drop, color };
    zones.push(zone);
    for (const id of lines) byLine.set(id, zone);
  }
  const result = { zones, byLine, drop, hub, boardable: board.length, split: count > 1 };
  map.set(st, result);
  return result;
}

export function stopBoards(city, stops) {
  return stops.flatMap(st => stopZones(city, st).zones.map(zone => ({
    id: st.id, name: st.name, oneWay: st.oneWay, lines: zone.lines, zone
  })));
}

// 同一站台共用线路里程基点；只移动停车中心，而非更改站序、站点坐标或班次。
// 无轨车须对准上杆板，BRT 须从屏蔽栏开口上下车，短街段必须留出路口净空。
export function zoneBerth(city, st, lineId, front = 4.5) {
  if (!st || st.lines?.length <= 5 || city.lines?.[lineId]?.trolley) return 0;
  const zone = stopZones(city, st).byLine.get(lineId);
  if (!zone || zone.drop.has(lineId) || !Number.isFinite(st.s)) return 0;
  const edge = city.edges?.[st.edge];
  if (!edge || edge.gradeSep || edge.ramp || !city.usableLength) return 0;
  const ahead = city.usableLength(edge) - st.s;
  if (Math.min(st.s, ahead) < 15) return 0;
  const target = st.brt ? 3 + 6 * Math.round((zone.along - 3) / 6) : zone.along;
  return Math.min(ahead - 14, Math.max(14 - st.s, target - front));
}

export function zoneOrigin(city, st, lineId) {
  const offset = zoneBerth(city, st, lineId);
  if (!offset) return st;
  return { ...st, s: st.s + offset, x: st.x + offset * Math.sin(st.h), z: st.z + offset * Math.cos(st.h), offset };
}

// Retain the previously published terminal-duty allowance if an infill station
// was already a terminal for an existing line. This affects the timetable
// estimate only; all live driving and door alignment still use zoneOrigin.
export function retainedDutyOrigin(city, st, lineId) {
  if(!st?.retainedDutyLines?.includes(lineId))return zoneOrigin(city,st,lineId);
  const original={...st,lines:st.retainedDutyLines,compactQueueZones:false};
  return zoneOrigin(city,original,lineId);
}
