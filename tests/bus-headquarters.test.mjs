// node tests/bus-headquarters.test.mjs
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { BUS_HQ_NAME, HQ_PLOT } from '../src/bus_headquarters.js';
import { buildLandmarks } from '../src/city_landmarks.js';
import { facadeGeometry, facadeVisible } from '../src/city_facades.js';
import { WorldQuery } from '../src/explore/world_query.js';
import { intersectsRailSite, railPoint } from '../src/rail_hubs.js';
import { depotReservesAt } from '../src/bus_depot_layout.js';
import { installRoadNav } from '../src/phone_roadnav.js';

const city = buildCity(), world = new WorldQuery(city);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const sites = city.landmarks.filter(l => l.kind === 'busHQ');
assert.equal(sites.length, 1);
const [hq] = sites, c = Math.cos(hq.rot), s = Math.sin(hq.rot);
assert.equal(hq.name, '临江市公共交通有限公司');
assert.equal(hq.name, BUS_HQ_NAME);
const stops = city.stops.filter(st => st.name === '环城路富民巷口' && st.lines.length);
const [stop] = stops.sort((a, b) => distance(a, hq) - distance(b, hq));
const [depot] = [...city.busDepots].sort((a, b) => distance(a.gate, hq) - distance(b.gate, hq));
assert(distance(hq, stop) < 25);
assert(distance(hq, depot.gate) < 250);
assert(!city.inLandmark(hq.x, hq.z, .4) && !world.inLandmark(hq.x, hq.z, .4));
const inside = railPoint(hq, 0, -15);
assert(city.inLandmark(inside.x, inside.z) && world.inLandmark(inside.x, inside.z));
// 独立检查整块用地；保留人行道、场站出车道及地铁出入口。
for (const lot of [...city.buildingLots, ...city.compounds, ...city.plazas]) {
  const dx = lot.x - hq.x, dz = lot.z - hq.z;
  assert(!intersectsRailSite({
    x: dx*c - dz*s, z: dx*s + dz*c, w: lot.w, d: lot.d, rot: (lot.rot || 0) - hq.rot,
  }, HQ_PLOT));
}
for (let u = -HQ_PLOT.hw; u <= HQ_PLOT.hw; u += 2) {
  for (let v = -HQ_PLOT.hd; v <= HQ_PLOT.hd; v += 2) {
    const {x, z} = railPoint(hq, u, HQ_PLOT.z + v);
    assert(city._roadDist(x, z) > -.01 && !city.nearMetroEnt(x, z, 3));
    assert(!city.water.inWater(x, z, 4) && !depotReservesAt(city.busDepots, x, z, 2));
  }
}
// 从最近站台走到导航终点，再穿过雨棚下方；实体外墙拦住继续向北的玩家。
const path = [stop, hq, railPoint(hq, 0, -8.4)];
let player = stop;
for (let i = 1; i < path.length; i++) {
  const a = path[i-1], b = path[i], n = Math.ceil(distance(a, b)/.25);
  for (let j = 1; j <= n; j++) {
    const p = { x:a.x+(b.x-a.x)*j/n, z:a.z+(b.z-a.z)*j/n };
    player = world.moveCircle(player.x, player.z, p.x, p.z, .4, world.groundY(player.x,player.z));
    assert(distance(player, p) < .005);
  }
}
assert(world.moveCircle(player.x, player.z, inside.x, inside.z, .4).blocked);
class Nav {}
installRoadNav(Nav);
const nav = Object.assign(new Nav(), {city, _loc:stop});
for (const term of [BUS_HQ_NAME, '公交总公司', '公交公司', '临江公交']) {
  const hit = nav._placeMatches(term).find(q => q.name === BUS_HQ_NAME);
  assert(hit && distance(hit, hq) < .001, term);
}
const layer = buildLandmarks({landmarks:[hq], edges:[]});
const {geom, signs} = facadeGeometry(hq);
const count = mesh => mesh.attributes.position.count / 3;
const far = count(layer.main) + count(layer.glass) + count(layer.lit);
const near = count(geom) + 2 * signs.length;
assert(far > 0 && far < 300 && near > 0 && near < 1000);
assert.deepEqual(signs.map(m => m.text[0]), [BUS_HQ_NAME, '乘客服务中心', '运营调度中心']);
assert(signs.every(m => m.y > 3 && m.rot === hq.rot && m.w > 6));
const rec = { lm:hq, radius:Math.max(hq.w,hq.d) / 2 + 195, root:{visible:false} };
assert(facadeVisible(rec, stop, false) && !facadeVisible(rec, stop, true));
assert(!facadeVisible(rec, railPoint(hq, 0, 260), false));
for (const obj of [layer.main, layer.glass, layer.lit, geom]) {
  assert(obj.attributes.position.array.every(Number.isFinite));
  obj.dispose();
}
console.log(hq.name, stop.name, stop.lines.map(i => city.lines[i].name), distance(hq, stop).toFixed(1)+'m',
  depot.name, distance(hq,depot.gate).toFixed(1)+'m', {far,near});
