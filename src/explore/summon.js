// 召唤车辆：在离玩家最近的、合法的路边车道上找一个停车点（不依赖 three，可在 node 测试）
// 规则：非封闭/非快速路、不在桥上；离两端路口 nodeRadius + 15 m 以外；最右侧可用车道（公交专用道时退一条）；
// 朝向与该车道行驶方向一致；前后 15 m 内没有 AI 车辆 / 行人 / 玩家；避开公交站台前后 25 m。
import { isMotorway } from '../traffic.js';
import { obbOverlap } from '../physics.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 该边允许召唤停车的车道（普通车辆可用的最右侧车道） */
export function summonLane(e) {
  return e.busLane ? Math.max(0, e.lanes - 2) : e.lanes - 1;
}

/**
 * @param city
 * @param traffic  可为 null；有则用 traffic.hash 检查与 AI 车辆/行人的间距
 * @param x,z      玩家位置
 * @param opt      {len, wid, clear(前后净空,默认15), maxDist(默认260), player:{x,z}, extra:[{x,z,len,wid}]}
 * @returns {x,z,h,edge,dir,lane,s,dist} 或 null
 */
export function findSummonSpot(city, traffic, x, z, opt = {}) {
  const len = opt.len ?? 4.75, wid = opt.wid ?? 1.85, clear = opt.clear ?? 15, maxDist = opt.maxDist ?? 260;
  const cands = [];
  const edges = city.edgesNear(x, z, maxDist + 200);
  for (const e of edges) {
    if (e.removed || e.closed || isMotorway(e) || e.bridge || e.ramp || e.elevated || e.gradeSep) continue;
    const U = city.usableLength(e);
    const margin = 15 + len / 2;
    if (U < margin * 2 + 2) continue;
    const A = city.nodes[e.a];
    const along = (x - A.x) * e.dir.x + (z - A.z) * e.dir.z;
    for (const dir of [1, -1]) {
      if (city.canTraverse && !city.canTraverse(e, dir)) continue;
      const r0 = city.nodeRadius(dir > 0 ? e.a : e.b);
      // 玩家在该方向上的投影位置（s 从起点路口退让线起算）
      const s0 = clamp((dir > 0 ? along : e.length - along) - r0, margin, U - margin);
      const lane = summonLane(e);
      const p = city.laneCenter(e, dir, lane, s0);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > maxDist) continue;
      // 同侧（右侧通行：玩家在行驶方向右侧）优先，避免横穿马路去开车
      const latSide = (-(x - A.x) * e.dir.z + (z - A.z) * e.dir.x) * dir;
      cands.push({ e, dir, lane, s0, U, margin, d: d + (latSide > 0 ? 0 : 6) });
    }
  }
  cands.sort((a, b) => a.d - b.d);
  const tmp = [];
  for (const c of cands.slice(0, 24)) {
    // 从投影点开始，沿路前后交替寻找
    for (let k = 0; k < 17; k++) {
      const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 10;
      const s = c.s0 + off;
      if (s < c.margin || s > c.U - c.margin) continue;
      const p = city.laneCenter(c.e, c.dir, c.lane, s);
      if (!spotClear(city, traffic, c.e, c.dir, s, p, len, wid, clear, opt, tmp)) continue;
      return { x: p.x, y: p.y || 0, pitch: p.pitch || 0, z: p.z, h: p.h, edge: c.e.id, dir: c.dir, lane: c.lane, s, dist: Math.hypot(p.x - x, p.z - z) };
    }
  }
  return null;
}

function spotClear(city, traffic, e, dir, s, p, len, wid, clear, opt, tmp) {
  // 公交站台前后
  if (!city._stopsByEdge) { const m = city._stopsByEdge = new Map(); for (const st of city.stops) { if (!m.has(st.edge)) m.set(st.edge, []); m.get(st.edge).push(st); } }
  for (const st of city._stopsByEdge.get(e.id) || []) {
    if (st.dirSign !== dir) continue;
    if (Math.abs(st.s - s) < 25) return false;
  }
  // 净空盒：车身前后各加 clear、两侧各加 0.6 m，与障碍物 OBB 做分离轴检测
  const box = { x: p.x, y: p.y || 0, z: p.z, h: p.h, len: len + clear * 2, wid: wid + 1.2 };
  const test = (o) => !!obbOverlap(box, { x: o.x, y: o.y || 0, height: o.height, z: o.z, h: o.h || 0, len: o.len || 1, wid: o.wid || 0.6 });
  if (traffic && traffic.hash) {
    for (const o of traffic.hash.query(p.x, p.z, clear + 12, tmp)) if (test(o)) return false;
    for (const b of traffic.buses || []) if (Math.abs(b.x - p.x) < 30 && Math.abs(b.z - p.z) < 30 && test(b)) return false;
  }
  if (opt.player && test({ x: opt.player.x, z: opt.player.z, len: 0.8, wid: 0.8 })) return false;
  for (const o of opt.extra || []) if (test(o)) return false;
  return true;
}
