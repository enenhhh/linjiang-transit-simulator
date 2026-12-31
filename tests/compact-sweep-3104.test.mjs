import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCitySteps,buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
import * as V from '../src/vehicles.js';
import {vehiclePoint} from '../src/road_vehicle.js';
let city;
if(process.env.PLAN){const plan=JSON.parse(readFileSync(process.env.PLAN,'utf8'));let q,it=buildCitySteps(20261029,false,{plan});do{q=it.next()}while(!q.done);city=q.value;}else city=buildCity(20261029);
const key='city_electric_6m';assert(V.BUS_TYPES[key]);const factory=V;
const real=new Traffic(null,city,new SignalSystem(city),{driverSeed:7331,maxCars:0,maxBikes:0,maxPeds:0,maxBuses:0,passengerRate:0},factory);
const angle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const results=[];
for(const line of city.lines.filter(q=>real._ops.compactSlots.some(s=>s.v&&s.p.line===q))){
 for(const rev of [false,true]){
  if(rev&&!line.stopsBack?.length)continue;
  const b=real._addBus(line,rev,0,0,key);
  const base=real._addBus(line,rev,0,0,'b8');
  const spec=factory.BUS_TYPES[key]; 
  assert.equal(b.height,spec.height);assert.equal(b.len,5.98);assert.equal(b.wid,2.08);assert.equal(b.capacity,18);assert.equal(b.doorCount,1);
  assert.equal(b._wheelbase,4.36);
  let worst=0,newOff=0,baseOff=0,samples=0;let worstNode=null,turns=[];
  const sample=(bus,at)=>{
   bus.s=at;bus.pi=0;real._placeBus(bus);
   const pos={x:bus.x,z:bus.z,h:bus.h,y:bus.y},rear=vehiclePoint(pos,0,0,-bus._rearArm);
   let outside=0;
   for(const x of [-bus.wid/2,bus.wid/2])for(const z of [-bus.len/2,bus.len/2]){
    const q=vehiclePoint(pos,x,0,z),near=city.nearestLane(q.x,q.z,q.y);
    if(!near?.onRoad&&near?.inJunction==null)outside++;
   }
   return {...pos,rear,outside};
  };
  for(const l of b.geo.lines.filter(l=>['left','right'].includes(l.tt))){
   const start=Math.max(0,l.s-15),end=Math.min(b.geo.length,l.s+30);let turnMax=0,previous=null,turnOff=0;
   for(let i=start;i<=end;i+=1){
    const now=sample(b,i),old=sample(base,i);
    newOff+=now.outside;baseOff+=old.outside;turnOff+=now.outside;samples++;
    if(previous){const ds=Math.hypot(now.rear.x-previous.rear.x,now.rear.z-previous.rear.z);
     if(ds>.1){const d=Math.abs(angle(now.h,previous.h));const steer=Math.atan(d/ds*spec.wheelbase);
      if(steer>turnMax)turnMax=steer;if(steer>worst){worst=steer;worstNode=l.node;}
     }
    }
    previous=now;
   }
   turns.push({node:l.node,tt:l.tt,maxSteer:turnMax*180/Math.PI,off:turnOff});
  }
  results.push({line:line.name,rev,turns:turns.length,samples,newOff,baseOff,worstRequiredSteer:worst*180/Math.PI,worstNode,limit:spec.maxSteer*180/Math.PI,details:turns});
  assert(newOff<=baseOff+4,'compact route must not worsen the existing body corner road fit');
  real._removeBus(b);real._removeBus(base);
 }
}
assert(results.length);
console.log(JSON.stringify(results,null,2));
