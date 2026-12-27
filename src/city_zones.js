// 片区 → 功能区（zones，用于客流与站名）、道路风貌（styleEdge）
import { BOUNDS, DISTRICTS, PLACE_NAMES, LANDMARKS, OUTER } from './city_plan.js';

export const ZONE_OF = { O: 'residential', C: 'cbd', V: 'cbd', S: 'station', U: 'school', R: 'residential', H: 'hospital', I: 'industrial', E: 'mall', M: 'mall', A: 'park', P: 'park', T: 'park', N: 'residential' };

// 功能区：地标（小半径专属站名）+ 片区内 700m 网格采样点（各取 3 个地名）+ 外围
export function buildZones(raster) {
  const zs = [];
  for (const l of LANDMARKS) zs.push({ x: l.x, z: l.z, r: 300, type: l.zone, names: l.stop.slice(), landmark: l.id, ch: null });
  const pools = {};
  const takeName = (ch) => {
    const key = PLACE_NAMES[ch] ? ch : 'R';
    const P = PLACE_NAMES[key], S = PLACE_NAMES[key + 'S'];
    pools[key] = (pools[key] || 0);
    const k = pools[key]++;
    if (!S) return P[k % P.length] + (k >= P.length ? ['东', '西', '南', '北', '中'][Math.floor(k / P.length - 1) % 5] : '');
    return P[k % P.length] + S[(k * 7 + Math.floor(k / P.length)) % S.length];
  };
  const G = 700;
  for (let x = -7000; x <= 7000; x += G) for (let z = -6300; z <= 6900; z += G) {
    const D = raster.district(x, z); if (!D || D.suburb) continue;
    zs.push({ x, z, r: 480, type: ZONE_OF[D.ch] || 'residential', names: [takeName(D.ch), takeName(D.ch), takeName(D.ch)], ch: D.ch, district: D.id });
  }
  // 先保留旧核心的采样顺序和名称池序列，再追加边界内的新片区。
  for (let x = Math.ceil(BOUNDS.minX / G) * G; x <= BOUNDS.maxX; x += G) for (let z = Math.ceil(BOUNDS.minZ / G) * G; z <= BOUNDS.maxZ; z += G) {
    const D = raster.district(x, z); if (!D) continue;
    if (!D.suburb && x >= -7000 && x <= 7000 && z >= -6300 && z <= 6900) continue;
    const names = D.suburb && D.name ? [D.name, D.name + '社区', D.name + '路口'] : [takeName(D.ch), takeName(D.ch), takeName(D.ch)];
    zs.push({ x, z, r: 480, type: ZONE_OF[D.ch] || 'residential', names, ch: D.ch, district: D.id });
  }
  for (const o of OUTER) zs.push({ ...o, names: o.names.slice(), ch: 'X' });
  return zs;
}

// 道路风貌：按片区设定车道宽、人行道、中央绿带、骑楼/底商、行道树、路灯样式、路边停车
export function styleEdge(e, o, rnd) {
  const ch = o.ch;
  e.ch = ch || null;
  e.sw = 6; e.style = 'res'; e.tree = 0; e.treeGap = 11; e.lamp = e.cls === 'arterial' ? 'double' : e.cls === 'secondary' ? 'single' : 'short';
  if (o.bridgeName) { e.bridge = { name: o.bridgeName, type: o.bridgeType }; e.sw = 3; e.style = 'bridge'; e.tree = -1; e.lamp = 'bridge'; return; }
  if (e.cls === 'arterial') { e.sw = 7; e.tree = 0; e.treeGap = 10; }
  if (ch === 'O') {
    e.style = 'old';
    if (e.cls === 'branch') { e.laneWidth = 2.75; e.sw = 3; e.rough = rnd() < 0.7; e.tree = rnd() < 0.5 ? -1 : 2; e.treeGap = 12; e.lamp = 'lantern'; e.parking = false; }
    else { e.sw = 5; e.arcade = rnd() < 0.75; e.tree = 3; e.treeGap = 12; e.lamp = 'lantern'; }
    if (e.cls === 'secondary' && !o.coarse) e.arcade = true;
  } else if (ch === 'C' || ch === 'V' || ch === 'S') {
    e.style = 'cbd'; e.sw = e.cls === 'branch' ? 5 : 8; e.tree = 2; e.treeGap = 11; e.shopfront = true;
    if (e.cls !== 'branch') e.lamp = e.cls === 'arterial' ? 'double' : 'modern';
  } else if (ch === 'N' || ch === 'T' || ch === 'E') {
    e.style = 'new'; e.sw = 6.5; e.tree = 1; e.treeGap = 10;
    if (o.boulevard) { e.median = 5; e.greenMedian = true; e.lamp = 'modern'; }
    if (e.cls === 'arterial') e.median = 6;
  } else if (ch === 'I') {
    e.style = 'ind'; e.sw = 4; e.tree = 3; e.treeGap = 12; e.lamp = 'single';
    if (e.cls === 'secondary') e.laneWidth = 3.5;
  } else if (ch === 'U') {
    e.style = 'uni'; e.sw = 6; e.tree = 4; e.treeGap = 10;
  } else if (ch === 'P' || ch === 'A' || ch === 'M') {
    e.style = 'park'; e.sw = 7; e.tree = 2; e.treeGap = 10; e.lamp = 'modern';
  } else {
    e.style = 'res'; e.sw = e.cls === 'branch' ? 4.5 : 6; e.tree = e.cls === 'branch' ? (rnd() < 0.5 ? 4 : 0) : 0; e.treeGap = 10 + rnd() * 2;
  }
  if (e.cls === 'branch' && e.style !== 'old') { e.rough = rnd() < 0.12; e.parking = rnd() < 0.45; }
  if (e.cls === 'arterial' && o.coarse && (ch === 'R' || ch === 'H')) e.shopfront = rnd() < 0.5;
  if (o.skelBoulevard && e.cls === 'arterial') { e.median = 6; e.greenMedian = true; e.lamp = 'modern'; }
}

export { DISTRICTS };
