import { busDirections, loopDirection } from './bus_directions.js';
// 公交站台过街试点。两边必须是同名、相互配对的站台，不能用同名或直线距离代替通路。
// 只在同一路幅的人行道上沿道路找最近的斑马线；不跨越无通道的中分带、匝道或高差。
import { lineInService } from './bus_fit.js';
import { busHeadway } from './bus_service.js';

export const ACCESS_SPEED = 1.3;
const MAX_WALK = 550, MAX_TOTAL_WALK = 800;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const curbPoint = (a, nx, nz) => ({ x: a.x + nx, z: a.z + nz, y: .15 });
const atGrade = e => e && !e.removed && !e.closed && !e.oneway && !e.ramp && !e.outer &&
  !e.bridge && !e.elevated && !e.gradeSep && !e.tunnel && !e.roundaboutRole &&
  !e.noPed && !e.barrier && Math.max(Math.abs(e.y0 || 0), Math.abs(e.y1 || 0)) < .3 &&
  ['arterial', 'secondary', 'branch'].includes(e.cls);

function pairedStop(city, from) {
  const to = city.stops[from?.pair], e = city.edges?.[from?.edge];
  if (!to || to.id === from.id || to.pair !== from.id || !from.name || from.name !== to.name ||
      from.edge !== to.edge || Math.abs(from.dirSign) !== 1 || from.dirSign !== -to.dirSign ||
      Math.max(Math.abs(from.y || 0), Math.abs(to.y || 0)) > .5 || !atGrade(e) ||
      !city.edgeHalfWidth || !city.nodes || !e.dir) return null;
  const a = city.nodes[e.a], w = city.edgeHalfWidth(e);
  if (!a || !(w > 0)) return null;
  // 站台应确实在两侧人行道上，包括生成器配到同一路段上但沿路错开的情况。
  for (const s of [from, to]) {
    const lat = ((s.z - a.z) * e.dir.x - (s.x - a.x) * e.dir.z) * s.dirSign;
    if (!(lat > w && lat < w + (e.sw ?? city.sidewalk))) return null;
  }
  return to;
}

// 在道路局部坐标裁剪整段步行线。除正在过街的那一条路外，不得碰到车道、桥栏或匝道。
function segmentClear(city, a, b, crossEdge) {
  if (!city.edgesNear) return false;
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const e of city.edgesNear((a.x + b.x) / 2, (a.z + b.z) / 2, Math.hypot(dx, dz) / 2 + 40)) {
    if (e.removed || e.id === crossEdge || Math.min(e.y0 || 0, e.y1 || 0) > 3) continue;
    const n = city.nodes[e.a], x = a.x - n.x, z = a.z - n.z;
    const hw = city.edgeHalfWidth(e) + (e.bridge ? 3.6 : e.gradeSep || e.elevated || e.ramp ? 1.5 : .45);
    let lo = 0, hi = 1;
    const overlap = (start, delta, min, max) => {
      if (Math.abs(delta) < 1e-9) return start >= min && start <= max;
      const t1 = (min - start) / delta, t2 = (max - start) / delta;
      lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
      return lo <= hi;
    };
    const { x: fx, z: fz } = e.dir;
    if (overlap(x * fx + z * fz, dx * fx + dz * fz, -1, e.length + 1) &&
        overlap(z * fx - x * fz, dz * fx - dx * fz, -hw, hw)) return false;
  }
  return true;
}

function routeVia(city, zebras, from, to, dir) {
  let e = city.edges[from.edge];
  const left = [], right = [], side = dir * from.dirSign;
  const w = city.edgeHalfWidth(e), offset = w + (city.sidewalk || 6) * .45;
  // 最多穿过两个无岔口的连续道路线形节点；遇到路口必须使用本进口对应的横道。
  for (let k = 0; k <= 2; k++) {
    const n = city.nodes[dir > 0 ? e.b : e.a];
    if (!n || n.roundaboutId != null || n.outer || Math.abs(n.y || 0) > .3 ||
        distance(from, n) > MAX_WALK || (e.sw ?? city.sidewalk) < offset - w + .4) return null;
    const cw = zebras.get(n.id + ':' + e.id);
    const sd = side * dir;
    if (cw) {
      if (cw.closed || cw.blocked || !(cw.width > 0) || Math.abs((cw.y || 0) - (n.y || 0)) > .3 ||
          !(cw.len >= w * 2 - .2) || !n.edges.includes(e.id)) return null;
      const base = city.nodes[e.a];
      const u = (cw.x - base.x) * e.dir.x + (cw.z - base.z) * e.dir.z;
      if (!(u > 0 && u < e.length) || Math.abs((cw.z - base.z) * e.dir.x - (cw.x - base.x) * e.dir.z) > .2) return null;
      const nx = -e.dir.z * offset * sd, nz = e.dir.x * offset * sd;
      const points = [curbPoint(from, 0, 0), ...left, curbPoint(cw, nx, nz), curbPoint(cw, -nx, -nz),
        ...right.reverse(), curbPoint(to, 0, 0)];
      // 锐角路口的横道端点可能压到另一条行车道，不能在那里候行。
      if (points.slice(left.length + 1, left.length + 3).some(pt => city.carriageDist?.(pt.x, pt.z, e.id) < .5)) return null;
      let dist = 0;
      for (let i = 1; i < points.length; i++) dist += distance(points[i - 1], points[i]);
      if (!(dist <= MAX_WALK)) return null;
      // 地标围合面、出入口和临水地段不能只凭道路名称推断通行。
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], steps = Math.ceil(distance(a, b) / 3);
        if (!segmentClear(city, a, b, i === left.length + 2 ? e.id : null)) return null;
        for (let j = 0; j <= steps; j++) {
          const t = j / (steps || 1), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          if (city.inLandmark?.(x, z, .45) || city.water?.dist?.(x, z) < .6 || city.nearMetroEnt?.(x, z, .5)) return null;
        }
      }
      // 过街延误是规划余量，不替代实际行人信号或车辆避让。
      const delay = n.signal ? 40 : 12;
      return { from: from.id, to: to.id, cw, sd, u, points, crossIndex: 1 + left.length,
        road: e.name, signal: !!n.signal, dist, time: dist / ACCESS_SPEED + delay, delay };
    }
    if (n.signal || n.edges.length !== 2 || !e.name) return null;
    const next = city.edges[n.edges.find(id => id !== e.id)];
    if (!atGrade(next) || next.name !== e.name || next.cls !== e.cls ||
        Math.abs(city.edgeHalfWidth(next) - w) > .1 || (next.a !== n.id && next.b !== n.id)) return null;
    const nd = next.a === n.id ? 1 : -1;
    const dot = dir * nd * (e.dir.x * next.dir.x + e.dir.z * next.dir.z);
    if (dot < .98) return null;  // 弯道两侧必须连续；不切斜角抄近道。
    const nx = -(e.dir.z * dir + next.dir.z * nd) * side * offset / (1 + dot);
    const nz = (e.dir.x * dir + next.dir.x * nd) * side * offset / (1 + dot);
    left.push(curbPoint(n, nx, nz)); right.push(curbPoint(n, -nx, -nz));
    e = next; dir = nd;
  }
  return null;
}

// The airport's reserved feeder platforms are the one ground-level outer-road
// pair with an explicit, physically drawn public approach and an actual zebra.
// Never infer access at another outer road or between arbitrary stop IDs.
function airportCrossing(city, zebras, from) {
  if (!from?.airportTransferPlatform || !from.brt) return null;
  const h = city.airport?.hub, to = city.stops[from.pair], e = city.edges[from.edge];
  if (!to?.airportTransferPlatform || !to.brt || to.pair !== from.id || from.name !== to.name ||
      from.edge !== to.edge || Math.abs(from.dirSign) !== 1 || from.dirSign !== -to.dirSign ||
      !from.lines?.length || !to.lines?.length || !h?.busIds?.includes(from.id) || !h.busIds.includes(to.id) ||
      e?.name !== '机场路' || !e.outer || !atGrade({...e, outer:false}) ||
      Math.max(Math.abs(from.y || 0), Math.abs(to.y || 0)) > .3) return null;
  const links = h.access?.filter(x => (x.stopId === from.id || x.stopId === to.id) &&
    x.crossings?.length === 1 && x.crossings[0].at === 1) || [];
  for (const l of links) {
    const a = l.stopId === from.id ? from : to, b = a === from ? to : from;
    if (l.points?.length < 4 || distance(l.points[0],a)>.05 || distance(l.points[3],b)>.05) continue;
    const {node,edge} = l.crossings[0], n = city.nodes[node];
    const cw = zebras.get(node + ':' + edge), w = city.edgeHalfWidth(e);
    const u = cw && (cw.x-city.nodes[e.a].x)*e.dir.x+(cw.z-city.nodes[e.a].z)*e.dir.z;
    if (edge !== e.id || !n?.edges?.includes(e.id) || n.roundaboutId ||
        node !== a.airportAccessFrom || node !== b.airportAccessFrom ||
        Math.abs(n.y || 0)>.3 || !cw || cw.closed || cw.blocked || cw.width <= 0 ||
        Math.abs(cw.y || 0)>.3 || !(cw.len>=2*w-.2) || !(u>0&&u<e.length)) continue;
    const base = city.nodes[e.a], lat = p => -(p.x-base.x)*e.dir.z+(p.z-base.z)*e.dir.x,
      along = p => (p.x-base.x)*e.dir.x+(p.z-base.z)*e.dir.z, sd = Math.sign(lat(l.points[1]));
    if(!sd || Math.sign(lat(l.points[2]))!==-sd || Math.sign(lat(a))!==sd ||
        Math.sign(lat(b))!==-sd || Math.abs(lat(cw))>.2 ||
        [l.points[1],l.points[2]].some(p=>Math.abs(along(p)-u)>.2)) continue;
    // Traffic.passengerAtCrosswalk uses this exact native curb offset.
    // The feeder's original hub wait points are half a metre closer to the
    // road; align to the actual pedestrian trajectory rather than snap.
    const offset = w + (city.sidewalk || 6) * .45;
    if ([l.points[1],l.points[2]].some(p=>Math.abs(Math.abs(lat(p))-offset)>1)) continue;
    const nx=-e.dir.z*offset*sd, nz=e.dir.x*offset*sd;
    const points=[curbPoint(a,0,0),curbPoint(cw,nx,nz),curbPoint(cw,-nx,-nz),curbPoint(b,0,0)];
    let dist=0, legal=true;
    for(let i=1;i<points.length&&legal;i++){
      const p=points[i-1], q=points[i], d=distance(p,q), count=Math.ceil(d/3);
      dist+=d;
      if(!segmentClear(city,p,q,i===2?e.id:null)){legal=false;break;}
      for(let j=0;j<=count;j++){
        const t=j/(count||1),x=p.x+(q.x-p.x)*t,z=p.z+(q.z-p.z)*t;
        if(city.inLandmark?.(x,z,.45)||city.water?.dist?.(x,z)<.6||city.nearMetroEnt?.(x,z,.5)){legal=false;break;}
      }
    }
    if(!legal || !(dist<=MAX_WALK)) continue;
    const reverse=from!==a,delay=n.signal?40:12;
    if(reverse)points.reverse();
    return {from:from.id,to:to.id,cw,sd:reverse?-sd:sd,u,points,crossIndex:1,road:e.name,
      signal:!!n.signal,dist,time:dist/ACCESS_SPEED+delay,delay};
  }
  return null;
}

class PlatformAccess {
  constructor(city) {
    this.city = city;
    this.zebras = new Map((city.crosswalks || []).map(cw => [cw.node + ':' + cw.edge, cw]));
    this.paths = new Map(); this.distances = new Map();
  }
  crossing(fromId) {
    if (this.paths.has(fromId)) return this.paths.get(fromId);
    const from = this.city.stops[fromId], to = pairedStop(this.city, from);
    const paths = to ? [1, -1].map(d => routeVia(this.city, this.zebras, from, to, d)).filter(Boolean) : [];
    const best = paths.sort((a, b) => a.time - b.time)[0] || airportCrossing(this.city,this.zebras,from);
    this.paths.set(fromId, best);
    return best;
  }
  // 缓存实际站距，不存每条线几千个几何采样点。乘客流可直接复用交通层已有的几何。
  ride(line, rev, a, b, getGeo) {
    const seq = rev ? line.stopsBack : line.stops;
    const i = seq?.indexOf(a) ?? -1, j = seq?.indexOf(b) ?? -1;
    if (i < 0 || j < 0 || i === j || (i > j && !(line.loop && j === 0))) return null;
    const key = line.id * 2 + Number(rev);
    if (!this.distances.has(key)) {
      const g = getGeo?.(line, rev) || this.city.routeGeometry?.(line, rev);
      if (!g?.stopAt) return null;
      this.distances.set(key, { length: g.length, metres: new Map(g.stopAt.map(q => [q.stopId, q.s])) });
    }
    const g = this.distances.get(key);
    let dist = g.metres.get(b) - g.metres.get(a);
    if (line.loop && i > j) dist += g.length;
    if (!(dist > 0 && Number.isFinite(dist))) return null;
    const stops = (j - i + seq.length) % seq.length;
    return { dist, stops, ride: dist / 7 + stops * 20, directionName: loopDirection(line, rev) || this.city.stops[seq.at(-1)].name };
  }
  /** 保留原始起终点；至多比较 2×2 个站台组合。只换乘车站台，不凭空生成换乘客。 */
  choose(fromId, toId, hour, { eligible, timeScale = 4, fixed = false, getGeo } = {}) {
    const city = this.city, from = city.stops[fromId], to = city.stops[toId];
    if (!from || !to || from.id === to.id || from.name === to.name) return null;
    const peer = s => pairedStop(city,s) || (s.airportTransferPlatform && this.crossing(s.id) ? city.stops[s.pair] : null);
    const from2 = peer(from), to2 = peer(to);
    let same = null, alt = null;
    const evaluate = (a, b, alternate) => {
      if (!a || !b) return;
      for (const id of a.lines) {
        const line = city.lines[id];
        if (!line || !b.lines.includes(id) || !lineInService(line, hour)) continue;
        if (!alternate && !line.pilotExpress && eligible && !eligible.has(id)) continue;
        for (const rev of busDirections(line)) {
          const seq = rev ? line.stopsBack : line.stops;
          const i = seq?.indexOf(a.id) ?? -1, j = seq?.indexOf(b.id) ?? -1;
          if (i < 0 || j < 0 || !(i < j || (line.loop && j === 0 && i > 0))) continue;
          const access = a !== from ? this.crossing(from.id) : null;
          const egress = b !== to ? this.crossing(b.id) : null;
          if ((a !== from && !access) || (b !== to && !egress) ||
              (access?.dist || 0) + (egress?.dist || 0) > MAX_TOTAL_WALK) continue;
          const walk = access?.time || 0;
          const arrival = fixed ? hour : hour + walk * timeScale / 3600;
          const wait = busHeadway(line, arrival % 24, timeScale, rev) / 2;
          if (!lineInService(line, arrival) || !lineInService(line, fixed ? hour : arrival + wait * timeScale / 3600)) continue;
          const ride = this.ride(line, rev, a.id, b.id, getGeo);
          if (!ride) continue;
          const bus = { type: 'bus', lineId: id, rev, fromStopId: a.id, toStopId: b.id, ...ride, wait, time: ride.ride + wait };
          const time = walk + bus.time + (egress?.time || 0);
          const option = { access, bus, egress, time };
          if (alternate || line.pilotExpress) { if (!alt || time < alt.time) alt = option; }
          else if (!same || time < same.time) same = option;
        }
      }
    };
    evaluate(from2, to2, true); evaluate(from, to2, true); evaluate(from2, to, true);
    if (!alt && !from.lines.some(id => city.lines[id]?.pilotExpress)) return null;
    evaluate(from, to, false);
    // 防止估算噪声导致换边：至少快一分钟，且节约一成；没有直达对照时沿用原方案。
    if (!same || !alt || same.time - alt.time < Math.max(60, same.time * .1)) return null;
    return { ...alt, originalTime: same.time, original: same.bus };
  }
}

const cache = new WeakMap();
export function platformAccess(city) {
  if (!cache.has(city)) cache.set(city, new PlatformAccess(city));
  return cache.get(city);
}
