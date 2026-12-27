import assert from 'node:assert/strict';
import { createBusMesh, disposeObject3D } from '../src/vehicles.js';
import { buildLampGeo } from '../src/city_props.js';
import { GeoBuilder } from '../src/city_geo.js';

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

for (const type of ['b12','b18','d11','e12']) {
  const a=createBusMesh(type), b=createBusMesh(type);
  const meshes = root => {const out=[];root.traverse(m=>{if(m.isMesh)out.push(m);});return out;};
  const all=meshes(a), before=all.map(m=>m.material);
  let countLights=0;a.traverse(m=>{if(m.isLight)countLights++;});assert.equal(countLights,0);
  a.userData.setLights({interior:true});
  const lit=all.filter(m=>m.material.userData.cabinFill);
  assert(lit.length>=7,type+' no interior surface fill');
  assert.equal(meshes(b).filter(m=>m.material.userData.cabinFill).length,0);
  assert.equal(meshes(a).length,before.length);
  assert.equal(a.userData.dashScreen.material,before[all.indexOf(a.userData.dashScreen)]);
  assert(lit.every(m=>!m.material.map));
  if (type==='b18') assert(lit.some(m=>m.parent.parent.userData.part==='rear'), 'rear articulated section has no fill');
  b.userData.setLights({interior:true});
  const blit=meshes(b).filter(m=>m.material.userData.cabinFill);
  assert.deepEqual(lit.map(m=>m.material.uuid),blit.map(m=>m.material.uuid));
  a.userData.setLights({interior:false});
  assert.deepEqual(all.map(m=>m.material.uuid),before.map(m=>m.uuid));
  assert(blit.every(m=>m.material.userData.cabinFill));
  disposeObject3D(a);disposeObject3D(b);
}
const p=new GeoBuilder(),h=new GeoBuilder(),s=new GeoBuilder();
buildLampGeo([{x:0,z:0,y:4,h:0,reach:1.8,height:8.5,style:'single'}],p,h,s);
assert.equal(s.nv,6);
const a=Array.from({length:s.nv},(_,k)=>s.p.slice(k*3,k*3+3));
assert(a.every(q=>Math.abs(q[1]-4.05)<.001));
assert.equal(Math.max(...a.map(q=>q[0]))-Math.min(...a.map(q=>q[0])),26);
assert.ok(Math.abs((Math.max(...a.map(q=>q[2]))+Math.min(...a.map(q=>q[2])))/2-4.3)<.001);
console.log('Bus cabin fill shared and isolated; standard/articulated/double-deck lights switch, dashboards survive; lamp footprints follow roadway and deck elevation.');
