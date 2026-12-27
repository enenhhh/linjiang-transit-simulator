import * as THREE from 'three';
// Three r170 resolves shader programs and bindings even for zero indices.
// The actual per-pass onBeforeRender/onBeforeShadow callbacks have already
// selected the original draw range when this public method is invoked.
// No visible triangle, material, shadow, LOD or game object is removed.
export function skipEmptyDraws(renderer) {
  const direct=renderer.renderBufferDirect;
  renderer.renderBufferDirect=function(camera,scene,geometry,material,object,group){
    if(object.isMesh&&!object.isBatchedMesh&&!object.isSkinnedMesh&&!object.morphTargetInfluences&&!object.children.length&&object.geometry===geometry&&
        object.onAfterRender===THREE.Object3D.prototype.onAfterRender&&object.onAfterShadow===THREE.Object3D.prototype.onAfterShadow&&
        (geometry.drawRange.count===0||(object.isInstancedMesh&&object.count===0)))return;
    return direct.call(this,camera,scene,geometry,material,object,group);
  };
}
