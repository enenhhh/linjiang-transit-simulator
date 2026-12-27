// node tests/station-diagram.test.mjs —— 全部站点/换乘层、真实三角形方向和可达性，不只看坐标表是否含站名。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { stationWalk } from '../src/metro/walk.js';
import { buildUndergroundStation, buildElevatedStation } from '../src/metro/render_station.js';
import { MAP_STATIONS, RAILS, diagramLabels } from '../src/metro/diagram.js';
import { AIRPORT_FAST_NAMES } from '../src/metro/airport10.js';
import { canReadMap } from '../src/explore/metro_map.js';

const city = buildCity(), M = city.metro, LA = getMetroLayout(city);
const ctx = new Proxy({ measureText: t => ({ width: t.length * 23 }) }, { get: (t, k) => t[k] ?? (() => ctx) });
const prior = globalThis.document;
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const sorted = a => [...a].sort((a,b) => a - b);
assert.equal(RAILS.length, M.lines.length);
for (const l of RAILS) {
  assert.deepEqual(l.stops, LA.lines.get(l.id).stations.map(q => M.stations[q.id].name));
  assert(l.d.startsWith('M') && l.d.includes('L'));
}
assert.equal(M.stations.length, MAP_STATIONS.length);
assert.deepEqual(MAP_STATIONS.filter(s => s.express).map(s => s.name).sort(), [...AIRPORT_FAST_NAMES].sort());
assert.equal(diagramLabels(M).get('西江'), '临江西站');
const counts = { concourse: 0, platform: 0, wall: 0, lift: 0, reachable: 0, maxH: 0, styles: {} };
const blocked = [], missed = [], noWall = [];
try {
  for (const S of M.stations) {
    const st = LA.stationLayout(S.id), sw = stationWalk(LA, S.id, city);
    const node = MAP_STATIONS.find(q => q.name === S.name);
    assert.deepEqual(sorted(node.lines), sorted(S.lines), S.name + ' 换乘关系');
    const build = S.kind === 'elevated' ? buildElevatedStation : buildUndergroundStation;
    const { B, info, atlas, per } = build(LA, st), { networkBoards: boards, stationTheme } = info;
    counts.styles[stationTheme] = (counts.styles[stationTheme] || 0) + 1;
    counts.maxH = Math.max(counts.maxH, atlas.H);
    assert.equal(boards.length * 6, B.diagram.nv, S.name + ' 灯箱数');
    const ok = new Set();
    if (!boards.some(b => b.type === 'wall')) noWall.push(S.name);
    for (const [j, b] of boards.entries()) {
      counts[b.type]++; counts[b.level]++;
      const [x,,z] = b.position, [nx,,nz] = b.facing;
      const y = b.level === 'concourse' ? per[b.lineId].yC : per[b.lineId].yP;
      const tag = [S.name, b.lineId, b.level, b.type].join('/');
      for (let i = j * 6; i < (j + 1) * 6; i++) {
        const { p, n, u } = B.diagram;
        const right = (p[i * 3] - x) * nz - (p[i * 3 + 2] - z) * nx;
        assert(n[i * 3] * nx + n[i * 3 + 2] * nz > .999, tag + ' 朝向错误');
        assert(right * (u[2 * i] - .5) > .1, tag + ' 左右镜像');
        assert((p[i * 3 + 1] - b.position[1]) * (u[2 * i + 1] - .5) > .1, tag + ' 上下倒置');
      }
      const readable = [1.7, 1.22, 2.3, .85].some(d => [0,.42,-.42].some(a => {
        const hit = sw.stand(x + nx*d + nz*a, z + nz*d - nx*a, y);
        return hit?.cell?.level === b.level && canReadMap({ S, space:'station', cur:hit.cell });
      }));
      if (!readable) blocked.push(tag); else {
        counts.reachable++;
        ok.add(b.lineId + '/' + b.level);
      }
    }
    for (const id of S.lines) for (const k of ['concourse', 'platform']) if (!ok.has(id + '/' + k)) missed.push([S.name, id, k]);
    for (const mb of Object.values(B)) mb.free();
    atlas.tex.dispose();
  }
} finally { globalThis.document = prior; }
console.log({ counts, missed, noWall, blocked: blocked.length, examples: blocked.slice(0, 10) });
assert.deepEqual(missed, []);
assert.deepEqual(blocked, []);
assert.deepEqual(noWall, []);
assert(counts.maxH <= 2048);
