import assert from 'node:assert/strict';
import * as T from 'three';
import {prepGeo} from '../../src/city_geo.js';
globalThis.localStorage={getItem:k=>k==='bussim.settings.v1'?JSON.stringify({mobileBoost:true,rev:11}):null};
const {World,freezeCityBlock}=await import('../../src/world.js');
const {GFX}=await import('../../src/gfx.js');
const {MOBILE_BOOST}=await import('../../src/settings.js');
assert.ok(MOBILE_BOOST);
const scene=new T.Scene(), w=new World(scene,{seed:731},'low',true);
Object.assign(w,{
  _builtQ:'low',chunkIdx:new Map(),chunks:new Map(),_skyByChunk:new Map(),
  treeMat:new T.MeshStandardMaterial(),furnMat:new T.MeshStandardMaterial(),
  treeProto:{trunk:prepGeo(new T.CylinderGeometry(.1,.2,3,5)),crowns:Array.from({length:5},(_,i)=>prepGeo(new T.IcosahedronGeometry(i+1,0)))},
  treeHue:Array.from({length:5},(_,i)=>[.23+.02*i,.4,.25]),sun:new T.DirectionalLight()
});
w.target.set(6200,2,-8200);
function block(k,n,offset=0){
  const g=new T.Group(),cx=w.target.x+offset,cz=w.target.z;
  g.userData={k,cx,cz};
  const road=new T.Mesh(new T.BoxGeometry(2,2,3),new T.MeshStandardMaterial()),furn=new T.Mesh(new T.BoxGeometry(),w.furnMat);
  road.position.set(cx,0,cz);road.userData.detail=true;
  furn.position.set(cx,0,cz);
  g.add(road,furn);w.chunkRoot.add(g);
  const trees=Array.from({length:n},(_,i)=>({x:cx+Math.sin(i*2.6)*150,z:cz+Math.cos(i*1.5)*170,c:(i*.87)%1,kind:i%5,s:.8+.22*(i%2)}));
  w._addTreesLamps(trees,[],g);
  w.chunks.set(k,g);w.chunkIdx.set(k,{ext:0});
  freezeCityBlock(g);
  return {g,trees,cx,cz,road,furn};
}
const groups=[block(0,0),block(1,1),block(2,2),block(3,3),block(4,144),block(5,11)];
const far=block(6,148,3600);
let disposed=0,abort=0;
far.road.geometry.addEventListener('dispose',()=>disposed++);
function* partial(){try{yield}finally{abort++}}
w._cjob={k:8,gen:partial()};w._cjob.gen.next();
const compare=(q)=>{
  for(const {g,trees,road,furn,cx,cz} of groups){
    assert.equal(g.parent,w.chunkRoot);assert.equal(road.parent,g);assert.equal(furn.parent,g);
    assert.equal(road.castShadow,GFX[q].detail);assert.equal(furn.castShadow,q==='high');
    assert.equal(furn.userData.furn,q==='high');
    const meshes=g.children.filter(o=>o.material===w.treeMat);
    const expect=w._treeGeometry(trees).filter(b=>b.count).map(b=>b.build());
    assert.equal(meshes.length,expect.length);assert.ok(g._cityBox);
    for(const [i,o] of meshes.entries()){
      assert.ok(o.castShadow&&o.receiveShadow);
      const geo=o.geometry,expected=expect[i],local=geo.userData.localBlock;
      const p=expected.attributes.position;
      if(local)for(let j=0;j<p.count;j++){p.setX(j,p.getX(j)-cx);p.setZ(j,p.getZ(j)-cz)}
      for(const [key,attr] of Object.entries(expected.attributes))assert.deepEqual(geo.attributes[key].array,attr.array);
      assert.equal(o.matrixWorld.elements[12],local?cx:0);
      assert.equal(o.matrixWorld.elements[14],local?cz:0);
      assert.ok(g._cityBox.containsBox(geo.boundingBox.clone().applyMatrix4(o.matrixWorld)));
      const cam=new T.PerspectiveCamera(60,1,.01,500);
      cam.position.set(cx,12,cz+180);cam.updateMatrixWorld();
      o.onBeforeRender(null,scene,cam);o.onBeforeShadow(null,o,cam,cam);
      if(geo.index)assert.ok(geo.drawRange.count<=geo.index.count);
      expected.dispose();
    }
  }
};
for(const q of ['medium','high','ultra','low','high','low']){
  const old=groups[4].g.children.find(m=>m.material===w.treeMat).geometry;
  const previous=w.q;let released=0;
  old.addEventListener('dispose',()=>released++);
  w.setQuality(q);w._applyTreeJobs(0);
  assert.equal(released,0);
  w._applyTreeJobs(Infinity);assert.equal(released,+(GFX[previous].trees!==GFX[q].trees));
  assert.ok(!w._treeJobs.length);compare(q);
}
assert.equal(disposed,1);assert.equal(abort,1);assert.equal(far.g.parent,null);
w.setQuality('high');w.setQuality('medium');w._applyTreeJobs(Infinity);compare('medium');
const gone=block(8,36);w.setQuality('low');w._freeChunk(8);w._applyTreeJobs(Infinity);
assert.equal(gone.g.parent,null);compare('low');
w.chunkRoot.position.x=100;scene.updateMatrixWorld();
for(const {g,road,cx} of groups){assert.equal(g._cityBox,null);assert.equal(road.matrixWorld.elements[12],cx+100)}
console.log('PASS quality changes preserve common blocks, regenerate exact tree geometry, dispose replaced resources once, invalidate stale jobs and bounds.');
