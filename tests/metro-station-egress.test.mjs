// node tests/metro-station-egress.test.mjs
// 不能借另一排闸机绕路。以真实半径检查每条门道、缴费后可走到的每一个地面出口；
// 另查多线站换乘，关闭楼梯、扶梯、闸门，从一个站厅候梯点走向另一个。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { getMetroLayout } from '../src/metro/layout.js';
import { stationWalk, walkSearch } from '../src/metro/walk.js';
import { LIFT } from '../src/metro/lift.js';
import { hallWayfinding } from '../src/metro/hall_wayfinding.js';
import { entranceGateGeom } from '../src/metro/entrance_clearance.js';

const city = buildCity(), LA = getMetroLayout(city), failures = [];
let exits = 0, lanes = 0, banks = 0, reach = 0, signs = 0, area = 0, searched = 0, transfers = 0;
const compare = (cond, ...args) => { if (!cond) { failures.push(args); console.log('FAIL', ...args); } };
for (const st of [...LA.stations].sort((a,b) => b.lines.length - a.lines.length)) {
  const sw = stationWalk(LA, st.id, city);
  const boards = hallWayfinding(st, entranceGateGeom(), sw.towers.map(k => ({ T: k.plan, E: k.E })));
  signs += boards.length;
  area += boards.reduce((sum,b) => sum + b.w * b.height,0);
  const lifts = sw.lifts.filter(c => c.spec.purpose === 'platform');
  if (st.lines.length > 1) {
    const off = sw.cells.filter(c => c.kind !== 'floor');
    const saved = off.map(c => c.enabled);
    off.forEach(c => { c.enabled = false; });
    const stops = lifts.map(c => {
      const [x,z] = c.F.P(LIFT.stop,0);
      return {x,z,y:c.height(0),lid:c.spec.lineId};
    });
    const paths = [];
    for (let i = 0; i < stops.length; i++) {
      const a = stops[i];
      compare(sw.stand(a.x,a.z,a.y), st.name, a.lid, '候梯位被占');
      for (const b of stops.slice(i + 1)) {
        let route;
        for (const step of [.68,.38]) {
          route = walkSearch(sw, a, q => Math.hypot(q.x - b.x,q.z - b.z) < .64, { step, noGates:true, maxN:70000 });
          if (route?.pts?.length) break;
        }
        compare(route?.pts?.length && route.pts.every(p => p.cell.kind === 'floor' && p.cell.area === 'concourse'),
          st.name, a.lid, b.lid, '换乘需出站或爬梯');
        if (route?.pts) {
          transfers++;
          const d = route.pts.reduce((s,q,i,p) => i ? s + Math.hypot(q.x - p[i-1].x,q.z - p[i-1].z) : 0, 0);
          paths.push(a.lid + '↔' + b.lid + ':' + d.toFixed(1));
        }
      }
    }
    if (st.lines.length >= 3) console.log('三线',st.name,paths.join(', '));
    off.forEach((c,i) => { c.enabled = saved[i]; });
  }
  const groups = new Map();
  for (const g of sw.gates) {
    ++lanes;
    const key = g.lineId + ':' + (g.kind === 'line' ? Math.sign(g.u) : 'direct' + g.ent);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(g);
    const open = g.flap.on;
    g.flap.on = false;
    for (let i = -10; i <= 10; i++) {
      if (sw.stand(...g.F.P(g.u + i*.125,g.v),g.y)) continue;
      compare(false,st.name,key,g.idx,'闸道阻挡',i*.125);break;
    }
    g.flap.on = open;
  }
  const seen = new Set();
  for (const [key,G] of groups) {
    banks++;
    const g = G[Math.floor(G.length/2)], direct = g.kind === 'entrance';
    compare(g.exitLabels?.length,st.name,key,'出口为空');
    const goals = new Set(g.exitLabels);
    for (const k of goals) {
      compare(!seen.has(k),st.name,k,'重复分配');
      seen.add(k);
    }
    const [x,z] = g.F.P(g.u - g.paidDir * (direct ? .65 : 1.25),g.v);
    for (const step of direct ? [.30,.19] : [.58,.30,.21]) {
      const result = walkSearch(sw, {x,z,y:g.y}, q => {
        if (q.cell.kind === 'exit') goals.delete(sw.kiosks[q.cell.ent].label);
        return !goals.size;
      }, {step, noGates:true, noEsc:!direct, maxN:70000});
      searched += result?.n || 0;
      if (!goals.size) break;
    }
    compare(!goals.size,st.name,key,'无法抵达地面',...goals);
    reach += g.exitLabels.length - goals.size;
  }
  const advertised = st.entrances.filter(e => !e.closed).map(e => e.label);
  exits += advertised.length;
  compare([...seen].sort().join() === advertised.sort().join(),st.name,'闸机与可用出口不一致');
  if (st.name === '晨光南' || st.name === '西江') console.log(st.name, [...groups.entries()].map(([id,a]) => id+'→'+a[0].exitLabels.join('/')).join(', '));
}
console.log({stations:LA.stations.length, exits, reach, banks, lanes, transfers, signs, area, searched});
assert.deepEqual(failures, []);

