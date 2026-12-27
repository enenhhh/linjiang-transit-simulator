// 高架/匝道“桥面重叠”判断（无依赖，渲染与物理共用）。
// 匝道在图上是从主线中心线的节点相切分出去的：分流/合流渐变段里匝道桥面和主线桥面是同一块路面。
// 这一段里：主线外侧护栏必须断开（否则车开不上/开不下匝道），匝道自己的护栏、边线也不能画在主线车道里。
const flagged = new WeakMap();
/** 护栏在匝道口多让出的宽度：12m 公交斜着进出匝道口需要比匝道桥面本身更宽的开口 */
export const RAIL_PAD = 1.4;
/** 哪些立交边附近有“主线+匝道”混在一起的情况（只有这些边才需要逐段细查） */
export function deckMixSet(city) {
  let s = flagged.get(city);
  if (s) return s;
  s = new Set();
  for (const e of city.edges) {
    if (!e || e.removed || !e.ramp) continue;
    const A = city.nodes[e.a], B = city.nodes[e.b];
    const near = city.edgesNear ? city.edgesNear((A.x + B.x) / 2, (A.z + B.z) / 2, e.length / 2 + 30) : city.edges;
    let mixed = false;
    for (const f of near) {
      if (!f || f === e || f.removed || !f.gradeSep || (f.ramp && f.clearanceRank === e.clearanceRank)) continue;
      // 粗筛：两条边的中点相距不远、标高接近
      const C = city.nodes[f.a], D = city.nodes[f.b];
      if (Math.hypot((A.x + B.x - C.x - D.x) / 2, (A.z + B.z - C.z - D.z) / 2) > (e.length + f.length) / 2 + 24) continue;
      if (Math.min(Math.abs(e.y0 - f.y0), Math.abs(e.y0 - f.y1), Math.abs(e.y1 - f.y0), Math.abs(e.y1 - f.y1)) > 4) continue;
      s.add(f.id); mixed = true;
    }
    if (mixed) s.add(e.id);
  }
  flagged.set(city, s);
  return s;
}
/** 点 (x,z,y) 是否落在另一条立交边 f（≠e，且 e/f 至少一条是匝道）的行车道范围内 */
export function insideOtherDeck(city, e, x, z, y, pad = 0.25) {
  if (!deckMixSet(city).has(e.id)) return false;
  const list = city.edgesNear ? city.edgesNear(x, z, 30) : city.edges;
  for (const f of list) {
    if (!f || f === e || f.removed || !f.gradeSep) continue;
    if (!e.ramp && !f.ramp) continue;
    if (e.ramp && f.ramp && e.clearanceRank === f.clearanceRank) continue;
    const A = city.nodes[f.a], dx = x - A.x, dz = z - A.z, al = dx * f.dir.x + dz * f.dir.z;
    if (al < -0.5 || al > f.length + 0.5) continue;
    if (Math.abs(-dx * f.dir.z + dz * f.dir.x) > city.edgeHalfWidth(f) + pad) continue;
    const fy = f.y0 + (f.y1 - f.y0) * Math.max(0, Math.min(1, al / f.length));
    if (Math.abs(fy - y) > 1.6) continue;
    return true;
  }
  return false;
}
