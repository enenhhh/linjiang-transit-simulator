// node tests/visible-instances.test.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { instanceCullPass, cullInstances } from '../src/visible_geometry.js';

const scene = new THREE.Scene(), root = new THREE.Group();
root.position.set(7160, 0, -8450);
root.rotation.y = -.32;
root.scale.set(.86,1,1.15);
scene.add(root);
const N = 180, pair = new THREE.InstancedMesh(new THREE.BoxGeometry(.7,2,5), new THREE.MeshLambertMaterial(), N);
const m = new THREE.Matrix4(), c = new THREE.Color();
for(let i=0;i<N;i++) {
  m.makeRotationY(i*.41).setPosition((i%9-4)*6, 0, 8*(Math.floor(i/9)-9));
  pair.setMatrixAt(i, m);
  pair.setColorAt(i, c.setRGB(i,0,1));
}
pair.frustumCulled = false;
root.add(pair);
cullInstances(pair);
scene.updateMatrixWorld();
const pass = instanceCullPass();
const main = new THREE.PerspectiveCamera(60, 2.16, .1, 1000);
const mirror = new THREE.PerspectiveCamera(20, 3, .3, 45);
const shadow = new THREE.OrthographicCamera(-6,6,6,-6,.1,180);
const original = pair.instanceMatrix.array, colors = pair.instanceColor.array;
const verify = (camera, angle) => {
  camera.position.copy(root.position);
  camera.rotation.y = angle;
  camera.updateMatrixWorld();
  const count = pair.count;
  const captured = original.slice(), saved = colors.slice();
  pass.select(scene,camera);
  const selected = new Set(), view = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(pair.matrixWorld));
  let last = -1;
  for(let i=0;i<pair.count;i++){
    pair.getColorAt(i,c);
    const id = c.r;
    assert(id > last);
    selected.add(id);
    last = id;
    assert.deepEqual(pair.instanceMatrix.array.slice(i*16,i*16+16),original.slice(id*16,id*16+16));
    assert.deepEqual(pair.instanceColor.array.slice(i*3,i*3+3),colors.slice(id*3,id*3+3));
  }
  for(let i=0;i<count;i++){
    const s = pair.geometry.boundingSphere.clone().applyMatrix4(m.fromArray(original,i*16));
    if(view.intersectsSphere(s)) assert(selected.has(i));
  }
  assert(pair.count<count);
  pass.restore();
  assert(pair.visible && pair.count === count);
  assert.equal(pair.instanceMatrix.array,original);
  assert.equal(pair.instanceColor.array,colors);
  assert.deepEqual(original,captured);
  assert.deepEqual(colors,saved);
  return selected;
};
const a = verify(main,0);
const version = pair.instanceMatrix.version;
assert.deepEqual(verify(main,0),a);
assert.equal(version,pair.instanceMatrix.version);
assert.notDeepEqual(verify(mirror,Math.PI),a);
assert.deepEqual(verify(main,0),a);
for(let i=0;i<45;i++){
  verify(main,i*.7);
  verify(mirror,Math.PI+i*.7);
  verify(shadow,i*.7);
}
pair.setMatrixAt(178,m.makeTranslation(0,0,-6));
pair.setColorAt(178,c.setRGB(178,1,0));
pair.instanceMatrix.needsUpdate = pair.instanceColor.needsUpdate = true;
assert(verify(main,0).has(178));
pair.count = 1;
pass.select(scene,mirror);
pass.restore();
assert.equal(pair.count,1); assert(pair.visible);
pair.count = N;
const lastVersion = pair.instanceMatrix.version;
pair.castShadow = true;
pass.select(scene,mirror);
assert.equal(pair.count,N);
assert.equal(pair.instanceMatrix.array,original);
pass.restore();
assert(pair.instanceMatrix.version > lastVersion);
assert.equal(pair.instanceMatrix.updateRanges.length,0);
pair.castShadow = false;
verify(main,0);
const xr = new THREE.ArrayCamera([main,mirror]);
pass.select(scene,xr);
assert.equal(pair.count,N);
assert.equal(pair.instanceMatrix.array,original);
pass.restore();
console.log('visible-instances: 135 rotating + repeated, dynamic, XR, shadow and restore checks OK');

// 对比旧烘焙方法：有索引/无索引混合、旋转缩放、多材质，不跨接缝合并。
// 只在测试中展开索引，原始顶点、法线、颜色顺序均应逐字节一致。
const { bakeVertexColorGeometry, shareBikeInstGeometry } = await import('../src/vehicles.js');
const model = new THREE.Group(), expected = { position: [], normal: [], color: [] };
for (const geometry of [new THREE.BoxGeometry(), new THREE.CylinderGeometry(.4,.7,2,18), new THREE.PlaneGeometry().toNonIndexed()]) {
  const piece = new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:0x436492 + model.children.length}));
  piece.position.set(.35,1.4,.15 * model.children.length);
  piece.rotation.set(.2,.7,.5); piece.scale.set(.7,1.2,1.05);
  model.add(piece); piece.updateMatrix();
  const flat = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(piece.matrix);
  for (const key of ['position','normal']) expected[key].push(...flat.getAttribute(key).array);
  for (let i=0;i<flat.attributes.position.count;i++) expected.color.push(...piece.material.color.toArray());
}
const indexed = bakeVertexColorGeometry(model);
assert(indexed.index && indexed.index.count > indexed.attributes.position.count);
const expanded = indexed.toNonIndexed();
for (const key of Object.keys(expected)) assert.deepEqual(expanded.getAttribute(key).array, Float32Array.from(expected[key]));
const bicycle = shareBikeInstGeometry(0x567899);
assert(bicycle.index && bicycle.attributes.position.count < bicycle.index.count*.7);
console.log('Indexed bake: mixed parts, position, normals, colours and bicycle index OK');
