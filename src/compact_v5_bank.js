// 6m community electric bus V5: user-supplied formula-only synthesis.
// No recordings, embedded waveform data, external downloads, or sample decoders.
// Preserve the original V5 bank's sample order, PRNG, filters, and gain law.
const promises=new WeakMap();
const generated=new WeakSet();
export const isCompactV5Bank=bank=>!!bank&&generated.has(bank);
export function loadCompactV5Bank(ctx){
 let p=promises.get(ctx);
 if(!p){p=buildV5Bank(ctx).then(bank=>{generated.add(bank);return bank;},error=>{promises.delete(ctx);throw error});promises.set(ctx,p);}
 return p;
}
// Procedural synthesis only. All constants below are tunable model parameters.
async function buildV5Bank(ctx){
 const fs=ctx.sampleRate, tau=2*Math.PI, sin=Math.sin, exp=Math.exp, bank={}
 let seed=72109
 const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed/2147483648}
 let deadline=performance.now()+6;
 // Yield between bounded synthesis chunks; never wait on optional AudioWorklet.
 async function slice(){if(performance.now()<deadline)return;await new Promise(r=>setTimeout(r,0));deadline=performance.now()+6;}
 async function put(key,seconds,fn,rms=.124,ir=false){
  const n=Math.round(seconds*fs),b=ctx.createBuffer(1,n,fs),x=b.getChannelData(0)
  let sum=0,peak=0
  for(let i=0;i<n;i++){
   const v=fn(i/fs,i,i/n)
   x[i]=v;sum+=v*v;peak=Math.max(peak,Math.abs(v))
   if((i&8191)===8191)await slice()
  }
  const g=Math.min(.91/peak,rms*Math.sqrt((ir?1:n)/sum))
  for(let i=0;i<n;i++){x[i]*=g;if((i&8191)===8191)await slice()}
  await slice()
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
  await put('ir-'+key,key==='idle'?.16:.065,(t,i,u)=>{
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
  await put(k,secs,(t,i,u)=>{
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
  await put('tick'+j,.17,t=>{
   const p=tau*(f*t+1.7*(1-exp(-95*t)))
   return env(t,0,.001,.008,.021)*(.64*sin(p)+.4*sin(p*.91)+.72*wood())
    +.24*impact(t,.003,2370,.009)+.13*impact(t,.026,856,.017)
  })
 }
 async function hiss(k,f,hold,decay){
  const high=band(f,3400),low=band(1740,1220)
  await put(k,hold+decay*6+.05,t=>env(t,.018,.006,hold,decay)*
   (high()*(.72+.28*exp(-10*t))+.34*low())*(1+.07*sin(170*t)))
 }
 await hiss('air',4500,.063,.066)
 await hiss('door-release',5850,.09,.146)
 await hiss('door-return',7450,.115,.037)
 await put('door-release-low',.24,t=>impact(t,.053,168,.033)+.34*impact(t,.061,389,.015))
 await put('door-knock',.265,t=>impact(t,.067,188,.039)+.41*impact(t,.077,356,.022))
 await put('door-latch',.31,t=>impact(t,.059,91,.043)+.51*impact(t,.067,213,.028)+.29*impact(t,.085,493,.014))
 await put('clack',.32,t=>impact(t,.025,1930,.011)+.63*impact(t,.078,2780,.018)+.35*impact(t,.177,2150,.012))
 async function friction(k,length,curve){
  let phase=0
  const texture=band(3800,1900)
  await put(k,length,t=>{
   let f=0,g=0
   for(const [center,width,hz,slope,level] of curve){
    const dt=t-center,weight=level*exp(-.5*(dt/width)**2)
    f+=weight*(hz+slope*dt);g+=weight
   }
   phase+=tau*(f/(g+1e-10)+16*sin(tau*39*t)+random()*120)/fs
   return g*(sin(phase)+.41*sin(2*phase+.17)+.29*texture())*(1+.27*sin(178*t))*Math.min(1,t*80,(length-t)*80)
  })
 }
 await friction('door-hinge',.92,[[.148,.045,1510,900,.66],[.257,.051,1825,2350,1],[.374,.045,1540,-1380,.27],[.69,.068,1240,-720,.37]])
 await friction('door-seal',.31,[[.148,.046,3850,-1750,1]])
 await friction('squeak',.63,[[.093,.035,3090,2380,.6],[.28,.042,4340,-1800,1],[.407,.026,3620,-2400,.48]])
 await put('horn',.34,t=>{
  let y=0
  for(const f of [413,518]){
   const a=tau*f*(t+.00048*exp(-80*t))+.035*sin(105*t)
   for(let j=1;j<=10;j++)y+=sin(j*a+.21*j*j)*(j===3?1.4:1)/Math.sqrt(j)
  }
  return env(t,.004,.009,.207,.018)*Math.tanh(.55*y)
 })
 return bank
}
