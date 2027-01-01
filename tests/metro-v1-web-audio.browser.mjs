// Actual Chromium WebAudio renderer. CHROMIUM_PATH=/tmp/chromium node tests/metro-v1-web-audio.browser.mjs <evidence dir>
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
const output=process.argv[2]||'test-results/metro-v1';await mkdir(output,{recursive:true});
const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'iife',globalName:'Sound',stdin:{resolveDir:root,contents:"export { BusAudio } from './src/audio.js'; export { MetroAudio } from './src/metro/drive_audio.js'; export { install,response,trainTrim } from './src/metro/traction.js'"}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
try{
 const page=await browser.newPage({offline:true});await page.addScriptTag({content:outputFiles[0].text});
 const results=await page.evaluate(async()=>{
  const sr=48000, base={inside:true,motorCar:true,nearBogie:true,tunnel:true,v:75/3.6,Ftr:275000,Fe:0,Fair:0,sourceId:1,dt:1/60,doorState:'closed'};
  const all={};
  function stats(b,start=2.2){
   let sum=0,n=0,peak=0,truePeak=0,dc=0;for(let k=0;k<b.numberOfChannels;k++){
    const x=b.getChannelData(k);for(let i=Math.round(start*b.sampleRate);i<x.length;i++){const v=x[i];if(!Number.isFinite(v))throw Error('nonfinite audio sample');sum+=v*v;dc+=v;n++;peak=Math.max(peak,Math.abs(v));if(i>1&&i<x.length-2){
     // 4x interpolated peak estimate, not a hardware meter
     const a=x[i-1],c=x[i+1],d=x[i+2];for(let j=1;j<4;j++){const t=j*.25;const y=(2*v+(-a+c)*t+(2*a-5*v+4*c-d)*t*t+(-a+3*v-3*c+d)*t*t*t)*.5;truePeak=Math.max(truePeak,Math.abs(y));}
    }}
   }return {rms:Math.sqrt(sum/n),peak,truePeak:Math.max(peak,truePeak),dc:dc/n};
  }
  function graph(duration,mode='v1',sampleRate=sr){
    let seed=123;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const c=new OfflineAudioContext(2,Math.ceil(duration*sampleRate),sampleRate);
    const a=new Sound.BusAudio();a.ctx=c;a._build();a.setMaster(1);a.view.frequency.value=2500;
    const m=new Sound.MetroAudio(a,mode==='stock'?{}:{trainFirst:true});
    if(!m.ok)throw Error('metro graph not available');return {c,a,m};
  }
  async function staticCase(name,opt={},kind='both',mode='v1',fx=false,rate=sr){
   const {c,a,m}=graph(5,mode,rate);
   if(opt.inside===false)a.view.frequency.value=9000;
   if(kind==='motor')a.setEnabled('ambient',false);
   if(kind==='rail')a.setEnabled('engine',false);
   if(kind==='mute')a.setEnabled('master',false);
   Object.defineProperty(c,'state',{value:'running',configurable:true});
   if(opt.pa)a.setNarration(true);
   m.update({...base,...opt});
   if(fx){m.setHorn(true);m.reject();m.doorChime();m.doorThump();m.airRelease(.25);}
   if(opt.dispose){m.dispose();if(m.nodes.length||m.transients.size||m.ok)throw Error('dispose leak');}
   delete c.state;
   const buf=await c.startRendering();all[name]={...stats(buf),whole:stats(buf,0),mode:m.tractionMode,nodes:m.nodes.length,transients:m.transients.size};
   return all[name];
  }
  await staticCase('stock75motor',{},'motor','stock');await staticCase('stock75rail',{},'rail','stock');
  await staticCase('v1_75motor',{},'motor');await staticCase('v1_75rail',{},'rail');
  await staticCase('v1_75both');await staticCase('v1_75coastMotor',{Ftr:0},'motor');await staticCase('v1_75coastRail',{Ftr:0},'rail');
  await staticCase('v1_75regen',{Ftr:0,Fe:240000},'motor');
  await staticCase('v1_10motor',{v:10/3.6},'motor');await staticCase('v1_10light',{v:10/3.6,Ftr:25000},'motor');
  await staticCase('v1_75cab',{cab:true});await staticCase('v1_75trailer',{motorCar:false});await staticCase('v1_75cabMotor',{cab:true},'motor');await staticCase('v1_75trailerMotor',{motorCar:false},'motor');
  await staticCase('v1_120open',{v:120/3.6,tunnel:false});await staticCase('v1_120openMotor',{v:120/3.6,tunnel:false},'motor');
  await staticCase('v1_120coastMotor',{v:120/3.6,tunnel:false,Ftr:0},'motor');
  await staticCase('v1_120openRail',{v:120/3.6,tunnel:false},'rail');await staticCase('v1_120coastRail',{v:120/3.6,tunnel:false,Ftr:0},'rail');
  await staticCase('v1_120tunnel',{v:120/3.6});await staticCase('v1_120platform',{v:120/3.6,inside:false,platform:true,along:18,pan:.4});
  await staticCase('v1_120far',{v:120/3.6,inside:false,platform:true,along:18,k:.01});await staticCase('v1_zeroK',{k:0,platform:true,inside:false});
  await staticCase('v1_masterMute',{},'mute');await staticCase('v1_parkMotor',{v:0,Ftr:0},'motor');await staticCase('v1_parkBoth',{v:0,Ftr:0});
  await staticCase('v1_narrating',{pa:true});await staticCase('v1_alarm',{warn:true});
  await staticCase('v1_fx_max',{v:120/3.6,eb:true,doorsMoving:true,doorState:'opening',doorK:.5},'both','v1',true);
  await staticCase('v1_disposed',{dispose:true,eb:true},'both','v1',true);
  await staticCase('v1_44100',{v:75/3.6},'both','v1',false,44100);
  const {c,a,m}=graph(1);
  const count=m.nodes.length;Sound.install(m,{trainFirst:false});if(m.nodes.length!==count||m.tractionMode!=='v1-train-first')throw Error('duplicate installation');
  Object.defineProperty(c,'state',{value:'running',configurable:true});
  let seed=991, begin=performance.now(),paramCount=0;
  const originalParam=AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime=function(...args){paramCount++;return originalParam.apply(this,args);};
  for(let i=0;i<12780;i++){
    seed=Math.imul(seed,1664525)+1013904223>>>0;const v=seed/4294967296*33.3;
    const st={...base,v,Ftr:i%3===0?0:225000,Fe:i%3===0?180000:0};
    const response=Sound.response(st,!!(i%2));
    if(!response.tones.every(Number.isFinite)||!response.frequencies.every(Number.isFinite))throw Error('bad V1 response');
  }
  const responseMS=performance.now()-begin;
  begin=performance.now();
  for(let i=0;i<1200;i++){
    const coast=i%300>=200, regen=i%300>=250;
    m.update({...base,v:(i%300)/300*33.3,Ftr:coast?0:225000,Fe:regen?180000:0,sourceId:Math.floor(i/600),skip:true});
  }
  const elapsed=performance.now()-begin;AudioParam.prototype.setTargetAtTime=originalParam;const retained=m.nodes.length;m.dispose();delete c.state;await c.startRendering();
  if(count!==retained||m.nodes.length||m.transients.size)throw Error('node leak over 12780 updates');
  async function trace(mode){
   const {c,a,m}=graph(18,mode); const marks=[.2,.5,1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10,10.5,11,11.5,12,12.5,13,13.5,14,14.5,15,15.5,16,16.5,17,17.5];
   const set=t=>{Object.defineProperty(c,'state',{value:'running',configurable:true});const speed=t<8?75*t/8:t<11?75-1*(t-8):Math.max(0,72-(t-11)*12);const Ftr=t<8?225000:0,Fe=t>=11&&speed>3?175000:0;m.update({...base,v:speed/3.6,Ftr,Fe,Fair:t>=16?120000:0,tunnel:t<10,doorState:t>17?'opening':'closed',doorsMoving:t>17,doorK:t>17?.5:0,skip:true});delete c.state;};
   set(0);const susp=marks.map(t=>c.suspend(t));const running=c.startRendering();
   for(let i=0;i<marks.length;i++){await susp[i];set(marks[i]);await c.resume();}
   const b=await running;const raw=new Uint8Array(44+b.length*4),view=new DataView(raw.buffer);const text=(o,s)=>{for(let i=0;i<s.length;i++)raw[o+i]=s.charCodeAt(i);};
   text(0,'RIFF');view.setUint32(4,raw.length-8,true);text(8,'WAVE');text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,b.sampleRate,true);view.setUint32(28,b.sampleRate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,raw.length-44,true);
   const left=b.getChannelData(0),right=b.getChannelData(1);for(let i=0;i<b.length;i++){view.setInt16(44+4*i,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);view.setInt16(46+4*i,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);}
   if(stats(b,0).truePeak>=1)throw Error('clipped trace '+mode);
   let binary='';for(let i=0;i<raw.length;i+=16384)binary+=String.fromCharCode(...raw.subarray(i,i+16384));
   return {stats:stats(b,0),wav:btoa(binary)};
  }
  return {cases:all,perf:{responseSamples:12780,responseMS,stressUpdates:1200,elapsedMs:elapsed,paramCount,nodes:count,retained},traceV1:await trace('v1'),traceStock:await trace('stock')};
 });
 const cases=results.cases;
 const db=(a,b)=>20*Math.log10(Math.max(a,1e-20)/Math.max(b,1e-20));
 const metrics={
   motorToRail75dB:db(cases.v1_75motor.rms,cases.v1_75rail.rms),
   coast75dB:db(cases.v1_75coastMotor.rms,cases.v1_75motor.rms),
   coast120dB:db(cases.v1_120coastMotor.rms,cases.v1_120openMotor.rms),
   railCoast120dB:db(cases.v1_120coastRail.rms,cases.v1_120openRail.rms),
   motorToRailStock75dB:db(cases.stock75motor.rms,cases.stock75rail.rms),
 };
 const log={cases,metrics,perf:results.perf,traceV1:results.traceV1.stats,traceStock:results.traceStock.stats};
 await writeFile(output+'/web-audio.json',JSON.stringify(log,null,2));
 for(const [key,r] of [['metro-v1-train-first',results.traceV1],['metro-stock',results.traceStock]])await writeFile(output+'/'+key+'.wav',Buffer.from(r.wav,'base64'));
 console.log(JSON.stringify(log,null,2));
 assert(cases.v1_75motor.rms>cases.stock75motor.rms);
 assert(cases.v1_75regen.rms>cases.v1_75coastMotor.rms*2);
 assert(cases.v1_10motor.rms>cases.v1_10light.rms);
 assert(cases.v1_75motor.rms>cases.v1_75trailerMotor.rms);
 assert(cases.v1_masterMute.rms<1e-6&&cases.v1_zeroK.rms<1e-6&&cases.v1_disposed.rms<1e-6);
 assert(cases.v1_parkMotor.rms<1e-6);
 assert(Math.abs(metrics.railCoast120dB)<.2);
 assert(metrics.coast120dB<-12);
 assert(Object.values(cases).filter(v=>v.mode==='v1-train-first').every(v=>v.whole.truePeak<1));
 assert(results.traceV1.stats.truePeak<1);
 console.log('PASS: V1 WebAudio, coasting, isolation, alerts, source, headroom & trace');
} finally {await browser.close();}
