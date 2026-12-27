import assert from 'node:assert/strict';
import {T1,advance,createTrain,stops,profile,command,SPEC,pose} from '../src/tram/ops.js';
import {BUS_RIDE_DYNAMICS as bus} from '../src/bus_ride_dynamics.js';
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
 assert.equal(t.visits.length,19);assert(diff<=.05&&lim[60]>59.9);assert(top<=1.221&&br<=1.401);
 assert.deepEqual(t.visits,stops.map((s,i)=>dir>0?i:18-i))
}
import {TramNetwork} from '../src/tram/network.js';
import {SignalSystem} from '../src/signals.js';
assert.equal(T1.departures.length,142);assert.equal(T1.gates.length,39);
const step=(t,n,ctx={})=>{for(let i=0;i<n;i++)advance(t,.05,ctx)};
const m=createTrain(17,1,false);
step(m,3);assert(!command(m,'door'));m.lever=1;step(m,70);assert.equal(m.v,0);
assert(command(m,'door'));step(m,35);m.lever=1;step(m,85);
assert(m.v>1);assert(!command(m,'door'));assert(command(m,'panic'));
step(m,70);assert.equal(m.v,0);assert.equal(m.door,0);
command(m,'panic');m.lever=1;
for(let i=0;i<4000&&m.phase!=='parked';i++){advance(m,.05);assert(m.v*3.6<=profile(m.s,m.dir).limit+.02)}
assert.equal(m.phase,'parked');assert.equal(m.i,18);assert(!command(m,'reverse'));
command(m,'door');step(m,102);assert.equal(m.load,0);command(m,'door');step(m,42);
const berth=pose(m);assert(command(m,'reverse'));assert.equal(m.dir,-1);
assert(Math.hypot(berth.x-pose(m).x,berth.z-pose(m).z)<.01);
command(m,'auto');step(m,900);
assert(m.s<T1.len-110);assert(!m.cross);assert(m.v>0);
console.log('manual, ATP, door, emergency brake, service and crossover OK');
const cycle=createTrain(0,1);
for(let i=0;i<83000&&cycle.visits.length<38;i++)advance(cycle,.05);
assert.deepEqual(cycle.visits,[...Array(19).keys(),...Array.from({length:19},(_,i)=>18-i)]);
const traffic={signals:Object.assign(Object.create(SignalSystem.prototype),{nodes:new Map()}),city:{nodes:[]},extraObstacles:[],obstacles:[]};
const net=new TramNetwork(traffic);net.view.update=()=>{};
const t=net.add(0,1,true,true);net.seconds=8.05*3600;
for(let i=0;i<252;i++)net.tick(.05,pose(t),8);
assert(net.locks.has(628));assert.equal(traffic.signals.pedState(628,0).walk,false);
assert.equal(traffic.signals.rawState(628,0).color,'red');
const y=pose(t,29);traffic.obstacles=[{...y,kind:'ped',wid:.5,len:.5}];const before=t.s;
for(let i=0;i<200;i++)net.tick(.05,pose(t),8);
assert.equal(t.v,0);assert.equal(t.permit,'行人优先');assert(t.s-before<14);
traffic.obstacles.length=0;
for(let i=0;i<680;i++)net.tick(.05,pose(t),8);
assert(!net.locks.has(628));assert(t.s>120);
console.log('roundtrip, pedestrian clearance, lock acquisition and release OK');
// Simulate sustained traction in manual mode. ATP must reduce the command
// at gates, stop at the platforms and hold the consist while the doors move.
let journeys=0,boardings=0;
for(const dir of [1,-1])for(const effort of [.33,.67,1]){
 const t=createTrain(dir>0?0:18,dir,false);
 let peak=0;
 for(let k=0;k<82000&&t.visits.length<19;k++){
  if(t.phase==='parked')assert(command(t,'door'));
  if(t.phase==='open'&&t.visited&&t.hold<t.initial-3.1)assert(command(t,'door'));
  t.lever=effort;advance(t,.05);
  if(t.v>.01)assert(!command(t,'door'));
  assert(!t.door||t.v===0);
  const delta=t.v*3.6-profile(t.s,t.dir).limit;
  peak=Math.max(peak,delta);
 }
 assert(peak<.05);assert.equal(t.guards||0,0);
 assert.deepEqual(t.visits,Array.from({length:19},(_,i)=>dir>0?i:18-i));
 boardings+=t.visits.length;journeys++
}
console.log('manual all grades both directions',{journeys,boardings});
