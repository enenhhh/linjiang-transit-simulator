// 楼扶梯的实体剖面（与站内可行走面同一坐标：u 自顶端沿下行方向，水平距离，单位 m）。
// 渲染和碰撞共用数据。楼梯的承重斜板连接梯级的前缘，不是锯齿状的脚下踏面。
export const STAIR_SLAB = .35, ESC_SLAB = .9, ESC_FLAT = 1.2;

export function stairSpec(H, Lr, landing) {
  const N = Math.max(2, Math.round(H / .15));
  const landL = landing ? 2 : 0;
  return { N, rise: H / N, landL, n1: landing ? Math.floor(N / 2) : N, go: (Lr - landL) / N };
}

export function rampSoffit(c) {
  if (c.esc) return u => c.yTop + c.prof(u) - ESC_SLAB;
  const { rise, n1, go, landL } = stairSpec(c.H, c.Lr, c.landing);
  const start = n1 * go, slope = rise / go;
  return u => c.yTop - STAIR_SLAB - slope * (u - Math.min(landL, Math.max(0, u - start)));
}
