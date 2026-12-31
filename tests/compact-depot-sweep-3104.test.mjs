import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCitySteps,buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import * as V from '../src/vehicles.js';
import {vehiclePoint} from '../src/road_vehicle.js';
let city;
if(process.env.PLAN){const plan=JSON.parse(readFileSync(process.env.PLAN,'utf8'));let q,it=buildCitySteps(20261029,false,{plan});do{q=it.next()}while(!q.done);city=q.value;}else city=buildCity(20261029);
const key='city_electric_6m',type=V.BUS_TYPES[key];assert(type);const F=V;
const t=new Traffic(null,city,null,{maxCars:0,maxBuses:0,maxBikes:0,maxPeds:0,passengerRate:0},F);
const visited=new Set(),stats=[];
for(const slot of t._ops.compactSlots.filter(s=>s.v)){
 const {v,p,last}=slot;
 for(const [role,a,b] of [['out',v.depot.gate,t._opsStart(p)],['in',last.line.loop?last.start:last.end,v.depot.gate],
  ...(slot.link?[['turnaround',p.end,t._opsStart(last)]]:[])]){
  const id=[slot.p.line.name,role,a.edge,a.dirSign,b.edge,b.dirSign].join('/');
  if(visited.has(id))continue;visited.add(id);
  const geo=t._opsRoad(a,b);assert(geo&&Number.isFinite(geo.length));
  const bus=t._addBus(p.line,p.rev,0,0,key);const old=t._addBus(p.line,p.rev,0,0,'b8');bus.geo=old.geo=geo;
  let newOff=0,oldOff=0,turns=0,peak=0,samples=0;
  const sample=(q,s)=>{
   q.s=s;q.pi=0;t._placeBus(q);
   let n=0;for(const x of [-q.wid/2,q.wid/2])for(const z of [-q.len/2,q.len/2]){
    const pt=vehiclePoint(q,x,0,z),r=city.nearestLane(pt.x,pt.z,pt.y);
    if(!r?.onRoad&&r?.inJunction==null)n++;
   }
   return {n,h:q.h,rear:vehiclePoint(q,0,0,-q._rearArm)};
  };
  for(const L of geo.lines.filter(x=>['left','right','uturn'].includes(x.tt))){
   turns++;let prev;
   for(let s=Math.max(0,L.s-15);s<=Math.min(geo.length,L.s+30);s+=1){
    const x=sample(bus,s),y=sample(old,s);newOff+=x.n;oldOff+=y.n;samples++;
    if(prev){const d=Math.hypot(x.rear.x-prev.rear.x,x.rear.z-prev.rear.z);
     const h=Math.atan2(Math.sin(x.h-prev.h),Math.cos(x.h-prev.h));
     if(d>.1)peak=Math.max(peak,Math.atan(type.wheelbase*Math.abs(h)/d)*180/Math.PI);
    }prev=x;
   }
  }
  stats.push({id,length:geo.length,turns,samples,newOff,oldOff,worst:peak});
  t._removeBus(bus);t._removeBus(old);
 }
}
console.log(JSON.stringify(stats,null,2));
assert(stats.length>=4);
