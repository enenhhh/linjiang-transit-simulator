// node tests/bus-instruments.test.mjs — 车载仪表、电量/灯态、驾驶视线与转轴几何。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BUS_TYPES, createBusMesh, disposeObject3D } from '../src/vehicles.js';
import { instrumentStyle, instrumentState } from '../src/bus_instruments.js';

// Node 无图形设备：只替代画布 API，几何和射线仍走游戏里的 Three.js。
const noDraw = () => {};
const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
const gradient = () => ({ addColorStop: noDraw });
const ctx = new Proxy({
  createImageData: pixels, getImageData: (x, y, w, h) => pixels(w, h),
  createLinearGradient: gradient, createRadialGradient: gradient,
  measureText: text => ({ width: String(text).length * 8 }),
}, { get: (obj, key) => obj[key] ?? noDraw });
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };

const presets = { city_electric_6m: 'digital', r10: 'heritage', b10: 'heritage', b8: 'combi', b12: 'combi', d11: 'combi', b18: 'digital', e12: 'digital', e10: 'digital', t12: 'digital', h12: 'digital', c12: 'digital' };
for (const [key, type] of Object.entries(BUS_TYPES)) {
  assert.equal(instrumentStyle(type), presets[key], key);
  const d = { speed: -17.5, soc: .136, doors: type.doors === 1 ? [.5] : [0, .5, 1].slice(0, type.doors), gear: 'R', blink: true, indicator: 'hazard',
    handbrake: true, highBeam: true, powerKw: -22, charging: false, distance: 1310 };
  const s = instrumentState(type, d);
  assert.equal(s.open, type.doors === 1 ? 1 : type.doors === 3 ? 6 : 2);
  assert(s.left && s.right && s.park && s.beam && s.low);
  assert.equal(s.speed, 18); assert.equal(s.energy, 14);
  assert.equal(s.kw, presets[key] === 'digital' ? -22 : 0);
  assert.equal(s.tenths, presets[key] === 'heritage' ? 13 : 0);
  const bus = createBusMesh(key, { lights: true });
  const { dashboard, steeringWheel, driverEye, dashScreen, setWheels, updateDash } = bus.userData;
  assert.equal(dashboard.userData.style, presets[key]);
  const map = dashScreen.material.map;
  updateDash(d); const ver = map.version;
  updateDash({ ...d, doors: [...d.doors] }); assert.equal(map.version, ver);
  updateDash({ ...d, blink: false }); assert(map.version > ver);
  setWheels(0); bus.updateMatrixWorld(true);
  const spin = steeringWheel.userData.spin;
  const rim = (y) => new THREE.Vector3(0, y, 0).applyMatrix4(spin.matrixWorld);
  const far = rim(.231), near = rim(-.231);
  assert(far.z > near.z && far.y > near.y && far.y < driverEye.y);
  const eye = driverEye.clone();
  for (const x of [-.49, 0, .49]) for (const y of [-.49, 0, .49]) {
    const v = new THREE.Vector3(x, y, 0).applyMatrix4(dashScreen.matrixWorld);
    const ray = new THREE.Raycaster(eye, v.sub(eye).normalize());
    const hit = ray.intersectObjects([dashboard, steeringWheel], true)[0];
    assert.equal(hit?.object === dashScreen, true, key + ': 仪表被台面或方向盘遮挡 ' + [x,y]);
  }
  setWheels(.05); bus.updateMatrixWorld(true);
  assert(rim(.231).x < far.x, '右转应顺时针');
  setWheels(-.05); bus.updateMatrixWorld(true);
  assert(rim(.231).x > far.x, '左转应逆时针');
  disposeObject3D(bus);
}
console.log('All bus models: steering, unobstructed sightlines, readouts and texture cache OK');
