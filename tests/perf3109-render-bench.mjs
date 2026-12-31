// Run from the project root: node tests/artifacts/perf-hl-01/render-bench.mjs
// No city, GPU, wall-time pass threshold or changes to either source tree.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import * as T from 'three';
import { GeoBuilder } from '../src/city_geo.js';

const paths = { A:resolve(process.env.PERF_BASELINE||'../../public3108-prep/public-source','src/visible_geometry.js'), B:'../src/visible_geometry.js' };
const modules = {A:await import(paths.A), B:await import(paths.B)};
const frames = 120, warm = 30, order = 'ABBA', tiles = 105, buildings = 67442;
const main = new T.PerspectiveCamera(66, 16/9, .1, 2600);
const mirror = new T.PerspectiveCamera(35, 3, .3, 160);
const shadow = new T.OrthographicCamera(-360,360,360,-360,1,1600);
const sequence = Array.from({length:warm + frames}, (_,k) => {
  const i = k-warm, z = 60-i/3; // 10 m/s @ 30 Hz
  main.position.set(0,3,z); main.rotation.y=.018*Math.sin(i/75); main.updateMatrixWorld();
  mirror.position.set(0,3,z+7); mirror.rotation.y=Math.PI+main.rotation.y; mirror.updateMatrixWorld();
  const target = 60-Math.floor(i/6)*2;
  shadow.position.set(180,720,target+160); shadow.lookAt(0,0,target); shadow.updateMatrixWorld();
  return {i,front:main.matrixWorld.clone(),rear:mirror.matrixWorld.clone(),light:shadow.matrixWorld.clone()};
});
const set = (camera,matrix) => { camera.matrixWorld.copy(matrix); camera.matrixWorldInverse.copy(matrix).invert(); };
const material = new T.MeshStandardMaterial();
const blocks = Array.from({length:60}, (_,j) => {
  const g = new GeoBuilder();
  for (let k=0; k<224; k++) {
    const x = ((j%10-5)*16 + k%16 + .5)*16;
    const z = ((Math.floor(j/10)-5)*14 + Math.floor(k/16) + .5)*16;
    g.box(x,0,z,9,14+(k*7+j*13)%46,10,.025*(k%5),[1,.8,.6]);
  }
  return g.build();
});
function staticScene(api) {
  const meshes = blocks.map(g => {
    const m = new T.Mesh(g.clone(),material); api.cullStaticMesh(m,20,true);
    assert.ok(m.geometry.index); return m;
  });
  return {
    frame({i,front,rear,light},mode) {
      set(main,front);
      if (mode !== 'main' && (mode === 'shadowMain' || i%2===0)) {
        set(shadow,light);
        for (const m of meshes) m.onBeforeShadow(null,m,main,shadow);
      }
      if (mode === 'drive' && i%5===0) {
        set(mirror,rear);
        for (const m of meshes) m.onBeforeRender(null,null,mirror);
      }
      for (const m of meshes) m.onBeforeRender(null,null,main);
    },
    version:()=>meshes.reduce((s,m)=>s+m.geometry.index.version,0),
    dispose:()=>meshes.forEach(m=>m.geometry.dispose()),
  };
}
const box = new T.BoxGeometry().translate(0,.5,0);
function skyline(api,side) {
  let seed = 7331;
  const rand = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296);
  const meshList = Array.from({length:tiles}, (_,t) => {
    const n = Math.floor(buildings/tiles) + Number(t<buildings%tiles);
    const mesh = new T.InstancedMesh(box, material, n), m = new T.Matrix4(), c = new T.Color();
    for (let i=0; i<n; i++) {
      const x = (rand()-.5)*24000, z = (rand()-.5)*24000;
      mesh.setMatrixAt(i,m.makeScale(10+rand()*18,12+rand()*100,10+rand()*18).setPosition(x,0,z));
      mesh.setColorAt(i,c.setRGB(i+1,0,0));
    }
    mesh.computeBoundingSphere(); mesh.stream = api.skyStream(mesh); return mesh;
  });
  const sceneRoot = new T.Group(); sceneRoot.add(...meshList); sceneRoot.updateMatrixWorld();
  return {
    frame({i}) {
      main.rotation.y=0; main.position.set(0,3,60-i/3); main.updateMatrixWorld();
      const view = api.localFrustum(main,sceneRoot);
      let count=0;
      for (const m of meshList) {
        if (side==='A') m.stream.select(view); else m.stream.select(view,main);
        count+=m.count;
      }
      return count;
    },
    version:()=>meshList.reduce((s,m)=>s+m.instanceMatrix.version,0),
    dispose:()=>meshList.forEach(m=>m.dispose()),
  };
}

const sample = (scene,mode,work) => {
  for (let j=0; j<warm; j++) scene.frame(sequence[j],mode);
  const v0 = scene.version();
  if (work) work.bvh=work.packs=0;
  let emitted = 0;
  const cpu = process.threadCpuUsage(), t = performance.now();
  for (let j=warm; j<sequence.length; j++) emitted += scene.frame(sequence[j],mode) ?? 0;
  const elapsed = performance.now()-t, {user,system}=process.threadCpuUsage(cpu);
  const deltaVersion = scene.version()-v0;
  if (work) return {...work,deltaVersion,emitted};
  scene.dispose();
  return {cpuMs:(user+system)/1000,elapsedMs:elapsed,deltaVersion,emitted};
};
const results={};
const modes=['main','shadowMain','drive','sky'];
const mean=(rows,key)=>rows.reduce((s,r)=>s+r[key],0)/rows.length;
// Warm each replay from fresh camera slots and instance prefixes. Construction and
// the first 30 frames stay outside the measurement, including the counting run.
const fixture = (api,side,mode) => mode === 'sky' ? skyline(api,side) : staticScene(api);
for(const mode of modes) {
  results[mode]={A:{samples:[]},B:{samples:[]}};
  for(const side of order) {
    const row=results[mode][side];
    const measured=sample(fixture(modules[side],side,mode),mode);
    if(row.samples.length)assert.equal(measured.deltaVersion,row.samples[0].deltaVersion,`${mode}/${side} deterministic buffer writes`);
    if(row.samples.length)assert.equal(measured.emitted,row.samples[0].emitted,`${mode}/${side} deterministic skyline count`);
    row.samples.push(measured);
  }
  for(const row of Object.values(results[mode])) {
    row.cpuMs=mean(row.samples,'cpuMs'); row.cpuPerFrame=row.cpuMs/frames;
    row.elapsedMs=mean(row.samples,'elapsedMs'); row.msPerFrame=row.elapsedMs/frames;
  }
  const {A,B}=results[mode];
  results[mode].cpuLessPct=100*(1-B.cpuMs/A.cpuMs);
  results[mode].elapsedLessPct=100*(1-B.elapsedMs/A.elapsedMs);
}
console.log(JSON.stringify({node:process.version,frames,warm,order,blocks:blocks.length,boxesPerBlock:224,tiles,buildings,seed:7331,kilometres:24,mps:10,hz:30,
  note:'Static index.version or sky instanceMatrix.version delta per 120 frames. CPU: main thread; elapsed: performance.now. CPU-only microbenchmark; no GPU draw.',results}));
