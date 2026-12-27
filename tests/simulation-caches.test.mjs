import assert from 'node:assert/strict';
import { SpatialHash } from '../src/traffic.js';
import { PassengerSystem, zoneCurve } from '../src/passengers.js';
import { installRoadGeometry } from '../src/city.js';
import { TrackPath } from '../src/metro/layout.js';

// 平移、跨格、格外停放的车辆仍按原桶顺序查询，清空后不留下旧位置。
const grid = new SpatialHash(25), cell = x => Math.floor(x/25), out = [];
for (const center of [0, -50, 4000, -9.5, 8500]) {
  grid.clear(center, center);
  assert.deepEqual(grid.query(0, 0, 1800, out), []);
  const items = [-1800, -851, -800, -799, -25, -24.99, 0, 0.1, 24.99, 25, 799, 800, 801, 1400]
    .flatMap(x => [-900, -25, 0, 800].map(z => ({x:x+center, z:z+center}))).reverse();
  for (const a of items) grid.add(a);
  for (const offset of [-900, 0, 790, 1500]) for (const r of [0, 12.1, 103, 910]) {
    const x = center + offset, z = center;
    const expected = items.filter(a => cell(a.x) >= cell(x-r) && cell(a.x) <= cell(x+r) &&
      cell(a.z) >= cell(z-r) && cell(a.z) <= cell(z+r))
      .sort((a,b) => cell(a.x)-cell(b.x) || cell(a.z)-cell(b.z));
    assert.deepEqual(grid.query(x,z,r,out), expected);
  }
}

const stops = [{ id:0, zone:'school', lines:[0], x:0, z:0 }];
const p = new PassengerSystem(null, {stops}, {paxBaseRate:.01});
p._acc[0] = 0;
let accrued = 0;
for (const [timeOfDay, weekend, zone, weather] of [[7.5,false,'school','clear'], [7.5,true,'school','rain'], [8,true,'park','clear'], [8,true,'mall','clear']]) {
  stops[0].zone = zone;
  p.update(.1, {timeOfDay, weekend, weather});
  accrued += .01 * (weather === 'rain' ? 1.15 : 1) * zoneCurve(zone, timeOfDay, weekend).gen * .1;
  assert.equal(p._acc[0], accrued);
}

const city = {nodes:[[0,0],[1,1],[1,-1],[2,0]].map(([x,z],id)=>({id,x,z,edges:[]})), edges:[]};
function connect(a,b) {
  const id = city.edges.length;
  city.edges.push({id,a,b,length:Math.SQRT2,cls:'arterial'});
  city.nodes[a].edges.push(id); city.nodes[b].edges.push(id);
}
connect(0,1); connect(0,2); connect(1,3); connect(2,3);
installRoadGeometry(city);
const route = () => city.findPath(0,3)?.map(l=>l.edge) ?? null;
assert.deepEqual(route(), [0,2]);
city.edges[0].removed = true;
assert.deepEqual(route(), [1,3]);
city.edges[1].oneway = -1;
assert.equal(route(), null);
city.edges[0].removed = false;
city.edges[0].allowedOutEdges = [];
assert.equal(route(), null);
delete city.edges[0].allowedOutEdges;
assert.deepEqual(route(), [0,2]);
connect(0,3); assert.deepEqual(route(), [4]);
const path = new TrackPath(1,[0,1,2].map(k=>({x:k*2,y:k/3,z:k,s:k+4,k:0,cant:0,piece:0})),[{elem:'a',i0:0,i1:2}]);
for (const d of [-4, 0, .2, path.d[1], path.length, path.length+3]) {
  assert.equal(path.yAt(d), path.pointAt(d).y);
  if (d >= 0 && d <= path.length) assert.equal(path.occupancy(0,d)[0].sMax, path.pointAt(d).s);
}
console.log('OK: moving spatial grid, demand invalidation, dynamic turn restrictions, rail interpolation');
