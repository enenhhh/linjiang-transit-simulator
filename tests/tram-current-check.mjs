import assert from 'node:assert/strict';
import {OVERSPEED,advance,createTrain,stops,profile,command,SPEC} from '../src/tram/ops.js';
import {BUS_RIDE_DYNAMICS as bus} from '../src/bus_ride_dynamics.js';
assert.deepEqual(OVERSPEED,{grace:.8,trip:5,instant:10});
assert.equal(SPEC.accel,1.30);
assert.equal(SPEC.brake,1.50);
assert(SPEC.accel>1.08&&SPEC.accel<Math.min(...Object.values(bus).map(b=>b.accel)));
assert(SPEC.brake>1&&SPEC.brake<6);
for(const dt of [.02,.05,.1])for(const dir of [1,-1]){
 const t=createTrain(dir===1?0:18,dir),lim={};let top=0,br=0,diff=0;
 while(t.clock<4000&&t.visits.length<19){
  const last=t.v;advance(t,dt);
  assert(!t.door||!t.v);lim[t.limit]=Math.max(lim[t.limit]||0,t.v*3.6);
  top=Math.max(top,(t.v-last)/dt);br=Math.max(br,(last-t.v)/dt);
  diff=Math.max(diff,t.v*3.6-profile(t.s,t.dir).limit);
 }
 console.log(dt,dir,t.visits.length,Math.round(t.clock),lim,top,br,diff);
 assert.equal(t.visits.length,19);assert(diff<=.05&&lim[50]>49.9&&Math.max(...Object.keys(lim).map(Number))===50);assert(top<=SPEC.accel+.001&&br<=SPEC.brake+.001);
 assert.deepEqual(t.visits,stops.map((s,i)=>dir>0?i:18-i))
}
// Manual mode does not enforce an automatic speed cap. Reproduce a
// sustained full-power departure and confirm the driver protection trips.
for(const dir of [1,-1]){
 const t=createTrain(dir===1?0:18,dir,false);
 for(let i=0;i<75;i++)advance(t,.05);
 assert(command(t,'door'));
 for(let i=0;i<1200&&!t.trip;i++){
   t.lever=1;advance(t,.05);
   if(!t.trip)assert(t.v*3.6<t.limit+OVERSPEED.instant+1e-5);
 }
 assert(t.trip&&t.panic);
 console.log('manual trip',dir,t.clock,t.v*3.6,t.limit,t.permit);
 for(let i=0;i<400;i++)advance(t,.05);
 assert.equal(t.v,0);
}
