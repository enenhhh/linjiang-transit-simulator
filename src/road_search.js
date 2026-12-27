// 地面/高架导航与公交线网共用有向边 A*。每次搜索都重新读取路况、转向和费用；
// 复用的只有工作区，不缓存跨搜索的路径。保持原来的邻接表和堆顺序，等价路线不跳变。
import { Heap } from './city_heap.js';

export function roadSearch(nodes, edges) {
  const open = new Heap(), legs = [], prev = [];
  let stamp = 0, seen, done, costs, hSeen, h;
  return function search(from, to, heuristic, nextCost) {
    if (from === to) return [];
    if (!seen || seen.length < edges.length * 2 || h.length < nodes.length || stamp === 0xffffffff) {
      seen = new Uint32Array(edges.length * 2); done = new Uint32Array(seen.length);
      costs = new Float64Array(seen.length);
      hSeen = new Uint32Array(nodes.length); h = new Float64Array(nodes.length);
      stamp = 0;
    }
    stamp++;
    open.k.length = open.v.length = 0;
    open.push(heuristic(from), 0);
    let size = 1;
    while (open.size) {
      const sid = open.pop(), key = sid === 0 ? -1 : legs[sid];
      let node = from, inEdge = -1, current = 0;
      if (key !== -1) {
        if (done[key] === stamp) continue;
        done[key] = stamp;
        inEdge = key >> 1;
        node = (key & 1) ? edges[inEdge].b : edges[inEdge].a;
        if (node === to) {
          const path = [];
          for (let id = sid; id !== 0; id = prev[id]) {
            const leg = legs[id];
            path.push({ edge: leg >> 1, dirSign: (leg & 1) ? 1 : -1 });
          }
          return path.reverse();
        }
        current = costs[key];
      }
      for (const eid of nodes[node].edges) {
        const e = edges[eid], forward = e.a === node;
        const k = eid * 2 + (forward ? 1 : 0);
        const ng = nextCost(current, e, forward ? 1 : -1, node, inEdge);
        if (!(ng < (seen[k] === stamp ? costs[k] : Infinity))) continue;
        seen[k] = stamp; costs[k] = ng;
        const m = forward ? e.b : e.a;
        if (hSeen[m] !== stamp) { hSeen[m] = stamp; h[m] = heuristic(m); }
        // 每次入堆保留独立的父状态，不能在同一有向边二次改善时改掉旧节点的前驱。
        legs[size] = k; prev[size] = sid;
        open.push(ng + h[m], size++);
      }
    }
    return null;
  };
}
