// Physical lane / track regression check, run after any change to nodes or chainage.
import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {installCorridor,stops,T1,limits,pos} from '../src/tram/ops.js';
const c=buildCity(20261029);
const limits0=T1.edges.map(id=>{const e=c.edges[id];return [e.lanes,e.sw+c.edgeHalfWidth(e)]});
installCorridor(c);
assert.equal(c.tram,T1);assert.equal(T1.stops.length,19);assert.equal(T1.edges.length,59);
let minSidewalk=Infinity,minGap=Infinity;
for(const [i,id] of T1.edges.entries()){
 const e=c.edges[id];
 assert.equal(e.lanes,limits0[i][0]);
 assert(Math.abs(e.sw+c.edgeHalfWidth(e)-limits0[i][1])<1e-6);
 minSidewalk=Math.min(minSidewalk,e.sw);assert(e.sw>2.5);
}
for(const st of stops){
 const c0=pos(st.s);
 for(const k of [-1,1])for(let u=-15;u<=15;u+=.25){
  const p=pos(st.s+u,k);
  const lat=Math.abs((p.x-c0.x)*Math.cos(c0.h)-(p.z-c0.z)*Math.sin(c0.h));
  const gap=lat-1.74-1.31;
  assert(gap>.055&&gap<.23,[st.name,gap].join(' '));minGap=Math.min(minGap,gap)
 }
}
for(const g of limits.filter(g=>g.turn)){
 // Check the parked lane centres at a red light and 16 m of standing traffic behind them.
 const samples=[];for(let s=g.s-72;s<=g.s+72;s+=.3)for(const k of [-1,1])samples.push(pos(s,k));
 let clear=Infinity;
 for(const id of c.nodes[g.node].edges){
  const e=c.edges[id],d=e.b===g.node?1:-1;
  for(let lane=0;lane<e.lanes;lane++)for(let u=0;u<=Math.min(c.usableLength(e),16);u+=.5){
   const p=c.laneCenter(e,d,lane,c.usableLength(e)-u);
   for(const q of samples)clear=Math.min(clear,Math.hypot(p.x-q.x,p.z-q.z))
  }
 }
 console.log('curve',g.node,'lane axis to track axis',clear.toFixed(3));
 assert(clear>3.05)
}
console.log({edges:T1.edges.length,stations:stops.length,minGap,minSidewalk});
