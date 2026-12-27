// 用实际学校、商圈与铁路设施估算街面活动强度。
const DAY = 86400;
const gaussian = (value, mean, sigma) => Math.exp(-((value - mean) ** 2) / (2 * sigma * sigma));
function eventIntensity(zone, hour, kind, phase = 0) {
  const active = kind === 'workday';
  switch (zone) {
    case 'school':
      return active
        ? Math.max(gaussian(hour, 7.55, 0.46), gaussian(hour, 16.65, 0.65), 0.58 * gaussian(hour, 18, 0.55))
        : 0;
    case 'mall':
      return (
        (active ? 0.31 : 1) *
        Math.max(0.84 * gaussian(hour, 11.6, 1.4), gaussian(hour, 15, 1.7), 0.94 * gaussian(hour, 19.4, 1.4))
      );
    case 'hsr':
      return Math.min(
        1.45,
        0.17 +
          (active ? 0.81 : 0.68) * Math.max(gaussian(hour, 8, 1.15), gaussian(hour, 17.85, 1.35)) +
          0.98 * phase
      );
    case 'hub':
      return (
        0.12 +
        0.67 * Math.max(gaussian(hour, 8, 1.2), gaussian(hour, 17.65, 1.3)) +
        0.21 * gaussian(hour, 13, 2)
      );
    default:
      return 0;
  }
}
// 场所热度只影响附近街道表现。所有乘客，包括到站旅客，统一由用地出行模型生成。
export class FlowEvents {
  constructor(demand) {
    this.sites=[];
    for(const z of demand.zones||[]) {
      const zone=z.kind==='rail'?(z.hubId==='hsr'?'hsr':'hub'):
        z.kind==='school'||z.kind==='mall'?z.kind:null;
      if(zone && (z.kind==='rail'||z.mass>=18000))this.sites.push({x:z.x,z:z.z,zone});
    }
  }
  sample(demand, time) {
    const day = Math.floor(time / DAY),
      hour = time / 3600 - day * 24,
      kind = demand.dayKind(day);
    let peak = 0;
    for (const arrival of demand.railArrivals?.(day) || []) {
      if (arrival.hubId !== 'hsr') continue;
      const phase = (time - arrival.firstExit) / arrival.spread;
      if (phase >= 0 && phase < 1) {
        peak += Math.sin(Math.PI * phase);
      }
    }
    this.levels = {};
    for (const zone of ['school', 'mall', 'hsr', 'hub'])
      this.levels[zone] = eventIntensity(zone, hour, kind, peak);
    return hour;
  }
  nearby(x, z, radius) {
    let best = null,
      score = 0.09;
    for (const site of this.sites) {
      const level = this.levels?.[site.zone] || 0;
      if (level < 0.1) continue;
      const distance = Math.hypot(site.x - x, site.z - z),
        influence = Math.min(level, 1) * (1 - distance / radius);
      if (influence > score) {
        score = influence;
        best = { ...site, strength: Math.min(1, influence * 1.4) };
      }
    }
    return best;
  }
 }
