// Balanced demand on an actual elevated ramp + main lane. Test the game's existing
// tie-break/merge following with the new lane decisions; don't force alternating admission.
import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';import assert from 'node:assert/strict';
const arg=process.argv.find(x=>x.startsWith('--src='))?.slice(6);
const src=arg?pathToFileURL(resolve(arg)+'/'):new URL('../src/',import.meta.url);
const [{buildCity},{Traffic},{tuneCarDriver},{obbOverlap},{canDrive}]=await Promise.all(['city','traffic','road_driver','physics','road_vehicle'].map(s=>import(new URL(s+'.js',src))));
const c=buildCity(20261029),city=Object.assign(Object.create(c),{busDepots:[],depots:[]});
let chosen,best=-1;
for(const n of c.nodes){
 const es=n.edges.map(i=>c.edges[i]);if(es.length<3||!es.every(e=>e.gradeSep))continue;
 for(const ramp of es.filter(e=>e.ramp))for(const main of es.filter(e=>!e.ramp))for(const out of es.filter(e=>!e.ramp&&e!==main)) {
 const idir=e=>e.b===n.id?1:-1;
 if(!canDrive(c,ramp,idir(ramp))||!canDrive(c,main,idir(main))||!canDrive(c,out,-idir(out))||!c.canTurn(n.id,main,out)||!c.canTurn(n.id,ramp,out))continue;
 if(main.lanes!==out.lanes)continue;
 const score=Math.min(c.usableLength(main),c.usableLength(ramp),c.usableLength(out));
 if(score>best){best=score;chosen={n,ramp,main,out};}
 }
}
assert(chosen&&best>34,JSON.stringify({best}));
const {n,ramp,main,out}=chosen;const od=out.a===n.id?1:-1;const tally=[];
for(const dt of [.1,1/30,1/60]){
 const t=new Traffic(null,city,null,{driverSeed:7331,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0,busPriority:false});
 const actors=[],clear=[],queue={r:[],m:[]},v=5,ctx={weather:'clear',timeOfDay:12,player:{x:n.x,z:n.z,noHash:true,ped:true}};
 for(let k=0;k<3;k++)for(const side of ['r','m']){
 const e=side==='r'?ramp:main,dir=e.b===n.id?1:-1,lane=e.lanes-1;
 const a={id:101+actors.length,type:'car',kind:'sedan',e,dir,s:c.usableLength(e)-11-k*10,lane,lanePos:lane,v,acc:0,len:4.7,wid:1.82,mode:'lane',route:[{edge:out.id,dirSign:od}],vf:1,latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:100,roll:0,P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8}};
 t._drivers.take(a,'auto',{pace:5,lane:5,horn:4});tuneCarDriver(a);t._place(a);t._decide(a);t.cars.push(a);actors.push({a,side});
 }
 let peak=0;
 for(let i=0;i<Math.round(75/dt)&&clear.length<6;i++){
 t.update(dt,ctx);
 for(const {a,side} of actors)if(a.e===out&&a.s>4&&!queue[side].includes(a.id)){
 queue[side].push(a.id);clear.push([side,a.id,+(i*dt).toFixed(2)]);
 }
 for(let j=1;j<actors.length;j++)for(let k=0;k<j;k++){const a=actors[j].a,b=actors[k].a;peak=Math.max(peak,obbOverlap(a,b)?.depth||0);}
 }
 const result={node:n.id,main:main.id,ramp:ramp.id,out:out.id,dt,clear,peak};
 tally.push(result);console.log(JSON.stringify(result));
}
if(!arg){assert(tally.every(q=>q.clear.length===6),'one approach starved');assert(tally.every(q=>q.peak<=.005),'body overlap');}
