// 车辆—线路适配的共用规则。不依赖 three：城市生成（city_bus.js）、车辆目录（vehicles.js）、
// 交通调度（traffic.js）和站牌贴图（city_tex.js）都用这里的同一套判断，避免“推荐的车被自己的警告否决”。

/** 各长度级的代表尺寸（用于在生成线网时评估“这条线最长能配多长的车”） */
export const BUS_CLASS = {
  8: { length: 8, width: 2.3, wheelbase: 3.9, turnRadius: 7.8 },
  10.5: { length: 10.5, width: 2.5, wheelbase: 5.0, turnRadius: 9.8 },
  12: { length: 12, width: 2.55, wheelbase: 5.9, turnRadius: 11 },
  18: { length: 18, width: 2.55, wheelbase: 5.9, turnRadius: 12, artic: true },
};

/** 以最小转弯半径转弯时，车身内侧（后轴内轮外沿）扫过的半径。铰接车后节再向内切约 0.6 m。 */
export function turnInnerRadius(T) {
  const R = T.turnRadius, L = T.wheelbase;
  return Math.sqrt(Math.max(1, R * R - L * L)) - T.width / 2 - (T.artic ? 0.6 : 0);
}

/**
 * 一处右转是否必须借用对向车道。
 * turn = [cos(偏转角/2), 进口道本向路面宽, 出口道本向路面宽]（宽度含非机动车道，从路缘量到中心线）。
 * 模型：车以最小转弯半径 R 画圆，进口处车身中心距路缘 a、出口处距路缘 b（都不越过中心线），
 * 路口内角顶点必须落在内轮扫掠圆之外：sqrt(((R-a)²+(R-b)²)/2) / cos(θ/2) ≤ R_in。
 * 允许压线 0.6 m 以内不算（现实里公交右转压一点线很常见）。
 */
export function turnNeedsOncoming(T, turn) {
  const R = T.turnRadius, m = T.width / 2 + 0.3;
  const a = Math.min(R, turn[1] - m), b = Math.min(R, turn[2] - m);
  const d = Math.sqrt(((R - a) * (R - a) + (R - b) * (R - b)) / 2) / Math.max(0.2, turn[0]);
  return d > turnInnerRadius(T) + 0.6;
}

/** 这条线上，车型 T 有几处右转必须借对向车道 */
export function tightTurns(T, rs) {
  if (!T || !rs || !rs.turns) return 0;
  let n = 0;
  for (const t of rs.turns) if (turnNeedsOncoming(T, t)) n++;
  return n;
}

/**
 * 按道路条件给出线路可配的最长车型级别：8 / 10.5 / 12。
 * - 单车道支路超过 1.8 km（双向合计）或占全程 15% 以上：8 米级；
 * - 仍有少量单车道支路，或 10.5 米车能比 12 米车少借对向车道：10.5 米级；
 * - 其余：12 米级（18 米铰接车只配给 BRT 走廊，由线路类型决定）。
 */
export function maxBusLengthFor(rs) {
  if (!rs) return 12;
  if (rs.narrowRoadM > 1800 || rs.narrowRatio > 0.15) return 8;
  if (rs.narrowRoadM > 0) return 10.5;
  if (tightTurns(BUS_CLASS[12], rs) > tightTurns(BUS_CLASS[10.5], rs)) return 10.5;
  return 12;
}

// ---------------- 运营时间 ----------------
/** 各类线路的运营时段（小时，24 h 制；跨零点的时段写成 [22.5, 29.5]） */
export const SERVICE_HOURS = {
  normal: [[6, 22.5]], trunk: [[5.5, 23]], feeder: [[6.5, 21.5]], suburb: [[6, 20.5]],
  express: [[6.5, 21]], airport: [[5, 23.5]], night: [[22.5, 29.5]], tourist: [[8.5, 18]],
  community: [[6.5, 21]], bridge: [[7, 9], [17, 19]], brt: [[5.5, 23]],
};
export function serviceHours(line) {
  if (!line) return SERVICE_HOURS.normal;
  if (line.hours) return line.hours;
  return SERVICE_HOURS[line.tier] || SERVICE_HOURS[line.type] || SERVICE_HOURS.normal;
}
/** tod：0–24 的小时数。线路此刻是否在运营时间内 */
export function lineInService(line, tod) {
  if (tod == null || !Number.isFinite(tod)) return true;
  const t = ((tod % 24) + 24) % 24;
  for (const [a, b] of serviceHours(line)) if ((t >= a && t < b) || (t + 24 >= a && t + 24 < b)) return true;
  return false;
}
const hm = (h) => { const x = Math.round((h % 24) * 60); return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
/** 站牌和菜单上显示的运营时间，例如 “06:00-22:30”“07:00-09:00 17:00-19:00” */
export function serviceText(line) { return serviceHours(line).map(([a, b]) => hm(a) + '-' + hm(b)).join(' '); }

// ---------------- 修复轮 3（U17 余）：站名缩写 ----------------
// 站名超过 8 个字的（基本都是“甲路乙路口”式的路口名），在车内下一站显示屏这类窄位置上用缩写；站牌、手机、报站仍用全名。
// 规则依次尝试，缩到 8 个字以内就停：
//   1) 去掉第一条路的通名：“世纪大道杏林北路口” → “世纪杏林北路口”
//   2) 再去掉第二条路名里通名前的方位字：“站南西路站北东路口” → “站南西站北路口”
//   3) 两条路各取前两个字：“中环高架辅路滨江南路口” → “中环滨江路口”
//   4) 总站 / 接驳站类去掉“公交”“地铁”二字：“空港新城地铁接驳站南” → “空港新城接驳站南”
//   5) 还不行就截到 7 个字加“…”
const ROAD_KIND = '(?:高架辅路|大道|大街|路|街|巷|弄|道)';
const JUNCTION = new RegExp(`^(.+?)(${ROAD_KIND})(.+?)(${ROAD_KIND})口$`);
export const STOP_NAME_MAX = 8;
export function shortStopName(name, taken = null) {
  const n = String(name || '');
  if (n.length <= STOP_NAME_MAX) return n;
  const ok = (c) => c.length <= STOP_NAME_MAX && !(taken && taken.has(c));
  const m = JUNCTION.exec(n);
  if (m) {
    const [, a, , b, kb] = m;
    const c1 = a + b + kb + '口'; if (ok(c1)) return c1;
    const b2 = b.length > 2 ? b.replace(/[东西南北中前后新]$/, '') : b;
    const c2 = a + b2 + kb + '口'; if (ok(c2)) return c2;
    const c3 = a.slice(0, 2) + b2.slice(0, 2) + kb + '口'; if (ok(c3)) return c3;
  }
  // 总站 / 接驳站类：去掉“公交”“地铁”二字
  for (const [from, to] of [['公交总站', '总站'], ['地铁接驳站', '接驳站'], ['公交枢纽', '枢纽'], ['地铁站', '站']]) {
    if (n.includes(from)) { const c = n.replace(from, to); if (ok(c)) return c; }
  }
  // 兜底：截断加省略号；和别的站重了就保留最后一个字（通常是方位）
  const t1 = n.slice(0, STOP_NAME_MAX - 1) + '…'; if (!(taken && taken.has(t1))) return t1;
  return n.slice(0, STOP_NAME_MAX - 2) + '…' + n.slice(-1);
}

// ---------------- 修复轮 3（S06）：限高 ----------------
/** 双层车（4.2 m）和无轨电车线路要求的最小限高：车高之上再留 0.3 m */
export const TALL_BUS_CLEARANCE = 4.5;
/** 一款车通过限高路段需要的高度：车高 + 0.3 m 余量；无轨电车按集电杆收起后的高度再加 1 m 架空线 */
export function clearanceNeed(type) { return type ? +(type.height + 0.3 + (type.trolley ? 1.0 : 0)).toFixed(2) : 0; }

// Shared eligibility for optional low-demand compact allocation, not a mandatory
// choice of vehicle. Signal/road safety continues to govern actual driving.
export function compactRoadEligible(line,t){
 const rs=line?.roadStats;
 return !!(t&&rs&&['normal','community','express'].includes(line.type)&&!line.trolley&&
  !['airport','brt'].includes(line.tier)&&!rs.xwayM&&!rs.rampM&&!rs.uturns&&
  (!rs.minLaneWidth||rs.minLaneWidth>=t.width+.75)&&
  (rs.minHeightLimit==null||clearanceNeed(t)<=rs.minHeightLimit)&&!tightTurns(t,rs));
}
