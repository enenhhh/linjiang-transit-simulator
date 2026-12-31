import assert from 'node:assert/strict';
import {BusPhysics} from '../src/physics.js';
import {BUS_TYPES} from '../src/vehicles.js';
import {EnergyPack} from '../src/energy.js';
import {localDoors} from '../src/door_geometry.js';
import {turnInnerRadius} from '../src/bus_fit.js';
const t=BUS_TYPES.city_electric_6m;assert(t);
const rearRadius=t.wheelbase/Math.tan(t.maxSteer),env={rearRadius,frontRadius:Math.hypot(rearRadius,t.wheelbase),
 innerRadius:rearRadius-t.width/2,outerRadius:Math.hypot(rearRadius+t.width/2,t.length-t.rearOverhang)};
assert.equal(t.maxPassengers+1,t.ratedOccupants);
assert.ok(Math.abs(env.frontRadius-t.turnRadius)<1e-8);
assert.ok(Math.abs(env.innerRadius-turnInnerRadius(t))<1e-8);
assert.deepEqual(localDoors(t),t.doorAt);
const p=new BusPhysics(t);
assert.ok(Math.abs(p.cgToRear-(t.wheelbase+t.frontOverhang-t.length*.5))<1e-9);
assert.deepEqual([p.getOBB().len,p.getOBB().wid,p.getOBB().height],[5.98,2.08,2.89]);
const dt=1/60, results=[];
for(const load of [0,18*65]){
 p.reset(0,0,0);let maxA=0;let to50=null;
 const E=new EnergyPack(t,8);
 for(let i=0;i<75/dt;i++){
   p.step(dt,{throttle:1,gear:'D'},{loadMass:load});
   E.step(dt,p.energyKWh,{weather:'clear',timeOfDay:8});
   maxA=Math.max(maxA,p.accel);
   if(to50==null&&p.speed>=50/3.6)to50=(i+1)*dt;
 }
 const topSpeed=p.speed*3.6;assert.ok(topSpeed>67&&topSpeed<69.1);
 assert.ok(to50!=null&&maxA<2.2);
 p.reset(0,0,0);p.speed=50/3.6;let n=0,maxB=0;
 for(;n<600&&p.speed>.001;n++){const speedBefore=p.speed;p.step(dt,{brake:1,gear:'D'},{loadMass:load});if(speedBefore>.3)maxB=Math.max(maxB,-p.accel);}
 assert.ok(p.speed<.001&&p.z>10&&p.z<36&&maxB<=7);
 results.push({load,topSpeed,to50,maxA,stop50:{seconds:n*dt,metres:p.z,maxB},soc:E.soc});
}
p.reset(0,0,0);p.speed=1.2;
for(let i=0;i<180;i++){p.speed=1.2;p.step(dt,{steer:1,gear:'N'},{})}
const r=Math.abs(p.speed/p.yawRate);
assert.ok(Math.abs(r-env.rearRadius)<.25,"Measured low-speed rear-axis curvature");
let b8=new BusPhysics(BUS_TYPES.b8);
assert.equal(b8.cgToRear,3.9*.45);
assert.equal(b8.cgToFront,3.9*.55);
console.log(JSON.stringify({registered:!!BUS_TYPES.city_electric_6m,dimensions:p.getOBB(),env,measuredRearRadius:r,results},null,2));
