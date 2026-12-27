// Real road geometry and Traffic.update at its own 0.1 s timestep.
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { upcomingBusSlot } from '../src/arrival_board.js';

const city=buildCity(), t=new Traffic(null,city,null,{maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,timeScale:4});
t._ops.plans=[];
const line=city.lines.find(l=>l.name==='1路');
function terminal(b){
  const at=b.geo.stopAt;
  b.stopIdx=at.length;
  b.s=at.at(-1).s-5.1;
  b.state='layover'; b.dwell=24.95;
  t._placeBus(b);
  return b;
}
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
let b=terminal(t._addBus(line,false,0)), last={...b}, maxStep=0, maxYaw=0, unpublished=false, cumulative=0;
const update=(b,passengers)=>t.update(.1,{player:{x:b.x+30,z:b.z+38,h:b.h,ped:true,noHash:true},timeOfDay:12,passengers});
for(let k=0;k<15000;k++){
  update(b);
  assert(t.buses.includes(b) && !b.dead,'object identity changed');
  const step=gap(b,last), yaw=Math.abs(Math.atan2(Math.sin(b.h-last.h),Math.cos(b.h-last.h)));
  maxStep=Math.max(maxStep,step); maxYaw=Math.max(maxYaw,yaw);
  cumulative+=step;
  assert(step<2.3 && yaw<.33,`step ${k}: ${step}, ${yaw}, ${b.s} ${b.geo.length}`);
  if(b.inService===false) {
    unpublished=true;
    assert.equal(t._busDisplay(b).off,true);
    assert.equal(upcomingBusSlot(b),null);
  }
  if (b.rev && b.state==='dwell') break;
  last={x:b.x,z:b.z,h:b.h};
}
assert(unpublished && b.rev && b.state==='dwell' && cumulative>40,'must drive a real path before reversing public direction');
assert.equal(b.curStop,line.stopsBack[0]);
console.log('same bus drove station-to-station', {maxStep,maxYaw,cumulative});
t._removeBus(b);
b=terminal(t.addRideBus(line.id));
const pax={player:{bus:b},busTerminalAlight(){},busDoors(){}};
last={...b}; update(b,pax);
assert(gap(last,b)<.001);
assert(b._rideYardReturn && b.opsTrip.depot && b.opsPhase==='deadhead-in' && b.inService===false);
const len=b.geo.length;
let didYard=false;
for(let k=0;k<18000;k++){
  last={x:b.x,z:b.z,h:b.h};
  update(b,pax);
  const step=gap(b,last);
  assert(step<2.35,'driving jumped '+step+' at '+b.opsPhase);
  didYard ||= b.opsPhase==='yard-in';
  if(b.opsPhase==='yard-dropoff') break;
}
assert(didYard && b.opsPhase==='yard-dropoff','same test bus physically arrived at depot, ' + b.opsPhase);
assert.equal(b.v,0);
console.log('rider kept through physical deadhead and yard, stopped for dropoff', {len,depot:b.opsTrip.depot.name});
// Scheduled rings close door service at the physical first stop, not at a
// geometry seam; overshooting a few centimetres does not skip the doors.
t._removeBus(b);
let loops=0;
for(const name of ['10路','社区3路']){
  const line=city.lines.find(l=>l.name===name&&l.loop);
  if (!line) continue;
  const plan=t._ops.byKey.get(line.id*2), trip=t._ops.trip(plan,0,0);
  const g=t._opsGeometry(plan), slot=g.stopAt.at(-1);
  assert.equal(slot.stopId,plan.start.id);
  b=t._addBus(line,false,0);
  t._opsSnap(b,trip,g,Math.max(slot.s-0.2,g.length-.003),'service');
  b.stopIdx=g.stopAt.length-1; b.v=.09; b.acc=0;
  for(let k=0;k<100&&b.state==='drive';k++)update(b);
  assert.equal(b.curStop,slot.stopId,name+' last platform must open before circulation');
  assert.equal(b.state,'dwell');
  t._removeBus(b); loops++;
}
assert(loops>=1,'must exercise an actual ring route');
console.log('ring route non-loop end-of-duty platform processed normally',loops);
