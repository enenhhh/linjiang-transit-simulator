import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { buildCity } from '../src/city.js';
import { obbOverlap as next } from '../src/physics.js';
import { roadBarriers as newRails } from '../src/road_vehicle.js';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
if(!process.argv[2]) throw Error('Usage: node tests/perf3003-driver-physics.mjs /path/to/3002-source');
const {obbOverlap:old}=await import(pathToFileURL(resolve(process.argv[2],'src/physics.js')));
const {roadBarriers:oldRails}=await import(pathToFileURL(resolve(process.argv[2],'src/road_vehicle.js')));
let state=7331;
const r=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
const inputs=[];
for(let k=0;k<20000;k++){
 const a={x:r()*50,y:k%4===0?10:0,z:r()*50,h:r()*6.28,len:k%2?12:8,wid:2.55,kind:'bus'};
 const b={x:a.x+(r()-.5)*40,y:k%5? a.y:0,z:a.z+(r()-.5)*40,h:r()*6.28,len:1+r()*11,wid:.5+r()*2,kind:'car'};
 assert.deepEqual(next(a,b),old(a,b));inputs.push([a,b])
}
function bench(fn,inputs,reps){
 let checksum=0;const t=performance.now();for(let i=0;i<reps;i++)for(const p of inputs)checksum+=fn(...p)?.depth||0;return {ms:performance.now()-t,checksum};
}
const collision=[];for(let i=0;i<4;i++)for(const [id,fn] of i%2?[['new',next],['old',old]]:[['old',old],['new',next]])collision.push({id,...bench(fn,inputs,20)});
const city=buildCity(20261029);
const edges=city.edges.filter(e=>e.ramp);
const samples=[];
for(const e of edges.slice(0,60))for(let j=0;j<24;j++){
 const p=city.sampleEdge(e,j/23);samples.push([city,p.x,p.z,24,p.y]);assert.deepEqual(newRails(city,p.x,p.z,24,p.y),oldRails(city,p.x,p.z,24,p.y))
}
function railBench(fn){let count=0;const t=performance.now();for(const p of samples)for(let j=0;j<20;j++)count+=fn(...p).length;return {ms:performance.now()-t,count}}
const rails=[];for(let i=0;i<4;i++)for(const [id,fn] of i%2?[['new',newRails],['old',oldRails]]:[['old',oldRails],['new',newRails]])rails.push({id,...railBench(fn)});
console.log(JSON.stringify({pairs:inputs.length,rampSamples:samples.length,collision,rails},null,2))
