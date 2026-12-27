import * as THREE from 'three';
import assert from 'node:assert/strict';
import {spanSelector} from '../src/visible_geometry.js';
const spans=[];
let seed=12192601;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
for(let i=0;i<22000;i++){
  // Non-spatial original order plus occasional very long bridge spans.
  const x=(rand()-.5)*24000,z=(rand()-.5)*24000,y=rand()*22-10;
  const w=i%40===0?650:20+rand()*50,d=20+rand()*70,h=2+rand()*55;
  spans.push(0,0,x-w,y,z-d,x+w,y+h,z+d);
}
const boxes=Float32Array.from(spans);
const t0=performance.now(),tree=spanSelector(boxes),build=performance.now()-t0,scan=spanSelector(boxes,Infinity);
const cameras=[new THREE.PerspectiveCamera(70,19/9,.1,1600),new THREE.PerspectiveCamera(40,4,.1,120),new THREE.OrthographicCamera(-90,90,90,-90,.1,600)];
const views=[];
for(let i=0;i<720;i++){
  const cam=cameras[i%3],x=(rand()-.5)*24000,y=rand()*12+3,z=(rand()-.5)*24000;
  cam.position.set(x,y,z);cam.lookAt(x+100*(rand()-.5),i%3===2?-20:rand()*8,z+100*(rand()-.5));cam.updateMatrixWorld();
  views.push(new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)).planes);
}
for(const view of views)assert.deepEqual(tree(view),scan(view));
function time(select){
  let total=0,t=performance.now();
  for(const view of views)total+=select(view).length;
  return {ms:performance.now()-t,total};
}
const rounds=[];
for(let i=0;i<4;i++){
  const a=i%2?[tree,scan]:[scan,tree],r=a.map(time);
  rounds.push(i%2?{scan:r[1],tree:r[0]}:{scan:r[0],tree:r[1]});
}
console.log(JSON.stringify({cases:views.length,spans:boxes.length/8,buildMs:build,rounds}));
