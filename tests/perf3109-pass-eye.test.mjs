// 4m exclusion + <=3m local-eye movement must preserve every genuinely
// front-facing triangle while permitting redundant back-face index changes.
import assert from 'node:assert/strict';
import * as T from 'three';
import {resolve} from 'node:path';
import {GeoBuilder} from '../src/city_geo.js';
import {cullStaticMesh} from '../src/visible_geometry.js';
const {cullStaticMesh:old}=await import(resolve(process.env.PERF_BASELINE||'../../public3108-prep/public-source','src/visible_geometry.js'));
const builder=new GeoBuilder();
for(let i=0;i<800;i++)builder.box((i%40-20)*9,0,(Math.floor(i/40)-10)*9,7,8+i%4,7,.02*(i%9),[1,.8,.7]);
const g=builder.build();
const light=new T.OrthographicCamera(-30,30,30,-30,.5,250),main=new T.PerspectiveCamera(100,1.5,.1,150),rear=new T.PerspectiveCamera(90,2,.1,130),ortho=new T.OrthographicCamera(-30,30,30,-30,.5,250);
const local=new T.Matrix4(),eye=new T.Vector3();
function pose(c,x,y,z,h){c.position.set(x,y,z);c.rotation.y=h;c.updateMatrixWorld()}
function draw(m,c){if(c===light)m.onBeforeShadow(null,m,main,light);else m.onBeforeRender(null,null,c);return m.geometry.index.array.slice(0,m.geometry.drawRange.count)}
function facing(indices,m,c){
 eye.setFromMatrixPosition(c.matrixWorld).applyMatrix4(local.copy(m.matrixWorld).invert());
 const out=[],p=m.geometry.attributes.position.array;
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]*3,b=indices[i+1]*3,d=indices[i+2]*3;
  const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2],vx=p[d]-p[a],vy=p[d+1]-p[a+1],vz=p[d+2]-p[a+2];
  if((uy*vz-uz*vy)*(eye.x-p[a])+(uz*vx-ux*vz)*(eye.y-p[a+1])+(ux*vy-uy*vx)*(eye.z-p[a+2])>=0)out.push(...indices.subarray(i,i+3));
 }
 return out;
}
let compared=0,triangles=0,unfiltered=0;
for(const [side,transparent] of [[T.FrontSide,false],[T.DoubleSide,false],[T.FrontSide,true]])for(const transformed of [false,true]){
 const make=()=>{const m=new T.Mesh(g.clone(),new T.MeshStandardMaterial({side,transparent}));if(transformed){m.position.set(71,4,-31);m.rotation.y=.41;m.scale.set(1.5,.9,.8);m.updateMatrixWorld()}return m};
 const am=make(),bm=make();old(am,20,true);cullStaticMesh(bm,20,true);
 const place=(c,x,y,z,h)=>{pose(c,x,y,z,h);if(transformed){c.position.applyMatrix4(am.matrixWorld);c.rotation.y+=.41;c.updateMatrixWorld()}};
 place(light,12,80,14,.4);light.lookAt(am.position);light.updateMatrixWorld();
 for(let i=0;i<96;i++){
  // Sweep across many face thresholds, including cached-to-current eye shifts
  // below 3m, across the signed 4m margin, then beyond the reuse radius.
  const x=3.2+4.9*Math.sin(i*.14),z=3.6+4.7*Math.cos(i*.11);
  place(main,x,4,z,Math.sin(i*.08)*2);place(rear,x+.4,4,z+1,Math.PI+Math.sin(i*.08)*2);place(ortho,x,4,z,0);
  for(const c of [light,main,light,rear,ortho]){
   const a=draw(am,c),b=draw(bm,c);
   if(c===light||c===ortho||side!==T.FrontSide||transparent){assert.deepEqual(b,a);unfiltered++}
   else assert.deepEqual(facing(b,bm,c),facing(a,am,c),`visible face mismatch frame ${i} transformed ${transformed}`);
   compared++;triangles+=a.length/3;
  }
 }
 am.geometry.dispose();bm.geometry.dispose();
}
console.log(JSON.stringify({framesPerCase:96,alternatingPasses:compared,trianglesCompared:triangles,exactFrontFacing:true,exactUnfilteredPasses:unfiltered,nonUniformTransform:true}));
