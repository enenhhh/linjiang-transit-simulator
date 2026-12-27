import assert from 'node:assert/strict';
import * as THREE from 'three';
import {SolidGround,groundHidesBox} from '../../src/ground_occlusion.js';
const box=(a,b)=>new THREE.Box3(new THREE.Vector3(...a),new THREE.Vector3(...b));
const VP=new THREE.Vector4(0,0,949,438);
const camera=(p,t,n=.08,f=2000)=>{const c=new THREE.PerspectiveCamera(62,949/438,n,f);c.position.set(...p);c.lookAt(...t);c.updateMatrixWorld();return c;};
const cover=new SolidGround(-400,-400,400,400);for(const x of [-400,0])for(const z of [-400,0])cover.mark(x,z,400);
const island=new SolidGround(-400,-400,400,400),known=new Set;
for(let z=0;z<64;z++)for(let x=0;x<64;x++) if(!(x>=30&&x<=33&&z>=30&&z<=33)){
 island.mark(-400+x*12.5,-400+z*12.5,12.5);known.add(x+','+z);
}
assert(cover.covers(-399.9,-399.9,399.9,399.9));assert(!cover.covers(-400.1,0,0,1));
assert(!island.covers(-100,-100,100,100));assert(island.covers(-360,-360,-130,-150));
const full=box([-8,-20,-80],[8,-12,-65]),above=camera([0,2.5,10],[0,-13,-70]);
assert(groundHidesBox(cover,full,above,VP));
const oblique=above.clone();oblique.projectionMatrix.elements[2]=0.5;assert(!groundHidesBox(cover,full,oblique,VP));assert(!groundHidesBox(island,full,above,VP),'the projected entrance is not certified');
const below=camera([0,-14,10],[0,-13,-70]);assert(!groundHidesBox(cover,full,below,VP));
assert(!groundHidesBox(cover,box([-8,-20,-80],[8,0,-65]),above,VP));
assert(!groundHidesBox(cover,full,camera([0,.1,10],[0,-13,-70]),VP));
assert(!groundHidesBox(cover,full,camera([0,2.5,-70],[0,-13,-70],3),VP));
assert(!groundHidesBox(cover,box([-8,-2,-430],[8,-1.1,-425]),above,VP));
let n=0,rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296),seed=27;
for(let trial=0;trial<1000;trial++){
 const p=[rand()*500-250,1+rand()*12,rand()*500-250],dest=[rand()*500-250,-5-rand()*30,rand()*500-250],
 c=camera(p,dest),b=box([dest[0]-4,dest[1]-4,dest[2]-4],[dest[0]+4,dest[1]+4,dest[2]+4]);
 if(!groundHidesBox(island,b,c,VP))continue;
 n++;for(let i=0;i<80;i++) {
  const a=[b.min.x+rand()*8,b.min.y+rand()*8,b.min.z+rand()*8],
    t=(p[1]+.06)/(p[1]-a[1]),g=[p[0]+(a[0]-p[0])*t,-.06,p[2]+(a[2]-p[2])*t],
    ix=Math.floor((g[0]+400)/12.5),iz=Math.floor((g[2]+400)/12.5);
  assert(known.has(ix+','+iz),'certified ray crosses actual known solid quad');
  const z1=new THREE.Vector3(...a).applyMatrix4(c.matrixWorldInverse).z,
      z2=new THREE.Vector3(...g).applyMatrix4(c.matrixWorldInverse).z;
  const ndc=new THREE.Vector3(...a).project(c);
  if(z1<-c.near&&Math.abs(ndc.x)<=1&&Math.abs(ndc.y)<=1&&ndc.z>=-1&&ndc.z<=1)assert(z1<z2&&z2<-c.near);
 }
}
assert(n>50);console.log('PASS bit coverage/entrance gap/near plane/under camera/depth gate plus',n*80,'actual solid plane ray witnesses,',n,'accepted boxes.');
