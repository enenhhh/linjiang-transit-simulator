// 路网烘焙：buildNetwork 对固定种子是确定性的（约 40 s），把结果存成紧凑表，启动时直接解码。
// 生成：node tools/bake_network.mjs    校验：node tools/bake_network.mjs --check
export function encodeNetwork(net) {
  const keys = Object.keys(net.edges[0]).filter(k => k !== 'a' && k !== 'b');
  const cols = {};
  for (const k of keys) {
    const tab = [], idx = new Map(), ix = [];
    for (const e of net.edges) {
      const v = e[k];
      if (v === undefined) { ix.push(-1); continue; }
      const s = JSON.stringify(v);
      let i = idx.get(s); if (i == null) { i = tab.length; idx.set(s, i); tab.push(s); }
      ix.push(i);
    }
    cols[k] = { tab, ix };
  }
  return {
    nx: net.nodes.map(n => n.x), nz: net.nodes.map(n => n.z), acute: net.nodes.map((n, i) => (n.acute ? i : -1)).filter(i => i >= 0),
    ea: net.edges.map(e => e.a), eb: net.edges.map(e => e.b), keys, cols,
  };
}
export function decodeNetwork(d) {
  const nodes = d.nx.map((x, i) => ({ x, z: d.nz[i], acute: false }));
  for (const i of d.acute) nodes[i].acute = true;
  const edges = d.ea.map((a, i) => {
    const e = { a, b: d.eb[i] };
    for (const k of d.keys) { const c = d.cols[k], j = c.ix[i]; e[k] = j < 0 ? undefined : JSON.parse(c.tab[j]); }
    return e;
  });
  return { nodes, edges };
}
