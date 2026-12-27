import assert from 'node:assert/strict';
import {CityFlow} from '../src/flow_system.js';
const st=['bus:0','bus:1','metro:0','metro:1'].map((id,i)=>({id,mode:id.split(':')[0],name:id,x:i*60,z:i*55}));
const b={id:'bus:0:1',mode:'bus',line:0,dir:1,name:'102路',stops:['bus:0','bus:1'],arrivals:[0,30],travelSec:[30],departures:[],seats:1,capacity:2};
const m={id:'metro:10:1:local',mode:'metro',line:10,dir:1,name:'10号线',stops:['metro:0','metro:1'],arrivals:[0,45],travelSec:[45],departures:[],seats:3,capacity:8};
function fixture(){const net={stops:st,services:[b,m],serviceById:new Map([b,m].map(v=>[v.id,v])),plan(from,to,p,ctx){if(ctx.avoidService===b.id)return null;
 return [b,m].filter(s=>!from.startsWith('metro')||s===m).filter(s=>!to.startsWith('bus')||s===b).map(s=>({from:s.stops[0],to:s.stops[1],boardIndex:0,alightIndex:1,service:s.id,walkSec:s===m?15:0}));}};
 return new CityFlow({}, {net,demand:{step(){}},sync:true});}
function check(f){const l=f.live;assert.equal(l.generated,l.planning+l.walking+l.waiting+l.bus+l.metro+l.completed+l.abandoned);const s=f.snapshot();assert.equal(s.waiting,s.stops.reduce((x,y)=>x+y.waiting,0));assert.equal(s.boardings,s.hours.reduce((x,y)=>x+y.boardings,0));assert.equal(s.onboardMetro+s.onboardBus,s.vehicles.reduce((x,y)=>x+y.onboard,0));}
const f=fixture();f.advanceTo(0);f.add({from:'bus:0',to:'metro:1',count:4,purpose:'work',profile:{maxWaitSec:100,maxWalkM:800},departSec:0});f.advanceTo(1);check(f);assert.equal(f.waiting('bus:0',b.id),4);
const call=(ff,svc,vehicle,ix,ev,extra)=>ff.stopCall({service:svc.id,vehicle,stop:svc.stops[ix],stopIndex:ix,eventId:ev,capacity:svc.capacity,seats:svc.seats,now:ff.now,...extra});
let v=call(f,b,'bus1',0,'open');assert.deepEqual([v.boarded,v.seated,v.standing,v.denied,f.waiting('bus:0')],[2,1,1,2,2]);assert(v.dwell>5);assert(call(f,b,'bus1',0,'open').duplicate);assert.equal(f.snapshot().boardings,2);check(f);
f.releaseVehicle({vehicle:'bus1',now:1});assert.equal(f.claimVehicle({vehicle:'bus1',service:b.id,now:2}).onboard,2);f.advanceTo(31);assert.equal(call(f,b,'bus1',1,'last',{terminal:true}).alighted,2);
f.advanceTo(40);assert.equal(f.waiting('metro:0'),0);f.advanceTo(46);assert.equal(f.waiting('metro:0'),2);
f.advanceTo(60);assert.equal(call(f,m,'train1',0,'r1').boarded,2);f.advanceTo(99);assert.equal(call(f,m,'train1',1,'r2',{terminal:true}).alighted,2);f.advanceTo(100);
check(f);assert.equal(f.live.completed,2);assert.equal(f.live.abandoned,2);assert.equal(f.snapshot().transfers['bus→metro'],2);assert.equal(f.snapshot().denied,2);
const f2=fixture();f2.advanceTo(86399);f2.advanceTo(1);assert.equal(f2.now,86401);
console.log('PASS: capacity/standing seats, retained denied riders, duplicate door events, dwell, release/reclaim, timed cross-mode transfer, expiry, conserved population & counters, midnight.');
// A deliberately stalled route worker must not move riders into the simulation
// after the hypothetical service they were meant to catch has already passed.
{
 const sync=fixture(),net=sync.net;
 const fake={messages:[],postMessage(m){this.messages.push(m)},terminate(){}};
 const {installFlowWorker}=await import('../src/flow_system.js');
 globalThis.Worker=class {};installFlowWorker(()=>fake);
 let emitted=false;const g={from:'bus:0',to:'bus:1',count:3,departSec:15,profile:{maxWaitSec:1800,maxWalkM:800}};
 const f=new CityFlow({}, {net,demand:{step(a,b,emit){if(a<=15&&b>15&&!emitted){emitted=true;emit(g);}}}});
 f.advanceTo(0);f.advanceTo(600);while(!fake.messages.length)f.pump(20);
 assert(f.now<60,'logical clock passed unresolved group');assert.equal(f.live.planning,3);assert.equal(f.live.bus,0);
 const {pickFlowPath}=await import('../src/flow_choice.js');
 for(const m of fake.messages)fake.onmessage({data:{results:m.jobs.map(([id,job,avoid])=>[id,pickFlowPath(net,job,m.now,m.crowding,avoid)])}});
 for(let i=0;i<100&&f.now<600;i++)f.pump(20);
 assert.equal(f.now,600);assert.equal(f.live.waiting,3);assert.equal(f.planPerf.lateRoutes,0);assert.equal(f.pending.size,0);check(f);
 delete globalThis.Worker;
 console.log('PASS: 600-second fast forward with intentionally stalled worker; queued riders arrived at simulation epoch, no late routes or lost riders.');
}
