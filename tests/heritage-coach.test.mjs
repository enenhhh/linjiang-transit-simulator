// 真正的两条游线、调度和车型，检查物理配车、限高过滤、双门、灯光和发车铃。
import assert from 'node:assert/strict';
import { buildCity } from '../src/city.js';
import { Traffic } from '../src/traffic.js';
import { SignalSystem } from '../src/signals.js';
import { defaults } from '../src/settings.js';
import { busFleetForLine, busCompatibilityForLine, BUS_TYPES, createBusMesh, createBusShell, disposeObject3D } from '../src/vehicles.js';
import { BusAudio, BUS_SOUND } from '../src/audio.js';
import { energyKind } from '../src/energy.js';
import { BusPhysics } from '../src/physics.js';
import { BUS_CLASS,tightTurns } from '../src/bus_fit.js';

const c=buildCity(), traffic=new Traffic(null,c,new SignalSystem(c),{...defaults,passengerRate:0});
const lines=c.lines.filter(l=>l.type==='tourist');
assert.equal(lines.length,2);
for (const l of lines) {
  const roster=busFleetForLine(l);
  assert.deepEqual(roster,l.name==='游1'?['r10','d11']:['d11','r10']);
  for (const k of roster) {
    assert(busCompatibilityForLine(l,k).ok);
    assert(tightTurns(BUS_TYPES[k],l.roadStats)<=tightTurns(BUS_CLASS[10.5],l.roadStats));
  }
  const counted={};
  for(let i=0;i<18;i++){
    const b=traffic._addBus(l,false,0);
    counted[b.typeKey]=(counted[b.typeKey]||0)+1;
    assert.equal(b.len,BUS_TYPES[b.typeKey].length);
    assert.equal(b.capacity,BUS_TYPES[b.typeKey].maxPassengers);
    assert.equal(b.doorCount,2);
  }
  assert.equal(counted[roster[0]],12);assert.equal(counted[roster[1]],6);
  const low={...l,roadStats:{...l.roadStats,minHeightLimit:4}};
  assert.deepEqual(busFleetForLine(low),['r10']);
  const narrow={...l,roadStats:{...l.roadStats,maxBusLength:10.5,narrowRoadM:100}};
  assert.deepEqual(busFleetForLine(narrow),['r10']);
  console.log(l.name,counted);
}
const T=BUS_TYPES.r10, phys=new BusPhysics(T);
assert.equal(energyKind(T),'ev');assert(!T.trolley&&T.heritage);
for(let i=0;i<150;i++)phys.step(1/30,{gear:'D',throttle:1},{loadMass:1200});
assert(phys.speed>3&&phys.energyKWh>0);
for(let i=0;i<120;i++)phys.step(1/30,{gear:'D',brake:1},{loadMass:1200});
assert(Math.abs(phys.speed)<.05);
const audio=new BusAudio(),notes=[];
audio.ctx={state:'running',currentTime:1};
audio._kit=BUS_SOUND.evR;
audio._beep=(...a)=>notes.push(a);
audio._burst=()=>{};
audio.playDoorClose(false);assert.equal(notes.length,0);
audio.playDoorClose(true);
assert.deepEqual(notes.filter(a=>a[0]===703).map(a=>a[1]),[1,1.32]);
notes.length=0;audio._kit=BUS_SOUND.evD;audio.playDoorClose();
assert.deepEqual(notes.map(a=>a[0]),BUS_SOUND.evD.beep.f);

const noop=()=>{},pixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),gradient=()=>({addColorStop:noop});
const ctx=new Proxy({createImageData:pixels,getImageData:(x,y,w,h)=>pixels(w,h),createLinearGradient:gradient,createRadialGradient:gradient,
  measureText:t=>({width:t.length*8})},{get:(o,k)=>o[k]??noop});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const bus=createBusMesh('r10',{lineName:'游1',lights:true}),ud=bus.userData;
assert(!ud.hasPoles&&!ud.lcd);assert.equal(ud.seats.length,T.seats);
assert(ud.seats.every(s=>!s.upper));
assert.equal(ud.doorLocal.length,2);
assert.equal(ud.dashboard.userData.style,'heritage');
ud.setDoor(0,1);assert.equal(ud.getDoor(0),1);assert.equal(ud.getDoor(1),0);
ud.setDoor(0,0);ud.setDoor(1,1);assert.equal(ud.getDoor(1),1);
ud.setLights({interior:true,head:true});
assert.equal(ud.lamps.interior.length,1);
assert.equal(ud.lamps.interior[0].userData.pendantCount,7);
assert(ud.lamps.interior.every(l=>l.material===l.userData.warmOn));
ud.setLights({interior:false});assert(ud.lamps.interior.every(l=>l.material!==l.userData.warmOn));
const shell=createBusShell('r10',{lineName:'游1'});
assert(shell?.userData.shell);assert.equal(shell.userData.doorLocal.length,2);
assert.equal(shell.children.filter(o=>o.name==='farLOD').length,1);
disposeObject3D(bus);disposeObject3D(shell);
console.log('PASS R10 electric dynamics, door bell, seats, warm lamps, tourist fleet and safety clearances.');
