// 临江中心及酒店的分层外立面。
import { hex } from './city_geo.js';
import { towerScale } from './skyline.js';

export function buildHighrises(city, walls, glass, lights) {
  const navy = hex('#25455a'),
    gold = hex('#dfb67c'),
    glow = hex('#ffdf96'),
    white = hex('#e7ece2');
  for (const site of city.skyline?.sites || []) {
    const { w: width, d: depthZ, x: centerX, z: centerZ, rot: yaw, tower: isTower, levels: levels } = site,
      count = levels.length,
      cos = Math.cos(yaw),
      sin = Math.sin(yaw),
      point = (localX, localZ) => [
        centerX + cos * localX + sin * localZ,
        centerZ - sin * localX + cos * localZ,
      ],
      box = (geometry, localX, elevation, localZ, w, height, depth, tint) => {
        const [worldX, worldZ] = point(localX, localZ);
        geometry.box(worldX, elevation, worldZ, w, height, depth, yaw, tint);
      },
      glazing = hex(isTower ? '#578aa5' : ['#698797', '#526f7a', '#587e85'][count % 3]),
      trim = isTower ? white : [gold, white, hex('#d7bfa4')][count % 3],
      cuts = isTower ? [0, 30, 60, 88, count] : [0, 10, count];
    for (let tier = 1; tier < cuts.length; tier++) {
      const first = cuts[tier - 1],
        last = cuts[tier],
        scale = towerScale(site, first),
        w = scale * width,
        depth = scale * depthZ,
        base = first ? levels[first][1] - 0.16 : 0,
        top = last === count ? levels[count - 1][1] + 3.86 : levels[last][1] - 0.16;
      box(glass, 0, base, 0, w, top - base, depth, glazing);
      for (let face = 0; face < 4; face++) {
        const angle = yaw + (face * Math.PI) / 2,
          span = face % 2 ? depth : w,
          radius = (face % 2 ? w : depth) / 2,
          panel = (geometry, offset, y, panelWidth, panelHeight, tint, inset = 0.06) => {
            const worldX = centerX + Math.sin(angle) * (radius + inset) + Math.cos(angle) * offset,
              worldZ = centerZ + Math.cos(angle) * (radius + inset) - Math.sin(angle) * offset;
            geometry.panel(worldX, y, worldZ, angle, panelWidth, panelHeight, [0, 0, 1, 1], tint);
          };
        for (let floor = first; floor < last; floor++) {
          panel(walls, 0, levels[floor][1] - 0.14, span, isTower ? 0.5 : 0.84, navy);
          if ((floor + face) % 3 === 0 && floor) {
            panel(
              lights,
              span * (((floor * 17 + face * 7) % 9) - 4) * 0.082,
              levels[floor][1] + 1.1,
              span * 0.13,
              1.57,
              glow
            );
          }
        }
        const divisions = isTower ? 14 : 8;
        for (let i = 0; i <= divisions; i++) {
          const edge = i === 0 || i === divisions,
            offset = (span - 0.65) * (i / divisions - 0.5);
          (!first && !face && Math.abs(offset) < 3.3) ||
            (panel(
              walls,
              offset,
              base,
              edge ? 0.68 : i % 2 ? 0.16 : 0.33,
              top - base,
              edge ? trim : isTower ? white : trim,
              0.14
            ),
            edge && isTower && panel(lights, offset, base, 0.23, top - base, glow, 0.18));
        }
        panel(walls, 0, top - 1.2, span, 1.2, trim, 0.19);
        panel(lights, 0, top - 0.84, span, 0.32, glow, 0.22);
      }
    }
    const roof = levels[count - 1][1] + 3.86;
    if (isTower) {
      for (let i = 0; i < 5; i++) {
        box(walls, 0, roof + i * 2.4, 0, 26 - 2 * i, 2.4, 20 - 2 * i, navy);
        box(lights, 0, roof + i * 2.4 + 1.84, 0, 26.2 - 2 * i, 0.32, 20.2 - 2 * i, glow);
      }
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const x = side * (14 - i * 1.25),
            height = 12 + i * 2.12;
          box(walls, x, roof, 0, 0.74, height, 9, trim);
          box(lights, x, roof + height, 0, 0.76, 0.33, 9.03, glow);
        }
        box(lights, side * 7.75, site.h - 0.9, 0, 0.91, 0.9, 0.91, hex('#ff3b25'));
      }
    } else
      (box(walls, 0, roof, 0, width * 0.62, 2.94, depthZ * 0.58, navy),
        box(lights, 0, roof + 2.35, 0, width * 0.63, 0.28, depthZ * 0.6, glow));
    box(walls, 0, 4.3, depthZ / 2 + 0.67, 13, 0.38, 2.45, navy);
    box(lights, 0, 4.28, depthZ / 2 + 1.91, 13, 0.19, 0.08, glow);
    for (const side of [-1, 1]) box(walls, side * 6, 0, depthZ / 2 + 0.44, 0.66, 4.35, 0.49, trim);
  }
}
