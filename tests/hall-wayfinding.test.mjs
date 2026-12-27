// node tests/hall-wayfinding.test.mjs — 全线建出真实站体、核对出站链路及图集。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { stationWalk, frame, entranceGateGeom } from '../src/metro/walk.js';
import { buildElevatedStation, buildUndergroundStation } from '../src/metro/render_station.js';
import { hallWayfinding } from '../src/metro/hall_wayfinding.js';
import { MetroRide } from '../src/explore/metro_ride.js';

const city = buildCity(), LA = getMetroLayout(city);
// 此测试只检测网格、图集和朝向。实际画字和光照由浏览器测试覆盖。
const ctx = new Proxy({ measureText: () => ({ width: 10 }) }, { get: (t, k) => t[k] ?? (() => ctx) });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
const labels = f => (f.groups || []).flatMap(g => g.labels).sort();
const outgoing = (f, label) => f.groups.find(g => g.labels.includes(label))?.arrow;
let boards = 0, exits = 0, maxHeight = 0, bad = [];
for (const st of LA.stations) {
  const sw = stationWalk(LA, st.id, city);
  const { B, info, atlas } = (st.kind === 'elevated' ? buildElevatedStation : buildUndergroundStation)(LA, st);
  const signs = info.wayfinding, available = st.entrances.filter(e => !e.closed);
  // 机场两站由 B 口街面换乘，并不是连通的付费区。验证的是乘客实际看到的完整文字。
  const outside = st.name === '机场' ? 10 : st.name === '机场航站楼' ? 4 : 0;
  const labelOf = e => outside && e.label === 'B口' ? 'B口 · 出站换乘' + outside + '号线' : e.label;
  if (outside) {
    assert.equal(st.streetTransfer?.label, 'B口');
    assert.equal(st.streetTransfer?.line, outside);
    assert.deepEqual(st.lines, [outside === 4 ? 10 : 4]);
    assert(!st.transfer);
    assert(available.some(e => e.label === 'B口'));
    assert(!signs.some(b => [b.front, b.back].some(f => f.lineId === outside)));
  }
  const show = (what, condition) => { if (!condition) bad.push(st.name + ' ' + what); };
  const at = (kind, c, end) => signs.find(b => b.kind === kind && b.lineId === c.lineId && b.end === end);
  boards += signs.length; exits += available.length;
  maxHeight = Math.max(maxHeight, atlas.H);
  show('atlas dimensions', atlas.W === 2048 && atlas.H <= 2048 && atlas.used - 2 <= atlas.H);
  show('atlas UV', B.sign.u.subarray(0, B.sign.nv * 2).every(q => Number.isFinite(q) && q >= 0 && q <= 1));
  const hallBoards = signs.filter(b => ['direct', 'passage', 'stair', 'tower'].includes(b.kind));
  show('mouth labels', hallBoards.flatMap(b => labels(b.front)).sort().join() === available.map(labelOf).sort().join());
  const junctions = signs.filter(b => b.kind === 'junction');
  show('junction count', junctions.length === (st.concourses.length > 1 ? 2 * st.concourses.length : 1));
  if (st.concourses.length > 1) for (const c of st.concourses) {
    assert.deepEqual(junctions.filter(b => b.lineId === c.lineId).map(b => b.end).sort(), [-1, 1]);
  }
  for (const b of junctions) for (const f of [b.front, b.back]) {
    show('junction labels', labels(f).join() === available.map(labelOf).sort().join());
  }
  for (const c of st.concourses) for (const end of [-1, 1]) {
    const F = sw.per[c.lineId].F;
    const bank = at('gate', c, end);
    const target = available.filter(e => e.kind === 'tower' ? Math.sign(F.L(e.tower.x, e.tower.z).u) === end
      : !e.joins.paid && e.joins.end === end && e.joins.lineId === c.lineId);
    const gates = sw.gates.filter(g => g.kind === 'line' && g.lineId === c.lineId && Math.sign(g.u) === end);
    if (!target.length) { show('phantom bank', !bank && !gates.length); continue; }
    show('real bank', gates.length && gates.every(g => g.exitLabels.join() === target.map(e => e.label).join()));
    show('gate ' + c.lineId + '/' + end, bank && labels(bank.front).join() === target.map(labelOf).sort().join() &&
      Math.cos(bank.h - F.h) * end > .99 && bank.back.title === '进站');
    const aisle = at('aisle', c, end);
    show('aisle ' + c.lineId + '/' + end, aisle && target.every(e => labels(aisle.front).includes(labelOf(e))));
    if (target.length < 2) continue; // 单个出口以门头确认，无额外分流点。
    for (const e of target.filter(e => e.passage?.length > 1 || e.kind === 'tower')) {
      const split = at('split', c, end), p = (e.passage || e.bridge).at(-1);
      const { u, v } = F.L(p.x, p.z);
      if (Math.abs(u) >= c.u1 - 3) continue;
      show('split ' + e.label, split && outgoing(split.front, labelOf(e)) === (end * v > 0 ? 'right' : 'left'));
    }
  }
  assert.equal(sw.gates.length, info.gates.length);
  for (const g of sw.gates) {
    const mesh = info.gates[g.idx];
    assert.ok(mesh && Math.hypot(mesh.u - g.u, mesh.v - g.v, mesh.y - g.y) < .001 && mesh.lid === g.lineId);
  }
  if (st.name === '晨光南') {
    const mouth = hallBoards.find(b => labels(b.front).includes('B口'));
    assert.equal(outgoing(mouth.front, 'B口'), 'up');
    assert.equal(outgoing(mouth.front, 'C口'), 'left');
  }
  for (const b of signs) {
    show('compact sign', b.w <= 4.3 && b.height <= .56);
    show(b.kind + ' unadvertised', [b.front, b.back].flatMap(labels).every(l => available.some(e => labelOf(e) === l)));
    const F = frame(b.x, b.z, b.h), y = sw.per[b.lineId].yC;
    for (let i = -4; i <= 4; i++) {
      const [x, z] = F.P(0, i * b.w / 8);
      const blocker = sw.blockers.find(o => {
        if (!(o.column || o.shaft || o.concWall) || o.y0 >= y + 3.1 || o.y1 <= y + 2.5) return false;
        const q = o.F.L(x, z);
        return q.u >= o.u0 && q.u <= o.u1 && q.v >= o.v0 && q.v <= o.v1;
      });
      if (blocker) { bad.push(st.name + ' ' + b.kind + ' sign in obstacle: ' + labels(b.front)); break; }
    }
  }
  if (st.name === '南门') {
    const c = st.concourses[0];
    assert.deepEqual(labels(at('direct', c, -1).front), ['A口']);
    assert.deepEqual(labels(at('gate', c, -1).front), ['C口']);
    assert.deepEqual(labels(at('gate', c, 1).front), ['B口', 'D口']);
    assert.equal(outgoing(at('split', c, 1).front, 'D口'), 'left');
    assert.equal(outgoing(at('split', c, 1).front, 'B口'), 'right');
    const closed = hallWayfinding({ ...st, entrances: st.entrances.map(e => e.label === 'C口' ? { ...e, closed: true } : e) }, entranceGateGeom());
    assert.ok(closed.every(b => ![b.front, b.back].flatMap(labels).includes('C口')));
    assert(!closed.some(b => b.kind === 'gate' && b.end < 0));
  }
  for (const mb of Object.values(B)) mb.free();
  atlas.tex.dispose();
}
console.log(`${LA.stations.length} stations, ${exits} open exits, ${boards} signs, atlas max 2048×${maxHeight}`);
assert.deepEqual(bad, []);

// 南门 A 口：图中位置到专用闸机约 6 米，不应回身绕站厅中心 45 米。
const p = {}, G = { city, metroOps: { trains: [] }, player: p, hud: {}, xcam: { yaw: 0 } };
const m = new MetroRide(G);
m._setStation(LA.stations.find(st => st.name === '南门').id);
m.ticket = { sid: m.sid }; m._exitLabel = 'A口';
const k = m.sw.kiosks.find(k => k.label === m._exitLabel);
function guide(u, v) {
  const [x, z] = k.F.P(u, v);
  Object.assign(p, { x, z, y: k.gates[0].y });
  m.cur = m.sw.stand(p.x, p.z, p.y)?.cell;
  assert.ok(m.cur);
  m._navTick(1);
  return m.guide;
}
const first = guide(-14.5, 4.2);
assert.match(first.text, /闸机/);
assert.ok(first.dist > 3 && first.dist < 8);
assert.ok(Math.cos(first.ang - k.F.h) < 0);
const last = k.gates.at(-1);
assert.match(guide(last.u - 1.2, last.v).text, /刷卡出站/);
assert.ok(m.tapGate());
assert.match(guide(last.u - 1.2, last.v).text, /通过闸机/);
guide(last.u + .65, last.v);
m._gateTick(.1);
assert.equal(m.ticket, null);
// 左侧楼梯与右侧扶梯：实际走过闸机，途中原来会反向提示“刷卡进站”。
for (const lane of [k.gates[0], last]) {
  m.ticket = { sid: m.sid };
  guide(lane.u - 1.3, lane.v);
  Object.assign(p, { v: 0, phase: 0, h: k.F.h });
  assert.ok(m.tapGate());
  for (let i = 0; i < 52; i++) {
    m._stationStep(1 / 30, { x: k.F.fx, z: k.F.fz, mag: 1 });
    m._gateTick(1 / 30); m._navTick(.5);
    if (m.ticket) continue;
    assert.match(m.guide.text, /上楼/);
    assert.ok(Math.cos(m.guide.ang - k.F.h) > .99);
  }
  assert.equal(m.ticket, null);
  assert.ok(m.cur === k.stairs || m.cur === k.esc);
}
m.cur = { kind: 'lift' }; m._navTick(1); assert.equal(m.guide, null);
console.log('南门 A 口：绕至正面 → 刷卡 → 通过专用闸机；电梯内不显示地面箭头');
