// 单测场景树矩阵 CPU 成本（不含 GPU、交通模拟或显示帧率）。
// 相同车辆对象，交错比较 Three 原遍历和生产代码；每次验证可见矩阵逐值一致。
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCarMesh, createBikeMesh } from '../src/vehicles.js';

const root = new THREE.Group(), clock = process.threadCpuUsage?.bind(process) ?? process.cpuUsage.bind(process);
const ms = () => {const t = clock(); return (t.user + t.system) / 1000;};
const original = THREE.Object3D.prototype.updateMatrixWorld;
const types = ['sedan', 'taxi', 'suv', 'truck', 'van', 'mpv'];
const actors = [], active = [];
for (let i = 0; i < 91; i++) {
  const v = i < 69 ? createCarMesh(types[i % types.length]) : createBikeMesh(i%2 ? 'bicycle' : 'ebike');
  root.add(v);
  v.userData.setFar(i % 5 !== 0);
  actors.push(v); active.push(v.updateMatrixWorld);
}
const frames = 360, runs = { before: [], after: [] }, calls = {};
function run(after, warmup = false) {
  const label = after ? 'after' : 'before';
  for(let i=0;i<actors.length;i++) actors[i].updateMatrixWorld = after ? active[i] : original;
  const start = ms();
  for(let j=0;j<frames;j++) {
    for(let i=0;i<actors.length;i++) actors[i].position.set(i,0,j*.03);
    root.updateMatrixWorld();
  }
  const perFrame = (ms() - start) / frames;
  if(!warmup) runs[label].push(perFrame);
  const update = THREE.Object3D.prototype.updateMatrix;
  calls[label]=0;
  try {
    THREE.Object3D.prototype.updateMatrix = function() { calls[label]++; update.call(this); };
    root.updateMatrixWorld();
  } finally { THREE.Object3D.prototype.updateMatrix = update; }
  const state = [];
  root.traverseVisible(o=>state.push(...o.matrixWorld.elements));
  return state;
}
assert.deepEqual(run(false,true),run(true,true));
for(let k=0;k<5;k++) assert.deepEqual(run(!!(k%2)),run(!(k%2)));
assert(calls.after < calls.before);
const median = v=>v.sort((a,b)=>a-b)[v.length>>1];
console.log(JSON.stringify({
  cars:69, bikes:22, far:actors.filter(a=>a.userData.setFar.lod.visible).length, frames,
  matrixCompositions:calls, visibleMatricesEqual:true,
  cpuMsPerFrame: { before:median(runs.before), after:median(runs.after) },
}));
