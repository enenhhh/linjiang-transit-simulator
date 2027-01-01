// Realtime native WebAudio port of the user supplied formula-only V3
// traction design. No encoded recordings, looped vehicle clips, or Python.
// A single occupied vehicle owns one bounded graph; outside voices use the
// inexpensive shared StreetSound pool. Oscillators keep phase across load changes.
import {BUS_V3_PROFILES,BUS_V3_BY_DRIVE} from './bus_v3_profiles.js';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),number=(v,d=0)=>Number.isFinite(v)?v:d;
const ease=v=>{const x=clamp(v);return x*x*(3-2*x)};
const relax=(a,b,dt,tau)=>b+(a-b)*Math.exp(-dt/Math.max(.001,tau));
const phasePi2=Math.PI/2;
// Native PeriodicWave builds a complete immutable band-limited wavetable.
// All offsets below are fixed, and the phase table depends solely on offset
// and its owning AudioContext. Reuse it without sharing oscillator phase or
// scheduled parameters; closed/dead contexts are not retained by the cache.
const phaseTables=new WeakMap();
function phaseTable(context,offset){
  let tables=phaseTables.get(context);if(!tables)phaseTables.set(context,tables=new Map());
  let wave=tables.get(offset);
  if(!wave){wave=context.createPeriodicWave(new Float32Array([0,Math.sin(offset)]),new Float32Array([0,Math.cos(offset)]),{disableNormalization:true});tables.set(offset,wave);}
  return wave;
}
export const BUS_V3_CONTROL_INTERVAL=.04;
export function busV3Key(s){
  if(s.soundProfile||s.bus!==true&&s.vehicleKey==null)return null;
  const k=s.vehicleKey||BUS_V3_BY_DRIVE[s.drive];
  return Object.hasOwn(BUS_V3_PROFILES,k)?k:null;
}
// Magnitude of actual signed shaft force. An accelerator command on a braked
// or unpowered vehicle never excites the motor. NPCs supply a best-effort
// physics-based acceleration proxy where no force state exists.
export function busV3Input(s,p){
  const v=Math.abs(number(s.speed)),ratio=clamp(number(s.gearRatio,p.ratio),1,40),wheel=clamp(number(s.wheelRadius,p.wheel),.1,2);
  const rate=Number.isFinite(s.motorRpm)?Math.abs(s.motorRpm)/60:v*ratio/(2*Math.PI*Math.max(.1,wheel));
  const raw=number(s.motorLoad);
  const force=Number.isFinite(s.driveForce)&&number(s.maxDriveForce)>0?Math.abs(s.driveForce)/s.maxDriveForce:Math.max(0,raw);
  const live=s.ready!==false&&s.bus!==false;
  const pressure=clamp(number(s.brakePressure,number(s.brakeEffort)));
  const brake=Number.isFinite(s.brakeForce)?clamp(Math.max(0,s.brakeForce)/Math.max(1,number(s.maxBrakeForce,31464))):pressure;
  return {v,rate,ratio,force:live?clamp(force):0,recovery:live?clamp(number(s.regen,Math.max(0,-raw))):0,pressure,brake,live,bus:s.bus===true,inside:s.inside!==false,wet:!!s.raining,rough:!!s.rough};
}
export function busV3Controls(input,previous,dt,p){
  const force=input.force;
  const fast=relax(previous.fast||0,force,dt,.042),held=relax(previous.held||0,force,dt,.235);
  const pull=relax(previous.pull||0,Math.sqrt(force),dt,p.attack[0]);
  const rec=relax(previous.rec||0,Math.sqrt(input.recovery),dt,p.attack[1]);
  const heavy=ease((fast-.19)/.72),bite=ease((fast-held-.025)/.40)*heavy;
  const active=ease((fast-.0004)/.0676)*ease(input.v/.93);
  const speed=ease((input.rate-8)/31),mid=ease((input.rate-p.knees[0]*.48)/(p.knees[0]*.99)),high=ease((input.rate-p.knees[1]*.63)/(p.knees[1]*.79));
  const [light,full,top]=p.stageTrim;
  const lift=light+heavy*(full+top*speed)+1.20*bite;
  return {fast,held,pull,rec,heavy,bite,active,speed,lift,weights:[Math.sqrt(1-mid),Math.sqrt(mid*(1-high)),Math.sqrt(mid*high)],demand:.25*fast+.58*heavy+.17*held+.38*bite};
}
// Release is an event, not a speed-zero transient. Armed only while moving
// with real service pressure and friction; a held or regenerative brake and
// tiny stopped creep cannot retrigger. Release while still rolling is silent.
export class BusV3BrakeRelease{
  constructor(){this.reset()}
  reset(){this.moving=false;this.armed=false;this.restAt=null;this.prev=0;}
  step(x,t){
    if(!x.bus){this.reset();return false}
    if(x.v>1.1)this.moving=true;
    if(this.moving&&x.pressure>.14&&x.brake>0)this.armed=true;
    if(x.v<.08){if(this.restAt==null)this.restAt=t}else if(x.v>.24)this.restAt=null;
    let hit=false;
    if(x.pressure<.045&&this.armed){hit=this.restAt!=null&&t-this.restAt>.08;this.armed=false;if(hit)this.moving=false;}
    this.prev=x.pressure;return hit;
  }
}
function variation(key,unit){
  let x=2166136261;
  for(const c of key+':'+String(unit??'player'))x=Math.imul(x^c.charCodeAt(0),16777619)>>>0;
  const rnd=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296*2-1};
  return {shell:1+rnd()*.033,fan:1+rnd()*.045,wear:1+rnd()*.13,valve:1+rnd()*.068,offset:(rnd()+1)/2};
}
// Near field uses the same live speed/order map, rather than adding 11 full
// graphs to nearby cars. The original three-slot pool and spatial gain stay.
export function busV3Near(key,speed,load){
  const p=BUS_V3_PROFILES[key];if(!p)return null;
  const rate=Math.abs(speed)*p.ratio/(2*Math.PI*p.wheel),m=ease((rate-p.knees[0]*.48)/(p.knees[0]*.99)),h=ease((rate-p.knees[1]*.63)/(p.knees[1]*.79));
  const w=[Math.sqrt(1-m),Math.sqrt(m*(1-h)),Math.sqrt(m*h)];let j=0;for(let i=1;i<3;i++)if(w[i]*p.stages[i][1]>w[j]*p.stages[j][1])j=i;
  const stage=p.stages[j],roll=clamp(speed/14),level=p.drive[0];
  return {hz:Math.max(30,rate*stage[0]),gain:roll*(.009+.040*Math.sqrt(Math.abs(load)))*level*(.75+.25*stage[1])};
}
export class BusV3Voice{
  constructor(c,key,unit,{engine,ambient,white}){
    if(!c||!BUS_V3_PROFILES[key]||!engine||!ambient||!white)throw Error('invalid bus V3 graph');
    this.c=c;this.key=key;this.unit=unit;this.p=BUS_V3_PROFILES[key];this.var=variation(key,unit);
    this.nodes=[];this.sources=[];this.params=new Map();this.controls={};this.brakeRelease=new BusV3BrakeRelease();this.releases=0;this.updates=0;
    this.nextAt=-Infinity;this.lastAt=c.currentTime;this.startAt=c.currentTime+.003;
    try{
    this.engineOut=this.gain(0,engine);this.ambientOut=this.gain(0,ambient);
    this.motorMix=this.gain(1);this.envMix=this.gain(1);
    this.motorCab=this.cabin(this.motorMix,this.engineOut);
    this.ambientCab=this.cabin(this.envMix,this.ambientOut);
    this.base=this.gain(0,this.motorMix);this.harmonic=this.gain(1);this.extra=this.gain(0,this.motorMix);
    this.baseOrderCut=this.filter('lowpass',key==='c12'?975:c.sampleRate*.44,.707,this.base);
    this.orders=this.p.orders.map((_,j)=>this.triad(this.baseOrderCut,0,.38,-.7));
    this.mesh=this.tone(this.baseOrderCut,0);
    this.sub=this.tone(this.baseOrderCut,.19);
    this.carrier=this.tone(this.base,0);
    this.stages=this.p.stages.map((_,j)=>this.triad(this.harmonic,1.38*(j+1),.47,-.41));
    this.mesh3=this.tone(this.harmonic,.67);this.upper3=this.tone(this.harmonic,1.23);
    // V3's soft blend is applied only to its added harmonics, never the dry
    // motor, horn or narration. Scale domain before tanh to avoid WaveShaper's
    // endpoint clipping even on simultaneous full harmonics.
    this.smoothDry=this.gain(1,this.extra);this.harmonic.connect(this.smoothDry);
    const ws=this.add(c.createWaveShaper()),pre=this.gain(1/8,ws),curve=new Float32Array(2049);
    for(let j=0;j<curve.length;j++)curve[j]=Math.tanh(1.44*8*(j/(curve.length-1)*2-1));
    ws.curve=curve;this.harmonic.connect(pre);this.smoothWet=this.gain(0,this.extra);ws.connect(this.smoothWet);
    // Native phase modulation: d/dt (A*sin(phi)) is A*shaft-Hz*cos(phi).
    // Base and V3 have separate modulation depths; all oscillator frequencies
    // are scheduled from the same continuous shaft rate and common ramp.
    this.baseMod=this.gain(1);this.v3Mod=this.gain(1);
    this.shaftMod=this.tone(this.baseMod,phasePi2);
    this.wheelMod=this.tone(this.baseMod,phasePi2);
    this.v3Shaft=this.tone(this.v3Mod,phasePi2);
    this.v3Wheel=this.tone(this.v3Mod,phasePi2+.8);
    this.carrierMod=this.tone(this.carrier.o.frequency,phasePi2);
    this.orders.forEach((tri,j)=>this.attachMod(this.baseMod,tri,.46+this.p.orders[j][0]*.018));
    this.attachMod(this.baseMod,[this.mesh],1);
    this.stages.forEach((tri,j)=>this.attachMod(this.v3Mod,tri,.87+.38*j));
    this.attachMod(this.v3Mod,[this.mesh3,this.upper3],1);
    const noise=this.add(c.createBufferSource());noise.buffer=white;noise.loop=true;this.sources.push(noise);noise.start(this.startAt,(white.duration||1)*this.var.offset);this.noise=noise;
    this.ripple=this.noiseBand(300,1870,this.motorMix); 
    const p=this.p,[bass,floor,mid]=p.cavity.map(x=>x*this.var.shell);
    this.body=[this.noiseBand(bass*.71,bass*1.32,this.envMix),this.noiseBand(floor*.72,floor*1.37,this.envMix),this.noiseBand(mid*.65,mid*1.37,this.envMix)];
    this.tyre=[this.noiseBand(234,683,this.envMix),this.noiseBand(662,1490,this.envMix),this.noiseBand(1480,3070,this.envMix)];
    this.wind=[this.noiseBand(574,1280,this.envMix),this.noiseBand(2210,4100,this.envMix)];
    this.trim=this.noiseBand(811,2050,this.envMix);
    const [blade,,air]=p.fan;
    this.fanNoise=[this.noiseBand(blade*.69,blade*1.59,this.envMix),this.noiseBand(air*.37,air,this.envMix),this.noiseBand(air,air*2.6,this.envMix)];
    this.fan=[this.tone(this.envMix),this.tone(this.envMix,.38),this.tone(this.envMix)];
    this.friction=[this.noiseBand(475,1240,this.envMix),this.noiseBand(1330,2840,this.envMix),this.noiseBand(285,675,this.envMix)];
    this.shoe=[this.tone(this.envMix),this.tone(this.envMix)];
    this.fill=this.noiseBand(p.brake[2]*.52,p.brake[2]*1.26,this.envMix);
    this.release=this.noiseBand(p.brake[2]*.57,p.brake[2]*1.26,this.envMix);
    this.shoes=0;this.air=0;this.slowAir=0;
    }catch(error){this.stop(true);throw error;}
  }
  add(n){this.nodes.push(n);return n}
  gain(v,dest){const n=this.add(this.c.createGain());n.gain.value=v;if(dest)n.connect(dest);return n}
  filter(type,hz,q,dest){const n=this.add(this.c.createBiquadFilter());n.type=type;n.frequency.value=clamp(hz,12,this.c.sampleRate*.45);n.Q.value=q;if(dest)n.connect(dest);return n}
  tone(dest,offset=0){
    const o=this.add(this.c.createOscillator()),g=this.gain(0,dest);o.frequency.value=0;
    if(offset&&this.c.createPeriodicWave){o.setPeriodicWave(phaseTable(this.c,offset));}
    else o.type='sine';
    o.connect(g);o.start(this.startAt);this.sources.push(o);return {o,g};
  }
  triad(d,phase,upper,lower){return [this.tone(d,phase),this.tone(d,phase+upper),this.tone(d,phase+lower)]}
  attachMod(source,tri,level){const g=this.gain(level);source.connect(g);for(const t of tri)g.connect(t.o.frequency)}
  noiseBand(lo,hi,dest){
    const f=Math.sqrt(lo*hi),bw=hi-lo,q=clamp(f/bw,.35,5);
    // Analytic RMS compensation for filtered white (no measured IR or clips).
    const norm=Math.min(32,Math.sqrt(3*this.c.sampleRate/(Math.PI*Math.max(30,bw))));
    const g=this.gain(0,dest),filter=this.filter('bandpass',f,q,g);this.noise.connect(filter);return {g,norm};
  }
  cabin(source,dest){
    const c=this.c,p=this.p,tail=p.cavity[3]*.001*this.var.shell;
    const hp=this.filter('highpass',35,.707),lp=this.filter('lowpass',p.balance[4],.707,dest);hp.connect(lp);source.connect(hp);
    const taps=[];
    for(const [multiple,gain] of [[.53,.11],[1,-.092],[1.48,.063],[2.25,.062],[3.83,.035]]){
      const d=this.add(c.createDelay(.13)),g=this.gain(gain,hp);d.delayTime.value=tail*multiple;source.connect(d);d.connect(g);taps.push([g,gain]);
    }
    return {lp,taps};
  }
  target(p,v,t,tau=.035){
    if(!Number.isFinite(v))v=0;
    const old=this.params.get(p);
    if(old!==undefined&&Math.abs(old-v)<Math.max(.00006,Math.abs(v)*.001))return;
    this.params.set(p,v);p.setTargetAtTime(v,t,tau);
  }
  wave(tone,hz,amp,t){
    this.target(tone.o.frequency,clamp(hz,0,this.c.sampleRate*.43),t,.021);
    this.target(tone.g.gain,amp,t,.034);
  }
  tri(tri,rate,order,amp,upper,lower,t){
    this.wave(tri[0],rate*order,amp,t);this.wave(tri[1],rate*(order+1),amp*upper,t);this.wave(tri[2],rate*Math.max(0,order-2),amp*lower,t);
  }
  level(n,a,t){this.target(n.g.gain,a*n.norm,t,.075)}
  shapeCab(cab,inside,t){this.target(cab.lp.frequency,inside?this.p.balance[4]:Math.min(10500,this.c.sampleRate*.43),t,.12);for(const [g,v] of cab.taps)this.target(g.gain,inside?v:v*.12,t,.10)}
  fireRelease(t){
    const g=this.release.g.gain,amp=.00154*this.var.valve*this.release.norm;
    g.cancelScheduledValues(t);g.setValueAtTime(0,t);g.linearRampToValueAtTime(amp,t+.089);g.setTargetAtTime(0,t+.089,this.p.brake[3]);
    this.releases++;
  }
  update(s,t=this.c.currentTime,forceUpdate=false){
    if(this.stopped)return false;
    const p=this.p,x=busV3Input(s,p);
    if(this.brakeRelease.step(x,t))this.fireRelease(t);
    if(!forceUpdate&&t+1e-6<this.nextAt)return false;
    const dt=clamp(t-this.lastAt,.001,.15);this.lastAt=t;this.nextAt=t+BUS_V3_CONTROL_INTERVAL;this.updates++;
    const c=this.controls=busV3Controls(x,this.controls,dt,p),rate=x.rate,roll=clamp(x.v/12.5),spin=ease(x.v/1.25),top=ease((x.v-3.1)/5.7),rec=c.rec*p.attack[2];
    const [level,tooth,mesh,baseCarrier,depth]=p.drive;
    const driveGain=x.live?1:0,envGain=x.bus?1:0;
    // Fixed headroom per listener; no runtime loudness normalization. Existing
    // master/engine/ambient buses and narration ducking still own the mix.
    this.target(this.engineOut.gain,driveGain*3.4*(x.inside?1:.73),t,.07);
    this.target(this.ambientOut.gain,envGain*3.2*(x.inside?1:.60),t,.09);
    this.shapeCab(this.motorCab,x.inside,t);this.shapeCab(this.ambientCab,x.inside,t);
    this.target(this.base.gain,driveGain*level*spin*(1+c.active*Math.expm1(c.lift*Math.LN10/20)),t,.04);
    p.orders.forEach(([order,push,back],j)=>{
      const hz=order*rate,window=ease((hz-35)/53)*ease((this.c.sampleRate*.43-hz)/850);
      let colour=(1+.39*Math.exp(-(((hz-p.cavity[2])/(p.cavity[2]*.20))**2)))*(1+(j%2?.28:-.24)*top);
      const amp=.0074*(.065*push+push*c.pull+.79*back*rec)*window*colour;
      this.tri(this.orders[j],rate,order,amp,depth*.64,depth*.45,t);
    });
    this.wave(this.mesh,rate*tooth,.0066*mesh*(.14+c.pull+.51*rec)*ease((rate-2)/6),t);
    let special=0,specialHz=0;
    if(this.key==='b8'){special=.0041*c.pull*(1-top);specialHz=24*rate;}
    else if(this.key==='e10'){special=.0027*(c.pull+.39*rec)*top;specialHz=18*rate+8.1;}
    else if(this.key==='e12'){special=.0016*top*rec;specialHz=30*rate;}
    this.wave(this.sub,specialHz,special,t);
    let carrier=baseCarrier+(['e12','c12'].includes(this.key)?18:51)*x.v;
    if(this.key==='t12')carrier=baseCarrier+165*Math.floor(x.v/2.25)+12*x.v;
    else if(this.key==='b8')carrier+=440*ease((x.v-3)/.45)+410*ease((x.v-6.5)/.65);
    this.wave(this.carrier,carrier,.0042*depth*(.17+c.pull+.42*rec)*(1-.48*top),t);
    this.wave(this.shaftMod,rate,depth*.44*rate,t);this.wave(this.wheelMod,2*rate/x.ratio,depth*.62*2*rate/x.ratio,t);
    this.wave(this.v3Shaft,rate,p.texture*.36*rate,t);this.wave(this.v3Wheel,2*rate/x.ratio,p.texture*.25*2*rate/x.ratio,t);
    this.wave(this.carrierMod,8*rate,.63*8*rate,t);
    p.stages.forEach(([order,lev],j)=>{
      const f=rate*order,window=ease((f-48)/51)*ease((2570-f)/810);
      const mode=1+.24*Math.exp(-(((f-(223+301*j)*this.var.shell)/(95+65*j))**2));
      const side=(.073+.145*c.heavy)*(.62+p.texture);
      this.tri(this.stages[j],rate,order,lev*c.weights[j]*window*mode,side,.71*side,t);
    });
    const grip=(.32+.68*c.speed)*ease((rate-3)/8);
    this.wave(this.mesh3,tooth*rate,.40*grip,t);this.wave(this.upper3,(tooth+p.orders[0][0])*rate,.32*c.heavy*grip,t);
    const density=p.texture*(.34+.42*c.heavy),gain=.0104*level**.42*c.demand*(.74+.33*c.speed)*c.active*c.active*driveGain;
    this.target(this.smoothDry.gain,1-.40*density,t);this.target(this.smoothWet.gain,.40*density,t);
    this.target(this.extra.gain,gain,t,.04);
    this.level(this.ripple,(.0016+.0021*p.texture)*c.demand*(.67+.33*c.speed)*c.active*c.active*driveGain,t);
    // V2 body/tyre/duct profile values. Noise is freshly generated white,
    // filtered continuously; no recorded or pre-rendered running loop.
    const [body,rubber,wind,trim]=p.balance,moving=roll**.81,rough=x.rough?.9:x.wet?.45:0;
    this.body.forEach((n,j)=>this.level(n,[.0083,.0074,.0043][j]*body*moving*(1+.21*rough),t));
    this.tyre.forEach((n,j)=>this.level(n,[.0062,.0027,.0012][j]*rubber*moving*(1+.39*rough),t));
    this.wind.forEach((n,j)=>this.level(n,[.0039,.00136][j]*wind*roll**1.74,t));
    this.level(this.trim,trim*this.var.wear*(.00059+.00123*rough)*roll,t);
    const [blade,mix]=p.fan,fanOn=x.bus?(x.inside?1:.25):0;
    this.fanNoise.forEach((n,j)=>this.level(n,[.0029,.0016,.00071][j]*fanOn,t));
    this.fan.forEach((o,j)=>this.wave(o,blade*this.var.fan*(j+1),.0047*mix*[1,.48,.20][j]*fanOn,t));
    this.shoes=relax(this.shoes,x.brake,dt,.081);this.air=relax(this.air,clamp(x.pressure/.5),dt,.092);
    this.slowAir=relax(this.slowAir,this.air,dt,.15);
    const contact=this.shoes*ease(x.v/1.22),wiggle=ease((3.25-x.v)/1.9)*.92,[centre,texture]=p.brake;
    this.level(this.friction[0],.00147*contact,t);this.level(this.friction[1],.00071*contact,t);this.level(this.friction[2],.00159*texture*contact*wiggle,t);
    this.wave(this.shoe[0],centre*this.var.wear+28*x.v,.0028*texture*contact*wiggle,t);this.wave(this.shoe[1],(centre*this.var.wear+28*x.v)*1.89,.00066*texture*contact*wiggle,t);
    this.level(this.fill,Math.max(0,this.air-this.slowAir)*.0021,t);
    return true;
  }
  stop(immediate=false){
    if(this.stopped)return;this.stopped=true;const c=this.c,t=c.currentTime,fade=!immediate&&c.state==='running'?.06:0;
    for(const g of [this.engineOut,this.ambientOut])if(g){try{g.gain.cancelScheduledValues(t);g.gain.setTargetAtTime(0,t,.012);}catch{}}
    for(const s of this.sources){try{s.stop(t+fade)}catch{}}
    const clean=()=>{if(this.disconnected)return;this.disconnected=true;for(const n of this.nodes){try{n.disconnect()}catch{}}this.params.clear();this.nodes.length=0;this.sources.length=0};
    if(fade&&typeof setTimeout==='function')setTimeout(clean,90);else clean();
  }
}
