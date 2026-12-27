// 新一轮接驳线（接在快15之后）。via 是沿道路方向的坐标锚点，绝不把两点直线当成可行驶道路。
// 在已经排好站序、配车、站名的旧网之后再寻路设站，避免一次补线改掉原来的存档、站号和试点大站车。
import { lineInService } from './bus_fit.js';
import { COVERAGE_BUS_NORTH } from './city_coverage_bus_north.js';
import { COVERAGE_BUS_SOUTH } from './city_coverage_bus_south.js';

// 站房中心和实际出入口可能隔着一个街区。保留原有站名、站房关联，
// 并按真实出入口补白天、末班接驳和夜间最近可上车的站对。这里只标注，不改变步行寻路。
export function linkEntranceStops(city) {
  const { stops, lines } = city, hours = [8, 23, 0];
  const service = lines.map(l => hours.reduce((bits, t, i) => bits | (lineInService(l, t) ? 1 << i : 0), 0));
  const served = stops.map(s => s.lines.reduce((bits, id) => {
    const l = lines[id];
    return l.loop || l.stops.at(-1) !== s.id && l.stopsBack?.at(-1) !== s.id ? bits | service[id] : bits;
  }, 0));
  for (const station of city.metro.stations) {
    const best = [], dist = hours.map(() => 300);
    for (const door of station.entrances) {
      if (door.closed) continue;
      for (const s of stops) {
        if (Math.abs(door.x - s.x) > 300 || Math.abs(door.z - s.z) > 300 || !served[s.id]) continue;
        const other = stops[s.pair];
        if ((s.metro != null && s.metro !== station.id) || (other?.metro != null && other.metro !== station.id)) continue;
        const d = Math.hypot(door.x - s.x, door.z - s.z);
        for (let i = 0; i < hours.length; i++) if (d < dist[i] && (served[s.id] & (1 << i))) {
          dist[i] = d; best[i] = s;
        }
      }
    }
    for (const s of best) if (s) {
      s.metro = station.id;
      if (s.pair >= 0) stops[s.pair].metro = station.id;
    }
  }
}

const day = (number, role, via, options) => ({ name: number + '路', type: 'normal', role, via, rural: true, cover: true, ...options });
const local = (number, role, via, options) => ({ name: '社区' + number, type: 'community', role, via, rural: true, ...options });
const night = (number, role, via, options) => ({ name: 'N' + number, type: 'night', role, via, rural: true, ...options });

export const DISTRICT_BUS_LINES = [
  // 横向补线，连接产业区和居住区；不沿新地铁从头到尾复线行驶。
  day(113, '学苑北西—书山西路—晓风新村', [[-7470,-6800],[-6959,-7269],[-6060,-6880],[-4805,-7336]], { cover: false }),
  day(114, '书山西路—大学城北—弘毅道', [[-6600,-6730],[-4550,-6100],[-3780,-5810],[-2460,-4930]], { direct: true, cover: false }),
  day(115, '学府西—西城北—北城西', [[-6700,-3900],[-6660,-3010],[-4570,-3075],[-2350,-3350]], { cover: false }),
  day(116, '北城西—二环桥—清风新村', [[-2350,-3350],[-3348,-48],[-3452,273],[-4000,450],[-4850,2020]], { cover: false }),
  day(117, '玉带东—站前广场西—高铁南广场', [[-2150,-7760],[-1200,-6980],[-710,-5580],[-60,-4990],[600,-4800],[600,-4485]]),
  day(118, '高铁北广场—科技大道—开发区', [[600,-5700],[1950,-5600],[3100,-5600],[6330,-4650]], { direct: true }),
  day(119, '北岗镇—北岗新城—工业园—市一医院', [[2850,-9200],[5030,-5300],[5300,-1700]], { cover: false }),
  day(120, '科创北西—开发区西—科技大道', [[6520,-7050],[5090,-5680],[2900,-4650]], { direct: true, cover: false }),
  day(121, '开发区—东湖新城北—东湖镇', [[6440,-4650],[6950,-5300],[7590,-4650],[8700,-4570],[10000,-3950]]),
  day(122, '汽配城—开发区南—北城东', [[6510,-3130],[4150,-3250]]),
  day(123, '东城—海德小区—东城东南区', [[6550,-1760],[8420,-850],[8410,540]], { direct: true, cover: false }),
  day(124, '东郊—工业区西—物流南路', ['MX_DJ_T',[6340,5230]]),
  day(125, '东江南岸—东港—空港新城', [[7400,1850],[6950,2600],[6457,5180],[7350,7200]], { cover: false }),
  day(126, '创新南路—百合华庭东—新区南—南郊新城', [[4620,3430],[3740,4680],[3730,6240],[4640,7800]]),
  day(127, '江山湾—天元南大道—南郊地铁站—南郊田园', [[-115,5225],[2461,5174],[2900,10800]], { cover: false, serve: ['南郊地铁站', '中轴大道广福东巷口', '南郊镇中心'] }),
  day(128, '南苑新村—西南新区—仓储东路', ['EX_SOUTH_GARDEN_T',[-350,9350],[-2000,8500],[-3020,7240],[-4360,6990],[-5004,6095]]),
  day(129, '宝塔路—南苑西—南湖', [[340,7700],[-2820,4860]], { direct: true, cover: false }),
  day(130, '物流园—保税区东—枫林花园', [[-8350,6300],[-6090,6310],[-6262,3631]]),

  // 8米电动短驳，尽量双向：特别补原社区7环线的反向近段，不重走整圈。
  local(21, '新华路—锦绣府—世纪大道反向短环', [[2691,2706],[2564,2458],[2302,1950],[2095,1959],[1988,2171],[1891,1950],[2208,1796],[2613,1928],[2912,1873],[3055,1987],[2906,2256],[2714,2169],[2822,2407],[2716,2567],[3089,2766],[2906,3121]], { loop: true, prof: 'normal', serve: ['锦绣府东', '锦绣府西', '世纪大道云栖大道口', '新华路画眉东巷口'] }),
  local(22, '临江西站—永安北路—稻香南路', [[-6923,759],[-6885,1071],[-6640,1034],[-6641,818],[-5854,724],[-5888,442],[-5609,457],[-3900,450]], { prof: 'normal', serve: ['西江地铁站'] }),
  local(23, '江湾新城北—江湾新城—天悦公馆', [[-8240,40],[-8600,950],[-9210,1680],[-8790,2320]], { prof: 'normal' }),
  local(24, '李庄—物流港—物流园东', [[-8750,3500],[-8350,6200],[-7870,6250]], { cover: true }),
  local(25, '丹桂小区—南城外—南湖', [[-5079,4528],[-4550,3930],[-3400,4150],[-2820,4860]], { prof: 'normal' }),
  local(26, '保税区东—丹桂小区—南湖', [[-6110,6310],[-4100,5220],[-2820,4860]]),
  local(27, '南苑北—宝塔路—南郊', [[-1490,7920],[340,7700],[2700,5950]], { prof: 'normal' }),
  local(28, '机场—空港北东区—工业区东门', [[8640,8120],[8920,6920],[9000,6070],[9180,4930],'MX_GY_T']),
  local(29, '东港—港区西—新区南', [[6180,3550],[5040,4070],[5170,5660],'XQ_S_T']),
  local(30, '新华路—江南新区东—百合华庭东', [[2700,2350],[3500,3200],[3727,4688]], { cover: true }),
  local(31, '东湖产业园—开发区', ['EX_EAST_PARK',[8250,-5500],[6440,-4650]], { prof: 'normal' }),
  local(32, '汽配城—开发区南片—科技大道', [[6510,-3130],[4920,-3530],[2900,-4650]], { prof: 'normal' }),
  local(33, '高铁南广场—市民中心', [[600,-4800],[600,-4485],[600,-3500],[-950,-3330]], { prof: 'normal' }),
  local(34, '大学城东—大学城南—学府西', [[-3860,-5080],[-4580,-4550],[-6700,-3900]], { prof: 'normal' }),

  // N9 提前至20:30接续科教园城郊4路，其余22:30首班，均次日05:30收车。凌晨不假设地铁仍运营。
  night(9, '玉带—学苑北—科教园—王家镇', [[-3350,-7838],[-4805,-7336],[-6500,-6730],[-7100,-5660],[-8350,-5020],[-9350,-3400]], { hours: [[20.5, 29.5]] }),
  night(10, '北岗新城—北环—站北—高铁南广场', [[3800,-7890],[2150,-8270],[720,-8230],[560,-6800],[-710,-5580],[600,-4800],[600,-4485]]),
  night(11, '科创北—汽配城—东城—滨江北路', [[6730,-6500],[6510,-3130],[6550,-1760],[7600,-580],[7700,785]]),
  night(12, '东城—东江南岸—东郊—工业区—空港北', [[6550,-1760],[7600,-580],[7700,785],[7400,1850],[8780,2390],'MX_GY_T','MX_KG_T',[7350,7200]]),
  night(13, '机场—空港新城—南郊新城—南郊', [[8640,8120],[7350,7200],'MX_NJX_T',[3150,7350],[2650,5950]]),
  night(14, '南苑新村—西南新区—香山花园—南湖', ['EX_SOUTH_GARDEN_T',[-350,9350],[-2000,8500],[-3020,7240],[-2820,4860]]),
  night(15, '物流园—李庄—临江西站—西城', [[-8350,6300],[-8620,5010],[-8750,3500],[-7750,2450],[-6911,825],[-6923,759],[-6450,-1320]], { direct: true }),
  night(16, '理工大学—西郊—南湖路—仓储东路—西南新区', [[-5150,-4100],[-5449,-2483],[-5350,-1180],[-5300,600],[-4850,2020],[-4710,3368],[-5079,4528],[-5004,6095],[-4360,6990],[-3020,7240]]),
];

// 锚点预吸附和生成线路必须共用同一套定义，确保新增的坐标标签也能找到道路节点。
export function districtBusBatches() {
  return [DISTRICT_BUS_LINES, [...COVERAGE_BUS_NORTH, ...COVERAGE_BUS_SOUTH]];
}

// 只接续首末班空缺。旧线的平峰班距、原有双向道路、站序和配车不变。
const EXTENDED_HOURS = new Map([
  // 23点仍能从地铁出站换车；22:30 后由 busHeadway 自动倍增间隔，不全网延班。
  ['82路', [6, 23.5]], ['10路', [6, 23.5]], ['3路', [5.5, 23.5]], ['28路', [6, 23.5]],
  ['9路', [5.5, 23.5]], ['15路', [6, 23.5]], ['40路', [6, 23.5]], ['37路', [6, 23.5]],
  ['57路', [6, 23.5]], ['104路', [6, 23.5]], ['112路', [6, 23.5]], ['59路', [6, 23.5]], ['65路', [6, 23.5]],
  ['社区7', [6, 23.5]], ['社区17', [6, 23.5]], ['39路', [6, 23.5]], ['38路', [6, 23.5]],
  ['空港接驳线', [5, 24]], ['城郊3路', [6, 22.5]], ['城郊5路', [6, 22.5]],
  ['城郊6路', [5.5, 23.5]], ['城郊8路', [6, 22.5]],
]);

// 路口、环岛和出入口按整条路径（包括途经点接缝）校验，不接受原路折回。
function validPath(city, legs, loop) {
  const ids = new Set();
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i], e = city.edges[l.edge];
    if (e.closed || e.busForbidden || e.gradeSep || e.stub || ids.has(e.id) || !city.canTraverse(e, l.dirSign)) return false;
    ids.add(e.id);
    const r = legs[i + 1] || (loop && legs[0]);
    if (!r) continue;
    const end = l.dirSign > 0 ? e.b : e.a, next = city.edges[r.edge];
    if (end !== (r.dirSign > 0 ? next.a : next.b) || !city.canTurn(end, e, next)) return false;
  }
  return legs.length > 1;
}

// 两侧共用站位，先择旧站台；原来只有单向环线的街区仅补缺的一侧。旧站号不移动。
// 在道路累计里程上求最小代价站序。目标是站距均匀、两端不空跑、地铁接近步行口；
// 把这些约束放到同一次选站中，避免先设首末站、再去重时将某一方向的站删掉。
export function addDistrictServices(city, metro, makeLine, geomAt, stats, definitions) {
  const { lines, stops, edges } = city;
  const byEdge = new Map(), near = new Map(), key = (i, j) => i * 100003 + j;
  function index(st) {
    if (!byEdge.has(st.edge)) byEdge.set(st.edge, []);
    byEdge.get(st.edge).push(st);
    const k = key(Math.floor(st.x / 210), Math.floor(st.z / 210));
    if (!near.has(k)) near.set(k, []);
    near.get(k).push(st);
  }
  for (const st of stops) index(st);
  function conflict(g) {
    const i = Math.floor(g.x / 210), j = Math.floor(g.z / 210);
    for (let x = i - 1; x <= i + 1; x++) for (let z = j - 1; z <= j + 1; z++) {
      for (const p of near.get(key(x, z)) || []) {
        const d = Math.hypot(g.x - p.x, g.z - p.z);
        if (d < 65 || (d < 200 && Math.cos(g.h - p.h) > 0.35)) return true;
      }
    }
    return false;
  }
  function makeStop(e, dirSign, s, pair) {
    const st = { id: stops.length, edge: e.id, dirSign, s, ...geomAt(e, dirSign, s), lines: [],
      bay: e.cls === 'arterial', pair: pair?.id ?? -1, name: pair?.name || '', zone: pair?.zone || 'residential' };
    if (pair) { pair.pair = st.id; delete pair.oneWay; }
    stops.push(st); index(st);
    return st;
  }
  const rail = metro?.stations || [];
  for (const l of lines) if (EXTENDED_HOURS.has(l.name)) l.hours = [EXTENDED_HOURS.get(l.name)];
  for (const def of definitions) {
    let l;
    try { l = makeLine(def, lines.length); }
    catch (error) {
      // 自定义种子可能缺少路段；不能把断路线路生硬接到另一条街，也不影响旧网发车。
      if (city.seed === 20261029 || !String(error.message).startsWith('no path for ')) throw error;
      continue;
    }
    if (!validPath(city, l.legs, l.loop) || (!l.loop && !validPath(city, l.legsBack, false))) continue;
    const local = l.type === 'community', night = l.type === 'night';
    const target = local ? 390 : night ? 610 : 540;
    const options = [];
    let span = 0;
    for (let k = 0; k < l.legs.length; k++) {
      const { edge, dirSign: dir } = l.legs[k], e = edges[edge], U = city.usableLength(e);
      const start = span + city.nodeRadius(dir > 0 ? e.a : e.b);
      span += e.length;
      if (e.bridge || e.roundaboutRole === 'ring') continue;
      const safeGap = e.cls === 'branch' ? 18 : 26;
      const gap = (next, sg) => {
        if (!next || e.lanes < 2) return safeGap;
        const other = edges[next.edge];
        return city.turnType(sg > 0 ? e.b : e.a, e, sg, e.lanes - 1, other, next.dirSign * sg * dir) === 'left'
          ? Math.max(safeGap, (e.lanes - 1) * 18) : safeGap;
      };
      const lo = l.loop ? safeGap : gap(l.legs[k - 1], -dir);
      const hi = U - gap(l.legs[k + 1] || (l.loop && l.legs[0]), dir);
      const candidate = (s, a, b) => {
        if (s < lo - 0.1 || s > hi + 0.1) return;
        const g = a || geomAt(e, dir, s);
        if (!a && !b && (conflict(g) || (!l.loop && conflict(geomAt(e, -dir, U - s))))) return;
        let distance = 330;
        for (const m of rail) {
          if (Math.abs(m.x - g.x) > distance || Math.abs(m.z - g.z) > distance) continue;
          distance = Math.min(distance, Math.hypot(m.x - g.x, m.z - g.z));
        }
        const anchor = def.serve?.includes(a?.name || b?.name);
        const cost = (a || b ? -0.45 : 0.34) - (330 - distance) / 210 - (anchor ? 7 : 0);
        options.push({ k, e, dir, s, at: start + s, a, b, cost });
      };
      for (const p of byEdge.get(edge) || []) {
        if (p.dirSign === dir) candidate(p.s, p, stops[p.pair]);
        else if (p.pair < 0) candidate(U - p.s, null, p);
      }
      const n = Math.max(1, Math.ceil((hi - lo) / 45));
      if (hi >= lo) for (let j = 0; j <= n; j++) candidate(lo + j * (hi - lo) / n, null, null);
    }
    options.sort((a, b) => a.at - b.at);
    let last, best = Infinity;
    const endpoint = d => Math.pow(Math.max(0, d - 75) / 125, 2);
    for (let i = 0; i < options.length; i++) {
      const p = options[i];
      p.score = endpoint(p.at) + p.cost;
      for (let j = i - 1; j >= 0; j--) {
        const q = options[j], segment = p.at - q.at;
        if (segment < 250 || (p.a?.name && p.a.name === q.a?.name)) continue;
        const v = q.score + Math.pow((segment - target) / (target * 0.55), 2) + p.cost;
        if (v < p.score) { p.score = v; p.prev = q; }
        if (segment > target * 3) break;
      }
      const score = p.score + endpoint(span - p.at);
      if (p.prev && score < best) { best = score; last = p; }
    }
    const selected = [];
    for (let p = last; p; p = p.prev) selected.push(p);
    selected.reverse();
    if (l.loop && selected.length && span - selected.at(-1).at + selected[0].at < 250) selected.pop();
    if (selected.length < 4) continue;
    const trim = (legs, a, b) => legs.slice(legs.findIndex(x => x.edge === a.e.id), legs.findIndex(x => x.edge === b.e.id) + 1);
    if (!l.loop) {
      l.legs = trim(l.legs, selected[0], selected.at(-1));
      l.legsBack = trim(l.legsBack, selected.at(-1), selected[0]);
    }
    l.roadStats = stats(city, l);
    if (l.roadStats.uturns || l.roadStats.xwayM) continue;
    for (const p of selected) {
      const a = p.a || makeStop(p.e, p.dir, p.s, p.b);
      l.stops.push(a.id);
      if (!l.loop) {
        const b = p.b || makeStop(p.e, -p.dir, city.usableLength(p.e) - p.s, a);
        l.stopsBack.unshift(b.id);
      }
    }
    l.hours = def.hours || (night ? [[22.5, 29.5]] : local ? [[6, 23.25]] : [[5.5, 23.5]]);
    l.headway = def.headway || (night ? 1200 : (local || l.roadStats.maxBusLength === 8) ? 360 : 540);
    lines.push(l);
    for (const id of [...l.stops, ...l.stopsBack]) stops[id].lines.push(l.id);
  }
}
