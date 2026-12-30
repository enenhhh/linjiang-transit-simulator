import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Sky } from '../src/sky.js';
import { MetroView } from '../src/metro/render.js';

// Inspect the actual shader used by both the dome and the environment capture.
const sky = new Sky();
assert.equal(sky.envMesh.material, sky.mat);
const frag = sky.mat.fragmentShader.replace(/\s+/g, '');
const cloud = frag.match(/if\(c>0\.0\)\{([^{}]+)\}if\(uNight>0\.05\)\{([^{}]+)\}/);
assert(cloud, 'cloud shading and night stars must be sibling branches');
assert(cloud[1].includes('shade=fbm(uv*2.3+5.0)') && cloud[1].includes('mix(col,cc,c*'));
assert(cloud[2].includes('uNight*(1.0-c)') && cloud[2].includes('col+=vec3(st)'));
sky.dispose();

const glass = new THREE.MeshStandardMaterial({ transparent: true, side: THREE.DoubleSide,
  depthWrite: false, opacity: .16, roughness: .05, metalness: .1 });
const far = new THREE.MeshStandardMaterial({ transparent: true, opacity: .45 });
const camera = new THREE.PerspectiveCamera();
camera.position.y = 2;
const at = { s: 120, y: -16 };
const train = { lineId: 1, d: 200, aEnd: true, path: { pointAt: () => at } };
const car = { idx: 0, len: 19, grp: new THREE.Group() };
const view = Object.assign(Object.create(MetroView.prototype), {
  mats: { trainGlassNear: glass, trainGlassFar: far,
    det: { userData: { tunnelK: { value: 0 }, trackAxis: { value: new THREE.Vector3() } } } },
  LA: { lines: new Map([[1, { stations: [{ s: 0 }] }]]) },
  views: new Map([[1, { train, cars: [car] }]]),
});
const expose = (k = 1, cam = camera) => view._tunnelExposure(cam, { k });
const version = glass.version;
for (const restore of [() => expose(0), () => expose(1, {}), () => {
  camera.position.x = 3; expose(); camera.position.x = 0;
}]) {
  expose(); expose();
  assert.equal(glass.opacity, 0);
  assert.equal(glass.visible, false);
  restore();
  assert.equal(glass.opacity, .16);
  assert.equal(glass.visible, true);
}
at.s = 109.99999; expose();
assert(glass.opacity > 0 && glass.opacity < 1e-9 && glass.visible, 'no epsilon cutoff');
at.s = 87.5; expose();
assert.equal(glass.opacity, .08);
at.s = 120;
for (const [key, unsafe] of [['depthWrite', true], ['stencilWrite', true], ['blending', THREE.NoBlending]]) {
  const original = glass[key]; glass[key] = unsafe; expose();
  assert.equal(glass.visible, true, key);
  glass[key] = original;
}
glass.visible = false; expose(); expose(0);
assert.equal(glass.visible, false, 'do not unhide externally hidden glass');
glass.visible = true; expose();
assert.equal(glass.visible, false);
view.views.clear();
Object.assign(view, { segs: new Map(), stations: new Map(), pool: [], scene: new THREE.Scene(), root: new THREE.Group() });
for (const key of ['far', 'bogM', 'bogT', 'wheels', 'paxS', 'paxSit']) view[key] = { dispose() {} };
view.dispose();
assert.equal(glass.visible, true, 'shared material survives view disposal');
assert.equal(glass.opacity, .16);
assert.equal(glass.version, version);
assert.equal(far.opacity, .45);
assert.equal(far.visible, true);
glass.dispose(); far.dispose();
console.log('PASS zero cloud coverage preserves stars and tunnel windows restore on transitions and disposal');
