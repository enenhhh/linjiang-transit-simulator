// node tests/perf-p4-tram.test.mjs — real Three meshes, no renderer or city.
// Run against the 0103 mirror too when available (not required in a source pack).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

async function load(root){
 const imp=name=>import(new URL(name+'.js',root));
 const [{TramNetwork},{THREE,MB},ops]=await Promise.all(['network','model','ops'].map(imp));
 return {TramNetwork,THREE,MB,...ops};
}
const mirror=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src/tram')+'/'):new URL('./artifacts/p4-base-0103/src/tram/',import.meta.url);
const base=existsSync(new URL('model.js',mirror))?await load(mirror):null;
const current=await load(new URL('../src/tram/',import.meta.url));

function replay({TramNetwork,THREE,MB,createTrain,pose,advance}){
 const original={random:Math.random,vtx:MB.prototype.vtx,document:globalThis.document};
 const hash=createHash('sha256'),record=(...args)=>hash.update(JSON.stringify(args));
 const seen=new WeakSet(),allocated=new WeakSet(),liveResources=new Set();
 let seed=7331,random=0,vertices=0,canvases=0,builds=0;
 Math.random=()=>{random++;return (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32};
 MB.prototype.vtx=function(...args){vertices++;return original.vtx.apply(this,args)};
 globalThis.document={createElement(type){
  assert.equal(type,'canvas');
  const ctx={},id=++canvases;
  for(const op of ['fillRect','fillText','beginPath','arc','fill','stroke'])
   ctx[op]=(...args)=>record(id,op,args,ctx.fillStyle,ctx.strokeStyle,ctx.lineWidth,ctx.font,ctx.textAlign,ctx.textBaseline);
  return {getContext:()=>ctx};
 }};
 function track(model){
  builds++;seen.add(model);
  const owned=new Set();
  model.r.traverse(o=>{
   const g=o.geometry,m=o.material,t=m?.map;
   record(o.uuid,o.type,o.children.length,o.receiveShadow,o.castShadow,g?.uuid,m?.uuid,t?.uuid,t?.source.uuid);
   if(!g)return;
   owned.add(g);owned.add(m);if(t)owned.add(t);
   record(g.type,g.boundingBox,g.boundingSphere,m.type,m.color,m.emissive,m.vertexColors,m.side,
    m.transparent,m.opacity,m.depthWrite,m.toneMapped,m.customProgramCacheKey(),
    t?.image.width,t?.image.height,t?.minFilter,t?.anisotropy,t?.colorSpace,t?.generateMipmaps);
   for(const [name,a] of Object.entries({...g.attributes,index:g.index})){
    if(!a)continue;
    assert(!allocated.has(a.array.buffer),'shared live geometry storage');allocated.add(a.array.buffer);
    record(name,a.itemSize,a.normalized,a.array.constructor.name,a.array.length);hash.update(a.array);
   }
  });
  for(const r of owned){
   assert(!allocated.has(r),'shared train resource');allocated.add(r);liveResources.add(r);
   r.addEventListener('dispose',()=>{assert(liveResources.delete(r),'double dispose');record('dispose',r.uuid)});
  }
 }
 const makeNet=()=>new TramNetwork({scene:new THREE.Group(),city:{nodes:[]},signals:{},extraObstacles:[]});
 let net;
 function tick(p,trains){
  const view=net.view,start=vertices,previous=random;
  // Isolate the in-service model path, not terrain/station streaming.
  view.where=p;view.delay=Infinity;net.seconds=(net.seconds??28860)+4/60;
  view.update(p,trains,1/60);
  assert.equal(view.models.size,trains.length);assert.equal(view.scene.children.length,trains.length);
  let built=false;
  for(const t of trains){
   const model=view.models.get(t);
   if(!seen.has(model)){track(model);built=true}
  }
  if(!built)assert.equal(random,previous,'preparation consumed random numbers');
  record(random);
  return vertices-start;
 }
 function check(t,fine){
  const o=net.view.models.get(t),obs=net.traffic.extraObstacles;
  assert.equal(o.fine,fine);assert.equal(o.parts.flatMap(p=>p.doors).length,fine?16:0);
  assert.equal(o.people.length,fine?6:0);o.people.forEach((m,i)=>assert.equal(m.visible,t.load>2*i));
  obs.length=0;net._submitBody(t);assert.equal(obs.length,3);
  o.parts.forEach(({g},i)=>assert.deepEqual([g.position.x,g.position.z,g.rotation.y],[obs[i].x,obs[i].z,obs[i].h]));
  o.r.traverse(n=>record(n.uuid,n.position.toArray(),n.rotation.toArray(),n.visible,n.material?.map?.version));
  return o;
 }
 function close(){
  const held=net.view.shapes?.buffers.slice()??[];
  const bytes=held.reduce((sum,m)=>sum+m.p.byteLength+m.n.byteLength+m.u.byteLength+m.c.byteLength+m.e.byteLength,0);
  assert(held.length<=28&&bytes<=6*1024*1024,'unbounded tram cache');
  net.dispose();assert.equal(liveResources.size,0);assert.equal(net.view.scene.children.length,0);
  assert(held.every(m=>!m.cap));assert.equal(net.view.shapes?.buffers.length??0,0);
  return bytes;
 }
 try{
  net=makeNet();
  // Fixed replay at tick 900. Free-running approach, not a claim about the
  // exact switch tick with junction locks, traffic and pedestrian conflicts.
  const p={x:2896.698433417307,z:3155.387874150417};
  const running=(id,i,dir,s,v)=>Object.assign(createTrain(i,dir,true,id),{s,v,phase:'run',stopped:-1,door:0,load:0});
  const a=running(26,13,-1,8522.608585768041,11.111101784784127);
  const b=running(5,14,1,8028.545731213046,11.109996982842267);
  const pair=[a,b],work={coldPair:tick(p,pair),prepare:[],switches:[]};
  check(a,false);check(b,false);
  for(let step=901;step<=2160&&work.switches.length<2;step++){
   const before=builds;
   for(const t of pair)advance(t,1/60);
   const count=tick(p,pair);
   if(builds!==before){
    const t=pair[work.switches.length];check(t,true);work.switches.push([step,count]);
   }else if(count)work.prepare.push([step,count]);
  }
  assert.equal(work.switches.length,2);
  const first=check(a,true),second=check(b,true);
  first.driver.visible=false;assert(second.driver.visible);
  Object.assign(a,{cross:true,door:.73,load:5,notch:-3,auto:false,phase:'opening'});
  Object.assign(b,{load:12,panic:true});tick(p,pair);check(a,true);check(b,true);
  const at=(d,expected)=>{
   const q=pose(a),count=tick({x:q.x+d,z:q.z},[a]);check(a,expected);return count;
  };
  at(104.999,true);work.down=at(105,false);at(75,false);work.up=at(74.999,true);
  tick(p,[]);assert.equal(liveResources.size,0);net.focal=a;work.focal=at(250,true);
  work.total=vertices;work.cacheBytes=close();
  // Enter close up with no opportunity to prepare. No missing frame or stale state.
  net=makeNet();work.direct=tick(pose(b),[b]);check(b,true);close();
  return {work,output:{digest:hash.digest('hex'),builds,canvases,random,seed}};
 }finally{
  MB.prototype.vtx=original.vtx;Math.random=original.random;
  if(original.document===undefined)delete globalThis.document;else globalThis.document=original.document;
 }
}
const before=base&&replay(base),after=replay(current),w=after.work;
const sum=rows=>rows.reduce((n,[,count])=>n+count,0);
// Count every preparation tick. Direct entry uses a separate, fresh view.
for(const {work} of [before,after].filter(Boolean)){
 assert.equal(work.total,work.coldPair+sum(work.prepare)+sum(work.switches)+work.down+work.up+work.focal);
 assert.equal(sum(work.prepare)+work.switches[0][1],work.direct);
}
assert.equal(w.prepare.length,3);
for(let i=1;i<3;i++)assert(w.prepare[i][0]-w.prepare[i-1][0]>=6);
assert(w.switches[0][1]<w.direct/2);assert.equal(w.switches[1][1],0);
assert.equal(w.up+w.down+w.focal,0);
if(before){
 assert.deepEqual(after.output,before.output);
 assert.deepEqual(w.switches.map(x=>x[0]),before.work.switches.map(x=>x[0]));
 assert(w.total<before.work.total/2);
}
console.log(JSON.stringify({unit:'MB.vtx calls (not timings)',baseline:before?.work,current:w,...after.output}));
