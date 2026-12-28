import assert from 'node:assert/strict';
import {TramNetwork} from '../src/tram/network.js';
import {pose,T1,stops,endIndex,command} from '../src/tram/ops.js';
import {BusServiceClock} from '../src/bus_depot_ops.js';
import {TramState} from '../src/tram/state.js';
import {OnFootState} from '../src/explore/state_foot.js';
const far={x:1e6,z:1e6,y:0},dt=1/60;
const net=()=>{const n=new TramNetwork({city:{nodes:[]},signals:{},cwOcc:new Map(),extraObstacles:[],obstacles:[]});n.view.update=()=>{};return n};
const step=(n,sec,tod=8)=>{for(let i=0;i<sec*60;i++){n.traffic.extraObstacles.length=0;n.tick(dt,far,tod);n.syncSchedule(n.absoluteSeconds+dt)}};
const key=(d,minute=480,day=0)=>'tram:T1:'+d+'@'+(minute*60+day*86400);
assert.equal(T1.departures.length,142);
for(const d of [1,-1]){
 const n=net(),j=endIndex(-d),id=key(d);
 n.seconds=28800;
 const blocker=n.add(j,d,false);
 n.dispatch(480,d,0);assert(!n.sources.has(id));assert.equal(n.pending.get(id).reason,'occupied');
 assert.equal(n.live.length,1);
 n.live=[];n.dispatch(480,d,217);n.dispatch(480,d,0);
 assert.equal(n.live.length,1);const t=n.live[0];
 assert.equal(t.tripId,id);assert.equal(t.plannedDepartureSec,28800);assert.equal(t.entityId,t.id);
 assert.equal(t.s,stops[j].s);assert.equal(t.stopped,j);assert.equal(t.door,1);
 assert.equal(n.add(j,d,true,true),t);assert.equal(n.live.length,1);
 assert.equal(n.add(j,-d,true,true),t); // terminal normalisation
 assert.equal(t.operation,'scheduled');
 step(n,5);assert(n.runs.get(id).departedAt>=28800);
 assert.equal(n.live.filter(x=>x.tripId===id).length,1);
 console.log('clear + repeated request',d,JSON.stringify(n.runs.get(id)));
}
for(const d of [1,-1]){
 const n=net(),j=endIndex(-d),id=key(d);n.seconds=28799;
 const blocker=n.add(j,d,false);
 step(n,181);assert.equal(n.pending.get(id).state,'pending');
 n.live.splice(n.live.indexOf(blocker),1);
 step(n,.6);const t=n.live.find(x=>x.tripId===id);
 assert(t&&t.stopped===j&&t.plannedDepartureSec===28800&&t.s===stops[j].s);
 assert(n.runs.get(id).materializedAt>=28980);assert.equal(n.pending.size,0);
 step(n,5);assert.deepEqual(t.visits,[j]);assert(t.serviceStart>180);assert(t.v>0);
 console.log('automatic retry from origin',d,JSON.stringify(n.runs.get(id)));
}
{
 const n=net();n.seconds=28800;const b=n.add(0,1,false);n.dispatch(480,1);n.dispatch(485,1);
 assert.equal(n.pending.size,2);n.live=[];n.dispatch(485,1);assert.equal(n.live.length,0);
 step(n,1);assert(n.sources.has(key(1)));assert(!n.sources.has(key(1,485)));
 step(n,40);assert(n.sources.has(key(1,485)));assert(n.live.filter(t=>t.dir===1).length===2);
 console.log('ordered queue',n.live.filter(t=>t.dir===1).map(t=>[t.tripId,t.s]));
}
{
 const n=net();n.seconds=28800;
 const b=n.add(7,1,true),op=n.add(7,-1,true);assert(op);
 b.s+=125;b.phase='run';b.stopped=-1;b.door=0;
 assert.equal(n.add(7,1,true,true),null);assert.deepEqual(n.live,[b,op]);
 const cfg={index:7,dir:1,role:'manual'},g={states:{onFoot:{}},traffic:{trams:n},player:{},hud:{toast(){}},timeScale:4,setState(name){this.name=name}};
 new TramState(g).enter(null,cfg);assert.equal(g.name,'onFoot');assert.equal(n.platform(g.player).i,7);assert.equal(g.timeScale,4);
 b.s+=230;const demo=n.add(7,1,true,true);assert(!demo.tripId&&demo.operation==='practice');assert(n.live.includes(b)&&n.live.includes(op));
 console.log('no neighbour removal, blocked entry safely on island, practice has no trip');
}
for(const d of [1,-1]){
 const n=net();n.seconds=28800;const b=n.dispatch(480,d);
 const p=pose(b,10);n.live=[];n.traffic.obstacles=[{...p,kind:'sedan',wid:1.85,len:4.3}];
 assert.equal(n.add(endIndex(-d),d,true,true),null);
 n.dispatch(485,d);assert.equal(n.pending.get(key(d,485)).reason,'occupied');
 n.traffic.obstacles=[];n.dispatch(485,d);assert.equal(n.live.length,1);
}
{
 const n=net();n.seed(8);const before=n.serial;
 const seed=n.live.find(t=>t.tripId===key(1,465));assert(seed.s>stops[7].s&&seed.s<stops[8].s);
 n.seed(8);n.seed(17);assert.equal(n.serial,before);assert.equal(n.absoluteSeconds,28800);
 assert.equal(n.live.length,new Set(n.live.map(t=>t.tripId)).size);
 console.log('initial timetable snapshot',n.live.length,seed.tripId,seed.s);
}
{
 const n=net();n.seconds=28800;const old=n.dispatch(480,1);
 old.auto=false;old.s=stops[7].s;old.i=old.stopped=7;
 const jam=n.add(18,-1,false);
 n.seconds=86399.99;n.dispatch(1380,-1);step(n,1,0);
 assert.equal(n.serviceDay,1);assert.equal(n.pending.size,0);
 assert.equal(n.runs.get(key(-1,1380)).reason,'end-of-service-day');
 assert.equal(old.tripId,key(1));assert.equal(n.runs.get(old.tripId).state,'active');
 n.seconds=28799.99;step(n,1,8);const today=n.live.find(t=>t.tripId===key(1,480,1));
 assert(today);assert.notEqual(old.tripId,today.tripId);
 console.log('midnight',old.tripId,today.tripId,n.runs.get(key(-1,1380)).reason);
 for(let day=1;day<=4;day++){
  n.seconds=86399.99;step(n,.1,0);
  assert.equal(old.tripId,key(1));assert(n.runs.has(old.tripId));
  for(const r of n.runs.values())assert(r.state==='active'||r.plannedDepartureSec>=(n.serviceDay-1)*86400);
 }
}
for(const focal of [false,true]){
 const n=net();n.seconds=28801;n.min=480;
 const t=n.dispatch(480,1);if(focal)n.focal=t;const id=t.tripId;
 Object.assign(t,{i:18,stopped:18,phase:'ready',door:0,s:stops[18].s});
 step(n,.5);
 assert.equal(n.runs.get(id).state,'completed');
 if(focal){assert.equal(t.dir,-1);assert.equal(t.lastTripId,id);assert.equal(t.tripId,null);assert.equal(t.operation,'turnback')}
 else assert(!n.live.includes(t));
 n.dispatch(480,1);assert(!n.live.some(t=>t.tripId===id));console.log('finished',id,{focal,live:n.live.length});
}
for(const [scale,lighting,from,span]of [[1,1,28790,60],[4,4,28790,60],[4,1,28790,60],[4,4,86390,30]]){
 const n=net(),clock=new BusServiceClock();let ledger,last=0;
 for(let k=0;k<=span*60;k++){
  const tod=(from+k*dt*lighting)%86400/3600;ledger=clock.step(dt,tod,scale,true);n.tick(dt,far,tod);n.syncSchedule(ledger);
  assert.equal(n.absoluteSeconds,ledger);assert(n.absoluteSeconds>=last);last=n.absoluteSeconds;
 }
 assert.equal(ledger,last);assert(Math.abs(last-from-scale*span)<1e-6);assert.equal(n.serviceDay,Math.floor((from+scale*span)/86400));
 if(from===28790)for(const d of [1,-1])assert.equal(n.live.filter(t=>t.tripId===key(d)).length,1);
 console.log('clock',JSON.stringify({scale,lighting,from,span,ledger,absolute:last,drift:ledger-last,day:n.serviceDay}));
}
console.log('PASS T1 lifecycle 2901');
// The actual quick-start branch at 08:00 overlaps the approach to 安居家园.
// Run a local 60 Hz approach with the regular signal reserve and track scan.
for(const cancel of [true,false]){
 const n=net(),s={traffic:{trams:n},player:{},states:{},tod:8,timeScale:4,hud:{toast(){}},
  setState(name,q){this.mode=name;this.config=q}};
 const foot=s.states.onFoot=Object.assign(Object.create(OnFootState.prototype),{G:s});
 new TramState(s).enter(null,{index:5,dir:1,role:'manual'});
 assert.equal(s.mode,'onFoot');assert.equal(n.live.length,14);assert(!n.pending.size);
 const t=n.live.find(t=>t.dir===1&&t.i===5);assert(t&&t.phase==='run');
 const initial=t.s,id=t.tripId;let count=0;
 if(cancel)s.player.x+=50;
 while(s.mode==='onFoot'&&count++<3600&&foot.tramRequest){
  foot._waitForTram();n.traffic.extraObstacles.length=0;n.tick(dt,s.player,8);n.syncSchedule(n.absoluteSeconds+dt);
 }
 if(cancel){assert.equal(foot.tramRequest,null);assert(!n.focal);assert.equal(s.mode,'onFoot')}
 else{
  assert.equal(s.mode,'tram');assert.equal(s.config.role,'manual');assert.equal(s.config.car,t);
  assert.equal(t.tripId,id);assert.equal(t.auto,false);assert.equal(t.phase,'open');assert.equal(t.door,1);
  assert.equal(t.s,stops[5].s);assert(!t.guards);
 }
 console.log('busy quick-start',JSON.stringify({cancel,count,initial,end:t.s,mode:s.mode,tripId:id,guard:t.guards||0}));
}
{
 const n=net(),s={traffic:{trams:n},player:{},states:{},tod:8,timeScale:4,hud:{toast(){}},setState(name,q){this.config=q}};
 n.seed(8);const other=n.live.find(t=>t.stopped===7&&t.dir===-1),old=n.live.slice();
 const car=n.add(7,1,true,true);assert(other&&car);assert.equal(n.live.length,15);
 assert.equal(n.pending.size,0);assert(old.every(t=>n.live.includes(t)));
 n.focal=null;Object.assign(s.player,pose(car),{y:.485});
 const foot=Object.assign(Object.create(OnFootState.prototype),{G:s,lastTram:car,visit:{action:()=>false}});
 foot.action('tramBoard');assert.equal(s.config.car,car);
 // Stop at renderer setup after the actual reference has been selected.
 const sentinel=Error('reached-renderer');
 s.audio={tramWayside:{reset(){throw sentinel}}};
 n.add=()=>assert.fail('real boarding must not call add');
 const state=new TramState(s);
 assert.throws(()=>state.enter(foot,s.config),e=>e===sentinel);assert.equal(state.t,car);
 console.log('same island two directions, original car by reference',car.id,other.id,'live',n.live.length);
}
console.log('PASS actual wait, cancellation and reboarding');
