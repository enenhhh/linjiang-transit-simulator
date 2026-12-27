/** node tests/ride-return.test.mjs
 * No renderer. Check the same route selection, activation and physical
 * vehicle lifetime used by the menu ride and the timed garage fleet.
 */
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { CIRCULATION,FLEET_CRUISE } from '../src/bus_depot_ops.js';
import { depotPoint } from '../src/bus_depot_layout.js';
import { chooseRideReturn, rideBerth, roadSeconds, yardSeconds } from '../src/ride_return.js';

const city=buildCity(), settings={timeMode:'fixed',driverSeed:365102,timeScale:1,maxBuses:0,maxPeds:0,maxCars:0,maxBikes:0};
const t=new Traffic(null,city,null,settings), o=t._ops;
const d=o.depots.find(q=>q.id==='west'), g=d.gate, observer={...depotPoint(g,-100,30),h:g.h,ped:true,noHash:true};
assert(d && d.bays.length>20);
const rider={len:12,maxSpeed:19.3,wid:2.55,x:g.x,z:g.z};
const guest=rideBerth(t,rider,d);
assert(guest && guest.index>=0);
assert.equal(guest.index,d.guestBayIndex);
assert([...o.outdoor.get(d.id).values()].every(r=>r.bayIndex!==guest.index));
// A second trial cannot use an occupied berth, nor borrow an apparently
// free parking space reserved by somebody else's timed departure.
const reserved={...rider,opsTrip:{depot:d,guestBay:guest}};
t.buses.push(reserved);
const second=rideBerth(t,rider,d);
assert.notEqual(second,guest);
if (second) assert([...o.outdoor.get(d.id).values()].every(r=>r.bayIndex!==second.index));
t.buses.pop();
for(const depot of o.depots) {
  const long=rideBerth(t,{len:18},depot);
  if(long?.index>=0) {
    assert(long.col+(depot.extraCols||0)>=3);
    assert(long.row<4+(depot.extraRows||0));
  }
}
const p=o.plans.find(p=>p.line.name==='2路'&&!p.rev);
for (const q of o.plans.filter(p=>p.line.name==='2路')) {
  const from=q.end;
  const ride={...rider,x:from.x,z:from.z};
  const choice=chooseRideReturn(t,ride,from);
  assert(choice && choice.bay?.index>=0 && choice.road.length>0);
  assert(choice.total>roadSeconds(city,choice.road,ride));
  assert(choice.road.length<1600,'2路 should not still return to a remote depot');
  console.log('2路',q.rev?'R':'F',choice.depot.name,Math.round(choice.road.length),'m',choice.bay.index);
}
assert(p && yardSeconds(50)>yardSeconds(40));
let tr;
for(const plan of o.plans) {
  if (!plan.sites?.includes(d) && plan.depot!==d) continue;
  for(let i=0;i<plan.table.length;i++) {
    const test=o.trip(plan,0,i);
    if(test.depot===d && !test.hasPrior && o.bayFor(test)>=0) {tr=test; break;}
  }
  if(tr)break;
}
assert(tr && tr.depot===d);
const trip={...tr,key:'physical-activation',next:null};
const road=t._opsProjection(tr.plan.line.loop?tr.plan.start:tr.plan.end,g);
assert(road);
const close=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)<.001&&Math.abs(Math.sin(a.h-b.h))<.001;
for (const returning of [true,false]) {
  o.clock.value=returning?trip.serviceEnd+((trip.back??road.length/FLEET_CRUISE)+10)*CIRCULATION:trip.rollout+o.scale*8;
  const c=t._opsSuitVirtual(trip,observer,true);
  assert.equal(c?.mode,returning?'yard-in':'yard');
  const v=t._addBus(trip.plan.line,trip.plan.rev,0,0,trip.vehicle.typeKey,'auto',trip.driverStyle,trip.vehicle);
  assert(t._opsYard(v,trip,c.bay,returning,c.s));
  assert(close(c.point,v),'activated bus did not appear at the collision-tested pose');
  t._removeBus(v);
}
console.log('Projected yard activation agrees with both physical poses.');

// Two candidates in the same update cannot occupy the very same apron.
// Disable unrelated scheduled jobs, leaving both actual candidate checks.
const secondV=[...o.outdoor.get(d.id).values()].find(r=>r.vehicle!==trip.vehicle).vehicle;
const twin={...trip,key:'second-at-apron',vehicle:secondV};
o.plans=[];
o.clock.value=trip.serviceEnd+((trip.back??road.length/FLEET_CRUISE)+10)*CIRCULATION;
trip.parked=twin.parked=o.now+500;
t._opsExtras=new Map([[trip.key,trip],[twin.key,twin]]);
settings.maxBuses=8;
t._dispT=0; t._dispInit=false;
t._opsDispatch(0,observer,12);
assert.equal(t.buses.filter(b=>b._yard?.returning).length,1,'only one real apron position is free');
for(const b of t.buses.slice())t._removeBus(b);
t._opsExtras.clear();settings.maxBuses=0;

// A guest is still physical and booked while the newly alighted passenger
// stands beside it. Release the bus and its exact identity only off-screen.
const v=t._addBus(trip.plan.line,trip.plan.rev,0,0,trip.vehicle.typeKey,'auto',trip.driverStyle,trip.vehicle);
v.ride=true;v._rideYardReturn=true;v._yardParkedBay=guest;v.opsTrip={...trip,guestBay:guest};
Object.assign(v,{x:guest.x,z:guest.z,h:guest.h,v:0,doorT:1,opsPhase:'yard-dropoff'});
t._opsLive.set(v.fleetId,v);
for(let i=0;i<30;i++)t._opsDropTick(v,.1,{});
assert(v._opsDone && !v.driverOnboard && v.opsPhase==='reserve');
for(let i=0;i<90;i++)t._opsDispatch(1,{...guest,ped:true},12);
assert(t.buses.includes(v) && t._opsLive.get(v.fleetId)===v);
t._opsDispatch(1,{...guest,x:guest.x+t.busShowDist()+70,ped:true},12);
assert(!t.buses.includes(v) && !t._opsLive.has(v.fleetId));
console.log('Same-frame occupancy, full parked visibility, and eventual fleet release verified.');
