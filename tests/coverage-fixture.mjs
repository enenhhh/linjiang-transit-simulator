import { withoutTerminalLinks } from '../tools/terminal_baseline.mjs';
// 九线首版的 313 个方向全部保留。44 条新增普通线与 9 个新增反向环行班次都必须可运行。
import { COVERAGE_BUS_NORTH as north } from '../src/city_coverage_bus_north.js';
import { COVERAGE_BUS_SOUTH as south } from '../src/city_coverage_bus_south.js';

export const baseCount = 162;
export const additions = [...north, ...south];
export const serviceCount = baseCount + additions.length;
export const initialDirections = 313 + 9;
export const expectedDirections = initialDirections + additions.length * 2;
export const oldStopCount = 2771;
// 旧网指纹只扣除新增的环线反程和 1604 白名单末端接驳。内部道路、停站、时刻仍逐项对比。
export function historicalLineTuple(line) {
  const l = withoutTerminalLinks(line);
  return [l.id, l.name, l.legs, l.loop ? [] : l.legsBack, l.stops, l.loop ? [] : l.stopsBack, l.headway];
}
export const firstNorth = north[0]?.name;
export const firstSouth = south[0]?.name;

// 仅用于专门指定旧版 phase 和 _busClock 的兼容性回放。
// 保留所有原阈值和真实道路；有场站的城市以班表而非 phase 为准，另用实车班次做独立断言。
export const fixedPhaseFixture = city => ({...city, busDepots:[], depots:[]});
