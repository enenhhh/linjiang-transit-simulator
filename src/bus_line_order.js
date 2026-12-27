// 展示顺序和出车页的分类一致。无轨是车型筛选项，不是独立线号系列。
export const BUS_TYPE_ORDER = Object.freeze(['normal', 'brt', 'express', 'bridge', 'community', 'tourist', 'night']);
const typeRank = new Map(BUS_TYPE_ORDER.map((type, index) => [type, index]));
const natural = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

function sortName(line) {
  const name = line.name || '';
  // 城郊专线是城郊系列的首条；快1、快2…快15 排在单独命名的机场快线前。
  if (name === '城郊专线') return '城郊';
  return line.type === 'express' ? name.replace(/^快(?=\d)/, '') : name;
}

function compareLines(a, b) {
  return (typeRank.get(a.type) ?? BUS_TYPE_ORDER.length) - (typeRank.get(b.type) ?? BUS_TYPE_ORDER.length)
    || natural.compare(sortName(a), sortName(b)) || natural.compare(a.id, b.id);
}

// city.lines[id] 和 stop.lines 都参与行车/换乘计算。只排用于展示的副本，保留对象和 ID。
export function displayBusLines(lines = []) {
  return lines.slice().sort(compareLines);
}

export function displayStopLines(stop, byId) {
  return (stop.lines || []).map(byId).filter(Boolean).sort(compareLines);
}

// 接受“社区7路”“B2路”等完整写法，不改变原始线路名称或扩大“7路”的匹配范围。
export function matchesBusAlias(line, query) {
  return /\d路$/.test(query) && (line.name || '').toLowerCase() + '路' === query;
}
