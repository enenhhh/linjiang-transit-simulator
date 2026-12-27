import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { depotPoint } from '../src/bus_depot_layout.js';
import { accessBodiesOverlap, drivewayIsBlocked } from '../src/bus_depot_access.js';

const city=buildCity(), options={driverSeed:160635, maxCars:0,maxBikes:0,maxPeds:0,maxBuses:0,timeScale:1,passengerRate:0};
const traffic=new Traffic(null,city,null,options);
const depot=city.busDepots.find(d=>d.id==='west');
const gate=depot.gate, geo={...gate, h:gate.h};
const e=city.edges[gate.edge];
const plan=traffic._ops.plans.find(p=>p.depot===depot && p.start.edge!==gate.edge);
assert(depot && plan);
const fake=(n)=>({plan,depot,departure:40000, key:'test-'+n, index:0});
const add=(name,bay,ret=false)=> {
  const b=traffic._addBus(plan.line,plan.rev,0,0,'b18');
  const trip=fake(name);
  assert(traffic._opsYard(b,trip,bay,ret));
  return b;
};
const out=add('out',depot.bays[0]), y=out._yard;
const edgeAt=(x,z)=>depotPoint(geo,x,z);
const actor=(x,z,len=4.7,wid=1.82,speed=14,kind='car',h=gate.h)=>({...edgeAt(x,z),len,wid,speed,h,kind,ref:{}});
assert(drivewayIsBlocked(out,y,gate,[actor(0,-55)]),'moving upstream traffic outside the old radius has priority');
assert(!drivewayIsBlocked(out,y,gate,[actor(e.laneWidth,-32)]),'other lanes do not claim the curb lane');
assert(!drivewayIsBlocked(out,y,gate,[actor(0,-36,4.7,1.82,0)]),'stopped upstream traffic does not claim the driveway forever');
assert(drivewayIsBlocked(out,y,gate,[actor(0,12,12,2.52,0)]),'downstream queue lacks room for whole bus');
assert(!drivewayIsBlocked(out,y,gate,[{...actor(0,-35),y:8}]),'different elevation ignored');
assert(drivewayIsBlocked(out,y,gate,[actor(-e.laneWidth/2-e.bikeW*.5,-16,1.85,.7,6,'bike')]),'cycle lane gets its own gap');
assert(drivewayIsBlocked(out,y,gate,[actor(-6,-6,.5,.5,1.2,'ped')]),'pedestrian in the driveway prevents merge');

const pl={...edgeAt(-23,39),h:gate.h, noHash:true,ped:true};
const dt=.05;
let steps=0;
const frame=()=>traffic.update(dt,{timeOfDay:10,player:pl});
const until=(condition,timeout=65)=> {
  for(let n=0;n<timeout/dt;n++){if(condition())return true;steps++;frame();}
  return !!condition();
};
// Release one bus naturally up to the yield line. Keep enough approaching
// vehicles to close the window, then let the last one go past it.
let car=actor(0,-46);
traffic.extraObstacles=[car];
assert(until(()=>out._yard?.s>=y.access.stop-.07),'reached give-way line');
assert(out._yard && !out._yard.committed);
const waitingAt=out._yard.s;
for(let i=0;i<100;i++) frame();
assert(out._yard && !out._yard.committed && Math.abs(out._yard.s-waitingAt)<.08,'wait without creeping into the lane');
const claim=traffic._claim({ ...out,kind:'bus',ref:out,speed:0 });
assert(claim.every((n,i)=>i%3!==2 || n<=0),'yielding bus does not advertise a phantom public-road route');
// Two outbound buses and one inbound at the same time. The inbound bus
// enters its own apron and the lead outbound uses the first clear gap,
// followed by the other queued outbound after the inbound gets the spine.
const second=add('out2',depot.bays[1]);
const ret=add('in',depot.bays[30],true);
let frontClear=false, noOverlap=true, passedWhileOccupied=false;
let apertureMax=0;
for(let i=0;i<3600;i++){
  const along=-46+car.speed*i*dt;
  if (along>70) traffic.extraObstacles=[];
  else Object.assign(car,edgeAt(0,along));
  frame();steps++;
  if (out._yard?.committed && along < out.len/2) passedWhileOccupied=true;
  if(out._yard || second._yard) {
    for(const [a,b] of [[out,ret],[out,second],[second,ret]]) {
      if(a._opsDone || b._opsDone) continue;
      if(accessBodiesOverlap(a,a.len,a.wid,b, -.08)) noOverlap=false;
    }
  }
  if(ret._yard?.s && !ret._yard.owns) apertureMax=Math.max(apertureMax,ret._yard.s);
  if (!out._yard) frontClear=true;
  if(!out._yard&&!second._yard&&ret._opsDone)break;
}
assert(!passedWhileOccupied, 'gate did not cut off the approaching straight vehicle');
assert(frontClear && !second._yard && ret._opsDone, JSON.stringify({out:out._yard?.s,in:ret._yard?.s,second:second._yard?.s,apertureMax}));
assert(noOverlap,'three real simulated vehicles cleared the queue without touching');
console.log('Driveway: straight vehicle passes, then both outbound buses leave and the inbound parks.',{depot:depot.name,apertureMax,steps});

// Dense handoff: one bus holds the yard spine on its way out, one return
// is at the apron, and two more are coming down the frontage road. At the
// old gate-only stop the second return reached the lane attachment and
// everyone waited forever for the next vehicle.
for (const b of [...traffic.buses]) traffic._removeBus(b);
const leaving=add('dense-out',depot.bays[66]);
const apronBus=add('dense-apron',depot.bays[44],true);
const g=traffic._opsRoad({...gate,s:gate.s-67},gate);
assert(g && g.length>62);
const roadReturn=(fleetId,s)=>{
  const vehicle=traffic._ops.roster.find(v=>v.fleetId===fleetId);
  assert(vehicle?.depot===depot);
  const t={...fake(fleetId),vehicle};
  const b=traffic._addBus(plan.line,plan.rev,0,0,vehicle.typeKey,'auto',null,vehicle);
  traffic._opsSnap(b,t,g,s,'deadhead-in');
  return b;
};
const secondReturn=roadReturn('120060',21);
const thirdReturn=roadReturn('120053',2);
assert(until(()=>apronBus._yard?.s>=apronBus._yard.apron-.07,45),'first arrival reaches its independent apron');
assert(!apronBus._yard.owns,'outbound still owns the spine');
assert(until(()=>secondReturn.v<.1 && g.length-secondReturn.s<=28,45),'second arrival queues upstream of the gate');
assert(secondReturn.opsPhase==='deadhead-in' && g.length-secondReturn.s>22,
  'waiting road return must not occupy the pull-out area');
let touches=0;
for (let i=0;i<8500 && !thirdReturn._opsDone;i++) {
  const queue=[leaving,apronBus,secondReturn,thirdReturn].filter(b=>!b._opsDone && !b.dead);
  for(let j=0;j<queue.length;j++) for(let k=j+1;k<queue.length;k++) {
    const a=queue[j],b=queue[k];
    if(accessBodiesOverlap(a,a.len,a.wid,b,-.17)) touches++;
  }
  frame();
}
assert(!leaving._yard && apronBus._opsDone && secondReturn._opsDone && thirdReturn._opsDone,
  'dense gate queue did not clear: '+JSON.stringify([leaving,apronBus,secondReturn,thirdReturn].map(b=>[b.opsPhase,b.s,b._yard?.s,b.v])));
assert.equal(touches,0,'four-bus conflict clears without any body overlap');
console.log('Dense gate: one pull-out and three returns resolve without occupying the merge zone or touching.');
