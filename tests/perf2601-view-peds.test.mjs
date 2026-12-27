// Differential measurement of real PedLOD, not a renderer/GPU FPS test.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const baselineURL=process.env.BUSSIM_BASE?pathToFileURL(resolve(process.env.BUSSIM_BASE)+'/'):new URL('../../baseline/',import.meta.url);
const Old=await import(new URL('src/traffic.js',baselineURL));
import * as New from '../src/traffic.js';
import {createPedestrianMesh} from '../src/vehicles.js';
const N=560, opts={maxFar:600,maxDetailed:45,detailDist:70,animDist:45,farDist:220};
const cls=[Old.PedLOD,New.PedLOD],counts=[];
function make(Ctor){
  const counter={walk:0,matrix:0,umb:0};
  const scene=new THREE.Scene(),factory={createPedestrianMesh(seed){
    const m=createPedestrianMesh(seed),u=m.userData,walk=u.walk,umb=u.setUmbrella;
    m.userData.testSeed=seed;
    u.walk=(...args)=>{counter.walk++;return walk(...args);};
    u.setUmbrella=(...args)=>{counter.umb++;return umb(...args);};
    return m;
  }};
  const lod=new Ctor(scene,factory,opts),set=lod.far.setMatrixAt;
  lod.far.setMatrixAt=(...args)=>{counter.matrix++;return set.apply(lod.far,args);};
  return {lod,counter,scene,lastVersion:-1,gpu:new Float32Array(opts.maxFar*16),upload:0};
}
const seed=2601;let rng=seed;
const random=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/4294967296);
const base=Array.from({length:N},(_,i)=>({id:'p:'+i,x:(random()-.5)*370,z:(random()-.5)*370,y:random()*.2,h:random()*7,phase:0,seed:i+42,umbrella:false,moving:false}));
const copies=()=>base.map(x=>({...x}));
function step(set,peds,i,scenario){
  let x=0,z=0,count=N;
  const motion=scenario==='move'||(scenario==='mixed'&&i%100>=79);
  if(motion){x=14*Math.cos(i*.047);z=26*Math.sin(i*.061);}
  if(scenario==='mixed'){
    if(i%80>=68)count=172;
    set.lod.maxDetailed=35+i%7;
  }
  for(let j=0;j<N;j++){
    const b=base[j],e=peds[j],walk=motion&&j%7===0;
    e.x=b.x+(walk?Math.sin(i*.053+j)*8:0);
    e.z=b.z+(walk?Math.cos(i*.027+j)*5:0);
    e.h=b.h+(walk?i*.093:0);
    e.phase=walk?i*.21:0;e.moving=walk;e.run=j%11===0;e.umbrella=scenario==='mixed'&&i%121>90&&j%5!==0;
    // Deliberately change owner and use a repeated-distance case.
    e.id=scenario==='mixed'&&i%121>90&&j%13===0?'replacement:'+j:b.id;
    if(scenario==='mixed'&&j>0&&j%100===0){e.x=peds[j-1].x;e.z=peds[j-1].z;}
  }
  // Both sides see the same input ordering; stable sort matters for exact ties.
  set.lod.begin();
  for(let k=0;k<count;k++)set.lod.add(peds[(k+((scenario==='mixed'?i*13:0)%N))%N]);
  set.lod.end(x,z);
}
function gpu(set){
  const attr=set.lod.far.instanceMatrix,src=attr.array;
  if(set.lastVersion<0){set.gpu.set(src);set.upload+=src.length;}
  else if(set.lastVersion!==attr.version){
    const ranges=attr.updateRanges;
    if(!ranges.length){set.gpu.set(src);set.upload+=src.length;}
    else for(const r of ranges){set.gpu.set(src.subarray(r.start,r.start+r.count),r.start);set.upload+=r.count;}
  }
  set.lastVersion=attr.version;attr.clearUpdateRanges();
  const visible=set.lod.far.count*16;
  assert.deepEqual(set.gpu.subarray(0,visible),src.subarray(0,visible),'pending upload union must cover visible prefix');
}
function receipt(set){
  const l=set.lod;set.scene.updateMatrixWorld(true);
  return {
    count:l.far.count,stats:l.stats,order:l.list.map(p=>[p.id,p._d2]),
    matrix:Array.from(l.far.instanceMatrix.array.subarray(0,l.far.count*16)),
    pool:l.pool.map(slot=>{
      const g=slot.mesh,parts=[];
      g.traverse(o=>parts.push([o.visible,o.position.toArray(),o.rotation.toArray(),o.matrixWorld.toArray()]));
      return {owner:slot.owner,seed:g.userData.testSeed,umbrella:g.userData._umb,parts};
    })
  };
}
let result=[];
for(const scenario of ['stationary','move','mixed']){
  const a=make(cls[0]),b=make(cls[1]),pA=copies(),pB=copies(),frames=240;
  const digest=createHash('sha256');
  let timings=[[],[]];
  for(let i=0;i<frames;i++){
    // Interleaved order to avoid warmup/busy-host bias.
    const pairs=i%2?[[b,pB,1],[a,pA,0]]:[[a,pA,0],[b,pB,1]];
    for(const [s,p,j] of pairs){const start=performance.now();step(s,p,i,scenario);if(i>30)timings[j].push(performance.now()-start);}
    // Some frames are not presented at all; up to 29 pending simulation ticks.
    if(i%29===0||i===frames-1){gpu(a);gpu(b);}
    const aa=receipt(a),bb=receipt(b);
    assert.deepEqual(bb,aa,scenario+' step '+i);
    if(i%11===0)digest.update(JSON.stringify(aa));
  }
  const pct=v=>{const a=v.sort((x,y)=>x-y);return {p50:a[a.length>>1],p95:a[Math.floor(.95*(a.length-1))]}};
  result.push({scenario,frames,stateSha256:digest.digest('hex'),ms:timings.map(pct),old:a.counter,new:b.counter,simulatedUploadBytes:[a.upload*4,b.upload*4]});
}
console.log(JSON.stringify({peds:N,report:'identical sorted order, pool ownership, actual model local/world transforms, exact active instance matrix and uploaded values; Node CPU timings include input setup; no GPU FPS inference',result},null,2));
