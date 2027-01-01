// Real Chromium WebAudio. Reference trajectories are optional user-supplied
// numeric physical states, never audio samples. Generates fresh runtime audio.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname),out=resolve(process.env.OUT||'test-results/bus-v3');
mkdirSync(out,{recursive:true});
const baseline=process.env.BASELINE,renderOld=process.env.RENDER_OLD==='1', keys=process.env.KEYS?.split(',')||['b12','e12','b8','e10','b18','b10','t12','h12','d11','c12','r10'];
if(renderOld&&!baseline)throw Error('RENDER_OLD requires BASELINE');
const source=process.env.PEDALS?JSON.parse(readFileSync(process.env.PEDALS,'utf8')).cases:null;
const make=async (r,name)=>{const {outputFiles}=await build({absWorkingDir:r,bundle:true,write:false,format:'iife',globalName:name,stdin:{resolveDir:r,contents:"export {BusAudio} from './src/audio.js';export {BUS_TYPES} from './src/vehicles.js';export {BusPhysics} from './src/physics.js';"+(name==='Next'?"export {BusV3Voice,BusV3BrakeRelease,busV3Input,busV3Controls} from './src/bus_v3_audio.js';export {BUS_V3_PROFILES} from './src/bus_v3_profiles.js';":"")}});return outputFiles[0].text};
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
function wav(result){const x=Buffer.from(result.data,'base64'),h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(x.length+36,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(result.rate,24);h.writeUInt32LE(result.rate*2,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(x.length,40);return Buffer.concat([h,x])}
try{
 const page=await browser.newPage({offline:true});
 await page.route('http://localhost:8127/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Bus V3 realtime graph verification</title>'}));await page.goto('http://localhost:8127/');
 await page.addScriptTag({content:await make(root,'Next')});
 if(baseline)await page.addScriptTag({content:await make(resolve(baseline),'Prev')});
 const report=[];
 for(const key of keys){
   const result=await page.evaluate(async ({key,source,old})=>{
    const rate=48000,dt=1/60,sec=old?26:26, n=sec*rate, api=old?Prev:Next;
    let seed=249145;Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const c=new OfflineAudioContext(1,n,rate);let now=0;Object.defineProperty(c,'currentTime',{get:()=>now,configurable:true});Object.defineProperty(c,'state',{value:'running',configurable:true});
    const a=new api.BusAudio();a.ctx=c;a._build();a.setMaster(1);a.setVolume('ambient',1);a.setVolume('engine',1);
    const T=api.BUS_TYPES[key];a.selectVehicleSound(T,0);const P=new api.BusPhysics(T);P.speed=4.15;
    const events=[],samples=[],p=source?.samples,lim=source?.limit;let peakDrive=0,maxNodes=0,updateSum=0,lastRelease=0,oldClip=0;
    const t0=performance.now();
    for(let i=0;i<sec/dt;i++){
      now=i*dt;
      let s={bus:true,ready:true,drive:T.drive,soundProfile:T.soundProfile,vehicleKey:T.key,vehicleUnit:'verification',wheelRadius:T.wheelRadius,gearRatio:T.gearRatio||12,doorDt:dt,inside:now<18||now>=20,raining:now>20&&now<23};
      if(i<(p?.length||0)){const q=p[i];s={...s,speed:q[1],motorRpm:q[2],driveForce:q[4],maxDriveForce:lim,motorLoad:q[4]/lim||-q[5],regen:q[5],brakeForce:0,brakePressure:0};P.speed=q[1];}
      else{
        // Actual physics from last trace point, with service stop, hold and
        // release; open/close/turn indicator/horn use the production API.
        const x=now-16,brake=x<0?0:x<4.3?.82:x<5?.82:0;
        const throttle=x<0?(now<5?.28:now<8?.94:now<11?0:.8):0;
        P.step(dt,{gear:'D',throttle,brake,doors:now>22&&now<23.3},{grip:1,loadMass:500});
        s={...s,speed:P.speed,motorRpm:P.motorRpm,driveForce:P.driveForce,maxDriveForce:P.maxForce,motorLoad:P.motorLoad,regen:P.regen,brakeForce:P.brakeForce,maxBrakeForce:P.maxBrakeDecel*P.mass,brakePressure:P._brk,brakeEffort:brake,tractionEffort:throttle,doorProgress:now>=22&&now<23.3?1:0,doorsMoving:false};
      }
      if(i===22*60){a.playDoorOpen();events.push('door-open')}
      if(i===23.3*60){a.playDoorClose();events.push('door-close')}
      if(i===24*60){a.playHorn(true);events.push('horn')}
      if(i===Math.round(24.35*60))a.playHorn(false);
      a.update(s);
      const v=a._v3Voice;if(v){maxNodes=Math.max(maxNodes,v.nodes.length);updateSum=v.updates;if(v.releases!==lastRelease){events.push('release:'+now.toFixed(3));lastRelease=v.releases}}
      if(i%30===0)samples.push({t:now,v:s.speed,force:s.driveForce,load:s.motorLoad,regen:s.regen,active:v?.controls.active??0,fast:v?.controls.fast,held:v?.controls.held,releases:v?.releases??0});
    }
    const scheduleMs=performance.now()-t0;
    delete c.currentTime;delete c.state;
    const t1=performance.now(),data=(await c.startRendering()).getChannelData(0),renderMs=performance.now()-t1;
    let peak=0,clip=0,total=0;const pcm=new Int16Array(data.length),windows={light:[2.55,4.3],heavy:[6.6,8.82],off:[9.75,10.88],again:[11.68,12.73],release:[15.15,15.86],rest:[21.1,21.9],door:[22,23.9],horn:[24,24.4]};
    const rms={};for(const [k,[lo,hi]] of Object.entries(windows)){let sum=0,peak=0,n=0;for(let j=Math.round(lo*rate);j<hi*rate;j++){sum+=data[j]**2;peak=Math.max(peak,Math.abs(data[j]));n++}rms[k]={rms:Math.sqrt(sum/n),peak}}
    for(let i=0;i<data.length;i++){const z=data[i];if(!Number.isFinite(z))throw Error('nonfinite audio');peak=Math.max(peak,Math.abs(z));clip+=Math.abs(z)>=1;total+=z*z;pcm[i]=Math.round(Math.max(-1,Math.min(1,z))*32767)}
    let str='';const bytes=new Uint8Array(pcm.buffer);for(let i=0;i<bytes.length;i+=22000)str+=String.fromCharCode(...bytes.subarray(i,i+22000));
    return {key,old,rate,n,peak,clip,rmsTotal:Math.sqrt(total/data.length),rms,events,samples,maxNodes,updateSum,scheduleMs,renderMs,data:btoa(str),selected:!!a._v3Voice};
   },{key,source:source?.[key]||null,old:renderOld});
   const {data,...m}=result;report.push(m);
   if(process.env.SAMPLES==='1'||['b12','b8','b18','t12','h12'].includes(key))writeFileSync(out+'/'+key+(renderOld?'-0105.wav':'-V3.wav'),wav(result));
   console.log(JSON.stringify({key,peak:m.peak,clip:m.clip,rms:m.rmsTotal,light:m.rms.light.rms,heavy:m.rms.heavy.rms,coast:m.rms.off.rms,rest:m.rms.rest.rms,events:m.events,nodes:m.maxNodes,updates:m.updateSum,scheduleMs:m.scheduleMs,renderMs:m.renderMs}));
   if(renderOld)assert(!m.selected&&m.peak>.015,key+' original graph');else{assert(m.selected&&m.updateSum>200&&m.updateSum<=700,key+' active graph cadence');assert(m.peak>.015&&m.clip===0,key+' peak/clipping '+m.peak);}
 }
 writeFileSync(out+(renderOld?'/old-bus-render.json':'/bus-v3-render.json'),JSON.stringify(report,null,2));
 console.log('PASS all chosen vehicle output finite, distinct model graph, no clip');
}finally{await browser.close()}
