// Two disjoint strips of triangles. Only the camera at the matching X sees one.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cullStaticMesh } from '../src/visible_geometry.js';

const positions = [], uv = [], size = 96 * 3;
for (const x of [-8, 8]) {
  for (let i = 0; i < 96; i++) {
    positions.push(x, 0, -5, x + 1, 0, -5, x, 1, -5);
    for (let j = 0; j < 3; j++) uv.push(x < 0 ? .25 : .75, .5);
  }
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('farChunk', new THREE.Float32BufferAttribute(uv, 2));
const mask = new THREE.DataTexture(new Uint8Array(8), 2, 1);
const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
cullStaticMesh(mesh, 4, true, mask);
const index = geo.index, data = index.array;
// This geometry has no quad remap. Only saving the active slot slices the live index.
let saves = 0;
const sliceView = data.subarray;
data.subarray = function (...args) { saves++; return sliceView.apply(this, args); };
function camera(x) {
  const cam = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 10);
  cam.position.x = x;
  return cam;
}
function check(cam, x, shadow = false) {
  cam.position.x = x;
  cam.updateMatrixWorld();
  if (shadow) mesh.onBeforeShadow(null, mesh, null, cam);
  else mesh.onBeforeRender(null, null, cam);
  const offset = x === 8 ? size : 0;
  const count = !x || (!shadow && mask.image.data[offset ? 4 : 0]) ? 0 : size;
  assert.equal(geo.index, index);
  assert.equal(index.array, data);
  assert.equal(geo.drawRange.count, count);
  for (let i = 0; i < count; i++) assert.equal(data[i], offset + i);
}

const main = camera(-8), rear = camera(8), shadow = camera(-8);
for (let i = 0; i < 15; ++i) check(main, i % 2 ? 8 : -8);
assert.equal(saves, 0, 'single-pass motion should not back up the live buffer');
const version = index.version;
check(main, -8);
assert.equal(index.version, version);
check(rear, 8);
check(shadow, -8, true);
check(main, -8);
assert.equal(saves, 3);
check(rear, 8);
check(main, -8);
assert.equal(saves, 3, 'restoring cached passes should not dirty them');

check(main, 8); // a previous packed copy exists, but is now stale
check(main, 0);
check(rear, 8);
check(main, 0);
check(main, -8);
mask.image.data[0] = 255; mask.needsUpdate = true;
check(main, -8);
check(shadow, -8, true);
check(main, -8);
mask.image.data[0] = 0; mask.needsUpdate = true;
check(main, -8);
check(camera(8), 8);
check(main, -8);
check(camera(8), 8); // fourth screen camera recycles the active main slot
check(main, -8);
check(rear, 8);
geo.dispose();
check(main, -8);
check(rear, 8);
geo.dispose(); mask.dispose(); mesh.material.dispose();
