import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
const city=buildCity();
for(const name of ['社区3','社区9']){
 const T=new Traffic(null,city,null,{driverSeed:365102,maxBuses:34,maxCars:0,maxBikes:0,maxPeds:0,timeScale:4,passengerRate:0});
 const o=T._ops,line=city.lines.find(l=>l.name===name),plan=o.byKey.get(line.id*2);
 let trip;
 for(let i=0;i<plan.table.length;i++){
  const q=o.trip(plan,0,i);
  if(!q.hasPrior&&!q.next&&q.departure>=30000&&o.bayFor(q)>=0&&q.vehicle.typeKey==='b8'){trip=q;break}
 }
 assert(trip,name);
 const d=trip.depot,id=trip.vehicle.fleetId,dt=.1,start=trip.rollout-9;
 o.plans=[plan];o.clock.value=null;o.clock.lastTod=null;
 const expected=T._opsGeometry(plan).stopAt.map(s=>s.stopId),stops=[],phases=[];
 let prev,done=false,last;
 for(let i=0;i<48000;i++){
  const now=start+i*dt*o.scale,old=T._opsLive.get(id);
  T.update(dt,{timeOfDay:(now%86400)/3600,player:old?{x:old.x+38,z:old.z+34,h:old.h}:{x:d.x+31,z:d.z+26,h:0}});
  const b=T._opsLive.get(id);
  if(!b){if(phases.includes('yard-in')&&T._opsFinished.has(trip.key)){done=true;break;}continue;}
  if(b.opsPhase!==phases.at(-1)){phases.push(b.opsPhase);console.log(name,id,i,b.opsPhase,b.opsTrip.key);}
  const visit=b.opsPhase==='service'&&b.state==='dwell'?b.curStop:null;
  if(visit!=null&&visit!==prev)stops.push(visit);
  prev=visit;last=[b.opsPhase,b.state,b.s,b.v,b.stopIdx,b.curStop];
 }
 console.log(JSON.stringify({name,id,type:trip.vehicle.typeKey,phases,stops,expected,done,last,parked:T._opsActualParked?.get(id)?.bayIndex}));
 assert(done);assert.deepEqual(stops,expected);
}
