import assert from'node:assert/strict';
import{distanceAbove as gt,distanceBelow as lt,distanceAtMost as le}from'../src/traffic.js';
let seed=12314;const r=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32),cpu=()=>{const x=process.threadCpuUsage();return(x.user+x.system)/1000};
const triples=[];
for(let i=0;i<220000;i++){
 const x=(r()-.5)*24000,z=(r()-.5)*24000,d=Math.hypot(x,z),rr=i%4===0?d:i%4===1?d*(1+(r()-.5)*1e-13):i%4===2?r()*17000:r()*500;
 triples.push([x,z,rr]);
}
for(const x of [0,-0,NaN,Infinity,-Infinity,1e-170,1e155,1e308,-1e308])for(const z of [0,NaN,Infinity,1e-180,1e155,1e308])for(const rr of [0,-1,NaN,Infinity,-Infinity,1e-155,1e155,1e308])triples.push([x,z,rr]);
for(const[x,z,q]of triples){const d=Math.hypot(x,z);assert.equal(gt(x,z,q),d>q);assert.equal(lt(x,z,q),d<q);assert.equal(le(x,z,q),d<=q);}
const realistic=triples.filter((x,i)=>i%4===2||i%4===3),runs=[];
for(const k of 'ABBAABBAABBA'){let count=0;const t=cpu();for(let j=0;j<12;j++)for(const[x,z,q]of realistic)if(k==='A'?Math.hypot(x,z)>q:gt(x,z,q))count++;
 runs.push({k,ms:cpu()-t,count});}
assert(runs.every(x=>x.count===runs[0].count));const out={triples:triples.length,comparisons:triples.length*3,realistic:realistic.length,runs,exact:true};
console.log(JSON.stringify(out));
