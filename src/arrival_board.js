import { loopDirection } from './bus_directions.js';
// 环线驶过最后一站后，在几何里程回零之前，第一站的实际目标里程是「全长 + 第一站里程」。
// 不提前重置 stopIdx：此时若直接改成 0，AI 会把首站当作早已驶过的站。
export function upcomingBusSlot(bus, ahead = 0) {
  const g = bus?.geo, at = g?.stopAt;
  if (!at?.length || bus.inService===false || bus.state === 'layover') return null;
  const raw = Math.max(0, Math.floor(Number(bus.stopIdx) || 0)) + ahead;
  if (raw < at.length) return at[raw];
  if (!(g.loop ?? bus.line?.loop)) return null;
  const slot = at[raw % at.length];
  return { ...slot, s: slot.s + Math.floor(raw / at.length) * (Number(g.length) || at.at(-1).s) };
}

// 车内 LED 只由交通系统写入。乘车视角、车外视角、模型重新加载后都读取同一份按铃状态。
export function busInteriorText(city, bus, rider) {
  const cur = city.stops[bus.curStop];
  if (bus.state === 'dwell' && cur) return cur.name + ' 到了 · 请留意车门';
  const nx = upcomingBusSlot(bus);
  if (!nx) return '本线路服务已结束';
  const bell = rider?.bus === bus && rider.bellFor === nx.stopId;
  return '下一站：' + (city.stops[nx.stopId]?.name || '') + (bell ? '  停车请求' : '');
}

// 公交站电子牌使用的轻量到站估算：优先读取当前运营车辆的位置，按行驶距离和前序停站时间估算 ETA。
export function predictStopArrivals(city, buses = []) {
  const out = new Map();
  for (const bus of buses || []) {
    const geo = bus?.geo, stops = geo?.stopAt, line = bus?.line || city?.lines?.[bus?.lineId];
    if (!geo || !Array.isArray(stops) || !stops.length || !line) continue;
    if (bus.dead || bus.inService===false || bus.state === 'layover') continue;
    const n = stops.length, loop = geo.loop ?? line.loop;
    const s = Number(bus.s) || 0;
    const state = bus.state || 'drive', v = Math.max(4.8, Math.min(12, Math.abs(Number(bus.v) || 6.5)));
    const endStop = stops.at(-1)?.stopId;
    const destination = loop ? loopDirection(line, bus.rev) || '环线' : (city.stops[endStop]?.name || '终点站');
    for (let ahead = 0; ahead < Math.min(4, n); ahead++) {
      const slot = upcomingBusSlot(bus, ahead);
      if (!slot) break;
      const isCurrent = ahead === 0 && bus.curStop === slot.stopId && ['dwell', 'closing'].includes(state);
      let eta;
      if (isCurrent) {
        eta = state === 'closing' ? Math.max(2, (1 - Math.max(0, Math.min(1, Number(bus.doorT) || 0))) * 18) : 0;
      } else {
        if (slot.s < s - 6) continue;
        const distance = Math.max(0, slot.s - s);
        eta = distance / v + ahead * 13;
        if (ahead > 0 && state === 'dwell') eta += Math.max(0, 9 - (Number(bus.dwell) || 0));
        if (ahead > 0 && state === 'closing') eta += Math.max(0, (1 - (Number(bus.doorT) || 0)) * 1.8);
      }
      if (!Number.isFinite(eta) || eta > 3600) continue;
      let list = out.get(slot.stopId);
      if (!list) out.set(slot.stopId, list = new Map());
      const entry = { lineId: line.id, eta, destination, arrived: isCurrent && state !== 'closing' };
      const prev = list.get(line.id);
      if (!prev || eta < prev.eta) list.set(line.id, entry);
    }
  }
  for (const [stopId, entries] of out) out.set(stopId, [...entries.values()].sort((a, b) => a.eta - b.eta));
  return out;
}
