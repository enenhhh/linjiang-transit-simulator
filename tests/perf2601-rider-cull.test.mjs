import assert from 'node:assert/strict';
import * as T from 'three';
import {cullInstances,instanceCullPass} from '../src/visible_geometry.js';
import {sharedTrainGeos} from '../src/metro/render_train.js';
const N=113, S=new T.Scene(), cam=new T.PerspectiveCamera(71,2.16,.09,110), F=new T.Frustum(), P=new T.Matrix4(), M=new T.Matrix4(), v=new T.Vector3(), c=new T.Color();
const pass=instanceCullPass(),r=new T.Quaternion(),sc=new T.Vector3(),co=new T.Vector3();
let checks=0,classified=0,selected=0;
for(const geo of [sharedTrainGeos().paxStand,sharedTrainGeos().paxSit]){
  const mesh=new T.InstancedMesh(geo,new T.MeshStandardMaterial(),N), attr=geo.attributes.position,y=(geo.computeBoundingBox(),geo.boundingBox.min.y),pad=.0095*(22*Math.max(0,.84-y)+16*Math.max(0,1.4-y));
  let boundary=0;
  for(let i=0;i<N;i++){
    const py=[1,.991,1.009,.90][i%4];
    M.compose(v.set((i%11-5)*8,0,Math.floor(i/11)*8-40),r.setFromAxisAngle(new T.Vector3(0,1,0),i*.4),sc.set(1,py,1));
    mesh.setMatrixAt(i,M); mesh.setColorAt(i,c.setRGB(i,0,0));
  }
  mesh.position.set(-11970,-15,11860);mesh.frustumCulled=false;S.add(mesh);S.updateMatrixWorld();
  cullInstances(mesh,{localVertexRadius:pad,indexClassBoundary:()=>boundary});
  const original=mesh.instanceMatrix.array.slice();
  for(boundary of [0,1,9,55,N-1,N,N+44])for(let a=0;a<8;a++){
    cam.position.set(-11967,-13,11872);cam.rotation.set(-.05,a*.84,0);cam.updateMatrixWorld();
    F.setFromProjectionMatrix(P.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).multiply(mesh.matrixWorld));pass.select(S,cam);
    const has=new Set();
    for(let j=0;j<mesh.count;j++){mesh.getColorAt(j,c);let i=c.r;has.add(i);assert.equal(j<boundary,i<boundary);classified++;}
    for(let i=0;i<N;i++){
      M.fromArray(original,16*i);let cy=co.setFromMatrixColumn(M,1).length()-1;
      // Every actual deformed vertex inside the frustum must belong to a kept instance.
      for(let k=0;k<attr.count;k+=6){
        v.fromBufferAttribute(attr,k);v.z+=(Math.abs(cy)<.0095?cy*Math.sign(v.x):0)*(22*Math.max(0,.84-v.y)-16*(Math.abs(v.x)>=.20?1:0)*Math.max(0,1.4-v.y));
        if(F.containsPoint(v.applyMatrix4(M))){assert(has.has(i));checks++;break;}
      }
    }
    selected+=mesh.count;pass.restore();assert.equal(mesh.count,N);assert.deepEqual(mesh.instanceMatrix.array,original);
  }S.remove(mesh);
}
console.log(JSON.stringify({cameraCases:112,checkedVisibleBodies:checks,verifiedShaderClassifications:classified,retained:selected,sourceInstances:112*N}));
