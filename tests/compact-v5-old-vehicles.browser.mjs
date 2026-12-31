import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {resolve} from 'node:path';
const base=resolve(process.env.PERF_BASELINE||process.argv[2]),next=resolve(new URL('../',import.meta.url).pathname);
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await b.newPage();await p.context().setOffline(true);
 for(const [r,name] of [[base,'Prev'],[next,'Next']]){
 const {outputFiles}=await build({absWorkingDir:r,bundle:true,write:false,format:'iife',globalName:name,stdin:{resolveDir:r,contents:"export {BusAudio,DRIVE_SOUND,BUS_SOUND} from './src/audio.js'; export {BUS_TYPES} from './src/vehicles.js';"}});
 await p.addScriptTag({content:outputFiles[0].text});}
 const result=await p.evaluate(async()=>{
  async function render(api,key,kind){
   const seed0=143991;let seed=seed0;
   Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
   const c=new OfflineAudioContext(1,44100*2.5,44100);Object.defineProperty(c,'state',{value:'running',configurable:true});
   const a=new api.BusAudio();a.ctx=c;a._build();
   const type=api.BUS_TYPES[key],drive=type.drive,soundProfile=type.soundProfile; a.selectVehicleSound?.(type,kind==='close'?1:0);
   a.update({bus:true,ready:true,drive,soundProfile,doorProgress:kind==='close'?1:0,doorDt:1/60,speed:kind==='drive'?8:0,motorLoad:kind==='drive'?.45:0,motorRpm:kind==='drive'?1833:0,inside:true,doorsMoving:false,regen:0});
   if(kind==='close'){a.playDoorClose();if(soundProfile){a.update({bus:true,ready:true,drive,soundProfile,speed:0,motorRpm:0,inside:true,doorProgress:.98,doorDt:1/60,doorsMoving:true});}}
   if(kind==='horn')a.playHorn(true);
   delete c.state;
   const buf=await c.startRendering(),d=buf.getChannelData(0);let h=2166136261,rms=0,peak=0;
   const raw=new Uint32Array(d.buffer);for(let i=0;i<d.length;i++){h=Math.imul(h^raw[i],16777619)>>>0;rms+=d[i]*d[i];peak=Math.max(peak,Math.abs(d[i]));}
   return {drive,hash:h.toString(16),rms:Math.sqrt(rms/d.length),peak,raw:d};
  }
  const vals={};
  for(const key of ['b8','e10'])for(const kind of ['drive','close','horn']){{const x=await render(Prev,key,kind),y=await render(Next,key,kind);let maxDelta=0,ss=0,n=x.raw.length;for(let i=0;i<n;i++){let d=x.raw[i]-y.raw[i];maxDelta=Math.max(maxDelta,Math.abs(d));ss+=d*d;}delete x.raw;delete y.raw;vals[key+'_'+kind]=[x,y,{n,maxDelta,rmsDelta:Math.sqrt(ss/n)}];}}
  return vals;
 });
 console.log(JSON.stringify(result,null,2));
 for(const [key,v] of Object.entries(result)){
   assert(v[2].maxDelta<1e-6,key+JSON.stringify(v[2]));
   assert(v[1].rms>0&&Number.isFinite(v[1].peak),key);
 }
 console.log('PASS: 8m and 10.5m traction, door and horn default samples unchanged within 1e-6 pointwise.');
}finally{await b.close()}
