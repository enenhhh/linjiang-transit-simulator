// No WebGL required. The browser run covers actual pixels, shader variants and inspector layers.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {vehiclePrimitive} from '../src/vehicle_batches.js';
import {instanceCullPass, cullStaticMesh} from '../src/visible_geometry.js';
import {freezeCityBlock} from '../src/world.js';
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(70,1.5,.1,140);
const primitive=vehiclePrimitive(new THREE.BoxGeometry(1,1,1)),shared=new THREE.MeshStandardMaterial(),brake=new THREE.MeshBasicMaterial({color:0xff1323});
shared.userData.shared=brake.userData.shared=true;
const group=new THREE.Group();
group.position.set(8802.13,2,-9010.34);scene.add(group);
camera.position.set(8802,2,-9000);camera.updateMatrixWorld();
const items=Array.from({length:20},(_,i)=>{
 const o=new THREE.Mesh(primitive,shared);o.position.set(i*.3-3,.04*i,-i*.8);o.rotation.set(.01*i,.06*i,.03*i);
 o.scale.set(.02*(1+i),.3,.1);group.add(o);return o;
});
const [hidden,offscreen,mirrored,own,layer,custom]=items;
hidden.visible=false;offscreen.position.z=70;offscreen.castShadow=true;
mirrored.scale.x*=-1;own.material=new THREE.MeshStandardMaterial();layer.layers.set(3);
custom.onBeforeRender=()=>{};
const pass=instanceCullPass(true);
const batches=()=>scene.children.filter(m=>m.userData.vehicleBatch&&m.visible);
const mat=new THREE.Matrix4(),expected=new THREE.Vector3(),actual=new THREE.Vector3();
function verify(batch,list){
 assert.equal(batch.count,list.length);
 for(let i=0;i<list.length;i++){
   batch.getMatrixAt(i,mat);mat.premultiply(batch.matrixWorld);
   for(const p of [[0,0,0],[1,1,1],[-1,.5,.7]]){
     expected.set(...p).applyMatrix4(list[i].matrixWorld);actual.set(...p).applyMatrix4(mat);
     assert(expected.distanceTo(actual)<.00001,'far-coordinate precision');
   }
 }
}
scene.updateMatrixWorld();pass.select(scene,camera);
assert.equal(batches().length,1);verify(batches()[0],items.slice(6));
assert(offscreen.visible&&mirrored.visible&&layer.visible&&custom.visible&&own.visible&&!hidden.visible);
assert(items.slice(6).every(o=>!o.visible));
pass.restore();assert(items.slice(1).every(o=>o.visible)&&!hidden.visible);
for(let i=6;i<11;i++){items[i].material=brake;items[i].position.x+=.14;}
for(let i=11;i<16;i++)items[i].castShadow=true;
scene.updateMatrixWorld();pass.select(scene,camera);
assert.equal(batches().length,3);
verify(batches().find(m=>m.material===brake),items.slice(6,11));
verify(batches().find(m=>m.castShadow),items.slice(11,16));
verify(batches().find(m=>!m.castShadow&&m.material===shared),items.slice(16));
pass.restore();
camera.rotation.y=Math.PI;camera.updateMatrixWorld();pass.select(scene,camera);assert.equal(batches().length,0);
pass.restore();camera.rotation.y=0;camera.updateMatrixWorld();
const more=Array.from({length:48},(_,i)=>{
 const o=items[19].clone();o.position.z-=i;group.add(o);return o;
});
scene.updateMatrixWorld();pass.select(scene,camera);
verify(batches().find(m=>!m.castShadow&&m.material===shared),items.slice(16).concat(more));
pass.dispose();assert(group.children.slice(1).every(o=>o.visible));assert.equal(scene.children.length,1);
const block=new THREE.Group(),wall=new THREE.Mesh(new THREE.BoxGeometry(3,2,1),shared);
wall.position.set(2,6,-9);block.add(wall);group.add(block);freezeCityBlock(block);
assert(block._cityBox.containsPoint(wall.position));
const prev=wall.matrixWorld.clone();scene.updateMatrixWorld(true);assert(prev.equals(wall.matrixWorld));
group.position.x+=2;scene.updateMatrixWorld(true);
assert.equal(block._cityBox,null);assert.equal(wall.matrixWorld.elements[12],prev.elements[12]+2);
const raw=new THREE.BufferGeometry(),positions=[];
for(let i=0;i<200;i++){const x=(i-100)*.6;positions.push(x,0,-8,x+.2,0,-8,x,1,-8);}
raw.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
const tile=new THREE.Mesh(raw,shared);cullStaticMesh(tile,60,true);camera.position.set(0,0,0);camera.updateMatrixWorld();
const shadow=new THREE.OrthographicCamera(-2,2,2,-2,.1,20);shadow.updateMatrixWorld();
for(let i=0;i<100;i++){
 camera.position.x=Math.sin(i/23)*12;camera.rotation.y=Math.sin(i*.18)*1.5;camera.updateMatrixWorld();
 const cam=i%4?camera:shadow;
 if(cam===camera)tile.onBeforeRender(null,null,cam);else tile.onBeforeShadow(null,null,camera,cam);
 const f=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
 const kept=new Set(raw.index.array.slice(0,raw.drawRange.count));
 for(let k=0;k<positions.length;k+=3)if(f.containsPoint(expected.fromArray(positions,k)))assert(kept.has(k/3));
}
console.log('PASS full-detail batches, material/transform changes, lamps, shadows, mirror, origin precision, growth, cleanup, static blocks and 100 camera views.');
