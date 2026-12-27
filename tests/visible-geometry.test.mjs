// 运行：node tests/visible-geometry.test.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cullStaticMesh, localFrustum, skyStream } from '../src/visible_geometry.js';

const verts = [], point = new THREE.Vector3();
for (let i = -20; i < 20; i++) for (let j = -20; j < 20; j++) {
  const x = i * 43, z = j * 51;
  verts.push(x, 0, z, x + 7, 0, z + 8, x, 8, z);
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
mesh.position.set(-6863, 0, -1120); mesh.rotation.y = .37; mesh.updateMatrixWorld();
cullStaticMesh(mesh, 90);
const main = new THREE.PerspectiveCamera(70, 1.9, .1, 800), mirror = new THREE.PerspectiveCamera(30, 4, .4, 120);
const shadow = new THREE.OrthographicCamera(-60, 60, 60, -60, 10, 600);
function check(camera, x, y, z, target) {
  camera.position.set(x, y, z).add(mesh.position);
  camera.lookAt(target); camera.updateMatrixWorld();
  if (camera === shadow) mesh.onBeforeShadow(null, mesh, main, shadow, geo);
  else mesh.onBeforeRender(null, null, camera, geo);
  const kept = geo.index.array.slice(0, geo.drawRange.count);
  const all = new Set(kept);
  assert(kept.every((v, i) => !i || v > kept[i - 1]));
  assert(kept.length > 0 && kept.length < verts.length / 3);
  const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (let i = 0; i < verts.length; i += 9) {
    const box = new THREE.Box3();
    for (let k = 0; k < 9; k += 3) box.expandByPoint(point.fromArray(verts, i + k).applyMatrix4(mesh.matrixWorld));
    if (view.intersectsBox(box)) for (let k = 0; k < 3; k++) assert(all.has(i / 3 + k));
  }
  return kept;
}
const target = mesh.position.clone();
const front = check(main, 0, 2, 16, target);
function checkAgain() { return check(main, 0, 2, 16, target); }
const version = geo.index.version;
assert.deepEqual(checkAgain(), front);
assert.equal(version, geo.index.version, '重复画面不应上传相同的索引');
check(mirror, 10, 3, -50, target);
check(shadow, 100, 200, 70, target);
assert.deepEqual(checkAgain(), front, '影子或后视镜的可见集不能污染主镜头');

const tile = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), new THREE.MeshBasicMaterial(), 3);
for (let i = 0; i < 3; i++) {
  tile.setMatrixAt(i, new THREE.Matrix4().makeScale(10, 36, 10).setPosition((i - 1) * 300, 0, -50));
  tile.setColorAt(i, new THREE.Color(i === 1 ? 'red' : 'blue'));
}
tile.computeBoundingSphere(); tile.updateMatrixWorld();
const stream = skyStream(tile);
main.position.set(0, 3, 0); main.lookAt(0, 3, -50); main.updateMatrixWorld();
stream.select(localFrustum(main, tile));
assert.equal(tile.count, 1);
assert.equal(tile.instanceColor.array[0], 1);
stream.enabled[1] = 0; stream.select(localFrustum(main, tile)); assert.equal(tile.count, 0);
stream.enabled[1] = 1; stream.select(localFrustum(main, tile)); assert.equal(tile.count, 1);
console.log('Visible geometry: main/mirror/shadow and skyline switching OK');

// 后视镜的渲染不能把阴影或矩阵更新永久关掉，第二帧必须继续用最新的太阳阴影。
const { Game } = await import('../src/game.js');
const { MIRROR_LAYER } = await import('../src/vehicles.js');
const draws = [], scene = new THREE.Scene();
let targetRT = null;
const renderer = {
  shadowMap: { autoUpdate: true },
  getRenderTarget: () => targetRT, setRenderTarget(rt) { targetRT = rt; },
  render(sc, camera) { draws.push([camera === main ? 'main' : 'mirror', sc.matrixWorldAutoUpdate, this.shadowMap.autoUpdate]); },
};
const game = Object.assign(Object.create(Game.prototype), {
  scene, renderer, camera: main, mirrorCam: mirror, mirrorRT: {}, mirrorT: 0, _mirrorEvery: .14,
  mesh: { userData: { mirror: {} } }, phys: { x: 0, y: 0, z: 0, length: 12, h: 0, pitch: 0 },
  clock: { getDelta: () => .03 }, rig: { inside: true, update() {} },
  input: { pollPad() {} }, update() {}, fpsAcc: 0, fpsN: 0,
});
game.frame(); game.frame();
assert.deepEqual(draws, [['mirror', true, true], ['main', false, false], ['main', true, true]]);
assert(main.layers.isEnabled(MIRROR_LAYER));
assert.equal(targetRT, null);
main.layers.enable(8);
game.mirrorT = 0; game.frame();
assert.deepEqual(draws.at(-1), ['main', false, true], '主镜头和镜面层不一致时重新计算阴影');
main.layers.disable(8);
renderer.render = (sc, camera) => { if (camera === main) throw new Error('test-render'); };
game.mirrorT = 0;
assert.throws(() => game.frame(), /test-render/);
assert(scene.matrixWorldAutoUpdate && renderer.shadowMap.autoUpdate);
console.log('Mirror cadence, layer fallback and renderer restoration OK');

// 真实生成器的正反四边形，叠有分离 UV/颜色/发光类别。逐属性校验不能漏面、合并
// 接缝、改变三角形顺序，镜头跑到另一侧、侧面以及阴影 pass 时都必须恢复。
const { GeoBuilder } = await import('../src/city_geo.js');
const gb = new GeoBuilder();
for (let i = 0; i < 225; i++) {
  const x = (i % 15) * .4 - 3, y = Math.floor(i / 15) * .4 - 3;
  for (const rot of [0,Math.PI]) gb.panel(x,y,0,rot,.3,.3,[0,0,1,1],[1,.4,.2]);
}
const facade = gb.build(), originalCount = facade.attributes.position.count;
const markers = new Float32Array(originalCount);
for (let i = 0; i < markers.length; i += 30) markers[i] = 2;
facade.setAttribute('attr', new THREE.BufferAttribute(markers, 1));
const reference = facade.clone();
const wall = new THREE.Mesh(facade,new THREE.MeshStandardMaterial());
wall.position.set(-4735,2,721); wall.rotation.y = .22; wall.updateMatrixWorld();
cullStaticMesh(wall,2);
assert(facade.attributes.position.count < originalCount * .75, '四边形重复角未复用');
function checkWall(z, front, shadowPass = false) {
  main.position.set(0,0,z).applyMatrix4(wall.matrixWorld);
  main.lookAt(wall.position); main.updateMatrixWorld();
  if (shadowPass) wall.onBeforeShadow(null,wall,main,main,facade);
  else wall.onBeforeRender(null,null,main,facade);
  const keep = facade.index.array.subarray(0,facade.drawRange.count);
  const expected = [];
  for(let i = 0; i < originalCount; i++) {
    if (shadowPass || front === null || (reference.attributes.normal.getZ(i) > 0) === front) expected.push(i);
  }
  assert.equal(keep.length, expected.length);
  for (const [name, attr] of Object.entries(facade.attributes)) {
    const old = reference.attributes[name].array, n = attr.itemSize;
    for (let i = 0; i < keep.length; i++) for (let j = 0; j < n; j++)
      assert.equal(attr.array[keep[i]*n+j],old[expected[i]*n+j], name);
  }
}
checkWall(40, true);
checkWall(-40, false);
checkWall(-40, false, true);
checkWall(-40, false);
wall.material.side = THREE.DoubleSide; checkWall(40, null);
console.log('Static geometry: backface filtering, mirror, two-sided, shadow, UV and attribute seams OK');

const { createCarMesh, createBikeMesh, setBlobShadows } = await import('../src/vehicles.js');
setBlobShadows(true);
const convoy = new THREE.Group(); convoy.rotation.y = .7; convoy.position.x = 90;
for (const vehicle of [createCarMesh('sedan'), createBikeMesh('ebike')]) {
  convoy.add(vehicle);
  const lod = vehicle.userData.setFar.lod, detail = vehicle.children[0];
  const origin = detail.matrixWorld.clone();
  vehicle.userData.setFar(true); vehicle.position.set(4,1,25); convoy.updateMatrixWorld(true);
  assert.equal(detail.visible,false);
  assert(detail.matrixWorld.equals(origin),'远壳模式不应再递归更新隐藏部件');
  assert(lod.visible && lod.matrixWorld.equals(vehicle.matrixWorld));
  for (const child of vehicle.children.filter(c => c.visible))
    assert(child.matrixWorld.equals(vehicle.matrixWorld.clone().multiply(child.matrix)));
  vehicle.position.set(5,2,26); vehicle.userData.setFar(false); convoy.updateMatrixWorld();
  assert(detail.visible && !lod.visible);
  assert(detail.matrixWorld.equals(vehicle.matrixWorld.clone().multiply(detail.matrix)), '近景首帧必须恢复完整变换');
}
console.log('Far car / rider transforms: inactive details skipped, visible shell and return frame OK');

const { saveUnlitWork } = await import('../src/local_lights.js');
const pbr = new THREE.MeshStandardMaterial(), sh = { fragmentShader:'#include <lights_fragment_begin>' };
const oldProgram = pbr.customProgramCacheKey();
saveUnlitWork(pbr); pbr.onBeforeCompile(sh);
assert.notEqual(pbr.customProgramCacheKey(), oldProgram);
assert.equal((sh.fragmentShader.match(/if \(directLight.visible\) RE_Direct/g) || []).length, 2);
assert(sh.fragmentShader.includes('getDirectionalLightInfo'));
for (const m of [new THREE.MeshBasicMaterial(), new THREE.MeshStandardMaterial()]) {
  if (m.isMeshStandardMaterial) m.onBeforeCompile = function existingHook() {};
  const hook = m.onBeforeCompile; saveUnlitWork(m);
  assert.equal(m.onBeforeCompile, hook, '不能覆盖电显、车厢补光等自定义材质程序');
}
console.log('Local lights: zero-contribution guards preserve custom shaders and sunlight OK');
