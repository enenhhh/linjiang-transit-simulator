import * as T from 'three';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// Usage: node --expose-gc view-index-cache.mjs /path/to/3003-base /path/to/optimized
const base=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../../candidate/src/',import.meta.url),
      candidate=process.argv[3]?pathToFileURL(resolve(process.argv[3],'src')+'/'):new URL('../src/',import.meta.url);
const [{buildCity},{buildFarRoads,buildRoadGeometry},{buildBuildings},{cullStaticMesh:old},{cullStaticMesh:fresh,setStaticPrefixMemo}]=await Promise.all([
  import(new URL('city.js',base)),import(new URL('city_roads.js',base)),import(new URL('city_build.js',base)),
  import(new URL('visible_geometry.js',base)),import(new URL('visible_geometry.js',candidate))]);
const seed=7331;let x=seed;const rnd=()=>((x=Math.imul(x,1664525)+1013904223)>>>0)/4294967296;
const city=buildCity();console.log('built city',city.edges.length,city.buildingLots.length);
const ox=2517.8308784695046,oz=2965.846609796031,h=city.stops[city.lines.find(l=>l.name==='102路').stops[0]].h||0;
const near=(x,z)=>Math.hypot(x-ox,z-oz)<650;
const edges=city.edges.filter(e=>[city.nodes[e.a],city.nodes[e.b]].some(p=>near(p.x,p.z))),nodes=city.nodes.filter(p=>near(p.x,p.z));
const B=buildBuildings(city.buildingLots.filter(p=>!p.customShell&&near(p.x,p.z)),rnd,{count:1,uv:()=>[[0,0],[1,0],[1,1],[0,1]]});
const roads=buildRoadGeometry(city,edges,nodes,city.stops.filter(p=>near(p.x,p.z)),city.crosswalks.filter(p=>near(p.x,p.z)));
const geos=[['far',buildFarRoads(city),false,true],...Object.entries(roads).map(([k,v])=>[k,v,true,false]),...Object.entries(B.geos).map(([k,v])=>['b-'+k,v,true,false]),['detail',B.detail,true,false]]
 .filter(a=>a[1]?.attributes.position.count>2400);
console.log('real mesh vertices',JSON.stringify(geos.map(a=>[a[0],a[1].attributes.position.count])));
const data=new Uint8Array(128*128*4),mask=new T.DataTexture(data,128,128);mask.needsUpdate=true;
function make(impl){return geos.map(([k,g,f,m])=>{const mesh=new T.Mesh(g.clone(),new T.MeshStandardMaterial({vertexColors:true}));if(m)mesh.material.onBeforeCompile=()=>{};impl(mesh,f?60:320,f,m?mask:null);if(!mesh.geometry.index)throw Error('Not indexed:'+k);mesh.updateMatrixWorld();return mesh;})}
const A=make(old),C=make(fresh),pairs=[A,C];
const main=new T.PerspectiveCamera(70,844/390,.1,2000),rear=new T.PerspectiveCamera(30,4,.4,120),shadow=new T.OrthographicCamera(-90,90,90,-90,10,600);
const call=(list,cam,mode)=>{for(const m of list){if(mode==='shadow')m.onBeforeShadow(null,m,main,cam);else m.onBeforeRender(null,null,cam)}};
function prepare(frame,move,view){const dx=move?frame*.35:0,dz=move?frame*.2:0,angle=h+(view==='rotate'?frame*.008:0);
 main.position.set(ox+dx,3.2,oz+dz);main.lookAt(ox+dx+Math.sin(angle)*40,2.9,oz+dz+Math.cos(angle)*40);main.updateMatrixWorld();
 rear.position.set(ox+dx-Math.sin(h)*8,3,oz+dz-Math.cos(h)*8);rear.lookAt(ox+dx-Math.sin(h)*36,.8,oz+dz-Math.cos(h)*36);rear.updateMatrixWorld();
 shadow.position.set(ox+dx+110,220,oz+dz+90);shadow.lookAt(ox+dx,0,oz+dz);shadow.updateMatrixWorld();
}
const passes=[];for(let f=0;f<90;f++){prepare(f,f>=30,f>=60?'rotate':'stay');if(f%11===0){data[((f*13)%16384)*4]=f%2?255:0;mask.needsUpdate=true;}for(const [mode,cam] of (f%3===0?[['shadow',shadow],['rear',rear],['main',main]]:[['shadow',shadow],['main',main]])){
 for(const [i,list] of pairs.entries()){const prev=setStaticPrefixMemo(i===1 && (f<30||f>=60));try{call(list,cam,mode)}finally{setStaticPrefixMemo(prev)}}
 for(let i=0;i<A.length;i++){const a=A[i].geometry,b=C[i].geometry,n=a.drawRange.count;assert.equal(b.drawRange.count,n,`${f} ${mode} ${i}`);assert.deepEqual(a.index.array.subarray(0,n),b.index.array.subarray(0,n),`${f} ${mode} ${i} indices`);}
 passes.push(mode);
}}console.log('PASS exact full indices',passes.length,'passes',passes.length*A.length,'mesh draws; shadow, mirror, main, moving, rotated, far-mask changes');
const bench=(list,moving)=>{const prev=setStaticPrefixMemo(list===C&&!moving);const t0=performance.now();let sum=0;for(let f=0;f<120;f++){prepare(f,moving,'stay');if(f%3===0)call(list,rear,'rear');call(list,shadow,'shadow');call(list,main,'main');sum+=list[0].geometry.drawRange.count;}setStaticPrefixMemo(prev);return [performance.now()-t0,sum]};
const results=[];for(const moving of [false,true])for(const order of [[0,1],[1,0],[1,0],[0,1]]){const r=[];for(const i of order)r[i]=bench(pairs[i],moving);assert.equal(r[0][1],r[1][1]);results.push({moving,old:r[0][0],new:r[1][0],sum:r[0][1]});console.log(JSON.stringify(results.at(-1)));}
for(const pair of pairs)for(const m of pair){m.geometry.dispose();m.material.dispose();}
