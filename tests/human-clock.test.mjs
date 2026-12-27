import assert from 'node:assert/strict';
import {SimTickClock,SIM_DT} from '../src/sim_tick_clock.js';
const one=hz=>{const clock=new SimTickClock(),ch=[];for(let i=0;i<6*hz;++i)clock.advance(1/hz,dt=>ch.push(dt));return [clock.ticks,ch.length,ch.every(x=>x===SIM_DT),clock.pendingSeconds];};
for(const hz of [10,24,30,60,120,144]){const [ticks,n,ok,remain]=one(hz);assert.equal(ticks,360);assert.equal(n,360);assert(ok&&remain<1e-8);}
const clock=new SimTickClock();let n=0;clock.advance(.5,()=>{++n;});assert.equal(n,6);assert(Math.abs(clock.pendingSeconds-.4)<1e-8);clock.advance(0,()=>false);assert.equal(n,6);
for(let i=0;i<6;i++)clock.advance(0,()=>{++n;});assert.equal(n,30);assert(clock.pendingSeconds<1e-8);clock.advance(Infinity,()=>{throw Error()});clock.advance(NaN,()=>{throw Error()});
let calls=0;clock.advance(.1,()=>++calls<=2);assert.equal(clock.lastSteps,2);assert(clock.pendingSeconds>.06);clock.advance(0,()=>{++n;});assert.equal(clock.ticks,36);
console.log('60Hz fixed clock: 10/24/30/60/120/144 render rates, budget 6, complete active-time debt, paused step, resume and invalid deltas OK.');
