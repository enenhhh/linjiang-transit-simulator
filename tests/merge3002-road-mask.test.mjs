import assert from 'node:assert/strict';
import * as T from 'three';
import { cullStaticMesh } from '../src/visible_geometry.js';
const verts=[],uv=[];
for(let i=0;i<40;i++)for(let j=0;j<30;j++){
 const x=-40+2*i,z=-20-2*j;
 verts.push(x,0,z,x+1,0,z,x,0,z-1);
 const a=(i%2+.5)/2,b=.25;
 uv.push(a,b,a,b,j===0?1-a:a,b); // non-constant triangles must remain
}
const geo=new T.BufferGeometry();
geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
geo.setAttribute('farChunk',new T.Float32BufferAttribute(uv,2));
const material=new T.MeshBasicMaterial(),mesh=new T.Mesh(geo,material);
const data=new Uint8Array(16),mask=new T.DataTexture(data,2,2);
mask.minFilter=mask.magFilter=T.NearestFilter;mask.needsUpdate=true;
cullStaticMesh(mesh,20,false,mask);
const cam=new T.PerspectiveCamera(100,2,.1,300);
cam.position.set(0,60,5);cam.lookAt(0,0,-40);cam.updateMatrixWorld();mesh.updateMatrixWorld();
const scan=()=>{mesh.onBeforeRender(null,null,cam);return Array.from(geo.index.array.slice(0,geo.drawRange.count));};
const initial=scan();assert(initial.length>0);
data[0]=255;mask.needsUpdate=true;
const hidden=scan();
const expect=initial.filter(v=>{const start=Math.floor(v/3)*3;return !(uv[2*start]===.25&&uv[2*start]===uv[2*(start+2)]);});
assert.deepEqual(hidden,expect);assert(hidden.length<initial.length);
const changed=geo.index.version;assert.deepEqual(scan(),hidden);assert.equal(geo.index.version,changed);
mesh.onBeforeShadow(null,mesh,cam,cam);assert.deepEqual(Array.from(geo.index.array.slice(0,geo.drawRange.count)),initial);
data[0]=0;mask.needsUpdate=true;assert.deepEqual(scan(),initial);
console.log(JSON.stringify({maskedTriangles:(initial.length-hidden.length)/3,visibleTriangles:initial.length/3,retainsMixed:true,shadowRestored:true,stationaryMaskRefresh:true}));
