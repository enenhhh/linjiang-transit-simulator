// Real Chromium WebAudio of original V5 formula-only sound bank.
// This test generates all 27 sounds without input files or network.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=process.env.OUT||'../evidence/audio';
mkdirSync(out,{recursive:true});
const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'iife',globalName:'Sound',
 stdin:{resolveDir:root,contents:"export {BusAudio} from './src/audio.js';export {CompactV4Voice,loadCompactV4Bank,V4DoorProgress,prepareV4} from './src/compact_v4_engine.js';export {loadCompactV5Bank,isCompactV5Bank} from './src/compact_v5_bank.js';export {BusPhysics} from './src/physics.js';export {CITY_ELECTRIC_6M} from './src/city_electric_6m.js';"}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']});
const wav=(r)=>{const raw=Buffer.from(r.data,'base64'),h=Buffer.alloc(44);
 h.write('RIFF');h.writeUInt32LE(raw.length+36,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(r.channels,22);h.writeUInt32LE(r.rate,24);h.writeUInt32LE(r.rate*r.channels*2,28);h.writeUInt16LE(r.channels*2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(raw.length,40);assert.equal(raw.length,r.n*r.channels*2);return Buffer.concat([h,raw]);};
try{
 const page=await browser.newPage();
 // A fulfilled loopback page provides a secure context without a server or a network request.
 await page.route('http://localhost:8123/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>Audio verification</body></html>'}));
 await page.goto('http://localhost:8123/');await page.addScriptTag({content:outputFiles[0].text});
 const local=null;
 for(const style of (process.env.STYLES?.split(',')||['reference','game','door'])){
  const r=await page.evaluate(async({style,local})=>{
   let now=0,seed=24681357,events=[],trace=[],worklet=false;Math.random=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
   const rate=48000,secs=style==='reference'?48:style==='game'?38:11,c=new OfflineAudioContext(1,rate*secs,rate);

   await Sound.prepareV4(c);
   let decoded=0;c.decodeAudioData=()=>{decoded++;throw Error('unexpected media decode')};
   const p=Sound.loadCompactV5Bank(c);if(p!==Sound.loadCompactV5Bank(c))throw Error('V5 generation not shared');
   const t0=performance.now(),bank=await p;const bankMs=performance.now()-t0;
   if(!Sound.isCompactV5Bank(bank)||decoded)throw Error('not generated V5');
   const v5Keys=Object.keys(bank);
   if(style==='reference'){
    const v=new Sound.CompactV4Voice(c,bank,c.destination,24681357);
    worklet=!!v.noise;
    // Exact originally supplied 360m normal trajectory and feature controls.
    for(let j=0;j<secs*40;j++){
     const t=j/40,x=t-3,y=x-12,z=y-18,top=43.2,up=12,down=12;
     let speed=0,effort=0,d=0;
     if(x>0&&y<0){speed=top*x/up;effort=.56;d=speed*x/2}
     else if(y>=0&&z<0){const w=Math.PI/9,amp=1.4;speed=top+amp*Math.sin(y*w);effort=Math.max(0,.16+amp*w*Math.cos(y*w)/6);d=top*(up/2+y)+amp*(1-Math.cos(y*w))/w}
     else if(z>=0){const q=Math.min(1,z/down);speed=top*(1-q);effort=q===1?0:-.54;d=top*(up/2+18+down*(q-q*q/2))}
     d/=3.6;
     v.environment({surface:d>96&&d<168?.77:.43,wind:d>190&&d<285?.69:.46,fan:.5});v.update(speed,effort,false,t);
    }
    const g=v.output.gain;g.setValueAtTime(0,0);g.linearRampToValueAtTime(1,.15);g.setValueAtTime(1,47.5);g.linearRampToValueAtTime(0,48);
   }else{
    Object.defineProperty(c,'currentTime',{get:()=>now,configurable:true});Object.defineProperty(c,'state',{value:'running',configurable:true});
    const a=new Sound.BusAudio();a.ctx=c;a._build();a._v4Bank=bank;a._v5Ready=true;a.setMaster(.8);a.setVolume('engine',.8);a.setVolume('ambient',.6);
    const T=Sound.CITY_ELECTRIC_6M,P=new Sound.BusPhysics(T),dt=.02;
    a.selectVehicleSound(T,0);const voice=a._activateV4(0);worklet=!!voice.noise;
    const play=a._v4Door.part.bind(a._v4Door);a._v4Door.part=(...x)=>{events.push({name:x[0],t:x[1],progress:a._v4Door.progress,tail:!!x[4]});return play(...x)};
    const event=voice.event.bind(voice);voice.event=(...x)=>{events.push({name:x[0],t:x[1]});return event(...x)};
    const clamp=x=>Math.max(0,Math.min(1,x)),doorAt=(t,open,d,close,dc)=>clamp((t-open)/d)-clamp((t-close)/dc);
    for(let i=0;i<secs/dt;i++){
     now=i*dt;let door=0,throttle=0,brake=0,inside=true,indicator=false;
     if(style==='game'){
      door=doorAt(now,2.2,1/1.4,5.1,1/1.4)+clamp((now-34.5)/(1/1.4));
      if(now>=6.5&&now<18)throttle=.74;
      if(now>=22&&now<23)brake=.42;
      if(now>=23&&now<29)brake=.94;
      indicator=now>=7&&now<9?'left':false;
      if(i===Math.round(32/dt))a.playHorn(true);
      if(i===Math.round(32.3/dt))a.playHorn(false);
     }else{
      // Normal AI open/close, partial reopening and a freeze before closing.
      door=doorAt(now,.5,1.8,3.4,1.8)+.65*clamp((now-6)/1.17)-.35*clamp((now-7.5)/.63)+.35*clamp((now-8.25)/.63)-.65*clamp((now-9.5)/1.17);
     }
     P.step(dt,{throttle,brake,gear:'D',doors:door>.01},{grip:1,loadMass:540});
     a.update({bus:true,drive:T.drive,soundProfile:T.soundProfile,speed:P.speed,motorLoad:P.motorLoad,motorRpm:P.motorRpm,regen:P.regen,tractionEffort:throttle,brakeEffort:brake,
      ready:true,inside,doorProgress:door,doorDt:dt,doorsMoving:door>.01&&door<.99,indicator,indicatorBlink:Math.floor(now/.38)%2===1,rough:now>14&&now<19});
     if(i%25===0)trace.push({t:now,kmh:P.speed*3.6,effort:a._v4Effort,p:door,active:!!a._v4Voice,rpm:P.motorRpm,source:voice.sources.size});
    }
    delete c.currentTime;delete c.state;
   }
   const buf=await c.startRendering(),v=buf.getChannelData(0),samples=new Int16Array(v.length);let peak=0,clip=0,sum=0;
   const mult=style==='reference'?3.6:1;
   for(let i=0;i<v.length;i++){const x=v[i]*mult;peak=Math.max(peak,Math.abs(x));clip+=Math.abs(x)>=1;sum+=x*x;samples[i]=Math.round(Math.max(-1,Math.min(1,x))*32767)}
   let s='';const bytes=new Uint8Array(samples.buffer);for(let i=0;i<bytes.length;i+=30000)s+=String.fromCharCode(...bytes.subarray(i,i+30000));
   return {data:btoa(s),rate,n:v.length,channels:1,peak,clip,rms:Math.sqrt(sum/v.length),worklet,events,trace,bank:v5Keys,bankMs,decoded};
  },{style,local});
  console.log('raw',style,r.peak,r.clip);assert.equal(r.bank.length,27);assert.equal(r.clip,0);assert(r.peak>.01&&r.peak<1);
  if(style==='game'){assert(r.trace.every(q=>q.active));assert(r.trace.some(q=>q.kmh>30&&q.effort>.5));assert(r.trace.some(q=>q.effort<-.8));assert.equal(r.events.filter(x=>x.name==='latch').length,1);assert.equal(r.events.filter(x=>x.name==='horn').length,1);assert.equal(r.events.filter(x=>x.name==='air').length,1);}
  if(style==='door'){const l=r.events.filter(x=>x.name==='latch');assert.equal(l.length,2);assert(l.every(q=>q.progress===0));}
  writeFileSync(out+'/'+style+'.wav',wav(r));const {data,...meta}=r;writeFileSync(out+'/'+style+'.json',JSON.stringify(meta,null,2));
  console.log(style,JSON.stringify({peak:r.peak,rms:r.rms,clip:r.clip,worklet:r.worklet,bank:r.bank.length,bankMs:r.bankMs,decoded:r.decoded,events:r.events.filter(q=>q.name==='latch'||q.name==='air'||q.name==='horn'),maxSources:Math.max(0,...r.trace.map(q=>q.source))}));
 }
}finally{await browser.close()}
