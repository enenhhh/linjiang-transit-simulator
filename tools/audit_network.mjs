import { busDirections } from '../src/bus_directions.js';
// 线网/路网/配车体检：node tools/audit_network.mjs [out.json]
// 环境变量 BUSSIM_SRC 可指向另一份 src 目录（用于修复前后对比）。
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.env.BUSSIM_SRC || path.join(here, '..', 'src');
const imp = f => import(pathToFileURL(path.join(SRC, f)).href);
const { buildCity } = await imp('city.js');
const V = await imp('vehicles.js');
const city = buildCity();
const { lines, stops, edges, nodes } = city;
const P = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(q * (s.length - 1))] : 0; };
const R = {};
// ---- 站距 ----
const all = [], short = [], dupName = [], asym = [], tail = [];
for (const L of lines) for (const rev of busDirections(L)) {
  const g = city.routeGeometry(L, rev), ids = rev ? L.stopsBack : L.stops;
  for (let i = 1; i < g.stopAt.length; i++) {
    const d = g.stopAt[i].s - g.stopAt[i - 1].s; all.push(d);
    const a = stops[g.stopAt[i - 1].stopId], b = stops[g.stopAt[i].stopId];
    if (d < 200) short.push(`${L.name}${rev ? '↩' : '→'} ${a.name}→${b.name} ${d.toFixed(0)}m`);
    if (a.name === b.name) dupName.push(`${L.name}${rev ? '↩' : '→'} ${a.name}`);
  }
  const f = g.stopAt[0], l = g.stopAt[g.stopAt.length - 1];
  if (!L.loop && f && f.s > 300) tail.push(`${L.name}${rev ? '↩' : '→'} 首站前空驶 ${f.s.toFixed(0)}m`);
  if (!L.loop && l && g.length - l.s > 300) tail.push(`${L.name}${rev ? '↩' : '→'} 末站后空驶 ${(g.length - l.s).toFixed(0)}m`);
}
for (const L of lines) if (!L.loop && L.stops.length !== L.stopsBack.length) asym.push(`${L.name} ${L.stops.length}/${L.stopsBack.length}`);
R.stopSpacing = { n: all.length, min: +Math.min(...all).toFixed(0), p5: +P(all, .05).toFixed(0), p50: +P(all, .5).toFixed(0), p95: +P(all, .95).toFixed(0), max: +Math.max(...all).toFixed(0) };
R.shortGaps = short; R.sameNameConsecutive = dupName; R.dirAsym = asym; R.deadTails = tail;
// ---- 站名 ----
const byName = new Map(); for (const s of stops) { if (!byName.has(s.name)) byName.set(s.name, []); byName.get(s.name).push(s); }
R.stops = stops.length; R.stopNames = byName.size; R.unpaired = stops.filter(s => s.pair < 0).length;
R.fallbackNames = stops.filter(s => /[甲乙丙丁戊己庚辛壬癸]站$/.test(s.name)).length;
const termN = new Set(); for (const L of lines) if (!L.loop) for (const id of [L.stops[0], L.stops.at(-1)]) termN.add(stops[id].name);
R.terminalsNoSuffix = [...termN].filter(n => !/总站|机场|枢纽|接驳站|地铁站|火车站|高铁/.test(n));
// ---- 线路 ----
const circ = [], rep = [];
const eu = new Map();
for (const L of lines) {
  const g = city.routeGeometry(L, false), a = g.points[0], b = g.points[g.points.length - 1];
  const crow = Math.hypot(a.x - b.x, a.z - b.z);
  L._len = g.length; L._circ = L.loop ? null : g.length / crow;
  if (!L.loop && L._circ > 1.8) circ.push(`${L.name} ${L._circ.toFixed(2)}`);
  const seen = new Set(); let r = 0; for (const l of L.legs) { if (seen.has(l.edge)) r++; seen.add(l.edge); } if (r) rep.push(`${L.name} ${r}`);
  for (const e of seen) eu.set(e, (eu.get(e) || 0) + 1);
}
R.circuityOver1_8 = circ; R.repeatedEdges = rep;
let roadKm = 0, servedKm = 0; for (const e of edges) { if (e.closed || e.gradeSep) continue; roadKm += e.length; if (eu.has(e.id)) servedKm += e.length; }
R.roadKm = +(roadKm / 1000).toFixed(0); R.busServedKm = +(servedKm / 1000).toFixed(0);
// ---- 配车 ----
const fleet = {}, warn = [], table = [];
for (const L of lines) {
  const k = V.busTypeForLine(L), T = V.BUS_TYPES[k];
  fleet[k] = (fleet[k] || 0) + 1;
  const c = V.busCompatibilityForLine(L, k);
  if (c.warnings.length) warn.push(`${L.name}(${k}) ${c.warnings.length}`);
  const ai = new Set(); for (let s = 0; s < 24; s++) ai.add(V.busTypeForLine(L, s));
  const rs = L.roadStats || {};
  table.push({ name: L.name, type: L.type, loop: !!L.loop, trolley: !!L.trolley, stops: L.stops.length, stopsBack: L.stopsBack.length, lenKm: +(L._len / 1000).toFixed(1), circuity: L._circ ? +L._circ.toFixed(2) : null,
    headway: L.headway, bus: k, cap: T.maxPassengers, capPerHour: Math.round(T.maxPassengers * 3600 / L.headway), narrowM: Math.round(rs.narrowRoadM || 0), narrowPct: +((rs.narrowRatio || 0) * 100).toFixed(1),
    minTurnR: rs.minTurnRadius != null ? +rs.minTurnRadius.toFixed(1) : null, warnings: c.warnings.length, aiFleet: [...ai].join('/'), hours: L.hours ? L.hours.join('-') : '' });
}
R.fleetDefault = fleet; R.linesWithOwnWarning = warn; R.lineCount = lines.length;
R.fleetAI = {}; for (const L of lines) for (const k of (V.busFleetForLine ? V.busFleetForLine(L) : [V.busTypeForLine(L)])) R.fleetAI[k] = (R.fleetAI[k] || 0) + 1;
R.fleetWarnings = lines.flatMap(L => (V.busFleetForLine ? V.busFleetForLine(L) : []).filter(k => V.busCompatibilityForLine(L, k).warnings.length).map(k => L.name + ':' + k));
R.table = table;
// ---- 道路 ----
const nameLen = new Map(); for (const e of edges) { if (e.closed) continue; nameLen.set(e.name, (nameLen.get(e.name) || 0) + e.length); }
R.roadNames = nameLen.size; R.longestNames = [...nameLen].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, l]) => `${n} ${(l / 1000).toFixed(1)}km`);
let unsig = 0; for (const n of nodes) { const es = (n.edges || []).map(i => edges[i]).filter(e => e && !e.closed && !e.gradeSep); if (es.length >= 4 && es.some(e => e.cls === 'arterial') && !n.signal && !n.roundaboutId) unsig++; }
R.unsignalised4ArmArterial = unsig;
{ let m = 0, mt = 0; for (const n of nodes) { const es = (n.edges || []).map(i => edges[i]).filter(e => e && !e.closed && !e.gradeSep); const art = es.filter(e => e.cls === 'arterial').length, wide = es.filter(e => e.cls !== 'branch').length; if (es.length >= 4 && art >= 2 && wide >= 4 && !n.roundaboutId && !n.noSignal && !n.outer && !es.some(e => e.bridge)) { mt++; if (!n.signal) m++; } } R.majorCross = mt; R.majorCrossUnsignalised = m; }
R.busLaneStats = city.busLaneStats || null; R.netFix = city.netFix || null; R.signals = nodes.filter(n => n.signal).length;
let busLaneKm = 0, busLaneNoBusKm = 0; for (const e of edges) { if (e.closed || !e.busLane) continue; busLaneKm += e.length; if (!eu.has(e.id)) busLaneNoBusKm += e.length; }
R.busLaneKm = +(busLaneKm / 1000).toFixed(1); R.busLaneWithoutBusKm = +(busLaneNoBusKm / 1000).toFixed(1);
// ---- 地铁接驳 ----
const ms = city.metro?.stations || [];
R.metroStations = ms.length;
R.metroNoBus300 = ms.filter(m => !stops.some(s => Math.hypot(s.x - m.x, s.z - m.z) < 300)).map(m => m.name);
// ---- 修复轮 3：道路断面、匝道残段、能源站、广场、限高、简称、节点规模 ----
R.nodes = nodes.length; R.edgesOpen = edges.filter(e => !e.closed).length;
R.roadSections = city.roadSections || null;
R.motorwayStubs = city.motorwayStubs || null;
R.motorwayNotes = city.motorwayNotes || [];
R.interchanges = (city.interchanges || []).length;
R.energyStations = { gas: (city.energyStations || []).filter(e => e.kind === 'gas').length, charge: (city.energyStations || []).filter(e => e.kind === 'charge').length };
R.plazas = (city.plazas || []).length;
R.heightLimits = city.heightLimits || null;
R.linesWithHeightLimit = lines.filter(l => l.roadStats && l.roadStats.minHeightLimit != null).map(l => `${l.name}:${l.roadStats.minHeightLimit}`);
R.buildingLots = (city.buildingLots || []).length;
R.shortNames = stops.filter(s => s && s.short && s.short !== s.name).length;
R.usableUnder5m = city.usableLength ? edges.filter(e => !e.closed && city.usableLength(e) < 5).length : null;
R.buildMs = city.buildMs || null;
const out = process.argv[2];
if (out) fs.writeFileSync(out, JSON.stringify(R, null, 1));
const { table: _t, ...brief } = R;
console.log(JSON.stringify(brief, null, 1));
