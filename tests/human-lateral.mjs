// Same real road, actors, seed and prescribed neighbour inputs for A/B. No renderer FPS claims.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const arg=k=>process.argv.find(s=>s.startsWith('--'+k+'='))?.split('=')[1];
const src=arg('src')?pathToFileURL(resolve(arg('src'))+'/'):new URL('../src/',import.meta.url);
const [{buildCity},{Traffic},{tuneCarDriver},{obbOverlap}]=await Promise.all(['city','traffic','road_driver','physics'].map(m=>import(new URL(m+'.js',src))));
const base=buildCity(20261029), city=Object.assign(Object.create(base),{busDepots:[],depots:[]}),e=city.edges[13099],dir=-1;
assert(e.lanes>=3);
const make=()=>new Traffic(null,city,null,{driverSeed:7331,maxCars:0,maxPeds:0,maxBuses:0,maxBikes:0,passengerRate:0,busPriority:false});
function car(t,s,lane,v,id) {
  const a={id,type:'car',kind:'sedan',e,dir,s,lane,lanePos:lane,v,acc:0,len:4.7,wid:1.82,mode:'lane',route:[],vf:1,latExtra:0,waitT:0,blockT:0,honkCd:0,panic:0,flash:0,cutT:0,lcCd:1e4,roll:0,P:{v0:1,T:1.7,s0:2,a:1.6,b:2,jUp:1.9,jDn:2.8}};
  t._drivers.take(a,'auto',{pace:5,lane:5,horn:4}); tuneCarDriver(a);t.cars.push(a);t._place(a);return a;
}
const traces=[],results=[],round=v=>+v.toFixed(4);
function converge(dt, reverse=false, earlier=0) {
  const t=make(),a=car(t,75,0,7,101),b=car(t,75,2,7,103);
  const ctx={player:{x:a.x,z:a.z,h:a.h,noHash:true,ped:true},timeOfDay:12,weather:'clear'};
  for(const q of [a,b]) q.lc={target:1,from:q.lane,latV:0,phase:'signal',mandatory:false,t:q===b?earlier:0,started:q===b?-earlier:0};
  if(reverse)t.cars.reverse();
  const row={dt,reverse,earlier,bothCommitted:0,maxOverlap:0,moved:[],first:null,loserStays:0,events:[]},seen=new Set(),prev={};
  const n=Math.round(6/dt);
  for(let i=0;i<n;i++){
    t.update(dt,ctx);
    const states=[a,b].map(q=>q.lc?.phase||'none');
    if(states.every(p=>p==='move'))row.bothCommitted++;
    row.maxOverlap=Math.max(row.maxOverlap,obbOverlap(a,b)?.depth||0);
    for(const q of [a,b]) {
      const phase=q.lc?.phase||'none',drift=Math.abs(q.lanePos-(q===a?0:2));
      if(drift>.18){seen.add(q.id);row.first??=q.id}
      const key=phase+' '+(q._laneMirror?.reason||'');
      if(prev[q.id]!==key){row.events.push([round(t.time),q.id,key]);prev[q.id]=key}
      if(arg('out'))traces.push([dt,reverse,earlier,i,q.id,phase,round(q.v),round(q.x),round(q.z),round(q.h),round(q.lanePos),q._laneMirror?.predFront??null,q._laneMirror?.predRear??null]);
    }
  }
  row.maxOverlap=round(row.maxOverlap);row.moved=[...seen];row.loserStays=row.moved.length===1;results.push(row);
}
for(const dt of [.1,1/30,1/60]) for(const reverse of [false,true])for(const earlier of [0,.45])converge(dt,reverse,earlier);
const probeCases=[];
for(const [name,gap,acc] of [['steady target',9,0],['braking target',9,-4],['ample braking target',30,-4]]){
  const t=make(),a=car(t,70,0,11,101),f=car(t,70+gap+4.7,1,11,105);f.acc=acc;
  t._rebuildHash(null);
  probeCases.push({name,gap,acc,allow:t._lcSafe(a,1),mirror:{...a._laneMirror}});
}
console.log(JSON.stringify({results,probeCases}));
if(arg('out'))writeFileSync(arg('out'),JSON.stringify({results,probeCases,traces}));
if(!arg('src')){
  assert(results.every(x=>x.bothCommitted===0&&x.maxOverlap===0&&x.loserStays));
  assert(results.every(x=>x.first===(x.earlier===0?101:103)));
  assert.deepEqual(probeCases.map(x=>x.allow),[true,false,true]);
}
