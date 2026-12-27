// 是否闭环与能否反向发车是两件事。闭环不在末站折返；有对向站序才允许选择另一圈。
const ONE = Object.freeze([false]), BOTH = Object.freeze([false, true]);
export function hasBusReverse(line) {
  return !!line && (!line.loop || !!line.stopsBack?.length);
}
export function busDirections(line) { return hasBusReverse(line) ? BOTH : ONE; }

export function loopDirection(line, rev = false) {
  if (!line?.loop) return '';
  if (line.loopClockwise == null) return '环线'; // 无路网的旧模板预览
  const clockwise = line.loopClockwise !== (!!rev && hasBusReverse(line));
  return clockwise ? '内环方向' : '外环方向';
}
export function loopArrow(line, rev = false) {
  return loopDirection(line, rev) === '外环方向' ? '↺' : '↻';
}

// 在全部既有站点定名后只追加站台，避免因提前生成对向站把旧站号、地铁接驳、沿途讲解打乱。
export function installLoopDirections(city, reverseLegs, geomAt, roadStats) {
  const { edges, nodes, stops } = city;
  for (const line of city.lines) {
    if (!line.loop) continue;
    // x 向东、z 向南；右侧行驶时顺时针走内圈。以整圈道路的有向面积判别，
    // 不用发车站、首段朝向或线路编号猜（社区 3、9 的原始顺序就是外环）。
    const area2 = line.legs.reduce((sum, leg) => {
      const e = edges[leg.edge], p = nodes[e.a], q = nodes[e.b];
      return sum + leg.dirSign * (p.x * q.z - p.z * q.x);
    }, 0);
    if (!area2) continue;
    line.loopClockwise = area2 > 0;
    // 游览线的景点讲解、拍照顺序是单向编排。不要为单行道或断路伪造回程。
    if (!['normal', 'community'].includes(line.type) || line.stops.length < 3 || line.stopsBack?.length) continue;
    const back = reverseLegs(line.legs);
    const legIndex = new Map(back.map((leg, i) => [leg.edge, i]));
    if (legIndex.size !== back.length || !back.every(({ edge, dirSign }, i) => {
      const e = edges[edge], turn = back[(i + 1) % back.length], next = edges[turn.edge];
      const end = dirSign > 0 ? e.b : e.a;
      return city.canTraverse(e, dirSign) && end === (turn.dirSign > 0 ? next.a : next.b) && city.canTurn(end, e, next);
    })) continue;
    const source = line.stops.map(id => stops[id]);
    const start = legIndex.get(source[0].edge);
    // 两个方向都从同名站发车。只旋转闭环的几何接缝，不倒放原车道，也不移动原站。
    if (start == null || source.slice(1).some(p => p.edge === source[0].edge)) continue;
    if (!source.every(p => {
      const pair = stops[p.pair], leg = back[legIndex.get(p.edge)];
      return leg?.dirSign === -p.dirSign && (p.pair < 0 || (pair?.edge === p.edge && pair.dirSign === -p.dirSign && pair.pair === p.id));
    })) continue;
    line.legsBack = [...back.slice(start), ...back.slice(0, start)];
    line.stopsBack = [source[0], ...source.slice(1).reverse()].map(p => {
      let pair = stops[p.pair];
      if (!pair) {
        const e = edges[p.edge], dirSign = -p.dirSign, s = city.usableLength(e) - p.s;
        pair = { id: stops.length, name: p.name, edge: p.edge, dirSign, s, ...geomAt(e, dirSign, s),
          lines: [], bay: e.cls === 'arterial', zone: p.zone, pair: p.id };
        if (p.metro != null) pair.metro = p.metro;
        if (p.landmark) pair.landmark = true;
        p.pair = pair.id;
        stops.push(pair);
      }
      delete p.oneWay; delete pair.oneWay;
      if (!pair.lines.includes(line.id)) pair.lines.push(line.id);
      return pair.id;
    });
    line.roadStats = roadStats(city, line);
  }
}
