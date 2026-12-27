import assert from 'node:assert/strict';
import * as THREE from 'three';
import {tunnelLamps} from '../src/metro/render_track.js';
import {MetroView} from '../src/metro/render.js';
import {CONSIST} from '../src/metro/train.js';
for (const shift of [0,37]) {
  let actual=[];
  for(let x=-1500;x<1500;x+=250) actual.push(...tunnelLamps(x,x+250,shift));
  assert.deepEqual(actual,[...tunnelLamps(-1500,1500,shift)]);
  const gaps=actual.slice(1).map((x,i)=>x-actual[i]);
  assert.deepEqual([...new Set(gaps)].sort((a,b)=>a-b),[78,94,122,158]);
}
const camera=new THREE.PerspectiveCamera();
const trackAxis={value:new THREE.Vector3()}, tunnelK={value:0};
const car={grp:{matrix:new THREE.Matrix4().makeTranslation(8123,-16,-5421)},idx:1,len:19};
const train={lineId:4,d:820,aEnd:true,path:{pointAt:d=>({s:d,y:-16})}};
const view={mats:{det:{userData:{tunnelK,trackAxis}},trainGlassNear:{}},
 LA:{lines:new Map([[4,{stations:[{s:0}]}]])},views:[{train,cars:[car]}],_tmp:{q:new THREE.Quaternion()}};
const exposure=(k=1)=>{MetroView.prototype._tunnelExposure.call(view,camera,{k});return tunnelK.value;};
camera.position.set(8123,-13.3,-5421);
for(const end of [true,false]){
 train.aEnd=end;
 const origin=end?CONSIST.cars[1].center:CONSIST.length-CONSIST.cars[1].center;
 for(const [d,expected] of [[0,0],[64,0],[87.5,.5],[111,1],[530,1]]){
  train.d=origin+d;assert(Math.abs(exposure()-expected)<1e-7);
 }
 assert.equal(view.mats.trainGlassNear.opacity,0);
 assert.equal(exposure(0),0);
}
car.cab=true;camera.position.z+=8.5;assert.equal(exposure(),1);assert.equal(trackAxis.value.length(),1);
camera.position.x+=2;assert.equal(exposure(),0);assert.equal(view.mats.trainGlassNear.opacity,.16);
console.log('PASS lamp spacing, tile edges, both train directions, platform fade, driver and exterior views');
