import assert from 'node:assert/strict';
import {Traffic} from '../src/traffic.js';
import {BusPassengerState} from '../src/explore/state_bus.js';

const t=Object.create(Traffic.prototype); t.settings={maxDwell:4};
t._releaseCall=()=>{}; t._busRearClear=()=>true;
const player={};
let opens=0, departs=0, returns=0;
const P={player,busTerminalAlight(){},busDoors(b,open){ if(open)opens++; },busDwellDone(){return true;},busDepart(){departs++;}};
const ctx={passengers:P};
const fresh=()=>({state:'dwell',stopIdx:2,curStop:9,dwell:0,doorT:0,v:0,acc:0,
  geo:{loop:false,stopAt:[{},{},{}]},opsPhase:'service',ride:true,passengers:[]});
let b=fresh();
b.passengers.push({player:true}); player.bus=b; t._paxSys=P;
const run=(n,fn=t._updateBus)=>{for(let i=0;i<n*10;i++)fn.call(t,b,.1,ctx);};
run(22);
assert.equal(b.state,'dwell','leave time after the doors are fully open');
assert.equal(b.doorT,1);
player.alighting={bus:b};
run(8);
assert.equal(b.doorT,1,'no closure during exit animation, even after max dwell');
delete player.alighting;
run(2.1);
assert.equal(departs,1);
assert.equal(b.state,'layover','logical end begins at the stop, not after driving to end of polyline');
assert.equal(player.bus,b,'a rider still aboard keeps the same vehicle');
t._opsBeginReturn=()=>{returns++;};
b.opsTrip={plan:{},depot:{}}; run(5,t._opsAdvance);
assert(returns>0,'occupied bus is allowed to drive into depot');
b.opsPhase='yard-in'; b.state='drive'; b.v=2; b.doorT=0;
const G={player:{},passengers:{reservePlayerAlight(){return true;}}};
const ride=new BusPassengerState(G); ride.bus=b; ride.phase='ride';
assert.equal(ride._startAlight(true),false,'cannot eject while entering depot');
t._opsOpenDrop(b,ctx);
assert.equal(b.v,0);
assert.equal(ride._doorsOpen(),false);
run(2,t._opsAdvance);
assert.equal(b.opsPhase,'yard-dropoff');
assert(ride._doorsOpen(),'yard handoff has an actual open door');
assert.equal(b._opsDone,undefined,'never despawn with player on board');
player.bus=null; run(2,t._opsAdvance);
assert.equal(b._opsDone,true);
assert.equal(b.doorT,0);
b=fresh();
run(6);
assert.equal(b.state,'layover','an empty end-of-line vehicle does not wait for 22 seconds');
assert(opens>=3);
console.log('Terminal dwell, rider animation hold, no moving exit and safe yard handoff passed.');

// When an earlier duty still physically owns the bus, its next service
// cannot appear with a different bus or begin partway along the street.
const l=Object.create(Traffic.prototype);
l.settings={busRadius:500}; l._opsFinished=new Map();
const v={fleetId:'123456'}, d={id:'test',x:0,z:0};
l._ops={now:124,scale:1}; l._opsLive=new Map([[v.fleetId,{opsTrip:{key:'previous'}}]]);
const trip={vehicle:v,depot:d,plan:{},key:'test-next',walkStart:100,walkTime:20,
  rollout:120,ready:160,departure:180,serviceEnd:780,parked:900};
assert.equal(l._opsSuitVirtual(trip,{x:0,z:0},false),null);
assert(l._opsLate.has(trip.key));
l._opsLive.clear();
l._opsActualParked=new Map([[v.fleetId,{t:140,depotId:d.id}]]);
l._ops.now=140;
assert.equal(l._opsSuitVirtual(trip,{x:0,z:0},false),null,'driver still needs to reach the bus');
assert.equal(l._opsActualParked.get(v.fleetId).trip.rollout,160,'new rollout includes the walk');
assert.equal(l._opsActualParked.get(v.fleetId).trip.plannedDeparture,180,'public schedule preserved');
