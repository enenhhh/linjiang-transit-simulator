import assert from 'node:assert/strict';
import * as T from 'three';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {cullStaticMesh:A}=await import(process.env.PERF_BASELINE?pathToFileURL(resolve(process.env.PERF_BASELINE,'src/visible_geometry.js')):new URL('../../../audio-r1-0105/bus-candidate/src/visible_geometry.js',import.meta.url));
import {cullStaticMesh as B} from '../src/visible_geometry.js';
import {GeoBuilder} from '../src/city_geo.js';
const builder=new GeoBuilder();
for(let i=0;i<480;i++)builder.box((i%24-12)*10,0,(Math.floor(i/24)-10)*10,6,5+i%7,7,.04*(i%7),[1,.7,.4]);
const g=builder.build();
const pair=[A,B].map(cull=>{const m=new T.Mesh(g.clone(),new T.MeshStandardMaterial({side:T.FrontSide}));cull(m,20,true);const data=m.geometry.index.array;let copies=0,bytes=0;const old=data.subarray;data.subarray=function(...a){const v=old.apply(this,a);copies++;bytes+=v.byteLength;return v};return {m,stats:()=>({copies,bytes})}});
const cams=Array.from({length:5},()=>new T.PerspectiveCamera(70,1.5,.1,1200));const shadow=new T.OrthographicCamera(-85,85,85,-85,.1,600);
function pose(c,x,y,z,tx=0,ty=10,tz=0){c.position.set(x,y,z);c.lookAt(tx,ty,tz);c.updateMatrixWorld();}
pose(shadow,140,210,60);for(let i=0;i<5;i++)pose(cams[i],100*Math.sin(i),35,100*Math.cos(i));
let calls=0,indices=0;
const draw=c=>{
 const a=pair.map(({m})=>{if(c===shadow)m.onBeforeShadow(null,m,cams[0],shadow);else m.onBeforeRender(null,null,c);return m.geometry.index.array.slice(0,m.geometry.drawRange.count)});
 assert.deepEqual(a[0],a[1]);calls++;indices+=a[0].length;
};
for(let i=0;i<48;i++){const x=i*4-100;pose(cams[0],x,40,100);draw(cams[0]);if(i%12===11){draw(cams[1]);draw(shadow);draw(cams[0]);}}
for(let i=0;i<36;i++){const c=cams[i%5];pose(c,120*Math.sin(i),20+i%5,120*Math.cos(i));if(i%7===0){c.rotation.set(Math.PI/2,0,0);c.updateMatrixWorld();}if(i%9===0)pair.forEach(({m})=>m.material.side=T.DoubleSide);else pair.forEach(({m})=>m.material.side=T.FrontSide);draw(c);draw(shadow);draw(c);}
const stats=pair.map(x=>x.stats());console.log(JSON.stringify({calls,indices,stats}));assert(stats[1].bytes<stats[0].bytes);pair.forEach(({m})=>{m.geometry.dispose();m.material.dispose()});g.dispose();
