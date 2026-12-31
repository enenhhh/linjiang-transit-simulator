;(()=>{
// Web Audio API • mono cabin. All signals are generated below at runtime.
// Each context loads the noise processor once. For strict CSP supply a hosted module URL.
const ready=new WeakMap(),active=new WeakSet()
async function prepare(ctx,url){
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
registerProcessor('ev6-noise-v5',EnvironmentNoise)`
const beds=['idle','road','roll','trim','wind']
function installBeds(bus,seed){
 const c=bus.c
 bus.filters={}
 if(active.has(c))bus.noise=new AudioWorkletNode(c,'ev6-noise-v5',{
  numberOfInputs:0,numberOfOutputs:5,outputChannelCount:[1,1,1,1,1],processorOptions:{seed}})
 for(const [j,k] of beds.entries()){
  const ir=c.createConvolver(),eq=c.createBiquadFilter(),g=c.createGain()
  ir.normalize=false;ir.buffer=bus.bank['ir-'+k]
  eq.type='highshelf';eq.frequency.value=[350,250,220,4900,1600][j]
  bus.filters[k]=eq.gain;g.gain.value=0
  ir.connect(eq).connect(g).connect(bus.channels[k])
  bus.loops[k]=[null,g.gain]
  if(bus.noise)bus.noise.connect(ir,j)
  else{
   // Two independent coprime lengths per layer on legacy WebViews.
   for(const size of [96001+j*4800,192003+j*9600]){
    const s=c.createBufferSource(),buf=c.createBuffer(1,size,c.sampleRate),a=buf.getChannelData(0)
    for(let i=0;i<size;i++){
     seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
     a[i]=seed*5.70316e-10
    }
    s.buffer=buf;s.loop=true;s.connect(ir);s.start();bus.sources.add(s)
   }
  }
 }
}
const names='ir-idle ir-road ir-roll ir-trim ir-wind drive gear sweep fast overtone tick0 tick1 tick2 tick3 tick4 tick5 air clack squeak horn door-release door-release-low door-knock door-hinge door-return door-seal door-latch'.split(' ')
// Procedural synthesis only. All constants below are tunable model parameters.
async function loadBank(ctx){
 await prepare(ctx)
 const fs=ctx.sampleRate, tau=2*Math.PI, sin=Math.sin, exp=Math.exp, bank={}
 let seed=72109
 const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed/2147483648}
 function put(key,seconds,fn,rms=.124,ir=false){
  const n=Math.round(seconds*fs),b=ctx.createBuffer(1,n,fs),x=b.getChannelData(0)
  let sum=0,peak=0
  for(let i=0;i<n;i++){
   const v=fn(i/fs,i,i/n)
   x[i]=v;sum+=v*v;peak=Math.max(peak,Math.abs(v))
  }
  const g=Math.min(.91/peak,rms*Math.sqrt((ir?1:n)/sum))
  for(let i=0;i<n;i++)x[i]*=g
  bank[key]=b
 }
 // Analytic impulse responses. Each mode is center frequency, bandwidth, weight.
 const modes={
  idle:[[56,24,.31],[100,7,1],[150,13,.48],[200,20,.37],[275,30,.2],[560,330,.10],[2300,1800,.065]],
  road:[[85,50,.88],[146,83,.65],[320,240,.48],[570,330,.38]],
  roll:[[43,28,1],[83,45,.67],[130,80,.50],[264,160,.35],[430,190,.33],[720,340,.23]],
  wind:[[720,410,.82],[1220,780,.58],[2100,1250,.36],[4300,2900,.25],[7800,3900,.14]],
  trim:[[2080,850,.4],[3700,1200,.55],[6640,1580,.56],[7260,1740,.48]]
 }
 for(const [key,list] of Object.entries(modes)){
  put('ir-'+key,key==='idle'?.16:.065,(t,i,u)=>{
   let y=0
   for(const [hz,width,weight] of list){
    const d=Math.PI*width
    y+=weight*Math.sqrt(d)*exp(-d*t)*sin(tau*hz*t)
   }
   return y*Math.min(1,(1-u)*10)
  },key==='trim'?.097:.125,true)
 }
 // Whole-cycle FM carriers and sidebands. The playback-rate curves follow wheel speed.
 for(const [k,hz,secs,spread] of [['drive',1504,3.1,13],['gear',416,3.7,7],['sweep',1750,2.9,35],['fast',2295,3.3,28],['overtone',4290,2.7,44]]){
  const cycles=Math.round(hz*secs)
  put(k,secs,(t,i,u)=>{
   const a=tau*u,p=a*cycles+.48*sin(4*a)+.21*sin(13*a)+.08*sin(39*a)
   return (.79+.11*sin(5*a)+.08*sin(17*a))*sin(p)
    +.34*sin(p+a*Math.round(spread*secs)+sin(7*a))
    +.23*sin(p-a*Math.round(spread*secs*1.18)+.62*sin(11*a))
    +.14*sin(p+a*Math.round(2.4*spread*secs))
  })
 }
 // Two-pole resonators excited by independent pseudorandom pressure fluctuations.
 function band(hz,bw){
  const r=exp(-Math.PI*bw/fs),a=2*r*Math.cos(tau*hz/fs),b=r*r
  let x=0,y=0
  return ()=>{const z=a*x-b*y+random(),out=z-y;y=x;x=z;return out*Math.sqrt(1-r)}
 }
 function env(t,on,attack,hold,decay){
  const u=t-on
  return u<0?0:(1-exp(-u/attack))*exp(-Math.max(0,u-hold)/decay)
 }
 function impact(t,start,hz,decay){
  const u=t-start
  return env(t,start,.0012,0,decay)*(sin(tau*hz*u)+.57*sin(tau*hz*1.71*u)+.28*sin(tau*hz*3.14*u)+.19*random()*exp(-190*u))
 }
 for(let j=0;j<6;j++){
  const f=(j%2?1125:1250)+7*(j%3-1),wood=band(f,220)
  put('tick'+j,.17,t=>{
   const p=tau*(f*t+1.7*(1-exp(-95*t)))
   return env(t,0,.001,.008,.021)*(.64*sin(p)+.4*sin(p*.91)+.72*wood())
    +.24*impact(t,.003,2370,.009)+.13*impact(t,.026,856,.017)
  })
 }
 function hiss(k,f,hold,decay){
  const high=band(f,3400),low=band(1740,1220)
  put(k,hold+decay*6+.05,t=>env(t,.018,.006,hold,decay)*
   (high()*(.72+.28*exp(-10*t))+.34*low())*(1+.07*sin(170*t)))
 }
 hiss('air',4500,.063,.066)
 hiss('door-release',5850,.09,.146)
 hiss('door-return',7450,.115,.037)
 put('door-release-low',.24,t=>impact(t,.053,168,.033)+.34*impact(t,.061,389,.015))
 put('door-knock',.265,t=>impact(t,.067,188,.039)+.41*impact(t,.077,356,.022))
 put('door-latch',.31,t=>impact(t,.059,91,.043)+.51*impact(t,.067,213,.028)+.29*impact(t,.085,493,.014))
 put('clack',.32,t=>impact(t,.025,1930,.011)+.63*impact(t,.078,2780,.018)+.35*impact(t,.177,2150,.012))
 function friction(k,length,curve){
  let phase=0
  const texture=band(3800,1900)
  put(k,length,t=>{
   let f=0,g=0
   for(const [center,width,hz,slope,level] of curve){
    const dt=t-center,weight=level*exp(-.5*(dt/width)**2)
    f+=weight*(hz+slope*dt);g+=weight
   }
   phase+=tau*(f/(g+1e-10)+16*sin(tau*39*t)+random()*120)/fs
   return g*(sin(phase)+.41*sin(2*phase+.17)+.29*texture())*(1+.27*sin(178*t))*Math.min(1,t*80,(length-t)*80)
  })
 }
 friction('door-hinge',.92,[[.148,.045,1510,900,.66],[.257,.051,1825,2350,1],[.374,.045,1540,-1380,.27],[.69,.068,1240,-720,.37]])
 friction('door-seal',.31,[[.148,.046,3850,-1750,1]])
 friction('squeak',.63,[[.093,.035,3090,2380,.6],[.28,.042,4340,-1800,1],[.407,.026,3620,-2400,.48]])
 put('horn',.34,t=>{
  let y=0
  for(const f of [413,518]){
   const a=tau*f*(t+.00048*exp(-80*t))+.035*sin(105*t)
   for(let j=1;j<=10;j++)y+=sin(j*a+.21*j*j)*(j===3?1.4:1)/Math.sqrt(j)
  }
  return env(t,.004,.009,.207,.018)*Math.tanh(.55*y)
 })
 return bank
}
const sat=x=>Math.max(0,Math.min(1,x))
class BusAudio{
 constructor(ctx,bank,destination=ctx.destination,seed=Math.floor(Math.random()*4294967295)||1){
  this.c=ctx;this.bank=bank;this.output=ctx.createGain();this.output.connect(destination)
  this.env={surface:.5,wind:.5,fan:.5}
  this.prev=null;this.pull=0;this.regen=0;this.lastAir=-Infinity;this.armed=true
  this.doors=new Map();this.channels={};this.loops={};this.sources=new Set();this.next=0;this.seq=0;this.turn=false
  for(const k of ['motor','road','roll','wind','idle','trim','body','signal','door']){
   const g=this.channels[k]=ctx.createGain();g.connect(this.output)
  }
  installBeds(this,seed)
  this.seed=seed;this.variation={}
  for(const k of names.slice(5,10))this.loops[k]=this.play(k,0,ctx.currentTime,'motor',1,true)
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
  const s=this.c.createBufferSource(),g=this.c.createGain()
  s.buffer=this.bank[k];s.loop=loop;s.playbackRate.value=rate;g.gain.value=level
  s.connect(g).connect(this.channels[group]);this.sources.add(s);s.onended=()=>this.sources.delete(s);s.start(t)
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
  layer('wind',.84+.21*r,.060*r**1.35)
  layer('trim',.91+.13*r,.049*sat(v/18)*(.85+.25*r))
  layer('gear',h/1504,.074*load*sat(v/15))
  layer('drive',h/1504,.067*load*(1-.88*fast))
  layer('sweep',h/1750,.044*load*(1-.74*fast))
  layer('fast',h/2295,.076*fast*load)
  layer('overtone',2*h/4290,.012*sat(r)*load)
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
  const old=this.doors.get(id)
  if(old?.open===open)return false
  const t=Math.max(at,this.c.currentTime),d=Math.max(.45,Math.min(8,duration))
  if(old&&t<old.end){
   old.gain.gain.cancelScheduledValues(t)
   old.gain.gain.setTargetAtTime(0,t,.008)
   for(const src of old.sources)src.stop(t+.045)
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
   src.onended=()=>{this.sources.delete(src);action.sources.delete(src)}
   src.start(t+Math.max(0,delay))
  }
  const rate=Math.min(1.55,Math.max(.89,(open?1.8:2.85)/d))
  if(open){
   add('release',0,.156)
   add('release-low',0,.104)
   add('knock',d*.27,.126)
   add('hinge',d*.34,.089,rate)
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
  const levels={horn:.86,air:.13,clack:.066,squeak:.054}
  if(!Object.hasOwn(levels,k))return false
  this.play(k,levels[k]*scale,t,k==='horn'?'signal':'body')
 }
 stop(){
  const t=this.c.currentTime,g=this.output.gain
  g.cancelScheduledValues(t);g.setTargetAtTime(0,t,.008)
  for(const s of this.sources)s.stop(t+.05)
  setTimeout(()=>{this.noise?.port.postMessage('stop');this.noise?.disconnect();this.output.disconnect()},100)
 }
}

globalThis.BusSound={BusAudio,loadBank,prepare,noiseCode}
})()
