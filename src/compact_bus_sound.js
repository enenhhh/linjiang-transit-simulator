// 原创实时音效标定：短车动力/门机声独立于驱动类型与物理参数。
// 未使用实车录音；8阶转子声与逆变器通带是游戏听感估计，不是设备铭牌数据。
export const COMPACT_SOUND_KEY='compact_ev_6m';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
export const COMPACT_SOUND_KIT=Object.freeze({
 horn:{f:[395,495],type:'triangle',bp:820,vol:.26},
 beep:{f:[1050,1050],type:'sine',dur:.10,gap:.30,vol:.07},
 door:{air:0,dur:0},hiss:{f:0,dur:0,vol:0,n:0},cmp:{f:40,vol:0},hvac:106,
});
export const COMPACT_HARM=[.56,.24,.12,.027,.014];
export const COMPACT_RECUP_HARM=[.48,.27,.17,.034,.021];
export const compactRpm=speed=>Math.abs(speed)*12/.3835*60/(2*Math.PI);
export function compactDriveParams(s,out={}){
 const v=Math.abs(s.speed||0),rpm=Number.isFinite(s.motorRpm)?Math.max(0,Math.abs(s.motorRpm)):compactRpm(v);
 const active=s.ready!==false,inside=s.inside!==false,load=active?clamp(s.motorLoad||0,-1,1):0;
 const regen=active?clamp(Math.max(0,-load,Number(s.regen)||0)):0,torque=Math.sqrt(Math.max(Math.abs(load),regen));
 const spin=smooth(rpm/200),roll=clamp(v/19.17),wheelHz=v/(.3835*2*Math.PI);
 out.rpm=rpm;out.regen=regen;out.base=Math.max(18,rpm*8/60);
 out.level=active?spin*(.008+.050*torque+.009*roll)*(inside?1:.80):0;
 out.wooHz=Math.max(17,rpm/60*3+wheelHz*3);
 out.wooLevel=active?spin*(.004+.012*torque)*(inside?1:.9):0;
 out.wooCut=210+out.base*.8+torque*110;
 // Small continuous inverter component; never a loud pitch staircase.
 out.carrier=2850+clamp(rpm/5700)*850;
 out.carrierLevel=active?spin*(.00065+.0042*torque)*(1-.72*roll):0;
 // Alert tone fades smoothly below walking speed and above ~20 km/h.
 out.warningHz=310+Math.min(v,6)*37;
 out.warningLevel=active?smooth((v-.08)/.55)*(1-smooth((v-4.2)/2.1))*(inside?.0085:.036):0;
 return out;
}
const target=(p,v,t,tau=.05)=>p.setTargetAtTime(v,t,tau);

// Two quiet partials from a single reusable source. Gain is zero outside the
// low-speed interval; the warning is not a reversing alarm or a melody.
export class CompactWarning {
 constructor(a,dest){
  this.level=a._gain(0,dest);
  this.lo=a._osc('triangle',310,this.level);
  this.hi=a._osc('sine',623,a._gain(.17,this.level));
 }
 update(p,t,volume=1){
  target(this.lo.frequency,p.warningHz,t,.08);
  target(this.hi.frequency,p.warningHz*2.01,t,.08);
  target(this.level.gain,p.warningLevel*volume,t,.075);
 }
 reset(t){target(this.level.gain,0,t,.035);}
}

// One actual leaf pair, one sound source. The clip is not scheduled for a
// guessed duration: progress differences run the motor and physical end
// positions trigger the latch. Reopening cancels the closing warning sequence.
export class CompactDoorVoice {
 constructor(a,dest){
  this.a=a;this.dest=dest;
  this.level=a._gain(0,dest);
  this.filter=a._filter('lowpass',1150,.75,this.level);
  this.motor=a._osc('triangle',190,this.filter);
  this.harm=a._osc('sine',388,a._gain(.22,this.filter));
  a._noiseSrc(a.white).connect(a._filter('bandpass',1120,1.1,a._gain(.075,this.filter)));
  this.reset(null,a.ctx.currentTime);
 }
 reset(progress,t){
  this.progress=Number.isFinite(progress)?clamp(progress):null;
  this.direction=0;this.second=false;this.moving=false;
  target(this.level.gain,0,t,.025);
 }
 update(progress,t,dt=.016,inside=true,volume=1){
  if(!Number.isFinite(progress)){this.reset(null,t);return;}
  const clipped=clamp(progress),p=clipped<1e-6?0:clipped>1-1e-6?1:clipped;
  const prev=this.progress;this.progress=p;
  if(prev==null)return;
  const delta=p-prev,dir=Math.abs(delta)>1e-6?Math.sign(delta):0;
  const a=this.a,dest=this.dest,vol=volume*(inside?1:.85);
  if(!dir){
   if(this.moving){target(this.level.gain,0,t,.045);this.moving=false;}
   return;
  }
  const start=dir!==this.direction;
  const cue=(gain=.052)=>{a._beep(1050,t,.105,gain*vol,'sine',dest);a._beep(2100,t,.073,gain*.11*vol,'sine',dest);};
  if(start){
   this.direction=dir;this.second=p<=.55;
   a._burst(t,.058,.075*vol,'bandpass',1050,1.15,dest);
   if(dir<0)cue();else a._beep(925,t,.066,.028*vol,'sine',dest);
  }
  if(dir<0&&!this.second&&prev>.55&&p<=.55){this.second=true;cue(.043);}
  const rate=clamp(Math.abs(delta)/Math.max(dt,.004),0,1.8);
  const effort=.63+.37*Math.sin(Math.PI*p);
  const hz=145+44*rate+18*effort+(dir<0?12:0);
  target(this.motor.frequency,hz,t,.025);target(this.harm.frequency,hz*2.03,t,.025);
  target(this.filter.frequency,inside?1020:1550,t,.06);
  target(this.level.gain,vol*effort*(.018+.011*rate),t,.026);this.moving=true;
  if(dir>0&&p>=1||dir<0&&p<=0){
   // Mechanical end stop / latch, not a simulated pneumatic discharge.
   target(this.level.gain,0,t,.034);
   a._burst(t,.11,(dir<0?.135:.07)*vol,'lowpass',dir<0?500:425,.9,dest);
   a._burst(t+.012,.052,(dir<0?.066:.029)*vol,'bandpass',1450,1.25,dest);
   this.direction=0;this.moving=false;
  }
 }
}
