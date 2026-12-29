import assert from 'node:assert/strict';
import {buildCity} from '../src/city.js';
import {Traffic} from '../src/traffic.js';
import {SignalSystem} from '../src/signals.js';
import {BusPhysics,BikePhysics} from '../src/physics.js';
import {BUS_TYPES,CAR_TYPES} from '../src/vehicles.js';
import {EnergyPack} from '../src/energy.js';

const d=1/60,rnd=n=>+n.toFixed(5),base=process.argv.includes('--baseline');
const R={scope:'60 Hz controller/physical component replay; deliberate input fixtures'};
const gravity=9.81;
// Independent, real vehicle dynamics, same initial state for every pedal.
R.slope=[0,.049,.06,.15,1].map(brake=>{
  const p=new BusPhysics(BUS_TYPES.b12);
  for(let i=0;i<300;i++)p.step(d,{gear:'N',brake},{pitch:-Math.atan(.06)});
  return {brake,endV:rnd(p.speed),metres:rnd(p.z),slopeForce:rnd(p.mass*gravity*Math.sin(Math.atan(.06))),resistance:rnd(p.brakeForce+p.crr*p.mass*gravity)}
});
R.bike=[];for(const grip of [1,.75])for(const brake of [0,.7,1]) {
  const p=new BikePhysics();p.v=9;let peak=0,peakUse=0;
  for(let i=0;i<60;i++){p.step(d,{steer:1,brake},{grip});peak=Math.max(peak,p.v*Math.abs(p.yawRate));peakUse=Math.max(peakUse,Math.hypot(p.v*p.yawRate,Math.min(brake*p.brakeDecel,.7*grip*gravity)))}
  R.bike.push({grip,brake,peakLat:rnd(peak),forceBudget:rnd(.7*grip*gravity),combined:rnd(peakUse),x:rnd(p.x),z:rnd(p.z)});
}
R.car=[];const wx=p=>[Math.sin(p.h)*p.speed-Math.cos(p.h)*p.lateralVel,Math.cos(p.h)*p.speed+Math.sin(p.h)*p.lateralVel];
for(const grip of [1,.72])for(const brake of [0,1]){
  const p=new BusPhysics(CAR_TYPES.sedan);p.speed=13.89;let peak=0;
  for(let i=0;i<120;i++){const [x,z]=wx(p);p.step(d,{gear:'N',steer:1,brake:i>=30?brake:0},{grip});const [X,Z]=wx(p);
    if(i>=30&&i<60)peak=Math.max(peak,Math.hypot(X-x,Z-z)/d)}
  R.car.push({grip,brake,peakActualInWindow:rnd(peak),nominalMuG:rnd(p.tireMu*grip*gravity)});
}
const city=buildCity(20261029),sig=new SignalSystem(city,7331),line=city.lines.find(l=>l.name==='15路');
const make=()=>new Traffic(null,city,sig,{driverSeed:7331,passengerRate:0,maxBuses:0,maxCars:0,maxBikes:0,maxPeds:0,busPriority:false});
function trial(soc,v0=0,{restoreAt,downhill=false,wired=false}={}){
  const tr=make();tr._nid=1;const b=tr.addRideBus(line.id,'extreme','b12',false,{pace:10,lane:10,horn:5});
  const L=b.geo.lines.find(l=>l.node===1118),s0=L.s-330-b.len/2-.3;
  Object.assign(b,{v:v0,s:s0,pi:0,acc:0,stopIdx:b.geo.stopAt.findIndex(a=>a.s>s0),laneCooldown:1e6,_skip:false,skipChance:0});
  tr._placeBus(b);assert.equal(city.edges[b.roadEdge].name,'东湖路');
  const e=b._pack;Object.assign(e,{soc,kwh:soc*e.capacity,wired});
  // An isolated control input, explicitly not an actual trolley route, is
  // supplemented by the original manual-trolley all-board test and charging check.
  if(downhill)b._rampDrivePitch=-Math.atan(.04);
  const info=sig.nodes.get(L.node);sig.time=2*info.cycle-info.offset+(info.groups.get(L.edge)==='A'?0:info.gA+info.Y+info.R);
  const ctx={timeOfDay:12,weather:'clear',grip:1,player:{x:b.x+10,z:b.z+10,h:0,ped:true,noHash:true}};
  const samples=[];for(let i=0;i<300;i++){
    if(i===restoreAt){e.soc=.03;e.kwh=e.capacity*.03}
    sig.update(d);tr.update(d,ctx);
    if(i%60===59)samples.push({sec:(i+1)/60,v:rnd(b.v),dist:rnd(b.s-s0),soc:rnd(e.soc)});
  }
  return {soc,v0,wired,downhill,restoreAt,endV:rnd(b.v),metres:rnd(b.s-s0),endSoc:rnd(e.soc),samples};
}
R.ai=[trial(0),trial(.07),trial(.92),trial(0,10),trial(0,0,{restoreAt:120}),trial(0,0,{wired:true})];
if(!base){
  assert(R.slope[2].metres>1&&R.slope[2].metres<2.6,'light brake must not create free hill hold');
  assert(R.slope[3].metres<.001&&R.slope[4].metres<.001,'full holding force preserved');
  assert(R.bike.every(b=>b.combined<=b.forceBudget+.00003),'bike wheel grip exceeded');
  assert(R.bike[0].x!==R.bike[3].x,'wet and dry path remain identical under grip demand');
  assert(R.car[3].peakActualInWindow<R.car[3].nominalMuG+.6,'wet car concurrent braking/cornering budget');
  assert(R.ai[0].endV===0&&R.ai[0].metres===0&&R.ai[0].endSoc===0,'depleted bus must not self-drive');
  assert(R.ai[1].endV>4&&R.ai[2].endV>R.ai[1].endV,'existing limp and charged acceleration');
  assert(R.ai[3].endV>0&&R.ai[3].endV<10&&R.ai[3].metres>0,'no instant stop; coasting and resistance');
  assert(R.ai[4].samples[1].v===0&&R.ai[4].endV>0,'power restoration enables normal start');
  assert(R.ai[5].endV>0,'wired power availability');
}
console.log('VEHICLE_2909 '+JSON.stringify(R));
