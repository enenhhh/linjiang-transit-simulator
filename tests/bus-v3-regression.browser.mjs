// Verify old six-metre V5 and non-bus code paths sample-for-sample, plus
// real WebAudio node lifetime and V3 force/release laws.
import assert from 'node:assert/strict';import {build} from 'esbuild';import {chromium} from 'playwright';import {resolve} from 'node:path';import {mkdirSync,writeFileSync} from 'node:fs';
const root=resolve(new URL('..',import.meta.url).pathname),base=resolve(process.env.BASELINE||process.argv[2]),out=resolve(process.env.OUT||'test-results/bus-v3');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
try{
 const page=await browser.newPage({offline:true});await page.route('http://localhost:8129/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Audio lifecycle verify</title>'}));await page.goto('http://localhost:8129/');
 for(const [dir,name] of [[base,'Prev'],[root,'Next']]){
  const {outputFiles}=await build({absWorkingDir:dir,bundle:true,write:false,format:'iife',globalName:name,logLevel:'silent',stdin:{resolveDir:dir,contents:"export {BusAudio} from './src/audio.js';export {loadCompactV5Bank} from './src/compact_v5_bank.js';export {CITY_ELECTRIC_6M} from './src/city_electric_6m.js';"+(name==='Next'?"export {BusV3Voice,BusV3BrakeRelease,busV3Input,busV3Controls,busV3Key} from './src/bus_v3_audio.js';export {BUS_V3_PROFILES,BUS_V3_BY_DRIVE} from './src/bus_v3_profiles.js';":"")}});
  await page.addScriptTag({content:outputFiles[0].text});
 }
 const result=await page.evaluate(async()=>{
   async function render(api,kind){
    let seed=91823;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const fs=44100,sec=3,c=new OfflineAudioContext(1,fs*sec,fs);let now=0;Object.defineProperty(c,'currentTime',{get:()=>now,configurable:true});Object.defineProperty(c,'state',{value:'running',configurable:true});
    const a=new api.BusAudio();a.ctx=c;a._build();
    const T=api.CITY_ELECTRIC_6M,compact=kind==='V5';
    if(compact){a._v4Bank=await api.loadCompactV5Bank(c);a._v5Ready=true;a.selectVehicleSound(T,0);}
    for(let i=0;i<150;i++){now=i/50;const speed=now<1?now*3+2:5,drive=compact?T.drive:'ev',load=now<1?.65:now<2?0:-.25;
     a.update({bus:compact,drive,soundProfile:compact?T.soundProfile:undefined,speed,motorRpm:speed/(compact?T.wheelRadius:.36)*12*60/(2*Math.PI),motorLoad:load,regen:load<0?.25:0,inside:true,ready:true,doorDt:1/50,doorProgress:0,tractionEffort:Math.max(0,load)});
    }
    const active=!!a._v3Voice,bank=Object.keys(a._v4Bank||{}).length;delete c.state;delete c.currentTime;
    const d=(await c.startRendering()).getChannelData(0);return {active,bank,d};
   }
   const compare={};for(const k of ['V5','car']){const a=await render(Prev,k),b=await render(Next,k);let max=0,rms=0,peak=0;for(let i=0;i<a.d.length;i++){max=Math.max(max,Math.abs(a.d[i]-b.d[i]));rms+=b.d[i]**2;peak=Math.max(peak,Math.abs(b.d[i]));}compare[k]={samples:a.d.length,maxDelta:max,rms:Math.sqrt(rms/a.d.length),peak,baselineBank:a.bank,newBank:b.bank,v3:b.active};}
   const p=Next.BUS_V3_PROFILES.b12,inp=Next.busV3Input({bus:true,speed:10,driveForce:0,maxDriveForce:27000,motorLoad:.9,tractionEffort:1},p);
   let control={};for(let j=0;j<50;j++)control=Next.busV3Controls(inp,control,.04,p);
   const zero=control.active;
   const x=Next.busV3Input({bus:true,speed:10,driveForce:27000,maxDriveForce:27000,regen:0},p);
   const first=Next.busV3Controls(x,{},.04,p);let heavy=first;for(let j=0;j<50;j++)heavy=Next.busV3Controls(x,heavy,.04,p);
   let coast=heavy;for(let j=0;j<50;j++)coast=Next.busV3Controls(inp,coast,.04,p);
   const br=new Next.BusV3BrakeRelease(),ev=[];
   for(let t=0;t<200;t++){const now=t/60, speed=t<40?5:t<95?5*(95-t)/55:0,pressure=t<40?0:t<150?.7:0;if(br.step({bus:true,v:speed,pressure,brake:pressure},now))ev.push(now);}
   for(let t=200;t<260;t++)if(br.step({bus:true,v:t%2?.02:0,pressure:0,brake:0},t/60))ev.push(t/60);
   const c=new AudioContext();await c.resume();const a=new Next.BusAudio();a.ctx=c;a._build();let pool=[],nodeMax=0,buildMs=0;
   for(let i=0;i<12;i++){const k=Object.keys(Next.BUS_V3_PROFILES)[i%11],drive=Object.keys(Next.BUS_V3_BY_DRIVE).find(d=>Next.BUS_V3_BY_DRIVE[d]===k),t0=performance.now();a.update({vehicleKey:k,vehicleUnit:i,bus:true,drive,speed:7,motorLoad:.5,ready:true,inside:true});const voice=a._v3Voice;buildMs+=performance.now()-t0;pool.push(voice);nodeMax=Math.max(nodeMax,voice.nodes.length);a.update({bus:false,speed:0});}
   await new Promise(r=>setTimeout(r,220));const released=pool.every(v=>v.stopped&&v.disconnected&&v.nodes.length===0&&v.sources.length===0);a.clearScene();await c.close();
   return {compare,controls:{zero,first:first.fast,heavy:heavy.heavy,coast:coast.active,stageEnergy:heavy.weights.reduce((n,v)=>n+v*v,0)},brakeEvents:ev,lifecycle:{created:pool.length,released,remaining:!!a._v3Voice,nodeMax,avgBuildMs:buildMs/pool.length}};
 });
 console.log(JSON.stringify(result,null,2));writeFileSync(out+'/bus-v3-regression.json',JSON.stringify(result,null,2));
 for(const k of ['V5','car']){assert(result.compare[k].maxDelta<1e-6,k+' baseline sample mismatch');assert(!result.compare[k].v3)}
 assert.equal(result.compare.V5.newBank,27);assert.equal(result.controls.zero,0);assert(result.controls.heavy>.98&&result.controls.coast<1e-6&&Math.abs(result.controls.stageEnergy-1)<1e-10);assert.equal(result.brakeEvents.length,1);assert(result.lifecycle.released&&!result.lifecycle.remaining);
 console.log('PASS V5, car, force, brake-release, disposal');
}finally{await browser.close()}
