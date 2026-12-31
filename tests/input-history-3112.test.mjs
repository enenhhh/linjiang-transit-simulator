import assert from 'node:assert/strict';
import {Input} from '../src/input.js';
import {SimTickClock,SIM_DT} from '../src/sim_tick_clock.js';
import {BusPhysics} from '../src/physics.js';
import {BUS_TYPES} from '../src/vehicles.js';
const noop=()=>{};
globalThis.window={addEventListener:noop,removeEventListener:noop};
let wall=1000,pad=null;
Object.defineProperty(globalThis,'performance',{value:{now:()=>wall,timeOrigin:1600000000000},configurable:true});
Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>pad?[pad]:[]},configurable:true});
function el(){
 const events={};return {events,style:{setProperty:noop},classList:{add:noop,remove:noop},setPointerCapture:noop,addEventListener:(k,v)=>events[k]=v,removeEventListener:noop,
  getBoundingClientRect:()=>({left:0,top:0,width:106,height:106,bottom:106}),
  fire(k,t,fields={}){wall=t;events[k]?.({pointerId:1,clientX:53,clientY:6,timeStamp:t,preventDefault:noop,stopPropagation:noop,...fields})}};
}
function make(history=true){
 const i=new Input(null,{}),clock=new SimTickClock(),bus=new BusPhysics(BUS_TYPES.city_electric_6m),acc=[];
 const pedal=el(),brake=el(),wheel=el(),button=el();i.bindPedal(pedal,'throttle');i.bindPedal(brake,'brake');i.bindWheel(wheel);i.bindButton(button,'handbrake');
 bus.reset(0,0,0);wall=1000;let last=1000,paused=false;if(history)i.startHistory();
 i.blocked=()=>paused;
 const frame=(t,rawOverride)=>{
   wall=t;const raw=rawOverride??(t-last)/1000;last=t;
   if(history&&!paused)i.admitHistory(raw,t,1,clock.ticks*SIM_DT+clock.pendingSeconds,clock.ticks*SIM_DT);
   if(!paused)i.pollPad(Math.min(raw,.1));
   i.history?.mapWaiting();
   if(!paused)clock.advance(raw,dt=>{
     if(history)i.beginHistoryStep(clock.ticks*SIM_DT);
     const inp=i.update(dt);const throttle=inp.throttle,brk=inp.brake,steer=inp.steer,park=inp.handbrake,gear=inp.gear;
     bus.step(dt,{throttle,brake:brk,steer,gear,handbrake:park},{grip:1});
     acc.push([throttle,brk,steer,park,gear,bus.speed,bus.x,bus.z,bus.h]);
     if(history)i.endHistoryStep();
   });
 };
 const key=(t,code,down)=>{wall=t;i._key({timeStamp:t,code,preventDefault:noop},down)};
 const pause=(t)=>{wall=t;const raw=(t-last)/1000;last=t;i.admitHistory(raw,t,1,clock.ticks*SIM_DT+clock.pendingSeconds,clock.ticks*SIM_DT);clock.advance(raw,()=>false);paused=true;i.pauseHistory();i.releaseControls({pause:true});};
 const resume=t=>{wall=t;last=t;paused=false;i.resumeHistory();};
 const drain=t=>{while(clock.pendingSeconds+1e-10>=SIM_DT)frame(t,0)};
 return {i,clock,bus,acc,pedal,brake,wheel,button,frame,key,pause,resume,drain};
}
// New pressure after the 600 ms stall: the legacy path incorrectly applies
// it to all 6 old steps before the actual input. Corrected path does not.
const old=make(false);old.pedal.fire('pointerdown',1590);old.frame(1600);
const fixed=make();fixed.pedal.fire('pointerdown',1590);fixed.frame(1600);
assert(old.acc.at(-1)[0]>.5);assert(old.bus.speed>0);
assert(fixed.acc.every(x=>x[0]===0)&&fixed.bus.speed===0);
fixed.drain(1600);
assert.equal(fixed.clock.ticks,36);assert.equal(fixed.clock.pendingSeconds,0);assert(fixed.acc.every(x=>x[0]===0));
fixed.frame(1616.667);assert(fixed.acc.at(-1)[0]>0);
console.log('late throttle',JSON.stringify({legacy6TickThrottle:old.acc.at(-1)[0],legacySpeedKMH:old.bus.speed*3.6,correctedFirst36Zero:fixed.acc.slice(0,36).every(x=>x[0]===0),correctedFirstLegalThrottle:fixed.acc.at(-1)[0],ticks:fixed.clock.ticks}));
const oldMoving=make(false),newMoving=make();
oldMoving.bus.speed=newMoving.bus.speed=10;
oldMoving.pedal.fire('pointerdown',1590);newMoving.pedal.fire('pointerdown',1590);
oldMoving.frame(1600);newMoving.frame(1600);
oldMoving.drain(1600);newMoving.drain(1600);
assert(oldMoving.bus.speed>newMoving.bus.speed && oldMoving.bus.z>newMoving.bus.z);
console.log('moving debt',JSON.stringify({oldKMH:oldMoving.bus.speed*3.6,newKMH:newMoving.bus.speed*3.6,oldZ:oldMoving.bus.z,newZ:newMoving.bus.z,ticks:36}));
// Same input observations at identical times, two presentation distributions.
// Raw pedals/keyboard/wheel/handbrake events are actual bound DOM callbacks.
const items=[
 [1050,m=>m.key(1050,'KeyW',true)],[1234,m=>m.key(1234,'ShiftLeft',true)],
 [1310,m=>m.wheel.fire('pointerdown',1310,{clientX:106,clientY:53})],
 [1382,m=>m.wheel.fire('pointermove',1382,{clientX:53,clientY:106})],
 [1435,m=>m.wheel.fire('pointerup',1435)],
 [1519,m=>m.key(1519,'ShiftLeft',false)],[1552,m=>m.key(1552,'KeyW',false)],
 [1577,m=>m.pedal.fire('pointerdown',1577,{clientY:6})],
 [1738,m=>m.pedal.fire('pointermove',1738,{clientY:65})],
 [1901,m=>m.pedal.fire('pointerup',1901)],
 [1939,m=>m.brake.fire('pointerdown',1939,{clientY:35})],[2071,m=>m.brake.fire('pointerup',2071)],
 [2094,m=>m.button.fire('pointerdown',2094)],[2096,m=>m.button.fire('pointerdown',2096)],
 [2210,m=>m.key(2210,'KeyS',true)],[2312,m=>m.key(2312,'KeyS',false)]
];
function replay(frames){const m=make();let n=0;for(const t of frames){while(items[n]?.[0]<=t){items[n][1](m);n++;}m.frame(t);}m.drain(frames.at(-1));return m;}
const steady=replay(Array.from({length:90},(_,i)=>1000+(i+1)*1000/60));
const stutter=replay([1030,1600,1620,1640,1980,2070,2150,2500]);
assert.equal(steady.clock.ticks,90);assert.equal(stutter.clock.ticks,90);assert.deepEqual(stutter.acc,steady.acc,'identical inputs must produce identical fixed-step states');
console.log('frame partition equality',JSON.stringify({steps:steady.clock.ticks,fieldsPerTick:steady.acc[0].length,scalarValues:steady.acc.length*steady.acc[0].length,speed:steady.bus.speed,x:steady.bus.x,z:steady.bus.z}));
// Short action edges must execute once each, regardless of frame debt.
const k=make();let gearEvents=0;k.i.on('handbrake',()=>gearEvents++);
k.button.fire('pointerdown',1108);k.button.fire('pointerdown',1111);
k.frame(1600);assert.equal(gearEvents,0);k.drain(1600);assert.equal(gearEvents,2);assert.equal(k.i.state.handbrake,false);
// Pause retains admitted active time and its earlier inputs, ignores paused
// controls, releases at pause frontier, and resumes with neutral controls.
const p=make();p.pedal.fire('pointerdown',1052);p.pause(1310);
p.pedal.fire('pointerdown',1500);p.key(1550,'KeyW',true);p.button.fire('pointerdown',1560);
p.resume(2000);p.frame(2016.667);p.drain(2016.667);
assert.equal(p.clock.ticks,19);assert(!p.i.state.handbrake);assert.equal(p.i.touch.throttle,0); // live controls clear immediately, pending historical ticks remain causal
assert.equal(p.i.history.raw.keys.size,0);
const q=p.clock.ticks;p.frame(2033.334);assert.equal(p.clock.ticks,q+1);assert.equal(p.acc.at(-1)[0],0);assert.equal(p.i.history.raw.touch.throttle,0);
// Gamepad is sampled only at presentation; never backfill a new poll into debt.
const g=make();function gamepad(rt){return {id:'test',connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},(_,i)=>({pressed:i===7&&rt>0,value:i===7?rt:0}))};}
pad=gamepad(1);g.frame(1600);assert(g.acc.every(x=>x[0]===0));g.drain(1600);assert(g.acc.every(x=>x[0]===0));
g.frame(1616.667);assert(g.acc.at(-1)[0]>0);pad=null;
console.log('PASS real raw touch/key/pad timing, quick actions exactly once, pre-pause debt retained, no paused input replay, same fixed physical trajectory across frames');
