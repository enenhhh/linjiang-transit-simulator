// Independent native WebAudio cold-path and output parity test.
// Usage: node tests/bus-v3-phase-cache.browser.mjs /path/to/old
import {chromium} from 'playwright';import {build} from 'esbuild';import {resolve} from 'node:path';import {writeFileSync} from 'node:fs';import assert from 'node:assert/strict';
const roots=[resolve(process.argv[2]),resolve(new URL('..',import.meta.url).pathname)];
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try{
 const p=await browser.newPage({offline:true});await p.route('http://localhost/**',r=>r.fulfill({body:'<html></html>',contentType:'text/html'}));await p.goto('http://localhost/');
 for(let i=0;i<2;i++){const root=roots[i],r=await build({absWorkingDir:root,bundle:true,format:'iife',globalName:'Variant'+i,logLevel:'silent',write:false,stdin:{resolveDir:root,contents:"export {BusAudio} from './src/audio.js';export {BUS_V3_PROFILES} from './src/bus_v3_profiles.js';export {BUS_TYPES} from './src/vehicles.js';"}});await p.addScriptTag({content:r.outputFiles[0].text});}
 const result=await p.evaluate(async()=>{
  const keys=Object.keys(Variant1.BUS_V3_PROFILES);
  const out=[];
  async function render(api,key,fs){
    let seed=253745;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const ctx=new OfflineAudioContext(1,fs*3,fs); let now=0;
    Object.defineProperty(ctx,'currentTime',{get:()=>now,configurable:true});Object.defineProperty(ctx,'state',{value:'running',configurable:true});
    const a=new api.BusAudio();a.ctx=ctx;a._build();
    const f=ctx.createPeriodicWave.bind(ctx);let calls=0,cost=0;ctx.createPeriodicWave=(...args)=>{calls++;const start=performance.now();const wave=f(...args);cost+=performance.now()-start;return wave;};
    const type=api.BUS_TYPES[key],s={bus:true,ready:true,vehicleKey:key,drive:type.drive,vehicleUnit:'compare',inside:true};
    for(let i=0;i<150;i++){now=i/50;a.update({...s,speed:2+now*4,motorLoad:now<1?.8:now<2?0:-.6,regen:now>2?.6:0,inside:now<2.4});}
    const nodes=a._v3Voice.nodes.length,voice=a._v3Voice;
    delete ctx.currentTime;delete ctx.state;
    const buf=await ctx.startRendering();return {calls,cost,nodes,voiceUpdates:voice.updates,pcm:buf.getChannelData(0)};
  }
  for(const fs of [44100,48000])for(const key of keys){
   const a=await render(Variant0,key,fs),b=await render(Variant1,key,fs);
   let delta=0,peak=0,clips=0,square=0,signal=0;for(let i=0;i<a.pcm.length;i++){delta=Math.max(delta,Math.abs(a.pcm[i]-b.pcm[i]));square+=(a.pcm[i]-b.pcm[i])**2;signal+=b.pcm[i]**2;peak=Math.max(peak,Math.abs(b.pcm[i]));clips+=Math.abs(b.pcm[i])>=1;}
   const {pcm:pa,...A}=a,{pcm:pb,...B}=b;out.push({key,fs,n:pa.length,delta,peak,clips,diffRms:Math.sqrt(square/pa.length),signalRms:Math.sqrt(signal/pa.length),A,B});
  }
  const aa0=await render(Variant0,"b12",44100),aa1=await render(Variant0,"b12",44100);let aaDelta=0,aaRms=0;for(let i=0;i<aa0.pcm.length;i++){const d=aa1.pcm[i]-aa0.pcm[i];aaDelta=Math.max(aaDelta,Math.abs(d));aaRms+=d*d;}const nativeRepeat={aaDelta,aaRms:Math.sqrt(aaRms/aa0.pcm.length)}; const probe=new OfflineAudioContext(3,4410,44100),merger=probe.createChannelMerger(3);
  merger.connect(probe.destination);
  const phase=.38,makeWave=()=>probe.createPeriodicWave(new Float32Array([0,Math.sin(phase)]),new Float32Array([0,Math.cos(phase)]),{disableNormalization:true}),shared=makeWave();
  for(let i=0;i<3;i++){const osc=probe.createOscillator();osc.setPeriodicWave(i===0?makeWave():shared);osc.frequency.setValueAtTime(13,0);osc.frequency.linearRampToValueAtTime(147,.1);osc.connect(merger,0,i);osc.start();}
  const test=await probe.startRendering(),first=test.getChannelData(0),second=test.getChannelData(1),third=test.getChannelData(2);let probeDelta=0;
  for(let i=0;i<first.length;i++)probeDelta=Math.max(probeDelta,Math.abs(first[i]-second[i]),Math.abs(second[i]-third[i]));
  const context=new AudioContext();await context.resume();const a=new Variant1.BusAudio();a.ctx=context;a._build();
  const f=context.createPeriodicWave.bind(context);let calls=0;context.createPeriodicWave=(...args)=>{calls++;return f(...args)};
  const history=[];
  for(const key of [...keys,...keys]){const type=Variant1.BUS_TYPES[key],before=calls;a.update({bus:true,ready:true,vehicleKey:key,drive:type.drive,vehicleUnit:'pool',speed:5,motorLoad:.6});const voice=a._v3Voice;history.push({key,calls:calls-before,voice});a.clearScene();}
  await new Promise(r=>setTimeout(r,500));const released=history.every(x=>x.voice.stopped&&x.voice.disconnected&&x.voice.nodes.length===0&&x.voice.sources.length===0);
  await context.close();return {out,nativeRepeat,probeDelta,repeat:history.map(({key,calls})=>({key,calls})),released};
 });
 console.log(JSON.stringify(result,null,2));if(process.env.OUT)writeFileSync(process.env.OUT,JSON.stringify(result,null,2));
 for(const t of result.out){assert(t.delta<.00003&&t.diffRms<5e-6&&t.diffRms/t.signalRms<.0002,JSON.stringify(t));assert.equal(t.A.nodes,t.B.nodes);assert.equal(t.A.voiceUpdates,t.B.voiceUpdates);assert(t.B.calls<t.A.calls);assert.equal(t.clips,0);}
 assert.equal(result.probeDelta,0);assert(result.released);assert(result.repeat.slice(result.repeat.length/2).every(x=>x.calls===0));
 console.log('PASS real wave output and native table count, context reuse and disposal');
}finally{await browser.close()}
