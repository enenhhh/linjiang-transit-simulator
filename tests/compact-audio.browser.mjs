// Render the real production WebAudio nodes in Chromium OfflineAudioContext.
// Physics inputs come from the actual BusPhysics and registered compact spec.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=process.env.OUT||'../evidence/audio';
mkdirSync(out,{recursive:true});
const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'iife',globalName:'Sound',
 stdin:{resolveDir:root,contents:"export {BusAudio,BUS_SOUND} from './src/audio.js'; export {BusPhysics} from './src/physics.js'; export {CITY_ELECTRIC_6M} from './src/city_electric_6m.js'; export {compactDriveParams,compactRpm} from './src/compact_bus_sound.js';"}});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
function wav(channels,n,rate,b64){
 const raw=Buffer.from(b64,'base64'),h=Buffer.alloc(44);
 h.write('RIFF');h.writeUInt32LE(raw.length+36,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);
 h.writeUInt16LE(1,20);h.writeUInt16LE(channels,22);h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*channels*2,28);
 h.writeUInt16LE(channels*2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(raw.length,40);
 assert.equal(raw.length,n*channels*2);return Buffer.concat([h,raw]);
}
try{
 const page=await browser.newPage({offline:true});await page.addScriptTag({content:outputFiles[0].text});
 for(const style of (process.env.STYLES?.split(',')||['old','new','ride','street','reversal'])){
  const r=await page.evaluate(async({style})=>{
   const isNew=style!=='old',rate=44100,secs=style==='reversal'?5:style==='street'?18:style==='ride'?22:36;
   let seed=931;Math.random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
   const c=new OfflineAudioContext(style==='street'?2:1,rate*secs,rate),a=new Sound.BusAudio();let now=0;
   Object.defineProperty(c,'currentTime',{get:()=>now,configurable:true});
   Object.defineProperty(c,'state',{value:'running',configurable:true});
   a.ctx=c;a._build();a.setMaster(.8);
   const T=Sound.CITY_ELECTRIC_6M,profile=isNew?T.soundProfile:undefined;
   if(style!=='street')a.selectVehicleSound(isNew?T:{drive:T.drive},0);
   const P=new Sound.BusPhysics(T),dt=.02,trace=[],events=[];
   for(const key of ['_beep','_burst']){
    const f=a[key].bind(a);a[key]=(...args)=>{events.push({event:key,time:key==='_beep'?args[1]:args[0],f:key==='_beep'?args[0]:args[4],dur:key==='_beep'?args[2]:args[1],vol:key==='_beep'?args[3]:args[2]});return f(...args);};
   }
   let door=0,b={id:'six',typeKey:T.key,x:3,z:-13,v:0,acc:0,len:T.length,doorT:0};
   const clamp=x=>Math.max(0,Math.min(1,x));
   const doorAt=(t,a,b,c,d)=>clamp((t-a)/b)-clamp((t-c)/d);
   for(let i=0;i<secs/dt;i++){
    now=i*dt;const t=now,k=style==='ride'?1.8:1/1.4;
    let inside=style!=='ride'||t<16,throttle=0,brake=0,gear='D',indicator=false;
    if(style==='reversal'){
      // Open, freeze, partly close, reopen, then close completely.
      door=clamp(t/.7)-.45*clamp((t-1.2)/.36)+.45*clamp((t-1.75)/.36)-clamp((t-2.8)/.72);
    }else if(style==='street'){
      const v=t<4?Math.max(0,6*(1-t/4)):t<10.8?0:Math.min(8,(t-10.8)*1.4);
      b.acc=(v-b.v)/dt;b.v=v;b.z+=v*dt;b.doorT=doorAt(t,4.3,1.8,8.3,1.8);
      a.updateScene(dt,{mode:'onFoot',listener:{x:0,z:0,h:0},buses:[b],cars:5,hour:16,cabin:false,wet:false});
      if(i%25===0)trace.push({t,speed:b.v*3.6,door:b.doorT,near:a.street.voices.length});
      continue;
    }else if(style==='ride'){
      door=doorAt(t,1,1.8,4.2,1.8)+clamp((t-19.5)/1.8);
      if(t>=6.2&&t<13)throttle=.65;if(t>=15&&t<19.4)brake=.45;
    }else {
      door=doorAt(t,2.2,k,5.1,k)+clamp((t-32.6)/k);
      if(t>=6.3&&t<19)throttle=.78;if(t>=23&&t<29.5)brake=.36;
      indicator=t>7&&t<9?'left':false;
      if(i===Math.round(31/dt))a.playHorn(true);
      if(i===Math.round(31.42/dt))a.playHorn(false);
      if(!isNew){
        if(i===Math.round(2.2/dt)||i===Math.round(32.6/dt))a.playDoorOpen();
        if(i===Math.round(5.1/dt))a.playDoorClose();
      }
    }
    P.step(dt,{throttle,brake,gear,doors:door>.01},{grip:1,loadMass:540});
    if(style==='reversal'){P.speed=0;P.motorRpm=0;P.motorLoad=0;}
    const s={bus:true,drive:T.drive,soundProfile:profile,speed:P.speed,motorLoad:P.motorLoad,motorRpm:P.motorRpm,regen:P.regen,
      ready:true,inside,doorProgress:door,doorDt:dt,doorsMoving:door>.01&&door<.99,indicator,indicatorBlink:Math.floor(t/.38)%2===1};
    a.update(s);
    if(i%25===0)trace.push({t,speed:P.speed*3.6,rpm:P.motorRpm,load:P.motorLoad,regen:P.regen,door,inside,...(isNew?{params:{...a._compactParams},v4:!!a._v4Voice?.synthetic,effort:a._v4Effort,sources:a._v4Voice?.sources.size}:{})});
   }
   delete c.currentTime;delete c.state;
   const buf=await c.startRendering(),samples=new Int16Array(buf.length*buf.numberOfChannels);
   const stats={peak:0,over:0,clip:0,rms:0,windows:[],channels:buf.numberOfChannels};
   for(let ch=0;ch<buf.numberOfChannels;ch++){
    const arr=buf.getChannelData(ch);
    let sum=0;for(let n=0;n<arr.length;n++){const v=arr[n];stats.peak=Math.max(stats.peak,Math.abs(v));stats.over+=Math.abs(v)>=1?1:0;
      sum+=v*v;samples[n*buf.numberOfChannels+ch]=Math.round(Math.max(-1,Math.min(1,v))*32767);}
    stats.rms+=sum/arr.length/buf.numberOfChannels;
   }
   stats.rms=Math.sqrt(stats.rms);
   for(let j=0;j<secs;j++){
    let s=0,max=0;for(let k=j*rate;k<(j+1)*rate;k++){let v=buf.getChannelData(0)[k];s+=v*v;max=Math.max(max,Math.abs(v));}
    stats.windows.push({s:j,rms:Math.sqrt(s/rate),peak:max});
   }
   let encoded='';const view=new Uint8Array(samples.buffer);
   for(let i=0;i<view.length;i+=30000)encoded+=String.fromCharCode(...view.subarray(i,i+30000));
   return {data:btoa(encoded),n:buf.length,rate,channels:buf.numberOfChannels,stats,trace,events,profile:a._soundKey,
     bounded:style==='street'?a.street.voices.length:undefined};
  },{style});
  assert.equal(r.stats.over,0,style+' clipped');
  assert(r.stats.peak>.001 && r.stats.peak<.95,style+' implausible amplitude');
  if(style==='street') assert(r.bounded<=3);
  if(style==='new'||style==='ride'){
    assert.equal(r.profile,'compact_ev_6m');
    assert(r.trace.every(q=>q.v4&&q.sources<=15));assert(r.trace.some(q=>q.effort>.2));assert(r.trace.some(q=>q.effort<-.15));
    assert(r.trace.some(q=>q.speed>15&&q.load>.15));
    assert(r.trace.some(q=>q.regen>.15));
    for(const q of r.trace.filter(q=>q.speed<.01)){assert.equal(q.params.level,0);assert.equal(q.params.warningLevel,0);}
    const latches=r.events.filter(q=>q.event==='_burst'&&(q.f===500||q.f===425));assert.equal(latches.length,3);
    const near=r.trace.filter(q=>q.speed>2&&q.speed<15);assert(near.some(q=>q.params.warningLevel>.001));
    const fast=r.trace.filter(q=>q.speed>23);assert(fast.every(q=>q.params.warningLevel===0));
  }
  if(style==='reversal'){
    const latch=r.events.filter(q=>q.event==='_burst'&&(q.f===500||q.f===425));
    assert.equal(latch.length,3);assert.deepEqual(latch.map(q=>Math.round(q.time*100)/100),[.7,2.12,3.52]);
    const warnings=r.events.filter(q=>q.event==='_beep'&&q.f===1050);
    assert(warnings.every(q=>q.time<1.6||q.time>=2.8));
  }
  writeFileSync(out+'/'+style+'.wav',wav(r.channels,r.n,r.rate,r.data));
  const {data,...meta}=r;writeFileSync(out+'/'+style+'.json',JSON.stringify(meta,null,2));
  console.log(style,JSON.stringify({peak:r.stats.peak,rms:r.stats.rms,clipped:r.stats.over,events:r.events.length,topSpeed:Math.max(...r.trace.map(q=>q.speed)),latches:r.events.filter(q=>q.event==='_burst'&&(q.f===500||q.f===425)).map(q=>q.time)}));
 }
}finally{await browser.close()}
