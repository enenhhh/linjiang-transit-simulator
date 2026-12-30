// node tests/perf2903-skyline.test.mjs — real skyline builder and scene restore,
// with unrelated map, texture and simulation stages stubbed out.
import assert from 'node:assert/strict';
import * as T from 'three';
import { World, renderWorld } from '../src/world.js';
import { localFrustum } from '../src/visible_geometry.js';
import { chunkKey } from '../src/city_furniture.js';
import { saveUnlitWork } from '../src/local_lights.js';

const lot = {x:100, z:-80, w:16, d:12, h:12, rot:.46, type:'residential'};
const buildingLots = [lot, {...lot, x:112, h:60}, {...lot, x:2200, w:-1}, {...lot, x:4200, d:0}];
const scene = new T.Scene(), world = new World(scene, {buildingLots}, 'medium', true);
for (const stage of ['_materials','_lights','_ground','_index','_globalRoads','_landmarks','_metro',
                     '_shelters','_depots','_signals','_trolley','_rain','setQuality']) world[stage] = () => {};
world.globalGrp = new T.Group(); world.sky = {};
for (const _ of world.buildSteps()) { /* install production hooks */ }
scene.updateMatrixWorld();
const [tile, negative, zero] = world.skyTiles, geo = tile.geometry, mat = tile.material;
assert.equal(negative.geometry, geo); assert.equal(zero.geometry, geo);
const original = new T.BoxGeometry(), ix = Array.from(original.index.array);
const full = ix.filter((_, i) => i < 18 || i >= 24); // original minus -Y
const walls = ix.filter((_, i) => i < 12 || i >= 24); // also omit +Y
const index = geo.index, version = index.version, sphere = tile.boundingSphere.clone();
const matrices = tile.instanceMatrix.array.slice(), colors = tile.instanceColor.array.slice();
const renderer = {xr:{isPresenting:false}};
const main = new T.PerspectiveCamera(66, 1561 / 721, .1, 2150);
const mirror = new T.PerspectiveCamera(30, 4, .4, 120);
const move = (cam, y) => { cam.position.set(100,y,0); cam.updateMatrixWorld(); return cam; };
move(main, 1.86); move(mirror, 2.4); mirror.rotation.y = Math.PI; mirror.updateMatrixWorld();
function check(expected) {
  const {start,count} = geo.drawRange;
  assert.deepEqual(Array.from(geo.index.array.slice(start, start+count)), expected);
  assert.equal(geo.index, index); assert.equal(index.version, version);
  assert.equal(geo.groups.length, 0); assert(tile.boundingSphere.equals(sphere));
}
function draw(cam, expected, mesh=tile) {
  mesh.onBeforeRender(renderer, scene, cam, geo, mesh.material, null); check(expected);
}
check(full); draw(main, walls); draw(mirror, walls); draw(move(main, 4), walls);
draw(move(main, 4.001), full); draw(move(main, 35), full); draw(move(main, 1.86), walls);
draw(main, full, negative); draw(main, walls); draw(main, full, zero);
assert.equal(tile.count, 2); assert.deepEqual(tile.instanceMatrix.array, matrices);
assert.deepEqual(tile.instanceColor.array, colors);
// A nonstandard pass must always switch away from the shared walls-only range.
for (const camera of [new T.OrthographicCamera(), new T.ArrayCamera(),
                       new T.PerspectiveCamera(66, 1, .1, 1e7), move(main.clone(), -1e7)]) {
  draw(main, walls); draw(camera, full);
}
const altered = main.clone(); altered.projectionMatrix.elements[0] *= -1; draw(altered, full);
const oblique = main.clone(); oblique.projectionMatrix.elements[2] = .1; draw(oblique, full);
const stale = main.clone(); stale.matrixWorldInverse.elements[13] += 50; draw(stale, full);
const distant = main.clone(); distant.position.x = 1e8; distant.updateMatrixWorld(); draw(distant, full);
for (const [obj,key,value] of [[mat,'wireframe',true],[mat,'side',T.DoubleSide],[mat,'side',T.BackSide],
    [mat,'transparent',true],[mat,'displacementMap',{}],[mat,'onBeforeCompile',()=>{}],
    [renderer.xr,'isPresenting',true],[scene,'overrideMaterial',{}],[tile,'castShadow',true]]) {
  draw(main, walls); const prev = obj[key]; obj[key] = value; draw(main, full); obj[key] = prev;
}
for (const scale of [-1, 0, 2]) {
  tile.scale.x = scale; scene.updateMatrixWorld(); draw(main, full);
}
tile.scale.x = 1; scene.updateMatrixWorld(); saveUnlitWork(mat); draw(main, walls);
tile.onBeforeShadow(renderer, tile, main, mirror); check(full);
// A loaded block hides the original instances by mask, not a zero scale.
const select = () => tile.stream.select(localFrustum(main, world.root));
select(); assert.equal(tile.count, 2);
world._skyShow(chunkKey(lot.x, lot.z), false); select(); assert.equal(tile.count, 0);
world._skyShow(chunkKey(lot.x, lot.z), true); select(); assert.equal(tile.count, 2);
assert.deepEqual(tile.instanceMatrix.array, matrices); assert.deepEqual(tile.instanceColor.array, colors);
draw(main, walls); scene.onAfterRender(renderer, scene, main); check(full);
renderer.render = () => { draw(main, walls); throw new Error('test abort'); };
assert.throws(() => renderWorld({world,scene,renderer}, main), /test abort/); check(full);
console.log('Skyline: 10 -> 8 triangles, stable indices, pass fallbacks and restore OK');
