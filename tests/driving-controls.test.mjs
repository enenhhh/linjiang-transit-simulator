// Deterministic product-level comparison. Optional baseline run:
// node tests/driving-controls.test.mjs --src=/absolute/path/to/old/src --measure --json=/tmp/old.json
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const opt=n=>process.argv.find(a=>a.startsWith(n+'='))?.slice(n.length+1);
const base=opt('--src')?pathToFileURL(opt('--src')+'/'):new URL('../src/',import.meta.url);
const [{BusPhysics},{Input},{BUS_TYPES}]=await Promise.all(['physics','input','vehicles'].map(n=>import(new URL(n+'.js',base))));
const dt=1/120,qs=v=>+v.toFixed(6);
const checks=[],measure=process.argv.includes('--measure');
function expect(ok,id){if(!ok)checks.push(id);}
const report={models:Object.keys(BUS_TYPES).length,pedals:[],modelsTested:[],ramp:[],corners:[],straight:[]};
globalThis.window=new EventTarget();
for(const hz of [20,30,60,90,120,144])for(const depth of [.02,.05])for(const source of ['touch','pad']){
 if(source==='pad' && depth<.03)continue; // hardware trigger dead zone
 const input=new Input(null,{}); Object.assign(source==='touch'?input.touch:input.pad={lx:0},source==='touch'?{throttle:depth,brake:depth}:{rt:depth,lt:depth});
 for(let i=0;i<hz;i++)input.update(1/hz);
 const {throttle,brake}=input.state;
 expect(Math.max(Math.abs(throttle-depth),Math.abs(brake-depth))<1e-5,'light input '+[source,depth,hz]);
 Object.assign(input.touch,{throttle:0,brake:0});input.pad=null;
 for(let i=0;i<hz;i++)input.update(1/hz);
 expect(input.state.throttle===0 && input.state.brake===0,'pedal release '+[source,hz]);
 report.pedals.push({source,hz,depth,throttle:qs(throttle),brake:qs(brake)});input.dispose();
}
function fresh(type,v=0){const b=new BusPhysics(type); b.speed=v; if(type.drive==='hybrid')b._gearIdx=[4,7.4,11.2,15.6,19].filter(n=>v>n+.45).length;return b;}
function straight(type,pax,brake=0){
 const b=fresh(type,brake?40/3.6:0);let t=0;
 for(;t<60&&(brake?b.speed>.01:b.speed<40/3.6);t+=dt)b.step(dt,{gear:'D',brake,throttle:brake?0:1},{loadMass:65*pax});
 expect(t<60,'straight termination');return {s:qs(t),m:qs(b.z),kWh:qs(b.energyKWh)};
}
function corner(type,pax,grip,steer,startSpeed=55){
 const b=fresh(type,startSpeed/3.6),env={grip,loadMass:pax*65};for(let i=0;i<180;i++)b.step(dt,{throttle:.16,steer},env);
 const world=()=>[Math.sin(b.h)*b.speed-Math.cos(b.h)*b.lateralVel,Math.cos(b.h)*b.speed+Math.sin(b.h)*b.lateralVel];
 let peak=0;for(let i=0;i<480&&b.speed>=7;i++){
  const w=world();b.step(dt,{brake:1,steer},env);if(b.speed<7)break;
  const n=world();peak=Math.max(peak,Math.hypot(n[0]-w[0],n[1]-w[1])/dt);
 }
 return {key:type.key,pax,grip,steer,startSpeed,peak:qs(peak),ratio:qs(peak/(b.tireMu*grip*9.81))};
}
for(const [key,type] of Object.entries(BUS_TYPES)){
 let maxJump=0,overlaps=0,negEnergy=0,posEnergy=0;
 for(const pax of [0,type.maxPassengers]){
  let a0=null;for(let i=0;i<=1000;i++){
   const b=fresh(type,40/3.6),p=i/1000,v=b.speed;b._thr=p;b.step(dt,{throttle:p},{loadMass:pax*65});
   const a=(b.speed-v)/dt;
   if(a0!=null){expect(a>=a0-1e-9,'nonmonotonic net wheel torque '+key);maxJump=Math.max(maxJump,a-a0);}a0=a;
   if(b.regenPower>1&&b.driveForce>1)overlaps++;
   if(b.energyKWh<0)negEnergy++;if(b.energyKWh>0)posEnergy++;
   if(b.driveForce===0&&b.regenPower>1)expect(b.energyKWh<0,'energy recovery sign '+key);
   if(b.regenPower===0&&b.driveForce>1)expect(b.energyKWh>0,'traction energy sign '+key);
  }
  const start=straight(type,pax),service=straight(type,pax,.45),full=straight(type,pax,1);
  expect(full.m<service.m&&full.kWh<0&&start.kWh>0,'braking/energy '+key);
  report.straight.push({key,pax,start,service,full});
  for(const grip of [.7,1])for(const steer of [-1,0,.6,1])for(const speed of [40,55]){
   const r=corner(type,pax,grip,steer,speed);report.corners.push(r);
   // World acceleration also includes drag, rolling resistance, some loss from
   // lateral-velocity damping, and body frame rotation; not a direct tire-force sensor.
   expect(r.ratio<1.09,'corner budget '+JSON.stringify(r));
  }
 }
 expect(maxJump<.012 && overlaps===0 && negEnergy>0 && posEnergy>0,'net pedal curve '+[key,maxJump,overlaps]);
 report.modelsTested.push({key,maxJumpPerPointOnePercent:qs(maxJump),opposedMotorSamples:overlaps,negEnergy,posEnergy});
 for(const hz of [20,30,60,120,144]){
  const b=fresh(type,40/3.6),input=new Input(null,{});let jerk=0,last=null;
  for(let i=0;i<hz*3;i++){input.touch.throttle=.30*i/(hz*3);const v=b.speed;b.step(1/hz,input.update(1/hz),{});
   const a=(b.speed-v)*hz;if(last!==null)jerk=Math.max(jerk,Math.abs(a-last)*hz);last=a;}
  report.ramp.push({key,hz,jerk:qs(jerk)});expect(jerk<1.5,'ramp jerk '+[key,hz,jerk]);input.dispose();
 }
}
for(const type of Object.values(BUS_TYPES)){
 const rows=report.straight.filter(x=>x.key===type.key);expect(rows[1].start.s>rows[0].start.s,'passenger mass '+type.key);
}
// Direct controls which should not depend on blend or press resolution.
for(const gear of ['N','R','D']){
 const b=fresh(BUS_TYPES.e12);for(let i=0;i<120;i++)b.step(dt,{gear,throttle:.5,handbrake:gear==='D'},{});
 expect(gear==='R'?b.speed<0:b.speed===0,'stationary interlock '+gear);
}
const summary={models:report.models,inputTests:report.pedals.length,cornerTests:report.corners.length,rampTests:report.ramp.length,
 maxCornerRatio:Math.max(...report.corners.map(r=>r.ratio)),maxJerk:Math.max(...report.ramp.map(r=>r.jerk)),
 e12Corner:report.corners.find(r=>r.key==='e12'&&!r.pax&&r.grip===.7&&r.steer===1&&r.startSpeed===55),
 failed:checks.length};
if(opt('--json'))writeFileSync(opt('--json'),JSON.stringify({summary,checks,report},null,2)+'\n');
console.log(JSON.stringify(summary));if(!measure)assert.deepEqual(checks,[]);
