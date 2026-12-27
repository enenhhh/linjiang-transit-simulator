// 公交总公司位于环城路北侧，距城中公交场站步行可达。导航锚点在楼前广场，
// 不将可步行的雨棚和广场算作碰撞体；最后才置换随机地块，不扰动路网或线路编号。
import { intersectsRailSite } from './rail_hubs.js';
import { depotReservesAt } from './bus_depot_layout.js';

export const BUS_HQ_NAME = '临江市公共交通有限公司';
export const HQ_PLOT = { x: 0, z: -17.25, hw: 29, hd: 21 };

export function installBusHeadquarters(city) {
  const stop = city.stops.find(st => st.name === '环城路富民巷口' && st.lines.length && st.z < -1610);
  const e = city.edges[stop?.edge];
  if (!e || e.name !== '环城路' || e.length < 100 || e.gradeSep || !e.sw) return;
  const a = city.nodes[e.a], b = city.nodes[e.b];
  const c = Math.abs(e.dir.x), s = -e.dir.z * Math.sign(e.dir.x);
  const front = HQ_PLOT.z + HQ_PLOT.hd, offset = city.edgeHalfWidth(e) + e.sw + front;
  const x = (a.x + b.x) / 2 - s * offset, z = (a.z + b.z) / 2 - c * offset;
  const hq = {
    id: 'bus-hq', kind: 'busHQ', name: BUS_HQ_NAME,
    aliases: ['公交总公司', '公交公司', '公交总部', '临江公交', '公交集团'],
    x, z, rot: Math.atan2(s, c), w: 52, d: 28, h: 34, res: [[-26, 26], [-37, -9]],
  };
  // 地块随道路旋转，前沿紧贴既有人行道。若路网或场站将来改线，不压占新设施。
  for (let i = -6; i <= 6; i++) for (let j = 0; j <= 9; j++) {
    const u = i * HQ_PLOT.hw / 6, v = front - j * 2 * HQ_PLOT.hd / 9;
    const px = x + c * u + s * v, pz = z - s * u + c * v;
    if (city._roadDist(px, pz) < -.01 || city.water.inWater(px, pz, 12) ||
        city.inLandmark(px, pz, 6) || city.nearMetroEnt(px, pz, 8) ||
        depotReservesAt(city.busDepots, px, pz, 6)) return;
  }
  const overlaps = lot => {
    const dx = lot.x - x, dz = lot.z - z;
    if (Math.abs(dx) > 54 + lot.w + lot.d || Math.abs(dz) > 54 + lot.w + lot.d) return false;
    return intersectsRailSite({
      x: dx * c - dz * s, z: dx * s + dz * c, rot: (lot.rot || 0) - hq.rot, w: lot.w, d: lot.d,
    }, HQ_PLOT, 1);
  };
  if (city.compounds.some(overlaps) || city.plazas.some(overlaps)) return;
  city.buildingLots = city.buildingLots.filter(l => !overlaps(l));
  city.landmarks.push(hq);
  return hq;
}
