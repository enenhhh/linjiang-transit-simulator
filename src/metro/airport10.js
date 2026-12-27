// 10 号线快车与普车共用六座大站的站台；区间采用双向各一股越行线。
export const AIRPORT_LINE = 10;
export const AIRPORT_FAST_NAMES = Object.freeze(['科教园', '西环路', '西江', '清风新村', '万象城', '机场航站楼']);
// 10 号线两端大站间最短也有 1.76 km 可用于越行。用 300 m 的缓和曲线
//（原为 160 m）消除分合流两端的曲率跳变，限速仍由实际轨道和 ATP 计算。
// 进路锁使用同一个长度，列尾未出岔区时不能放行下一列车。
export const BYPASS_FAN = 300;
export const BYPASS_OFFSET = 9.5;
export function bypassRanges(stops) {
  const fast = stops.filter(q => AIRPORT_FAST_NAMES.includes(q.S.name));
  return fast.slice(1).map((r,i) => ({ a: fast[i].s + 335, b: r.s - 335, index:i })).filter(r => r.b-r.a >= BYPASS_FAN*2+120);
}
export function bypassGap(s, r) {
  const u = Math.max(0, Math.min(1, (s-r.a)/BYPASS_FAN, (r.b-s)/BYPASS_FAN));
  return BYPASS_OFFSET * u*u*u * (10 + u * (-15 + 6*u));
}
