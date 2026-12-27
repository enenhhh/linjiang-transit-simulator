// Dynamic instancing of identical opaque vehicle parts. Never touch a simulation
// transform. Only opt in geometry owned by the vehicle primitive cache.
import * as THREE from 'three';
import {guardedLights} from './local_lights.js';

const primitives=new WeakSet();
export function vehiclePrimitive(geo){primitives.add(geo);return geo;}

export class VehicleBatches {
  constructor(){
    this.groups=new Map(); this.active=[];
    this.view=new THREE.Frustum();this.vp=new THREE.Matrix4();
    this.origin=new THREE.Vector3();
  }
  begin(cam){
    this.restore();
    this.enabled=!!(cam?.isPerspectiveCamera&&!cam.isArrayCamera&&cam.layers.isEnabled(0));
    if(!this.enabled)return;
    this.view.setFromProjectionMatrix(this.vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
    // Local instance coordinates avoid Float32 cancellation near the city boundary.
    this.origin.setFromMatrixPosition(cam.matrixWorld).floor();
  }
  visit(o){
    if(!this.enabled||!o.isMesh||!primitives.has(o.geometry)||o.isInstancedMesh||
       o.children.length||o.layers.mask!==1||o.renderOrder!==0||!o.frustumCulled||
       o.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||
       o.onAfterRender!==THREE.Object3D.prototype.onAfterRender||
       o.customDepthMaterial||o.customDistanceMaterial)return;
    const m=o.material;
    if(!m?.visible || !m.userData.shared || m.transparent || m.alphaTest || m.map ||
       m.wireframe || m.depthTest===false || !m.depthWrite ||
       !(m.isMeshBasicMaterial||m.isMeshStandardMaterial) ||
       (m.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile&&m.onBeforeCompile!==guardedLights))return;
    // Test each part using the same camera/sphere as Three. An off-camera
    // caster remains in its original subtree for the light's independent pass.
    if(!this.view.intersectsObject(o)||o.matrixWorld.determinant()<=0)return;
    const flags=(o.castShadow?1:0)|(o.receiveShadow?2:0);
    let byMat=this.groups.get(o.geometry);
    if(!byMat)this.groups.set(o.geometry,byMat=new Map());
    const id=m.id*4+flags;
    let group=byMat.get(id);
    if(!group)byMat.set(id,group={list:[],batch:null});
    if(!group.list.length)this.active.push(group);
    group.list.push(o);
  }
  submit(scene){
    for(const group of this.active){
      const {list}=group, n=list.length;
      if(n<3)continue;
      const src=list[0];
      let mesh=group.batch;
      if(!mesh||mesh.instanceMatrix.count<n){
        if(mesh){mesh.removeFromParent();mesh.dispose();}
        const cap=Math.max(16,2**Math.ceil(Math.log2(n)));
        mesh=group.batch=new THREE.InstancedMesh(src.geometry,src.material,cap);
        mesh.name='vehicleBatch';mesh.userData.vehicleBatch=true;
        mesh.castShadow=src.castShadow;mesh.receiveShadow=src.receiveShadow;
        mesh.matrixAutoUpdate=false;mesh.matrixWorldAutoUpdate=false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(mesh);
      }
      const {x,y,z}=this.origin,attr=mesh.instanceMatrix,data=attr.array;
      mesh.matrixWorld.makeTranslation(x,y,z);
      for(let k=0;k<n;k++){
        const o=list[k],e=o.matrixWorld.elements,i=k*16;
        for(let j=0;j<12;j++)data[i+j]=e[j];
        data[i+12]=e[12]-x;data[i+13]=e[13]-y;data[i+14]=e[14]-z;data[i+15]=1;
        o.visible=false;
      }
      attr.clearUpdateRanges();attr.addUpdateRange(0,n*16);attr.needsUpdate=true;
      mesh.count=n;mesh.visible=true;
      // Refresh the aggregate sphere for this pass and shadow cameras.
      mesh.computeBoundingSphere();mesh.boundingSphere.radius+=.02;
    }
  }
  restore(){
    for(const {list,batch} of this.active){
      if(batch)batch.visible=false;
      for(const o of list)o.visible=true;
      list.length=0;
    }
    this.active.length=0;
  }
  dispose(){
    this.restore();
    for(const byMat of this.groups.values())for(const {batch} of byMat.values()){
      if(batch){batch.removeFromParent();batch.dispose();}
    }
    this.groups.clear();
  }
}
