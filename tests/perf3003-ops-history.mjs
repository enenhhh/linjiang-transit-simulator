import assert from 'node:assert/strict';
import { OpsHistory } from '../src/traffic.js';
let rng=7331;const rnd=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
const age=43200;
const stamp=[v=>v,v=>v.t,v=>v.seen,v=>v.t];
function serializeTime(x){return Number.isNaN(x)?'NaN':x===Infinity?'+inf':x===-Infinity?'-inf':x;}
for(let bucket=0;bucket<4;bucket++){
 const A=new Map(), B=new OpsHistory(stamp[bucket]),s=stamp[bucket];
 const value=x=>bucket===0?x:bucket===2?{seen:x}:{t:x,s:x*2};
 const times=[Infinity,-Infinity,NaN,0,-0,43200,43200+1e-10,43200-1e-10];
 for(let k=0;k<times.length;k++){ const v=value(times[k]);A.set(k,v);B.set(k,v); }
 let now=0;
 for(let i=0;i<40000;i++){
  const k=~~(rnd()*270),p=rnd();
  if(p<.49){ const t=now+(rnd()-.6)*86400,v=value(t); A.set(k,v);B.set(k,v); }
  else if(p<.71){ assert.equal(A.delete(k),B.delete(k)); }
  else if(p<.712){ A.clear();B.clear(); }
  else if(p<.75){now+=(rnd()-.25)*50000;}
  else{
   now+=rnd()*20;const ttl=bucket===3?86400:age;
   for(const [k,v] of A)if(now-s(v)>ttl)A.delete(k);
   B.prune(now,ttl);assert.deepEqual([...B],[...A]);
  }
 }
 assert.deepEqual([...B],[...A]);
}
function cpu(){const t=process.threadCpuUsage();return (t.user+t.system)/1000;}
const N=5000,steps=6000,runs=[];
for(const kind of 'ABBAABBA'){
 const map=kind==='A'?new Map():new OpsHistory(v=>v.t);
 // Realistic history accumulation stress: 5000 records spanning initial 30 minutes.
 // The same 6000 dispatch passes advance 2.8 game seconds each, well before expiry.
 for(let i=0;i<N;i++)map.set(i,{t:28800+i*.36});
 let now=30600, n=0, s=cpu();for(let i=0;i<steps;i++){
  if(kind==='A') {for(const [k,v] of map)if(now-v.t>age)map.delete(k);}
  else map.prune(now,age);
  n+=map.size;now+=2.8;
 }
 runs.push({kind,ms:cpu()-s,checksum:n,size:map.size});
 assert.equal(n,N*steps);
}
console.log(JSON.stringify({exactRandomOperations:160000,N,steps,scannedEntriesOld:N*steps,runs}));
