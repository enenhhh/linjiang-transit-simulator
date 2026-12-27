// 可进入地标的局部坐标、入口、楼面高度与步行边界。
import { towerScale } from '../skyline.js';

const LANDMARKS = {
  tv: [
    '凤凰山电视塔',
    '166 米环景厅 · 171 米云端咖啡',
    [
      ['塔下接待厅', 0.84],
      ['环景厅', 166.05],
      ['云端咖啡', 171.46],
    ],
  ],
  pagoda: [
    '文峰塔',
    '七层木构楼阁 · 旋梯登塔',
    ['山门', '江帆', '城阙', '望桥', '听风', '栖霞', '揽江'].map((name, index) => [
      name,
      2.04 + 7.6 * index - 0.175 * index * (index - 1),
    ]),
  ],
  mall: [
    '万象城',
    '购物长廊 · 书店 · 屋顶花园',
    [
      ['购物长廊', 0.23],
      ['临江书房', 12.12],
      ['屋顶花园', 42.84],
    ],
  ],
  mall2: [
    '国贸中心',
    '商务大堂 · 会议室 · 高空会客厅',
    [
      ['商务大堂', 0.23],
      ['江景会议室', 17.4],
      ['高空会客厅', 34.25],
    ],
  ],
};
export const visitDestinations = Object.entries(LANDMARKS).map(([id, [name, note]]) => ({
  name,
  note,
  request: { visit: id },
}));
const visitCache = new WeakMap();
export function visitSites(city) {
  if (visitCache.has(city)) return visitCache.get(city);
  const sites = [];
  for (const landmark of city.landmarks || []) {
    if (!Object.hasOwn(LANDMARKS, landmark.id)) continue;
    const id = landmark.id,
      [name, note, levels] = LANDMARKS[id],
      tv = id === 'tv',
      wood = id === 'pagoda',
      shop = id === 'mall',
      rot = (landmark.rot || 0) + (tv ? -Math.PI / 12 : wood ? Math.PI / 8 : 0),
      offset = tv || wood ? 0 : landmark.d / 2 + 16,
      cos = Math.cos(rot),
      sin = Math.sin(rot),
      centerX = landmark.x + offset * sin,
      centerZ = landmark.z + offset * cos,
      front = tv ? 17.4 : wood ? 9.24 : shop ? 18.12 : 14.4;
    sites.push({
      id,
      lm: landmark,
      name,
      note,
      levels,
      tv,
      wood,
      shop,
      rot,
      c: cos,
      s: sin,
      x: centerX,
      z: centerZ,
      front,
      offset,
      point: (localX, localZ) => ({
        x: centerX + cos * localX + sin * localZ,
        z: centerZ - sin * localX + cos * localZ,
      }),
      local: point => ({
        x: cos * (point.x - centerX) - sin * (point.z - centerZ),
        z: sin * (point.x - centerX) + cos * (point.z - centerZ),
      }),
    });
  }
  for (const highrise of city.skyline?.sites || []) {
    const { rot: rot, x: centerX, z: centerZ } = highrise,
      cos = Math.cos(rot),
      sin = Math.sin(rot);
    sites.push({
      ...highrise,
      lm: highrise,
      c: cos,
      s: sin,
      offset: 0,
      point: (localX, localZ) => ({
        x: centerX + cos * localX + sin * localZ,
        z: centerZ - sin * localX + cos * localZ,
      }),
      local: point => ({
        x: cos * (point.x - centerX) - sin * (point.z - centerZ),
        z: sin * (point.x - centerX) + cos * (point.z - centerZ),
      }),
    });
  }
  visitCache.set(city, sites);
  return sites;
}
export function visitSpawn(world, id) {
  const site = visitSites(world.city).find(candidate => candidate.id === id);
  if (!site) return null;
  const point = site.point(0, site.wood ? 24 : site.front + (site.highrise ? 8 : 10));
  return world.inWater(point.x, point.z, 1) ||
    world.pushOutLots(point.x, point.z, 0.5).hit ||
    world.pushOutMetro(point.x, point.z, 0.5).hit
    ? null
    : {
        ...point,
        h: site.rot + Math.PI,
        y: world.groundY(point.x, point.z),
        name: site.name,
        kind: 'visit',
        visit: id,
        detail: '正对入口 · 走近后选择进入',
      };
}
export function entryHeight(site, x, z) {
  return site.wood && Math.abs(x) < 2.6 && z >= 9 && z < 20
    ? 0.14 + 1.9 * Math.min(1, (20 - z) / 5)
    : site.tv && Math.abs(x) < 3.4 && z >= 17 && z < 20
      ? 0.17 + 0.67 * Math.min(1, (20 - z) / 2.2)
      : site.tv
        ? 0.17
        : 0.13;
}
export function entryBlocked(site, x, z, pad) {
  if (site.wood)
    return (
      Math.hypot(x, z) < 10 + pad ||
      ((Math.abs(x) > 2.45 || z < 0) &&
        Math.abs(x * site.c + z * site.s) < 13 + pad &&
        Math.abs(z * site.c - x * site.s) < 13 + pad)
    );
  if (site.tv) {
    if (Math.hypot(x, z) < 18 + pad && !(z >= site.front + pad && Math.abs(x) < 3.35)) return true;
    const worldX = x * site.c + z * site.s,
      worldZ = z * site.c - x * site.s;
    for (let side = 0; side < 4; side++) {
      const angle = (side * Math.PI) / 2 - 0.48;
      if (Math.hypot(worldX - 18 * Math.cos(angle), worldZ - 18 * Math.sin(angle)) < 4.55 + pad) return true;
    }
    return false;
  }
  const depth = z + site.offset;
  return (
    (Math.abs(x) < site.lm.w / 2 + pad && Math.abs(depth) < site.lm.d / 2 + pad) ||
    (site.shop
      ? Math.hypot(x, z + 16) < 34 + pad
      : Math.abs(x) < 31 + pad && z < 14.4 + pad && z > -19 - pad) ||
    (Math.abs(x) < 17.6 + pad && z < site.front + pad && z > 0)
  );
}
export function floorPlan(site, index) {
  const height = site.levels[index][1],
    shop = site.shop && index === 2,
    radius = site.wood
      ? (10 - index * 0.9) * Math.cos(Math.PI / 8) - 0.38
      : site.tv
        ? index === 2
          ? 17.35
          : 16.82
        : 0,
    o = site.highrise ? (site.w * towerScale(site, index)) / 2 - 0.38 : site.shop ? 16.4 : 21,
    a = site.highrise ? (site.d * towerScale(site, index)) / 2 - 0.38 : site.shop ? 12 : 12.8;
  return {
    s: site,
    i: index,
    h: height,
    out: shop,
    radius,
    width: o,
    depth: a,
    head: site.highrise
      ? index
        ? 3.65
        : 5.65
      : site.wood
        ? 6.28 - index * 0.35
        : site.tv
          ? index === 0
            ? 4.74
            : 4.44
          : shop
            ? 10
            : 5.1,
    front: radius || a,
    core: site.wood ? 1.96 : 2.45,
    blocks: [],
  };
}
export function insidePlan(plan, x, z, pad = 0.32) {
  if (
    (plan.radius
      ? Math.hypot(x, z) > plan.radius - pad
      : Math.abs(x) > plan.width - pad || Math.abs(z) > plan.depth - pad) ||
    (plan.s.wood
      ? Math.hypot(x, z) < plan.core + pad
      : Math.abs(x) < 2.6 + pad && Math.abs(z) < plan.core + pad)
  )
    return false;
  for (const block of plan.blocks) {
    const dx = x - block.x,
      dz = z - block.z;
    if (
      Math.abs(dx * block.c - dz * block.s) < block.hw + pad &&
      Math.abs(dx * block.s + dz * block.c) < block.hd + pad
    )
      return false;
  }
  return true;
}
export function moveInside(plan, start, targetX, targetZ, pad = 0.32) {
  let px = start.x,
    pz = start.z;
  const steps = Math.max(1, Math.ceil(Math.hypot(targetX - px, targetZ - pz) / 0.14)),
    stepX = (targetX - px) / steps,
    stepZ = (targetZ - pz) / steps;
  for (let i = 0; i < steps; i++) {
    if (insidePlan(plan, px + stepX, pz + stepZ, pad)) {
      px += stepX;
      pz += stepZ;
      continue;
    }
    if (insidePlan(plan, px + stepX, pz, pad)) {
      px += stepX;
    }
    if (insidePlan(plan, px, pz + stepZ, pad)) {
      pz += stepZ;
    }
  }
  return { ...plan.s.point(px, pz), blocked: Math.hypot(px - targetX, pz - targetZ) > 0.002 };
}
