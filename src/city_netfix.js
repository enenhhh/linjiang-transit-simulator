// 路网规划修正（修复轮 1）。作用在解码/生成之后的原始路网（net.nodes / net.edges）上，
// 之后的道路断面、路口几何、信号灯、建筑地块、公交线网都按修正后的结果生成，所以不用重新烘焙 baked/network.js。
//
// A. 打通“宽路孤岛”：次干路填充网有很多段只靠单车道支路和主路网相连（例如东城公交总站门口的康复街、
//    北城东的康乐南路）。公交干线一到这些地方就得钻 3 m 宽的单车道，整条线被迫降级配 10.5 米甚至 8 米车。
//    现在把连接孤岛和主路网的最短支路拓宽成双车道次干路。
// B. 路名去重：生成器在词库用尽后把所有剩下的街道都叫“向阳路”“锦绣路”（合计 265 km，互不相连）。
//    现在按“同名、首尾相接且基本共线”拆成一条条街，每条街给一个不重复的名字。

const WORDS = ('安平 安顺 百花 柏树 宝塔 北斗 碧云 滨河 长安 长乐 长宁 长庆 朝晖 晨光 澄江 春风 春申 翠竹 大成 丹桂 德胜 定安 东风 东湖 东篱 ' +
  '飞虹 丰乐 凤台 福寿 富民 甘泉 高升 耕读 古槐 光明 广福 桂林 海晏 涵碧 禾丰 和平 鹤鸣 恒通 红叶 鸿运 华安 槐荫 怀远 黄鹂 惠民 ' +
  '吉祥 集贤 嘉禾 建安 江月 金沙 金水 锦屏 景行 静安 九曲 菊园 聚贤 开泰 康宁 兰溪 蓝田 乐群 立新 利民 莲花 梁溪 临川 灵秀 柳荫 ' +
  '龙门 鹿鸣 绿杨 梅岭 梅园 明珠 鸣泉 墨香 牡丹 南薰 宁远 蓬莱 平安 平湖 普惠 栖霞 启明 千秋 青云 清河 清风 晴川 庆丰 秋水 泉水 ' +
  '仁寿 日新 荣华 如意 瑞祥 三元 桑园 善和 上林 尚德 韶光 石榴 双桥 松涛 太平 桃源 腾飞 天宝 天顺 通济 同德 同心 万安 万象 望月 ' +
  '文昌 文星 梧桐 五福 西林 熙春 霞飞 祥云 向荣 晓风 新华 新安 兴隆 兴旺 杏花 秀水 旭日 学苑 雪松 延庆 燕归 扬帆 阳春 瑶光 宜春 ' +
  '怡和 银河 迎春 永福 永乐 永宁 永兴 玉带 玉泉 裕民 远望 月季 云锦 泽润 展望 昭明 朝霞 正阳 知春 芝兰 至诚 中和 忠信 竹园 紫藤 ' +
  '紫薇 紫云 祖庙 石门 松江 沧浪 白鹭 青莲 金鸡 银湖 虹桥 茂林 修竹 清泉 流芳 揽月 听涛 观海 望岳 采莲 浣花 枕流 漱石 画锦 文笔 ' +
  '砚池 墨池 琴台 棋盘 书带 剑池 笔架 纸坊 茶亭 酒仙 药王 金鱼 白马 青牛 黄龙 赤松 玄武 朱雀 麒麟 仙鹤 孔雀 鸳鸯 百灵 画眉').split(' ');
const DIRS = ['', '东', '西', '南', '北', '中', '前', '后', '上', '下'];

export function fixNetwork(net) {
  const { nodes, edges } = net;
  const stats = { islands: 0, islandsJoined: 0, islandsDowngraded: 0, islandsLeft: 0, widenedEdges: 0, widenedM: 0, downgradedEdges: 0, downgradedM: 0, renamedStreets: 0, renamedM: 0 };
  const len = (o) => Math.hypot(nodes[o.b].x - nodes[o.a].x, nodes[o.b].z - nodes[o.a].z);
  const adj = nodes.map(() => []);
  edges.forEach((o, i) => { adj[o.a].push(i); adj[o.b].push(i); });

  // ---------- A. 宽路孤岛 ----------
  {
    const wide = (o) => o.cls !== 'branch';
    const comp = new Int32Array(nodes.length).fill(-1), compLen = [];
    for (let s = 0; s < nodes.length; s++) {
      if (comp[s] >= 0 || !adj[s].some(i => wide(edges[i]))) continue;
      const c = compLen.length; let L = 0; const st = [s]; comp[s] = c;
      while (st.length) {
        const u = st.pop();
        for (const i of adj[u]) { const o = edges[i]; if (!wide(o)) continue; L += len(o) / 2; const v = o.a === u ? o.b : o.a; if (comp[v] < 0) { comp[v] = c; st.push(v); } }
      }
      compLen.push(L);
    }
    let main = 0; for (let c = 1; c < compLen.length; c++) if (compLen[c] > compLen[main]) main = c;
    const inMain = new Uint8Array(nodes.length);
    const members = compLen.map(() => []);
    for (let n = 0; n < nodes.length; n++) if (comp[n] >= 0) { members[comp[n]].push(n); if (comp[n] === main) inMain[n] = 1; }
    const islands = compLen.map((L, c) => c).filter(c => c !== main).sort((p, q) => compLen[q] - compLen[p]);
    stats.islands = islands.length;
    const joined = new Set();
    // 修复轮 3（孤岛）：前两轮按原来的上限接；第三轮只处理够大的孤岛（宽路 ≥ 600 m），连接线上限放宽到孤岛自身长度的 1.5 倍（不超过 1500 m）
    for (let round = 0; round < 3; round++) for (const c of islands) {
      if (joined.has(c) || (round === 2 && compLen[c] < 600)) continue;
      // 连接线上限：孤岛越大越值得拓宽一条长一点的支路；30 m 的断头路不值得
      const limit = round === 2 ? Math.min(1500, compLen[c] * 1.5) : Math.min(750, 180 + compLen[c]);
      const dist = new Map(), prev = new Map(), open = members[c].map(n => { dist.set(n, 0); return n; });
      let goal = -1;
      while (open.length) {
        let bi = 0; for (let k = 1; k < open.length; k++) if (dist.get(open[k]) < dist.get(open[bi])) bi = k;
        const u = open.splice(bi, 1)[0], du = dist.get(u);
        if (inMain[u]) { goal = u; break; }
        for (const i of adj[u]) {
          const o = edges[i]; if (wide(o) || o.bridge) continue;
          const v = o.a === u ? o.b : o.a, nd = du + len(o);
          if (nd > limit || nd >= (dist.get(v) ?? Infinity)) continue;
          if (!dist.has(v)) open.push(v);
          dist.set(v, nd); prev.set(v, [u, i]);
        }
      }
      if (goal < 0) continue;
      for (let v = goal; prev.has(v);) {
        const [u, i] = prev.get(v), o = edges[i];
        o.cls = 'secondary'; o.widened = true; stats.widenedEdges++; stats.widenedM += len(o);
        inMain[v] = 1; inMain[u] = 1; v = u;
      }
      for (const n of members[c]) inMain[n] = 1;
      joined.add(c); stats.islandsJoined++;
    }
    // 修复轮 3（孤岛）：还是接不上的，宽路不足 600 m 的整个降成支路 —— 一小段两头都只接着单车道的双车道路，
    // 既引不来公交线（寻路时“宽路优先”会被它骗进去再钻出来），画出来也突兀。更大的留着不动，数量记进 islandsLeft。
    const comp2 = comp;
    for (const c of islands) {
      if (joined.has(c)) continue;
      if (compLen[c] >= 600) { stats.islandsLeft++; continue; }
      let any = false;
      for (const n of members[c]) for (const i of adj[n]) {
        const o = edges[i];
        if (!wide(o) || o.cls !== 'secondary' || comp2[o.a] !== c || comp2[o.b] !== c) continue;
        o.cls = 'branch'; o.downgraded = true; stats.downgradedEdges++; stats.downgradedM += len(o); any = true;
      }
      if (any) stats.islandsDowngraded++; else stats.islandsLeft++;
    }
  }

  // ---------- B. 路名去重 ----------
  {
    const parent = edges.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const dirFrom = (o, n) => { const A = nodes[n], B = nodes[o.a === n ? o.b : o.a], L = Math.hypot(B.x - A.x, B.z - A.z) || 1; return [(B.x - A.x) / L, (B.z - A.z) / L]; };
    // 同一个路口上，同名且夹角接近 180° 的两条边算同一条街
    for (let n = 0; n < nodes.length; n++) {
      const list = adj[n].filter(i => edges[i].kind === 'infill');
      if (list.length < 2) continue;
      const pairs = [];
      for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
        const a = edges[list[p]], b = edges[list[q]]; if (a.name !== b.name) continue;
        const da = dirFrom(a, n), db = dirFrom(b, n), dot = da[0] * db[0] + da[1] * db[1];
        if (dot < -0.8) pairs.push([dot, list[p], list[q]]);
      }
      pairs.sort((x, y) => x[0] - y[0]);
      const taken = new Set();
      for (const [, p, q] of pairs) { if (taken.has(p) || taken.has(q)) continue; taken.add(p); taken.add(q); parent[find(p)] = find(q); }
    }
    const chains = new Map();   // root → { name, ids, L }
    edges.forEach((o, i) => { if (o.kind !== 'infill') return; const r = find(i); let c = chains.get(r); if (!c) chains.set(r, c = { name: o.name, ids: [], L: 0, first: i }); c.ids.push(i); c.L += len(o); });
    const byName = new Map();
    for (const c of chains.values()) { if (!byName.has(c.name)) byName.set(c.name, []); byName.get(c.name).push(c); }
    const used = new Set(edges.map(o => o.name));
    let wi = 0;
    const fresh = (L, seed) => {
      const suf = L >= 900 ? ['路', '大街'] : L >= 350 ? ['路', '街'] : L >= 120 ? ['街', '巷'] : ['巷', '弄', '里'];
      for (let tier = 0; tier < DIRS.length; tier++) for (let k = 0; k < WORDS.length; k++) {
        const w = WORDS[(wi + k) % WORDS.length];
        for (let s = 0; s < suf.length; s++) {
          const nm = w + DIRS[tier] + suf[(seed + s) % suf.length];
          if (!used.has(nm)) { used.add(nm); wi = (wi + k + 1) % WORDS.length; return nm; }
        }
      }
      return null;
    };
    // 先看“连成一片”的同名路段（不要求共线）：一个名字出现在 3 片以上互不相连的地方才算重名。
    const cl = edges.map((_, i) => i);
    const cfind = (i) => { while (cl[i] !== i) { cl[i] = cl[cl[i]]; i = cl[i]; } return i; };
    for (let n = 0; n < nodes.length; n++) {
      const seen = new Map();
      for (const i of adj[n]) { const o = edges[i]; if (o.kind !== 'infill') continue; if (seen.has(o.name)) cl[cfind(i)] = cfind(seen.get(o.name)); else seen.set(o.name, i); }
    }
    for (const [, list] of byName) {
      const clusters = new Map();
      for (const c of list) { const r = cfind(c.first); let g = clusters.get(r); if (!g) clusters.set(r, g = { L: 0, first: c.first, chains: [] }); g.L += c.L; g.chains.push(c); g.first = Math.min(g.first, c.first); }
      if (clusters.size < 3) continue;
      // 全名下最长的一条街保留原名，其余每条街各起一个新名字（最大那一片里的其它街也改，否则它仍是一张同名的网）
      list.sort((p, q) => q.L - p.L || p.first - q.first);
      for (let k = 1; k < list.length; k++) {
        const c = list[k], nm = fresh(c.L, c.first);
        if (!nm) continue;
        for (const i of c.ids) edges[i].name = nm;
        stats.renamedStreets++; stats.renamedM += c.L;
      }
    }
  }
  stats.downgradedM = Math.round(stats.downgradedM);
  stats.widenedM = Math.round(stats.widenedM); stats.renamedM = Math.round(stats.renamedM);
  return stats;
}
