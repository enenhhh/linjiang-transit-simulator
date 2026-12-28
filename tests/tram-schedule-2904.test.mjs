import assert from 'node:assert/strict';
import {TramNetwork} from '../src/tram/network.js';
import {T1,stops,pose} from '../src/tram/ops.js';
import {tramPublicTimes,tramArrivalStatus,tramVisibleETA} from '../src/tram/public_info.js';
const dt=1/60,D=86400,far={x:1e6,z:1e6};
function start(sec,scale){
 const net=new TramNetwork({settings:{timeScale:scale},signals:{},city:{nodes:[]},cwOcc:new Map(),obstacles:[],extraObstacles:[]});
 net.view.update=()=>{};net.absoluteSeconds=sec;net.seed(sec%86400/3600);return net
}
function advance(n,scale,p=far){
 n.traffic.extraObstacles.length=0;
 n.tick(dt,p,3);n.syncSchedule(n.absoluteSeconds+dt*scale,scale);
}
for(const scale of [1,2,3,4]){
 for(const now of [D+28800,1800,D+1800,D+32099,D+32400]){
  const n=start(now,scale),ids=[];
  for(let day=Math.floor(now/D)-1;day<=Math.floor(now/D);day++)for(const m of T1.departures){
   const dep=day*D+m*60;
   if(dep<=now&&now-dep<2040*scale)for(const dir of [1,-1])ids.push('tram:T1:'+dir+'@'+dep);
  }
  assert.deepEqual([...n.runs.keys()].sort(),ids.sort());
  assert.equal(n.live.length+n.pending.size,ids.length);
  for(const t of n.live){
   assert.equal(t.scheduleScale,scale);
   assert.equal(t.serviceStart,(t.plannedDepartureSec-now)/scale);
   assert.equal(t.tripId,t.serviceId+'@'+t.plannedDepartureSec);
  }
  if(now%D===1800)assert(n.live.every(t=>t.plannedDepartureSec<now-1800));
  if(now%D===28800)assert.equal(n.live.length,[0,14,26,34,38][scale]);
  if(now%D===1800&&scale===4)assert.equal(n.live.length,10);
  if(now%D===32400&&scale===4)assert.equal(n.live.length,52);
  console.log('snapshot',scale,now,n.live.length,n.pending.size,n.live.at(-1)?.tripId);
 }
 for(const dir of [1,-1])for(const [j,s] of stops.entries()){
  const tt=tramPublicTimes(j,dir,0,scale);
  assert.equal(tt.times.length,142);
  assert(tt.times.every((v,i)=>v===T1.departures[i]*60+scale*(dir===1?s.a:s.b)));
 }
}
const night=start(86399,4),last=night.live.find(t=>t.tripId==='tram:T1:1@82800');
for(let k=0;k<180;k++)advance(night,4);
assert.equal(night.serviceDay,1);assert(night.live.includes(last));assert.equal(last.tripId,'tram:T1:1@82800');
assert.equal(tramPublicTimes(18,1,0,4).last,86400+4560);
assert.equal(tramPublicTimes(17,1,1800,4).next,2260);
assert(tramArrivalStatus(night,16,1).kind!=='closed');
console.log('midnight',night.absoluteSeconds,last.tripId,last.s);
for(const [from,to] of [[1,4],[4,1]]){
 const dep=27900,n=start(dep+830*from,from);
 const car=n.live.find(t=>t.tripId==='tram:T1:1@27900'),r=n.runs.get(car.tripId);
 assert.equal(car.stopped,7);n.focal=car;
 const old=car.s,id=car.id,hold=car.hold;
 const eta=()=>tramVisibleETA({live:[car],serviceScale:n.serviceScale},8,1).sec;
 const before=eta();n.syncSchedule(n.absoluteSeconds,to);
 assert.equal(car.s,old);assert.equal(car.hold,hold);assert.equal(r.scheduleScale,from);
 assert(Math.abs(eta()/to-before/from)<1);
 assert.equal(tramPublicTimes(8,1,n.seconds,to,n).times[T1.departures.indexOf(465)],dep+980*from);
 for(let k=0;k<160*60&&car.visits.length<2;k++){
  const x=car.s;advance(n,to,pose(car));
  assert(Math.abs(car.s-x)<.25);assert(n.live.includes(car));assert.equal(car.id,id);
 }
 assert.deepEqual(car.visits,[7,8]);assert.equal(r.stops[8].planned,dep+980*from);
 assert.equal(r.stops[7].plannedLeave,dep+850*from);assert(!car.guards);
 assert.equal(n.live.length,new Set(n.live.map(t=>t.tripId)).size);
 const later=()=>[...n.runs.values()].filter(rr=>rr.requestedAt>dep+830*from);
 for(let k=0;k<610*60&&!later().length;k++)advance(n,to,pose(car));
 assert(later().length>=2);
 for(const rr of later())assert.equal(rr.scheduleScale,to);
 assert.equal(n.runs.get(car.tripId),r);assert.equal(r.scheduleScale,from);
 assert.equal(car.id,id);assert(n.live.includes(car));
 console.log('switch',JSON.stringify({from,to,id:car.tripId,before,arrival:r.stops[8],next:[...n.runs.values()].at(-1).scheduleScale}));
}
const both=start(29715,4);
for(const d of [1,-1]){
 const a=both.runs.get('tram:T1:'+d+'@21600'),b=both.runs.get('tram:T1:'+d+'@29700');
 assert.equal(a.state,'active');assert.equal(b.state,'pending');
}
for(let j=0;j<3000;j++)advance(both,1);
for(const d of [1,-1]){
 const old=both.runs.get('tram:T1:'+d+'@21600'),current=both.runs.get('tram:T1:'+d+'@29700');
 assert.equal(old.state,'completed');assert.equal(current.seedAge,0);assert.equal(current.scheduleScale,4);
}
console.log('PASS terminal queue, service day, ETA and scale change');
