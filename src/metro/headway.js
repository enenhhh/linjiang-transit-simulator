// 地铁发车间隔：纯函数，不依赖布局和 three。设置页和运营层（MetroOps）共用，保证“设置页上写的间隔”就是“开起来的间隔”。
// 修复轮 2（B03 / S15）：以前设置页显示名义间隔（早高峰 3.5 分），而全网早高峰需要 69 列车、上限只有 50 列，
// 实际间隔被拉长到 5–7.5 分钟。现在按全线网配车需求另留余量，两处都用 effectiveHeadways() 计算。

/** 名义发车间隔（秒）：高峰 3.5–4 分、平峰 6 分、夜间 9 分（4、5 号线客流较小，间隔放大） */
export function headwayAt(hour, lineId) {
  const h = ((hour % 24) + 24) % 24, minor = lineId === 4 || lineId === 5;
  if (lineId === 10) return ((h >= 7 && h < 9.5) || (h >= 17 && h < 19.5)) ? 360 : (h >= 9.5 && h < 17) ? 480 : 600;
  // 7–9 号线按 5 / 7 / 8 / 10 分钟配置独立车队，平峰不分摊老线路资源。
  if (lineId === 7 || lineId === 8 || lineId === 9) {
    if ((h >= 7 && h < 9.5) || (h >= 17 && h < 19.5)) return 300;
    if (h >= 9.5 && h < 17) return 420;
    return h >= 5.5 && h < 22.5 ? 480 : 600;
  }
  let m;
  if (h >= 7 && h < 9.5) m = minor ? 5 : (lineId === 3 || lineId === 6) ? 4 : 3.5;
  else if (h >= 17 && h < 19.5) m = minor ? 5.5 : 4;
  else if (h >= 9.5 && h < 17) m = minor ? 8 : 6;
  else if ((h >= 5.5 && h < 7) || (h >= 19.5 && h < 22.5)) m = minor ? 9 : 7;
  else m = minor ? 10 : 9;
  return m * 60;
}

/**
 * 各线运行周期（秒）：上下行参考运行时分 + 两端折返。由 MetroOps 的参考运行算出，这里存一份给设置页用
 * （现算要先建轨道布局再跑参考运行，约 1.6 秒，设置页等不起）。`npm test` 会核对它和 MetroOps 的实际值，偏差超过 3% 即失败。
 */
export const METRO_CYCLE_S = {1:3160.75,2:2929.25,3:5122.75,4:2688.25,5:3321,6:3036.5,7:4001.5,8:2729.75,9:3756.25,10:7007.5,11:2109.25,12:1851,13:1675.75};

// The two train pools round up independently; rounding only the sum undercounts
// a train when both patterns need a fraction of a consist.
const airportFastCycle=2762.25;
const trainDemand=(id,cycle,h)=> id===10 && cycle>6000
  ? Math.ceil((cycle-airportFastCycle)/h)+Math.ceil(airportFastCycle/h)
  : Math.ceil(cycle/h);

/** 按所有运营线路的早高峰周转需求配车，另留 4 列给换端、出入库和玩家车。 */
export const METRO_MAX_TRAINS = trainsNeeded(METRO_CYCLE_S, 8) + 4;
const NIGHT_CAP = trainsNeeded(METRO_CYCLE_S, 22.8) + 2;

/**
 * 有效发车间隔。cycles：{线路号: 运行周期秒}（对象或 Map）；全网所需列车数超过 maxTrains 时各线按比例减车、间隔相应拉长。
 * 返回 Map(线路号 → 秒)。
 */
export function effectiveHeadways(cycles, maxTrains, hour) {
  const ent = cycles instanceof Map ? [...cycles.entries()] : Object.entries(cycles).map(([k, v]) => [+k, v]);
  let tot = 0; const need = new Map();
  for (const [id, cyc] of ent) { const n = trainDemand(id,cyc,headwayAt(hour,id)); need.set(id, n); tot += n; }
  const k = tot > maxTrains ? maxTrains / tot : 1;
  const out = new Map();
  for (const [id, cyc] of ent) { const n = Math.max(2, Math.floor(need.get(id) * k)); out.set(id, Math.max(headwayAt(hour, id), cyc / n)); }
  return out;
}

/** 全网需要的列车数（不受上限约束时） */
export function trainsNeeded(cycles, hour) {
  let tot = 0;
  for (const [id, cyc] of (cycles instanceof Map ? cycles.entries() : Object.entries(cycles))) tot += trainDemand(+id,cyc,headwayAt(hour,+id));
  return tot;
}

/** 地铁驾驶里按时段取的列车上限：夜间按各线周期重新核算，另留 2 列余量 */
export const metroDriveCap = (period) => (period === 'night' ? NIGHT_CAP : METRO_MAX_TRAINS);

/** 设置页显示用：某条线在某个时刻的有效间隔（秒） */
export function setupHeadway(lineId, hour, maxTrains = METRO_MAX_TRAINS, cycles = METRO_CYCLE_S) {
  return effectiveHeadways(cycles, maxTrains, hour).get(lineId) ?? headwayAt(hour, lineId);
}
