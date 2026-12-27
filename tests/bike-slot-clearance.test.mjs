// A stopped rider must not side-step. A movable parallel slot remains available
// if the actual same-level/same-direction neighbors do not occupy its envelope.
import {strict as assert} from 'node:assert';
import {Traffic} from '../src/traffic.js';
const road={bikeW:3,laneWidth:3.5}, cases=[];
for(const dt of [.05,.1,.2]){
 const base=()=>({e:road,dir:1,mode:'lane',bike:true,y:0,x:0,z:0,s:1.4,v:.04,len:1.8,wid:.6,slot:0,slotCd:25,slotT:1});
 const make=(r,extra={})=>r?[{x:0,z:0,y:extra.y??0,ref:r,kind:'bike'}]:[];
 const exercise=(name,v,side,along,extra={})=>{
   const a=base();a.v=v;const b=base();b.s+=along;b.slot=side;b.v=v;Object.assign(b,extra);
   const actors=make(b,extra),t={hash:{query:()=>actors}};
   for(let f=0;f<Math.round(4/dt);f++)Traffic.prototype._bikeDrift.call(t,a,dt);
   cases.push({dt,name,slot:a.slot,neighbor:b.slot});
   return a.slot;
 };
 assert.equal(exercise('standstill',.04,1.1,8),0);
 assert.equal(exercise('same lane live adjacent',1.15,.78,.92).toFixed(3),'0.120');
 assert(exercise('sufficient longitudinal clearance',1.15,.78,5)>.95);
 assert(exercise('physically separate deck',1.15,.78,.92,{y:12})>.95);
 assert(exercise('different direction',1.15,.78,.92,{dir:-1})>.95);
 assert(exercise('already separate lateral line',1.15,-.78,.92)>.95);
}
console.log(JSON.stringify(cases));
