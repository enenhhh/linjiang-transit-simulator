// No city or WebGL. Compare live Three objects, including UUID/random order.
// --time adds a separate uninstrumented model construction comparison.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {existsSync,writeFileSync,readFileSync} from 'node:fs';
import * as THREE from 'three';

const mirror=process.env.PERF_BASELINE?pathToFileURL(resolve(process.env.PERF_BASELINE,'src/vehicles.js')):new URL('../../../audio-r1-0105/bus-candidate/src/vehicles.js',import.meta.url);
const source=new URL('../src/vehicles.js',import.meta.url);
const measure=process.argv.includes('--time');
const old=existsSync(mirror)?await import(mirror):null;
if (measure || process.argv.includes('--base-0103')) assert(old,'0103 mirror required');
const live=await import(source);
const models=Object.keys(live.BUS_TYPES);
if(old)assert.deepEqual(models,Object.keys(old.BUS_TYPES));
const noop=()=>{},gradient=()=>({addColorStop:noop});
const image=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)});
const doc={createElement(){
  const canvas={};
  const ctx=new Proxy({canvas,createImageData:image,getImageData:(x,y,w,h)=>image(w,h),
    createLinearGradient:gradient,createRadialGradient:gradient,measureText:t=>({width:String(t).length*14})
  },{get:(o,k)=>o[k]??noop});
  canvas.getContext=()=>ctx;return canvas;
}};
const route={lineName:'102路',origin:'东站',destination:'临江大学东校区',color:'#3a7bd5'};
const original={random:Math.random,copy:THREE.BufferGeometry.prototype.copy,document:globalThis.document};
function replay(V){
  let state=7331,random=0,copies=0,meshes=0;
  const results=[];
  Math.random=()=>{random++;return (state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32;};
  THREE.BufferGeometry.prototype.copy=function(g){copies++;return original.copy.call(this,g);};
  try {
    for(const type of models){
      const hash=createHash('sha256'),record=(...a)=>hash.update(JSON.stringify(a));
      const seen=new WeakSet(),owned=new Set();
      function snapshot(root,first){
        root.updateMatrixWorld(true);
        root.traverse(o=>{
          const m=o.material,g=o.geometry;
          record(o.uuid,o.type,o.name,o.children.length,o.visible,o.matrixWorld.elements,o.layers.mask,
            o.castShadow,o.receiveShadow,m?.uuid,m?.type,m?.color,m?.opacity,m?.map?.uuid,m?.map?.version,g?.uuid);
          if(!g)return;
          if(!g.userData.shared){if(first)owned.add(g);else assert(!owned.has(g),'cross-vehicle geometry');}
          for(const attr of [o.instanceMatrix,o.instanceColor])if(attr)hash.update(attr.array);
          if(seen.has(g))return;
          seen.add(g);meshes++;record(g.type,g.groups,g.drawRange,g.boundingBox,g.boundingSphere);
          for(const [name,a] of Object.entries({...g.attributes,index:g.index})){
            if(!a)continue;
            record(name,a.constructor.name,a.array.constructor.name,a.array.length,a.itemSize,a.normalized,a.gpuType);
            hash.update(a.array);
          }
        });
      }
      const a=V.createBusMesh(type,route);snapshot(a,true);
      const b=V.createBusMesh(type,{...route,wrapId:'books',lights:true});
      const u=b.userData;assert.equal(u.typeKey,type);assert(u.doorLocal.length);
      u.setDoor(0,.63);u.setWheels(.16,2);u.setArticulation?.(.27);
      u.setLights({head:true,brake:true,interior:true,turnL:true,blink:false});
      u.setDriver(true);u.setFleetId(90210);u.setPassengers(5,17);u.setDisplay(route);
      u.setLivery('#226644',type==='r10'?'coach-red':'river');
      for(const level of [0,1,2,0]){u.setRoadDetail(level);snapshot(b,false);}
      const retained=new Set();b.traverse(o=>{if(o.geometry)retained.add(o.geometry);});
      const invalid=()=>assert.fail('disposing one model discarded another model');
      for(const g of retained)g.addEventListener('dispose',invalid);
      V.disposeObject3D(a);
      for(const g of retained)g.removeEventListener('dispose',invalid);
      u.setDoor(0,0);snapshot(b,false);V.disposeObject3D(b);
      results.push({type,random,state,digest:hash.digest('hex')});
    }
    return {copies,meshes,random,results};
  } finally {THREE.BufferGeometry.prototype.copy=original.copy;Math.random=original.random;}
}
// A RoundedBoxGeometry clone in Three r170 creates its own temporary geometry.
// Check the next numbered object as well as every local attribute, not just the mesh.
const {RoundedBoxGeometry}=await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
const {copyBusPart}=await import('../src/city_electric_6m.js');
const part=new RoundedBoxGeometry(2.078,.192,5.947,1,.094);
part.computeBoundingSphere();part.computeBoundingBox();
const standard=part.clone(),copy=copyBusPart(part),following=new THREE.BufferGeometry();
assert.equal(copy.id-standard.id,2);assert.equal(following.id-copy.id,2);
assert.equal(copy.constructor,standard.constructor);
for(const k of ['attributes','parameters','index','groups','boundingSphere','boundingBox'])assert.deepEqual(copy[k],standard[k]);
for(const [key,attr] of Object.entries(copy.attributes))assert.notEqual(attr.array.buffer,part.attributes[key].array.buffer);
for(const g of [part,standard,copy,following])g.dispose();

// Exact glyph bounds are valid only for a settled font generation, font,
// baseline, alignment and direction. Do not keep measurements from fallback fonts.
const {measureBusText,prepareBusDisplayFonts}=await import('../src/bus_display_fonts.js');
const fonts=doc.fonts={status:'loaded',ready:Promise.resolve(),load(){return this.ready;}};
let calls=0;
const g={font:'700 21px sans-serif',textBaseline:'middle',textAlign:'left',direction:'ltr',
  measureText(){return {width:++calls,actualBoundingBoxLeft:-3,actualBoundingBoxRight:5,
    actualBoundingBoxAscent:11,actualBoundingBoxDescent:4};}};
const sample=()=>measureBusText(g,'站名');
try {
  globalThis.document=doc;
  assert.notEqual(sample().width,sample().width);
  await prepareBusDisplayFonts();
  const first=sample();assert.deepEqual(sample(),first);assert.equal(calls,3);
  for(const [k,value] of [['font','800 21px sans-serif'],['textBaseline','top'],['textAlign','center'],['direction','rtl']]){
    const before=sample();g[k]=value;assert.notEqual(sample().width,before.width);
  }
  const oldWidth=sample().width;fonts.status='loading';
  assert.notEqual(sample().width,sample().width);
  fonts.ready=Promise.resolve();fonts.status='loaded';const settled=sample();
  assert.notEqual(settled.width,oldWidth);assert.deepEqual(sample(),settled);
  for(let i=0;i<512;i++)measureBusText(g,'stop'+i);
  assert.notEqual(sample().width,settled.width,'unbounded bus text cache');
} finally {
  delete doc.fonts;
  if(original.document===undefined)delete globalThis.document;else globalThis.document=original.document;
}

function timing(){
  const rows=[];
  const run=(V,k)=>{const start=performance.now(),b=V.createBusMesh(k,route),ms=performance.now()-start;
    V.disposeObject3D(b);return ms;};
  for(let cycle=0;cycle<2;cycle++)for(const [i,type] of models.entries()){
    const first=(i+cycle)%2?'A':'B';let A,B;
    if(first==='A'){A=run(old,type);B=run(live,type);}else{B=run(live,type);A=run(old,type);}
    rows.push({type,first,A,B});
  }
  const mean=key=>rows.reduce((s,r)=>s+r[key],0)/rows.length;
  return {method:'paired repeat builds in Node, stub canvas, no WebGL, ms',
    A:mean('A'),B:mean('B'),faster:rows.filter(r=>r.B<r.A).length,rows};
}
try {
  globalThis.document=doc;
  const a=old&&replay(old),b=replay(live);
  if(a){
    assert.deepEqual(b.results,a.results);assert.equal(b.meshes,a.meshes);
    assert(b.copies<a.copies,'no reduction in geometry copies');
  }
  const fileHash=url=>createHash('sha256').update(readFileSync(url)).digest('hex');
  const summary={models:models.length,meshes:b.meshes,random:b.random,
    copies:[a?.copies,b.copies],baseline:old&&fileHash(mirror),current:fileHash(source)};
  console.log(summary);
  if(measure){
    const times=timing();console.log({msA:times.A,msB:times.B,faster:times.faster,n:times.rows.length});
    const out=process.argv[process.argv.indexOf('--time')+1];
    if(out)writeFileSync(out,JSON.stringify({...summary,results:b.results,times},null,2)+'\n',{flag:'wx'});
  }
} finally {
  if(original.document===undefined)delete globalThis.document;else globalThis.document=original.document;
}
