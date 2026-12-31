// Test only the shared V4 math. No samples, IR, audio files or measured spectra.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {CompactV4Voice,V4_SYNTH_PROFILE} from '../src/compact_v4_engine.js';
const base=process.env.V4_BASELINE?await import(pathToFileURL(resolve(process.env.V4_BASELINE)).href):null;
const bed=['idle','road','roll','trim','wind'],motor=['gear','drive','sweep','fast','overtone'];
function fakeVoice(C,synthetic){
 const row=Object.create(C.prototype),values=new Map();
 const p=k=>({setTargetAtTime(v,t,tau){assert(Number.isFinite(v)&&Number.isFinite(t)&&tau>0);values.set(k,[v,t,tau])}});
 Object.assign(row,{synthetic,bank:synthetic?V4_SYNTH_PROFILE:{},c:{currentTime:0},seed:24681357,variation:{},env:{surface:.5,wind:.5,fan:.5},prev:null,pull:0,regen:0,lastAir:-Infinity,armed:true,turn:false,seq:0,next:0,filters:{},loops:{},event(){},play(){}});
 for(const k of bed){row.filters[k]=p(k+':db');row.loops[k]=[null,p(k+':gain')]}
 for(const k of motor)row.loops[k]=[p(k+':rate'),p(k+':gain')];
 return {row,values}
}
const sim=fakeVoice(CompactV4Voice,true),ref=fakeVoice(base?.CompactV4Voice||CompactV4Voice,false);
let equal=0;const summary={launch:[],coast:[],regen:[],fast:[],idle:[]};
for(let i=0;i<2400;i++){
 const t=i/50,cycle=(t%24),v=cycle<2?0:cycle<12?(cycle-2)*6.3:cycle<17?63:cycle<23?(23-cycle)*10.5:0;
 const a=cycle>=2&&cycle<12?.94:cycle>=12&&cycle<17?0:cycle>=17&&cycle<23?-.93:0;
 const input={surface:.5+.3*Math.sin(t/4),wind:.5+.3*Math.cos(t/6),fan:.65};
 for(const q of [sim,ref]){q.row.environment(input);q.row.update(v,a,false,t)}
 assert.deepEqual(sim.values,ref.values);assert.equal(sim.values.size,20);
 equal+=sim.values.size;
 const gear=sim.values.get('gear:rate')[0];
 assert.equal(gear,Math.max(.12,46*v/1504));
 if(v===0)for(const k of motor)assert.equal(sim.values.get(k+':gain')[0],0);
 if(i%100===0){
 const phase=v===0?'idle':a>0?'launch':a<0?'regen':v>40?'fast':'coast';
 summary[phase].push({time:t,kmh:v,effort:a,gearRate:gear,gearGain:sim.values.get('gear:gain')[0],driveGain:sim.values.get('drive:gain')[0],roadGain:sim.values.get('road:gain')[0]})
 }
}
console.log(JSON.stringify({frames:2400,compared:equal,independent3107Baseline:!!base,summary},null,2));
