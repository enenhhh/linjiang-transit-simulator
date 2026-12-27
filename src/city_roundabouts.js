// A roundabout is a ground-road cycle, not a decoration over a four-way node.
import { AIRPORT, EXPANSION_RESERVES, POIS } from './city_plan.js';
import { pointInPoly } from './city_gen.js';

// Surveyed peripheral junctions: municipality/town-center/field connectors, away
// from the old town. Anchors identify sites on varying seeds without hard-coded graph IDs.
const SITES = [
  { id: 'wangjia', name: '王家大道环岛', x: -9717, z: -3459, roads: ['王家大道'], radius: 38 },
  { id: 'nanjiao', name: '南郊镇环岛', x: 2863, z: 8554, roads: ['南郊大道', '南郊镇环路'], radius: 42 },
  { id: 'beigang', name: '北岗镇环岛', x: 2710, z: -8715, roads: ['北岗大道', '北岗镇路'], radius: 40 },
  { id: 'donghu', name: '东湖田园环岛', x: 11267, z: -4465, roads: ['东湖田园路'], radius: 36 },
];
const TAU = Math.PI * 2;
const wrap = a => (a % TAU + TAU) % TAU;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const ringWidth = 5.5;
function segmentDist(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

export function appendRoundabouts(city) {
  const { nodes, edges, bounds } = city;
  const roundabouts = [], signs = [];
  const fits = (site, n) => {
    if (!city.districtOf(n.x, n.z)?.suburb || n.grade || n.edges.length < 3 || n.edges.length > 4) return null;
    const approaches = n.edges.map(id => {
      const e = edges[id], outer = nodes[city.otherEnd(e, n.id)], dirSign = e.b === n.id ? 1 : -1;
      return { e, outer, dirSign, a: Math.atan2(outer.z - n.z, outer.x - n.x) };
    }).sort((p, q) => q.a - p.a);
    if (!site.roads.every(name => approaches.some(({ e }) => e.name === name))) return null;
    if (approaches.some(({ e, outer }) => e.legacyClosedClass || e.bridge || e.closed || e.gradeSep || e.oneway || e.removed || e.style === 'old' || outer.roundaboutId || e.length < site.radius + city.nodeRadius(outer) + 52)) return null;
    const gaps = approaches.map((p, i) => wrap(p.a - approaches[(i + 1) % approaches.length].a));
    if (gaps.some(a => a < 0.95 || a > 3.28)) return null; // avoid cramped or one-sided merges
    const pad = site.radius + Math.max(...approaches.map(({ e }) => city.edgeHalfWidth(e) + (e.sw || 0))) + 7;
    if (n.x - pad < bounds.minX || n.x + pad > bounds.maxX || n.z - pad < bounds.minZ || n.z + pad > bounds.maxZ) return null;
    if (city.water.dist(n.x, n.z) < pad + 12 || city.inLandmark(n.x, n.z, pad)) return null;
    if (dist(n, AIRPORT.terminal) < pad + 330 || dist(n, AIRPORT.runway) < pad + AIRPORT.runway.len / 2 + 120) return null;
    if (city.parks.some(p => dist(p, n) < p.r + pad) || (city.metro.reserves || []).some(p => dist(p, n) < p.r + pad)) return null;
    if (city.metro.stations.some(p => dist(p, n) < pad + 120)) return null;
    if (city.metro.lines.some(l => l.track.some((p, i) => i > 0 && segmentDist(n, p, l.track[i - 1]) < pad + 18))) return null;
    if (EXPANSION_RESERVES.some(({ poly }) => pointInPoly(n.x, n.z, poly) || poly.some(([x, z], i) => {
      const [x2, z2] = poly[(i + 1) % poly.length];
      return segmentDist(n, { x, z }, { x: x2, z: z2 }) < pad;
    }))) return null;
    if (Object.values(POIS).some(p => dist(p, n) < 70)) return null; // keep legacy waypoint anchoring
    if (city.interchanges.some(p => dist(p, n) < pad + 135)) return null;
    if (roundabouts.some(p => dist(p, n) < p.radius + pad + 160)) return null;
    if (city.edgesNear(n.x, n.z, pad + 80).some(e => !n.edges.includes(e.id) && segmentDist(n, nodes[e.a], nodes[e.b]) < pad + city.edgeHalfWidth(e) + (e.sw || 0) + (e.gradeSep ? 6 : 0))) return null;
    return { n, approaches, gaps };
  };
  const setGeometry = e => {
    const a = nodes[e.a], b = nodes[e.b], dx = b.x - a.x, dz = b.z - a.z;
    e.length = e.length3D = Math.hypot(dx, dz);
    e.dir = { x: dx / e.length, z: dz / e.length };
  };
  for (const site of SITES) {
    const candidates = city.nodesNear(site.x, site.z, 360).map(id => nodes[id]).filter(n => dist(n, site) <= 360)
      .sort((a, b) => dist(a, site) - dist(b, site) || a.id - b.id);
    let match = null;
    for (const n of candidates) { match = fits(site, n); if (match) break; }
    if (!match) continue; // never force a site through another facility on a different seed
    const { n, approaches, gaps } = match;
    const { id, name, radius } = site;
    const { x, z, outer, ch } = n;
    const roundabout = { id, name, x, z, radius, circulation: 'ccw', edgeIds: [], nodeIds: [], polygon: [], approaches: [] };
    const makeNode = (a, junction) => {
      // Reuse the original node ID at the first junction. Every other ring ID is
      // appended after the pre-existing ground/elevated prefixes.
      const point = { x: x + Math.cos(a) * radius, z: z + Math.sin(a) * radius };
      const v = roundabout.nodeIds.length ? { id: nodes.length } : n;
      Object.assign(v, point, { y: 0, grade: 0, signal: false, edges: [], ch, outer, noSignal: true,
        roundaboutId: id, roundaboutRole: junction ? 'junction' : 'ring',
        surfaceRadius: junction ? Math.min(12, city.edgeHalfWidth(junction.e) + 3) : 2.2 });
      if (v !== n) nodes.push(v);
      roundabout.nodeIds.push(v.id);
      roundabout.polygon.push(point);
      return v;
    };
    for (const [i, approach] of approaches.entries()) {
      const { e, outer: out, a, dirSign } = approach;
      const v = makeNode(a, approach);
      if (dirSign > 0) e.b = v.id; else e.a = v.id;
      v.edges.push(e.id);
      e.roundaboutId = id; e.roundaboutRole = 'approach';
      setGeometry(e);
      roundabout.approaches.push({ edgeId: e.id, nodeId: v.id, outerNodeId: out.id, dirSign });
      // Arc samples between approaches limit heading changes without creating
      // tiny stubs where a normal road meets the polygon.
      const arc = gaps[i] * radius;
      const count = Math.max(1, Math.min(Math.ceil(arc / 27), Math.floor(arc / 22)));
      for (let k = 1; k < count; k++) makeNode(a - gaps[i] * k / count, null);
    }
    roundabout.polygon.push({ ...roundabout.polygon[0] });
    for (const [i, a] of roundabout.nodeIds.entries()) {
      const b = roundabout.nodeIds[(i + 1) % roundabout.nodeIds.length];
      const ring = { id: edges.length, a, b, cls: 'secondary', name, lanes: 1, laneWidth: ringWidth, median: 0, bikeW: 0, busLane: false,
        speedLimit: 25, grade: 0, gradeSep: false, y0: 0, y1: 0, oneway: 1, sw: 0, style: 'modern', ch, outer: true,
        ramp: false, closed: false, elevated: false, rough: false, parking: false, removed: false,
        kind: 'roundabout', roundaboutId: id, roundaboutRole: 'ring' };
      setGeometry(ring);
      edges.push(ring); nodes[a].edges.push(ring.id); nodes[b].edges.push(ring.id);
      roundabout.edgeIds.push(ring.id);
    }
    for (const [i, approach] of approaches.entries()) {
      const { e, dirSign } = approach;
      const destinations = approaches.map(({ e: exit, a }, j) => {
        if (i === j) return null;
        const turn = wrap(a - (approach.a + Math.PI) + Math.PI) - Math.PI;
        return { name: exit.name, targetEdge: exit.id, arrow: Math.abs(turn) < 0.55 ? 'straight' : turn > 0 ? 'right' : 'left', turn };
      }).filter(Boolean).sort((a, b) => a.turn - b.turn).map(({ turn, ...dest }) => dest);
      const back = Math.min(67, e.length - city.nodeRadius(approach.outer) - 5) / e.length;
      signs.push({ id: `${id}-approach-${i + 1}`, kind: 'roundabout', color: 'blue', roundaboutId: id, name, edge: e.id,
        t: dirSign > 0 ? 1 - back : back, dirSign, destinations, circulation: 'ccw' });
    }
    roundabouts.push(roundabout);
  }
  city.roundabouts = roundabouts;
  city.roundaboutSigns = signs;
  return roundabouts;
}
