// 凤凰山电视塔：收腰的四道折板在观景台外展开，长短两片羽翼围合塔冠。
// 沿用城市的三批顶点色几何。灯带只留外圈，不封顶，塔身没有逐帧开销。
import { hex } from './city_geo.js';

const uv = [0, 0];
const porcelain = hex('#f2f1e9'), silver = hex('#b0c4c7'), copper = hex('#cb8d47');
const teal = hex('#397885'), warm = hex('#ffce7c'), graphite = hex('#3d5661');

export function phoenixTower(lm, { g, glass, lit }) {
  const { x, z, h } = lm;
  let y = .12, r = 18;
  const band = (mesh, top, radius, color, sides = 12) => {
    mesh.cyl(x, y, z, r, radius, top - y, sides, color, false);
    y = top; r = radius;
  };
  // 基座悬檐、玻璃裙房与塔芯。
  band(g, .8, 18, graphite);
  band(glass, 5.8, 18, teal);
  band(g, 6.3, 18, silver);
  band(glass, 10, 18, hex('#6393a2'));
  band(g, 11, 23, copper);
  band(lit, 11.2, 23, warm);
  band(g, 14, 8, porcelain);
  band(glass, 146, 4.5, hex('#548e9a'));
  // 漏斗状承托结构、双层观景窗和窄灯缝。
  band(g, 164, 16.5, silver);
  band(g, 166, 18, copper);
  band(glass, 170.6, 18.46, teal);
  band(g, 171.4, 18.54, porcelain);
  band(glass, 176, 19, hex('#338fa5'));
  band(lit, 176.6, 19.06, warm);
  band(g, 179, 20, porcelain);
  band(g, 183, 3.5, silver);
  // 细天线改六边截面，根部沉入塔冠坡面，顶端与规划高度一致。
  y = 181.9; r = 7;
  band(glass, 208, 3.9, teal, 6);
  band(g, 229, 1.8, porcelain, 6);
  band(g, 246, 1.15, copper, 6);
  band(g, h - 2, .58, graphite, 6);
  lit.cyl(x, h - 2, z, .58, .38, 2, 6, hex('#ef6451'));

  // 每一羽沿高度改变截面和方向，三角形不依赖背面材质。翼尖只在最外缘嵌一条细光缝。
  function feather(angle, sections) {
    let prev, edge;
    for (const [height, root, outer, half, turn] of sections) {
      const a = angle + turn, c = Math.cos(a), s = Math.sin(a);
      const point = (d, w) => [x + d * c - w * s, height, z + d * s + w * c];
      const tip = half === 0, mid = .3 * root + .7 * outer;
      const ring = [point(root, 0), point(mid, half), point(outer, 0), point(mid, -half)];
      if (prev) {
        const colors = [silver, copper, porcelain, porcelain];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4, u = i === 1 || i === 2 ? 1 : -1, v = i < 2 ? 1 : -1;
          const hint = [u*c - v*s, 0, u*s + v*c];
          if (tip) g.tri(prev[i], prev[j], ring[0], uv, uv, uv, colors[i], hint);
          else g.quad(prev[i], prev[j], ring[j], ring[i], uv, uv, uv, uv, colors[i], hint);
        }
      }
      if (height >= 179) {
        const next = [point(outer + .03, -.13), point(outer + .03, .13)];
        if (edge && tip) lit.tri(edge[0], edge[1], ring[0], uv, uv, uv, warm, [c, 0, s]);
        else if (edge) lit.quad(edge[0], edge[1], next[1], next[0], uv, uv, uv, uv, warm, [c, 0, s]);
        edge = next;
      }
      prev = ring;
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (lm.rot || 0) + i * Math.PI / 2;
    feather(a, [
      [.12, 13, 22.5, 4.5, -.48], [57, 6, 12, 2.9, -.29], [101, 4.5, 7.9, 2.3, -.11],
      [137, 4, 10.8, 2.8, .05], [161, 9, 18.5, 4.4, .2], [179, 16, 23.5, 4, .35],
      [196, 22, 26, 2.5, .49], [212, 30, 30, 0, .62],
    ]);
    feather(a + .36, [[177, 12, 18.4, 3.2, .25], [199, 24, 24, 0, .42]]);
  }
  // 把窗梃分别贴于十二边形的棱和面心。用平面而非每根建一个盒子。
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12, c = Math.cos(a), s = Math.sin(a);
    const scale = i % 2 ? Math.cos(Math.PI / 12) : 1, w = i % 2 ? .115 : .22;
    const point = (d, h, offset) => [x + c*(d*scale + .08) - s*offset, h, z + s*(d*scale + .08) + c*offset];
    for (const [bottom, top, endRadius] of [[.8, 10, 18], [166, 176, 19]]) {
      g.quad(point(18, bottom, -w), point(18, bottom, w), point(endRadius, top, w), point(endRadius, top, -w),
        uv, uv, uv, uv, silver, [c, 0, s]);
    }
    if (i % 3 === 0) g.strip(x + 18*c, z + 18*s, x + 75*c, z + 75*s, i % 6 ? 1 : 6, .16, i % 6 ? silver : hex('#d5cdc0'));
  }
}
