import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { displayBusLines, displayStopLines, matchesBusAlias } from '../src/bus_line_order.js';
import { stopSignAtlas, arrivalBoardAtlas } from '../src/city_tex.js';

const { lines, stops } = buildCity();
const original = lines.slice(), shown = displayBusLines(Object.freeze(lines));
const rank = new Map(shown.map((l, i) => [l.id, i]));
assert.equal(rank.size, lines.length);
for (const line of shown) assert.equal(line, original[line.id]);
assert.deepEqual([...new Set(shown.map(l => l.type))], ['normal', 'brt', 'express', 'bridge', 'community', 'tourist', 'night']);
const family = type => shown.filter(l => l.type === type).map(l => l.name);
const oldCommunity = ['社区3', '社区5', '社区7', '社区9', '社区13', '社区15', '社区17', '社区19'];
assert.deepEqual(family('community').filter(n=>oldCommunity.includes(n)), oldCommunity);
for (const type of ['community','night']) {
  const names = lines.filter(l=>l.type===type).map(l=>l.name);
  const number = n => Number(n.match(/\d+/)[0]);
  assert.deepEqual(family(type), names.sort((a,b)=>number(a)-number(b)));
}
assert.deepEqual(family('express'), ['快1', '快2', '快3', '快15', '机场快线']);
assert.deepEqual(family('bridge'), ['高峰快线', '高峰快线2']);
const normal = family('normal'), numbered = normal.filter(n => /^\d+路$/.test(n));
assert.deepEqual(normal.slice(0, numbered.length), numbered.slice().sort((a, b) => parseInt(a) - parseInt(b)));
assert.deepEqual(normal.slice(numbered.length, numbered.length + 3), ['城郊专线', '城郊2路', '城郊3路']);
assert.deepEqual(displayBusLines([...lines].reverse()), shown);
const mixed = ['B12', 'B10', 'B2', 'B1', 'B2支12', 'B2支3'].map((name, id) => ({ type: 'brt', name, id }));
assert.deepEqual(displayBusLines(mixed).map(l => l.name), ['B1', 'B2', 'B2支3', 'B2支12', 'B10', 'B12']);
assert(matchesBusAlias({name: '社区7'}, '社区7路'));
assert(matchesBusAlias({name: 'B2'}, 'b2路'));
assert(!matchesBusAlias({name: '社区7'}, '7路'));
assert(!matchesBusAlias({name: '社区17'}, '社区1路'));
for (const stop of stops) {
  Object.freeze(stop.lines);
  const served = displayStopLines(stop, id => lines[id]);
  assert.deepEqual(served.map(l => l.id), stop.lines.slice().sort((a, b) => rank.get(a) - rank.get(b)));
}

// 同一块站牌：下方的静态途经线路按线号排，上方的实时班次仍按到站时间排。
const id = name => lines.find(l => l.name === name).id;
const sign = { id: 0, name: '排序测试站', lines: Object.freeze([id('社区15'), id('社区7')]) };
const prior = globalThis.document, labels = [];
const ctx = new Proxy({
  measureText: s => ({ width: s.length * 7 }),
  fillText: s => { if (s === '社区7' || s === '社区15') labels.push(s); },
  createLinearGradient: () => ({ addColorStop() {} }),
}, { get: (o, k) => o[k] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
try {
  const signAtlas = stopSignAtlas([sign], lines);
  assert.deepEqual(labels, ['社区7', '社区15']);
  const live = arrivalBoardAtlas([sign], lines);
  labels.length = 0;
  live.update({ arrivals: new Map([[0, [{lineId: id('社区7'), eta: 160}, {lineId: id('社区15'), eta: 45}]]]) });
  assert.deepEqual(labels, ['社区15', '社区7']);
  [...signAtlas.textures, ...live.textures].forEach(t => t.dispose());
} finally {
  globalThis.document = prior;
}
console.log('Bus list order, line IDs, station signs and ETA priority OK:', lines.length, 'lines /', stops.length, 'stops.');
