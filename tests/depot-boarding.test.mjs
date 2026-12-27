import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {PassengerSystem} from '../src/passengers.js';
import {atDepotPlatform,boardingYardProgress,depotTripLabel} from '../src/depot_boarding.js';
import {predictStopArrivals} from '../src/arrival_board.js';
import {depotAccess,accessBodiesOverlap} from '../src/bus_depot_access.js';
import {yardPathLength,yardPathPose} from '../src/bus_depot_ops.js';
import {SignalSystem} from '../src/signals.js';
// Real layout, paths, vehicle and in-service schedule. No rendering here.
const city=buildCity(), settings={timeMode:'fixed',timeScale:4,maxCars:0,maxBikes:0,maxPeds:0,passengerRate:1};
const traffic=new Traffic(null,city,new SignalSystem(city),settings);
const pax=new PassengerSystem(null,city,settings);
const ready=city.busDepots.filter(d=>d.boarding);
assert(ready.length>=5&&ready.every(d=>!d.parentId));
for(const d of ready) for(const len of [8,12]){
 const bay=d.bays[d.guestBayIndex], pts=[bay,...bay.exit], length=yardPathLength(pts);
 const bus={len,wid:2.55}, access=depotAccess(city,d,bus,pts,length,false);
 const at=boardingYardProgress(d,{points:pts,access,returning:false},len);
 assert.ok(at!=null,'no curb for '+d.name+' '+len);
 assert.equal(boardingYardProgress(d,{points:pts,access,returning:false},18),null);
 assert.equal(boardingYardProgress(d,{points:pts,access,returning:true},len),null);
 // Do not intersect an inbound rigid bus at the entrance apron.
 const entry=depotAccess(city,d,bus,bay.ingress,yardPathLength(bay.ingress),true);
 for(let s=0;s<=entry.apron;s+=.5){
   const p=yardPathPose(bay.ingress,s);p.len=len;p.wid=2.55;
   p.h=traffic._entryHeading(d.gate,entry,p,len,2.55,p.h);
   assert.ok(!accessBodiesOverlap(d.boarding,len,2.55,p),'overlapping entrance apron '+d.name);
 }
}

const d=ready.find(d=>d.id==='west'), o=traffic._ops;
assert(d && atDepotPlatform(d.boarding,d.boarding.wait));
let trip;
for(const plan of o.plans) {
 if(!plan.sites?.includes(d) || plan.line.name!=='1路') continue;
 for(let i=0;i<plan.table.length;i++) {
   const tr=o.trip(plan,0,i);
   if(tr?.depot===d && !tr.hasPrior && o.bayFor(tr)>=0 && traffic._opsRoad(d.gate,traffic._opsStart(plan))){
     trip=tr; break;
   }
 }
 if(trip)break;
}
assert(trip);
const b=traffic._addBus(trip.plan.line,trip.plan.rev,0,0,trip.vehicle.typeKey,'auto',trip.driverStyle,trip.vehicle);
const bay=d.bays[o.bayFor(trip)];
assert(traffic._opsYard(b,trip,bay)); assert(b._yard.boardS>0);
const s=b._yard.boardS, berth=yardPathPose(b._yard.points,s);
assert(Math.hypot(berth.x-d.boarding.x,berth.z-d.boarding.z)<.01);
assert.ok(!atDepotPlatform(d.boarding,berth,true));
const events=[];
const ctx={depotBoarding:true,passengers:pax,player:{...d.boarding.wait},grip:1,weather:"clear",timeOfDay:8};
o.clock.value=trip.rollout; traffic._paxSys=pax;
traffic._busClock=trip.rollout;
const initialId=b.fleetId;
let boarded, road=false, service=false, doorsClosed=true, boardSecs=0, boardDelay=0;
for(let i=0;i<9000;i++){
  const dt=.05;
  traffic.time+=dt; o.clock.value+=dt*o.scale; traffic.signals.update(dt); traffic.roadControl.advance(dt);
  traffic._opsAdvance(b,dt,ctx);
  pax.update(dt,{player:ctx.player,buses:[b],timeOfDay:8,onEvent:e=>events.push(e)});
  if (b.depotBoarding) {
    boardSecs+=dt;
    assert.equal(b.inService,false);
    assert.equal(b.v,0); assert.equal(b.curStop,null);
    if(!b.depotBoarding.closing) assert.equal(traffic._busDisplay(b).origin,'场站上车');
    if(b.doorT>=1 && !boarded && !b.depotBoarding.closing) {
      assert(pax.reservePlayerBoard(b));
      assert(pax.playerBoard(b));
      boarded={bus:pax.player.bus,id:b.fleetId,person:pax.player.pax};
    }
  } else if(b.opsPhase==='deadhead-out') {
    road=true; assert.equal(b.inService,false); doorsClosed&&=b.doorT===0;
    assert.equal(traffic._busDisplay(b).destination,depotTripLabel(trip));
    assert.equal(traffic._busDisplay(b).origin,'非运营');
    const eta=predictStopArrivals(city,[b]);
    assert.equal(eta.size,0);
  } else if(b.opsPhase==='service') {
    assert(boarded&&road&&pax.player.bus===b&&b.passengers.includes(boarded.person));
    assert.equal(b.fleetId,initialId); assert.notEqual(traffic._busDisplay(b).origin,'非运营');
    assert.equal(b.curStop,trip.plan.start.id);
    service=true;break;
  }
}
console.log(JSON.stringify({service,doorsClosed,boardSecs,road,state:b.state,phase:b.opsPhase, s:b.s,total:b.geo.length,v:b.v, yard:b._yard?.s,boardS:b._yard?.boardS, boardDone:b._yard?.boardDone, heading:b.h,targetH:d.boarding.h, boarded:!!boarded}));
assert(service && doorsClosed && boardSecs>5 && boardSecs<25);
assert.equal(events.filter(e=>e.type==='board'&&e.player).length,1);
const npc=events.filter(e=>e.type==='board'&&!e.player).length; assert(npc>0);
console.log(JSON.stringify({servedDepots:ready.map(d=>d.name), line:b.line.name,trip:depotTripLabel(trip), boardSecs:+boardSecs.toFixed(2),npc, sameBus:initialId}));
