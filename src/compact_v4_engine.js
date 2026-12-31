import {isCompactV5Bank} from "./compact_v5_bank.js";
// Web Audio API • mono cabin perspective. All gains below operate on RMS-normalized samples.
// Each context loads the noise processor once. For strict CSP supply a hosted module URL.
const ready=new WeakMap(),active=new WeakSet()
export async function prepareV4(ctx,url){
 if(!ctx.audioWorklet)return false
 if(!ready.has(ctx))ready.set(ctx,(async()=>{
  const src=url||URL.createObjectURL(new Blob([noiseCode],{type:'text/javascript'}))
  try{await ctx.audioWorklet.addModule(src);active.add(ctx);return true}
  catch(e){console.warn('Using dual noise beds',e);return false}
  finally{if(!url)URL.revokeObjectURL(src)}
 })())
 return ready.get(ctx)
}
const noiseCode=`
class EnvironmentNoise extends AudioWorkletProcessor {
 constructor(o){
  super();this.x=o.processorOptions.seed|0||1;this.run=true
  this.port.onmessage=()=>{this.run=false}
 }
 process(inputs,outputs){
  let x=this.x
  for(let j=0;j<outputs.length;j++){
   const a=outputs[j][0]
   if(!a)continue
   for(let i=0;i<a.length;i++){
    x^=x<<13;x^=x>>>17;x^=x<<5
    a[i]=x*8.065490087e-10
   }
  }
  this.x=x;return this.run
 }
}
registerProcessor('ev6-noise-v3',EnvironmentNoise)`
// Default profile contains no audio files or measured impulse responses.
export const V4_SYNTH_PROFILE=Object.freeze({synthetic:true});
const beds=['idle','road','roll','trim','wind'];
// Analytic filters: ventilation, tyre contact, low-frequency road/body,
// interior panel and turbulent airflow. Independent game tuning, not
// measured spectra or impulse-response fitting.
const syntheticBeds=[
 ['bandpass',160,.65,.22],['bandpass',760,.8,.18],
 ['lowpass',270,.7,.17],['bandpass',3100,1.1,.12],
 ['bandpass',1300,.55,.16],
];
const motorKeys=['gear','drive','sweep','fast','overtone'];
// Oscillators run live at the original V4 pitch and load laws. Each band
// has its own oscillator, never a clip, extracted waveform or sampled loop.
const syntheticMotor={
 gear:{base:1504,wave:'triangle',ratio:.5,level:.70},
 drive:{base:1504,wave:'sine',ratio:1,level:.64},
 sweep:{base:1750,wave:'triangle',ratio:1.004,level:.37},
 fast:{base:2295,wave:'sine',ratio:.998,level:.65},
 overtone:{base:4290,wave:'sine',ratio:1,level:.44},
};
function synthMotor(c,key,dest,sources){
 const {base,wave,ratio,level}=syntheticMotor[key],s=c.createOscillator(),g=c.createGain(),trim=c.createGain();
 s.type=wave;s.frequency.value=base*ratio*.12;g.gain.value=0;trim.gain.value=level;
 s.connect(trim).connect(g).connect(dest);s.start();sources?.add(s);
 s.onended=()=>{sources?.delete(s);s.disconnect();trim.disconnect();g.disconnect()};
 const p={setTargetAtTime:(v,t,tau)=>s.frequency.setTargetAtTime(Math.min(c.sampleRate*.45,base*ratio*v),t,tau)};
 return {s,g,p};
}
function installBeds(bus,seed){
 const c=bus.c,synth=bus.bank===V4_SYNTH_PROFILE;
 bus.filters={};bus.bedNodes=[];
 if(active.has(c))try{
  bus.noise=new AudioWorkletNode(c,'ev6-noise-v3',{
   numberOfInputs:0,numberOfOutputs:5,outputChannelCount:[1,1,1,1,1],processorOptions:{seed}})
 }catch{active.delete(c);bus.noise=null;}
 const noiseInputs=[];
 function nativeBed(ir,j){
  // The original V4 procedural fallback: independent, freshly synthesized
  // white-noise streams of coprime lengths (not imported recording clips).
  for(const size of [96001+j*4800,192003+j*9600]){
   const src=c.createBufferSource(),buf=c.createBuffer(1,size,c.sampleRate),a=buf.getChannelData(0)
   for(let i=0;i<size;i++){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;a[i]=seed*5.70316e-10
   }
   src.buffer=buf;src.loop=true;src.connect(ir);src.start();bus.sources.add(src);
   src.onended=()=>{bus.sources.delete(src);src.disconnect()};
  }
 }
 for(const [j,k] of beds.entries()){
  const ir=synth?c.createBiquadFilter():c.createConvolver(),eq=c.createBiquadFilter(),g=c.createGain()
  if(synth){
   const [type,f,q,level]=syntheticBeds[j];
   ir.type=type;ir.frequency.value=f;ir.Q.value=q;
   const trim=c.createGain();trim.gain.value=level;ir.connect(trim);trim.connect(eq);bus.bedNodes.push(trim);
  }else{ir.normalize=false;ir.buffer=bus.bank['ir-'+k];ir.connect(eq)}
  eq.type='highshelf';eq.frequency.value=[350,250,220,4900,1600][j]
  bus.filters[k]=eq.gain;g.gain.value=0
  eq.connect(g).connect(bus.channels[k]);bus.bedNodes.push(ir,eq,g)
  bus.loops[k]=[null,g.gain]
  noiseInputs.push(ir);
  if(bus.noise)bus.noise.connect(ir,j);else nativeBed(ir,j);
 }
 if(bus.noise)bus.noise.onprocessorerror=()=>{
   if(bus.stopping||!bus.noise)return;
   const failed=bus.noise;bus.noise=null;active.delete(c);
   try{failed.port.postMessage('stop');failed.disconnect()}catch{}
   for(let j=0;j<noiseInputs.length;j++)nativeBed(noiseInputs[j],j);
 };

}
export const V4_NAMES='ir-idle ir-road ir-roll ir-trim ir-wind drive gear sweep fast overtone tick0 tick1 tick2 tick3 tick4 tick5 air clack squeak horn door-release door-release-low door-knock door-hinge door-return door-seal door-latch'.split(' ')
export async function loadCompactV4Bank(ctx,packed,files=null){
 if(!packed&&!files)return null;
 prepareV4(ctx).catch(()=>false);
 const source=new Map();
 if(files){
  for(const f of files){
   const name=f.name?.replace(/\.wav$/i,'');
   if(!V4_NAMES.includes(name)||source.has(name)||f.size>1_200_000)continue;
   source.set(name,f);
  }
  if(source.size!==V4_NAMES.length)throw Error('需要完整的27个音色WAV文件');
  if([...source.values()].reduce((n,f)=>n+f.size,0)>8_000_000)throw Error('音色库过大');
 }else if(V4_NAMES.some(k=>typeof packed[k]!=='string'))throw Error('音色库不完整');
 const bank={};
 await Promise.all(V4_NAMES.map(async k=>{
  const bytes=source.size?await source.get(k).arrayBuffer():Uint8Array.from(atob(packed[k]),x=>x.charCodeAt(0)).buffer;
  const h=new Uint8Array(bytes,0,Math.min(bytes.byteLength,12));
  if(h.length<12||String.fromCharCode(...h.slice(0,4))!=='RIFF'||String.fromCharCode(...h.slice(8,12))!=='WAVE')throw Error('WAV格式错误：'+k);
  const buf=await ctx.decodeAudioData(bytes);
  if(buf.numberOfChannels!==1||!(buf.duration>.01&&buf.duration<12)||k.startsWith('ir-')&&!(buf.duration>.02&&buf.duration<.08))throw Error('单声道音色长度不正确：'+k);
  bank[k]=buf;
 }));
 return bank;
}
const sat=x=>Math.max(0,Math.min(1,x))
export class CompactV4Voice{
 constructor(ctx,bank,destination=ctx.destination,seed=Math.floor(Math.random()*4294967295)||1,routing=null){
  this.c=ctx;this.bank=bank;this.v5=isCompactV5Bank(bank);this.output=ctx.createGain();if(destination)this.output.connect(destination);this.routing=routing;this.category=null
  this.env={surface:.5,wind:.5,fan:.5}
  this.prev=null;this.pull=0;this.regen=0;this.lastAir=-Infinity;this.armed=true
  this.doors=new Map();this.channels={};this.loops={};this.sources=new Set();this.next=0;this.seq=0;this.turn=false
  if(routing){this.category={};for(const k of ['engine','ambient','fx']){const g=ctx.createGain();g.gain.value=0;g.connect(routing[k]);this.category[k]=g}}
  for(const k of ['motor','road','roll','wind','idle','trim','body','signal','door']){
   const g=this.channels[k]=ctx.createGain();g.connect(this.category?(k==='motor'?this.category.engine:['signal','door','body'].includes(k)?this.category.fx:this.category.ambient):this.output)
  }
  this.bedNodes=[];
  try { installBeds(this,seed)
  this.seed=seed;this.variation={}
  this.synthetic=bank===V4_SYNTH_PROFILE;
  for(const k of motorKeys){
   if(this.synthetic){const l=synthMotor(ctx,k,this.channels.motor,this.sources);this.loops[k]=[l.p,l.g.gain]}
   else this.loops[k]=this.play(k,0,ctx.currentTime,'motor',1,true);
  }
  } catch(error){this.stop();throw error;}
 }
 // Interpolate independent random targets instead of repeating a modulation curve.
 drift(key,t,period){
  const u=t/period,i=Math.floor(u),x=u-i
  let row=this.variation[key]
  if(!row||row.i!==i){
   const value=n=>{
    let z=Math.imul(n+key*1000003,0x9e3779b1)^this.seed
    z=Math.imul(z^(z>>>16),0x7feb352d)
    z=Math.imul(z^(z>>>15),0x846ca68b)
    return (z^(z>>>16))/2147483648
   }
   row=this.variation[key]={i,a:value(i),b:value(i+1)}
  }
  return row.a+(row.b-row.a)*x*x*(3-2*x)
 }
 play(k,level,t=this.c.currentTime,group='body',rate=1,loop=false){
  if(this.synthetic)return null;
  const s=this.c.createBufferSource(),g=this.c.createGain()
  s.buffer=this.bank[k];s.loop=loop;s.playbackRate.value=rate;g.gain.value=level
  s.connect(g).connect(this.channels[group]);this.sources.add(s);s.onended=()=>{this.sources.delete(s);s.disconnect();g.disconnect()};s.start(t)
  return [s.playbackRate,g.gain]
 }
 environment(options){
  for(const k of Object.keys(this.env))if(Number.isFinite(options[k]))this.env[k]=sat(options[k])
 }
 // Call at 20–60 Hz. speed in km/h, effort -1 braking to +1 traction.
 update(speed,effort,indicator,t=this.c.currentTime){
  const v=Math.max(0,Math.min(70,speed)),a=sat(effort),b=sat(-effort),r=v/50
  // Audio-clock smoothing makes pedal response independent of the game frame rate.
  const dt=this.prev?Math.min(.25,Math.max(.001,t-this.prev.t)):.02
  const jerk=this.prev?(a-b-this.prev.e)/dt:0
  const thrust=sat((a-.72)/.28),brake=sat((b-.7)/.3)
  const follow=(old,target)=>old+(target-old)*(1-Math.exp(-dt/(target>old?.045:.27)))
  this.pull=follow(this.pull,thrust);this.regen=follow(this.regen,brake)
  if(b<.4)this.armed=true
  if(this.armed&&b>.8&&v>9&&t-this.lastAir>1.6){
   this.armed=false;this.lastAir=t
   this.event('air',t+.06,.36+.16*sat(-jerk/5))
  }
  this.prev={e:a-b,t}
  const P=this.pull*a,B=this.regen*b
  const {wind,surface,fan}=this.env
  const h=46*v,load=(.23+.8*a+.48*b)*sat(v/7),fast=sat((v-34)/14)
  const layer=(k,rate,gain)=>{
   if(this.filters[k]){
    let db=0
    if(k==='road'||k==='roll'){
     const texture=this.drift(k==='road'?1:2,t,.63)
     gain*=(.65+.7*surface)*(1+.13*texture+.14*B)
     db=5*(surface-.5)+3*(rate-1)+texture
    }
    if(k==='wind'){
     const gust=this.drift(3,t,1.72)+.3*this.drift(4,t,.35)
     gain*=(.45+1.1*wind)*(1+.17*gust)
     db=4*(wind-.5)+gust+2*(r-.6)
    }
    if(k==='idle'){
     gain*=(.6+.8*fan)*(1+.034*this.drift(5,t,3.2))
     db=3*(fan-.5)
    }
    if(k==='trim'){
     const shake=this.drift(6,t,.14)
     gain*=(.5+surface)*(.83+.42*shake+.19*this.drift(7,t,.65))
     db=3*shake
    }
    this.filters[k].setTargetAtTime(db,t,.12)
    this.loops[k][1].setTargetAtTime(gain,t,.09)
    return
   }
   if(k==='gear')gain*=1+.27*P+.09*B
   if(k==='drive'||k==='fast')gain*=1+.17*P+.28*B
   if(k==='sweep')gain*=1+.24*P+.14*B
   if(k==='overtone')gain*=1+.38*P+.55*B
   const [p,g]=this.loops[k]
   p.setTargetAtTime(Math.max(.12,rate),t,.075);g.setTargetAtTime(gain,t,.06)
  }
  layer('idle',1,.125-.044*sat(r))
  layer('road',.78+.36*r,.18*sat(v/20)*(1-.55*fast))
  layer('roll',.73+.36*r,.32*sat(r)**.81)
  layer('wind',.84+.21*r,(this.v5?.060:.074)*r**1.35)
  layer('trim',.91+.13*r,(this.v5?.049:.057)*sat(v/18)*(.85+.25*r))
  layer('gear',h/1504,.074*load*sat(v/15))
  layer('drive',h/1504,(this.v5?.067:.057)*load*(1-.88*fast))
  layer('sweep',h/1750,.044*load*(1-.74*fast))
  layer('fast',h/2295,(this.v5?.076:.066)*fast*load)
  layer('overtone',2*h/4290,.012*sat(r)*load)
  if(this.synthetic)return;
  if(indicator&&!this.turn){this.next=t;this.seq=0}
  this.turn=indicator
  if(indicator&&t+.027>=this.next){
   const j=this.seq++%6
   this.play('tick'+j,j%2?.158:.18,Math.max(t,this.next),'signal')
   this.next=Math.max(this.next,t-.03)+[.394,.408,.395,.409,.39,.405][j]
  }
 }
 // One command per target change. If reversed, fade the old action and cancel its pending latch.
 door(open,{at=this.c.currentTime,duration=open?1.8:2.85,id='main',level=1}={}){
  if(this.synthetic)return false;
  const old=this.doors.get(id)
  if(old?.open===open)return false
  const t=Math.max(at,this.c.currentTime),d=Math.max(.45,Math.min(8,duration))
  if(old&&t<old.end){
   old.gain.gain.cancelScheduledValues(t)
   old.gain.gain.setTargetAtTime(0,t,.008)
   for(const src of old.sources){try{src.stop(t+.045)}catch{}}
  }
  const gain=this.c.createGain()
  gain.gain.value=Math.min(1.25,Math.max(0,level))
  gain.connect(this.channels.door)
  const action={gain,sources:new Set(),open,end:t+d+.3}
  this.doors.set(id,action)
  const add=(name,delay,volume,rate=1)=>{
   const src=this.c.createBufferSource(),amp=this.c.createGain()
   src.buffer=this.bank['door-'+name];src.playbackRate.value=rate
   amp.gain.value=volume
   src.connect(amp).connect(gain)
   this.sources.add(src);action.sources.add(src)
   src.onended=()=>{this.sources.delete(src);action.sources.delete(src);src.disconnect();amp.disconnect();if(!action.sources.size)gain.disconnect()}
   src.start(t+Math.max(0,delay))
  }
  const rate=Math.min(1.55,Math.max(.89,(open?1.8:2.85)/d))
  if(open){
   add('release',0,.156)
   add('release-low',0,.104)
   add('knock',d*.27,.126)
   add('hinge',d*.34,this.v5?.089:.107,rate)
   add('knock',d-.085,.057,.89)
  }else{
   add('return',0,.14)
   add('release',.035,.046,.81)
   add('seal',Math.max(.035,d-.34),.079,rate)
   add('latch',d-.064,.216)
   add('knock',d+.011,.046,1.16)
  }
  return true
 }
 event(k,t=this.c.currentTime,scale=1){
  if(this.synthetic)return false;
  const levels={horn:.86,air:.13,clack:.066,squeak:.054}
  if(!Object.hasOwn(levels,k))return false
  this.play(k,levels[k]*scale,t,k==='horn'?'signal':'body')
 }
 stop(){
  if(this.stopping)return;this.stopping=true;
  const t=this.c.currentTime,g=this.output.gain
  g.cancelScheduledValues(t);g.setTargetAtTime(0,t,.008)
  for(const g of Object.values(this.category||{})){g.gain.cancelScheduledValues(t);g.gain.setTargetAtTime(0,t,.008)}
  for(const s of this.sources){try{s.stop(t+.05)}catch{}}
  setTimeout(()=>{this.noise?.port.postMessage('stop');this.noise?.disconnect();for(const n of this.bedNodes)n.disconnect();this.output.disconnect();for(const c of Object.values(this.channels))c.disconnect();for(const c of Object.values(this.category||{}))c.disconnect();this.sources.clear();this.doors.clear()},100)
 }
}


// Game adapter for an actual animated leaf pair. Use the original V4
// isolated parts and levels, but observe physical progress for end stops.
// Never schedule a later latch that could survive a blocked/reopened door.
const param=(p,v,t,tau=.045)=>p.setTargetAtTime(v,t,tau);
export class V4DoorProgress {
 constructor(ctx,bank,dest){this.c=ctx;this.bank=bank;this.v5=isCompactV5Bank(bank);this.dest=dest;this.action=null;this.tail=new Set();this.progress=null;this.dir=0;}
 reset(p=null,t=this.c.currentTime){
  this.cancel(t);for(const s of this.tail){try{s.stop(t+.025)}catch{}}this.tail.clear();
  this.progress=Number.isFinite(p)?sat(p):null;this.dir=0;this.lastMotion=t;this.suspended=0;
 }
 cancel(t){
  const a=this.action;if(!a)return;this.action=null;
  param(a.g.gain,0,t,.008);
  for(const s of a.sources){try{s.stop(t+.035)}catch{}}
  if(!a.sources.size)a.g.disconnect();
 }
 start(dir,t,level,resume=false){
  this.cancel(t);
  const g=this.c.createGain();g.gain.value=level;g.connect(this.dest);
  this.action={g,sources:new Set(),dir,knock:false,hinge:false,seal:false};this.dir=dir;
  if(!resume){
   if(dir>0){this.part('release',t,.156);this.part('release-low',t,.104)}
   else{this.part('return',t,.14);this.part('release',t+.035,.046,.81)}
  }
 }
 part(name,t,level,rate=1,tail=false,mix=1){
  const c=this.c,key='door-'+name,b=this.bank[key];if(!b)return;
  const a=this.action;if(!tail&&!a)return;
  const src=c.createBufferSource(),g=c.createGain();src.buffer=b;src.playbackRate.value=rate;g.gain.value=level*mix;
  src.connect(g).connect(tail?this.dest:a.g);
  const set=tail?this.tail:a.sources;set.add(src);
  src.onended=()=>{set.delete(src);src.disconnect();g.disconnect();if(a&&this.action!==a&&!a.sources.size)a.g.disconnect()};
  src.start(t);
 }
 update(p,t,dt=.016,level=1){
  if(!Number.isFinite(p)){this.reset(null,t);return;}
  p=sat(p);p=p<1e-6?0:p>1-1e-6?1:p;const prev=this.progress;this.progress=p;
  if(prev==null)return;
  const dx=p-prev,dir=Math.abs(dx)>1e-6?Math.sign(dx):0;
  if(!dir){
   if(this.action&&p>0&&p<1&&t-this.lastMotion>.085){this.suspended=this.dir;this.cancel(t);this.dir=0;}
   return;
  }
  const progressRate=Math.max(.001,Math.abs(dx)/Math.max(.004,dt));
  const duration=1/progressRate,rate=Math.min(1.55,Math.max(.89,(dir>0?1.8:2.85)/duration));
  if(dir!==this.dir||!this.action){
   const resume=this.suspended===dir;this.suspended=0;this.start(dir,t,level,resume);
   // An already-open or paused leaf must not repeat its original release.
   if(resume&&dir>0&&p>.34){this.action.knock=this.action.hinge=true;this.part('hinge',t,.065,rate)}
  }
  const a=this.action;this.lastMotion=t;
  if(dir>0){
   if(!a.knock&&prev<.27&&p>=.27){a.knock=true;this.part('knock',t,.126)}
   if(!a.hinge&&prev<.34&&p>=.34){a.hinge=true;this.part('hinge',t,this.v5?.089:.107,rate)}
  }else if(!a.seal&&p<=progressRate*.34&&p>0){
   a.seal=true;this.part('seal',t,.079,rate);
  }
  if(dir>0&&p===1||dir<0&&p===0){
   this.cancel(t);
   if(dir>0)this.part('knock',t,.057,.89,true,level);
   else{this.part('latch',t,.216,1,true,level);this.part('knock',t+.011,.046,1.16,true,level)}
   this.dir=this.suspended=0;
  }
 }
}

// A nearby vehicle uses native looping traction bands and the same original
// door parts, not five additional cabin convolution engines per traffic car.
export class CompactV4NearVoice{
 constructor(ctx,bank,dest){
  this.c=ctx;this.bank=bank;this.v5=isCompactV5Bank(bank);this.dest=dest;this.out=ctx.createGain();this.out.gain.value=0;this.out.connect(dest);
  this.loops={};this.synthetic=bank===V4_SYNTH_PROFILE;
  for(const key of motorKeys){
   if(this.synthetic){this.loops[key]=synthMotor(ctx,key,this.out);continue}
   const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=bank[key];s.loop=true;g.gain.value=0;s.connect(g).connect(this.out);s.start();this.loops[key]={s,g,p:s.playbackRate};
  }
  this.door=this.synthetic?null:new V4DoorProgress(ctx,bank,this.out);this.prev=null;this.pull=this.regen=0;
 }
 reset(p,t){this.prev=null;this.pull=this.regen=0;param(this.out.gain,0,t,.04);this.door?.reset(p,t)}
 update(speed,effort,t,dt,doppler,door,tracked){
  const v=Math.max(0,Math.min(70,speed)),a=sat(effort),b=sat(-effort),fast=sat((v-34)/14),r=v/50;
  const follow=(old,target)=>old+(target-old)*(1-Math.exp(-dt/(target>old?.045:.27)));
  this.pull=follow(this.pull,sat((a-.72)/.28));this.regen=follow(this.regen,sat((b-.7)/.3));
  const P=this.pull*a,B=this.regen*b,h=46*v,load=(.23+.8*a+.48*b)*sat(v/7);
  param(this.out.gain,1.65,t,.05);
  const layer=(k,rate,gain)=>{const l=this.loops[k];param(l.p,Math.max(.12,rate*doppler),t,.075);param(l.g.gain,gain,t,.06)};
  layer('gear',h/1504,.074*load*sat(v/15)*(1+.27*P+.09*B));
  layer('drive',h/1504,(this.v5?.067:.057)*load*(1-.88*fast)*(1+.17*P+.28*B));
  layer('sweep',h/1750,.044*load*(1-.74*fast)*(1+.24*P+.14*B));
  layer('fast',h/2295,(this.v5?.076:.066)*fast*load*(1+.17*P+.28*B));
  layer('overtone',2*h/4290,.012*sat(r)*load*(1+.38*P+.55*B));
  if(!tracked)this.door?.reset(door,t);else this.door?.update(door,t,dt,.72);
 }
 stop(t=this.c.currentTime){
  this.reset(null,t);for(const {s,g} of Object.values(this.loops)){try{s.stop(t+.08)}catch{};if(!this.synthetic)s.onended=()=>{s.disconnect();g.disconnect()}}
  setTimeout(()=>this.out.disconnect(),120);
 }
}
